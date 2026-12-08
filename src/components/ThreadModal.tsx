import React, { useState, useEffect, useRef } from 'react';
import { nip19 } from 'nostr-tools';
import type { Event as NostrEvent } from 'nostr-tools';
import {
  MessageCircle,
  Repeat2,
  Star,
  Heart,
  Smile,
  ImagePlus,
  Loader2,
  Quote,
  Zap,
  X,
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
import { PRESET_ZAP_AMOUNTS, sendZap } from '../lib/zap';
import { useBackButton } from '../hooks/useBackButton';
import { EmojiPicker } from './EmojiPicker';
import { HashtagClickableText } from './HashtagModal';
import {
  loadMediaCompressionSettings,
  compressImageFile,
  compressVideoFile,
} from '../lib/mediaCompression';

interface ThreadModalProps {
  post:
    | (TimelinePost & {
        repostedBy?: { repostEventId: string; pubkey: string; created_at: number };
      })
    | null;
  onClose: () => void;
  onSelectHashtag?: (tag: string) => void;
  onOpenThread?: (post: TimelinePost) => void;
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

interface OgpData {
  title?: string;
  description?: string;
  image?: { url: string };
  url?: string;
}

interface MentionUser {
  pubkey: string;
  npub: string;
  name: string;
  picture?: string;
}

type ComposerMode = 'reply' | 'quote' | null;

const IMAGE_URL_REGEX = /^https?:\/\/[^\s]+?\.(?:png|jpg|jpeg|gif|webp)(?:\?[^\s]*)?$/i;
const INLINE_IMAGE_REGEX = /(https?:\/\/[^\s]+?\.(?:png|jpg|jpeg|gif|webp)(?:\?[^\s]*)?)/gi;
const VIDEO_URL_REGEX = /^https?:\/\/[^\s]+?\.(?:mp4|webm|mov)(?:\?[^\s]*)?$/i;
const GENERAL_URL_REGEX = /^https?:\/\/[^\s]+$/i;
const NOSTR_BEACON_REGEX =
  /^(?:nostr:)?(nevent1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+|note1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+|naddr1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)$/i;
const ANY_NOSTR_BEACON_REGEX =
  /(?:nostr:)?(?:nevent1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+|note1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+|naddr1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)/i;
const ANY_IMAGE_REGEX = /(https?:\/\/[^\s]+?\.(?:png|jpg|jpeg|gif|webp)(?:\?[^\s]*)?)/gi;
const NPUB_REGEX = /(nostr:)?(npub1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)/gi;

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

function ThreadLinkCard({ url }: { url: string }) {
  const [ogp, setOgp] = useState<OgpData | null>(null);
  const [loading, setLoading] = useState(true);

  const getYouTubeInfo = (targetUrl: string) => {
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
    const match = targetUrl.match(regExp);
    return match && match[2].length === 11 ? match[2] : null;
  };

  const youtubeId = getYouTubeInfo(url);

  useEffect(() => {
    let isMounted = true;
    if (youtubeId) {
      setLoading(false);
      return;
    }

    fetch(`https://api.microlink.io?url=${encodeURIComponent(url)}`)
      .then((res) => res.json())
      .then((data) => {
        if (isMounted && data.status === 'success') {
          setOgp(data.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [url, youtubeId]);

  if (youtubeId) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="block min-w-0 max-w-full border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-900 rounded-xl overflow-hidden transition-all duration-200 group my-2 text-slate-900 dark:text-slate-100"
      >
        <div className="flex flex-col sm:flex-row min-w-0">
          <img
            src={`https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg`}
            alt="YouTube thumbnail"
            className="w-full sm:w-48 h-32 object-cover flex-shrink-0"
          />
          <div className="p-3 flex flex-col justify-center min-w-0 flex-1">
            <span className="inline-block px-1.5 py-0.5 bg-red-500/10 text-red-500 text-[10px] font-bold rounded w-max mb-1">
              YouTube
            </span>
            <h4 className="font-bold text-xs truncate group-hover:text-blue-500 dark:group-hover:text-blue-400">
              YouTube Video
            </h4>
            <span className="text-[10px] opacity-40 truncate mt-1">{url}</span>
          </div>
        </div>
      </a>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="block min-w-0 max-w-full border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-900 rounded-xl overflow-hidden transition-all duration-200 group my-2 text-slate-900 dark:text-slate-100"
    >
      {loading ? (
        <div className="p-3 text-xs opacity-50 truncate">プレビューを読み込み中... ({url})</div>
      ) : ogp && (ogp.title || ogp.image) ? (
        <div className="flex flex-col sm:flex-row min-w-0">
          {ogp.image?.url && (
            <img
              src={ogp.image.url}
              alt="OGP preview"
              className="w-full sm:w-48 h-32 object-cover flex-shrink-0"
              onError={(e) => (e.currentTarget.style.display = 'none')}
            />
          )}
          <div className="p-3 flex flex-col justify-center min-w-0 flex-1">
            {ogp.title && (
              <h4 className="font-bold text-xs truncate group-hover:text-blue-500 dark:group-hover:text-blue-400">
                {ogp.title}
              </h4>
            )}
            {ogp.description && (
              <p className="text-xs opacity-60 line-clamp-2 my-1">
                {ogp.description}
              </p>
            )}
            <span className="text-[10px] opacity-40 truncate">{url}</span>
          </div>
        </div>
      ) : (
        <div className="p-3 text-xs text-blue-500 dark:text-blue-400 underline truncate">{url}</div>
      )}
    </a>
  );
}

function ThreadEmbeddedNoteCard({
  beacon,
  onOpenThread,
}: {
  beacon: string;
  onOpenThread?: (post: TimelinePost) => void;
}) {
  const [targetEvent, setTargetEvent] = useState<NostrEvent | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const formatPubkey = (hex: string) => {
    try {
      const npub = nip19.npubEncode(hex);
      return `@${npub.slice(0, 8)}...${npub.slice(-4)}`;
    } catch {
      return `@${hex.slice(0, 6)}...`;
    }
  };

  useEffect(() => {
    let isMounted = true;
    const fetchTarget = async () => {
      try {
        const cleanBeacon = beacon.replace(/^nostr:/i, '');
        let event: NostrEvent | null = null;
        let queryRelays = DEFAULT_RELAYS;

        if (cleanBeacon.startsWith('note1') || cleanBeacon.startsWith('nevent1')) {
          const decoded = nip19.decode(cleanBeacon);
          let eventId = '';
          if (decoded.type === 'note') {
            eventId = decoded.data;
          } else if (decoded.type === 'nevent') {
            eventId = decoded.data.id;
            if (decoded.data.relays?.length) {
              queryRelays = Array.from(
                new Set([
                  ...decoded.data.relays.map(normalizeRelayUrl).filter(Boolean),
                  ...DEFAULT_RELAYS,
                ])
              );
            }
          }

          if (eventId) {
            event = await pool.get(queryRelays, { ids: [eventId] });
          }
        } else if (cleanBeacon.startsWith('naddr1')) {
          const decoded = nip19.decode(cleanBeacon);
          if (decoded.type === 'naddr') {
            const { kind, pubkey: addrPubkey, identifier, relays: addrRelays } = decoded.data;
            if (addrRelays?.length) {
              queryRelays = Array.from(
                new Set([
                  ...addrRelays.map(normalizeRelayUrl).filter(Boolean),
                  ...DEFAULT_RELAYS,
                ])
              );
            }

            const matchedEvents = await pool.querySync(queryRelays, {
              kinds: [kind],
              authors: [addrPubkey],
              '#d': [identifier],
              limit: 1,
            } as any);

            if (matchedEvents.length > 0) {
              event = matchedEvents.sort((a, b) => b.created_at - a.created_at)[0];
            }
          }
        }

        if (event && isMounted) {
          setTargetEvent(event);
          const profileEvent = await pool.get(queryRelays, {
            kinds: [0],
            authors: [event.pubkey],
          });
          if (profileEvent && isMounted) {
            const data = JSON.parse(profileEvent.content);
            setProfile({
              name: data.name,
              display_name: data.display_name,
              picture: data.picture,
              lud16: data.lud16,
            });
          }
        }
      } catch (e) {
        console.error('引用投稿の取得失敗:', e);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchTarget();
    return () => {
      isMounted = false;
    };
  }, [beacon]);

  if (loading) {
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="my-2 p-3 rounded-xl text-xs animate-pulse truncate min-w-0"
        style={{
          backgroundColor: '#0f172a',
          borderColor: '#1e293b',
          color: '#94a3b8',
          borderWidth: '1px',
        }}
      >
        引用投稿を読み込み中... ({beacon})
      </div>
    );
  }

  if (!targetEvent) {
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="my-2 p-3 rounded-xl text-xs font-mono truncate min-w-0"
        style={{
          backgroundColor: '#0f172a',
          borderColor: '#1e293b',
          color: '#94a3b8',
          borderWidth: '1px',
        }}
      >
        引用投稿が見つかりませんでした ({beacon})
      </div>
    );
  }

  const displayName = profile?.display_name || profile?.name || targetEvent.pubkey.slice(0, 8);
  const addrTitle = targetEvent.tags?.find((t) => t[0] === 'title' && t[1])?.[1] || null;

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        const selection = window.getSelection?.();
        if (selection && selection.toString().trim().length > 0) return;
        onOpenThread?.(targetEvent as TimelinePost);
      }}
      className="my-2 p-3 rounded-xl text-xs space-y-2 shadow-sm min-w-0 overflow-hidden cursor-pointer hover:brightness-110 transition"
      style={{
        backgroundColor: '#0f172a',
        borderColor: '#1e293b',
        color: '#f8fafc',
        borderWidth: '1px',
      }}
    >
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          {profile?.picture ? (
            <img
              src={profile.picture}
              alt=""
              className="w-5 h-5 rounded-full object-cover flex-shrink-0"
            />
          ) : (
            <div className="w-5 h-5 rounded-full bg-slate-700 flex-shrink-0" />
          )}
          <span className="font-bold truncate max-w-[120px]">{displayName}</span>
          <span className="truncate" style={{ color: '#94a3b8' }}>
            {formatPubkey(targetEvent.pubkey)}
          </span>
        </div>
      </div>
      {addrTitle && (
        <div className="font-bold text-xs truncate" style={{ color: '#f8fafc' }}>
          {addrTitle}
        </div>
      )}
      <p
        className="line-clamp-3 whitespace-pre-wrap break-words min-w-0"
        style={{ color: '#e2e8f0' }}
      >
        {targetEvent.content}
      </p>
    </div>
  );
}

function ThreadMentionText({
  text,
  tags,
  onSelectHashtag,
}: {
  text: string;
  tags: string[][];
  onSelectHashtag?: (tag: string) => void;
}) {
  const [resolvedNames, setResolvedNames] = useState<Record<string, string>>({});

  useEffect(() => {
    let isMounted = true;
    const matches = Array.from(text.matchAll(NPUB_REGEX));
    if (matches.length === 0) return;

    const npubList = Array.from(new Set(matches.map((m) => m[2])));

    const fetchNames = async () => {
      const pubkeysToFetch: string[] = [];
      npubList.forEach((npub) => {
        try {
          const decoded = nip19.decode(npub);
          if (decoded.type === 'npub') {
            pubkeysToFetch.push(decoded.data);
          }
        } catch {}
      });

      if (pubkeysToFetch.length > 0) {
        try {
          const events = await pool.querySync(DEFAULT_RELAYS, {
            kinds: [0],
            authors: pubkeysToFetch,
          } as any);

          const fetchedMap: Record<string, string> = {};
          events.forEach((ev) => {
            try {
              const data = JSON.parse(ev.content);
              const name = data.display_name || data.name;
              const npub = nip19.npubEncode(ev.pubkey);
              if (name) fetchedMap[npub] = name;
            } catch {}
          });

          if (isMounted) {
            setResolvedNames((prev) => ({ ...prev, ...fetchedMap }));
          }
        } catch {}
      }
    };

    fetchNames();
    return () => {
      isMounted = false;
    };
  }, [text]);

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  const regex = new RegExp(NPUB_REGEX);
  let match;

  while ((match = regex.exec(text)) !== null) {
    const fullMatch = match[0];
    const npub = match[2];
    const startIndex = match.index;

    if (startIndex > lastIndex) {
      parts.push(
        <HashtagClickableText
          key={`text-${lastIndex}`}
          text={text.slice(lastIndex, startIndex)}
          tags={tags}
          onSelectHashtag={onSelectHashtag}
        />
      );
    }

    const displayName = resolvedNames[npub] || `@${npub.slice(0, 8)}...`;
    parts.push(
      <span
        key={`npub-${startIndex}`}
        className="text-blue-400 font-semibold bg-blue-500/10 px-1 rounded inline-block max-w-full truncate align-bottom"
      >
        @{displayName}
      </span>
    );

    lastIndex = startIndex + fullMatch.length;
  }

  if (lastIndex < text.length) {
    parts.push(
      <HashtagClickableText
        key={`text-${lastIndex}`}
        text={text.slice(lastIndex)}
        tags={tags}
        onSelectHashtag={onSelectHashtag}
      />
    );
  }

  return (
    <>
      {parts.length > 0 ? (
        parts
      ) : (
        <HashtagClickableText text={text} tags={tags} onSelectHashtag={onSelectHashtag} />
      )}
    </>
  );
}

function ThreadRichContent({
  content,
  tags,
  isMain,
  onSelectHashtag,
  onOpenThread,
}: {
  content: string;
  tags: string[][];
  isMain: boolean;
  onSelectHashtag?: (tag: string) => void;
  onOpenThread?: (post: TimelinePost) => void;
}) {
  const [isExpanded, setIsExpanded] = useState(false);

  const lines = content.split(/\r?\n/);
  const imageCount = (content.match(ANY_IMAGE_REGEX) || []).length;
  const isLongPost = !isMain && (content.length > 260 || lines.length > 6 || imageCount >= 2);
  const shouldClamp = isLongPost && !isExpanded;

  const renderOrderedLine = (line: string, lineIndex: number) => {
    const trimmed = line.trim();
    if (!trimmed) {
      return <div key={`br-${lineIndex}`} className="h-3" />;
    }

    if (NOSTR_BEACON_REGEX.test(trimmed)) {
      return (
        <ThreadEmbeddedNoteCard
          key={`beacon-${lineIndex}`}
          beacon={trimmed}
          onOpenThread={onOpenThread}
        />
      );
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
      return <ThreadLinkCard key={`url-${lineIndex}`} url={trimmed} />;
    }

    const parts = line.split(INLINE_IMAGE_REGEX);
    const hasInlineImage = parts.some((part) => IMAGE_URL_REGEX.test(part.trim()));

    if (!hasInlineImage) {
      return (
        <p
          key={`line-${lineIndex}`}
          className={`whitespace-pre-wrap break-words min-w-0 ${
            isMain ? 'text-base leading-relaxed' : 'text-sm leading-normal'
          }`}
        >
          <ThreadMentionText text={line} tags={tags} onSelectHashtag={onSelectHashtag} />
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
              className={`whitespace-pre-wrap break-words min-w-0 ${
                isMain ? 'text-base leading-relaxed' : 'text-sm leading-normal'
              }`}
            >
              <ThreadMentionText text={part} tags={tags} onSelectHashtag={onSelectHashtag} />
            </p>
          );
        })}
      </div>
    );
  };

  return (
    <div className="min-w-0 max-w-full overflow-hidden">
      <div className={shouldClamp ? 'max-h-72 overflow-hidden relative' : ''}>
        {lines.map((line, idx) => renderOrderedLine(line, idx))}
        {shouldClamp && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-slate-950/85 to-transparent" />
        )}
      </div>

      {isLongPost && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setIsExpanded((prev) => !prev);
          }}
          className="mt-2 text-xs font-bold text-blue-500 hover:text-blue-400 transition"
        >
          {isExpanded ? '折りたたむ' : '続きを読む'}
        </button>
      )}
    </div>
  );
}

export function ThreadModal({
  post,
  onClose,
  onSelectHashtag,
  onOpenThread,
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

  const [myReactionsMap, setMyReactionsMap] = useState<Record<string, string>>({});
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
  const [zappedSatsMap, setZappedSatsMap] = useState<Record<string, number>>({});

  const [repostTargetEvent, setRepostTargetEvent] = useState<NostrEvent | null>(null);

  const [composerMode, setComposerMode] = useState<ComposerMode>(null);
  const [composerTargetEvent, setComposerTargetEvent] = useState<NostrEvent | null>(null);
  const [composerContent, setComposerContent] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [follows, setFollows] = useState<MentionUser[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStartIndex, setMentionStartIndex] = useState<number>(-1);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);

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

        const initialMyReactions: Record<string, string> = {};
        for (const evId of allEventIds) {
          try {
            const saved = localStorage.getItem(`hinotr_reaction_${evId}`);
            if (saved) initialMyReactions[evId] = saved;
          } catch {}
          if (auth?.pubkey) {
            const mine = (reactionsByTarget[evId] || []).find((r) => r.pubkey === auth.pubkey);
            if (mine) {
              const emoji = '🎸🎤';
              initialMyReactions[evId] = emoji;
              try {
                localStorage.setItem(`hinotr_reaction_${evId}`, emoji);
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

  useEffect(() => {
    if (!composerMode) {
      setShowEmojiPicker(false);
      setMentionQuery(null);
      return;
    }

    let isMounted = true;
    const activePubkey = auth?.pubkey ?? null;
    if (!activePubkey) return;

    const fetchFollowsAndProfiles = async () => {
      try {
        const targetRelays = Array.from(new Set([...DEFAULT_RELAYS, 'wss://purplepag.es']));
        const events = await pool.querySync(targetRelays, {
          kinds: [3],
          authors: [activePubkey],
          limit: 1,
        } as any);

        if (!isMounted || events.length === 0) return;

        const followPubkeys = events[0].tags
          .filter((t) => t[0] === 'p')
          .map((t) => t[1]);

        if (followPubkeys.length === 0) return;

        const profileEvents = await pool.querySync(DEFAULT_RELAYS, {
          kinds: [0],
          authors: followPubkeys.slice(0, 50),
        } as any);

        const userMap = new Map<string, MentionUser>();

        followPubkeys.forEach((pk) => {
          try {
            const np = nip19.npubEncode(pk);
            userMap.set(pk, { pubkey: pk, npub: np, name: np.slice(0, 10) + '...' });
          } catch {}
        });

        profileEvents.forEach((ev) => {
          try {
            const meta = JSON.parse(ev.content);
            const np = nip19.npubEncode(ev.pubkey);
            userMap.set(ev.pubkey, {
              pubkey: ev.pubkey,
              npub: np,
              name: meta.display_name || meta.name || np.slice(0, 10) + '...',
              picture: meta.picture,
            });
          } catch {}
        });

        if (isMounted) {
          setFollows(Array.from(userMap.values()));
        }
      } catch (e) {
        console.error('メンション用フォロー情報の取得失敗:', e);
      }
    };

    fetchFollowsAndProfiles();
    return () => {
      isMounted = false;
    };
  }, [composerMode, auth?.pubkey]);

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

  const formatNpub = (hexKey: string) => {
    try {
      const npub = nip19.npubEncode(hexKey);
      return `@${npub.slice(0, 12)}...${npub.slice(-8)}`;
    } catch {
      return `@${hexKey.slice(0, 8)}...${hexKey.slice(-8)}`;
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

  const handleOpenZapModal = (targetEv: NostrEvent) => {
    setZapTargetEvent(targetEv);
    setZapPreset(178);
    setZapAmountInput('178');
    setZapComment('');
    setZapError(null);
    setZapStatus(null);
  };

  const handleCloseZapModal = () => {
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

  const handleZapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!zapTargetEvent || isZapping) return;

    setZapError(null);
    setZapStatus(null);

    const lud16 = profiles[zapTargetEvent.pubkey]?.lud16?.trim() || '';
    if (!lud16) {
      setZapError('このユーザーのプロフィールに Lightning アドレス（lud16）が設定されていません。');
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

      setZappedSatsMap((prev) => ({
        ...prev,
        [zapTargetEvent.id]: (prev[zapTargetEvent.id] || 0) + amountSats,
      }));

      if (res.paidViaWebLn) {
        setZapStatus(`${amountSats.toLocaleString()} sats の Zap を送信しました！`);
        setTimeout(() => {
          handleCloseZapModal();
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

    const nextEmoji = '🎸🎤';
    const prevReaction = myReactionsMap[targetEv.id];

    setReactingId(targetEv.id);
    setMyReactionsMap((prev) => ({ ...prev, [targetEv.id]: nextEmoji }));
    try {
      localStorage.setItem(`hinotr_reaction_${targetEv.id}`, nextEmoji);
    } catch {}

    try {
      const template = {
        kind: 7,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['e', targetEv.id],
          ['p', targetEv.pubkey],
          buildClientTag(),
        ],
        content: nextEmoji,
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
          localStorage.setItem(`hinotr_reaction_${targetEv.id}`, prevReaction);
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
    setComposerContent('');
    setShowEmojiPicker(false);
    setMentionQuery(null);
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
    setMentionQuery(null);
  };

  const handleComposerTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    const cursorPosition = e.target.selectionStart;
    setComposerContent(val);

    if (mentionQuery !== null || val.includes('@')) {
      const textBeforeCursor = val.slice(0, cursorPosition);
      const lastAtIndex = textBeforeCursor.lastIndexOf('@');

      if (lastAtIndex !== -1) {
        const charBeforeAt = lastAtIndex > 0 ? textBeforeCursor[lastAtIndex - 1] : ' ';
        if (/\s/.test(charBeforeAt)) {
          const query = textBeforeCursor.slice(lastAtIndex + 1);
          if (!/\s/.test(query)) {
            setMentionQuery(query);
            setMentionStartIndex(lastAtIndex);
            setSelectedIndex(0);
            return;
          }
        }
      }
    }

    if (mentionQuery !== null) {
      setMentionQuery(null);
      setMentionStartIndex(-1);
    }
  };

  const filteredFollows =
    mentionQuery !== null
      ? follows
          .filter(
            (user) =>
              user.name.toLowerCase().includes(mentionQuery.toLowerCase()) ||
              user.npub.toLowerCase().includes(mentionQuery.toLowerCase())
          )
          .slice(0, 5)
      : [];

  const selectMention = (user: MentionUser) => {
    if (mentionStartIndex === -1) return;
    const textarea = textareaRef.current;
    if (!textarea) return;

    const cursorPosition = textarea.selectionStart;
    const before = composerContent.slice(0, mentionStartIndex);
    const after = composerContent.slice(cursorPosition);

    const mentionText = `@${user.name} `;
    const newContent = before + mentionText + after;

    setComposerContent(newContent);
    setMentionQuery(null);
    setMentionStartIndex(-1);

    const newCursorPos = mentionStartIndex + mentionText.length;
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(newCursorPos, newCursorPos);
    }, 0);
  };

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null && filteredFollows.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % filteredFollows.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + filteredFollows.length) % filteredFollows.length);
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        selectMention(filteredFollows[selectedIndex]);
      } else if (e.key === 'Escape') {
        setMentionQuery(null);
      }
    }
  };

  const handleSelectEmoji = (emoji: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      setComposerContent((prev) => prev + emoji);
      return;
    }

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const newContent = composerContent.substring(0, start) + emoji + composerContent.substring(end);

    setComposerContent(newContent);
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
        setComposerContent((prev) => {
          const trimmed = prev.trim();
          return trimmed ? `${trimmed}\n${mediaUrl}` : mediaUrl;
        });
      } else {
        throw new Error('レスポンス内にメディアURLが見つかりませんでした: ' + JSON.stringify(data));
      }
    } catch (error) {
      console.error('メディアアップロードエラー:', error);
      alert('ファイルのアップロードに失敗しました。');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    await uploadFile(files[0]);
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (isUploading) return;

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
          await uploadFile(namedFile);
          break;
        }
      }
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

      if (composerMode === 'reply') {
        const rootId = getRootEventId(composerTargetEvent) || composerTargetEvent.id;
        if (rootId !== composerTargetEvent.id) {
          tags.push(['e', rootId, '', 'root']);
        }
        tags.push(['e', composerTargetEvent.id, '', 'reply']);
        tags.push(['p', composerTargetEvent.pubkey]);
      } else if (composerMode === 'quote') {
        tags.push(['q', composerTargetEvent.id]);
        tags.push(['p', composerTargetEvent.pubkey]);
      }

      follows.forEach((user) => {
        if (composerContent.includes(`@${user.name}`) && user.pubkey !== composerTargetEvent.pubkey) {
          tags.push(['p', user.pubkey]);
        }
      });

      const hashtagRegex = /(?:^|[\s\u3000])#([^\s\u3000#.,!?;:'"()[\]{}<>]+)/g;
      const addedHashtags = new Set<string>();
      let match: RegExpExecArray | null;

      while ((match = hashtagRegex.exec(composerContent)) !== null) {
        const normalizedTag = match[1].toLowerCase();
        if (normalizedTag && !addedHashtags.has(normalizedTag)) {
          addedHashtags.add(normalizedTag);
          tags.push(['t', normalizedTag]);
        }
      }

      let finalContent = composerContent;
      if (composerMode === 'quote') {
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
        throw new Error('投稿イベントの署名に失敗しました。');
      }

      await Promise.allSettled(pool.publish(getPublishTargetRelays(), signedEvent as any));

      if (composerMode === 'quote') {
        setRepostedMap((prev) => ({ ...prev, [composerTargetEvent.id]: true }));
        if (composerTargetEvent.id === focusedPost.id) {
          setReposts((prev) => [...prev, signedEvent]);
        }
      } else if (composerMode === 'reply' && composerTargetEvent.id === focusedPost.id) {
        setChildReplies((prev) => [...prev, signedEvent]);
      }

      setComposerContent('');
      setShowEmojiPicker(false);
      setMentionQuery(null);
      setComposerMode(null);
      setComposerTargetEvent(null);
    } catch (error) {
      console.error('送信失敗:', error);
      alert('送信に失敗しました。ログイン状態や拡張機能を確認してください。');
    } finally {
      setIsSubmitting(false);
    }
  };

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

    const evReactions = allThreadReactions[ev.id] || [];
    const myReaction = myReactionsMap[ev.id];
    const hasMyOnRelay = auth?.pubkey ? evReactions.some((r) => r.pubkey === auth.pubkey) : false;
    const reactionCount =
      myReaction && !hasMyOnRelay ? evReactions.length + 1 : evReactions.length;
    const hasReposted = Boolean(repostedMap[ev.id]);
    const hasReactionBadge = Boolean(myReaction) || reactionCount > 0;
    const zappedSats = zappedSatsMap[ev.id] || 0;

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
                {formatShortTime(ev.created_at)}
              </span>
            </div>

            {isMain && <div className="text-xs opacity-60 mt-0.5 truncate">{handle}</div>}

            {replyToName && (
              <div className="text-xs opacity-60 mt-0.5 truncate">To @{replyToName}</div>
            )}

            <div className="mt-1.5">
              <ThreadRichContent
                content={ev.content}
                tags={ev.tags}
                isMain={isMain}
                onSelectHashtag={onSelectHashtag}
                onOpenThread={handleOpenQuotedThread}
              />
            </div>

            {mode === 'PHANTOM' && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="flex items-center justify-between gap-2 mt-3 text-xs opacity-75 min-w-0"
              >
                <div className="flex items-center gap-3 flex-wrap">
                  <button
                    type="button"
                    onClick={() => openComposer('reply', ev)}
                    aria-label="返信"
                    title="返信"
                    className="flex items-center justify-center w-8 h-8 rounded-full border border-slate-700 hover:border-slate-500 hover:text-blue-500 transition-colors"
                  >
                    <MessageCircle size={14} strokeWidth={1.8} />
                  </button>

                  <button
                    type="button"
                    onClick={() => setRepostTargetEvent(ev)}
                    disabled={repostingId === ev.id}
                    aria-label={hasReposted ? 'リポスト済' : 'リポスト'}
                    title={hasReposted ? 'リポスト済' : 'リポスト'}
                    className={`flex items-center justify-center w-8 h-8 rounded-full border transition-colors ${
                      hasReposted
                        ? 'border-green-500 text-green-500 bg-green-500/10'
                        : 'border-slate-700 hover:border-slate-500 hover:text-green-500'
                    }`}
                  >
                    <Repeat2 size={14} strokeWidth={1.8} />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleReactionClick(ev)}
                    disabled={reactingId === ev.id}
                    aria-label="リアクション"
                    title="リアクション"
                    className={`flex items-center justify-center h-8 rounded-full border transition-colors ${
                      hasReactionBadge ? 'gap-1.5 px-2.5' : 'w-8'
                    } ${
                      myReaction
                        ? 'border-red-500 text-red-500 bg-red-500/10'
                        : 'border-slate-700 hover:border-slate-500 hover:text-amber-400'
                    }`}
                  >
                    {myReaction ? (
                      <span className="leading-none">{myReaction}</span>
                    ) : (
                      <Star size={14} strokeWidth={1.8} />
                    )}
                    {reactionCount > 0 && (
                      <span className="text-xs font-bold leading-none">{reactionCount}</span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenZapModal(ev)}
                    aria-label="Zap"
                    title={p?.lud16 ? `Zap (${p.lud16})` : 'Zap'}
                    className={`flex items-center justify-center h-8 rounded-full border transition-colors ${
                      zappedSats > 0
                        ? 'gap-1 px-2.5 border-amber-400 text-amber-400 bg-amber-400/10'
                        : 'w-8 border-slate-700 hover:border-amber-400 hover:text-amber-400'
                    }`}
                  >
                    <Zap size={14} strokeWidth={1.9} />
                    {zappedSats > 0 && (
                      <span className="text-[11px] font-mono font-bold leading-none">
                        {zappedSats.toLocaleString()}
                      </span>
                    )}
                  </button>
                </div>

                {!isMain && clientName && (
                  <span className="opacity-60 text-[11px] truncate max-w-[120px]">
                    via <span className="font-semibold">{clientName}</span>
                  </span>
                )}
              </div>
            )}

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

  const activePubkey = auth?.pubkey ?? null;
  const effectiveZapAmount = Number(zapAmountInput);
  const zapRecipientLud16 = zapTargetEvent ? profiles[zapTargetEvent.pubkey]?.lud16?.trim() || '' : '';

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
        <div
          className={`sticky top-0 z-20 flex items-center gap-3 px-4 py-3 border-b backdrop-blur-md ${
            isDark
              ? 'bg-slate-950/90 border-slate-800 text-white'
              : 'bg-white/90 border-slate-200 text-slate-900'
          }`}
        >
          <button
            type="button"
            onClick={closeFromUi}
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

        <div className="flex-1">
          {parentEvents.map((pe) => renderPostItem(pe, false))}

          {renderPostItem(focusedPost, true)}

          <div className="p-3 space-y-2">
            <div
              className={`px-4 py-2.5 rounded-xl border text-sm flex items-center gap-3 min-w-0 ${
                isDark ? 'border-slate-800 bg-slate-900/40' : 'border-slate-200 bg-slate-50'
              }`}
            >
              <Repeat2 size={14} strokeWidth={1.8} className="text-green-500 flex-shrink-0" />
              <span className="font-semibold flex-shrink-0">{reposts.length}</span>
              <div className="flex items-center gap-1.5 overflow-x-auto min-w-0">
                {reposts.map((repostEv) => {
                  const rp = profiles[repostEv.pubkey];
                  const rName = getDisplayName(repostEv.pubkey);
                  return rp?.picture ? (
                    <img
                      key={repostEv.id}
                      src={rp.picture}
                      alt={rName}
                      title={rName}
                      className="w-6 h-6 rounded-full object-cover flex-shrink-0"
                    />
                  ) : (
                    <span
                      key={repostEv.id}
                      className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-200 flex-shrink-0"
                    >
                      {rName}
                    </span>
                  );
                })}
              </div>
            </div>

            {groupedReactions.length === 0 ? (
              <div
                className={`px-4 py-2.5 rounded-xl border text-sm flex items-center gap-2 opacity-60 ${
                  isDark ? 'border-slate-800 bg-slate-900/40' : 'border-slate-200 bg-slate-50'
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
                    isDark ? 'border-slate-800 bg-slate-900/40' : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <span className="font-bold flex-shrink-0 flex items-center text-pink-500">
                    {group.label === '__HEART__' ? (
                      <Heart size={14} strokeWidth={1.8} className="fill-current" />
                    ) : (
                      group.label
                    )}
                  </span>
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

      {zapTargetEvent && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50"
        >
          <div className="bg-slate-900 border border-white/10 p-5 rounded-2xl w-full max-w-sm shadow-2xl text-white space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="p-1.5 rounded-full bg-amber-400/15 text-amber-400 flex-shrink-0">
                  <Zap size={16} strokeWidth={2.2} />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold truncate">Zap を送る</h3>
                  <p className="text-[11px] text-slate-400 truncate">
                    {getDisplayName(zapTargetEvent.pubkey)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseZapModal}
                aria-label="閉じる"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white transition"
              >
                <X size={16} />
              </button>
            </div>

            <div className="text-[11px] font-mono text-slate-400 truncate">
              LN: {zapRecipientLud16 || '未設定'}
            </div>

            <form onSubmit={handleZapSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-300">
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
                            : 'bg-slate-800 hover:bg-slate-700 border-white/10 text-slate-100'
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
                <label className="block text-xs font-semibold text-slate-300">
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
                  className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-white/15 text-sm font-mono text-white focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-300">
                  メッセージ（任意）
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={zapComment}
                  onChange={(e) => setZapComment(e.target.value)}
                  placeholder="応援コメントなど..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-white/15 text-xs text-white focus:outline-none focus:border-amber-400"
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
                  onClick={handleCloseZapModal}
                  disabled={isZapping}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-400 hover:text-white transition"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={isZapping || !zapRecipientLud16 || !(effectiveZapAmount > 0)}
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
          <div className="bg-slate-900 border border-white/10 p-5 rounded-2xl w-full max-w-xs shadow-2xl text-white space-y-4">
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
                className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-gray-300 transition"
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
          <div className="bg-slate-900 border border-white/10 p-4 rounded-2xl w-full max-w-lg shadow-2xl text-white relative space-y-3">
            <h2 className="text-lg font-bold">
              {composerMode === 'reply' ? '返信' : '引用リポスト'}
            </h2>

            <div className="p-3 rounded-xl bg-slate-800/80 border border-white/10 text-xs space-y-1.5 max-h-36 overflow-y-auto">
              <div className="flex items-center justify-between gap-2 text-slate-300">
                <span className="font-bold truncate">
                  {getDisplayName(composerTargetEvent.pubkey)}
                </span>
                <span className="text-[11px] opacity-60 truncate">
                  {formatNpub(composerTargetEvent.pubkey)}
                </span>
              </div>
              <p className="whitespace-pre-wrap break-words text-slate-200 line-clamp-4">
                {composerTargetEvent.content}
              </p>
            </div>

            <form onSubmit={handleComposerSubmit}>
              <div className="relative">
                <textarea
                  ref={textareaRef}
                  value={composerContent}
                  onChange={handleComposerTextChange}
                  onKeyDown={handleComposerKeyDown}
                  onPaste={handlePaste}
                  placeholder={
                    isUploading
                      ? 'アップロード中...'
                      : composerMode === 'reply'
                        ? '返信を入力... (@でメンション)'
                        : '引用コメントを入力... (@でメンション)'
                  }
                  disabled={isUploading}
                  className="w-full h-28 bg-slate-800 border border-white/10 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-blue-500 resize-none disabled:opacity-50"
                />

                {mentionQuery !== null && filteredFollows.length > 0 && (
                  <div className="absolute left-0 bottom-full mb-2 w-full bg-slate-800 border border-white/15 rounded-xl shadow-xl overflow-hidden z-20">
                    <div className="p-1 text-xs text-gray-400 border-b border-white/10 px-3">
                      メンバーを選択 (@{mentionQuery})
                    </div>
                    {filteredFollows.map((user, idx) => (
                      <div
                        key={user.pubkey}
                        onClick={() => selectMention(user)}
                        className={`flex items-center gap-2 px-3 py-2 cursor-pointer transition ${
                          idx === selectedIndex
                            ? 'bg-blue-600/40 text-white'
                            : 'hover:bg-slate-700 text-gray-200'
                        }`}
                      >
                        {user.picture ? (
                          <img
                            src={user.picture}
                            alt=""
                            className="w-6 h-6 rounded-full object-cover"
                          />
                        ) : (
                          <div className="w-6 h-6 rounded-full bg-slate-700 flex items-center justify-center text-xs">
                            ?
                          </div>
                        )}
                        <div className="truncate text-xs">
                          <span className="font-bold">{user.name}</span>
                          <span className="text-gray-400 ml-2 text-[10px]">{user.npub}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between mt-3">
                <div className="flex items-center gap-1 relative">
                  <button
                    type="button"
                    onClick={() => setShowEmojiPicker((prev) => !prev)}
                    className="p-2 rounded-xl hover:bg-slate-800 text-gray-300 transition flex items-center justify-center"
                    title="絵文字を挿入"
                    aria-label="絵文字を挿入"
                  >
                    <Smile size={18} strokeWidth={1.8} />
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploading}
                    className="p-2 rounded-xl hover:bg-slate-800 text-gray-300 transition disabled:opacity-50 flex items-center justify-center"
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
                    onChange={handleImageUpload}
                    accept="image/*,video/*"
                    className="hidden"
                  />

                  {showEmojiPicker && (
                    <EmojiPicker
                      theme="dark"
                      pubkey={activePubkey}
                      onSelect={handleSelectEmoji}
                      onClose={() => setShowEmojiPicker(false)}
                    />
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeComposer}
                    className="px-4 py-2 text-xs font-bold text-gray-400 hover:text-white"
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
