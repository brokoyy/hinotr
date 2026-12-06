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

export function ThreadModal({ post, onClose, mode, theme, auth }: ThreadModalProps) {
  const [parentEvents, setParentEvents] = useState<NostrEvent[]>([]);
  const [childReplies, setChildReplies] = useState<NostrEvent[]>([]);
  const [reactions, setReactions] = useState<NostrEvent[]>([]);
  const [reposts, setReposts] = useState<NostrEvent[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!post) return;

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
        const directParentId = getReplyTargetId(post);
        const rootId = getRootEventId(post);
        const parentIds = Array.from(
          new Set([directParentId, rootId].filter((id): id is string => Boolean(id) && id !== post.id))
        );

        const parentPromise =
          parentIds.length > 0
            ? pool.querySync(relays, { ids: parentIds, limit: 10 } as any)
            : Promise.resolve([] as NostrEvent[]);

        const repliesPromise = pool.querySync(relays, {
          '#e': [post.id],
          kinds: [1, 1111],
          limit: 50,
        } as any);

        const reactionsPromise = pool.querySync(relays, {
          '#e': [post.id],
          kinds: [7],
          limit: 100,
        } as any);

        const repostsPromise = pool.querySync(relays, {
          '#e': [post.id],
          kinds: [6],
          limit: 50,
        } as any);

        const [fetchedParents, fetchedReplies, fetchedReactions, fetchedReposts] =
          await Promise.all([parentPromise, repliesPromise, reactionsPromise, repostsPromise]);

        if (!isMounted) return;

        const sortedParents = [...fetchedParents].sort((a, b) => a.created_at - b.created_at);
        const uniqueRepliesMap = new Map<string, NostrEvent>();
        for (const r of fetchedReplies) {
          if (r?.id && r.id !== post.id && !uniqueRepliesMap.has(r.id)) {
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
          post.pubkey,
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
  }, [post, auth?.pubkey]);

  if (!post) return null;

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

  const renderCompactRow = (ev: NostrEvent, isMain = false) => {
    const p = profiles[ev.pubkey];
    const name = getDisplayName(ev.pubkey);
    const handle = getHandle(ev.pubkey);
    const targetId = getReplyTargetId(ev);
    const parentEv = parentEvents.find((pe) => pe.id === targetId);
    const replyToName = parentEv ? getDisplayName(parentEv.pubkey) : null;

    return (
      <div
        key={ev.id}
        className={`p-4 border-b ${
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
                <span className="text-xs opacity-60 truncate">{handle}</span>
              </div>
              <span className="text-xs opacity-50 flex-shrink-0">
                {isMain ? formatTime(ev.created_at) : formatShortTime(ev.created_at)}
              </span>
            </div>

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
        {/* 上部ヘッダー（「← スレッド」でタイムラインへ戻る） */}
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
          {mode === 'HINOTORI' && (
            <span className="ml-auto text-xs px-2 py-0.5 rounded bg-orange-500/15 text-orange-400">
              1年前アーカイブ
            </span>
          )}
        </div>

        {/* スレッド本文 */}
        <div className="flex-1">
          {parentEvents.map((pe) => renderCompactRow(pe, false))}

          {renderCompactRow(post, true)}

          {/* リアクション・リポスト集計カード（3枚目のようなサマリー表示）[cite: 4] */}
          <div className="p-3 space-y-2">
            <div
              className={`px-4 py-2.5 rounded-xl border text-sm flex items-center gap-2 ${
                isDark ? 'border-slate-800 bg-slate-900/40' : 'border-slate-200 bg-slate-50'
              }`}
            >
              <span className="text-green-500 font-bold">🔁</span>
              <span className="font-semibold">{reposts.length}</span>
            </div>

            <div
              className={`px-4 py-2.5 rounded-xl border text-sm flex items-center gap-3 min-w-0 ${
                isDark ? 'border-slate-800 bg-slate-900/40' : 'border-slate-200 bg-slate-50'
              }`}
            >
              <span className="text-pink-400 font-bold flex-shrink-0">♡</span>
              <span className="font-semibold flex-shrink-0">{reactions.length}</span>
              <div className="flex items-center gap-1.5 overflow-x-auto min-w-0">
                {reactions.slice(0, 12).map((r) => {
                  const rp = profiles[r.pubkey];
                  const rName = getDisplayName(r.pubkey);
                  return rp?.picture ? (
                    <img
                      key={r.id}
                      src={rp.picture}
                      alt={rName}
                      title={`${rName}: ${r.content || '♡'}`}
                      className="w-6 h-6 rounded-full object-cover flex-shrink-0"
                    />
                  ) : (
                    <span
                      key={r.id}
                      className="text-xs px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 flex-shrink-0"
                    >
                      {r.content || '♡'}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          {/* ぶら下がる返信一覧[cite: 3] */}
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
              childReplies.map((reply) => renderCompactRow(reply, false))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
