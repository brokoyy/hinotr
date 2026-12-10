import React, { useState, useEffect } from 'react';
import { nip19 } from 'nostr-tools';
import type { Event as NostrEvent } from 'nostr-tools';
import {
  MessageCircle,
  Repeat2,
  Star,
  CornerUpLeft,
  Zap,
} from 'lucide-react';
import type { AppMode, TimelinePost } from '../types/nostr';
import {
  pool,
  DEFAULT_RELAYS,
  getReadRelays,
  getWriteRelays,
  normalizeRelayUrl,
  signNostrEvent,
  buildClientTag,
  type StoredAuth,
} from '../lib/nostr';
import {
  pickRandomCustomReaction,
  parseStoredReaction,
  serializeStoredReaction,
  resolveReactionImageUrl,
  type StoredReactionInfo,
} from '../lib/customReactions';
import { PostContent } from './post/PostContent';
import { RepostChoiceModal } from './post/RepostChoiceModal';
import { PostComposerModal, type ComposerMode } from './post/PostComposerModal';
import { ZapModal } from './ZapModal';

export interface PostCardPost extends TimelinePost {
  repostedBy?: {
    repostEventId: string;
    pubkey: string;
    created_at: number;
  };
  reactions?: NostrEvent[];
}

interface Profile {
  name?: string;
  display_name?: string;
  picture?: string;
  about?: string;
  banner?: string;
  nip05?: string;
  website?: string;
  lud16?: string;
}

interface PostCardProps {
  post: PostCardPost;
  onOpenThread?: (post: PostCardPost) => void;
  onSelectHashtag?: (tag: string) => void;
  onSelectUser?: (pubkey: string, profile?: Profile | null) => void;
  mode: AppMode;
  auth?: StoredAuth | null;
}

const ANY_NOSTR_BEACON_REGEX =
  /(?:nostr:)?(?:nevent1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+|note1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+|naddr1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)/i;

function formatZapAmount(sats: number): string {
  if (sats >= 1000) {
    const k = sats / 1000;
    const rounded = Math.round(k * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}k`;
  }
  return sats.toLocaleString();
}

function getPublishTargetRelays(): string[] {
  const writeRelays = getWriteRelays();
  return Array.from(
    new Set([...writeRelays, ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
  );
}

function getReplyTargetEventId(tags: string[][] | undefined): string | undefined {
  if (!Array.isArray(tags)) return undefined;
  const eTags = tags.filter((t) => t[0] === 'e' && t[1]);
  if (eTags.length > 0) {
    const replyTag = eTags.find((t) => t[3] === 'reply');
    if (replyTag) return replyTag[1];
    const nonMentionTag = eTags.find((t) => t[3] !== 'mention');
    if (nonMentionTag) return nonMentionTag[1];
    return eTags[eTags.length - 1][1];
  }
  const upperETags = tags.filter((t) => t[0] === 'E' && t[1]);
  if (upperETags.length > 0) {
    return upperETags[upperETags.length - 1][1];
  }
  return undefined;
}

function getReplyTargetPubkey(tags: string[][] | undefined): string | undefined {
  if (!Array.isArray(tags)) return undefined;
  const pTags = tags.filter((t) => t[0] === 'p' && t[1]);
  if (pTags.length > 0) {
    return pTags[pTags.length - 1][1];
  }
  return undefined;
}

function hasQuoteReference(post: TimelinePost): boolean {
  if (Array.isArray(post.tags) && post.tags.some((t) => t[0] === 'q' && t[1])) {
    return true;
  }
  if (Array.isArray(post.tags) && post.tags.some((t) => t[0] === 'e' && t[3] === 'mention')) {
    return true;
  }
  return ANY_NOSTR_BEACON_REGEX.test(post.content || '');
}

export function PostCard({
  post,
  onOpenThread,
  onSelectHashtag,
  onSelectUser,
  mode,
  auth,
}: PostCardProps) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [reposterProfile, setReposterProfile] = useState<Profile | null>(null);
  const [replyTargetProfile, setReplyTargetProfile] = useState<Profile | null>(null);
  const [replyTargetPubkey, setReplyTargetPubkey] = useState<string | null>(null);
  const [replyCount, setReplyCount] = useState<number>(0);
  const [repostCount, setRepostCount] = useState<number>(0);

  const fetchedReactions: NostrEvent[] = (post as any).reactions || [];
  const [fetchedExtraReactions, setFetchedExtraReactions] = useState<NostrEvent[]>([]);
  const [myReaction, setMyReaction] = useState<StoredReactionInfo | null>(() => {
    try {
      return parseStoredReaction(localStorage.getItem(`hinotr_reaction_${post.id}`));
    } catch {
      return null;
    }
  });
  const [resolvedPubkey, setResolvedPubkey] = useState<string | null>(auth?.pubkey ?? null);

  useEffect(() => {
    try {
      setMyReaction(parseStoredReaction(localStorage.getItem(`hinotr_reaction_${post.id}`)));
    } catch {
      setMyReaction(null);
    }
  }, [post.id]);

  const [isReacting, setIsReacting] = useState(false);
  const [hasReposted, setHasReposted] = useState(false);
  const [isReposting, setIsReposting] = useState(false);
  const [isRepostModalOpen, setIsRepostModalOpen] = useState(false);

  const [isZapModalOpen, setIsZapModalOpen] = useState(false);
  const [zappedSatsTotal, setZappedSatsTotal] = useState<number>(0);

  const [composerMode, setComposerMode] = useState<ComposerMode>(null);

  const activePubkey = auth?.pubkey ?? resolvedPubkey;

  useEffect(() => {
    if (auth?.pubkey) {
      setResolvedPubkey(auth.pubkey);
      return;
    }
    if ((window as any).nostr?.getPublicKey) {
      (window as any).nostr
        .getPublicKey()
        .then((pk: string) => {
          if (pk) setResolvedPubkey(pk);
        })
        .catch(() => {});
    }
  }, [auth?.pubkey]);

  useEffect(() => {
    let isMounted = true;
    const relays = Array.from(
      new Set([...getReadRelays(), ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
    );

    setReplyTargetProfile(null);
    setReplyTargetPubkey(null);

    const fetchAuthorProfile = async () => {
      try {
        const events = await pool.querySync(relays, {
          kinds: [0],
          authors: [post.pubkey],
          limit: 1,
        } as any);
        if (isMounted && events.length > 0) {
          try {
            const parsed = JSON.parse(events[0].content);
            setProfile({
              name: parsed.name,
              display_name: parsed.display_name,
              picture: parsed.picture,
              about: parsed.about,
              banner: parsed.banner,
              nip05: parsed.nip05,
              website: parsed.website,
              lud16: parsed.lud16,
            });
          } catch {}
        }
      } catch {}
    };

    const fetchReposterProfile = async () => {
      if (!post.repostedBy?.pubkey) return;
      try {
        const events = await pool.querySync(relays, {
          kinds: [0],
          authors: [post.repostedBy.pubkey],
          limit: 1,
        } as any);
        if (isMounted && events.length > 0) {
          try {
            const parsed = JSON.parse(events[0].content);
            setReposterProfile({
              name: parsed.name,
              display_name: parsed.display_name,
              picture: parsed.picture,
            });
          } catch {}
        }
      } catch {}
    };

    const fetchReplyInfo = async () => {
      if (hasQuoteReference(post)) return;

      const targetEventId = getReplyTargetEventId(post.tags);
      let targetPk = getReplyTargetPubkey(post.tags) || null;

      try {
        if (targetEventId) {
          const parentEvents = await pool.querySync(relays, {
            ids: [targetEventId],
            limit: 1,
          } as any);
          if (isMounted && parentEvents.length > 0) {
            targetPk = parentEvents[0].pubkey;
          }
        }

        if (!isMounted || !targetPk) return;
        setReplyTargetPubkey(targetPk);

        const pEvents = await pool.querySync(relays, {
          kinds: [0],
          authors: [targetPk],
          limit: 1,
        } as any);

        if (isMounted && pEvents.length > 0) {
          try {
            const parsed = JSON.parse(pEvents[0].content);
            setReplyTargetProfile({
              name: parsed.name,
              display_name: parsed.display_name,
              picture: parsed.picture,
            });
          } catch {}
        }
      } catch {}
    };

    const fetchCounts = async () => {
      try {
        const [replies, reposts, kind7Reactions] = await Promise.all([
          pool.querySync(relays, {
            '#e': [post.id],
            kinds: [1, 1111],
            limit: 100,
          } as any),
          pool.querySync(relays, {
            '#e': [post.id],
            kinds: [6],
            limit: 100,
          } as any),
          pool.querySync(relays, {
            '#e': [post.id],
            kinds: [7],
            limit: 100,
          } as any),
        ]);

        if (!isMounted) return;

        setReplyCount(replies.length);
        setRepostCount(reposts.length);

        const mergedMap = new Map<string, NostrEvent>();
        for (const r of [...fetchedReactions, ...kind7Reactions]) {
          if (r?.id) mergedMap.set(r.id, r);
        }
        const allRx = Array.from(mergedMap.values());
        setFetchedExtraReactions(allRx);

        if (activePubkey) {
          const mine = allRx.find((r) => r.pubkey === activePubkey);
          if (mine) {
            const emojiTag = mine.tags?.find((t) => t[0] === 'emoji' && t[1] && t[2]);
            const restored: StoredReactionInfo = {
              shortcode: emojiTag?.[1],
              content: mine.content,
              url: emojiTag?.[2] || resolveReactionImageUrl(mine.content, mine.tags),
              localFallbackUrl: resolveReactionImageUrl(mine.content, mine.tags, true),
            };
            setMyReaction(restored);
            try {
              localStorage.setItem(`hinotr_reaction_${post.id}`, serializeStoredReaction(restored));
            } catch {}
          }
        }
      } catch {}
    };

    fetchAuthorProfile();
    fetchReposterProfile();
    fetchReplyInfo();
    fetchCounts();

    return () => {
      isMounted = false;
    };
  }, [post, post.id, post.pubkey, post.tags, post.repostedBy?.pubkey, activePubkey]);

  const formatPubkey = (hex: string) => {
    try {
      const npub = nip19.npubEncode(hex);
      return `@${npub.slice(0, 8)}...${npub.slice(-4)}`;
    } catch {
      return `@${hex.slice(0, 6)}...`;
    }
  };

  const formatTime = (ts: number) => {
    const d = new Date(ts * 1000);
    return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(
      d.getDate()
    ).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(
      d.getMinutes()
    ).padStart(2, '0')}`;
  };

  const getClientName = (tags: string[][] | undefined): string | null => {
    if (!Array.isArray(tags)) return null;
    const clientTag = tags.find((tag) => tag[0] === 'client');
    return clientTag?.[1] || null;
  };

  const handleUserClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onSelectUser?.(post.pubkey, profile);
  };

  const handleOpenZapModal = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsZapModalOpen(true);
  };

  const handleReactionClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (mode === 'HINOTORI' || isReacting) return;

    const picked = pickRandomCustomReaction();
    const nextReaction: StoredReactionInfo = {
      shortcode: picked.shortcode,
      content: picked.content,
      url: picked.url,
      localFallbackUrl: picked.localFallbackUrl,
    };
    const prevReaction = myReaction;

    setIsReacting(true);
    setMyReaction(nextReaction);
    try {
      localStorage.setItem(`hinotr_reaction_${post.id}`, serializeStoredReaction(nextReaction));
    } catch {}

    try {
      const template = {
        kind: 7,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['e', post.id],
          ['p', post.pubkey],
          ['emoji', picked.shortcode, picked.url],
          buildClientTag(),
        ],
        content: picked.content,
      };

      const signedEvent = await signNostrEvent(template, auth);
      if (!signedEvent) {
        throw new Error('リアクションイベントの署名に失敗しました。');
      }

      await Promise.allSettled(pool.publish(getPublishTargetRelays(), signedEvent as any));
      setFetchedExtraReactions((prev) => [...prev, signedEvent]);
    } catch (err) {
      console.error('リアクション失敗:', err);
      setMyReaction(prevReaction);
      try {
        if (prevReaction) {
          localStorage.setItem(`hinotr_reaction_${post.id}`, serializeStoredReaction(prevReaction));
        } else {
          localStorage.removeItem(`hinotr_reaction_${post.id}`);
        }
      } catch {}
      alert('リアクションの送信に失敗しました。ログイン状態を確認してください。');
    } finally {
      setIsReacting(false);
    }
  };

  const executeDirectRepost = async () => {
    if (mode === 'HINOTORI' || isReposting) return;

    setIsReposting(true);
    try {
      const { repostedBy: _ignored, reactions: _r, ...cleanEvent } = post as any;
      const template = {
        kind: 6,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['e', post.id],
          ['p', post.pubkey],
          buildClientTag(),
        ],
        content: JSON.stringify(cleanEvent),
      };

      const signedEvent = await signNostrEvent(template, auth);
      if (!signedEvent) {
        throw new Error('リポストイベントの署名に失敗しました。');
      }

      await Promise.allSettled(pool.publish(getPublishTargetRelays(), signedEvent as any));
      setHasReposted(true);
      setRepostCount((prev) => prev + 1);
    } catch (err) {
      console.error('リポスト失敗:', err);
      alert('リポストに失敗しました。ログイン状態を確認してください。');
    } finally {
      setIsReposting(false);
    }
  };

  const displayName = profile?.display_name || profile?.name || post.pubkey.slice(0, 8);
  const handleName = profile?.name ? `@${profile.name}` : formatPubkey(post.pubkey);
  const reposterName = post.repostedBy
    ? reposterProfile?.display_name ||
      reposterProfile?.name ||
      post.repostedBy.pubkey.slice(0, 8)
    : null;
  const isQuote = hasQuoteReference(post);
  const isReplyPost =
    !isQuote && Boolean(getReplyTargetEventId(post.tags) || replyTargetPubkey);
  const replyToLabel = replyTargetProfile
    ? replyTargetProfile.display_name || replyTargetProfile.name
    : replyTargetPubkey
      ? formatPubkey(replyTargetPubkey)
      : null;
  const clientName = getClientName(post.tags);

  const hasMyOnRelay = activePubkey
    ? fetchedExtraReactions.some((r) => r.pubkey === activePubkey)
    : false;
  const finalDisplayCount =
    myReaction && !hasMyOnRelay
      ? fetchedExtraReactions.length + 1
      : fetchedExtraReactions.length;

  const hasReplyCount = replyCount > 0;
  const hasRepostCount = repostCount > 0;
  const hasReactionBadge = Boolean(myReaction) || finalDisplayCount > 0;

  const handleCardClick = () => {
    const selection = window.getSelection?.();
    if (selection && selection.toString().trim().length > 0) return;
    onOpenThread?.(post);
  };

  return (
    <article
      onClick={handleCardClick}
      className="p-4 border-b border-slate-200 dark:border-slate-800/80 hover:bg-slate-50/70 dark:hover:bg-white/[0.04] transition-colors cursor-pointer min-w-0"
    >
      {reposterName && (
        <div className="flex items-center gap-1.5 text-xs opacity-60 mb-2 pl-9 truncate">
          <Repeat2 size={13} strokeWidth={1.8} className="text-green-500 flex-shrink-0" />
          <span className="truncate">{reposterName} さんがリポスト</span>
        </div>
      )}

      <div className="flex items-start gap-3 min-w-0">
        {profile?.picture ? (
          <img
            src={profile.picture}
            alt={displayName}
            onClick={handleUserClick}
            className="w-10 h-10 rounded-full object-cover flex-shrink-0 cursor-pointer hover:opacity-85 transition"
          />
        ) : (
          <div
            onClick={handleUserClick}
            className="w-10 h-10 rounded-full bg-slate-700 text-white flex items-center justify-center text-xs font-bold flex-shrink-0 cursor-pointer hover:opacity-85 transition"
          >
            {displayName.slice(0, 2).toUpperCase()}
          </div>
        )}

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0 truncate">
              <span className="font-bold text-sm truncate">{displayName}</span>
              <span className="text-xs opacity-60 truncate">{handleName}</span>
            </div>
            <span className="text-xs opacity-50 flex-shrink-0">
              {formatTime(post.created_at)}
            </span>
          </div>

          {isReplyPost && (
            <div className="flex items-center gap-1 text-xs text-blue-400/90 mt-0.5 truncate">
              <CornerUpLeft size={12} strokeWidth={2} className="flex-shrink-0" />
              <span className="truncate">
                {replyToLabel ? `${replyToLabel} さんへの返信` : '返信'}
              </span>
            </div>
          )}

          <div className="mt-1.5 text-sm">
            <PostContent
              content={post.content}
              tags={post.tags}
              onSelectHashtag={onSelectHashtag}
              onOpenThread={onOpenThread as any}
            />
          </div>

          {mode === 'PHANTOM' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center justify-between gap-2 mt-3 text-xs opacity-80 min-w-0"
            >
              <div className="flex items-center min-w-0">
                <div className="w-20 flex items-center flex-shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setComposerMode('reply');
                    }}
                    aria-label="返信"
                    title="返信"
                    className={`flex items-center justify-center h-8 rounded-full border border-slate-700 hover:border-slate-500 hover:text-blue-500 transition-colors flex-shrink-0 ${
                      hasReplyCount ? 'gap-1.5 px-2.5' : 'w-8'
                    }`}
                  >
                    <MessageCircle size={14} strokeWidth={1.8} />
                    {hasReplyCount && (
                      <span className="text-xs font-bold leading-none">{replyCount}</span>
                    )}
                  </button>
                </div>

                <div className="w-20 flex items-center flex-shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsRepostModalOpen(true);
                    }}
                    disabled={isReposting}
                    aria-label={hasReposted ? 'リポスト済' : 'リポスト'}
                    title={hasReposted ? 'リポスト済' : 'リポスト'}
                    className={`flex items-center justify-center h-8 rounded-full border transition-colors flex-shrink-0 ${
                      hasRepostCount ? 'gap-1.5 px-2.5' : 'w-8'
                    } ${
                      hasReposted
                        ? 'border-green-500 text-green-500 bg-green-500/10'
                        : 'border-slate-700 hover:border-slate-500 hover:text-green-500'
                    }`}
                  >
                    <Repeat2 size={14} strokeWidth={1.8} />
                    {hasRepostCount && (
                      <span className="text-xs font-bold leading-none">{repostCount}</span>
                    )}
                  </button>
                </div>

                <div className="w-20 flex items-center flex-shrink-0">
                  <button
                    type="button"
                    onClick={handleReactionClick}
                    disabled={isReacting}
                    aria-label="リアクション"
                    title="リアクション"
                    className={`flex items-center justify-center h-8 rounded-full border transition-colors flex-shrink-0 ${
                      hasReactionBadge ? 'gap-1.5 px-2.5' : 'w-8'
                    } ${
                      myReaction
                        ? 'border-red-500 text-red-500 bg-red-500/10'
                        : 'border-slate-700 hover:border-slate-500 hover:text-amber-400'
                    }`}
                  >
                    {myReaction ? (
                      myReaction.url || myReaction.localFallbackUrl ? (
                        <img
                          src={myReaction.url || myReaction.localFallbackUrl}
                          alt={myReaction.content}
                          className="w-4 h-4 object-contain"
                          onError={(e) => {
                            if (
                              myReaction.localFallbackUrl &&
                              e.currentTarget.src !==
                                window.location.origin + myReaction.localFallbackUrl
                            ) {
                              e.currentTarget.src = myReaction.localFallbackUrl;
                            }
                          }}
                        />
                      ) : (
                        <span className="leading-none">{myReaction.content}</span>
                      )
                    ) : (
                      <Star size={14} strokeWidth={1.8} />
                    )}
                    {finalDisplayCount > 0 && (
                      <span className="text-xs font-bold leading-none">{finalDisplayCount}</span>
                    )}
                  </button>
                </div>

                <div className="w-20 flex items-center flex-shrink-0">
                  <button
                    type="button"
                    onClick={handleOpenZapModal}
                    aria-label="Zap"
                    title={profile?.lud16 ? `Zap (${profile.lud16})` : 'Zap'}
                    className={`flex items-center justify-center h-8 rounded-full border transition-colors flex-shrink-0 ${
                      zappedSatsTotal > 0
                        ? 'gap-1 px-2.5 border-amber-400 text-amber-400 bg-amber-400/10'
                        : 'w-8 border-slate-700 hover:border-amber-400 hover:text-amber-400'
                    }`}
                  >
                    <Zap size={14} strokeWidth={1.9} />
                    {zappedSatsTotal > 0 && (
                      <span className="text-[11px] font-mono font-bold leading-none">
                        {formatZapAmount(zappedSatsTotal)}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {clientName && (
                <span className="opacity-60 text-[11px] truncate max-w-[110px] flex-shrink-0 ml-auto">
                  via <span className="font-semibold">{clientName}</span>
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <ZapModal
        isOpen={isZapModalOpen}
        onClose={() => setIsZapModalOpen(false)}
        recipientPubkey={post.pubkey}
        recipientName={displayName}
        recipientLud16={profile?.lud16}
        targetEvent={post}
        auth={auth}
        isDark={true}
        onSuccess={(amountSats) => {
          setZappedSatsTotal((prev) => prev + amountSats);
        }}
      />

      <RepostChoiceModal
        isOpen={isRepostModalOpen}
        onClose={() => setIsRepostModalOpen(false)}
        onDirectRepost={executeDirectRepost}
        onQuoteRepost={() => {
          setComposerMode('quote');
        }}
      />

      <PostComposerModal
        composerMode={composerMode}
        targetEvent={composerMode ? post : null}
        targetDisplayName={displayName}
        mode={mode}
        auth={auth}
        onClose={() => setComposerMode(null)}
        onPublished={({ composerMode: sentMode }) => {
          if (sentMode === 'reply') {
            setReplyCount((prev) => prev + 1);
          } else if (sentMode === 'quote') {
            setHasReposted(true);
            setRepostCount((prev) => prev + 1);
          }
        }}
      />
    </article>
  );
}
