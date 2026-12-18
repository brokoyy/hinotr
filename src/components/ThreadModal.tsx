import { useState, useEffect, useRef } from 'react';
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
  MoreHorizontal,
  Bookmark,
  Share2,
  Code2,
  Check,
  Loader2,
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
import {
  fetchRelayZapHistory,
  loadLocalZapHistory,
  recordLocalZapHistory,
  mergeZapHistory,
  ZAP_HISTORY_UPDATED_EVENT,
  type ZapHistoryEntry,
} from '../lib/zapHistory';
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

const BOOKMARKS_STORAGE_KEY = 'hinotr_bookmarks';
const BOOKMARKS_SYNC_EVENT = 'hinotr:bookmarks-updated';

const latestBookmarkListCache = new Map<string, NostrEvent>();

function loadBookmarkedIds(): string[] {
  try {
    const raw = localStorage.getItem(BOOKMARKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string')
      : [];
  } catch {
    return [];
  }
}

function saveBookmarkedIds(ids: string[]) {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  try {
    localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(uniqueIds));
    window.dispatchEvent(
      new CustomEvent<string[]>(BOOKMARKS_SYNC_EVENT, { detail: uniqueIds })
    );
  } catch {}
}

function extractEventIdsFromListEvents(events: NostrEvent[]): string[] {
  const ids: string[] = [];
  for (const ev of events) {
    if (!Array.isArray(ev?.tags)) continue;
    for (const tag of ev.tags) {
      if (tag[0] === 'e' && typeof tag[1] === 'string' && tag[1]) {
        ids.push(tag[1]);
      }
    }
  }
  return Array.from(new Set(ids));
}

async function fetchNip51Bookmarks(
  pubkey: string,
  relays: string[]
): Promise<{ ids: string[]; latestKind10003: NostrEvent | null }> {
  const events = await pool.querySync(relays, {
    kinds: [10003, 30003, 30001],
    authors: [pubkey],
    limit: 30,
  } as any);

  const kind10003Events = events
    .filter((ev) => ev.kind === 10003)
    .sort((a, b) => b.created_at - a.created_at);

  const latestKind10003 =
    kind10003Events[0] || latestBookmarkListCache.get(pubkey) || null;

  if (latestKind10003) {
    latestBookmarkListCache.set(pubkey, latestKind10003);
  }

  const ids = extractEventIdsFromListEvents(events);
  return { ids, latestKind10003 };
}

function buildShareNoteUrl(eventId: string): string {
  try {
    const noteId = nip19.noteEncode(eventId);
    return `${window.location.origin}/?note=${encodeURIComponent(noteId)}`;
  } catch {
    return `${window.location.origin}/?note=${encodeURIComponent(eventId)}`;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatEmbedDate(ts: number): string {
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(
    d.getDate()
  ).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function extractEmbedImageUrls(ev: NostrEvent): string[] {
  const urls: string[] = [];
  const imgRegex =
    /https?:\/\/[^\s<>()]+(?:\.(?:png|jpe?g|webp|gif|avif)(?:\?[^\s<>()]*)?|i\.imgur\.com\/[^\s<>()]+)/gi;

  for (const m of (ev.content || '').matchAll(imgRegex)) {
    if (m[0] && !urls.includes(m[0])) urls.push(m[0]);
  }

  if (Array.isArray(ev.tags)) {
    for (const t of ev.tags) {
      if (t[0] === 'imeta') {
        for (const part of t.slice(1)) {
          if (part.startsWith('url ')) {
            const u = part.slice(4).trim();
            if (u && !urls.includes(u)) urls.push(u);
          }
        }
      }
    }
  }

  return urls;
}

function formatEmbedContentHtml(ev: NostrEvent, imageUrls: string[]): string {
  let raw = ev.content || '';
  for (const imgUrl of imageUrls) {
    raw = raw.split(imgUrl).join('');
  }
  raw = raw.replace(/\n{3,}/g, '\n\n').trim();

  const escaped = escapeHtml(raw);
  const linked = escaped.replace(
    /(https?:\/\/[^\s<>"]+)/g,
    '<a href="$1" target="_blank" rel="noopener noreferrer" style="color:#0284c7;text-decoration:underline;word-break:break-all;">$1</a>'
  );
  return linked.replace(/\n/g, '<br>');
}

function buildEmbedHtml(
  ev: NostrEvent,
  author?: { name?: string; handle?: string; picture?: string }
): string {
  const origin = window.location.origin;
  const shareUrl = escapeHtml(buildShareNoteUrl(ev.id));
  const iconUrl = escapeHtml(`${origin}/Illumination.png`);

  let npubShort = `${ev.pubkey.slice(0, 8)}...`;
  try {
    const npub = nip19.npubEncode(ev.pubkey);
    npubShort = `${npub.slice(0, 10)}...${npub.slice(-4)}`;
  } catch {}

  const displayName = escapeHtml(author?.name || ev.pubkey.slice(0, 8));
  const handleText = escapeHtml(author?.handle || `@${npubShort}`);
  const createdAtText = escapeHtml(formatEmbedDate(ev.created_at));
  const imageUrls = extractEmbedImageUrls(ev);
  const bodyHtml = formatEmbedContentHtml(ev, imageUrls);

  const avatarHtml = author?.picture
    ? `<img src="${escapeHtml(author.picture)}" alt="${displayName}" style="width:40px;height:40px;border-radius:9999px;object-fit:cover;flex-shrink:0;background:#334155;" />`
    : `<div style="width:40px;height:40px;border-radius:9999px;background:#0284c7;color:#ffffff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px;flex-shrink:0;">${displayName.slice(0, 1)}</div>`;

  const mediaHtml =
    imageUrls.length > 0
      ? `<div style="margin-top:10px;display:grid;gap:8px;">${imageUrls
          .map(
            (u) =>
              `<a href="${shareUrl}" target="_blank" rel="noopener noreferrer" style="display:block;overflow:hidden;border-radius:10px;border:1px solid #e2e8f0;"><img src="${escapeHtml(
                u
              )}" alt="" style="display:block;width:100%;max-height:360px;object-fit:cover;" /></a>`
          )
          .join('')}</div>`
      : '';

  return [
    `<div style="max-width:540px;border:1px solid #cbd5e1;border-radius:14px;padding:14px 16px;background:#ffffff;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;line-height:1.5;box-sizing:border-box;">`,
    `  <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;">`,
    `    <div style="display:flex;align-items:center;gap:10px;min-width:0;">`,
    `      ${avatarHtml}`,
    `      <div style="min-width:0;">`,
    `        <div style="font-weight:700;font-size:14px;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${displayName}</div>`,
    `        <div style="font-size:12px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${handleText}</div>`,
    `      </div>`,
    `    </div>`,
    `    <a href="${shareUrl}" target="_blank" rel="noopener noreferrer" title="hinotr で投稿を見る" aria-label="hinotr で投稿を見る" style="display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;flex-shrink:0;text-decoration:none;">`,
    `      <img src="${iconUrl}" alt="hinotr" style="width:28px;height:28px;object-fit:contain;display:block;" />`,
    `    </a>`,
    `  </div>`,
    `  <div style="margin-top:10px;font-size:14px;color:#1e293b;word-break:break-word;">${bodyHtml}</div>`,
    `  ${mediaHtml}`,
    `  <div style="margin-top:10px;display:flex;align-items:center;justify-content:flex-start;font-size:12px;color:#64748b;">`,
    `    <span>${createdAtText}</span>`,
    `  </div>`,
    `</div>`,
  ].join('');
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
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

function getReadTargetRelays(): string[] {
  return Array.from(
    new Set([...getReadRelays(), ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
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
  const [isProfilesResolved, setIsProfilesResolved] = useState(false);
  const [avatarErrors, setAvatarErrors] = useState<Record<string, boolean>>({});
  const [loadProfilePictures, setLoadProfilePictures] = useState<boolean>(() =>
    loadProfilePicturesSetting()
  );
  const [resolvedPubkey, setResolvedPubkey] = useState<string | null>(auth?.pubkey ?? null);

  const [bookmarkedIds, setBookmarkedIds] = useState<string[]>(() => loadBookmarkedIds());
  const [openMenuEventId, setOpenMenuEventId] = useState<string | null>(null);
  const [isSyncingBookmarkId, setIsSyncingBookmarkId] = useState<string | null>(null);
  const [copiedAction, setCopiedAction] = useState<{
    eventId: string;
    type: 'share' | 'embed';
  } | null>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  const [revealedNsfwMap, setRevealedNsfwMap] = useState<Record<string, boolean>>({});

  const [myReactionsMap, setMyReactionsMap] = useState<Record<string, StoredReactionInfo>>({});
  const [repostedMap, setRepostedMap] = useState<Record<string, boolean>>({});
  const [reactingId, setReactingId] = useState<string | null>(null);
  const [repostingId, setRepostingId] = useState<string | null>(null);

  const [zapTargetEvent, setZapTargetEvent] = useState<NostrEvent | null>(null);
  const [zappedSatsMap, setZappedSatsMap] = useState<Record<string, number>>({});
  const [zapHistoryMap, setZapHistoryMap] = useState<Record<string, ZapHistoryEntry[]>>({});

  const [repostTargetEvent, setRepostTargetEvent] = useState<NostrEvent | null>(null);

  const [composerMode, setComposerMode] = useState<ComposerMode>(null);
  const [composerTargetEvent, setComposerTargetEvent] = useState<NostrEvent | null>(null);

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
    const handleBookmarksSync = (event: Event) => {
      const customEvent = event as CustomEvent<string[]>;
      const ids = Array.isArray(customEvent.detail) ? customEvent.detail : loadBookmarkedIds();
      setBookmarkedIds(ids);
    };
    window.addEventListener(BOOKMARKS_SYNC_EVENT, handleBookmarksSync);
    return () => {
      window.removeEventListener(BOOKMARKS_SYNC_EVENT, handleBookmarksSync);
    };
  }, []);

  useEffect(() => {
    if (!activePubkey) return;
    let isMounted = true;
    const relays = getReadTargetRelays();

    fetchNip51Bookmarks(activePubkey, relays)
      .then(({ ids }) => {
        if (!isMounted) return;
        const currentLocal = loadBookmarkedIds();
        const merged = Array.from(new Set([...currentLocal, ...ids]));
        if (merged.length !== currentLocal.length) {
          saveBookmarkedIds(merged);
        }
        setBookmarkedIds(merged);
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, [activePubkey]);

  useEffect(() => {
    if (!openMenuEventId) return;

    const handleOutsideClick = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenuEventId(null);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenuEventId(null);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenuEventId]);

  useEffect(() => {
    const handleAvatarSettingChanged = (event: Event) => {
      const customEvent = event as CustomEvent<boolean>;
      if (typeof customEvent.detail === 'boolean') {
        setLoadProfilePictures(customEvent.detail);
      } else {
        setLoadProfilePictures(loadProfilePicturesSetting());
      }
      setAvatarErrors({});
    };

    window.addEventListener(AVATAR_SETTINGS_CHANGED_EVENT, handleAvatarSettingChanged);
    return () => {
      window.removeEventListener(AVATAR_SETTINGS_CHANGED_EVENT, handleAvatarSettingChanged);
    };
  }, []);

  useEffect(() => {
    setFocusedPost(post);
    setOpenMenuEventId(null);
  }, [post]);

  useEffect(() => {
    const handleZapUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{
        targetEventId?: string;
        entries?: ZapHistoryEntry[];
      }>).detail;
      const targetId = detail?.targetEventId;
      if (!targetId) return;

      setZapHistoryMap((prev) => {
        const currentRelay = (prev[targetId] || []).filter((item) => item.source === 'relay');
        const localEntries = detail?.entries ?? loadLocalZapHistory(targetId);
        const merged = mergeZapHistory(localEntries, currentRelay);
        return { ...prev, [targetId]: merged };
      });
    };

    window.addEventListener(ZAP_HISTORY_UPDATED_EVENT, handleZapUpdated);
    return () => window.removeEventListener(ZAP_HISTORY_UPDATED_EVENT, handleZapUpdated);
  }, []);

  useEffect(() => {
    if (!focusedPost) return;

    let isMounted = true;
    setLoading(true);
    setIsProfilesResolved(false);
    setOpenMenuEventId(null);
    setParentEvents([]);
    setChildReplies([]);
    setReactions([]);
    setReposts([]);
    setAllThreadReactions({});

    const relays = getReadTargetRelays();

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

        const [fetchedAllReactions, relayZapGrouped] = await Promise.all([
          allEventIds.length > 0
            ? pool.querySync(relays, {
                '#e': allEventIds,
                kinds: [7],
                limit: 200,
              } as any)
            : Promise.resolve([] as NostrEvent[]),
          fetchRelayZapHistory(allEventIds, relays).catch(
            () => ({} as Record<string, ZapHistoryEntry[]>)
          ),
        ]);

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
          if (activePubkey) {
            const mine = (reactionsByTarget[evId] || []).find((r) => r.pubkey === activePubkey);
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

        const mergedZapMap: Record<string, ZapHistoryEntry[]> = {};
        for (const evId of allEventIds) {
          const localEntries = loadLocalZapHistory(evId);
          const relayEntries = relayZapGrouped[evId] || [];
          mergedZapMap[evId] = mergeZapHistory(localEntries, relayEntries);
        }

        setParentEvents(sortedParents);
        setChildReplies(sortedReplies);
        setReactions(focusedReactions);
        setAllThreadReactions(reactionsByTarget);
        setMyReactionsMap((prev) => ({ ...prev, ...initialMyReactions }));
        setReposts(fetchedReposts);
        setZapHistoryMap((prev) => ({ ...prev, ...mergedZapMap }));

        const zapSenders = Object.values(mergedZapMap)
          .flat()
          .map((entry) => entry.senderPubkey)
          .filter(Boolean);

        const pubkeysToFetch = new Set<string>([
          focusedPost.pubkey,
          ...sortedParents.map((e) => e.pubkey),
          ...sortedReplies.map((e) => e.pubkey),
          ...fetchedAllReactions.map((e) => e.pubkey),
          ...fetchedReposts.map((e) => e.pubkey),
          ...zapSenders,
        ]);
        if (activePubkey) pubkeysToFetch.add(activePubkey);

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
        if (isMounted) {
          setIsProfilesResolved(true);
        }
      } catch (err) {
        console.error('スレッド取得エラー:', err);
        if (isMounted) {
          setIsProfilesResolved(true);
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    loadThread();
    return () => {
      isMounted = false;
    };
  }, [focusedPost, activePubkey]);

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

  const handleToggleBookmark = async (targetEv: NostrEvent) => {
    if (isSyncingBookmarkId === targetEv.id) return;

    const currentIds = loadBookmarkedIds();
    const currentlyBookmarked =
      bookmarkedIds.includes(targetEv.id) || currentIds.includes(targetEv.id);
    const nextBookmarked = !currentlyBookmarked;
    const nextLocalIds = nextBookmarked
      ? Array.from(new Set([targetEv.id, ...currentIds]))
      : currentIds.filter((id) => id !== targetEv.id);

    saveBookmarkedIds(nextLocalIds);
    setBookmarkedIds(nextLocalIds);
    setOpenMenuEventId(null);

    if (!activePubkey) return;

    setIsSyncingBookmarkId(targetEv.id);
    try {
      const readRelays = getReadTargetRelays();
      const { latestKind10003 } = await fetchNip51Bookmarks(activePubkey, readRelays);

      const baseTags = Array.isArray(latestKind10003?.tags) ? latestKind10003.tags : [];
      const filteredTags = baseTags.filter((t) => !(t[0] === 'e' && t[1] === targetEv.id));
      const nextTags = nextBookmarked
        ? [...filteredTags, ['e', targetEv.id]]
        : filteredTags;

      const template = {
        kind: 10003,
        created_at: Math.floor(Date.now() / 1000),
        tags: nextTags,
        content: latestKind10003?.content ?? '',
      };

      const signedEvent = await signNostrEvent(template, auth);
      if (!signedEvent) {
        throw new Error('ブックマークリスト（kind:10003）の署名に失敗しました。');
      }

      latestBookmarkListCache.set(activePubkey, signedEvent);
      await Promise.allSettled(pool.publish(getPublishTargetRelays(), signedEvent as any));
    } catch (err) {
      console.error('NIP-51 ブックマーク同期エラー:', err);
      saveBookmarkedIds(currentIds);
      setBookmarkedIds(currentIds);
      alert('リレーへのブックマーク同期に失敗しました。ログイン状態を確認してください。');
    } finally {
      setIsSyncingBookmarkId(null);
    }
  };

  const handleShareLink = async (targetEv: NostrEvent) => {
    const shareUrl = buildShareNoteUrl(targetEv.id);
    const ok = await copyTextToClipboard(shareUrl);
    if (ok) {
      setCopiedAction({ eventId: targetEv.id, type: 'share' });
      setTimeout(() => {
        setCopiedAction((prev) =>
          prev?.eventId === targetEv.id && prev.type === 'share' ? null : prev
        );
        setOpenMenuEventId((prev) => (prev === targetEv.id ? null : prev));
      }, 900);
    } else {
      alert('リンクのコピーに失敗しました。');
    }
  };

  const handleCopyEmbedHtml = async (targetEv: NostrEvent) => {
    const authorProf = profiles[targetEv.pubkey];
    const embedHtml = buildEmbedHtml(targetEv, {
      name: getDisplayName(targetEv.pubkey),
      handle: getHandle(targetEv.pubkey),
      picture: authorProf?.picture,
    });
    const ok = await copyTextToClipboard(embedHtml);
    if (ok) {
      setCopiedAction({ eventId: targetEv.id, type: 'embed' });
      setTimeout(() => {
        setCopiedAction((prev) =>
          prev?.eventId === targetEv.id && prev.type === 'embed' ? null : prev
        );
        setOpenMenuEventId((prev) => (prev === targetEv.id ? null : prev));
      }, 900);
    } else {
      alert('埋め込みHTMLのコピーに失敗しました。');
    }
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

  const renderAvatarElement = (
    pk: string,
    label: string,
    sizeClass: string,
    titleText?: string,
    onClickFn?: (e: React.MouseEvent) => void
  ) => {
    const prof = profiles[pk];
    const hasError = Boolean(avatarErrors[pk]);

    if (!loadProfilePictures) {
      return (
        <DummyAvatar
          pubkey={pk}
          alt={label}
          title={titleText}
          onClick={onClickFn}
          className={`${sizeClass} rounded-full object-cover flex-shrink-0 ${
            onClickFn ? 'cursor-pointer hover:opacity-85 transition' : ''
          }`}
        />
      );
    }

    if (prof?.picture && !hasError) {
      return (
        <img
          src={prof.picture}
          alt={label}
          title={titleText}
          decoding="async"
          onClick={onClickFn}
          onError={() => setAvatarErrors((prev) => ({ ...prev, [pk]: true }))}
          className={`${sizeClass} rounded-full object-cover bg-slate-700 flex-shrink-0 ${
            onClickFn ? 'cursor-pointer hover:opacity-85 transition' : ''
          }`}
        />
      );
    }

    if (!isProfilesResolved && !prof) {
      return (
        <div
          onClick={onClickFn}
          aria-hidden="true"
          className={`${sizeClass} rounded-full bg-slate-700/50 flex-shrink-0 ${
            onClickFn ? 'cursor-pointer' : ''
          }`}
        />
      );
    }

    return (
      <DummyAvatar
        pubkey={pk}
        alt={label}
        title={titleText}
        onClick={onClickFn}
        className={`${sizeClass} rounded-full object-cover flex-shrink-0 ${
          onClickFn ? 'cursor-pointer hover:opacity-85 transition' : ''
        }`}
      />
    );
  };

  const renderMoreMenu = (ev: NostrEvent) => {
    const isMenuOpen = openMenuEventId === ev.id;
    const isBookmarked = bookmarkedIds.includes(ev.id);
    const isSyncing = isSyncingBookmarkId === ev.id;
    const isShareCopied = copiedAction?.eventId === ev.id && copiedAction.type === 'share';
    const isEmbedCopied = copiedAction?.eventId === ev.id && copiedAction.type === 'embed';

    return (
      <div
        ref={isMenuOpen ? menuContainerRef : undefined}
        className="relative flex flex-col items-end gap-1 flex-shrink-0"
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpenMenuEventId((prev) => (prev === ev.id ? null : ev.id));
          }}
          aria-label="その他の操作"
          title="その他の操作"
          className={`inline-flex items-center justify-center w-7 h-6 rounded-full transition cursor-pointer ${
            isMenuOpen
              ? isDark
                ? 'bg-slate-700 text-white'
                : 'bg-slate-200 text-slate-900'
              : isDark
                ? 'hover:bg-white/10 text-slate-300'
                : 'hover:bg-slate-200/70 text-slate-600'
          }`}
        >
          <MoreHorizontal size={15} strokeWidth={2} />
        </button>

        {isMenuOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`absolute right-0 bottom-full mb-1.5 w-48 rounded-xl border shadow-2xl py-1 z-50 text-xs ${
              isDark
                ? 'border-slate-700 bg-[#151D28] text-slate-100'
                : 'border-slate-200 bg-white text-slate-900'
            }`}
          >
            <button
              type="button"
              onClick={() => handleToggleBookmark(ev)}
              disabled={isSyncing}
              className={`w-full px-3 py-2 text-left flex items-center gap-2 transition cursor-pointer disabled:opacity-60 ${
                isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
              }`}
            >
              {isSyncing ? (
                <Loader2 size={14} strokeWidth={1.8} className="animate-spin" />
              ) : (
                <Bookmark
                  size={14}
                  strokeWidth={1.8}
                  className={isBookmarked ? 'text-amber-400 fill-amber-400' : ''}
                />
              )}
              <span>{isBookmarked ? 'ブックマーク解除' : 'ブックマーク'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleShareLink(ev)}
              className={`w-full px-3 py-2 text-left flex items-center gap-2 transition cursor-pointer ${
                isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
              }`}
            >
              {isShareCopied ? (
                <Check size={14} strokeWidth={2} className="text-emerald-400" />
              ) : (
                <Share2 size={14} strokeWidth={1.8} />
              )}
              <span>{isShareCopied ? 'リンクをコピーしました' : 'リンクを共有'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleCopyEmbedHtml(ev)}
              className={`w-full px-3 py-2 text-left flex items-center gap-2 transition cursor-pointer ${
                isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
              }`}
            >
              {isEmbedCopied ? (
                <Check size={14} strokeWidth={2} className="text-emerald-400" />
              ) : (
                <Code2 size={14} strokeWidth={1.8} />
              )}
              <span>{isEmbedCopied ? 'HTMLをコピーしました' : '投稿を埋め込む'}</span>
            </button>
          </div>
        )}
      </div>
    );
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
    const hasMyOnRelay = activePubkey ? evReactions.some((r) => r.pubkey === activePubkey) : false;
    const reactionCount =
      myReaction && !hasMyOnRelay ? evReactions.length + 1 : evReactions.length;
    const hasReposted = Boolean(repostedMap[ev.id]);
    const hasReactionBadge = Boolean(myReaction) || reactionCount > 0;

    const zapEntries = zapHistoryMap[ev.id] || [];
    const myZapSatsFromHistory = activePubkey
      ? zapEntries
          .filter((entry) => entry.senderPubkey === activePubkey)
          .reduce((sum, entry) => sum + (entry.amountSats || 0), 0)
      : 0;
    const myZappedSats = Math.max(zappedSatsMap[ev.id] || 0, myZapSatsFromHistory);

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
        className={`relative p-4 border-b transition ${
          openMenuEventId === ev.id ? 'z-20' : ''
        } ${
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
          {renderAvatarElement(ev.pubkey, name, 'w-10 h-10', undefined, (e) =>
            handleAvatarClick(e, ev.pubkey, p)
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
              className="flex items-start justify-between gap-2 mt-3 text-xs min-w-0"
            >
              <div className="flex items-center min-w-0 pt-0.5 opacity-75">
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
                      myZappedSats > 0
                        ? 'gap-1 px-2.5 border-amber-400 text-amber-400 bg-amber-400/10'
                        : 'w-8 border-slate-700 hover:border-amber-400 hover:text-amber-400'
                    }`}
                  >
                    <Zap size={14} strokeWidth={1.9} />
                    {myZappedSats > 0 && (
                      <span className="text-[11px] font-mono font-bold leading-none">
                        {formatZapAmount(myZappedSats)}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {!isMain && (
                <div className="flex flex-col items-end gap-1 ml-auto flex-shrink-0">
                  {renderMoreMenu(ev)}
                  {clientName && (
                    <span className="opacity-60 text-[11px] truncate max-w-[120px] leading-tight">
                      via <span className="font-semibold">{clientName}</span>
                    </span>
                  )}
                </div>
              )}
            </div>

            {isMain && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="flex items-end justify-between gap-2 mt-3 text-xs"
              >
                <span className="opacity-60">{formatTime(ev.created_at)}</span>
                <div className="flex flex-col items-end gap-1 ml-auto flex-shrink-0">
                  {renderMoreMenu(ev)}
                  {clientName && (
                    <span className="text-[11px] opacity-60 truncate max-w-[120px] leading-tight">
                      via <span className="font-semibold">{clientName}</span>
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const focusedZapEntries = zapHistoryMap[focusedPost.id] || [];
  const focusedZapTotalSats = focusedZapEntries.reduce(
    (sum, entry) => sum + (entry.amountSats || 0),
    0
  );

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
                  const rName = getDisplayName(repostEv.pubkey);
                  return (
                    <div key={repostEv.id} className="flex-shrink-0">
                      {renderAvatarElement(
                        repostEv.pubkey,
                        rName,
                        'w-6 h-6',
                        rName,
                        (e) => handleAvatarClick(e, repostEv.pubkey, profiles[repostEv.pubkey])
                      )}
                    </div>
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
                      const rName = getDisplayName(r.pubkey);
                      return (
                        <div key={r.id} className="flex-shrink-0">
                          {renderAvatarElement(
                            r.pubkey,
                            rName,
                            'w-6 h-6',
                            rName,
                            (e) => handleAvatarClick(e, r.pubkey, profiles[r.pubkey])
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}

            {/* Zap履歴一覧 */}
            <div
              className={`px-4 py-2.5 rounded-xl border text-sm flex flex-col gap-2 min-w-0 ${
                focusedZapEntries.length === 0 && focusedZapTotalSats === 0
                  ? 'opacity-60'
                  : ''
              } ${
                isDark
                  ? 'border-amber-400/30 bg-amber-400/[0.03]'
                  : 'border-amber-300/70 bg-amber-50/40'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <Zap
                  size={14}
                  strokeWidth={1.9}
                  className="text-amber-400 flex-shrink-0"
                />
                <span className="font-semibold font-mono text-amber-400 flex-shrink-0">
                  {focusedZapTotalSats.toLocaleString()} sats
                </span>
                <span className="text-xs opacity-65 flex-shrink-0">
                  ({focusedZapEntries.length}件)
                </span>
                <div className="flex items-center gap-1.5 overflow-x-auto min-w-0">
                  {focusedZapEntries.map((entry) => {
                    const senderName = getDisplayName(entry.senderPubkey);
                    const label = `${senderName} (${entry.amountSats.toLocaleString()} sats)`;
                    return (
                      <div
                        key={entry.id}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border border-amber-400/35 bg-amber-400/10 flex-shrink-0"
                      >
                        {renderAvatarElement(
                          entry.senderPubkey,
                          senderName,
                          'w-5 h-5',
                          label,
                          (e) =>
                            handleAvatarClick(e, entry.senderPubkey, profiles[entry.senderPubkey])
                        )}
                        <span className="text-[11px] font-mono font-bold text-amber-300 pr-0.5">
                          {formatZapAmount(entry.amountSats)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {focusedZapEntries.some((entry) => entry.comment) && (
                <div className="pl-7 space-y-1 text-xs opacity-85">
                  {focusedZapEntries
                    .filter((entry) => entry.comment)
                    .map((entry) => (
                      <div key={`zap-comment-${entry.id}`} className="break-words">
                        <span className="font-semibold text-amber-300 mr-1.5">
                          {getDisplayName(entry.senderPubkey)}:
                        </span>
                        <span>{entry.comment}</span>
                      </div>
                    ))}
                </div>
              )}
            </div>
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
        onSuccess={(amountSats, comment) => {
          if (!zapTargetEvent) return;
          const nowSec = Math.floor(Date.now() / 1000);
          const entryId = `local-${zapTargetEvent.id}-${nowSec}-${Math.random()
            .toString(36)
            .slice(2, 7)}`;

          recordLocalZapHistory({
            id: entryId,
            targetEventId: zapTargetEvent.id,
            senderPubkey: activePubkey || 'unknown',
            amountSats,
            createdAt: nowSec,
            comment,
          });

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
