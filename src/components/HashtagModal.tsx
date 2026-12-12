import React, { useState, useEffect } from 'react';
import { nip19 } from 'nostr-tools';
import type { Event as NostrEvent } from 'nostr-tools';
import { AlertTriangle, Eye, EyeOff } from 'lucide-react';
import type { AppMode, Theme, TimelinePost } from '../types/nostr';
import { pool, DEFAULT_RELAYS, getReadRelays, normalizeRelayUrl, type StoredAuth } from '../lib/nostr';
import { ParsedContent } from './EmojiParser';

interface HashtagModalProps {
  hashtag: string | null;
  onClose: () => void;
  onSelectHashtag?: (tag: string) => void;
  onOpenThread?: (post: TimelinePost) => void;
  onSelectUser?: (pubkey: string, profile?: Profile | null) => void;
  mode: AppMode;
  theme: Theme;
  auth?: StoredAuth | null;
}

interface Profile {
  name?: string;
  display_name?: string;
  picture?: string;
}

const IMAGE_REGEX = /(https?:\/\/[^\s]+?\.(?:png|jpg|jpeg|gif|webp)(?:\?[^\s]*)?)/gi;
const VIDEO_REGEX = /(https?:\/\/[^\s]+?\.(?:mp4|webm|mov)(?:\?[^\s]*)?)/gi;
const NSFW_HASHTAG_REGEX = /(?:^|[^\p{L}\p{N}_])#nsfw(?=$|[^\p{L}\p{N}_])/iu;

function getContentWarningReason(ev: NostrEvent): string | null {
  if (Array.isArray(ev.tags)) {
    const cwTag = ev.tags.find((t) => t[0] === 'content-warning');
    if (cwTag) {
      return cwTag[1]?.trim() || 'NSFW / センシティブな内容';
    }
    const hasNsfwTag = ev.tags.some(
      (t) => t[0] === 't' && typeof t[1] === 'string' && t[1].trim().toLowerCase() === 'nsfw'
    );
    if (hasNsfwTag) {
      return 'NSFW';
    }
  }
  if (NSFW_HASHTAG_REGEX.test(ev.content || '')) {
    return 'NSFW';
  }
  return null;
}

function getHashtagModalColors(mode: AppMode, theme: Theme) {
  const isDark = theme === 'dark';

  if (mode === 'HINOTORI') {
    return isDark
      ? {
          outerClass: 'bg-black/95 text-amber-50',
          panelClass: 'border-amber-900/50 bg-stone-950',
          headerClass: 'bg-stone-950/90 border-amber-900/50 text-amber-50',
          dividerClass: 'border-amber-900/40',
          hoverClass: 'hover:bg-white/[0.03]',
        }
      : {
          outerClass: 'bg-amber-50/95 text-stone-900',
          panelClass: 'border-amber-200 bg-amber-50',
          headerClass: 'bg-amber-50/90 border-amber-200 text-stone-900',
          dividerClass: 'border-amber-200/80',
          hoverClass: 'hover:bg-black/[0.03]',
        };
  }

  return isDark
    ? {
        outerClass: 'bg-black/95 text-white',
        panelClass: 'border-slate-800 bg-slate-950',
        headerClass: 'bg-slate-950/90 border-slate-800 text-white',
        dividerClass: 'border-slate-800/80',
        hoverClass: 'hover:bg-white/[0.03]',
      }
    : {
        outerClass: 'bg-black/40 text-slate-900',
        panelClass: 'border-slate-200 bg-white',
        headerClass: 'bg-white/90 border-slate-200 text-slate-900',
        dividerClass: 'border-slate-200/80',
        hoverClass: 'hover:bg-black/[0.03]',
      };
}

export function HashtagModal({
  hashtag,
  onClose,
  onSelectHashtag,
  onOpenThread,
  onSelectUser,
  mode,
  theme,
}: HashtagModalProps) {
  const [events, setEvents] = useState<NostrEvent[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [loading, setLoading] = useState(false);
  const [revealedNsfwMap, setRevealedNsfwMap] = useState<Record<string, boolean>>({});

  const normalizedTag = hashtag
    ? hashtag.replace(/^[#＃]/, '').trim().toLowerCase()
    : '';

  useEffect(() => {
    if (!normalizedTag) return;

    let isMounted = true;
    setLoading(true);
    setEvents([]);

    const relays = Array.from(
      new Set([...getReadRelays(), ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
    );

    const loadHashtagPosts = async () => {
      try {
        const fetched = await pool.querySync(relays, {
          kinds: [1],
          '#t': [normalizedTag],
          limit: 60,
        } as any);

        if (!isMounted) return;

        // 本文中に #tag や ＃tag を含む投稿もフォールバックで取得してマージ
        const textMatches = await pool.querySync(relays, {
          kinds: [1],
          limit: 100,
        } as any);

        if (!isMounted) return;

        const tagRegex = new RegExp(
          `(?:^|[\\s\\u3000])[#＃]${escapeRegExp(normalizedTag)}(?=$|[\\s\\u3000#＃.,!?;:'"()\\[\\]{}<>、。！？])`,
          'i'
        );

        const mergedMap = new Map<string, NostrEvent>();
        for (const ev of fetched) {
          if (ev?.id && !mergedMap.has(ev.id)) {
            mergedMap.set(ev.id, ev);
          }
        }
        for (const ev of textMatches) {
          if (!ev?.id || mergedMap.has(ev.id)) continue;
          const hasTTag = ev.tags?.some(
            (t) => t[0] === 't' && (t[1] || '').toLowerCase() === normalizedTag
          );
          if (hasTTag || tagRegex.test(ev.content || '')) {
            mergedMap.set(ev.id, ev);
          }
        }

        const sorted = Array.from(mergedMap.values()).sort(
          (a, b) => b.created_at - a.created_at
        );
        setEvents(sorted);

        const pubkeys = Array.from(new Set(sorted.map((e) => e.pubkey)));
        if (pubkeys.length > 0) {
          const profileEvents = await pool.querySync(relays, {
            kinds: [0],
            authors: pubkeys.slice(0, 80),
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
        console.error('ハッシュタグ投稿取得エラー:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    loadHashtagPosts();
    return () => {
      isMounted = false;
    };
  }, [normalizedTag]);

  if (!normalizedTag) return null;

  const colors = getHashtagModalColors(mode, theme);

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

  const formatNpub = (hexKey: string) => {
    try {
      const npub = nip19.npubEncode(hexKey);
      return `@${npub.slice(0, 12)}...${npub.slice(-8)}`;
    } catch {
      return `@${hexKey.slice(0, 8)}...${hexKey.slice(-8)}`;
    }
  };

  const formatTimestamp = (ts: number) => {
    const d = new Date(ts * 1000);
    return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(
      d.getDate()
    ).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(
      d.getMinutes()
    ).padStart(2, '0')}`;
  };

  const handleUserClick = (e: React.MouseEvent, pk: string, prof?: Profile) => {
    if (!onSelectUser) return;
    e.stopPropagation();
    onSelectUser(pk, prof ?? null);
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex justify-center overflow-y-auto ${colors.outerClass}`}
    >
      <div
        className={`w-full max-w-xl min-h-screen flex flex-col border-x ${colors.panelClass}`}
      >
        {/* 上部ヘッダー（「← #タグ名」で戻る） */}
        <div
          className={`sticky top-0 z-20 flex items-center gap-3 px-4 py-3 border-b backdrop-blur-md ${colors.headerClass}`}
        >
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-slate-800/40 transition flex items-center justify-center"
            title="戻る"
            aria-label="戻る"
          >
            <span className="text-lg font-bold leading-none">←</span>
          </button>
          <h2 className="text-base font-bold tracking-wide truncate">#{normalizedTag}</h2>
          <span className="ml-auto text-xs opacity-60">
            {events.length} 件
          </span>
        </div>

        {/* 一覧 */}
        <div className="flex-1">
          {loading && events.length === 0 ? (
            <div className="p-8 text-center text-xs opacity-60">
              #{normalizedTag} の投稿を読み込み中...
            </div>
          ) : events.length === 0 ? (
            <div className="p-8 text-center text-xs opacity-50">
              #{normalizedTag} の投稿はまだ見つかりませんでした
            </div>
          ) : (
            events.map((ev) => {
              const p = profiles[ev.pubkey];
              const name = getDisplayName(ev.pubkey);
              const images = (ev.content.match(IMAGE_REGEX) || []) as string[];
              const videos = (ev.content.match(VIDEO_REGEX) || []) as string[];
              const nsfwReason = getContentWarningReason(ev);
              const isNsfw = Boolean(nsfwReason);
              const isNsfwRevealed = Boolean(revealedNsfwMap[ev.id]);

              return (
                <div
                  key={ev.id}
                  onClick={() => {
                    if (isNsfw && !isNsfwRevealed) return;
                    if (onOpenThread) {
                      onOpenThread({
                        ...(ev as TimelinePost),
                      });
                    }
                  }}
                  className={`p-4 border-b transition ${
                    onOpenThread && !(isNsfw && !isNsfwRevealed)
                      ? `cursor-pointer ${colors.hoverClass}`
                      : ''
                  } ${colors.dividerClass}`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    {p?.picture ? (
                      <img
                        src={p.picture}
                        alt={name}
                        onClick={(e) => handleUserClick(e, ev.pubkey, p)}
                        className={`w-10 h-10 rounded-full object-cover flex-shrink-0 ${
                          onSelectUser ? 'cursor-pointer hover:opacity-85 transition' : ''
                        }`}
                      />
                    ) : (
                      <div
                        onClick={(e) => handleUserClick(e, ev.pubkey, p)}
                        className={`w-10 h-10 rounded-full bg-slate-700 text-white flex items-center justify-center text-xs font-bold flex-shrink-0 ${
                          onSelectUser ? 'cursor-pointer hover:opacity-85 transition' : ''
                        }`}
                      >
                        {name.slice(0, 2).toUpperCase()}
                      </div>
                    )}

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <div className="flex items-center gap-2 min-w-0 truncate">
                          <span
                            onClick={(e) => handleUserClick(e, ev.pubkey, p)}
                            className={`font-bold text-sm truncate ${
                              onSelectUser ? 'cursor-pointer hover:underline' : ''
                            }`}
                          >
                            {name}
                          </span>
                          <span className="text-xs opacity-50 truncate">
                            {formatNpub(ev.pubkey)}
                          </span>
                        </div>
                        <span className="text-xs opacity-50 flex-shrink-0">
                          {formatTimestamp(ev.created_at)}
                        </span>
                      </div>

                      {isNsfw && !isNsfwRevealed ? (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="mt-2 p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <AlertTriangle size={16} className="text-amber-400 flex-shrink-0" />
                            <div className="text-xs min-w-0">
                              <div className="font-bold text-amber-300 truncate">
                                NSFW コンテンツ（{nsfwReason}）
                              </div>
                              <div className="opacity-75 truncate">
                                センシティブな内容を含む可能性がある投稿です
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRevealedNsfwMap((prev) => ({ ...prev, [ev.id]: true }));
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/40 transition flex-shrink-0 cursor-pointer"
                          >
                            <Eye size={13} />
                            <span>表示する</span>
                          </button>
                        </div>
                      ) : (
                        <>
                          {isNsfw && isNsfwRevealed && (
                            <div className="mt-1 mb-1.5 flex items-center gap-2">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-400/30">
                                <AlertTriangle size={11} />
                                <span>{nsfwReason}</span>
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setRevealedNsfwMap((prev) => ({ ...prev, [ev.id]: false }));
                                }}
                                className="inline-flex items-center gap-1 text-[11px] opacity-70 hover:opacity-100 underline cursor-pointer"
                              >
                                <EyeOff size={11} />
                                <span>隠す</span>
                              </button>
                            </div>
                          )}

                          <div className="text-sm whitespace-pre-wrap break-words leading-relaxed">
                            <HashtagClickableText
                              text={ev.content}
                              tags={ev.tags}
                              onSelectHashtag={(tag) => onSelectHashtag?.(tag)}
                            />
                          </div>

                          {images.map((img, i) => (
                            <img
                              key={i}
                              src={img}
                              alt="media"
                              onClick={(e) => e.stopPropagation()}
                              className="mt-2 rounded-lg max-h-80 max-w-full object-cover"
                              onError={(e) => (e.currentTarget.style.display = 'none')}
                            />
                          ))}

                          {videos.map((vid, i) => (
                            <video
                              key={i}
                              src={vid}
                              controls
                              onClick={(e) => e.stopPropagation()}
                              className="mt-2 rounded-lg max-h-80 max-w-full w-full"
                            />
                          ))}
                        </>
                      )}

                      {mode === 'HINOTORI' && (
                        <div className="mt-1 text-[11px] opacity-50">アーカイブ表示</div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const HASHTAG_REGEX =
  /(?:^|(?<=[\s\u3000()[\]{}「」『』（）、。！？]))([#＃][^\s\u3000#＃.,!?;:'"()[\]{}<>、。！？]+)/g;

export function HashtagClickableText({
  text,
  tags,
  onSelectHashtag,
}: {
  text: string;
  tags: string[][];
  onSelectHashtag?: (tag: string) => void;
}) {
  if (!onSelectHashtag) {
    return <ParsedContent content={text} tags={tags} />;
  }

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  const regex = new RegExp(HASHTAG_REGEX.source, 'g');
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const fullTag = match[1];
    const startIndex = match.index;

    if (startIndex > lastIndex) {
      parts.push(
        <ParsedContent
          key={`t-${lastIndex}`}
          content={text.slice(lastIndex, startIndex)}
          tags={tags}
        />
      );
    }

    const cleanTag = fullTag.replace(/^[#＃]+/, '').toLowerCase();
    parts.push(
      <button
        key={`ht-${startIndex}`}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (cleanTag) onSelectHashtag(cleanTag);
        }}
        className="text-blue-400 hover:underline font-medium inline align-baseline cursor-pointer"
      >
        {fullTag}
      </button>
    );

    lastIndex = startIndex + fullTag.length;
  }

  if (lastIndex < text.length) {
    parts.push(
      <ParsedContent
        key={`t-${lastIndex}`}
        content={text.slice(lastIndex)}
        tags={tags}
      />
    );
  }

  return <>{parts.length > 0 ? parts : <ParsedContent content={text} tags={tags} />}</>;
}
