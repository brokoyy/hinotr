import React, { useState, useEffect, useRef, memo } from 'react';
import { nip19 } from 'nostr-tools';
import type { Event as NostrEvent } from 'nostr-tools';
import {
  MessageCircle,
  Repeat2,
  Star,
  CornerUpLeft,
  Zap,
  AlertTriangle,
  Eye,
  EyeOff,
  Send,
  X,
  Smile,
  ImagePlus,
  Loader2,
  MoreHorizontal,
  Bookmark,
  Share2,
  Code2,
  Check,
  Braces,
  Copy,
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
  loadMediaCompressionSettings,
  compressImageFile,
  compressVideoFile,
} from '../lib/mediaCompression';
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
  mergeZapHistory,
  recordLocalZapHistory,
  ZAP_HISTORY_UPDATED_EVENT,
  type ZapHistoryEntry,
} from '../lib/zapHistory';
import { DummyAvatar } from './DummyAvatar';
import { PostContent } from './post/PostContent';
import { RepostChoiceModal } from './post/RepostChoiceModal';
import { PostComposerModal, type ComposerMode } from './post/PostComposerModal';
import { ZapModal } from './ZapModal';
import { EmojiPicker } from './EmojiPicker';

export interface PostCardPost extends TimelinePost {
  repostedBy?: {
    repostEventId: string;
    pubkey: string;
    created_at: number;
  };
  reactions?: NostrEvent[];
  replyCount?: number;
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
  isFirstPost?: boolean;
}

interface CachedCounts {
  replyCount: number;
  repostCount: number;
  reactions: NostrEvent[];
}

interface ReactionSyncDetail {
  targetEventId: string;
  reaction: StoredReactionInfo | null;
  signedEvent?: NostrEvent;
}

const REACTION_SYNC_EVENT = 'hinotr:reaction-updated';
const BOOKMARKS_STORAGE_KEY = 'hinotr_bookmarks';
const BOOKMARKS_SYNC_EVENT = 'hinotr:bookmarks-updated';

const profileCache = new Map<string, Profile>();
const countsCache = new Map<string, CachedCounts>();
const parentAuthorCache = new Map<string, string | null>();
const latestBookmarkListCache = new Map<string, NostrEvent>();

function broadcastReactionUpdate(detail: ReactionSyncDetail) {
  try {
    window.dispatchEvent(
      new CustomEvent<ReactionSyncDetail>(REACTION_SYNC_EVENT, { detail })
    );
  } catch {}
}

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
  post: PostCardPost,
  author?: { name?: string; handle?: string; picture?: string }
): string {
  const origin = window.location.origin;
  const shareUrl = escapeHtml(buildShareNoteUrl(post.id));
  const iconUrl = escapeHtml(`${origin}/Illumination.png`);

  let npubShort = `${post.pubkey.slice(0, 8)}...`;
  try {
    const npub = nip19.npubEncode(post.pubkey);
    npubShort = `${npub.slice(0, 10)}...${npub.slice(-4)}`;
  } catch {}

  const displayName = escapeHtml(author?.name || post.pubkey.slice(0, 8));
  const handleText = escapeHtml(author?.handle || `@${npubShort}`);
  const createdAtText = escapeHtml(formatEmbedDate(post.created_at));
  const imageUrls = extractEmbedImageUrls(post);
  const bodyHtml = formatEmbedContentHtml(post, imageUrls);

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

function getContentWarningReason(post: TimelinePost): string | null {
  if (Array.isArray(post.tags)) {
    const cwTag = post.tags.find((t) => t[0] === 'content-warning');
    if (cwTag) {
      return cwTag[1]?.trim() || 'NSFW / センシティブな内容';
    }
    const hasNsfwTag = post.tags.some(
      (t) => t[0] === 't' && typeof t[1] === 'string' && t[1].trim().toLowerCase() === 'nsfw'
    );
    if (hasNsfwTag) {
      return 'NSFW';
    }
  }
  if (NSFW_HASHTAG_REGEX.test(post.content || '')) {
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

function buildReplyTags(targetEvent: TimelinePost, contentText: string): string[][] {
  const tags: string[][] = [];
  const existingETags = Array.isArray(targetEvent.tags)
    ? targetEvent.tags.filter((t) => t[0] === 'e' && t[1])
    : [];
  const rootTag = existingETags.find((t) => t[3] === 'root') || existingETags[0];

  if (rootTag && rootTag[1] !== targetEvent.id) {
    tags.push(['e', rootTag[1], rootTag[2] || '', 'root']);
    tags.push(['e', targetEvent.id, '', 'reply']);
  } else {
    tags.push(['e', targetEvent.id, '', 'root']);
    tags.push(['e', targetEvent.id, '', 'reply']);
  }

  const pubkeys = new Set<string>([targetEvent.pubkey]);
  if (Array.isArray(targetEvent.tags)) {
    for (const t of targetEvent.tags) {
      if (t[0] === 'p' && t[1]) {
        pubkeys.add(t[1]);
      }
    }
  }
  for (const pk of pubkeys) {
    tags.push(['p', pk]);
  }

  const hashtagRegex = /(?:^|[\s\u3000])#([^\s\u3000#.,!?;:'"()[\]{}<>]+)/g;
  const addedHashtags = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = hashtagRegex.exec(contentText)) !== null) {
    const normalizedTag = match[1].toLowerCase();
    if (normalizedTag && !addedHashtags.has(normalizedTag)) {
      addedHashtags.add(normalizedTag);
      tags.push(['t', normalizedTag]);
    }
  }

  tags.push(buildClientTag());
  return tags;
}

async function fetchProfileCached(pubkey: string, relays: string[]): Promise<Profile | null> {
  if (!pubkey) return null;
  const cached = profileCache.get(pubkey);
  if (cached) return cached;

  try {
    const events = await pool.querySync(relays, {
      kinds: [0],
      authors: [pubkey],
      limit: 1,
    } as any);
    if (events.length > 0) {
      const parsed = JSON.parse(events[0].content);
      const prof: Profile = {
        name: parsed.name,
        display_name: parsed.display_name,
        picture: parsed.picture,
        about: parsed.about,
        banner: parsed.banner,
        nip05: parsed.nip05,
        website: parsed.website,
        lud16: parsed.lud16,
      };
      profileCache.set(pubkey, prof);
      return prof;
    }
  } catch {}
  return null;
}

function PostCardInner({
  post,
  onOpenThread,
  onSelectHashtag,
  onSelectUser,
  mode,
  auth,
  isFirstPost = false,
}: PostCardProps) {
  const repostEventId = post.repostedBy?.repostEventId;
  const reactionTargetIds = Array.from(
    new Set([post.id, repostEventId].filter((id): id is string => Boolean(id)))
  );

  const [profile, setProfile] = useState<Profile | null>(() => profileCache.get(post.pubkey) ?? null);
  const [isProfileResolved, setIsProfileResolved] = useState<boolean>(() =>
    profileCache.has(post.pubkey)
  );
  const [avatarImgError, setAvatarImgError] = useState<boolean>(false);

  const [reposterProfile, setReposterProfile] = useState<Profile | null>(() =>
    post.repostedBy?.pubkey ? profileCache.get(post.repostedBy.pubkey) ?? null : null
  );
  const [replyTargetProfile, setReplyTargetProfile] = useState<Profile | null>(null);
  const [replyTargetPubkey, setReplyTargetPubkey] = useState<string | null>(null);
  const [loadProfilePictures, setLoadProfilePictures] = useState<boolean>(() =>
    loadProfilePicturesSetting()
  );

  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [isBookmarked, setIsBookmarked] = useState<boolean>(() =>
    loadBookmarkedIds().includes(post.id)
  );
  const [isSyncingBookmark, setIsSyncingBookmark] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [embedCopied, setEmbedCopied] = useState(false);
  const [isJsonModalOpen, setIsJsonModalOpen] = useState(false);
  const [jsonCopied, setJsonCopied] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIsBookmarked(loadBookmarkedIds().includes(post.id));
    setIsMoreMenuOpen(false);
    setShareCopied(false);
    setEmbedCopied(false);
    setIsJsonModalOpen(false);
    setJsonCopied(false);
  }, [post.id]);

  useEffect(() => {
    const handleBookmarksSync = (event: Event) => {
      const customEvent = event as CustomEvent<string[]>;
      const ids = Array.isArray(customEvent.detail) ? customEvent.detail : loadBookmarkedIds();
      setIsBookmarked(ids.includes(post.id));
    };
    window.addEventListener(BOOKMARKS_SYNC_EVENT, handleBookmarksSync);
    return () => {
      window.removeEventListener(BOOKMARKS_SYNC_EVENT, handleBookmarksSync);
    };
  }, [post.id]);

  useEffect(() => {
    if (!isMoreMenuOpen) return;

    const handleOutsideClick = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setIsMoreMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMoreMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMoreMenuOpen]);

  useEffect(() => {
    if (!isJsonModalOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsJsonModalOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isJsonModalOpen]);

  useEffect(() => {
    const cached = profileCache.get(post.pubkey) ?? null;
    setProfile(cached);
    setIsProfileResolved(Boolean(cached));
    setAvatarImgError(false);
  }, [post.pubkey]);

  useEffect(() => {
    const handleAvatarSettingChanged = (event: Event) => {
      const customEvent = event as CustomEvent<boolean>;
      if (typeof customEvent.detail === 'boolean') {
        setLoadProfilePictures(customEvent.detail);
      } else {
        setLoadProfilePictures(loadProfilePicturesSetting());
      }
      setAvatarImgError(false);
    };

    window.addEventListener(AVATAR_SETTINGS_CHANGED_EVENT, handleAvatarSettingChanged);
    return () => {
      window.removeEventListener(AVATAR_SETTINGS_CHANGED_EVENT, handleAvatarSettingChanged);
    };
  }, []);

  const nsfwReason = getContentWarningReason(post);
  const isNsfw = Boolean(nsfwReason);
  const [isNsfwRevealed, setIsNsfwRevealed] = useState(false);

  useEffect(() => {
    setIsNsfwRevealed(false);
  }, [post.id]);

  const cachedCounts = countsCache.get(post.id);
  const [replyCount, setReplyCount] = useState<number>(
    Math.max(cachedCounts?.replyCount ?? 0, post.replyCount ?? 0)
  );
  const [repostCount, setRepostCount] = useState<number>(cachedCounts?.repostCount ?? 0);

  useEffect(() => {
    if (typeof post.replyCount === 'number' && post.replyCount > 0) {
      setReplyCount((prev) => Math.max(prev, post.replyCount!));
    }
  }, [post.replyCount]);

  const fetchedReactions: NostrEvent[] = (post as any).reactions || [];
  const [fetchedExtraReactions, setFetchedExtraReactions] = useState<NostrEvent[]>(
    () => cachedCounts?.reactions ?? fetchedReactions
  );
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
    const cached = countsCache.get(post.id);
    if (cached?.reactions) {
      setFetchedExtraReactions(cached.reactions);
    }
  }, [post.id]);

  useEffect(() => {
    const handleReactionSync = (event: Event) => {
      const customEvent = event as CustomEvent<ReactionSyncDetail>;
      const detail = customEvent.detail;
      if (!detail || !reactionTargetIds.includes(detail.targetEventId)) return;

      setMyReaction(detail.reaction);

      if (detail.signedEvent?.id) {
        setFetchedExtraReactions((prev) => {
          const exists = prev.some((item) => item.id === detail.signedEvent!.id);
          const next = exists ? prev : [...prev, detail.signedEvent!];
          const prevCache = countsCache.get(post.id);
          countsCache.set(post.id, {
            replyCount: prevCache?.replyCount ?? replyCount,
            repostCount: prevCache?.repostCount ?? repostCount,
            reactions: next,
          });
          return next;
        });
      }
    };

    window.addEventListener(REACTION_SYNC_EVENT, handleReactionSync);
    return () => {
      window.removeEventListener(REACTION_SYNC_EVENT, handleReactionSync);
    };
  }, [post.id, repostEventId, replyCount, repostCount]);

  const [isReacting, setIsReacting] = useState(false);
  const [hasReposted, setHasReposted] = useState(false);
  const [isReposting, setIsReposting] = useState(false);
  const [isRepostModalOpen, setIsRepostModalOpen] = useState(false);

  const [isZapModalOpen, setIsZapModalOpen] = useState(false);
  const [zappedSatsTotal, setZappedSatsTotal] = useState<number>(0);
  const [zapEntries, setZapEntries] = useState<ZapHistoryEntry[]>(() =>
    loadLocalZapHistory(post.id)
  );

  const [composerMode, setComposerMode] = useState<ComposerMode>(null);

  const [isInlineReplyOpen, setIsInlineReplyOpen] = useState(false);
  const [inlineReplyText, setInlineReplyText] = useState('');
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [isUploadingReplyMedia, setIsUploadingReplyMedia] = useState(false);
  const [showReplyEmojiPicker, setShowReplyEmojiPicker] = useState(false);

  const replyTextareaRef = useRef<HTMLTextAreaElement>(null);
  const replyFileInputRef = useRef<HTMLInputElement>(null);

  const activePubkey = auth?.pubkey ?? resolvedPubkey;

  useEffect(() => {
    setZapEntries(loadLocalZapHistory(post.id));
    setZappedSatsTotal(0);
  }, [post.id]);

  useEffect(() => {
    const handleZapUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{
        targetEventId?: string;
        entries?: ZapHistoryEntry[];
      }>).detail;
      if (!detail?.targetEventId || detail.targetEventId !== post.id) return;

      setZapEntries((prev) => {
        const relayOnly = prev.filter((item) => item.source === 'relay');
        const localEntries = detail.entries ?? loadLocalZapHistory(post.id);
        return mergeZapHistory(localEntries, relayOnly);
      });
    };

    window.addEventListener(ZAP_HISTORY_UPDATED_EVENT, handleZapUpdated);
    return () => window.removeEventListener(ZAP_HISTORY_UPDATED_EVENT, handleZapUpdated);
  }, [post.id]);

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
        if (ids.includes(post.id)) {
          setIsBookmarked(true);
        }
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, [activePubkey, post.id]);

  useEffect(() => {
    let isMounted = true;
    const relays = getReadTargetRelays();

    setReplyTargetProfile(null);
    setReplyTargetPubkey(null);

    const runHydration = async () => {
      const authorProf = await fetchProfileCached(post.pubkey, relays);
      if (isMounted) {
        if (authorProf) {
          setProfile(authorProf);
          setAvatarImgError(false);
        }
        setIsProfileResolved(true);
      }

      if (post.repostedBy?.pubkey) {
        const repProf = await fetchProfileCached(post.repostedBy.pubkey, relays);
        if (isMounted && repProf) {
          setReposterProfile(repProf);
        }
      }

      if (!hasQuoteReference(post)) {
        const targetEventId = getReplyTargetEventId(post.tags);
        let targetPk = getReplyTargetPubkey(post.tags) || null;

        if (targetEventId) {
          if (parentAuthorCache.has(targetEventId)) {
            targetPk = parentAuthorCache.get(targetEventId) ?? targetPk;
          } else {
            try {
              const parentEvents = await pool.querySync(relays, {
                ids: [targetEventId],
                limit: 1,
              } as any);
              if (parentEvents.length > 0) {
                targetPk = parentEvents[0].pubkey;
                parentAuthorCache.set(targetEventId, targetPk);
              } else {
                parentAuthorCache.set(targetEventId, null);
              }
            } catch {}
          }
        }

        if (isMounted && targetPk) {
          setReplyTargetPubkey(targetPk);
          const targetProf = await fetchProfileCached(targetPk, relays);
          if (isMounted && targetProf) {
            setReplyTargetProfile(targetProf);
          }
        }
      }

      try {
        const [replies, reposts, kind7Reactions, zapGrouped] = await Promise.all([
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
            '#e': reactionTargetIds,
            kinds: [7],
            limit: 200,
          } as any),
          fetchRelayZapHistory([post.id], relays).catch(
            () => ({} as Record<string, ZapHistoryEntry[]>)
          ),
        ]);

        if (!isMounted) return;

        const relayZaps = zapGrouped[post.id] || [];
        const localZaps = loadLocalZapHistory(post.id);
        const mergedZaps = mergeZapHistory(localZaps, relayZaps);
        setZapEntries(mergedZaps);

        const existingCached = countsCache.get(post.id)?.reactions ?? [];
        const mergedMap = new Map<string, NostrEvent>();
        for (const r of [...fetchedReactions, ...existingCached, ...kind7Reactions]) {
          if (r?.id) mergedMap.set(r.id, r);
        }
        const allRx = Array.from(mergedMap.values());
        const resolvedReplyCount = Math.max(replies.length, post.replyCount ?? 0);

        countsCache.set(post.id, {
          replyCount: resolvedReplyCount,
          repostCount: reposts.length,
          reactions: allRx,
        });

        setReplyCount(resolvedReplyCount);
        setRepostCount(reposts.length);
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
            broadcastReactionUpdate({
              targetEventId: post.id,
              reaction: restored,
              signedEvent: mine,
            });
          }
        }
      } catch {}
    };

    runHydration();

    return () => {
      isMounted = false;
    };
  }, [post.id, post.pubkey, post.tags, post.repostedBy?.pubkey, repostEventId, activePubkey]);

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

  const getCleanEventJson = () => {
    const {
      repostedBy: _repostedBy,
      reactions: _reactions,
      replyCount: _replyCount,
      sortTimestamp: _sortTimestamp,
      ...cleanEvent
    } = post as any;
    return JSON.stringify(cleanEvent, null, 2);
  };

  const handleOpenJsonModal = (e: React.MouseEvent) => {
    e.stopPropagation();
    setJsonCopied(false);
    setIsMoreMenuOpen(false);
    setIsJsonModalOpen(true);
  };

  const handleCopyJson = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await copyTextToClipboard(getCleanEventJson());
    if (ok) {
      setJsonCopied(true);
      setTimeout(() => setJsonCopied(false), 1500);
    } else {
      alert('JSONのコピーに失敗しました。');
    }
  };

  const handleToggleBookmark = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isSyncingBookmark) return;

    const currentIds = loadBookmarkedIds();
    const currentlyBookmarked = isBookmarked || currentIds.includes(post.id);
    const nextBookmarked = !currentlyBookmarked;
    const nextLocalIds = nextBookmarked
      ? Array.from(new Set([post.id, ...currentIds]))
      : currentIds.filter((id) => id !== post.id);

    saveBookmarkedIds(nextLocalIds);
    setIsBookmarked(nextBookmarked);
    setIsMoreMenuOpen(false);

    if (!activePubkey) return;

    setIsSyncingBookmark(true);
    try {
      const readRelays = getReadTargetRelays();
      const { latestKind10003 } = await fetchNip51Bookmarks(activePubkey, readRelays);

      const baseTags = Array.isArray(latestKind10003?.tags) ? latestKind10003.tags : [];
      const filteredTags = baseTags.filter((t) => !(t[0] === 'e' && t[1] === post.id));
      const nextTags = nextBookmarked
        ? [...filteredTags, ['e', post.id]]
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
      setIsBookmarked(currentlyBookmarked);
      alert('リレーへのブックマーク同期に失敗しました。ログイン状態を確認してください。');
    } finally {
      setIsSyncingBookmark(false);
    }
  };

  const handleShareLink = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const shareUrl = buildShareNoteUrl(post.id);
    const ok = await copyTextToClipboard(shareUrl);
    if (ok) {
      setShareCopied(true);
      setTimeout(() => {
        setShareCopied(false);
        setIsMoreMenuOpen(false);
      }, 900);
    } else {
      alert('リンクのコピーに失敗しました。');
    }
  };

  const displayName = profile?.display_name || profile?.name || post.pubkey.slice(0, 8);
  const handleName = profile?.name ? `@${profile.name}` : formatPubkey(post.pubkey);

  const handleCopyEmbedHtml = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const embedHtml = buildEmbedHtml(post, {
      name: displayName,
      handle: handleName,
      picture: profile?.picture,
    });
    const ok = await copyTextToClipboard(embedHtml);
    if (ok) {
      setEmbedCopied(true);
      setTimeout(() => {
        setEmbedCopied(false);
        setIsMoreMenuOpen(false);
      }, 900);
    } else {
      alert('埋め込みHTMLのコピーに失敗しました。');
    }
  };

  const handleUserClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onSelectUser?.(post.pubkey, profile);
  };

  const handleOpenZapModal = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsZapModalOpen(true);
  };

  const handleCloseInlineReply = () => {
    if (isSendingReply || isUploadingReplyMedia) return;
    setShowReplyEmojiPicker(false);
    setIsInlineReplyOpen(false);
  };

  const handleSelectReplyEmoji = (emoji: string) => {
    const textarea = replyTextareaRef.current;
    if (!textarea) {
      setInlineReplyText((prev) => prev + emoji);
      return;
    }

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const next = inlineReplyText.substring(0, start) + emoji + inlineReplyText.substring(end);

    setInlineReplyText(next);
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + emoji.length, start + emoji.length);
    }, 0);
  };

  const uploadReplyMediaFile = async (file: File) => {
    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) return;

    setIsUploadingReplyMedia(true);
    try {
      const settings = loadMediaCompressionSettings();
      const processedFile = file.type.startsWith('image/')
        ? await compressImageFile(file, settings.compressImage)
        : file.type.startsWith('video/')
          ? await compressVideoFile(file, settings.compressVideo)
          : file;

      const uploadUrl = 'https://nostr.build/api/v2/nip96/upload';

      const authEventTemplate = {
        kind: 27235,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['u', uploadUrl],
          ['method', 'POST'],
        ],
        content: '',
      };

      const signedAuthEvent = await signNostrEvent(authEventTemplate, auth);
      if (!signedAuthEvent) {
        throw new Error('認証イベントの署名に失敗しました。');
      }

      const authHeader = `Nostr ${btoa(JSON.stringify(signedAuthEvent))}`;
      const formData = new FormData();
      formData.append('file', processedFile);

      const response = await fetch(uploadUrl, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
        },
        body: formData,
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`アップロード失敗 (${response.status}): ${errText}`);
      }

      const data = await response.json();
      const mediaUrl =
        data.data?.[0]?.url ||
        data.data?.url ||
        data.url ||
        data.file?.url ||
        data.nip94_event?.tags?.find((t: string[]) => t[0] === 'url')?.[1];

      if (mediaUrl) {
        setInlineReplyText((prev) => {
          const trimmed = prev.trim();
          return trimmed ? `${trimmed}\n${mediaUrl}` : mediaUrl;
        });
      } else {
        throw new Error('レスポンス内にメディアURLが見つかりませんでした: ' + JSON.stringify(data));
      }
    } catch (error) {
      console.error('返信メディアアップロードエラー:', error);
      alert('ファイルのアップロードに失敗しました。');
    } finally {
      setIsUploadingReplyMedia(false);
      if (replyFileInputRef.current) {
        replyFileInputRef.current.value = '';
      }
    }
  };

  const handleReplyFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    await uploadReplyMediaFile(files[0]);
  };

  const handleReplyPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (isUploadingReplyMedia) return;
    const items = e.clipboardData?.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          const ext = file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
          const namedFile = file.name
            ? file
            : new File([file], `clipboard.${ext}`, { type: file.type });

          e.preventDefault();
          await uploadReplyMediaFile(namedFile);
          break;
        }
      }
    }
  };

  const handleSendInlineReply = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const trimmed = inlineReplyText.trim();
    if (!trimmed || isSendingReply || isUploadingReplyMedia) return;

    setIsSendingReply(true);
    try {
      const template = {
        kind: 1,
        created_at: Math.floor(Date.now() / 1000),
        tags: buildReplyTags(post, trimmed),
        content: trimmed,
      };
      const signedEvent = await signNostrEvent(template, auth);
      if (!signedEvent) {
        throw new Error('返信イベントの署名に失敗しました。');
      }

      await Promise.allSettled(pool.publish(getPublishTargetRelays(), signedEvent as any));
      setReplyCount((prev) => {
        const nextCount = prev + 1;
        countsCache.set(post.id, {
          replyCount: nextCount,
          repostCount,
          reactions: fetchedExtraReactions,
        });
        return nextCount;
      });
      setInlineReplyText('');
      setShowReplyEmojiPicker(false);
      setIsInlineReplyOpen(false);
    } catch (err) {
      console.error('返信送信失敗:', err);
      alert('返信の送信に失敗しました。ログイン状態を確認してください。');
    } finally {
      setIsSendingReply(false);
    }
  };

  const handleReactionClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isReacting) return;

    const picked = pickRandomCustomReaction(mode);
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
    for (const targetId of reactionTargetIds) {
      broadcastReactionUpdate({
        targetEventId: targetId,
        reaction: nextReaction,
      });
    }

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
      setFetchedExtraReactions((prev) => {
        const exists = prev.some((item) => item.id === signedEvent.id);
        const next = exists ? prev : [...prev, signedEvent];
        countsCache.set(post.id, {
          replyCount,
          repostCount,
          reactions: next,
        });
        return next;
      });
      for (const targetId of reactionTargetIds) {
        broadcastReactionUpdate({
          targetEventId: targetId,
          reaction: nextReaction,
          signedEvent,
        });
      }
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
      for (const targetId of reactionTargetIds) {
        broadcastReactionUpdate({
          targetEventId: targetId,
          reaction: prevReaction,
        });
      }
      alert('リアクションの送信に失敗しました。ログイン状態を確認してください。');
    } finally {
      setIsReacting(false);
    }
  };

  const executeDirectRepost = async () => {
    if (isReposting) return;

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
      setRepostCount((prev) => {
        const nextCount = prev + 1;
        countsCache.set(post.id, {
          replyCount,
          repostCount: nextCount,
          reactions: fetchedExtraReactions,
        });
        return nextCount;
      });
    } catch (err) {
      console.error('リポスト失敗:', err);
      alert('リポストに失敗しました。ログイン状態を確認してください。');
    } finally {
      setIsReposting(false);
    }
  };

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

  const myZapSatsFromHistory = activePubkey
    ? zapEntries
        .filter((entry) => entry.senderPubkey === activePubkey)
        .reduce((sum, entry) => sum + (entry.amountSats || 0), 0)
    : 0;
  const myZappedSats = Math.max(zappedSatsTotal, myZapSatsFromHistory);
  const hasMyZap = myZappedSats > 0;

  const hasReplyCount = replyCount > 0;
  const hasRepostCount = repostCount > 0;
  const hasReactionBadge = Boolean(myReaction) || finalDisplayCount > 0;

  const handleCardClick = () => {
    if (isNsfw && !isNsfwRevealed) return;
    const selection = window.getSelection?.();
    if (selection && selection.toString().trim().length > 0) return;
    onOpenThread?.(post);
  };

  const renderAvatar = () => {
    if (!loadProfilePictures) {
      return (
        <DummyAvatar
          pubkey={post.pubkey}
          alt={displayName}
          onClick={handleUserClick}
          className="w-10 h-10 rounded-full object-cover flex-shrink-0 cursor-pointer hover:opacity-85 transition"
        />
      );
    }

    if (profile?.picture && !avatarImgError) {
      return (
        <img
          src={profile.picture}
          alt={displayName}
          decoding="async"
          onClick={handleUserClick}
          onError={() => setAvatarImgError(true)}
          className="w-10 h-10 rounded-full object-cover bg-slate-700 flex-shrink-0 cursor-pointer hover:opacity-85 transition"
        />
      );
    }

    if (!isProfileResolved) {
      return (
        <div
          onClick={handleUserClick}
          aria-hidden="true"
          className="w-10 h-10 rounded-full bg-slate-700/50 flex-shrink-0 cursor-pointer"
        />
      );
    }

    return (
      <DummyAvatar
        pubkey={post.pubkey}
        alt={displayName}
        onClick={handleUserClick}
        className="w-10 h-10 rounded-full object-cover flex-shrink-0 cursor-pointer hover:opacity-85 transition"
      />
    );
  };

  return (
    <article
      onClick={handleCardClick}
      className={`relative p-4 border-b border-slate-200 dark:border-slate-800/80 transition-colors min-w-0 ${
        isInlineReplyOpen || isMoreMenuOpen ? 'z-20 bg-white dark:bg-slate-900' : ''
      } ${
        isNsfw && !isNsfwRevealed
          ? ''
          : 'hover:bg-slate-50/70 dark:hover:bg-white/[0.04] cursor-pointer'
      }`}
    >
      {reposterName && (
        <div className="flex items-center gap-1.5 text-xs opacity-60 mb-2 pl-9 truncate">
          <Repeat2 size={13} strokeWidth={1.8} className="text-green-500 flex-shrink-0" />
          <span className="truncate">{reposterName} さんがリポスト</span>
        </div>
      )}

      <div className="flex items-start gap-3 min-w-0">
        {renderAvatar()}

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
                  setIsNsfwRevealed(true);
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
                      setIsNsfwRevealed(false);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] opacity-70 hover:opacity-100 underline cursor-pointer"
                  >
                    <EyeOff size={11} />
                    <span>隠す</span>
                  </button>
                </div>
              )}

              <div className="mt-1.5 text-sm">
                <PostContent
                  content={post.content}
                  tags={post.tags}
                  onSelectHashtag={onSelectHashtag}
                  onOpenThread={onOpenThread as any}
                  onSelectUser={onSelectUser as any}
                />
              </div>
            </>
          )}

          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-start justify-between gap-2 mt-3 text-xs min-w-0"
          >
            <div className="flex items-center min-w-0 pt-0.5 opacity-80">
              <div className="w-20 flex items-center flex-shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsInlineReplyOpen((prev) => {
                      const next = !prev;
                      if (!next) {
                        setShowReplyEmojiPicker(false);
                      }
                      return next;
                    });
                  }}
                  aria-label="返信"
                  title="返信"
                  className={`flex items-center justify-center h-8 rounded-full border hover:border-slate-500 hover:text-blue-500 transition-colors flex-shrink-0 ${
                    hasReplyCount ? 'gap-1.5 px-2.5' : 'w-8'
                  } ${
                    isInlineReplyOpen
                      ? 'border-blue-500 text-blue-500 bg-blue-500/10'
                      : 'border-slate-700'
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
                        decoding="async"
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
                    hasMyZap
                      ? 'gap-1 px-2.5 border-amber-400 text-amber-400 bg-amber-400/10'
                      : 'w-8 border-slate-700 hover:border-amber-400 hover:text-amber-400'
                  }`}
                >
                  <Zap size={14} strokeWidth={1.9} />
                  {hasMyZap && (
                    <span className="text-[11px] font-mono font-bold leading-none">
                      {formatZapAmount(myZappedSats)}
                    </span>
                  )}
                </button>
              </div>
            </div>

            <div
              ref={moreMenuRef}
              className="relative flex flex-col items-end gap-1 ml-auto flex-shrink-0"
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsMoreMenuOpen((prev) => !prev);
                }}
                aria-label="その他の操作"
                title="その他の操作"
                className={`inline-flex items-center justify-center w-7 h-6 rounded-full transition cursor-pointer ${
                  isMoreMenuOpen
                    ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white'
                    : 'hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300'
                }`}
              >
                <MoreHorizontal size={15} strokeWidth={2} />
              </button>

              {clientName && (
                <span className="opacity-60 text-[11px] truncate max-w-[120px] leading-tight">
                  via <span className="font-semibold">{clientName}</span>
                </span>
              )}

              {isMoreMenuOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className={`absolute right-0 ${
                    isFirstPost ? 'top-full mt-1.5' : 'bottom-full mb-1.5'
                  } w-48 rounded-xl border border-slate-700 bg-[#151D28] text-slate-100 shadow-2xl py-1 z-50 text-xs`}
                >
                  <button
                    type="button"
                    onClick={handleToggleBookmark}
                    disabled={isSyncingBookmark}
                    className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-800 transition cursor-pointer disabled:opacity-60"
                  >
                    {isSyncingBookmark ? (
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
                    onClick={handleOpenJsonModal}
                    className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-800 transition cursor-pointer"
                  >
                    <Braces size={14} strokeWidth={1.8} />
                    <span>JSONを見る</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleShareLink}
                    className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-800 transition cursor-pointer"
                  >
                    {shareCopied ? (
                      <Check size={14} strokeWidth={2} className="text-emerald-400" />
                    ) : (
                      <Share2 size={14} strokeWidth={1.8} />
                    )}
                    <span>{shareCopied ? 'リンクをコピーしました' : 'リンクを共有'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyEmbedHtml}
                    className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-800 transition cursor-pointer"
                  >
                    {embedCopied ? (
                      <Check size={14} strokeWidth={2} className="text-emerald-400" />
                    ) : (
                      <Code2 size={14} strokeWidth={1.8} />
                    )}
                    <span>{embedCopied ? 'HTMLをコピーしました' : '投稿を埋め込む'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {isInlineReplyOpen && (
            <form
              onSubmit={handleSendInlineReply}
              onClick={(e) => e.stopPropagation()}
              className="mt-3 p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 space-y-2.5"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-blue-500 truncate">
                  {displayName} さんへ返信
                </span>
                <button
                  type="button"
                  onClick={handleCloseInlineReply}
                  className="p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10 opacity-75 hover:opacity-100 transition cursor-pointer"
                  aria-label="返信フォームを閉じる"
                >
                  <X size={14} />
                </button>
              </div>

              <textarea
                ref={replyTextareaRef}
                rows={3}
                value={inlineReplyText}
                onChange={(e) => setInlineReplyText(e.target.value)}
                onPaste={handleReplyPaste}
                placeholder={
                  isUploadingReplyMedia ? 'アップロード中...' : '返信を入力...'
                }
                disabled={isUploadingReplyMedia}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-2.5 text-sm focus:outline-none focus:border-blue-500 resize-none disabled:opacity-50"
                autoFocus
              />

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 relative">
                  <button
                    type="button"
                    onClick={() => setShowReplyEmojiPicker((prev) => !prev)}
                    className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition flex items-center justify-center cursor-pointer"
                    title="絵文字を挿入"
                    aria-label="絵文字を挿入"
                  >
                    <Smile size={17} strokeWidth={1.8} />
                  </button>

                  <button
                    type="button"
                    onClick={() => replyFileInputRef.current?.click()}
                    disabled={isUploadingReplyMedia}
                    className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition disabled:opacity-50 flex items-center justify-center cursor-pointer"
                    title="画像・動画を添付"
                    aria-label="画像・動画を添付"
                  >
                    {isUploadingReplyMedia ? (
                      <Loader2 size={17} strokeWidth={1.8} className="animate-spin" />
                    ) : (
                      <ImagePlus size={17} strokeWidth={1.8} />
                    )}
                  </button>

                  <input
                    type="file"
                    ref={replyFileInputRef}
                    onChange={handleReplyFileChange}
                    accept="image/*,video/*"
                    className="hidden"
                  />

                  {showReplyEmojiPicker && (
                    <EmojiPicker
                      theme="dark"
                      pubkey={auth?.pubkey ?? null}
                      onSelect={handleSelectReplyEmoji}
                      onClose={() => setShowReplyEmojiPicker(false)}
                    />
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCloseInlineReply}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:opacity-80 transition cursor-pointer"
                  >
                    キャンセル
                  </button>
                  <button
                    type="submit"
                    disabled={
                      !inlineReplyText.trim() || isSendingReply || isUploadingReplyMedia
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white transition cursor-pointer"
                  >
                    <Send size={13} />
                    <span>
                      {isSendingReply
                        ? '送信中...'
                        : isUploadingReplyMedia
                          ? 'アップロード中...'
                          : '返信する'}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>

      {isJsonModalOpen && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            setIsJsonModalOpen(false);
          }}
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#151D28] text-slate-100 shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-700/80">
              <div className="flex items-center gap-2 text-sm font-bold">
                <Braces size={16} className="text-sky-400" />
                <span>イベント JSON</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyJson}
                  aria-label="JSONをコピー"
                  title={jsonCopied ? 'コピーしました' : 'JSONをコピー'}
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg hover:bg-slate-800 transition cursor-pointer text-slate-200"
                >
                  {jsonCopied ? (
                    <Check size={16} className="text-emerald-400" />
                  ) : (
                    <Copy size={16} />
                  )}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsJsonModalOpen(false);
                  }}
                  aria-label="閉じる"
                  title="閉じる"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg hover:bg-slate-800 transition cursor-pointer text-slate-300"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            <div className="p-4 overflow-auto">
              <pre className="text-xs font-mono leading-relaxed text-slate-200 whitespace-pre-wrap break-all select-text">
                {getCleanEventJson()}
              </pre>
            </div>
          </div>
        </div>
      )}

      <ZapModal
        isOpen={isZapModalOpen}
        onClose={() => setIsZapModalOpen(false)}
        recipientPubkey={post.pubkey}
        recipientName={displayName}
        recipientLud16={profile?.lud16}
        targetEvent={post}
        auth={auth}
        isDark={true}
        onSuccess={(amountSats, comment) => {
          const nowSec = Math.floor(Date.now() / 1000);
          const entryId = `local-${post.id}-${nowSec}-${Math.random()
            .toString(36)
            .slice(2, 7)}`;

          recordLocalZapHistory({
            id: entryId,
            targetEventId: post.id,
            senderPubkey: activePubkey || 'unknown',
            amountSats,
            createdAt: nowSec,
            comment,
          });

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
            setReplyCount((prev) => {
              const nextCount = prev + 1;
              countsCache.set(post.id, {
                replyCount: nextCount,
                repostCount,
                reactions: fetchedExtraReactions,
              });
              return nextCount;
            });
          } else if (sentMode === 'quote') {
            setHasReposted(true);
            setRepostCount((prev) => {
              const nextCount = prev + 1;
              countsCache.set(post.id, {
                replyCount,
                repostCount: nextCount,
                reactions: fetchedExtraReactions,
              });
              return nextCount;
            });
          }
        }}
      />
    </article>
  );
}

export const PostCard = memo(PostCardInner);
