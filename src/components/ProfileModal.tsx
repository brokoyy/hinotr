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
  MessageCircle,
  Repeat2,
  Star,
  Quote,
  Smile,
  ImagePlus,
  Loader2,
  UserPlus,
  UserCheck,
  ChevronDown,
  Zap,
  X,
} from 'lucide-react';
import type { AppMode } from '../types/nostr';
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
import { PRESET_ZAP_AMOUNTS, sendZap } from '../lib/zap';
import { useBackButton } from '../hooks/useBackButton';
import { EmojiPicker } from './EmojiPicker';
import { HashtagClickableText } from './HashtagModal';
import {
  loadMediaCompressionSettings,
  compressImageFile,
  compressVideoFile,
} from '../lib/mediaCompression';

interface ProfileModalProps {
  isOpen: boolean;
  pubkey: string | null;
  auth?: StoredAuth | null;
  mode?: AppMode;
  initialProfile?: {
    name?: string;
    display_name?: string;
    about?: string;
    picture?: string;
    banner?: string;
    nip05?: string;
    website?: string;
    lud16?: string;
  } | null;
  onClose: () => void;
  onOpenSettings: () => void;
  onSelectHashtag?: (tag: string) => void;
  onOpenThread?: (post: NostrEvent) => void;
  isDark?: boolean;
}

interface Kind0Metadata {
  name?: string;
  display_name?: string;
  about?: string;
  picture?: string;
  banner?: string;
  nip05?: string;
  website?: string;
  lud16?: string;
}

interface QuotedPostPreview {
  event: NostrEvent;
  authorName: string;
  authorHandle: string;
  authorPicture?: string;
}

type ComposerMode = 'reply' | 'quote' | null;

const POST_FETCH_LIMIT = 178;
const SCROLL_TOP_THRESHOLD = 120;
const IMAGE_URL_REGEX = /^https?:\/\/[^\s]+?\.(?:png|jpg|jpeg|gif|webp)(?:\?[^\s]*)?$/i;
const INLINE_IMAGE_REGEX = /(https?:\/\/[^\s]+?\.(?:png|jpg|jpeg|gif|webp)(?:\?[^\s]*)?)/gi;
const VIDEO_URL_REGEX = /^https?:\/\/[^\s]+?\.(?:mp4|webm|mov)(?:\?[^\s]*)?$/i;
const GENERAL_URL_REGEX = /^https?:\/\/[^\s]+$/i;
const NOSTR_QUOTE_TOKEN_REGEX = /(?:nostr:)?((?:note1|nevent1)[023456789acdefghjklmnpqrstuvwxyz]+)/gi;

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

function extractQuoteTargetIds(ev: NostrEvent): string[] {
  const ids = new Set<string>();

  for (const tag of ev.tags || []) {
    if (tag[0] === 'q' && tag[1]) {
      ids.add(tag[1]);
    }
  }

  const matches = ev.content.matchAll(NOSTR_QUOTE_TOKEN_REGEX);
  for (const match of matches) {
    const bech32 = match[1];
    if (!bech32) continue;
    try {
      const decoded = nip19.decode(bech32);
      if (decoded.type === 'note' && typeof decoded.data === 'string') {
        ids.add(decoded.data);
      } else if (decoded.type === 'nevent' && decoded.data?.id) {
        ids.add(decoded.data.id);
      }
    } catch {}
  }

  return Array.from(ids);
}

function stripQuoteTokensFromLine(line: string): string {
  return line.replace(NOSTR_QUOTE_TOKEN_REGEX, '').trim();
}

function ProfilePostBody({
  content,
  tags,
  quotedPreviews,
  onSelectHashtag,
  onOpenThread,
  isDark,
}: {
  content: string;
  tags: string[][];
  quotedPreviews: Record<string, QuotedPostPreview>;
  onSelectHashtag?: (tag: string) => void;
  onOpenThread?: (post: NostrEvent) => void;
  isDark: boolean;
}) {
  const lines = content.split(/\r?\n/);
  const previews = Object.values(quotedPreviews);

  return (
    <div className="min-w-0 max-w-full overflow-hidden space-y-1">
      {lines.map((line, lineIndex) => {
        const cleanedLine = stripQuoteTokensFromLine(line);
        const trimmed = cleanedLine.trim();

        if (!trimmed) {
          if (!line.trim()) {
            return <div key={`br-${lineIndex}`} className="h-2.5" />;
          }
          return null;
        }

        if (IMAGE_URL_REGEX.test(trimmed)) {
          return (
            <img
              key={`img-${lineIndex}`}
              src={trimmed}
              alt="media"
              onClick={(e) => e.stopPropagation()}
              className="my-2 rounded-lg max-h-96 max-w-full object-cover block"
              onError={(e) => (e.currentTarget.style.display = 'none')}
            />
          );
        }

        if (VIDEO_URL_REGEX.test(trimmed)) {
          return (
            <video
              key={`vid-${lineIndex}`}
              src={trimmed}
              controls
              onClick={(e) => e.stopPropagation()}
              className="my-2 rounded-lg max-h-96 max-w-full w-full block"
            />
          );
        }

        if (GENERAL_URL_REGEX.test(trimmed)) {
          return (
            <a
              key={`url-${lineIndex}`}
              href={trimmed}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="block text-xs text-blue-400 underline truncate my-1"
            >
              {trimmed}
            </a>
          );
        }

        const parts = cleanedLine.split(INLINE_IMAGE_REGEX);
        const hasInlineImage = parts.some((part) => IMAGE_URL_REGEX.test(part.trim()));

        if (!hasInlineImage) {
          return (
            <p
              key={`line-${lineIndex}`}
              className="text-sm leading-relaxed whitespace-pre-wrap break-words min-w-0"
            >
              <HashtagClickableText
                text={cleanedLine}
                tags={tags}
                onSelectHashtag={onSelectHashtag}
              />
            </p>
          );
        }

        return (
          <div key={`line-mixed-${lineIndex}`} className="min-w-0 space-y-1">
            {parts.map((part, partIndex) => {
              if (!part) return null;
              const trimmedPart = part.trim();
              if (IMAGE_URL_REGEX.test(trimmedPart)) {
                return (
                  <img
                    key={`inline-img-${lineIndex}-${partIndex}`}
                    src={trimmedPart}
                    alt="media"
                    onClick={(e) => e.stopPropagation()}
                    className="my-2 rounded-lg max-h-96 max-w-full object-cover block"
                    onError={(e) => (e.currentTarget.style.display = 'none')}
                  />
                );
              }
              if (!trimmedPart) return null;
              return (
                <p
                  key={`inline-txt-${lineIndex}-${partIndex}`}
                  className="text-sm leading-relaxed whitespace-pre-wrap break-words min-w-0"
                >
                  <HashtagClickableText
                    text={part}
                    tags={tags}
                    onSelectHashtag={onSelectHashtag}
                  />
                </p>
              );
            })}
          </div>
        );
      })}

      {previews.map((q) => (
        <div
          key={q.event.id}
          onClick={(e) => {
            e.stopPropagation();
            onOpenThread?.(q.event);
          }}
          className={`mt-2 p-3 rounded-xl border transition-colors cursor-pointer ${
            isDark
              ? 'bg-white/[0.03] border-slate-800 hover:bg-white/[0.06]'
              : 'bg-black/[0.02] border-slate-200 hover:bg-black/[0.04]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 mb-1">
            {q.authorPicture ? (
              <img
                src={q.authorPicture}
                alt={q.authorName}
                className="w-4 h-4 rounded-full object-cover flex-shrink-0"
              />
            ) : (
              <div className="w-4 h-4 rounded-full bg-slate-700 text-white text-[9px] font-bold flex items-center justify-center flex-shrink-0">
                {q.authorName.slice(0, 1).toUpperCase()}
              </div>
            )}
            <span className="text-xs font-bold truncate">{q.authorName}</span>
            <span className="text-[11px] opacity-60 truncate">{q.authorHandle}</span>
          </div>
          <p className="text-xs leading-relaxed whitespace-pre-wrap break-words opacity-90 line-clamp-4">
            {q.event.content}
          </p>
        </div>
      ))}
    </div>
  );
}

export function ProfileModal({
  isOpen,
  pubkey,
  auth,
  mode = 'PHANTOM',
  initialProfile,
  onClose,
  onOpenSettings,
  onSelectHashtag,
  onOpenThread,
  isDark = true,
}: ProfileModalProps) {
  const { closeFromUi } = useBackButton(Boolean(isOpen && pubkey), onClose);

  const modalScrollRef = useRef<HTMLDivElement>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);

  const [metadata, setMetadata] = useState<Kind0Metadata | null>(initialProfile ?? null);
  const [rawContentObj, setRawContentObj] = useState<Record<string, any>>({});
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [copied, setCopied] = useState(false);

  const [isFollowing, setIsFollowing] = useState(false);
  const [isTogglingFollow, setIsTogglingFollow] = useState(false);
  const [latestContactEvent, setLatestContactEvent] = useState<NostrEvent | null>(null);

  const [userPosts, setUserPosts] = useState<NostrEvent[]>([]);
  const [quotedPostsMap, setQuotedPostsMap] = useState<Record<string, QuotedPostPreview>>({});
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [oldestPostCreatedAt, setOldestPostCreatedAt] = useState<number | null>(null);

  const [reactionsByPost, setReactionsByPost] = useState<Record<string, NostrEvent[]>>({});
  const [myReactionsMap, setMyReactionsMap] = useState<Record<string, StoredReactionInfo>>({});
  const [repostedMap, setRepostedMap] = useState<Record<string, boolean>>({});
  const [reactingId, setReactingId] = useState<string | null>(null);
  const [repostingId, setRepostingId] = useState<string | null>(null);

  const [zapTargetEvent, setZapTargetEvent] = useState<NostrEvent | null>(null);
  const [zapPreset, setZapPreset] = useState<number | null>(178);
  const [zapAmountInput, setZapAmountInput] = useState<string>('178');
  const [zapComment, setZapComment] = useState<string>('');
  const [isZapping, setIsZapping] = useState<boolean>(false);
  const [zapError, setZapError] = useState<string | null>(null);
  const [zapStatus, setZapStatus] = useState<string | null>(null);
  const [zappedCountByPost, setZappedCountByPost] = useState<Record<string, number>>({});

  const [repostTargetEvent, setRepostTargetEvent] = useState<NostrEvent | null>(null);
  const [composerMode, setComposerMode] = useState<ComposerMode>(null);
  const [composerTargetEvent, setComposerTargetEvent] = useState<NostrEvent | null>(null);
  const [composerContent, setComposerContent] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [editForm, setEditForm] = useState<Kind0Metadata>({
    display_name: '',
    name: '',
    about: '',
    picture: '',
    banner: '',
    nip05: '',
    website: '',
    lud16: '',
  });

  const isOwnProfile = Boolean(auth?.pubkey && pubkey && auth.pubkey === pubkey);

  const hydrateReactionsForPosts = async (
    targetPosts: NostrEvent[],
    relays: string[],
    onDone?: (
      rxMap: Record<string, NostrEvent[]>,
      mineMap: Record<string, StoredReactionInfo>
    ) => void
  ) => {
    const postIds = targetPosts.map((p) => p.id);
    if (postIds.length === 0) return;

    const fetchedReactions = await pool.querySync(relays, {
      '#e': postIds,
      kinds: [7],
      limit: Math.max(200, postIds.length * 4),
    } as any);

    const rxMap: Record<string, NostrEvent[]> = {};
    const initialMine: Record<string, StoredReactionInfo> = {};

    for (const id of postIds) {
      rxMap[id] = [];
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

    onDone?.(rxMap, initialMine);
  };

  const hydrateQuotedPosts = async (
    targetPosts: NostrEvent[],
    relays: string[],
    onDone?: (map: Record<string, QuotedPostPreview>) => void
  ) => {
    const quoteIds = Array.from(
      new Set(targetPosts.flatMap((ev) => extractQuoteTargetIds(ev)))
    );
    if (quoteIds.length === 0) return;

    const quotedEvents = await pool.querySync(relays, {
      ids: quoteIds,
      kinds: [1, 1111],
      limit: Math.max(50, quoteIds.length * 2),
    } as any);

    const eventById = new Map<string, NostrEvent>();
    for (const qEv of quotedEvents) {
      if (qEv?.id && !eventById.has(qEv.id)) {
        eventById.set(qEv.id, qEv);
      }
    }

    const authorPubkeys = Array.from(
      new Set(Array.from(eventById.values()).map((ev) => ev.pubkey))
    );

    const profileByPubkey = new Map<string, Kind0Metadata>();
    if (authorPubkeys.length > 0) {
      const profileEvents = await pool.querySync(relays, {
        kinds: [0],
        authors: authorPubkeys,
        limit: Math.max(50, authorPubkeys.length * 3),
      } as any);

      const sortedProfiles = profileEvents.sort((a, b) => b.created_at - a.created_at);
      for (const pEv of sortedProfiles) {
        if (!profileByPubkey.has(pEv.pubkey)) {
          try {
            profileByPubkey.set(pEv.pubkey, JSON.parse(pEv.content));
          } catch {}
        }
      }
    }

    const nextMap: Record<string, QuotedPostPreview> = {};
    for (const qId of quoteIds) {
      const qEv = eventById.get(qId);
      if (!qEv) continue;
      const prof = profileByPubkey.get(qEv.pubkey);
      const qNpub = (() => {
        try {
          return nip19.npubEncode(qEv.pubkey);
        } catch {
          return qEv.pubkey;
        }
      })();
      nextMap[qId] = {
        event: qEv,
        authorName: prof?.display_name || prof?.name || `${qNpub.slice(0, 12)}...`,
        authorHandle: prof?.name
          ? `@${prof.name}`
          : `@${qNpub.slice(0, 10)}...${qNpub.slice(-4)}`,
        authorPicture: prof?.picture,
      };
    }

    onDone?.(nextMap);
  };

  useEffect(() => {
    if (!isOpen || !pubkey) {
      setIsEditing(false);
      setShowScrollTop(false);
      setZapTargetEvent(null);
      return;
    }

    setShowScrollTop(false);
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
    setUserPosts([]);
    setQuotedPostsMap({});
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
            kinds: [1, 1111],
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

        const uniquePostsMap = new Map<string, NostrEvent>();
        for (const ev of authoredEvents) {
          if (ev?.id && !uniquePostsMap.has(ev.id)) {
            uniquePostsMap.set(ev.id, ev);
          }
        }
        const sortedPosts = Array.from(uniquePostsMap.values()).sort(
          (a, b) => b.created_at - a.created_at
        );
        setUserPosts(sortedPosts);
        setLoadingPosts(false);

        if (sortedPosts.length > 0) {
          setOldestPostCreatedAt(sortedPosts[sortedPosts.length - 1].created_at);
          setHasMorePosts(authoredEvents.length >= POST_FETCH_LIMIT);
        } else {
          setHasMorePosts(false);
        }

        if (sortedPosts.length > 0) {
          await Promise.all([
            hydrateReactionsForPosts(sortedPosts, relays, (rxMap, initialMine) => {
              if (!isMounted) return;
              setReactionsByPost(rxMap);
              setMyReactionsMap((prev) => ({ ...prev, ...initialMine }));
            }),
            hydrateQuotedPosts(sortedPosts, relays, (qMap) => {
              if (!isMounted) return;
              setQuotedPostsMap((prev) => ({ ...prev, ...qMap }));
            }),
          ]);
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
        kinds: [1, 1111],
        authors: [pubkey],
        until: untilTs,
        limit: POST_FETCH_LIMIT,
      } as any);

      const mergedMap = new Map<string, NostrEvent>();
      for (const ev of userPosts) {
        if (ev?.id) mergedMap.set(ev.id, ev);
      }

      const newlyAdded: NostrEvent[] = [];
      for (const ev of olderEvents) {
        if (ev?.id && !mergedMap.has(ev.id)) {
          mergedMap.set(ev.id, ev);
          newlyAdded.push(ev);
        }
      }

      const sortedAll = Array.from(mergedMap.values()).sort(
        (a, b) => b.created_at - a.created_at
      );
      setUserPosts(sortedAll);

      if (sortedAll.length > 0) {
        setOldestPostCreatedAt(sortedAll[sortedAll.length - 1].created_at);
      }
      setHasMorePosts(olderEvents.length >= POST_FETCH_LIMIT && newlyAdded.length > 0);

      if (newlyAdded.length > 0) {
        await Promise.all([
          hydrateReactionsForPosts(newlyAdded, relays, (rxMap, initialMine) => {
            setReactionsByPost((prev) => ({ ...prev, ...rxMap }));
            setMyReactionsMap((prev) => ({ ...prev, ...initialMine }));
          }),
          hydrateQuotedPosts(newlyAdded, relays, (qMap) => {
            setQuotedPostsMap((prev) => ({ ...prev, ...qMap }));
          }),
        ]);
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

  const displayName = metadata?.display_name || metadata?.name || `${npub.slice(0, 12)}...`;
  const handle = metadata?.name
    ? `@${metadata.name}`
    : `@${npub.slice(0, 10)}...${npub.slice(-4)}`;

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

  const handleToggleFollow = async () => {
    if (
      mode === 'HINOTORI' ||
      !auth?.pubkey ||
      !pubkey ||
      isOwnProfile ||
      isTogglingFollow
    ) {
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

  const startEditing = () => {
    if (!isOwnProfile) return;
    setEditForm({
      display_name: metadata?.display_name ?? '',
      name: metadata?.name ?? '',
      about: metadata?.about ?? '',
      picture: metadata?.picture ?? '',
      banner: metadata?.banner ?? '',
      nip05: metadata?.nip05 ?? '',
      website: metadata?.website ?? '',
      lud16: metadata?.lud16 ?? '',
    });
    setShowScrollTop(false);
    setIsEditing(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwnProfile || isSaving) return;

    setIsSaving(true);
    try {
      const nextContentObj: Record<string, any> = {
        ...rawContentObj,
        display_name: editForm.display_name?.trim() || '',
        name: editForm.name?.trim() || '',
        about: editForm.about?.trim() || '',
        picture: editForm.picture?.trim() || '',
        banner: editForm.banner?.trim() || '',
        nip05: editForm.nip05?.trim() || '',
        website: editForm.website?.trim() || '',
        lud16: editForm.lud16?.trim() || '',
      };

      const template = {
        kind: 0,
        created_at: Math.floor(Date.now() / 1000),
        tags: [],
        content: JSON.stringify(nextContentObj),
      };

      const signedEvent = await signNostrEvent(template, auth);
      if (!signedEvent) {
        throw new Error('プロフィールイベントの署名に失敗しました。');
      }

      await Promise.allSettled(pool.publish(getPublishTargetRelays(), signedEvent as any));

      setRawContentObj(nextContentObj);
      setMetadata({
        display_name: nextContentObj.display_name,
        name: nextContentObj.name,
        about: nextContentObj.about,
        picture: nextContentObj.picture,
        banner: nextContentObj.banner,
        nip05: nextContentObj.nip05,
        website: nextContentObj.website,
        lud16: nextContentObj.lud16,
      });
      setIsEditing(false);
    } catch (err) {
      console.error('プロフィール更新エラー:', err);
      alert('プロフィールの保存に失敗しました。ログイン状態を確認してください。');
    } finally {
      setIsSaving(false);
    }
  };

  const openZapForPost = (ev: NostrEvent) => {
    setZapTargetEvent(ev);
    setZapPreset(178);
    setZapAmountInput('178');
    setZapComment('');
    setZapError(null);
    setZapStatus(null);
  };

  const closeZapModal = () => {
    if (isZapping) return;
    setZapTargetEvent(null);
    setZapError(null);
    setZapStatus(null);
  };

  const handleZapAmountInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setZapAmountInput(raw);
    const num = Number(raw);
    if ((PRESET_ZAP_AMOUNTS as readonly number[]).includes(num)) {
      setZapPreset(num);
    } else {
      setZapPreset(null);
    }
    setZapError(null);
  };

  const handleSendZap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!zapTargetEvent || isZapping) return;

    setZapError(null);
    setZapStatus(null);

    const lud16 = metadata?.lud16?.trim() || '';
    if (!lud16) {
      setZapError('Lightning アドレス（lud16）が設定されていません。');
      return;
    }

    const amountSats = Number(zapAmountInput);
    if (!Number.isFinite(amountSats) || amountSats <= 0) {
      setZapError('1以上の Zap 額（sats）を入力してください。');
      return;
    }

    setIsZapping(true);
    try {
      const res = await sendZap({
        amountSats,
        comment: zapComment,
        recipientPubkey: zapTargetEvent.pubkey,
        recipientLud16: lud16,
        targetEvent: zapTargetEvent,
        auth,
      });

      setZappedCountByPost((prev) => ({
        ...prev,
        [zapTargetEvent.id]: (prev[zapTargetEvent.id] || 0) + amountSats,
      }));

      if (res.paidViaWebLn) {
        setZapStatus(`${amountSats.toLocaleString()} sats の Zap を送信しました！`);
        setTimeout(() => {
          closeZapModal();
        }, 900);
      } else {
        setZapStatus('ウォレットを起動しました。インボイスを確認して支払ってください。');
      }
    } catch (err: any) {
      setZapError(err?.message || 'Zap の送信に失敗しました。');
    } finally {
      setIsZapping(false);
    }
  };

  const handleReactionClick = async (targetEv: NostrEvent) => {
    if (mode === 'HINOTORI' || reactingId === targetEv.id) return;

    const picked = pickRandomCustomReaction();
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

  const executeDirectRepost = async (targetEv: NostrEvent) => {
    if (mode === 'HINOTORI' || repostingId === targetEv.id) return;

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

  const openComposer = (nextMode: Exclude<ComposerMode, null>, targetEv: NostrEvent) => {
    setComposerMode(nextMode);
    setComposerTargetEvent(targetEv);
    setComposerContent('');
    setShowEmojiPicker(false);
    setTimeout(() => {
      textareaRef.current?.focus();
    }, 0);
  };

  const closeComposer = () => {
    if (isSubmitting || isUploading) return;
    setComposerMode(null);
    setComposerTargetEvent(null);
    setComposerContent('');
    setShowEmojiPicker(false);
  };

  const handleSelectEmoji = (emoji: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      setComposerContent((prev) => prev + emoji);
      return;
    }
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const next = composerContent.substring(0, start) + emoji + composerContent.substring(end);
    setComposerContent(next);
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + emoji.length, start + emoji.length);
    }, 0);
  };

  const uploadFile = async (file: File) => {
    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) return;
    setIsUploading(true);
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
        headers: { Authorization: authHeader },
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
        setComposerContent((prev) => {
          const trimmed = prev.trim();
          return trimmed ? `${trimmed}\n${mediaUrl}` : mediaUrl;
        });
      }
    } catch (err) {
      console.error('メディアアップロードエラー:', err);
      alert('ファイルのアップロードに失敗しました。');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleComposerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      mode === 'HINOTORI' ||
      !composerMode ||
      !composerTargetEvent ||
      isSubmitting ||
      !composerContent.trim()
    ) {
      return;
    }

    setIsSubmitting(true);
    try {
      const tags: string[][] = [buildClientTag()];
      let finalContent = composerContent;

      if (composerMode === 'reply') {
        tags.push(['e', composerTargetEvent.id, '', 'reply']);
        tags.push(['p', composerTargetEvent.pubkey]);
      } else if (composerMode === 'quote') {
        tags.push(['q', composerTargetEvent.id]);
        const noteId = nip19.noteEncode(composerTargetEvent.id);
        const beacon = `nostr:${noteId}`;
        if (!finalContent.includes(noteId)) {
          finalContent = `${finalContent.trim()}\n${beacon}`;
        }
      }

      const template = {
        kind: 1,
        created_at: Math.floor(Date.now() / 1000),
        tags,
        content: finalContent,
      };

      const signedEvent = await signNostrEvent(template, auth);
      if (!signedEvent) {
        throw new Error('イベントの署名に失敗しました。');
      }

      await Promise.allSettled(pool.publish(getPublishTargetRelays(), signedEvent as any));
      if (composerMode === 'quote') {
        setRepostedMap((prev) => ({ ...prev, [composerTargetEvent.id]: true }));
      }
      closeComposer();
    } catch (err) {
      console.error('送信失敗:', err);
      alert('送信に失敗しました。ログイン状態を確認してください。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderUserPostItem = (ev: NostrEvent) => {
    const evReactions = reactionsByPost[ev.id] || [];
    const myReaction = myReactionsMap[ev.id];
    const hasMyOnRelay = auth?.pubkey ? evReactions.some((r) => r.pubkey === auth.pubkey) : false;
    const reactionCount =
      myReaction && !hasMyOnRelay ? evReactions.length + 1 : evReactions.length;
    const hasReposted = Boolean(repostedMap[ev.id]);
    const hasReactionBadge = Boolean(myReaction) || reactionCount > 0;
    const zappedSats = zappedCountByPost[ev.id] || 0;
    const clientName = getClientName(ev.tags);

    const quoteIds = extractQuoteTargetIds(ev);
    const postQuotePreviews: Record<string, QuotedPostPreview> = {};
    for (const qId of quoteIds) {
      if (quotedPostsMap[qId]) {
        postQuotePreviews[qId] = quotedPostsMap[qId];
      }
    }

    return (
      <article
        key={ev.id}
        onClick={() => {
          const selection = window.getSelection?.();
          if (selection && selection.toString().trim().length > 0) return;
          onOpenThread?.(ev);
        }}
        className={`p-4 border-b transition-colors cursor-pointer min-w-0 ${
          isDark
            ? 'border-slate-800/80 hover:bg-white/[0.04]'
            : 'border-slate-200/80 hover:bg-black/[0.02]'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          {metadata?.picture ? (
            <img
              src={metadata.picture}
              alt={displayName}
              className="w-10 h-10 rounded-full object-cover flex-shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-slate-700 text-white flex items-center justify-center text-xs font-bold flex-shrink-0">
              {displayName.slice(0, 2).toUpperCase()}
            </div>
          )}

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                <span className="font-bold text-sm truncate">{displayName}</span>
                <span className="text-xs opacity-60 truncate">{handle}</span>
              </div>
              <span className="text-xs opacity-50 flex-shrink-0">
                {formatTime(ev.created_at)}
              </span>
            </div>

            <div className="mt-1.5">
              <ProfilePostBody
                content={ev.content}
                tags={ev.tags}
                quotedPreviews={postQuotePreviews}
                onSelectHashtag={onSelectHashtag}
                onOpenThread={onOpenThread}
                isDark={isDark}
              />
            </div>

            {mode === 'PHANTOM' && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="flex items-center justify-between gap-2 mt-3 text-xs opacity-80 min-w-0"
              >
                <div className="flex items-center min-w-0">
                  <div className="w-24 flex items-center flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => openComposer('reply', ev)}
                      aria-label="返信"
                      title="返信"
                      className="flex items-center justify-center w-8 h-8 rounded-full border border-slate-700 hover:border-slate-500 hover:text-blue-500 transition-colors flex-shrink-0"
                    >
                      <MessageCircle size={14} strokeWidth={1.8} />
                    </button>
                  </div>

                  <div className="w-24 flex items-center flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => setRepostTargetEvent(ev)}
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

                  <div className="w-24 flex items-center flex-shrink-0">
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

                  <div className="w-24 flex items-center flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => openZapForPost(ev)}
                      aria-label="Zap"
                      title={metadata?.lud16 ? `Zap (${metadata.lud16})` : 'Zap'}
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

                {clientName && (
                  <span className="opacity-60 text-[11px] truncate max-w-[110px] flex-shrink-0 ml-auto">
                    via <span className="font-semibold">{clientName}</span>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </article>
    );
  };

  const effectiveZapAmount = Number(zapAmountInput);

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
          <form onSubmit={handleSaveProfile} className="p-5 space-y-3 text-xs">
            <div>
              <label className="block font-semibold opacity-75 mb-1">表示名 (display_name)</label>
              <input
                type="text"
                value={editForm.display_name ?? ''}
                onChange={(e) => setEditForm({ ...editForm, display_name: e.target.value })}
                className={`w-full px-3 py-2 rounded-xl border ${
                  isDark
                    ? 'bg-black border-slate-700 text-white'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div>
              <label className="block font-semibold opacity-75 mb-1">ユーザーID (name)</label>
              <input
                type="text"
                value={editForm.name ?? ''}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                className={`w-full px-3 py-2 rounded-xl border ${
                  isDark
                    ? 'bg-black border-slate-700 text-white'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div>
              <label className="block font-semibold opacity-75 mb-1">自己紹介 (about)</label>
              <textarea
                rows={3}
                value={editForm.about ?? ''}
                onChange={(e) => setEditForm({ ...editForm, about: e.target.value })}
                className={`w-full px-3 py-2 rounded-xl border resize-none ${
                  isDark
                    ? 'bg-black border-slate-700 text-white'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div>
              <label className="block font-semibold opacity-75 mb-1">アイコン画像URL (picture)</label>
              <input
                type="text"
                value={editForm.picture ?? ''}
                onChange={(e) => setEditForm({ ...editForm, picture: e.target.value })}
                placeholder="https://..."
                className={`w-full px-3 py-2 rounded-xl border font-mono ${
                  isDark
                    ? 'bg-black border-slate-700 text-white'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div>
              <label className="block font-semibold opacity-75 mb-1">バナー画像URL (banner)</label>
              <input
                type="text"
                value={editForm.banner ?? ''}
                onChange={(e) => setEditForm({ ...editForm, banner: e.target.value })}
                placeholder="https://..."
                className={`w-full px-3 py-2 rounded-xl border font-mono ${
                  isDark
                    ? 'bg-black border-slate-700 text-white'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div>
              <label className="block font-semibold opacity-75 mb-1">NIP-05 (nip05)</label>
              <input
                type="text"
                value={editForm.nip05 ?? ''}
                onChange={(e) => setEditForm({ ...editForm, nip05: e.target.value })}
                placeholder="name@example.com"
                className={`w-full px-3 py-2 rounded-xl border ${
                  isDark
                    ? 'bg-black border-slate-700 text-white'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div>
              <label className="block font-semibold opacity-75 mb-1">Webサイト (website)</label>
              <input
                type="text"
                value={editForm.website ?? ''}
                onChange={(e) => setEditForm({ ...editForm, website: e.target.value })}
                placeholder="https://..."
                className={`w-full px-3 py-2 rounded-xl border ${
                  isDark
                    ? 'bg-black border-slate-700 text-white'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div>
              <label className="block font-semibold opacity-75 mb-1">
                Lightning アドレス (lud16)
              </label>
              <input
                type="text"
                value={editForm.lud16 ?? ''}
                onChange={(e) => setEditForm({ ...editForm, lud16: e.target.value })}
                placeholder="name@wallet.example"
                className={`w-full px-3 py-2 rounded-xl border font-mono ${
                  isDark
                    ? 'bg-black border-slate-700 text-white'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                disabled={isSaving}
                className="px-4 py-2 rounded-xl font-bold opacity-75 hover:opacity-100"
              >
                キャンセル
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold transition"
              >
                {isSaving ? '保存中...' : '保存する'}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex-1">
            <div className={`relative z-0 h-32 overflow-hidden ${isDark ? 'bg-white/[0.04]' : 'bg-black/[0.04]'}`}>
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
              <div className="-mt-10 mb-3 flex items-end justify-between gap-2">
                {metadata?.picture ? (
                  <img
                    src={metadata.picture}
                    alt={displayName}
                    className={`relative z-10 w-20 h-20 rounded-full object-cover flex-shrink-0 border-4 bg-slate-700 ${
                      isDark ? 'border-black' : 'border-white'
                    }`}
                  />
                ) : (
                  <div
                    className={`relative z-10 w-20 h-20 rounded-full flex-shrink-0 border-4 bg-slate-700 text-white flex items-center justify-center text-lg font-bold ${
                      isDark ? 'border-black' : 'border-white'
                    }`}
                  >
                    {displayName.slice(0, 2).toUpperCase()}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyNpub}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] border border-slate-700 hover:border-slate-500 opacity-80 transition"
                  >
                    {copied ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copied ? 'コピー済' : 'npub'}</span>
                  </button>

                  {isOwnProfile ? (
                    <button
                      type="button"
                      onClick={startEditing}
                      className="flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-bold border border-slate-700 hover:border-slate-500 transition"
                    >
                      <SquarePen size={12} strokeWidth={1.8} />
                      <span>プロフィールを編集</span>
                    </button>
                  ) : (
                    mode === 'PHANTOM' &&
                    auth?.pubkey && (
                      <button
                        type="button"
                        onClick={handleToggleFollow}
                        disabled={isTogglingFollow}
                        className={`flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-bold border transition disabled:opacity-50 ${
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
                    <p className="text-sm leading-relaxed whitespace-pre-wrap break-words opacity-90">
                      {metadata.about}
                    </p>
                  )}

                  {metadata?.website && (
                    <a
                      href={metadata.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-blue-400 hover:underline break-all"
                    >
                      <span>{metadata.website}</span>
                      <ExternalLink size={12} />
                    </a>
                  )}

                  <div className="pt-1 text-[11px] font-mono opacity-50 break-all">
                    {npub}
                  </div>
                </div>
              )}
            </div>

            <div>
              <div
                className={`px-4 py-2.5 text-xs font-bold opacity-75 border-b ${
                  isDark
                    ? 'border-slate-800/80 bg-white/[0.02]'
                    : 'border-slate-200 bg-black/[0.02]'
                }`}
              >
                投稿一覧
              </div>

              {loadingPosts && userPosts.length === 0 ? (
                <div className="p-8 text-center text-xs opacity-60">投稿を読み込み中...</div>
              ) : userPosts.length === 0 ? (
                <div className="p-8 text-center text-xs opacity-50">投稿はまだありません</div>
              ) : (
                <>
                  {userPosts.map(renderUserPostItem)}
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
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50"
        >
          <div
            className={`w-full max-w-sm rounded-2xl p-5 border shadow-2xl space-y-4 ${
              isDark
                ? 'bg-black border-slate-800 text-white'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between border-b border-slate-700/40 pb-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="p-1.5 rounded-full bg-amber-400/15 text-amber-400 flex-shrink-0">
                  <Zap size={16} strokeWidth={2.2} />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold truncate">Zap を送る</h3>
                  <p className="text-[11px] opacity-65 truncate">{displayName}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeZapModal}
                aria-label="閉じる"
                className="p-1.5 rounded-lg opacity-70 hover:opacity-100 transition"
              >
                <X size={16} />
              </button>
            </div>

            <div className="text-[11px] font-mono opacity-70 truncate">
              LN: {metadata?.lud16?.trim() || '未設定'}
            </div>

            <form onSubmit={handleSendZap} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold opacity-80">
                  金額を選択（sats）
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {PRESET_ZAP_AMOUNTS.map((amt) => {
                    const isActive = zapPreset === amt && Number(zapAmountInput) === amt;
                    return (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => {
                          setZapPreset(amt);
                          setZapAmountInput(String(amt));
                          setZapError(null);
                        }}
                        className={`py-2 px-2.5 rounded-xl text-xs font-mono font-bold border transition flex items-center justify-center gap-1 ${
                          isActive
                            ? 'bg-amber-400 text-slate-950 border-amber-300 shadow'
                            : isDark
                              ? 'bg-white/[0.04] hover:bg-white/[0.08] border-slate-800 text-slate-100'
                              : 'bg-black/[0.02] hover:bg-black/[0.05] border-slate-200 text-slate-800'
                        }`}
                      >
                        <Zap size={12} strokeWidth={2.2} className="flex-shrink-0" />
                        <span>{amt.toLocaleString()}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold opacity-80">
                  手動入力（sats）
                </label>
                <input
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  value={zapAmountInput}
                  onChange={handleZapAmountInputChange}
                  placeholder="任意の sats を入力"
                  className={`w-full px-3 py-2 rounded-xl border text-sm font-mono focus:outline-none focus:border-amber-400 ${
                    isDark
                      ? 'bg-black border-slate-700 text-white'
                      : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold opacity-80">
                  メッセージ（任意）
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={zapComment}
                  onChange={(e) => setZapComment(e.target.value)}
                  placeholder="応援コメントなど..."
                  className={`w-full px-3 py-2 rounded-xl border text-xs focus:outline-none focus:border-amber-400 ${
                    isDark
                      ? 'bg-black border-slate-700 text-white'
                      : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
              </div>

              {zapError && (
                <p className="text-xs text-red-400 font-medium break-words">{zapError}</p>
              )}
              {zapStatus && (
                <p className="text-xs text-emerald-400 font-medium break-words">{zapStatus}</p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeZapModal}
                  disabled={isZapping}
                  className="px-4 py-2 rounded-xl text-xs font-bold opacity-75 hover:opacity-100 transition"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={isZapping || !metadata?.lud16?.trim() || !(effectiveZapAmount > 0)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-slate-950 transition flex items-center gap-1.5"
                >
                  {isZapping ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      <span>準備中...</span>
                    </>
                  ) : (
                    <>
                      <Zap size={14} strokeWidth={2.3} />
                      <span>
                        {effectiveZapAmount > 0
                          ? `${effectiveZapAmount.toLocaleString()} sats Zap`
                          : 'Zap を送る'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {repostTargetEvent && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50"
        >
          <div
            className={`border p-5 rounded-2xl w-full max-w-xs shadow-2xl space-y-4 ${
              isDark
                ? 'bg-black border-slate-800 text-white'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <h3 className="text-base font-bold text-center">リポストしますか？</h3>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={async () => {
                  const target = repostTargetEvent;
                  setRepostTargetEvent(null);
                  await executeDirectRepost(target);
                }}
                className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-green-600 hover:bg-green-500 text-white transition flex items-center justify-center gap-1.5"
              >
                <Repeat2 size={14} strokeWidth={1.8} />
                <span>リポスト</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = repostTargetEvent;
                  setRepostTargetEvent(null);
                  openComposer('quote', target);
                }}
                className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white transition flex items-center justify-center gap-1.5"
              >
                <Quote size={14} strokeWidth={1.8} />
                <span>引用</span>
              </button>
              <button
                type="button"
                onClick={() => setRepostTargetEvent(null)}
                className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold transition ${
                  isDark
                    ? 'bg-white/[0.05] hover:bg-white/[0.1] text-slate-200'
                    : 'bg-black/[0.04] hover:bg-black/[0.08] text-slate-800'
                }`}
              >
                キャンセル
              </button>
            </div>
          </div>
        </div>
      )}

      {composerMode && composerTargetEvent && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50"
        >
          <div
            className={`border p-4 rounded-2xl w-full max-w-lg shadow-2xl relative space-y-3 ${
              isDark
                ? 'bg-black border-slate-800 text-white'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <h2 className="text-lg font-bold">
              {composerMode === 'reply' ? '返信' : '引用リポスト'}
            </h2>

            <div
              className={`p-3 rounded-xl border text-xs space-y-1.5 max-h-36 overflow-y-auto ${
                isDark
                  ? 'bg-white/[0.03] border-slate-800 text-slate-200'
                  : 'bg-black/[0.02] border-slate-200 text-slate-800'
              }`}
            >
              <p className="whitespace-pre-wrap break-words line-clamp-4">
                {composerTargetEvent.content}
              </p>
            </div>

            <form onSubmit={handleComposerSubmit}>
              <div className="relative">
                <textarea
                  ref={textareaRef}
                  value={composerContent}
                  onChange={(e) => setComposerContent(e.target.value)}
                  placeholder={
                    isUploading
                      ? 'アップロード中...'
                      : composerMode === 'reply'
                        ? '返信を入力...'
                        : '引用コメントを入力...'
                  }
                  disabled={isUploading}
                  className={`w-full h-28 border rounded-xl p-3 text-sm focus:outline-none focus:border-blue-500 resize-none disabled:opacity-50 ${
                    isDark
                      ? 'bg-black border-slate-700 text-white'
                      : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
              </div>

              <div className="flex items-center justify-between mt-3">
                <div className="flex items-center gap-1 relative">
                  <button
                    type="button"
                    onClick={() => setShowEmojiPicker((prev) => !prev)}
                    className={`p-2 rounded-xl transition flex items-center justify-center ${
                      isDark
                        ? 'hover:bg-white/[0.06] text-gray-300'
                        : 'hover:bg-black/[0.04] text-slate-700'
                    }`}
                    title="絵文字を挿入"
                    aria-label="絵文字を挿入"
                  >
                    <Smile size={18} strokeWidth={1.8} />
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploading}
                    className={`p-2 rounded-xl transition disabled:opacity-50 flex items-center justify-center ${
                      isDark
                        ? 'hover:bg-white/[0.06] text-gray-300'
                        : 'hover:bg-black/[0.04] text-slate-700'
                    }`}
                    title="画像・動画を添付"
                    aria-label="画像・動画を添付"
                  >
                    {isUploading ? (
                      <Loader2 size={18} strokeWidth={1.8} className="animate-spin" />
                    ) : (
                      <ImagePlus size={18} strokeWidth={1.8} />
                    )}
                  </button>

                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) uploadFile(f);
                    }}
                    accept="image/*,video/*"
                    className="hidden"
                  />

                  {showEmojiPicker && (
                    <EmojiPicker
                      theme={isDark ? 'dark' : 'light'}
                      pubkey={pubkey}
                      onSelect={handleSelectEmoji}
                      onClose={() => setShowEmojiPicker(false)}
                    />
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeComposer}
                    className="px-4 py-2 text-xs font-bold opacity-70 hover:opacity-100"
                  >
                    キャンセル
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || isUploading || !composerContent.trim()}
                    className="px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition"
                  >
                    {isSubmitting
                      ? '送信中...'
                      : isUploading
                        ? 'アップロード中...'
                        : composerMode === 'reply'
                          ? '返信する'
                          : '引用投稿する'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
