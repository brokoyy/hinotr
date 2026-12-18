import React, { useState, useEffect, useRef } from 'react';
import { nip19 } from 'nostr-tools';
import type { Event as NostrEvent } from 'nostr-tools';
import {
  Settings,
  SquarePen,
  ArrowLeft,
  ExternalLink,
  Copy,
  Check,
  Link2,
  MessageCircle,
  Repeat2,
  Star,
  Loader2,
  UserPlus,
  UserCheck,
  ChevronDown,
  Zap,
  Award,
  MoreHorizontal,
  Bookmark,
  Share2,
  Code2,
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
  loadProfilePicturesSetting,
  AVATAR_SETTINGS_CHANGED_EVENT,
} from '../lib/avatarSettings';
import {
  fetchUserProfileBadges,
  getYakitofuUrl,
  type ProfileBadgeItem,
} from '../lib/badges';
import {
  pickRandomCustomReaction,
  parseStoredReaction,
  serializeStoredReaction,
  resolveReactionImageUrl,
  type StoredReactionInfo,
} from '../lib/customReactions';
import {
  fetchRelayZapHistory,
  formatShortPubkey,
  loadLocalZapHistory,
  mergeZapHistory,
  recordLocalZapHistory,
  ZAP_HISTORY_UPDATED_EVENT,
  type ZapHistoryEntry,
} from '../lib/zapHistory';
import { useBackButton } from '../hooks/useBackButton';
import { DummyAvatar } from './DummyAvatar';
import { PostContent } from './post/PostContent';
import { MentionText } from './post/MentionText';
import { EmbeddedNoteCard } from './post/EmbeddedNoteCard';
import { RepostChoiceModal } from './post/RepostChoiceModal';
import { PostComposerModal, type ComposerMode } from './post/PostComposerModal';
import { ZapModal } from './ZapModal';
import { ProfileEditForm, type ProfileMetadata } from './ProfileEditForm';

interface ProfileModalProps {
  isOpen: boolean;
  pubkey: string | null;
  auth?: StoredAuth | null;
  mode?: AppMode;
  initialProfile?: ProfileMetadata | null;
  badgeRefreshKey?: number;
  onClose: () => void;
  onOpenSettings: () => void;
  onOpenLogin?: () => void;
  onOpenCreateAccount?: () => void;
  onSelectHashtag?: (tag: string) => void;
  onOpenThread?: (post: any) => void;
  onSelectUser?: (pubkey: string, profile?: ProfileMetadata | null) => void;
  isDark?: boolean;
}

interface AuthorInfo {
  name: string;
  handle: string;
  picture?: string;
  lud16?: string;
}

interface ProfileFeedItem {
  entryKey: string;
  sortTime: number;
  displayEvent: NostrEvent;
  repostEvent?: NostrEvent;
}

type ProfileTab = 'posts' | 'media' | 'bookmarks';

const POST_FETCH_LIMIT = 178;
const SCROLL_TOP_THRESHOLD = 120;
const MAX_BADGE_SLOTS = 11;
const BOOKMARKS_STORAGE_KEY = 'hinotr_bookmarks';
const BOOKMARKS_SYNC_EVENT = 'hinotr:bookmarks-updated';
const IMAGE_URL_REGEX =
  /https?:\/\/[^\s<>()]+(?:\.(?:png|jpe?g|webp|gif|avif)(?:\?[^\s<>()]*)?|\/(?:image|media)\/[^\s<>()]+|i\.imgur\.com\/[^\s<>()]+)/i;

const ABOUT_TOKEN_REGEX =
  /(https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"\]])|(?:nostr:)?((?:npub1|nprofile1|nevent1|note1|naddr1)[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)/gi;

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

function eventHasImage(ev: NostrEvent): boolean {
  if (IMAGE_URL_REGEX.test(ev.content || '')) {
    return true;
  }
  if (Array.isArray(ev.tags)) {
    for (const t of ev.tags) {
      if (t[0] === 'imeta') {
        const joined = t.join(' ');
        if (IMAGE_URL_REGEX.test(joined) || joined.includes('image/')) {
          return true;
        }
      }
      if (
        (t[0] === 'url' || t[0] === 'r') &&
        typeof t[1] === 'string' &&
        IMAGE_URL_REGEX.test(t[1])
      ) {
        return true;
      }
    }
  }
  return false;
}

function normalizeHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function renderAboutText(
  text: string,
  handlers: {
    onSelectUser?: (pubkey: string) => void;
    onOpenThread?: (post: any) => void;
    onSelectHashtag?: (tag: string) => void;
  }
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(ABOUT_TOKEN_REGEX)) {
    const fullMatch = match[0];
    const urlMatch = match[1];
    const bech32Match = match[2];
    const index = match.index ?? 0;

    if (index > lastIndex) {
      nodes.push(text.slice(lastIndex, index));
    }

    if (urlMatch) {
      const safeHref = normalizeHttpUrl(urlMatch);
      if (safeHref) {
        nodes.push(
          <a
            key={`url-${index}-${urlMatch}`}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="text-blue-400 hover:underline break-all"
          >
            {urlMatch}
          </a>
        );
      } else {
        nodes.push(urlMatch);
      }
    } else if (bech32Match) {
      const lower = bech32Match.toLowerCase();
      if (lower.startsWith('npub1') || lower.startsWith('nprofile1')) {
        nodes.push(
          <MentionText
            key={`about-npub-${index}-${bech32Match}`}
            text={fullMatch}
            tags={[]}
            onSelectHashtag={handlers.onSelectHashtag}
            onSelectUser={handlers.onSelectUser}
          />
        );
      } else {
        nodes.push(
          <EmbeddedNoteCard
            key={`about-event-${index}-${bech32Match}`}
            beacon={fullMatch}
            onOpenThread={handlers.onOpenThread}
            onSelectHashtag={handlers.onSelectHashtag}
            onSelectUser={handlers.onSelectUser}
          />
        );
      }
    }

    lastIndex = index + fullMatch.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes.length > 0 ? nodes : [text];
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

function getClientName(tags: string[][] | undefined): string | null {
  if (!Array.isArray(tags)) return null;
  const clientTag = tags.find((tag) => tag[0] === 'client');
  return clientTag?.[1] || null;
}

function toAuthorInfo(pk: string, meta?: ProfileMetadata): AuthorInfo {
  const np = (() => {
    try {
      return nip19.npubEncode(pk);
    } catch {
      return pk;
    }
  })();

  return {
    name: meta?.display_name || meta?.name || `${np.slice(0, 12)}...`,
    handle: meta?.name ? `@${meta.name}` : `@${np.slice(0, 10)}...${np.slice(-4)}`,
    picture: meta?.picture,
    lud16: meta?.lud16,
  };
}

function parseEmbeddedRepostEvent(repostEv: NostrEvent): NostrEvent | null {
  if (!repostEv.content) return null;
  try {
    const parsed = JSON.parse(repostEv.content);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.id === 'string' &&
      typeof parsed.pubkey === 'string' &&
      typeof parsed.content === 'string' &&
      typeof parsed.created_at === 'number'
    ) {
      return {
        id: parsed.id,
        pubkey: parsed.pubkey,
        created_at: parsed.created_at,
        kind: typeof parsed.kind === 'number' ? parsed.kind : 1,
        tags: Array.isArray(parsed.tags) ? parsed.tags : [],
        content: parsed.content,
        sig: typeof parsed.sig === 'string' ? parsed.sig : '',
      };
    }
  } catch {}
  return null;
}

function extractRepostTargetEventId(repostEv: NostrEvent): string | undefined {
  const eTags = (repostEv.tags || []).filter((t) => t[0] === 'e' && t[1]);
  if (eTags.length === 0) return undefined;
  const mentionOrRoot = eTags.find((t) => t[3] === 'mention' || t[3] === 'root');
  return (mentionOrRoot || eTags[eTags.length - 1])[1];
}

export function ProfileModal({
  isOpen,
  pubkey,
  auth,
  mode = 'PHANTOM',
  initialProfile,
  badgeRefreshKey = 0,
  onClose,
  onOpenSettings,
  onOpenLogin,
  onOpenCreateAccount,
  onSelectHashtag,
  onOpenThread,
  onSelectUser,
  isDark = true,
}: ProfileModalProps) {
  const { closeFromUi } = useBackButton(Boolean(isOpen && pubkey), onClose);

  const modalScrollRef = useRef<HTMLDivElement>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);

  const [activeTab, setActiveTab] = useState<ProfileTab>('posts');

  const [metadata, setMetadata] = useState<ProfileMetadata | null>(initialProfile ?? null);
  const [rawContentObj, setRawContentObj] = useState<Record<string, any>>({});
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [loadProfilePictures, setLoadProfilePictures] = useState<boolean>(() =>
    loadProfilePicturesSetting()
  );
  const [copied, setCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [guestPromptMsg, setGuestPromptMsg] = useState<string | null>(null);

  const [badges, setBadges] = useState<ProfileBadgeItem[]>([]);
  const [isBadgesExpanded, setIsBadgesExpanded] = useState(false);

  const [isFollowing, setIsFollowing] = useState(false);
  const [isTogglingFollow, setIsTogglingFollow] = useState(false);
  const [latestContactEvent, setLatestContactEvent] = useState<NostrEvent | null>(null);

  const [feedItems, setFeedItems] = useState<ProfileFeedItem[]>([]);
  const [authorsMap, setAuthorsMap] = useState<Record<string, AuthorInfo>>({});
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [oldestPostCreatedAt, setOldestPostCreatedAt] = useState<number | null>(null);

  const [bookmarkIds, setBookmarkIds] = useState<string[]>(() => loadBookmarkedIds());
  const [bookmarkItems, setBookmarkItems] = useState<ProfileFeedItem[]>([]);
  const [loadingBookmarks, setLoadingBookmarks] = useState(false);

  const [openMenuEntryKey, setOpenMenuEntryKey] = useState<string | null>(null);
  const [isSyncingBookmarkId, setIsSyncingBookmarkId] = useState<string | null>(null);
  const [copiedAction, setCopiedAction] = useState<{
    entryKey: string;
    type: 'share' | 'embed';
  } | null>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  const [reactionsByPost, setReactionsByPost] = useState<Record<string, NostrEvent[]>>({});
  const [myReactionsMap, setMyReactionsMap] = useState<Record<string, StoredReactionInfo>>({});
  const [repostedMap, setRepostedMap] = useState<Record<string, boolean>>({});
  const [reactingId, setReactingId] = useState<string | null>(null);
  const [repostingId, setRepostingId] = useState<string | null>(null);

  const [zapTargetEvent, setZapTargetEvent] = useState<NostrEvent | null>(null);
  const [zappedCountByPost, setZappedCountByPost] = useState<Record<string, number>>({});
  const [zapHistoryByPost, setZapHistoryByPost] = useState<
    Record<string, ZapHistoryEntry[]>
  >({});
  const [expandedZapEntryKey, setExpandedZapEntryKey] = useState<string | null>(null);

  const [repostTargetEvent, setRepostTargetEvent] = useState<NostrEvent | null>(null);
  const [composerMode, setComposerMode] = useState<ComposerMode>(null);
  const [composerTargetEvent, setComposerTargetEvent] = useState<NostrEvent | null>(null);

  const [isEditing, setIsEditing] = useState(false);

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
    const handleBookmarksSync = (event: Event) => {
      const customEvent = event as CustomEvent<string[]>;
      const ids = Array.isArray(customEvent.detail) ? customEvent.detail : loadBookmarkedIds();
      setBookmarkIds(ids);
    };
    window.addEventListener(BOOKMARKS_SYNC_EVENT, handleBookmarksSync);
    return () => {
      window.removeEventListener(BOOKMARKS_SYNC_EVENT, handleBookmarksSync);
    };
  }, []);

  useEffect(() => {
    const handleZapUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{
        targetEventId?: string;
        entries?: ZapHistoryEntry[];
      }>).detail;
      if (!detail?.targetEventId) return;

      const targetId = detail.targetEventId;
      setZapHistoryByPost((prev) => {
        const current = prev[targetId] || [];
        const relayOnly = current.filter((item) => item.source === 'relay');
        const localEntries = detail.entries ?? loadLocalZapHistory(targetId);
        return {
          ...prev,
          [targetId]: mergeZapHistory(localEntries, relayOnly),
        };
      });
    };

    window.addEventListener(ZAP_HISTORY_UPDATED_EVENT, handleZapUpdated);
    return () => window.removeEventListener(ZAP_HISTORY_UPDATED_EVENT, handleZapUpdated);
  }, []);

  useEffect(() => {
    if (!openMenuEntryKey) return;

    const handleOutsideClick = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenuEntryKey(null);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenuEntryKey(null);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenuEntryKey]);

  const isGuest = !auth?.pubkey;
  const isOwnProfile = Boolean(auth?.pubkey && pubkey && auth.pubkey === pubkey);

  const promptGuestAction = (message: string) => {
    setGuestPromptMsg(message);
  };

  const hydrateAuthors = async (
    pubkeys: string[],
    relays: string[],
    onDone?: (map: Record<string, AuthorInfo>) => void
  ) => {
    const uniquePubkeys = Array.from(new Set(pubkeys.filter(Boolean)));
    if (uniquePubkeys.length === 0) return;

    const profileEvents = await pool.querySync(relays, {
      kinds: [0],
      authors: uniquePubkeys,
      limit: Math.max(50, uniquePubkeys.length * 3),
    } as any);

    const latestByPk = new Map<string, ProfileMetadata>();
    const sorted = [...profileEvents].sort((a, b) => b.created_at - a.created_at);
    for (const ev of sorted) {
      if (!latestByPk.has(ev.pubkey)) {
        try {
          latestByPk.set(ev.pubkey, JSON.parse(ev.content));
        } catch {}
      }
    }

    const result: Record<string, AuthorInfo> = {};
    for (const pk of uniquePubkeys) {
      result[pk] = toAuthorInfo(pk, latestByPk.get(pk));
    }
    onDone?.(result);
  };

  const buildFeedItemsFromEvents = async (
    rawEvents: NostrEvent[],
    relays: string[]
  ): Promise<{ items: ProfileFeedItem[]; authors: Record<string, AuthorInfo> }> => {
    const uniqueEventsMap = new Map<string, NostrEvent>();
    for (const ev of rawEvents) {
      if (ev?.id && !uniqueEventsMap.has(ev.id)) {
        uniqueEventsMap.set(ev.id, ev);
      }
    }

    const repostEvents: NostrEvent[] = [];
    const directEvents: NostrEvent[] = [];
    const resolvedTargetByRepostId = new Map<string, NostrEvent>();
    const missingTargetIds = new Set<string>();

    for (const ev of uniqueEventsMap.values()) {
      if (ev.kind === 6 || ev.kind === 16) {
        repostEvents.push(ev);
        const embedded = parseEmbeddedRepostEvent(ev);
        if (embedded) {
          resolvedTargetByRepostId.set(ev.id, embedded);
        } else {
          const targetId = extractRepostTargetEventId(ev);
          if (targetId) missingTargetIds.add(targetId);
        }
      } else {
        directEvents.push(ev);
      }
    }

    if (missingTargetIds.size > 0) {
      const fetchedTargets = await pool.querySync(relays, {
        ids: Array.from(missingTargetIds),
        limit: Math.max(50, missingTargetIds.size * 2),
      } as any);

      const fetchedById = new Map<string, NostrEvent>();
      for (const tEv of fetchedTargets) {
        if (tEv?.id && !fetchedById.has(tEv.id)) {
          fetchedById.set(tEv.id, tEv);
        }
      }

      for (const rEv of repostEvents) {
        if (resolvedTargetByRepostId.has(rEv.id)) continue;
        const targetId = extractRepostTargetEventId(rEv);
        if (targetId && fetchedById.has(targetId)) {
          resolvedTargetByRepostId.set(rEv.id, fetchedById.get(targetId)!);
        }
      }
    }

    const items: ProfileFeedItem[] = [];
    for (const ev of directEvents) {
      items.push({
        entryKey: `post-${ev.id}`,
        sortTime: ev.created_at,
        displayEvent: ev,
      });
    }
    for (const rEv of repostEvents) {
      const targetEv = resolvedTargetByRepostId.get(rEv.id);
      if (!targetEv) continue;
      items.push({
        entryKey: `repost-${rEv.id}`,
        sortTime: rEv.created_at,
        displayEvent: targetEv,
        repostEvent: rEv,
      });
    }

    items.sort((a, b) => b.sortTime - a.sortTime);

    const externalPubkeys = items
      .map((item) => item.displayEvent.pubkey)
      .filter((pk) => pk && pk !== pubkey);

    let authors: Record<string, AuthorInfo> = {};
    if (externalPubkeys.length > 0) {
      await hydrateAuthors(externalPubkeys, relays, (map) => {
        authors = map;
      });
    }

    return { items, authors };
  };

  const hydrateReactionsAndZapsForPosts = async (
    targetPosts: NostrEvent[],
    relays: string[],
    onDone?: (
      rxMap: Record<string, NostrEvent[]>,
      mineMap: Record<string, StoredReactionInfo>,
      zapMap: Record<string, ZapHistoryEntry[]>
    ) => void
  ) => {
    const postIds = Array.from(new Set(targetPosts.map((p) => p.id).filter(Boolean)));
    if (postIds.length === 0) return;

    const [fetchedReactions, relayZapGrouped] = await Promise.all([
      pool.querySync(relays, {
        '#e': postIds,
        kinds: [7],
        limit: Math.max(200, postIds.length * 4),
      } as any),
      fetchRelayZapHistory(postIds, relays).catch(
        () => ({} as Record<string, ZapHistoryEntry[]>)
      ),
    ]);

    const rxMap: Record<string, NostrEvent[]> = {};
    const initialMine: Record<string, StoredReactionInfo> = {};
    const zapMap: Record<string, ZapHistoryEntry[]> = {};

    for (const id of postIds) {
      rxMap[id] = [];
      zapMap[id] = mergeZapHistory(loadLocalZapHistory(id), relayZapGrouped[id] || []);
      try {
        const saved = parseStoredReaction(localStorage.getItem(`hinotr_reaction_${id}`));
        if (saved) initialMine[id] = saved;
      } catch {}
    }

    for (const r of fetchedReactions) {
      const eTags = r.tags?.filter((t) => t[0] === 'e' && t[1]) || [];
      const targetId = eTags.length > 0 ? eTags[eTags.length - 1][1] : undefined;
      if (targetId && rxMap[targetId]) {
        if (!rxMap[targetId].some((ex) => ex.id === r.id)) {
          rxMap[targetId].push(r);
        }
        if (auth?.pubkey && r.pubkey === auth.pubkey) {
          const emojiTag = r.tags?.find((t) => t[0] === 'emoji' && t[1] && t[2]);
          const restored: StoredReactionInfo = {
            shortcode: emojiTag?.[1],
            content: r.content,
            url: emojiTag?.[2] || resolveReactionImageUrl(r.content, r.tags),
            localFallbackUrl: resolveReactionImageUrl(r.content, r.tags, true),
          };
          initialMine[targetId] = restored;
          try {
            localStorage.setItem(`hinotr_reaction_${targetId}`, serializeStoredReaction(restored));
          } catch {}
        }
      }
    }

    onDone?.(rxMap, initialMine, zapMap);
  };

  useEffect(() => {
    if (!isOpen || !pubkey) return;
    let cancelled = false;
    fetchUserProfileBadges(pubkey, getReadTargetRelays()).then(({ badges: fetchedBadges }) => {
      if (!cancelled) {
        setBadges(fetchedBadges);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, pubkey, badgeRefreshKey]);

  useEffect(() => {
    if (!isOpen || !pubkey) {
      setIsEditing(false);
      setShowScrollTop(false);
      setGuestPromptMsg(null);
      setOpenMenuEntryKey(null);
      setExpandedZapEntryKey(null);
      setCopiedAction(null);
      setZapTargetEvent(null);
      setRepostTargetEvent(null);
      setComposerMode(null);
      setComposerTargetEvent(null);
      setActiveTab('posts');
      return;
    }

    setActiveTab('posts');
    setShowScrollTop(false);
    setGuestPromptMsg(null);
    setOpenMenuEntryKey(null);
    setExpandedZapEntryKey(null);
    setCopiedAction(null);
    if (modalScrollRef.current) {
      modalScrollRef.current.scrollTop = 0;
    }

    let isMounted = true;
    setLoadingProfile(true);
    setLoadingPosts(true);
    setIsLoadingMore(false);
    setHasMorePosts(false);
    setOldestPostCreatedAt(null);
    setMetadata(initialProfile ?? null);
    setBadges([]);
    setIsBadgesExpanded(false);
    setFeedItems([]);
    setAuthorsMap({});
    setIsFollowing(false);
    setLatestContactEvent(null);

    const relays = getReadTargetRelays();

    const fetchProfileAndPosts = async () => {
      try {
        const queries: Promise<NostrEvent[]>[] = [
          pool.querySync(relays, {
            kinds: [0],
            authors: [pubkey],
            limit: 5,
          } as any),
          pool.querySync(relays, {
            kinds: [1, 6, 16, 1111],
            authors: [pubkey],
            limit: POST_FETCH_LIMIT,
          } as any),
        ];

        if (auth?.pubkey && auth.pubkey !== pubkey) {
          queries.push(
            pool.querySync(relays, {
              kinds: [3],
              authors: [auth.pubkey],
              limit: 5,
            } as any)
          );
        }

        const results = await Promise.all(queries);
        const profileEvents = results[0] || [];
        const authoredEvents = results[1] || [];
        const contactEvents = results[2] || [];

        if (!isMounted) return;

        if (contactEvents.length > 0) {
          const latestContact = contactEvents.sort((a, b) => b.created_at - a.created_at)[0];
          setLatestContactEvent(latestContact);
          const followed = Array.isArray(latestContact.tags)
            ? latestContact.tags.some((t) => t[0] === 'p' && t[1] === pubkey)
            : false;
          setIsFollowing(followed);
        }

        if (profileEvents.length > 0) {
          const latest = profileEvents.sort((a, b) => b.created_at - a.created_at)[0];
          try {
            const parsed = JSON.parse(latest.content);
            setRawContentObj(parsed);
            setMetadata({
              name: parsed.name,
              display_name: parsed.display_name,
              about: parsed.about,
              picture: parsed.picture,
              banner: parsed.banner,
              nip05: parsed.nip05,
              website: parsed.website,
              lud16: parsed.lud16,
            });
          } catch (e) {
            console.error('Kind 0 JSONパース失敗:', e);
          }
        }

        const { items: sortedItems, authors } = await buildFeedItemsFromEvents(
          authoredEvents,
          relays
        );
        if (!isMounted) return;

        setFeedItems(sortedItems);
        setAuthorsMap(authors);
        setLoadingPosts(false);

        if (authoredEvents.length > 0) {
          const minRawCreatedAt = Math.min(...authoredEvents.map((ev) => ev.created_at));
          setOldestPostCreatedAt(minRawCreatedAt);
          setHasMorePosts(authoredEvents.length >= POST_FETCH_LIMIT);
        } else {
          setHasMorePosts(false);
        }

        const displayPosts = sortedItems.map((item) => item.displayEvent);
        if (displayPosts.length > 0) {
          await hydrateReactionsAndZapsForPosts(
            displayPosts,
            relays,
            (rxMap, initialMine, zapMap) => {
              if (!isMounted) return;
              setReactionsByPost((prev) => ({ ...prev, ...rxMap }));
              setMyReactionsMap((prev) => ({ ...prev, ...initialMine }));
              setZapHistoryByPost((prev) => ({ ...prev, ...zapMap }));
            }
          );
        }
      } catch (e) {
        console.error('プロフィール・投稿取得失敗:', e);
      } finally {
        if (isMounted) {
          setLoadingProfile(false);
          setLoadingPosts(false);
        }
      }
    };

    fetchProfileAndPosts();

    return () => {
      isMounted = false;
    };
  }, [isOpen, pubkey, auth?.pubkey]);

  useEffect(() => {
    setOpenMenuEntryKey(null);
    setExpandedZapEntryKey(null);
  }, [activeTab]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'bookmarks') return;

    let isMounted = true;
    const relays = getReadTargetRelays();

    const loadBookmarks = async () => {
      setLoadingBookmarks(true);
      try {
        const localIds = loadBookmarkedIds();
        let remoteIds: string[] = [];

        if (auth?.pubkey) {
          const { ids, latestKind10003 } = await fetchNip51Bookmarks(auth.pubkey, relays);
          remoteIds = ids;
          if (latestKind10003) {
            latestBookmarkListCache.set(auth.pubkey, latestKind10003);
          }
        }

        const mergedIds = Array.from(new Set([...localIds, ...remoteIds]));
        if (mergedIds.length !== localIds.length) {
          saveBookmarkedIds(mergedIds);
        }
        if (isMounted) {
          setBookmarkIds(mergedIds);
        }

        if (mergedIds.length === 0) {
          if (isMounted) {
            setBookmarkItems([]);
            setLoadingBookmarks(false);
          }
          return;
        }

        const targetEvents = await pool.querySync(relays, {
          ids: mergedIds,
          limit: Math.max(50, mergedIds.length * 2),
        } as any);

        if (!isMounted) return;

        const eventById = new Map<string, NostrEvent>();
        for (const ev of targetEvents) {
          if (ev?.id && !eventById.has(ev.id)) {
            eventById.set(ev.id, ev);
          }
        }

        const orderedEvents = mergedIds
          .map((id) => eventById.get(id))
          .filter((ev): ev is NostrEvent => Boolean(ev))
          .sort((a, b) => b.created_at - a.created_at);

        const authorPubkeys = orderedEvents
          .map((ev) => ev.pubkey)
          .filter((pk) => pk && pk !== pubkey);

        let extraAuthors: Record<string, AuthorInfo> = {};
        if (authorPubkeys.length > 0) {
          await hydrateAuthors(authorPubkeys, relays, (map) => {
            extraAuthors = map;
          });
        }

        if (!isMounted) return;

        setAuthorsMap((prev) => ({ ...prev, ...extraAuthors }));

        const items: ProfileFeedItem[] = orderedEvents.map((ev) => ({
          entryKey: `bookmark-${ev.id}`,
          sortTime: ev.created_at,
          displayEvent: ev,
        }));

        setBookmarkItems(items);

        if (orderedEvents.length > 0) {
          await hydrateReactionsAndZapsForPosts(
            orderedEvents,
            relays,
            (rxMap, initialMine, zapMap) => {
              if (!isMounted) return;
              setReactionsByPost((prev) => ({ ...prev, ...rxMap }));
              setMyReactionsMap((prev) => ({ ...prev, ...initialMine }));
              setZapHistoryByPost((prev) => ({ ...prev, ...zapMap }));
            }
          );
        }
      } catch (e) {
        console.error('ブックマーク読み込み失敗:', e);
      } finally {
        if (isMounted) {
          setLoadingBookmarks(false);
        }
      }
    };

    loadBookmarks();

    return () => {
      isMounted = false;
    };
  }, [isOpen, activeTab, auth?.pubkey, pubkey]);

  const handleModalScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const scrollTop = e.currentTarget.scrollTop || 0;
    setShowScrollTop(!isEditing && scrollTop > SCROLL_TOP_THRESHOLD);
  };

  const handleScrollToTop = () => {
    modalScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLoadMorePosts = async () => {
    if (!pubkey || isLoadingMore || oldestPostCreatedAt === null) return;

    setIsLoadingMore(true);
    const relays = getReadTargetRelays();
    const untilTs = oldestPostCreatedAt - 1;

    try {
      const olderEvents = await pool.querySync(relays, {
        kinds: [1, 6, 16, 1111],
        authors: [pubkey],
        until: untilTs,
        limit: POST_FETCH_LIMIT,
      } as any);

      const existingKeys = new Set(feedItems.map((i) => i.entryKey));
      const { items: olderItems, authors: olderAuthors } = await buildFeedItemsFromEvents(
        olderEvents,
        relays
      );

      const newlyAddedItems = olderItems.filter((item) => !existingKeys.has(item.entryKey));
      const mergedItems = [...feedItems, ...newlyAddedItems].sort(
        (a, b) => b.sortTime - a.sortTime
      );

      setFeedItems(mergedItems);
      setAuthorsMap((prev) => ({ ...prev, ...olderAuthors }));

      if (olderEvents.length > 0) {
        const minOlderTs = Math.min(...olderEvents.map((ev) => ev.created_at));
        setOldestPostCreatedAt(minOlderTs);
      }
      setHasMorePosts(olderEvents.length >= POST_FETCH_LIMIT && newlyAddedItems.length > 0);

      const newlyAddedPosts = newlyAddedItems.map((item) => item.displayEvent);
      if (newlyAddedPosts.length > 0) {
        await hydrateReactionsAndZapsForPosts(
          newlyAddedPosts,
          relays,
          (rxMap, initialMine, zapMap) => {
            setReactionsByPost((prev) => ({ ...prev, ...rxMap }));
            setMyReactionsMap((prev) => ({ ...prev, ...initialMine }));
            setZapHistoryByPost((prev) => ({ ...prev, ...zapMap }));
          }
        );
      }
    } catch (e) {
      console.error('過去投稿の追加取得失敗:', e);
      alert('過去投稿の読み込みに失敗しました。');
    } finally {
      setIsLoadingMore(false);
    }
  };

  if (!isOpen || !pubkey) return null;

  const npub = (() => {
    try {
      return nip19.npubEncode(pubkey);
    } catch {
      return pubkey;
    }
  })();

  const profileShareUrl = `${window.location.origin}/?npub=${encodeURIComponent(npub)}`;

  const profileAuthor = toAuthorInfo(pubkey, metadata ?? undefined);
  const displayName = profileAuthor.name;
  const handle = profileAuthor.handle;

  const mediaFeedItems = feedItems.filter((item) => eventHasImage(item.displayEvent));
  const visibleBookmarkItems = bookmarkItems.filter((item) =>
    bookmarkIds.includes(item.displayEvent.id)
  );

  const hasOverflowBadges = !isBadgesExpanded && badges.length > MAX_BADGE_SLOTS;
  const displayedBadges = hasOverflowBadges
    ? badges.slice(0, MAX_BADGE_SLOTS - 1)
    : badges;
  const overflowBadgeCount = hasOverflowBadges
    ? Math.min(99, badges.length - (MAX_BADGE_SLOTS - 1))
    : 0;

  const formatTime = (ts: number) => {
    const d = new Date(ts * 1000);
    return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(
      d.getDate()
    ).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(
      d.getMinutes()
    ).padStart(2, '0')}`;
  };

  const handleCopyNpub = async () => {
    try {
      await navigator.clipboard.writeText(npub);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  const handleCopyProfileLink = async () => {
    try {
      await navigator.clipboard.writeText(profileShareUrl);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 1500);
    } catch {}
  };

  const handleToggleBookmark = async (e: React.MouseEvent, targetEv: NostrEvent) => {
    e.stopPropagation();
    if (isSyncingBookmarkId === targetEv.id) return;

    const currentIds = loadBookmarkedIds();
    const currentlyBookmarked =
      bookmarkIds.includes(targetEv.id) || currentIds.includes(targetEv.id);
    const nextBookmarked = !currentlyBookmarked;
    const nextLocalIds = nextBookmarked
      ? Array.from(new Set([targetEv.id, ...currentIds]))
      : currentIds.filter((id) => id !== targetEv.id);

    saveBookmarkedIds(nextLocalIds);
    setBookmarkIds(nextLocalIds);
    setOpenMenuEntryKey(null);

    if (!auth?.pubkey) return;

    setIsSyncingBookmarkId(targetEv.id);
    try {
      const readRelays = getReadTargetRelays();
      const { latestKind10003 } = await fetchNip51Bookmarks(auth.pubkey, readRelays);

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

      latestBookmarkListCache.set(auth.pubkey, signedEvent);
      await Promise.allSettled(pool.publish(getPublishTargetRelays(), signedEvent as any));
    } catch (err) {
      console.error('NIP-51 ブックマーク同期エラー:', err);
      saveBookmarkedIds(currentIds);
      setBookmarkIds(currentIds);
      alert('リレーへのブックマーク同期に失敗しました。ログイン状態を確認してください。');
    } finally {
      setIsSyncingBookmarkId(null);
    }
  };

  const handleShareLink = async (
    e: React.MouseEvent,
    entryKey: string,
    targetEv: NostrEvent
  ) => {
    e.stopPropagation();
    const shareUrl = buildShareNoteUrl(targetEv.id);
    const ok = await copyTextToClipboard(shareUrl);
    if (ok) {
      setCopiedAction({ entryKey, type: 'share' });
      setTimeout(() => {
        setCopiedAction((prev) =>
          prev?.entryKey === entryKey && prev.type === 'share' ? null : prev
        );
        setOpenMenuEntryKey((prev) => (prev === entryKey ? null : prev));
      }, 900);
    } else {
      alert('リンクのコピーに失敗しました。');
    }
  };

  const handleCopyEmbedHtml = async (
    e: React.MouseEvent,
    entryKey: string,
    targetEv: NostrEvent,
    authorInfo: AuthorInfo
  ) => {
    e.stopPropagation();
    const embedHtml = buildEmbedHtml(targetEv, {
      name: authorInfo.name,
      handle: authorInfo.handle,
      picture: authorInfo.picture,
    });
    const ok = await copyTextToClipboard(embedHtml);
    if (ok) {
      setCopiedAction({ entryKey, type: 'embed' });
      setTimeout(() => {
        setCopiedAction((prev) =>
          prev?.entryKey === entryKey && prev.type === 'embed' ? null : prev
        );
        setOpenMenuEntryKey((prev) => (prev === entryKey ? null : prev));
      }, 900);
    } else {
      alert('埋め込みHTMLのコピーに失敗しました。');
    }
  };

  const handleToggleFollow = async () => {
    if (isGuest) {
      promptGuestAction('フォローするにはログインまたは新規登録が必要です。');
      return;
    }
    if (!auth?.pubkey || !pubkey || isOwnProfile || isTogglingFollow) {
      return;
    }

    setIsTogglingFollow(true);
    const nextFollowing = !isFollowing;
    const prevTags = Array.isArray(latestContactEvent?.tags) ? latestContactEvent.tags : [];

    try {
      const nextTags = nextFollowing
        ? prevTags.some((t) => t[0] === 'p' && t[1] === pubkey)
          ? prevTags
          : [...prevTags, ['p', pubkey]]
        : prevTags.filter((t) => !(t[0] === 'p' && t[1] === pubkey));

      const template = {
        kind: 3,
        created_at: Math.floor(Date.now() / 1000),
        tags: nextTags,
        content: latestContactEvent?.content ?? '',
      };

      const signedEvent = await signNostrEvent(template, auth);
      if (!signedEvent) {
        throw new Error('フォローリストイベントの署名に失敗しました。');
      }

      await Promise.allSettled(pool.publish(getPublishTargetRelays(), signedEvent as any));
      setLatestContactEvent(signedEvent);
      setIsFollowing(nextFollowing);
    } catch (err) {
      console.error('フォロー更新エラー:', err);
      alert('フォロー状態の更新に失敗しました。ログイン状態を確認してください。');
    } finally {
      setIsTogglingFollow(false);
    }
  };

  const handleReactionClick = async (targetEv: NostrEvent) => {
    if (isGuest) {
      promptGuestAction('リアクションを送るにはログインまたは新規登録が必要です。');
      return;
    }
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
      setReactionsByPost((prev) => ({
        ...prev,
        [targetEv.id]: [...(prev[targetEv.id] || []), signedEvent],
      }));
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

  const executeDirectRepost = async () => {
    const targetEv = repostTargetEvent as TimelinePost | null;
    if (!targetEv || repostingId === targetEv.id) return;

    setRepostingId(targetEv.id);
    try {
      const template = {
        kind: 6,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['e', targetEv.id],
          ['p', targetEv.pubkey],
          buildClientTag(),
        ],
        content: JSON.stringify(targetEv),
      };

      const signedEvent = await signNostrEvent(template, auth);
      if (!signedEvent) {
        throw new Error('リポストイベントの署名に失敗しました。');
      }

      await Promise.allSettled(pool.publish(getPublishTargetRelays(), signedEvent as any));
      setRepostedMap((prev) => ({ ...prev, [targetEv.id]: true }));
    } catch (e) {
      console.error('リポスト失敗:', e);
      alert('リポストに失敗しました。ログイン状態を確認してください。');
    } finally {
      setRepostingId(null);
    }
  };

  const renderMoreMenu = (
    entryKey: string,
    ev: NostrEvent,
    authorInfo: AuthorInfo,
    isFirstItem: boolean
  ) => {
    const isMenuOpen = openMenuEntryKey === entryKey;
    const isBookmarked = bookmarkIds.includes(ev.id);
    const isSyncing = isSyncingBookmarkId === ev.id;
    const isShareCopied = copiedAction?.entryKey === entryKey && copiedAction.type === 'share';
    const isEmbedCopied = copiedAction?.entryKey === entryKey && copiedAction.type === 'embed';

    return (
      <div
        ref={isMenuOpen ? menuContainerRef : undefined}
        className="relative flex flex-col items-end gap-1 flex-shrink-0"
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpenMenuEntryKey((prev) => (prev === entryKey ? null : entryKey));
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
            className={`absolute right-0 ${
              isFirstItem ? 'top-full mt-1.5' : 'bottom-full mb-1.5'
            } w-48 rounded-xl border border-slate-700 bg-[#151D28] text-slate-100 shadow-2xl py-1 z-50 text-xs`}
          >
            <button
              type="button"
              onClick={(e) => handleToggleBookmark(e, ev)}
              disabled={isSyncing}
              className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-800 transition cursor-pointer disabled:opacity-60"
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
              onClick={(e) => handleShareLink(e, entryKey, ev)}
              className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-800 transition cursor-pointer"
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
              onClick={(e) => handleCopyEmbedHtml(e, entryKey, ev, authorInfo)}
              className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-800 transition cursor-pointer"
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

  const renderFeedItem = (item: ProfileFeedItem, index = 0) => {
    const { entryKey, sortTime, displayEvent: ev, repostEvent } = item;
    const isRepost = Boolean(repostEvent);
    const isMenuOpen = openMenuEntryKey === entryKey;

    const authorInfo =
      ev.pubkey === pubkey
        ? profileAuthor
        : authorsMap[ev.pubkey] || toAuthorInfo(ev.pubkey);

    const evReactions = reactionsByPost[ev.id] || [];
    const myReaction = myReactionsMap[ev.id];
    const hasMyOnRelay = auth?.pubkey ? evReactions.some((r) => r.pubkey === auth.pubkey) : false;
    const reactionCount =
      myReaction && !hasMyOnRelay ? evReactions.length + 1 : evReactions.length;
    const hasReposted = Boolean(repostedMap[ev.id]);
    const hasReactionBadge = Boolean(myReaction) || reactionCount > 0;
    const zapEntries = zapHistoryByPost[ev.id] ?? loadLocalZapHistory(ev.id);
    const zapHistoryTotal = zapEntries.reduce((sum, entry) => sum + (entry.amountSats || 0), 0);
    const zappedSats = Math.max(zappedCountByPost[ev.id] || 0, zapHistoryTotal);
    const isZapExpanded = expandedZapEntryKey === entryKey;
    const clientName = getClientName(ev.tags);

    return (
      <article
        key={entryKey}
        onClick={() => {
          const selection = window.getSelection?.();
          if (selection && selection.toString().trim().length > 0) return;
          onOpenThread?.(ev);
        }}
        className={`relative p-4 border-b transition-colors cursor-pointer min-w-0 ${
          isMenuOpen ? (isDark ? 'z-20 bg-slate-900' : 'z-20 bg-white') : ''
        } ${
          isDark
            ? 'border-slate-800/80 hover:bg-white/[0.04]'
            : 'border-slate-200/80 hover:bg-black/[0.02]'
        }`}
      >
        {isRepost && (
          <div className="flex items-center gap-1.5 text-xs opacity-60 mb-2 pl-9 truncate">
            <Repeat2 size={13} strokeWidth={1.8} className="text-green-500 flex-shrink-0" />
            <span className="truncate">{displayName} さんがリポスト</span>
          </div>
        )}

        <div className="flex items-start gap-3 min-w-0">
          {loadProfilePictures && authorInfo.picture ? (
            <img
              src={authorInfo.picture}
              alt={authorInfo.name}
              onClick={(e) => {
                if (!onSelectUser) return;
                e.stopPropagation();
                onSelectUser(ev.pubkey);
              }}
              className={`w-10 h-10 rounded-full object-cover flex-shrink-0 ${
                onSelectUser ? 'hover:opacity-85 cursor-pointer transition' : ''
              }`}
            />
          ) : (
            <DummyAvatar
              pubkey={ev.pubkey}
              alt={authorInfo.name}
              onClick={(e) => {
                if (!onSelectUser) return;
                e.stopPropagation();
                onSelectUser(ev.pubkey);
              }}
              className={`w-10 h-10 rounded-full object-cover flex-shrink-0 ${
                onSelectUser ? 'hover:opacity-85 cursor-pointer transition' : ''
              }`}
            />
          )}

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                <span className="font-bold text-sm truncate">{authorInfo.name}</span>
                <span className="text-xs opacity-60 truncate">{authorInfo.handle}</span>
              </div>
              <span className="text-xs opacity-50 flex-shrink-0">
                {formatTime(isRepost ? sortTime : ev.created_at)}
              </span>
            </div>

            <div className="mt-1.5 text-sm">
              <PostContent
                content={ev.content}
                tags={ev.tags}
                onSelectHashtag={onSelectHashtag}
                onOpenThread={onOpenThread as any}
                onSelectUser={onSelectUser}
              />
            </div>

            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-start justify-between gap-2 mt-3 text-xs min-w-0"
            >
              <div className="flex items-center min-w-0 pt-0.5 opacity-80">
                <div className="w-20 flex items-center flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (isGuest) {
                        promptGuestAction('返信するにはログインまたは新規登録が必要です。');
                        return;
                      }
                      setComposerTargetEvent(ev);
                      setComposerMode('reply');
                    }}
                    aria-label="返信"
                    title="返信"
                    className="flex items-center justify-center w-8 h-8 rounded-full border border-slate-700 hover:border-slate-500 hover:text-blue-500 transition-colors flex-shrink-0"
                  >
                    <MessageCircle size={14} strokeWidth={1.8} />
                  </button>
                </div>

                <div className="w-20 flex items-center flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (isGuest) {
                        promptGuestAction('リポストするにはログインまたは新規登録が必要です。');
                        return;
                      }
                      setRepostTargetEvent(ev);
                    }}
                    disabled={repostingId === ev.id}
                    aria-label={hasReposted ? 'リポスト済' : 'リポスト'}
                    title={hasReposted ? 'リポスト済' : 'リポスト'}
                    className={`flex items-center justify-center w-8 h-8 rounded-full border transition-colors flex-shrink-0 ${
                      hasReposted
                        ? 'border-green-500 text-green-500 bg-green-500/10'
                        : 'border-slate-700 hover:border-slate-500 hover:text-green-500'
                    }`}
                  >
                    <Repeat2 size={14} strokeWidth={1.8} />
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
                    onClick={() => {
                      if (isGuest) {
                        promptGuestAction('Zap を送るにはログインまたは新規登録が必要です。');
                        return;
                      }
                      setZapTargetEvent(ev);
                    }}
                    aria-label="Zap"
                    title={authorInfo.lud16 ? `Zap (${authorInfo.lud16})` : 'Zap'}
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

              <div className="flex flex-col items-end gap-1 ml-auto flex-shrink-0">
                {renderMoreMenu(entryKey, ev, authorInfo, index === 0)}
                {clientName && (
                  <span className="opacity-60 text-[11px] truncate max-w-[110px] leading-tight">
                    via <span className="font-semibold">{clientName}</span>
                  </span>
                )}
              </div>
            </div>

            {(zapEntries.length > 0 || zappedSats > 0) && (
              <div onClick={(e) => e.stopPropagation()} className="mt-2 space-y-1.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedZapEntryKey((prev) => (prev === entryKey ? null : entryKey))
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-bold border border-amber-400/35 bg-amber-400/10 text-amber-300 hover:bg-amber-400/20 transition cursor-pointer"
                  >
                    <Zap size={11} strokeWidth={2} />
                    <span>{zappedSats.toLocaleString()} sats</span>
                    <span className="opacity-75">({zapEntries.length}件)</span>
                  </button>

                  {zapEntries.slice(0, 6).map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectUser?.(entry.senderPubkey, null);
                      }}
                      title={`${formatShortPubkey(entry.senderPubkey)} (${entry.amountSats.toLocaleString()} sats)`}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[11px] font-mono border border-amber-400/25 bg-amber-400/5 text-amber-200 hover:bg-amber-400/15 transition cursor-pointer"
                    >
                      <DummyAvatar
                        pubkey={entry.senderPubkey}
                        className="w-4 h-4 rounded-full object-cover flex-shrink-0"
                      />
                      <span>{formatZapAmount(entry.amountSats)}</span>
                    </button>
                  ))}
                </div>

                {isZapExpanded && zapEntries.length > 0 && (
                  <div
                    className={`rounded-xl border border-amber-400/30 p-2.5 text-xs space-y-1 ${
                      isDark ? 'bg-slate-900/90 text-slate-100' : 'bg-amber-50/70 text-slate-900'
                    }`}
                  >
                    {zapEntries.map((entry) => (
                      <div
                        key={`detail-${entry.id}`}
                        className="flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => onSelectUser?.(entry.senderPubkey, null)}
                            className="font-mono text-[11px] text-amber-400 hover:underline cursor-pointer"
                          >
                            {formatShortPubkey(entry.senderPubkey)}
                          </button>
                          {entry.comment && (
                            <div className="text-[11px] opacity-85 break-words">
                              {entry.comment}
                            </div>
                          )}
                        </div>
                        <span className="font-mono font-bold text-amber-400 flex-shrink-0">
                          ⚡ {entry.amountSats.toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </article>
    );
  };

  const guestLoginBtnClass = isDark
    ? 'bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/30'
    : 'bg-[#E3F8FE] hover:bg-[#CFF0FA] text-sky-950 border border-sky-200/90';

  const guestCreateBtnClass = isDark
    ? 'bg-orange-400/20 hover:bg-orange-400/30 text-orange-200 border border-orange-300/30'
    : 'bg-[#FEE9D6] hover:bg-[#FDD8B5] text-orange-950 border border-orange-200/90';

  const activeTabUnderlineClass =
    mode === 'HINOTORI'
      ? isDark
        ? 'border-orange-400 text-orange-300'
        : 'border-orange-500 text-orange-700'
      : isDark
        ? 'border-sky-400 text-sky-300'
        : 'border-sky-600 text-sky-800';

  return (
    <div
      ref={modalScrollRef}
      onScroll={handleModalScroll}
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
          className={`sticky top-0 z-30 flex items-center justify-between gap-2 px-4 py-3 border-b backdrop-blur-md ${
            isDark
              ? 'bg-black/90 border-slate-800 text-white'
              : 'bg-white/90 border-slate-200 text-slate-900'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={closeFromUi}
              aria-label="戻る"
              title="戻る"
              className={`p-1.5 rounded-full transition flex items-center justify-center flex-shrink-0 ${
                isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'
              }`}
            >
              <ArrowLeft size={18} strokeWidth={2} />
            </button>
            <h2 className="text-base font-bold tracking-wide truncate">
              {isEditing ? 'プロフィール編集' : displayName}
            </h2>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {isOwnProfile && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
                aria-label="設定"
                title="設定"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border border-slate-700 hover:border-slate-500 transition"
              >
                <Settings size={14} strokeWidth={1.8} />
                <span>設定</span>
              </button>
            )}
          </div>
        </div>

        {isEditing ? (
          <ProfileEditForm
            initialMetadata={metadata}
            rawContentObj={rawContentObj}
            auth={auth}
            isDark={isDark}
            onCancel={() => setIsEditing(false)}
            onSaved={(nextMetadata, nextRawObj) => {
              setMetadata(nextMetadata);
              setRawContentObj(nextRawObj);
              setIsEditing(false);
            }}
          />
        ) : (
          <div className="flex-1">
            <div
              className={`relative z-0 h-32 overflow-hidden ${
                isDark ? 'bg-white/[0.04]' : 'bg-black/[0.04]'
              }`}
            >
              {metadata?.banner && (
                <img
                  src={metadata.banner}
                  alt="banner"
                  className="w-full h-full object-cover block"
                  onError={(e) => (e.currentTarget.style.display = 'none')}
                />
              )}
            </div>

            <div
              className={`relative z-10 px-4 pb-4 border-b ${
                isDark ? 'border-slate-800' : 'border-slate-200'
              }`}
            >
              <div className="-mt-10 mb-3 flex items-end justify-between gap-2 flex-wrap">
                {loadProfilePictures && metadata?.picture ? (
                  <img
                    src={metadata.picture}
                    alt={displayName}
                    className={`relative z-10 w-20 h-20 rounded-full object-cover flex-shrink-0 border-4 bg-slate-700 ${
                      isDark ? 'border-black' : 'border-white'
                    }`}
                  />
                ) : (
                  <DummyAvatar
                    pubkey={pubkey}
                    alt={displayName}
                    className={`relative z-10 w-20 h-20 rounded-full object-cover flex-shrink-0 border-4 ${
                      isDark ? 'border-black' : 'border-white'
                    }`}
                  />
                )}

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={handleCopyNpub}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] border border-slate-700 hover:border-slate-500 opacity-80 transition cursor-pointer"
                  >
                    {copied ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copied ? 'コピー済' : 'npub'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyProfileLink}
                    title={profileShareUrl}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] border border-slate-700 hover:border-slate-500 opacity-80 transition cursor-pointer"
                  >
                    {linkCopied ? <Check size={12} /> : <Link2 size={12} />}
                    <span>{linkCopied ? 'リンクコピー済' : 'リンク'}</span>
                  </button>

                  {isOwnProfile ? (
                    <button
                      type="button"
                      onClick={() => {
                        setShowScrollTop(false);
                        setIsEditing(true);
                      }}
                      className="flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-bold border border-slate-700 hover:border-slate-500 transition cursor-pointer"
                    >
                      <SquarePen size={12} strokeWidth={1.8} />
                      <span>プロフィールを編集</span>
                    </button>
                  ) : (
                    auth?.pubkey && (
                      <button
                        type="button"
                        onClick={handleToggleFollow}
                        disabled={isTogglingFollow}
                        className={`flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-bold border transition disabled:opacity-50 cursor-pointer ${
                          isFollowing
                            ? 'border-blue-500 bg-blue-600/20 text-blue-300 hover:border-red-500 hover:bg-red-500/15 hover:text-red-300'
                            : 'border-blue-500 bg-blue-600 text-white hover:bg-blue-500'
                        }`}
                      >
                        {isFollowing ? (
                          <>
                            <UserCheck size={12} strokeWidth={2} />
                            <span>フォロー中</span>
                          </>
                        ) : (
                          <>
                            <UserPlus size={12} strokeWidth={2} />
                            <span>フォロー</span>
                          </>
                        )}
                      </button>
                    )
                  )}
                </div>
              </div>

              {loadingProfile && !metadata ? (
                <div className="py-3 text-xs opacity-60">プロフィールを読み込み中...</div>
              ) : (
                <div className="space-y-2">
                  <div>
                    <div className="text-lg font-bold leading-snug">{displayName}</div>
                    <div className="text-xs opacity-60">{handle}</div>
                    {metadata?.nip05 && (
                      <div className="text-xs text-blue-400 mt-0.5">{metadata.nip05}</div>
                    )}
                    {metadata?.lud16 && (
                      <div className="inline-flex items-center gap-1 text-xs text-amber-400 font-mono break-all mt-0.5">
                        <Zap size={12} strokeWidth={2.2} className="flex-shrink-0" />
                        <span>{metadata.lud16}</span>
                      </div>
                    )}
                  </div>

                  {metadata?.about && (
                    <div className="text-sm leading-relaxed whitespace-pre-wrap break-words opacity-90">
                      {renderAboutText(metadata.about, {
                        onSelectUser: onSelectUser ? (pk) => onSelectUser(pk) : undefined,
                        onOpenThread,
                        onSelectHashtag,
                      })}
                    </div>
                  )}

                  {metadata?.website &&
                    (() => {
                      const websiteHref = normalizeHttpUrl(metadata.website);
                      if (!websiteHref) {
                        return (
                          <span className="inline-flex items-center gap-1 text-xs opacity-75 break-all">
                            {metadata.website}
                          </span>
                        );
                      }
                      return (
                        <a
                          href={websiteHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-xs text-blue-400 hover:underline break-all"
                        >
                          <span>{metadata.website}</span>
                          <ExternalLink size={12} />
                        </a>
                      );
                    })()}

                  {badges.length > 0 && (
                    <div className="pt-2">
                      <div className="grid grid-cols-11 gap-1.5 items-center">
                        {displayedBadges.map((b) => {
                          const imgSrc = b.definition.thumb || b.definition.image;
                          const href = getYakitofuUrl(b.definition);
                          return (
                            <a
                              key={b.coordinate}
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              aria-label={b.definition.name}
                              title={
                                b.definition.description
                                  ? `${b.definition.name} - ${b.definition.description}（Yakitofuで開く）`
                                  : `${b.definition.name}（Yakitofuで開く）`
                              }
                              className={`aspect-square w-full rounded-full overflow-hidden border flex items-center justify-center transition hover:scale-105 ${
                                isDark
                                  ? 'bg-purple-500/15 border-purple-400/35 text-purple-200'
                                  : 'bg-purple-50 border-purple-200 text-purple-900'
                              }`}
                            >
                              {imgSrc ? (
                                <img
                                  src={imgSrc}
                                  alt={b.definition.name}
                                  className="w-full h-full object-cover"
                                  onError={(e) => {
                                    e.currentTarget.style.display = 'none';
                                  }}
                                />
                              ) : (
                                <Award className="w-3/5 h-3/5 text-purple-400" />
                              )}
                            </a>
                          );
                        })}

                        {hasOverflowBadges && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setIsBadgesExpanded(true);
                            }}
                            aria-label={`ほか${badges.length - (MAX_BADGE_SLOTS - 1)}個のバッジを2行目以降に表示`}
                            title={`ほか${badges.length - (MAX_BADGE_SLOTS - 1)}個のバッジを表示`}
                            className={`aspect-square w-full rounded-full border flex items-center justify-center font-mono font-bold leading-none select-none transition hover:scale-105 cursor-pointer ${
                              overflowBadgeCount >= 10
                                ? 'text-[9px] sm:text-[10px]'
                                : 'text-[11px] sm:text-xs'
                            } ${
                              isDark
                                ? 'bg-white/[0.06] hover:bg-white/[0.12] border-slate-600 text-slate-200'
                                : 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                            }`}
                          >
                            +{overflowBadgeCount}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="pt-1 text-[11px] font-mono opacity-50 break-all">
                    {npub}
                  </div>
                </div>
              )}

              {isGuest && (
                <div
                  className={`mt-4 p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    isDark
                      ? 'bg-white/[0.03] border-slate-800 text-slate-200'
                      : 'bg-slate-50 border-slate-200 text-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src="/Illumination.png"
                      alt="hinotr"
                      className="w-9 h-9 object-contain flex-shrink-0 select-none pointer-events-none"
                    />
                    <div className="text-left min-w-0">
                      <div className="text-xs font-bold">
                        {guestPromptMsg || 'hinotr で Nostr を始めてみませんか？'}
                      </div>
                      <div className="text-[11px] opacity-70">
                        A Nostr client by B&apos;z fans, for B&apos;z fans.
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenLogin?.()}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition cursor-pointer ${guestLoginBtnClass}`}
                    >
                      ログイン
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenCreateAccount?.()}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition cursor-pointer ${guestCreateBtnClass}`}
                    >
                      新しく始める
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div>
              <div
                role="tablist"
                aria-label="プロフィール一覧タブ"
                className={`grid grid-cols-3 border-b text-xs font-bold ${
                  isDark
                    ? 'border-slate-800/80 bg-white/[0.02]'
                    : 'border-slate-200 bg-black/[0.02]'
                }`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'posts'}
                  onClick={() => setActiveTab('posts')}
                  className={`py-3 text-center border-b-2 transition cursor-pointer ${
                    activeTab === 'posts'
                      ? activeTabUnderlineClass
                      : 'border-transparent opacity-60 hover:opacity-100'
                  }`}
                >
                  投稿一覧
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'media'}
                  onClick={() => setActiveTab('media')}
                  className={`py-3 text-center border-b-2 transition cursor-pointer ${
                    activeTab === 'media'
                      ? activeTabUnderlineClass
                      : 'border-transparent opacity-60 hover:opacity-100'
                  }`}
                >
                  画像
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'bookmarks'}
                  onClick={() => setActiveTab('bookmarks')}
                  className={`py-3 text-center border-b-2 transition cursor-pointer ${
                    activeTab === 'bookmarks'
                      ? activeTabUnderlineClass
                      : 'border-transparent opacity-60 hover:opacity-100'
                  }`}
                >
                  ブックマーク
                </button>
              </div>

              {activeTab === 'posts' && (
                <>
                  {loadingPosts && feedItems.length === 0 ? (
                    <div className="p-8 text-center text-xs opacity-60">
                      投稿を読み込み中...
                    </div>
                  ) : feedItems.length === 0 ? (
                    <div className="p-8 text-center text-xs opacity-50">
                      投稿はまだありません
                    </div>
                  ) : (
                    <>
                      {feedItems.map((item, idx) => renderFeedItem(item, idx))}
                      {hasMorePosts && (
                        <div className="p-4 flex justify-center">
                          <button
                            type="button"
                            onClick={handleLoadMorePosts}
                            disabled={isLoadingMore}
                            className={`flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full text-xs font-bold border transition disabled:opacity-50 ${
                              isDark
                                ? 'border-slate-700 bg-transparent hover:bg-white/[0.04] text-slate-200'
                                : 'border-slate-300 bg-transparent hover:bg-black/[0.02] text-slate-800'
                            }`}
                          >
                            {isLoadingMore ? (
                              <>
                                <Loader2 size={14} className="animate-spin" />
                                <span>読み込み中...</span>
                              </>
                            ) : (
                              <>
                                <ChevronDown size={14} />
                                <span>もっと読み込む</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}

              {activeTab === 'media' && (
                <>
                  {loadingPosts && mediaFeedItems.length === 0 ? (
                    <div className="p-8 text-center text-xs opacity-60">
                      画像を読み込み中...
                    </div>
                  ) : mediaFeedItems.length === 0 ? (
                    <div className="p-8 text-center text-xs opacity-50">
                      画像付きの投稿はまだありません
                    </div>
                  ) : (
                    mediaFeedItems.map((item, idx) => renderFeedItem(item, idx))
                  )}
                </>
              )}

              {activeTab === 'bookmarks' && (
                <>
                  {loadingBookmarks ? (
                    <div className="p-8 text-center text-xs opacity-60">
                      ブックマークを読み込み中...
                    </div>
                  ) : visibleBookmarkItems.length === 0 ? (
                    <div className="p-8 text-center text-xs opacity-50">
                      ブックマークはまだありません
                    </div>
                  ) : (
                    visibleBookmarkItems.map((item, idx) => renderFeedItem(item, idx))
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {showScrollTop && (
        <button
          type="button"
          onClick={handleScrollToTop}
          aria-label="一番上へ戻る"
          title="一番上へ戻る"
          className="fixed bottom-6 right-6 lg:right-auto lg:left-[calc(50%+20rem)] lg:bottom-6 w-14 h-14 bg-blue-600 hover:bg-blue-500 text-white rounded-full shadow-2xl overflow-hidden flex items-center justify-center transition-all duration-200 active:scale-95 hover:scale-105 z-40"
        >
          <img
            src="/tak.png"
            alt=""
            className="w-full h-full object-cover rounded-full pointer-events-none select-none"
          />
        </button>
      )}

      {zapTargetEvent && (
        <ZapModal
          isOpen={Boolean(zapTargetEvent)}
          onClose={() => setZapTargetEvent(null)}
          recipientPubkey={zapTargetEvent.pubkey}
          recipientName={
            zapTargetEvent.pubkey === pubkey
              ? displayName
              : authorsMap[zapTargetEvent.pubkey]?.name || displayName
          }
          recipientLud16={
            zapTargetEvent.pubkey === pubkey
              ? metadata?.lud16
              : authorsMap[zapTargetEvent.pubkey]?.lud16 || metadata?.lud16
          }
          targetEvent={zapTargetEvent}
          auth={auth}
          isDark={isDark}
          onSuccess={(amountSats, comment) => {
            const targetId = zapTargetEvent.id;
            const nowSec = Math.floor(Date.now() / 1000);
            const entryId = `local-${targetId}-${nowSec}-${Math.random()
              .toString(36)
              .slice(2, 7)}`;

            recordLocalZapHistory({
              id: entryId,
              targetEventId: targetId,
              senderPubkey: auth?.pubkey || 'unknown',
              amountSats,
              createdAt: nowSec,
              comment,
            });

            setZappedCountByPost((prev) => ({
              ...prev,
              [targetId]: (prev[targetId] || 0) + amountSats,
            }));
          }}
        />
      )}

      <RepostChoiceModal
        isOpen={Boolean(repostTargetEvent)}
        onClose={() => setRepostTargetEvent(null)}
        onDirectRepost={async () => {
          await executeDirectRepost();
          setRepostTargetEvent(null);
        }}
        onQuoteRepost={() => {
          const target = repostTargetEvent;
          setRepostTargetEvent(null);
          if (target) {
            setComposerTargetEvent(target);
            setComposerMode('quote');
          }
        }}
      />

      <PostComposerModal
        composerMode={composerMode}
        targetEvent={composerMode ? (composerTargetEvent as TimelinePost | null) : null}
        targetDisplayName={
          composerTargetEvent
            ? composerTargetEvent.pubkey === pubkey
              ? displayName
              : authorsMap[composerTargetEvent.pubkey]?.name || displayName
            : displayName
        }
        mode={mode}
        auth={auth}
        onClose={() => {
          setComposerMode(null);
          setComposerTargetEvent(null);
        }}
        onPublished={({ composerMode: sentMode, targetEvent: sentTarget }) => {
          if (sentMode === 'quote' && sentTarget?.id) {
            setRepostedMap((prev) => ({ ...prev, [sentTarget.id]: true }));
          }
        }}
      />
    </div>
  );
}
