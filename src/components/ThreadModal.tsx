import { useState, useEffect } from 'react';
import { nip19 } from 'nostr-tools';
import type { Event as NostrEvent } from 'nostr-tools';
import {
  MessageCircle,
  Repeat2,
  Star,
  Heart,
  Zap,
  AlertTriangle,
  Eye,
  EyeOff,
} from 'lucide-react';
import type { AppMode, TimelinePost, Theme } from '../types/nostr';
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
  loadProfilePicturesSetting,
  AVATAR_SETTINGS_CHANGED_EVENT,
} from '../lib/avatarSettings';
import {
  pickRandomCustomReaction,
  parseStoredReaction,
  serializeStoredReaction,
  resolveReactionImageUrl,
  type StoredReactionInfo,
} from '../lib/customReactions';
import { useBackButton } from '../hooks/useBackButton';
import { DummyAvatar } from './DummyAvatar';
import { PostContent } from './post/PostContent';
import { RepostChoiceModal } from './post/RepostChoiceModal';
import { PostComposerModal, type ComposerMode } from './post/PostComposerModal';
import { ZapModal } from './ZapModal';

interface ThreadModalProps {
  post:
    | (TimelinePost & {
        repostedBy?: { repostEventId: string; pubkey: string; created_at: number };
      })
    | null;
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
  lud16?: string;
}

const ANY_NOSTR_BEACON_REGEX =
  /(?:nostr:)?(?:nevent1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+|note1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+|naddr1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)/i;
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

function formatZapAmount(sats: number): string {
  if (sats >= 1000) {
    const k = sats / 1000;
    const rounded = Math.round(k * 10) / 10;
    return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}k`;
  }
  return sats.toLocaleString();
}

function getReplyTargetId(ev: NostrEvent): string | undefined {
  const eTags = ev.tags.filter((t) => t[0] === 'e' && t[1]);
  if (eTags.length > 0) {
    const replyTag = eTags.find((t) => t[3] === 'reply');
    if (replyTag) return replyTag[1];
    const nonMentionTag = eTags.find((t) => t[3] !== 'mention');
    if (nonMentionTag) return nonMentionTag[1];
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

function hasQuoteReference(ev: NostrEvent): boolean {
  if (Array.isArray(ev.tags) && ev.tags.some((t) => t[0] === 'q' && t[1])) {
    return true;
  }
  if (Array.isArray(ev.tags) && ev.tags.some((t) => t[0] === 'e' && t[3] === 'mention')) {
    return true;
  }
  return ANY_NOSTR_BEACON_REGEX.test(ev.content || '');
}

function getClientName(tags: string[][] | undefined): string | null {
  if (!Array.isArray(tags)) return null;
  const clientTag = tags.find((tag) => tag[0] === 'client');
  return clientTag?.[1] || null;
}

function normalizeReactionContent(rawContent: string): string {
  const trimmed = (rawContent || '').trim();
  if (!trimmed || trimmed === '+') return '__HEART__';
  return trimmed;
}

function getPublishTargetRelays(): string[] {
  const writeRelays = getWriteRelays();
  return Array.from(
    new Set([...writeRelays, ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
  );
}

export function ThreadModal({
  post,
  onClose,
  onSelectHashtag,
  onOpenThread,
  onSelectUser,
  mode,
  theme,
  auth,
}: ThreadModalProps) {
  const { closeFromUi } = useBackButton(Boolean(post), onClose);

  const [focusedPost, setFocusedPost] = useState<NostrEvent | null>(post);
  const [parentEvents, setParentEvents] = useState<NostrEvent[]>([]);
  const [childReplies, setChildReplies] = useState<NostrEvent[]>([]);
  const [reactions, setReactions] = useState<NostrEvent[]>([]);
  const [reposts, setReposts] = useState<NostrEvent[]>([]);
  const [allThreadReactions, setAllThreadReactions] = useState<Record<string, NostrEvent[]>>({});
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [loading, setLoading] = useState(false);
  const [loadProfilePictures, setLoadProfilePictures] = useState<boolean>(() =>
    loadProfilePicturesSetting()
  );

  const [revealedNsfwMap, setRevealedNsfwMap] = useState<Record<string, boolean>>({});

  const [myReactionsMap, setMyReactionsMap] = useState<Record<string, StoredReactionInfo>>({});
  const [repostedMap, setRepostedMap] = useState<Record<string, boolean>>({});
  const [reactingId, setReactingId] = useState<string | null>(null);
  const [repostingId, setRepostingId] = useState<string | null>(null);

  const [zapTargetEvent, setZapTargetEvent] = useState<NostrEvent | null>(null);
  const [zappedSatsMap, setZappedSatsMap] = useState<Record<string, number>>({});

  const [repostTargetEvent, setRepostTargetEvent] = useState<NostrEvent | null>(null);

  const [composerMode, setComposerMode] = useState<ComposerMode>(null);
  const [composerTargetEvent, setComposerTargetEvent] = useState<NostrEvent | null>(null);

  useEffect(() => {
    const handleAvatarSettingChanged = (event: Event) => {
      const customEvent = event as CustomEvent<boolean>;
      if (typeof customEvent.detail === 'boolean') {
        setLoadProfilePictures(customEvent.detail);
      } else {
        setLoadProfilePictures(loadProfilePicturesSetting());
      }
    };

    window.addEventListener(AVATAR_SETTINGS_CHANGED_EVENT, handleAvatarSettingChanged);
    return () => {
      window.removeEventListener(AVATAR_SETTINGS_CHANGED_EVENT, handleAvatarSettingChanged);
    };
  }, []);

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
    setAllThreadReactions({});

    const relays = Array.from(
      new Set([...getReadRelays(), ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
    );

    const loadThread = async () => {
      try {
        const directParentId = getReplyTargetId(focusedPost);
        const rootId = getRootEventId(focusedPost);
        const parentIds = Array.from(
          new Set(
            [directParentId, rootId].filter(
              (id): id is string => Boolean(id) && id !== focusedPost.id
            )
          )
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

        const repostsPromise = pool.querySync(relays, {
          '#e': [focusedPost.id],
          kinds: [6],
          limit: 50,
        } as any);

        const [fetchedParents, fetchedReplies, fetchedReposts] = await Promise.all([
          parentPromise,
          repliesPromise,
          repostsPromise,
        ]);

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

        const allEventIds = Array.from(
          new Set([
            focusedPost.id,
            ...sortedParents.map((e) => e.id),
            ...sortedReplies.map((e) => e.id),
          ])
        );

        const fetchedAllReactions =
          allEventIds.length > 0
            ? await pool.querySync(relays, {
                '#e': allEventIds,
                kinds: [7],
                limit: 200,
              } as any)
            : [];

        if (!isMounted) return;

        const reactionsByTarget: Record<string, NostrEvent[]> = {};
        for (const evId of allEventIds) {
          reactionsByTarget[evId] = [];
        }
        for (const r of fetchedAllReactions) {
          const eTags = r.tags?.filter((t) => t[0] === 'e' && t[1]) || [];
          const targetId = eTags.length > 0 ? eTags[eTags.length - 1][1] : undefined;
          if (targetId && reactionsByTarget[targetId]) {
            if (!reactionsByTarget[targetId].some((existing) => existing.id === r.id)) {
              reactionsByTarget[targetId].push(r);
            }
          }
        }

        const focusedReactions = reactionsByTarget[focusedPost.id] || [];

        const initialMyReactions: Record<string, StoredReactionInfo> = {};
        for (const evId of allEventIds) {
          try {
            const saved = parseStoredReaction(localStorage.getItem(`hinotr_reaction_${evId}`));
            if (saved) initialMyReactions[evId] = saved;
          } catch {}
          if (auth?.pubkey) {
            const mine = (reactionsByTarget[evId] || []).find((r) => r.pubkey === auth.pubkey);
            if (mine) {
              const emojiTag = mine.tags?.find((t) => t[0] === 'emoji' && t[1] && t[2]);
              const restored: StoredReactionInfo = {
                shortcode: emojiTag?.[1],
                content: mine.content,
                url: emojiTag?.[2] || resolveReactionImageUrl(mine.content, mine.tags),
                localFallbackUrl: resolveReactionImageUrl(mine.content, mine.tags, true),
              };
              initialMyReactions[evId] = restored;
              try {
                localStorage.setItem(`hinotr_reaction_${evId}`, serializeStoredReaction(restored));
              } catch {}
            }
          }
        }

        setParentEvents(sortedParents);
        setChildReplies(sortedReplies);
        setReactions(focusedReactions);
        setAllThreadReactions(reactionsByTarget);
        setMyReactionsMap((prev) => ({ ...prev, ...initialMyReactions }));
        setReposts(fetchedReposts);

        const pubkeysToFetch = new Set<string>([
          focusedPost.pubkey,
          ...sortedParents.map((e) => e.pubkey),
          ...sortedReplies.map((e) => e.pubkey),
          ...fetchedAllReactions.map((e) => e.pubkey),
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
                lud16: parsed.lud16,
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

  const handleReactionClick = async (targetEv: NostrEvent) => {
    if (reactingId === targetEv.id) return;

    const picked = pickRandomCustomReaction(mode);
    const nextReaction: StoredReactionInfo = {
      shortcode: picked.shortcode,
      content: picked.content,
      url: picked.url,
      localFallbackUrl: picked.localFallbackUrl,
    };
    const prevReaction = myReactionsMap[targetEv.id];

    setReactingId(targetEv.id);
    setMyReactionsMap((prev) => ({ ...prev, [targetEv.id]: nextReaction }));
    try {
      localStorage.setItem(`hinotr_reaction_${targetEv.id}`, serializeStoredReaction(nextReaction));
    } catch {}

    try {
      const template = {
        kind: 7,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['e', targetEv.id],
          ['p', targetEv.pubkey],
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

      setAllThreadReactions((prev) => ({
        ...prev,
        [targetEv.id]: [...(prev[targetEv.id] || []), signedEvent],
      }));
      if (targetEv.id === focusedPost.id) {
        setReactions((prev) => [...prev, signedEvent]);
      }
    } catch (e) {
      console.error('リアクション失敗:', e);
      setMyReactionsMap((prev) => {
        const copy = { ...prev };
        if (prevReaction) {
          copy[targetEv.id] = prevReaction;
        } else {
          delete copy[targetEv.id];
        }
        return copy;
      });
      try {
        if (prevReaction) {
          localStorage.setItem(`hinotr_reaction_${targetEv.id}`, serializeStoredReaction(prevReaction));
        } else {
          localStorage.removeItem(`hinotr_reaction_${targetEv.id}`);
        }
      } catch {}
      alert('リアクションの送信に失敗しました。ログイン状態を確認してください。');
    } finally {
      setReactingId(null);
    }
  };

  const executeDirectRepost = async (targetEv: NostrEvent) => {
    if (repostingId === targetEv.id) return;

    setRepostingId(targetEv.id);
    try {
      const {
        repostedBy: _ignored,
        reactions: _r,
        timelineKey: _tk,
        sortTimestamp: _st,
        ...cleanEvent
      } = targetEv as any;
      const template = {
        kind: 6,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['e', targetEv.id],
          ['p', targetEv.pubkey],
          buildClientTag(),
        ],
        content: JSON.stringify(cleanEvent),
      };
      const signedEvent = await signNostrEvent(template, auth);
      if (!signedEvent) {
        throw new Error('リポストイベントの署名に失敗しました。');
      }
      await Promise.allSettled(pool.publish(getPublishTargetRelays(), signedEvent as any));
      setRepostedMap((prev) => ({ ...prev, [targetEv.id]: true }));
      if (targetEv.id === focusedPost.id) {
        setReposts((prev) => [...prev, signedEvent]);
      }
    } catch (e) {
      console.error('リポスト失敗:', e);
      alert('リポストに失敗しました。ログイン状態を確認してください。');
    } finally {
      setRepostingId(null);
    }
  };

  const openComposer = (nextMode: Exclude<ComposerMode, null>, targetEv: NostrEvent) => {
    setComposerMode(nextMode);
    setComposerTargetEvent(targetEv);
  };

  const groupedReactions = (() => {
    const map = new Map<
      string,
      { label: string; emojiUrl?: string; fallbackUrl?: string; events: NostrEvent[] }
    >();
    for (const r of reactions) {
      const label = normalizeReactionContent(r.content);
      const emojiUrl = label !== '__HEART__' ? resolveReactionImageUrl(r.content, r.tags) : undefined;
      const fallbackUrl =
        label !== '__HEART__' ? resolveReactionImageUrl(r.content, r.tags, true) : undefined;

      const current = map.get(label);
      if (current) {
        current.events.push(r);
        if (!current.emojiUrl && emojiUrl) current.emojiUrl = emojiUrl;
        if (!current.fallbackUrl && fallbackUrl) current.fallbackUrl = fallbackUrl;
      } else {
        map.set(label, { label, emojiUrl, fallbackUrl, events: [r] });
      }
    }
    return Array.from(map.values());
  })();

  const handleSelectPost = (ev: NostrEvent) => {
    if (ev.id === focusedPost.id) return;
    const selection = window.getSelection?.();
    if (selection && selection.toString().trim().length > 0) return;
    setFocusedPost(ev);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenQuotedThread = (targetEv: TimelinePost) => {
    if (onOpenThread) {
      onOpenThread(targetEv);
      return;
    }
    handleSelectPost(targetEv);
  };

  const handleAvatarClick = (e: React.MouseEvent, pk: string, prof?: Profile | null) => {
    e.stopPropagation();
    onSelectUser?.(pk, prof ?? null);
  };

  const renderPostItem = (ev: NostrEvent, isMain = false) => {
    const p = profiles[ev.pubkey];
    const name = getDisplayName(ev.pubkey);
    const handle = getHandle(ev.pubkey);
    const targetId = getReplyTargetId(ev);
    const parentEv = !hasQuoteReference(ev)
      ? parentEvents.find((pe) => pe.id === targetId)
      : undefined;
    const replyToName = parentEv ? getDisplayName(parentEv.pubkey) : null;
    const clientName = getClientName(ev.tags);

    const nsfwReason = getContentWarningReason(ev);
    const isNsfw = Boolean(nsfwReason);
    const isNsfwRevealed = Boolean(revealedNsfwMap[ev.id]);

    const evReactions = allThreadReactions[ev.id] || [];
    const myReaction = myReactionsMap[ev.id];
    const hasMyOnRelay = auth?.pubkey ? evReactions.some((r) => r.pubkey === auth.pubkey) : false;
    const reactionCount =
      myReaction && !hasMyOnRelay ? evReactions.length + 1 : evReactions.length;
    const hasReposted = Boolean(repostedMap[ev.id]);
    const hasReactionBadge = Boolean(myReaction) || reactionCount > 0;
    const zappedSats = zappedSatsMap[ev.id] || 0;

    const itemReplyCount = isMain ? childReplies.length : 0;
    const itemRepostCount = isMain ? reposts.length : 0;
    const hasItemReplyCount = itemReplyCount > 0;
    const hasItemRepostCount = itemRepostCount > 0;

    return (
      <div
        key={ev.id}
        onClick={() => {
          if (isNsfw && !isNsfwRevealed) return;
          handleSelectPost(ev);
        }}
        className={`p-4 border-b transition ${
          !isMain && !(isNsfw && !isNsfwRevealed)
            ? isDark
              ? 'cursor-pointer hover:bg-white/[0.03]'
              : 'cursor-pointer hover:bg-black/[0.02]'
            : ''
        } ${
          isMain
            ? isDark
              ? 'bg-white/[0.03] border-slate-800'
              : 'bg-black/[0.02] border-slate-200'
            : isDark
              ? 'border-slate-800/80'
              : 'border-slate-200/80'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          {loadProfilePictures && p?.picture ? (
            <img
              src={p.picture}
              alt={name}
              onClick={(e) => handleAvatarClick(e, ev.pubkey, p)}
              className="w-10 h-10 rounded-full object-cover flex-shrink-0 cursor-pointer hover:opacity-85 transition"
            />
          ) : (
            <DummyAvatar
              pubkey={ev.pubkey}
              alt={name}
              onClick={(e) => handleAvatarClick(e, ev.pubkey, p)}
              className="w-10 h-10 rounded-full object-cover flex-shrink-0 cursor-pointer hover:opacity-85 transition"
            />
          )}

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                <span className="font-bold text-sm truncate">{name}</span>
                {!isMain && <span className="text-xs opacity-60 truncate">{handle}</span>}
              </div>
              <span className="text-xs opacity-50 flex-shrink-0">
                {formatShortTime(ev.created_at)}
              </span>
            </div>

            {isMain && <div className="text-xs opacity-60 mt-0.5 truncate">{handle}</div>}

            {replyToName && (
              <div className="text-xs opacity-60 mt-0.5 truncate">To @{replyToName}</div>
            )}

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
                  <div className="mt-1.5 flex items-center gap-2">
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

                <div className="mt-1.5">
                  <PostContent
                    content={ev.content}
                    tags={ev.tags}
                    isMain={isMain}
                    onSelectHashtag={onSelectHashtag}
                    onOpenThread={handleOpenQuotedThread}
                    onSelectUser={onSelectUser as any}
                  />
                </div>
              </>
            )}

            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center justify-between gap-2 mt-3 text-xs opacity-75 min-w-0"
            >
              <div className="flex items-center min-w-0">
                <div className="w-20 flex items-center flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => openComposer('reply', ev)}
                    aria-label="返信"
                    title="返信"
                    className={`flex items-center justify-center h-8 rounded-full border border-slate-700 hover:border-slate-500 hover:text-blue-500 transition-colors flex-shrink-0 ${
                      hasItemReplyCount ? 'gap-1.5 px-2.5' : 'w-8'
                    }`}
                  >
                    <MessageCircle size={14} strokeWidth={1.8} />
                    {hasItemReplyCount && (
                      <span className="text-xs font-bold leading-none">{itemReplyCount}</span>
                    )}
                  </button>
                </div>

                <div className="w-20 flex items-center flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => setRepostTargetEvent(ev)}
                    disabled={repostingId === ev.id}
                    aria-label={hasReposted ? 'リポスト済' : 'リポスト'}
                    title={hasReposted ? 'リポスト済' : 'リポスト'}
                    className={`flex items-center justify-center h-8 rounded-full border transition-colors flex-shrink-0 ${
                      hasItemRepostCount ? 'gap-1.5 px-2.5' : 'w-8'
                    } ${
                      hasReposted
                        ? 'border-green-500 text-green-500 bg-green-500/10'
                        : 'border-slate-700 hover:border-slate-500 hover:text-green-500'
                    }`}
                  >
                    <Repeat2 size={14} strokeWidth={1.8} />
                    {hasItemRepostCount && (
                      <span className="text-xs font-bold leading-none">{itemRepostCount}</span>
                    )}
                  </button>
                </div>

                <div className="w-20 flex items-center flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => handleReactionClick(ev)}
                    disabled={reactingId === ev.id}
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
                    {reactionCount > 0 && (
                      <span className="text-xs font-bold leading-none">{reactionCount}</span>
                    )}
                  </button>
                </div>

                <div className="w-20 flex items-center flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => setZapTargetEvent(ev)}
                    aria-label="Zap"
                    title={p?.lud16 ? `Zap (${p.lud16})` : 'Zap'}
                    className={`flex items-center justify-center h-8 rounded-full border transition-colors flex-shrink-0 ${
                      zappedSats > 0
                        ? 'gap-1 px-2.5 border-amber-400 text-amber-400 bg-amber-400/10'
                        : 'w-8 border-slate-700 hover:border-amber-400 hover:text-amber-400'
                    }`}
                  >
                    <Zap size={14} strokeWidth={1.9} />
                    {zappedSats > 0 && (
                      <span className="text-[11px] font-mono font-bold leading-none">
                        {formatZapAmount(zappedSats)}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {!isMain && clientName && (
                <span className="opacity-60 text-[11px] truncate max-w-[110px] flex-shrink-0 ml-auto">
                  via <span className="font-semibold">{clientName}</span>
                </span>
              )}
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
        isDark ? 'bg-black text-white' : 'bg-white text-slate-900'
      }`}
    >
      <div
        className={`w-full max-w-xl min-h-screen flex flex-col border-x ${
          isDark ? 'border-slate-800 bg-black' : 'border-slate-200 bg-white'
        }`}
      >
        <div
          className={`sticky top-0 z-20 flex items-center gap-3 px-4 py-3 border-b backdrop-blur-md ${
            isDark
              ? 'bg-black/90 border-slate-800 text-white'
              : 'bg-white/90 border-slate-200 text-slate-900'
          }`}
        >
          <button
            type="button"
            onClick={closeFromUi}
            className={`p-1.5 rounded-full transition flex items-center justify-center ${
              isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'
            }`}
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
          {focusedPost.id === post.id && (
            <span
              className={`ml-auto text-xs font-semibold px-2.5 py-0.5 rounded border ${
                mode === 'HINOTORI'
                  ? 'bg-orange-500/15 border-orange-500/30 text-orange-400'
                  : 'bg-blue-500/15 border-blue-500/30 text-blue-400'
              }`}
            >
              {mode === 'HINOTORI' ? 'HINOTORI' : 'PHANTOM'}
            </span>
          )}
        </div>

        <div className="flex-1">
          {parentEvents.map((pe) => renderPostItem(pe, false))}

          {renderPostItem(focusedPost, true)}

          <div className="p-3 space-y-2">
            <div
              className={`px-4 py-2.5 rounded-xl border text-sm flex items-center gap-3 min-w-0 ${
                isDark ? 'border-slate-800 bg-transparent' : 'border-slate-200 bg-transparent'
              }`}
            >
              <Repeat2 size={14} strokeWidth={1.8} className="text-green-500 flex-shrink-0" />
              <span className="font-semibold flex-shrink-0">{reposts.length}</span>
              <div className="flex items-center gap-1.5 overflow-x-auto min-w-0">
                {reposts.map((repostEv) => {
                  const rp = profiles[repostEv.pubkey];
                  const rName = getDisplayName(repostEv.pubkey);
                  return loadProfilePictures && rp?.picture ? (
                    <img
                      key={repostEv.id}
                      src={rp.picture}
                      alt={rName}
                      title={rName}
                      onClick={(e) => handleAvatarClick(e, repostEv.pubkey, rp)}
                      className="w-6 h-6 rounded-full object-cover flex-shrink-0 cursor-pointer hover:opacity-85 transition"
                    />
                  ) : (
                    <DummyAvatar
                      key={repostEv.id}
                      pubkey={repostEv.pubkey}
                      alt={rName}
                      title={rName}
                      onClick={(e) => handleAvatarClick(e, repostEv.pubkey, rp)}
                      className="w-6 h-6 rounded-full object-cover flex-shrink-0 cursor-pointer hover:opacity-85 transition"
                    />
                  );
                })}
              </div>
            </div>

            {groupedReactions.length === 0 ? (
              <div
                className={`px-4 py-2.5 rounded-xl border text-sm flex items-center gap-2 opacity-60 ${
                  isDark ? 'border-slate-800 bg-transparent' : 'border-slate-200 bg-transparent'
                }`}
              >
                <Star size={14} strokeWidth={1.8} />
                <span className="font-semibold">0</span>
              </div>
            ) : (
              groupedReactions.map((group) => (
                <div
                  key={group.label}
                  className={`px-4 py-2.5 rounded-xl border text-sm flex items-center gap-3 min-w-0 ${
                    isDark ? 'border-slate-800 bg-transparent' : 'border-slate-200 bg-transparent'
                  }`}
                >
                  <span className="font-bold flex-shrink-0 flex items-center text-pink-500">
                    {group.label === '__HEART__' ? (
                      <Heart size={14} strokeWidth={1.8} className="fill-current" />
                    ) : group.emojiUrl || group.fallbackUrl ? (
                      <img
                        src={group.emojiUrl || group.fallbackUrl}
                        alt={group.label}
                        title={group.label}
                        className="w-4 h-4 object-contain"
                        onError={(e) => {
                          if (
                            group.fallbackUrl &&
                            e.currentTarget.src !==
                              window.location.origin + group.fallbackUrl
                          ) {
                            e.currentTarget.src = group.fallbackUrl;
                          }
                        }}
                      />
                    ) : (
                      group.label
                    )}
                  </span>
                  <span className="font-semibold flex-shrink-0">{group.events.length}</span>
                  <div className="flex items-center gap-1.5 overflow-x-auto min-w-0">
                    {group.events.map((r) => {
                      const rp = profiles[r.pubkey];
                      const rName = getDisplayName(r.pubkey);
                      return loadProfilePictures && rp?.picture ? (
                        <img
                          key={r.id}
                          src={rp.picture}
                          alt={rName}
                          title={rName}
                          onClick={(e) => handleAvatarClick(e, r.pubkey, rp)}
                          className="w-6 h-6 rounded-full object-cover flex-shrink-0 cursor-pointer hover:opacity-85 transition"
                        />
                      ) : (
                        <DummyAvatar
                          key={r.id}
                          pubkey={r.pubkey}
                          alt={rName}
                          title={rName}
                          onClick={(e) => handleAvatarClick(e, r.pubkey, rp)}
                          className="w-6 h-6 rounded-full object-cover flex-shrink-0 cursor-pointer hover:opacity-85 transition"
                        />
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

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

      <ZapModal
        isOpen={Boolean(zapTargetEvent)}
        onClose={() => setZapTargetEvent(null)}
        recipientPubkey={zapTargetEvent?.pubkey || ''}
        recipientName={zapTargetEvent ? getDisplayName(zapTargetEvent.pubkey) : ''}
        recipientLud16={zapTargetEvent ? profiles[zapTargetEvent.pubkey]?.lud16 : undefined}
        targetEvent={zapTargetEvent}
        auth={auth}
        isDark={isDark}
        onSuccess={(amountSats) => {
          if (!zapTargetEvent) return;
          setZappedSatsMap((prev) => ({
            ...prev,
            [zapTargetEvent.id]: (prev[zapTargetEvent.id] || 0) + amountSats,
          }));
        }}
      />

      <RepostChoiceModal
        isOpen={Boolean(repostTargetEvent)}
        onClose={() => setRepostTargetEvent(null)}
        onDirectRepost={async () => {
          if (!repostTargetEvent) return;
          const target = repostTargetEvent;
          setRepostTargetEvent(null);
          await executeDirectRepost(target);
        }}
        onQuoteRepost={() => {
          if (!repostTargetEvent) return;
          const target = repostTargetEvent;
          setRepostTargetEvent(null);
          openComposer('quote', target);
        }}
      />

      <PostComposerModal
        composerMode={composerMode}
        targetEvent={composerTargetEvent}
        targetDisplayName={
          composerTargetEvent ? getDisplayName(composerTargetEvent.pubkey) : ''
        }
        mode={mode}
        auth={auth}
        onClose={() => {
          setComposerMode(null);
          setComposerTargetEvent(null);
        }}
        onPublished={({ composerMode: sentMode, targetEvent: sentTarget, signedEvent }) => {
          if (sentMode === 'quote') {
            setRepostedMap((prev) => ({ ...prev, [sentTarget.id]: true }));
            if (sentTarget.id === focusedPost.id) {
              setReposts((prev) => [...prev, signedEvent]);
            }
          } else if (sentMode === 'reply' && sentTarget.id === focusedPost.id) {
            setChildReplies((prev) => [...prev, signedEvent]);
          }
        }}
      />
    </div>
  );
}
