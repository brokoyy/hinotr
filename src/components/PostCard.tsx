import React, { useState, useEffect, useRef } from 'react';
import { nip19 } from 'nostr-tools';
import type { Event as NostrEvent } from 'nostr-tools';
import {
  MessageCircle,
  Repeat2,
  Star,
  Smile,
  ImagePlus,
  Loader2,
  Quote,
  CornerUpLeft,
  Zap,
  X,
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
import { PRESET_ZAP_AMOUNTS, sendZap } from '../lib/zap';
import { EmojiPicker } from './EmojiPicker';
import { HashtagClickableText } from './HashtagModal';
import {
  loadMediaCompressionSettings,
  compressImageFile,
  compressVideoFile,
} from '../lib/mediaCompression';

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

function LinkCard({ url }: { url: string }) {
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

function EmbeddedNoteCard({
  beacon,
  onOpenThread,
}: {
  beacon: string;
  onOpenThread?: (post: PostCardPost) => void;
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
              about: data.about,
              banner: data.banner,
              nip05: data.nip05,
              website: data.website,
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
        onOpenThread?.(targetEvent as PostCardPost);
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

function MentionTextRenderer({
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
  const [myReaction, setMyReaction] = useState<string | null>(() => {
    try {
      return localStorage.getItem(`hinotr_reaction_${post.id}`) || null;
    } catch {
      return null;
    }
  });
  const [resolvedPubkey, setResolvedPubkey] = useState<string | null>(auth?.pubkey ?? null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(`hinotr_reaction_${post.id}`) || null;
      setMyReaction(saved);
    } catch {
      setMyReaction(null);
    }
  }, [post.id]);

  const [isReacting, setIsReacting] = useState(false);
  const [hasReposted, setHasReposted] = useState(false);
  const [isReposting, setIsReposting] = useState(false);
  const [isRepostModalOpen, setIsRepostModalOpen] = useState(false);

  const [isZapModalOpen, setIsZapModalOpen] = useState(false);
  const [zapPreset, setZapPreset] = useState<number | null>(178);
  const [zapAmountInput, setZapAmountInput] = useState<string>('178');
  const [zapComment, setZapComment] = useState<string>('');
  const [isZapping, setIsZapping] = useState<boolean>(false);
  const [zapError, setZapError] = useState<string | null>(null);
  const [zapStatus, setZapStatus] = useState<string | null>(null);
  const [zappedSatsTotal, setZappedSatsTotal] = useState<number>(0);

  const [isExpanded, setIsExpanded] = useState(false);

  const [isReplyModalOpen, setIsReplyModalOpen] = useState(false);
  const [replyContent, setReplyContent] = useState('');
  const [isReplying, setIsReplying] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [follows, setFollows] = useState<MentionUser[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStartIndex, setMentionStartIndex] = useState<number>(-1);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);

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
            const emoji = '🎸🎤';
            setMyReaction(emoji);
            try {
              localStorage.setItem(`hinotr_reaction_${post.id}`, emoji);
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

  useEffect(() => {
    if (!isReplyModalOpen) {
      setShowEmojiPicker(false);
      setMentionQuery(null);
      return;
    }

    let isMounted = true;
    const fetchFollowsAndProfiles = async () => {
      try {
        let pubkeyToUse = activePubkey;
        if (!pubkeyToUse && (window as any).nostr?.getPublicKey) {
          pubkeyToUse = await (window as any).nostr.getPublicKey();
        }
        if (!pubkeyToUse) return;

        const targetRelays = Array.from(new Set([...DEFAULT_RELAYS, 'wss://purplepag.es']));
        const events = await pool.querySync(targetRelays, {
          kinds: [3],
          authors: [pubkeyToUse],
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
  }, [isReplyModalOpen, activePubkey]);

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
    setZapPreset(178);
    setZapAmountInput('178');
    setZapComment('');
    setZapError(null);
    setZapStatus(null);
    setIsZapModalOpen(true);
  };

  const handleCloseZapModal = () => {
    if (isZapping) return;
    setIsZapModalOpen(false);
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
    if (isZapping) return;

    setZapError(null);
    setZapStatus(null);

    const lud16 = profile?.lud16?.trim() || '';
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
        recipientPubkey: post.pubkey,
        recipientLud16: lud16,
        targetEvent: post,
        auth,
      });

      setZappedSatsTotal((prev) => prev + amountSats);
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

  const handleReactionClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (mode === 'HINOTORI' || isReacting) return;

    const nextEmoji = '🎸🎤';
    const prevReaction = myReaction;

    setIsReacting(true);
    setMyReaction(nextEmoji);
    try {
      localStorage.setItem(`hinotr_reaction_${post.id}`, nextEmoji);
    } catch {}

    try {
      const template = {
        kind: 7,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['e', post.id],
          ['p', post.pubkey],
          buildClientTag(),
        ],
        content: nextEmoji,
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
          localStorage.setItem(`hinotr_reaction_${post.id}`, prevReaction);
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

  const handleReplyTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    const cursorPosition = e.target.selectionStart;
    setReplyContent(val);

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
    const before = replyContent.slice(0, mentionStartIndex);
    const after = replyContent.slice(cursorPosition);

    const mentionText = `@${user.name} `;
    const newContent = before + mentionText + after;

    setReplyContent(newContent);
    setMentionQuery(null);
    setMentionStartIndex(-1);

    const newCursorPos = mentionStartIndex + mentionText.length;
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(newCursorPos, newCursorPos);
    }, 0);
  };

  const handleReplyKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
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
      setReplyContent((prev) => prev + emoji);
      return;
    }

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const newContent = replyContent.substring(0, start) + emoji + replyContent.substring(end);

    setReplyContent(newContent);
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
        setReplyContent((prev) => {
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

  const handleReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'HINOTORI' || !replyContent.trim() || isReplying) return;

    setIsReplying(true);
    try {
      const tags: string[][] = [
        ['e', post.id, '', 'reply'],
        ['p', post.pubkey],
        buildClientTag(),
      ];

      follows.forEach((user) => {
        if (replyContent.includes(`@${user.name}`) && user.pubkey !== post.pubkey) {
          tags.push(['p', user.pubkey]);
        }
      });

      const hashtagRegex = /(?:^|[\s\u3000])#([^\s\u3000#.,!?;:'"()[\]{}<>]+)/g;
      const addedHashtags = new Set<string>();
      let match: RegExpExecArray | null;

      while ((match = hashtagRegex.exec(replyContent)) !== null) {
        const normalizedTag = match[1].toLowerCase();
        if (normalizedTag && !addedHashtags.has(normalizedTag)) {
          addedHashtags.add(normalizedTag);
          tags.push(['t', normalizedTag]);
        }
      }

      const template = {
        kind: 1,
        created_at: Math.floor(Date.now() / 1000),
        tags,
        content: replyContent,
      };

      const signedEvent = await signNostrEvent(template, auth);
      if (!signedEvent) {
        throw new Error('返信イベントの署名に失敗しました。');
      }

      await Promise.allSettled(pool.publish(getPublishTargetRelays(), signedEvent as any));
      setReplyContent('');
      setShowEmojiPicker(false);
      setMentionQuery(null);
      setIsReplyModalOpen(false);
      setReplyCount((prev) => prev + 1);
    } catch (err) {
      console.error('返信失敗:', err);
      alert('返信の送信に失敗しました。ログイン状態や拡張機能を確認してください。');
    } finally {
      setIsReplying(false);
    }
  };

  const renderOrderedLine = (line: string, lineIndex: number, tags: string[][]) => {
    const trimmed = line.trim();
    if (!trimmed) {
      return <div key={`br-${lineIndex}`} className="h-3" />;
    }

    if (NOSTR_BEACON_REGEX.test(trimmed)) {
      return (
        <EmbeddedNoteCard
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
      return <LinkCard key={`url-${lineIndex}`} url={trimmed} />;
    }

    const parts = line.split(INLINE_IMAGE_REGEX);
    const hasInlineImage = parts.some((part) => IMAGE_URL_REGEX.test(part.trim()));

    if (!hasInlineImage) {
      return (
        <p key={`line-${lineIndex}`} className="whitespace-pre-wrap break-words min-w-0">
          <MentionTextRenderer text={line} tags={tags} onSelectHashtag={onSelectHashtag} />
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
              className="whitespace-pre-wrap break-words min-w-0"
            >
              <MentionTextRenderer text={part} tags={tags} onSelectHashtag={onSelectHashtag} />
            </p>
          );
        })}
      </div>
    );
  };

  const renderContent = (content: string, tags: string[][]) => {
    const lines = content.split(/\r?\n/);
    const imageCount = (content.match(ANY_IMAGE_REGEX) || []).length;
    const isLongPost = content.length > 260 || lines.length > 6 || imageCount >= 2;
    const shouldClamp = isLongPost && !isExpanded;

    return (
      <div className="min-w-0 max-w-full overflow-hidden">
        <div className={shouldClamp ? 'max-h-72 overflow-hidden relative' : ''}>
          {lines.map((line, idx) => renderOrderedLine(line, idx, tags))}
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
  const effectiveZapAmount = Number(zapAmountInput);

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

          <div className="mt-1.5 text-sm">{renderContent(post.content, post.tags)}</div>

          {mode === 'PHANTOM' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center justify-between gap-2 mt-3 text-xs opacity-80 min-w-0"
            >
              <div className="flex items-center gap-3 flex-wrap">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsReplyModalOpen(true);
                  }}
                  aria-label="返信"
                  title="返信"
                  className={`flex items-center justify-center h-8 rounded-full border border-slate-700 hover:border-slate-500 hover:text-blue-500 transition-colors ${
                    hasReplyCount ? 'gap-1.5 px-2.5' : 'w-8'
                  }`}
                >
                  <MessageCircle size={14} strokeWidth={1.8} />
                  {hasReplyCount && <span className="text-xs font-bold leading-none">{replyCount}</span>}
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsRepostModalOpen(true);
                  }}
                  disabled={isReposting}
                  aria-label={hasReposted ? 'リポスト済' : 'リポスト'}
                  title={hasReposted ? 'リポスト済' : 'リポスト'}
                  className={`flex items-center justify-center h-8 rounded-full border transition-colors ${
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

                <button
                  type="button"
                  onClick={handleReactionClick}
                  disabled={isReacting}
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
                  {finalDisplayCount > 0 && (
                    <span className="text-xs font-bold leading-none">{finalDisplayCount}</span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleOpenZapModal}
                  aria-label="Zap"
                  title={profile?.lud16 ? `Zap (${profile.lud16})` : 'Zap'}
                  className={`flex items-center justify-center h-8 rounded-full border transition-colors ${
                    zappedSatsTotal > 0
                      ? 'gap-1 px-2.5 border-amber-400 text-amber-400 bg-amber-400/10'
                      : 'w-8 border-slate-700 hover:border-amber-400 hover:text-amber-400'
                  }`}
                >
                  <Zap size={14} strokeWidth={1.9} />
                  {zappedSatsTotal > 0 && (
                    <span className="text-[11px] font-mono font-bold leading-none">
                      {zappedSatsTotal.toLocaleString()}
                    </span>
                  )}
                </button>
              </div>

              {clientName && (
                <span className="opacity-60 text-[11px] truncate max-w-[120px]">
                  via <span className="font-semibold">{clientName}</span>
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {isZapModalOpen && (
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
                  <p className="text-[11px] text-slate-400 truncate">{displayName}</p>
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
              LN: {profile?.lud16?.trim() || '未設定'}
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
                  disabled={isZapping || !profile?.lud16?.trim() || !(effectiveZapAmount > 0)}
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

      {isRepostModalOpen && (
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
                  setIsRepostModalOpen(false);
                  await executeDirectRepost();
                }}
                className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-green-600 hover:bg-green-500 text-white transition flex items-center justify-center gap-1.5"
              >
                <Repeat2 size={14} strokeWidth={1.8} />
                <span>リポスト</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsRepostModalOpen(false);
                  setReplyContent(`\nnostr:${nip19.noteEncode(post.id)}`);
                  setIsReplyModalOpen(true);
                }}
                className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white transition flex items-center justify-center gap-1.5"
              >
                <Quote size={14} strokeWidth={1.8} />
                <span>引用</span>
              </button>

              <button
                type="button"
                onClick={() => setIsRepostModalOpen(false)}
                className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-gray-300 transition"
              >
                キャンセル
              </button>
            </div>
          </div>
        </div>
      )}

      {isReplyModalOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50"
        >
          <div className="bg-slate-900 border border-white/10 p-4 rounded-2xl w-full max-w-lg shadow-2xl text-white relative space-y-3">
            <h2 className="text-lg font-bold">返信</h2>

            <div className="p-3 rounded-xl bg-slate-800/80 border border-white/10 text-xs space-y-1.5 max-h-36 overflow-y-auto">
              <div className="flex items-center justify-between gap-2 text-slate-300">
                <span className="font-bold truncate">{displayName}</span>
                <span className="text-[11px] opacity-60 truncate">{handleName}</span>
              </div>
              <p className="whitespace-pre-wrap break-words text-slate-200 line-clamp-4">
                {post.content}
              </p>
            </div>

            <form onSubmit={handleReplySubmit}>
              <div className="relative">
                <textarea
                  ref={textareaRef}
                  value={replyContent}
                  onChange={handleReplyTextChange}
                  onKeyDown={handleReplyKeyDown}
                  onPaste={handlePaste}
                  placeholder={isUploading ? 'アップロード中...' : '返信を入力... (@でメンション)'}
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
                    onClick={() => {
                      if (!isReplying && !isUploading) {
                        setIsReplyModalOpen(false);
                        setReplyContent('');
                      }
                    }}
                    className="px-4 py-2 text-xs font-bold text-gray-400 hover:text-white"
                  >
                    キャンセル
                  </button>
                  <button
                    type="submit"
                    disabled={isReplying || isUploading || !replyContent.trim()}
                    className="px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition"
                  >
                    {isReplying
                      ? '送信中...'
                      : isUploading
                        ? 'アップロード中...'
                        : '返信する'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </article>
  );
}
