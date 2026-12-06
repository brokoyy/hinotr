import { useState, useEffect } from 'react';
import { nip19 } from 'nostr-tools';
import type { Event as NostrEvent } from 'nostr-tools';
import type { AppMode, TimelinePost, Theme } from '../types/nostr';
import { pool, DEFAULT_RELAYS, getReadRelays, normalizeRelayUrl, type StoredAuth } from '../lib/nostr';
import { ParsedContent } from './EmojiParser';

interface ThreadModalProps {
  post: (TimelinePost & { repostedBy?: { repostEventId: string; pubkey: string; created_at: number } }) | null;
  onClose: () => void;
  mode: AppMode;
  theme: Theme;
  auth?: StoredAuth | null;
}

interface Profile {
  name?: string;
  display_name?: string;
  picture?: string;
}

function getReplyTargetId(ev: NostrEvent): string | undefined {
  const eTags = ev.tags.filter((t) => t[0] === 'e' && t[1]);
  if (eTags.length > 0) {
    const replyTag = eTags.find((t) => t[3] === 'reply');
    if (replyTag) return replyTag[1];
    return eTags[eTags.length - 1][1];
  }
  const upperETags = ev.tags.filter((t) => t[0] === 'E' && t[1]);
  if (upperETags.length > 0) {
    return upperETags[upperETags.length - 1][1];
  }
  return undefined;
}

function getRootEventId(ev: NostrEvent): string | undefined {
  const eTags = ev.tags.filter((t) => t[0] === 'e' && t[1]);
  const rootTag = eTags.find((t) => t[3] === 'root');
  if (rootTag) return rootTag[1];
  if (eTags.length > 0) return eTags[0][1];
  return undefined;
}

function getClientName(tags: string[][] | undefined): string | null {
  if (!Array.isArray(tags)) return null;
  const clientTag = tags.find((tag) => tag[0] === 'client');
  return clientTag?.[1] || null;
}

function normalizeReactionContent(rawContent: string): string {
  const trimmed = (rawContent || '').trim();
  if (!trimmed || trimmed === '+') return '♡';
  return trimmed;
}

export function ThreadModal({ post, onClose, mode, theme, auth }: ThreadModalProps) {
  // スレッド内でタップされた投稿にフォーカスを切り替えられるようにする
  const [focusedPost, setFocusedPost] = useState<NostrEvent | null>(post);
  const [parentEvents, setParentEvents] = useState<NostrEvent[]>([]);
  const [childReplies, setChildReplies] = useState<NostrEvent[]>([]);
  const [reactions, setReactions] = useState<NostrEvent[]>([]);
  const [reposts, setReposts] = useState<NostrEvent[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setFocusedPost(post);
  }, [post]);

  useEffect(() => {
    if (!focusedPost) return;

    let isMounted = true;
    setLoading(true);
    setParentEvents([]);
    setChildReplies([]);
    setReactions([]);
    setReposts([]);

    const relays = Array.from(
      new Set([...getReadRelays(), ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
    );

    const loadThread = async () => {
      try {
        const directParentId = getReplyTargetId(focusedPost);
        const rootId = getRootEventId(focusedPost);
        const parentIds = Array.from(
          new Set([directParentId, rootId].filter((id): id is string => Boolean(id) && id !== focusedPost.id))
        );

        const parentPromise =
          parentIds.length > 0
            ? pool.querySync(relays, { ids: parentIds, limit: 10 } as any)
            : Promise.resolve([] as NostrEvent[]);

        const repliesPromise = pool.querySync(relays, {
          '#e': [focusedPost.id],
          kinds: [1, 1111],
          limit: 50,
        } as any);

        const reactionsPromise = pool.querySync(relays, {
          '#e': [focusedPost.id],
          kinds: [7],
          limit: 100,
        } as any);

        const repostsPromise = pool.querySync(relays, {
          '#e': [focusedPost.id],
          kinds: [6],
          limit: 50,
        } as any);

        const [fetchedParents, fetchedReplies, fetchedReactions, fetchedReposts] =
          await Promise.all([parentPromise, repliesPromise, reactionsPromise, repostsPromise]);

        if (!isMounted) return;

        const uniqueParentsMap = new Map<string, NostrEvent>();
        for (const pe of fetchedParents) {
          if (pe?.id && pe.id !== focusedPost.id && !uniqueParentsMap.has(pe.id)) {
            uniqueParentsMap.set(pe.id, pe);
          }
        }
        const sortedParents = Array.from(uniqueParentsMap.values()).sort(
          (a, b) => a.created_at - b.created_at
        );

        const uniqueRepliesMap = new Map<string, NostrEvent>();
        for (const r of fetchedReplies) {
          if (r?.id && r.id !== focusedPost.id && !uniqueRepliesMap.has(r.id)) {
            uniqueRepliesMap.set(r.id, r);
          }
        }
        const sortedReplies = Array.from(uniqueRepliesMap.values()).sort(
          (a, b) => a.created_at - b.created_at
        );

        setParentEvents(sortedParents);
        setChildReplies(sortedReplies);
        setReactions(fetchedReactions);
        setReposts(fetchedReposts);

        const pubkeysToFetch = new Set<string>([
          focusedPost.pubkey,
          ...sortedParents.map((e) => e.pubkey),
          ...sortedReplies.map((e) => e.pubkey),
          ...fetchedReactions.map((e) => e.pubkey),
          ...fetchedReposts.map((e) => e.pubkey),
        ]);
        if (auth?.pubkey) pubkeysToFetch.add(auth.pubkey);

        if (pubkeysToFetch.size > 0) {
          const profileEvents = await pool.querySync(relays, {
            kinds: [0],
            authors: Array.from(pubkeysToFetch),
          } as any);

          if (!isMounted) return;
          const map: Record<string, Profile> = {};
          for (const pe of profileEvents) {
            try {
              const parsed = JSON.parse(pe.content);
              map[pe.pubkey] = {
                name: parsed.name,
                display_name: parsed.display_name,
                picture: parsed.picture,
              };
            } catch {}
          }
          setProfiles((prev) => ({ ...prev, ...map }));
        }
      } catch (err) {
        console.error('スレッド取得エラー:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    loadThread();
    return () => {
      isMounted = false;
    };
  }, [focusedPost, auth?.pubkey]);

  if (!post || !focusedPost) return null;

  const isDark = theme === 'dark';

  const getDisplayName = (pk: string) => {
    const p = profiles[pk];
    if (p?.display_name || p?.name) return p.display_name || p.name!;
    try {
      const npub = nip19.npubEncode(pk);
      return `${npub.slice(0, 10)}...${npub.slice(-4)}`;
    } catch {
      return pk.slice(0, 8);
    }
  };

  const getHandle = (pk: string) => {
    const p = profiles[pk];
    if (p?.name) return `@${p.name}`;
    try {
      const npub = nip19.npubEncode(pk);
      return `@${npub.slice(0, 8)}...`;
    } catch {
      return `@${pk.slice(0, 6)}`;
    }
  };

  const formatTime = (ts: number) => {
    const d = new Date(ts * 1000);
    return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(
      d.getDate()
    ).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(
      d.getMinutes()
    ).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  };

  const formatShortTime = (ts: number) => {
    const d = new Date(ts * 1000);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  // 実際のリアクション内容ごとにグループ化
  const groupedReactions = (() => {
    const map = new Map<string, { label: string; events: NostrEvent[] }>();
    for (const r of reactions) {
      const label = normalizeReactionContent(r.content);
      const current = map.get(label);
      if (current) {
        current.events.push(r);
      } else {
        map.set(label, { label, events: [r] });
      }
    }
    return Array.from(map.values());
  })();

  const handleSelectPost = (ev: NostrEvent) => {
    if (ev.id === focusedPost.id) return;
    setFocusedPost(ev);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderPostItem = (ev: NostrEvent, isMain = false) => {
    const p = profiles[ev.pubkey];
    const name = getDisplayName(ev.pubkey);
    const handle = getHandle(ev.pubkey);
    const targetId = getReplyTargetId(ev);
    const parentEv = parentEvents.find((pe) => pe.id === targetId);
    const replyToName = parentEv ? getDisplayName(parentEv.pubkey) : null;
    const clientName = getClientName(ev.tags);

    return (
      <div
        key={ev.id}
        onClick={() => handleSelectPost(ev)}
        className={`p-4 border-b transition ${
          !isMain ? 'cursor-pointer hover:bg-white/[0.03]' : ''
        } ${
          isMain
            ? isDark
              ? 'bg-slate-900/70 border-slate-800'
              : 'bg-slate-50 border-slate-200'
            : isDark
              ? 'border-slate-800/80'
              : 'border-slate-200/80'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          {p?.picture ? (
            <img
              src={p.picture}
              alt={name}
              className="w-10 h-10 rounded-full object-cover flex-shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-slate-700 text-white flex items-center justify-center text-xs font-bold flex-shrink-0">
              {name.slice(0, 2).toUpperCase()}
            </div>
          )}

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                <span className="font-bold text-sm truncate">{name}</span>
                {!isMain && <span className="text-xs opacity-60 truncate">{handle}</span>}
              </div>
              <span className="text-xs opacity-50 flex-shrink-0">
                {isMain ? formatShortTime(ev.created_at) : formatShortTime(ev.created_at)}
              </span>
            </div>

            {isMain && (
              <div className="text-xs opacity-60 mt-0.5 truncate">
                {handle}
              </div>
            )}

            {replyToName && (
              <div className="text-xs opacity-60 mt-0.5 truncate">
                To @{replyToName}
              </div>
            )}

            <div
              className={`mt-1.5 whitespace-pre-wrap break-words ${
                isMain ? 'text-base leading-relaxed' : 'text-sm leading-normal'
              }`}
            >
              <ParsedContent content={ev.content} tags={ev.tags} />
            </div>

            {isMain && (
              <div className="flex items-center justify-between gap-2 mt-3 text-xs opacity-60">
                <span>{formatTime(ev.created_at)}</span>
                {clientName && <span>via {clientName}</span>}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex justify-center overflow-y-auto ${
        isDark ? 'bg-black/95 text-white' : 'bg-white text-slate-900'
      }`}
    >
      <div
        className={`w-full max-w-xl min-h-screen flex flex-col border-x ${
          isDark ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-white'
        }`}
      >
        {/* 上部ヘッダー（「← スレッド」でタイムラインへ戻る）[cite: 5, 6, 7] */}
        <div
          className={`sticky top-0 z-20 flex items-center gap-3 px-4 py-3 border-b backdrop-blur-md ${
            isDark
              ? 'bg-slate-950/90 border-slate-800 text-white'
              : 'bg-white/90 border-slate-200 text-slate-900'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-slate-800/40 transition flex items-center justify-center"
            title="タイムラインに戻る"
            aria-label="戻る"
          >
            <span className="text-lg font-bold leading-none">←</span>
          </button>
          <h2 className="text-base font-bold tracking-wide">スレッド</h2>
          {focusedPost.id !== post.id && (
            <button
              type="button"
              onClick={() => handleSelectPost(post)}
              className="ml-auto text-xs px-2.5 py-1 rounded-full border border-slate-700 hover:border-slate-500 opacity-80"
            >
              元の投稿へ
            </button>
          )}
          {focusedPost.id === post.id && mode === 'HINOTORI' && (
            <span className="ml-auto text-xs px-2 py-0.5 rounded bg-orange-500/15 text-orange-400">
              1年前アーカイブ
            </span>
          )}
        </div>

        {/* スレッド本文 */}
        <div className="flex-1">
          {/* 親投稿（タップするとその投稿の詳細に切り替わる）[cite: 5, 6, 7] */}
          {parentEvents.map((pe) => renderPostItem(pe, false))}

          {/* 現在選択中の投稿（詳細表示）[cite: 6, 7] */}
          {renderPostItem(focusedPost, true)}

          {/* リポスト数・実際のリアクション一覧[cite: 5, 6, 7] */}
          <div className="p-3 space-y-2">
            <div
              className={`px-4 py-2.5 rounded-xl border text-sm flex items-center gap-2 ${
                isDark ? 'border-slate-800 bg-slate-900/40' : 'border-slate-200 bg-slate-50'
              }`}
            >
              <span className="text-green-500 font-bold">🔁</span>
              <span className="font-semibold">{reposts.length}</span>
            </div>

            {groupedReactions.length === 0 ? (
              <div
                className={`px-4 py-2.5 rounded-xl border text-sm flex items-center gap-2 opacity-60 ${
                  isDark ? 'border-slate-800 bg-slate-900/40' : 'border-slate-200 bg-slate-50'
                }`}
              >
                <span>♡</span>
                <span className="font-semibold">0</span>
              </div>
            ) : (
              groupedReactions.map((group) => (
                <div
                  key={group.label}
                  className={`px-4 py-2.5 rounded-xl border text-sm flex items-center gap-3 min-w-0 ${
                    isDark ? 'border-slate-800 bg-slate-900/40' : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <span className="font-bold flex-shrink-0">{group.label}</span>
                  <span className="font-semibold flex-shrink-0">{group.events.length}</span>
                  <div className="flex items-center gap-1.5 overflow-x-auto min-w-0">
                    {group.events.map((r) => {
                      const rp = profiles[r.pubkey];
                      const rName = getDisplayName(r.pubkey);
                      return rp?.picture ? (
                        <img
                          key={r.id}
                          src={rp.picture}
                          alt={rName}
                          title={rName}
                          className="w-6 h-6 rounded-full object-cover flex-shrink-0"
                        />
                      ) : (
                        <span
                          key={r.id}
                          className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-200 flex-shrink-0"
                        >
                          {rName}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* ぶら下がる返信一覧（タップするとその返信を主役にして詳細が見られる）[cite: 5, 6] */}
          <div className="mt-1">
            {loading && childReplies.length === 0 ? (
              <div className="p-6 text-center text-xs opacity-60">
                スレッドを読み込み中...
              </div>
            ) : childReplies.length === 0 ? (
              <div className="p-6 text-center text-xs opacity-50">
                まだ返信はありません
              </div>
            ) : (
              childReplies.map((reply) => renderPostItem(reply, false))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
