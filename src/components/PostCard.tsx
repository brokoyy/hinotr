import React, { useState, useEffect, useRef } from 'react';
import { nip19 } from 'nostr-tools';
import { AlertTriangle, MessageCircle, Repeat2, Star } from 'lucide-react';
import type { AppMode, TimelinePost } from '../types/nostr';
import {
  pool,
  DEFAULT_RELAYS,
  getWriteRelays,
  normalizeRelayUrl,
  signNostrEvent,
  buildClientTag,
  type StoredAuth,
} from '../lib/nostr';
import type { Event as NostrEvent } from 'nostr-tools';
import { EmojiPicker } from './EmojiPicker';
import { HashtagClickableText } from './HashtagModal';
import {
  loadMediaCompressionSettings,
  compressImageFile,
  compressVideoFile,
} from '../lib/mediaCompression';

interface RepostInfo {
  repostEventId: string;
  pubkey: string;
  created_at: number;
}

export type PostCardPost = TimelinePost & {
  repostedBy?: RepostInfo;
};

interface PostCardProps {
  post: PostCardPost;
  mode: AppMode;
  auth?: StoredAuth | null;
  onOpenThread?: (post: PostCardPost) => void;
  onSelectHashtag?: (tag: string) => void;
}

interface Profile {
  name?: string;
  display_name?: string;
  picture?: string;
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

const profileCache: Record<string, Profile> = {};
const eventCache: Record<string, NostrEvent> = {};

const IMAGE_REGEX = /(https?:\/\/[^\s]+?\.(?:png|jpg|jpeg|gif|webp)(?:\?[^\s]*)?)/gi;
const VIDEO_REGEX = /(https?:\/\/[^\s]+?\.(?:mp4|webm|mov)(?:\?[^\s]*)?)/gi;
const GENERAL_URL_REGEX = /(https?:\/\/[^\s]+)/gi;

const NOSTR_BEACON_REGEX = /(nostr:)?(nevent1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+|note1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)/gi;
const NPUB_REGEX = /(nostr:)?(npub1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)/gi;

const getClientName = (tags: string[][]) => {
  const clientTag = tags?.find((tag) => tag[0] === 'client');
  return clientTag ? clientTag[1] : null;
};

function getReplyTargetEventId(tags: string[][] | undefined): string | undefined {
  if (!Array.isArray(tags)) return undefined;
  const eTags = tags.filter((tag) => tag[0] === 'e' && tag[1]);
  if (eTags.length > 0) {
    const replyTag = eTags.find((tag) => tag[3] === 'reply');
    if (replyTag) return replyTag[1];
    return eTags[eTags.length - 1][1];
  }
  const upperETags = tags.filter((tag) => tag[0] === 'E' && tag[1]);
  if (upperETags.length > 0) {
    return upperETags[upperETags.length - 1][1];
  }
  return undefined;
}

function getPublishTargetRelays(): string[] {
  const writeRelays = getWriteRelays();
  return Array.from(
    new Set([...writeRelays, ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
  );
}

function LinkCard({ url }: { url: string }) {
  const [ogp, setOgp] = useState<OgpData | null>(null);
  const [loading, setLoading] = useState(true);

  const getYouTubeInfo = (targetUrl: string) => {
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
    const match = targetUrl.match(regExp);
    return (match && match[2].length === 11) ? match[2] : null;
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

function EmbeddedNoteCard({ beacon }: { beacon: string }) {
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
        let eventId = '';
        const cleanBeacon = beacon.replace(/^nostr:/, '');

        if (cleanBeacon.startsWith('note1') || cleanBeacon.startsWith('nevent1')) {
          const decoded = nip19.decode(cleanBeacon);
          if (decoded.type === 'note') {
            eventId = decoded.data;
          } else if (decoded.type === 'nevent') {
            eventId = decoded.data.id;
          }
        }

        if (!eventId) {
          if (isMounted) setLoading(false);
          return;
        }

        const event = await pool.get(DEFAULT_RELAYS, { ids: [eventId] });
        if (event && isMounted) {
          eventCache[event.id] = event;
          setTargetEvent(event);

          if (profileCache[event.pubkey]) {
            setProfile(profileCache[event.pubkey]);
          } else {
            const profileEvent = await pool.get(DEFAULT_RELAYS, { kinds: [0], authors: [event.pubkey] });
            if (profileEvent && isMounted) {
              const data = JSON.parse(profileEvent.content);
              const userProfile: Profile = {
                name: data.name,
                display_name: data.display_name,
                picture: data.picture,
              };
              profileCache[event.pubkey] = userProfile;
              setProfile(userProfile);
            }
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
        className="my-2 p-3 rounded-xl text-xs animate-pulse truncate min-w-0"
        style={{ backgroundColor: '#0f172a', borderColor: '#1e293b', color: '#94a3b8', borderWidth: '1px' }}
      >
        引用投稿を読み込み中... ({beacon})
      </div>
    );
  }

  if (!targetEvent) {
    return (
      <div
        className="my-2 p-3 rounded-xl text-xs font-mono truncate min-w-0"
        style={{ backgroundColor: '#0f172a', borderColor: '#1e293b', color: '#94a3b8', borderWidth: '1px' }}
      >
        引用投稿が見つかりませんでした ({beacon})
      </div>
    );
  }

  const displayName = profile?.display_name || profile?.name || targetEvent.pubkey.slice(0, 8);

  return (
    <div
      className="my-2 p-3 rounded-xl text-xs space-y-2 shadow-sm min-w-0 overflow-hidden"
      style={{ backgroundColor: '#0f172a', borderColor: '#1e293b', color: '#f8fafc', borderWidth: '1px' }}
    >
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          {profile?.picture ? (
            <img src={profile.picture} alt="" className="w-5 h-5 rounded-full object-cover flex-shrink-0" />
          ) : (
            <div className="w-5 h-5 rounded-full bg-slate-700 flex-shrink-0" />
          )}
          <span className="font-bold truncate max-w-[120px]">{displayName}</span>
          <span className="truncate" style={{ color: '#94a3b8' }}>{formatPubkey(targetEvent.pubkey)}</span>
        </div>
      </div>
      <p className="line-clamp-3 whitespace-pre-wrap break-words min-w-0" style={{ color: '#e2e8f0' }}>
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
      const newMap: Record<string, string> = {};
      const pubkeysToFetch: string[] = [];

      npubList.forEach((npub) => {
        try {
          const decoded = nip19.decode(npub);
          if (decoded.type === 'npub') {
            const pk = decoded.data;
            if (profileCache[pk]) {
              newMap[npub] = profileCache[pk].display_name || profileCache[pk].name || `@${npub.slice(0, 8)}...`;
            } else {
              pubkeysToFetch.push(pk);
            }
          }
        } catch (e) {}
      });

      if (isMounted && Object.keys(newMap).length > 0) {
        setResolvedNames((prev) => ({ ...prev, ...newMap }));
      }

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
              if (name) {
                fetchedMap[npub] = name;
                profileCache[ev.pubkey] = { name: data.name, display_name: data.display_name, picture: data.picture };
              }
            } catch (e) {}
          });

          if (isMounted) {
            setResolvedNames((prev) => ({ ...prev, ...fetchedMap }));
          }
        } catch (e) {}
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
      <span key={`npub-${startIndex}`} className="text-blue-400 font-semibold bg-blue-500/10 px-1 rounded inline-block max-w-full truncate align-bottom">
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

export function PostCard({ post, mode, auth, onOpenThread, onSelectHashtag }: PostCardProps) {
  const [profile, setProfile] = useState<Profile | null>(
    profileCache[post.pubkey] || null
  );
  const [reposterProfile, setReposterProfile] = useState<Profile | null>(
    post.repostedBy ? profileCache[post.repostedBy.pubkey] || null : null
  );

  const replyTargetId = getReplyTargetEventId(post.tags);
  const [replyParentEvent, setReplyParentEvent] = useState<NostrEvent | null>(
    replyTargetId ? eventCache[replyTargetId] || null : null
  );
  const [replyParentProfile, setReplyParentProfile] = useState<Profile | null>(
    replyParentEvent ? profileCache[replyParentEvent.pubkey] || null : null
  );

  const [composerMode, setComposerMode] = useState<ComposerMode>(null);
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

  const [isRepostChoiceOpen, setIsRepostChoiceOpen] = useState(false);
  const [isReacting, setIsReacting] = useState(false);
  const [isReposting, setIsReposting] = useState(false);
  const [hasReposted, setHasReposted] = useState(false);

  const contentWarningTag = post.tags?.find((tag) => tag[0] === 'content-warning');
  const hasContentWarning = !!contentWarningTag;
  const warningReason = contentWarningTag?.[1] || '閲覧注意 (NSFW)';
  const [isRevealed, setIsRevealed] = useState(false);

  const fetchedReactions: NostrEvent[] = (post as any).reactions || [];
  const [fetchedExtraReactions, setFetchedExtraReactions] = useState<NostrEvent[]>([]);
  const [myReaction, setMyReaction] = useState<string | null>(null);
  const [resolvedPubkey, setResolvedPubkey] = useState<string | null>(auth?.pubkey ?? null);

  useEffect(() => {
    const resolveActivePubkey = async (): Promise<string | null> => {
      if (auth?.pubkey) return auth.pubkey;
      if (!auth && window.nostr && typeof window.nostr.getPublicKey === 'function') {
        try {
          return await window.nostr.getPublicKey();
        } catch {
          return null;
        }
      }
      return null;
    };

    let isMounted = true;
    resolveActivePubkey().then((activePubkey) => {
      if (isMounted) {
        setResolvedPubkey(activePubkey);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [auth]);

  const activePubkey = auth?.pubkey ?? resolvedPubkey;

  const mergedReactionsMap = new Map<string, NostrEvent>();
  for (const r of fetchedReactions) {
    if (r?.id) mergedReactionsMap.set(r.id, r);
  }
  for (const r of fetchedExtraReactions) {
    if (r?.id) mergedReactionsMap.set(r.id, r);
  }
  const mergedReactions = Array.from(mergedReactionsMap.values());

  const hasMyReactionInMerged = activePubkey
    ? mergedReactions.some((r) => r.pubkey === activePubkey)
    : false;

  const baseCountAfterClick = hasMyReactionInMerged
    ? mergedReactions.length
    : mergedReactions.length + 1;

  const finalDisplayCount = myReaction ? baseCountAfterClick : 0;

  useEffect(() => {
    eventCache[post.id] = post;
    if (profileCache[post.pubkey]) {
      setProfile(profileCache[post.pubkey]);
      return;
    }

    let isMounted = true;
    const fetchProfile = async () => {
      try {
        const event = await pool.get(DEFAULT_RELAYS, {
          kinds: [0],
          authors: [post.pubkey],
        });

        if (event && isMounted) {
          const data = JSON.parse(event.content);
          const userProfile: Profile = {
            name: data.name,
            display_name: data.display_name,
            picture: data.picture,
          };
          profileCache[post.pubkey] = userProfile;
          setProfile(userProfile);
        }
      } catch (e) {
        console.error('プロフィール取得失敗:', e);
      }
    };

    fetchProfile();
    return () => {
      isMounted = false;
    };
  }, [post]);

  useEffect(() => {
    if (!replyTargetId) {
      setReplyParentEvent(null);
      setReplyParentProfile(null);
      return;
    }

    let isMounted = true;

    const loadParent = async () => {
      try {
        let parentEv = eventCache[replyTargetId] || null;
        if (!parentEv) {
          const fetched = await pool.get(DEFAULT_RELAYS, { ids: [replyTargetId] });
          if (fetched) {
            parentEv = fetched as unknown as NostrEvent;
            eventCache[replyTargetId] = parentEv;
          }
        }
        if (!isMounted || !parentEv) return;
        setReplyParentEvent(parentEv);

        if (profileCache[parentEv.pubkey]) {
          setReplyParentProfile(profileCache[parentEv.pubkey]);
        } else {
          const pEvent = await pool.get(DEFAULT_RELAYS, {
            kinds: [0],
            authors: [parentEv.pubkey],
          });
          if (isMounted && pEvent) {
            const parsed = JSON.parse(pEvent.content);
            const userProf: Profile = {
              name: parsed.name,
              display_name: parsed.display_name,
              picture: parsed.picture,
            };
            profileCache[parentEv.pubkey] = userProf;
            setReplyParentProfile(userProf);
          }
        }
      } catch (e) {
        console.error('返信元イベントの取得失敗:', e);
      }
    };

    loadParent();
    return () => {
      isMounted = false;
    };
  }, [replyTargetId]);

  useEffect(() => {
    const reposterPubkey = post.repostedBy?.pubkey;
    if (!reposterPubkey) {
      setReposterProfile(null);
      return;
    }

    if (profileCache[reposterPubkey]) {
      setReposterProfile(profileCache[reposterPubkey]);
      return;
    }

    let isMounted = true;
    const fetchReposterProfile = async () => {
      try {
        const event = await pool.get(DEFAULT_RELAYS, {
          kinds: [0],
          authors: [reposterPubkey],
        });

        if (event && isMounted) {
          const data = JSON.parse(event.content);
          const userProfile: Profile = {
            name: data.name,
            display_name: data.display_name,
            picture: data.picture,
          };
          profileCache[reposterPubkey] = userProfile;
          setReposterProfile(userProfile);
        }
      } catch (e) {
        console.error('リポスト者プロフィール取得失敗:', e);
      }
    };

    fetchReposterProfile();
    return () => {
      isMounted = false;
    };
  }, [post.repostedBy?.pubkey]);

  useEffect(() => {
    if (!composerMode) {
      setShowEmojiPicker(false);
      setMentionQuery(null);
      return;
    }

    let isMounted = true;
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
          } catch (e) {}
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
          } catch (e) {}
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
  }, [composerMode, activePubkey]);

  const openComposer = (nextMode: Exclude<ComposerMode, null>) => {
    setComposerMode(nextMode);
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

  const handleReactionClick = async () => {
    if (mode === 'HINOTORI' || isReacting) return;

    const nextEmoji = '🎸🎤';
    const prevReaction = myReaction;

    setIsReacting(true);
    setMyReaction(nextEmoji);

    try {
      const relays = Array.from(
        new Set([...getPublishTargetRelays(), ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
      );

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

      const [, existingReactions] = await Promise.all([
        Promise.allSettled(pool.publish(getPublishTargetRelays(), signedEvent as any)),
        pool.querySync(relays, {
          '#e': [post.id],
          kinds: [7],
          limit: 200,
        } as any).catch(() => [] as NostrEvent[]),
      ]);

      setFetchedExtraReactions([...existingReactions, signedEvent as unknown as NostrEvent]);
    } catch (e) {
      console.error('リアクション失敗:', e);
      setMyReaction(prevReaction);
      alert('リアクションの送信に失敗しました。ログイン状態を確認してください。');
    } finally {
      setIsReacting(false);
    }
  };

  const executeDirectRepost = async () => {
    if (mode === 'HINOTORI' || isReposting) return;

    setIsReposting(true);
    try {
      const { repostedBy: _ignored, ...cleanPost } = post as any;
      const template = {
        kind: 6,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['e', post.id],
          ['p', post.pubkey],
          buildClientTag(),
        ],
        content: JSON.stringify(cleanPost),
      };
      const signedEvent = await signNostrEvent(template, auth);
      if (!signedEvent) {
        throw new Error('リポストイベントの署名に失敗しました。');
      }
      await Promise.allSettled(pool.publish(getPublishTargetRelays(), signedEvent as any));
      setHasReposted(true);
    } catch (e) {
      console.error('リポスト失敗:', e);
      alert('リポストに失敗しました。ログイン状態を確認してください。');
    } finally {
      setIsReposting(false);
    }
  };

  const handleComposerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'HINOTORI' || !composerMode || isSubmitting || !composerContent.trim()) return;

    setIsSubmitting(true);
    try {
      const tags: string[][] = [buildClientTag()];

      if (composerMode === 'reply') {
        tags.push(['e', post.id, '', 'reply']);
        tags.push(['p', post.pubkey]);
      } else if (composerMode === 'quote') {
        tags.push(['q', post.id]);
        tags.push(['p', post.pubkey]);
      }

      follows.forEach((user) => {
        if (composerContent.includes(`@${user.name}`) && user.pubkey !== post.pubkey) {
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
        const noteId = nip19.noteEncode(post.id);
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
        setHasReposted(true);
      }
      setComposerContent('');
      setShowEmojiPicker(false);
      setMentionQuery(null);
      setComposerMode(null);
    } catch (error) {
      console.error('送信失敗:', error);
      alert('送信に失敗しました。ログイン状態や拡張機能を確認してください。');
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatTimestamp = (timestamp: number) => {
    const date = new Date(timestamp * 1000);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${year}/${month}/${day} ${hours}:${minutes}`;
  };

  const formatNpub = (hexKey: string) => {
    try {
      const npub = nip19.npubEncode(hexKey);
      return `@${npub.slice(0, 12)}...${npub.slice(-8)}`;
    } catch (e) {
      return `@${hexKey.slice(0, 8)}...${hexKey.slice(-8)}`;
    }
  };

  const renderContent = (content: string, tags: string[][]) => {
    const beacons: string[] = (content.match(NOSTR_BEACON_REGEX) || []) as string[];
    const images: string[] = (content.match(IMAGE_REGEX) || []) as string[];
    const videos: string[] = (content.match(VIDEO_REGEX) || []) as string[];

    const textOnly = content
      .replace(NOSTR_BEACON_REGEX, '')
      .replace(IMAGE_REGEX, '')
      .replace(VIDEO_REGEX, '')
      .trim();

    const matchedUrls: string[] = (textOnly.match(GENERAL_URL_REGEX) || []) as string[];
    const otherUrls = matchedUrls.filter(
      (url: string) => !images.includes(url) && !videos.includes(url)
    );

    return (
      <div className="min-w-0 max-w-full overflow-hidden">
        <p className="whitespace-pre-wrap break-words min-w-0">
          <MentionTextRenderer
            text={textOnly}
            tags={tags}
            onSelectHashtag={onSelectHashtag}
          />
        </p>

        {beacons.map((beacon, i) => (
          <EmbeddedNoteCard key={i} beacon={beacon} />
        ))}

        {images.map((img, i) => (
          <img
            key={i}
            src={img}
            alt="media"
            onClick={(e) => e.stopPropagation()}
            className="mt-2 rounded-lg max-h-96 max-w-full object-cover"
            onError={(e) => (e.currentTarget.style.display = 'none')}
          />
        ))}

        {videos.map((vid, i) => (
          <video
            key={i}
            src={vid}
            controls
            onClick={(e) => e.stopPropagation()}
            className="mt-2 rounded-lg max-h-96 max-w-full w-full"
          />
        ))}

        {otherUrls.map((url, i) => (
          <LinkCard key={i} url={url} />
        ))}
      </div>
    );
  };

  const displayName = profile?.display_name || profile?.name || post.pubkey.slice(0, 8);
  const reposterDisplayName = post.repostedBy
    ? reposterProfile?.display_name ||
      reposterProfile?.name ||
      formatNpub(post.repostedBy.pubkey)
    : null;
  const replyParentName = replyParentEvent
    ? replyParentProfile?.display_name ||
      replyParentProfile?.name ||
      replyParentEvent.pubkey.slice(0, 8)
    : null;

  const handleCardClick = () => {
    if (!onOpenThread) return;
    const selection = window.getSelection?.();
    if (selection && selection.toString().trim().length > 0) return;
    onOpenThread(post);
  };

  return (
    <div
      onClick={handleCardClick}
      className={`p-4 transition-opacity duration-1000 overflow-hidden ${
        post.isFading ? 'opacity-20' : 'opacity-100'
      } ${onOpenThread ? 'cursor-pointer hover:bg-white/[0.03]' : ''}`}
      style={{ borderBottom: '1px solid #1e293b' }}
    >
      {post.repostedBy && (
        <div className="flex items-center gap-2 mb-2.5 opacity-80 min-w-0">
          <Repeat2 size={14} strokeWidth={1.8} className="text-green-500 flex-shrink-0" />
          <span className="flex-shrink-0">by</span>
          {reposterProfile?.picture ? (
            <img
              src={reposterProfile.picture}
              alt={reposterDisplayName || ''}
              className="w-5 h-5 rounded-full object-cover flex-shrink-0"
              onError={(e) => (e.currentTarget.style.display = 'none')}
            />
          ) : (
            <div className="w-5 h-5 rounded-full bg-slate-300 dark:bg-slate-700 flex items-center justify-center text-[10px] font-bold flex-shrink-0">
              {(reposterDisplayName || '??').slice(0, 2).toUpperCase()}
            </div>
          )}
          <span className="font-semibold truncate">{reposterDisplayName}</span>
          {reposterProfile?.name && (
            <span className="opacity-60 truncate">@{reposterProfile.name}</span>
          )}
        </div>
      )}

      {replyTargetId && (
        <div className="flex items-center gap-2 mb-2 text-sm opacity-75 min-w-0">
          <MessageCircle size={14} strokeWidth={1.8} className="text-slate-400 flex-shrink-0" />
          {replyParentProfile?.picture ? (
            <img
              src={replyParentProfile.picture}
              alt={replyParentName || ''}
              className="w-5 h-5 rounded-full object-cover flex-shrink-0"
              onError={(e) => (e.currentTarget.style.display = 'none')}
            />
          ) : (
            <div className="w-5 h-5 rounded-full bg-slate-700 flex-shrink-0" />
          )}
          <span className="truncate">
            {replyParentEvent
              ? replyParentEvent.content.replace(/\s+/g, ' ').trim() || '(メディア・引用投稿)'
              : '返信元の投稿を表示'}
          </span>
        </div>
      )}

      <div className="flex items-start gap-3 min-w-0">
        {profile?.picture ? (
          <img
            src={profile.picture}
            alt={displayName}
            className="w-10 h-10 rounded-full object-cover flex-shrink-0"
            onError={(e) => (e.currentTarget.style.display = 'none')}
          />
        ) : (
          <div className="w-10 h-10 rounded-full bg-slate-300 dark:bg-slate-700 flex items-center justify-center text-xs font-bold flex-shrink-0">
            {displayName.slice(0, 2).toUpperCase()}
          </div>
        )}

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2 mb-0.5 min-w-0">
            <div className="flex items-center gap-2 truncate min-w-0">
              <span className="font-bold truncate">{displayName}</span>
              <span className="text-xs opacity-50 truncate">
                {formatNpub(post.pubkey)}
              </span>
            </div>
            <span className="text-xs opacity-50 flex-shrink-0">
              {formatTimestamp(post.created_at)}
            </span>
          </div>

          {replyTargetId && replyParentName && (
            <div className="text-xs opacity-60 mb-1 truncate">
              To @{replyParentName}
            </div>
          )}

          {hasContentWarning && !isRevealed ? (
            <div
              onClick={(e) => {
                e.stopPropagation();
                setIsRevealed(true);
              }}
              className="cursor-pointer my-2 p-6 rounded-2xl flex flex-col items-center justify-center gap-2 bg-white text-slate-900 border border-slate-200 dark:bg-black dark:text-slate-100 dark:border-slate-800 shadow-md transition hover:opacity-90"
            >
              <AlertTriangle className="w-10 h-10 text-amber-500" />
              <span className="text-sm font-bold tracking-wide truncate max-w-full">{warningReason}</span>
              <span className="text-xs text-blue-500 dark:text-blue-400 underline mt-1">
                タップして表示
              </span>
            </div>
          ) : (
            renderContent(post.content, post.tags)
          )}

          {mode === 'PHANTOM' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center justify-between gap-2 mt-3 text-xs opacity-70 min-w-0"
            >
              <div className="flex items-center gap-3 flex-wrap">
                <button
                  type="button"
                  onClick={() => openComposer('reply')}
                  aria-label="返信"
                  title="返信"
                  className="flex items-center justify-center p-2 rounded-full border border-slate-700 hover:border-slate-500 hover:text-blue-500 transition-colors"
                >
                  <MessageCircle size={14} strokeWidth={1.8} />
                </button>

                <button
                  type="button"
                  onClick={() => setIsRepostChoiceOpen(true)}
                  disabled={isReposting}
                  aria-label={hasReposted ? 'リポスト済' : 'リポスト'}
                  title={hasReposted ? 'リポスト済' : 'リポスト'}
                  className={`flex items-center justify-center p-2 rounded-full border transition-colors ${
                    hasReposted
                      ? 'border-green-500 text-green-500 bg-green-500/10'
                      : 'border-slate-700 hover:border-slate-500 hover:text-green-500'
                  }`}
                >
                  <Repeat2 size={14} strokeWidth={1.8} />
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleReactionClick}
                    disabled={isReacting}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-colors ${
                      myReaction
                        ? 'border-red-500 text-red-500 bg-red-500/10'
                        : 'border-slate-700 hover:border-slate-500 hover:text-amber-400'
                    }`}
                  >
                    {myReaction ? (
                      <span>{myReaction}</span>
                    ) : (
                      <Star size={14} strokeWidth={1.8} />
                    )}
                    {finalDisplayCount > 0 && (
                      <span className="text-xs font-bold">{finalDisplayCount}</span>
                    )}
                  </button>
                </div>
              </div>

              {getClientName(post.tags) && (
                <span className="opacity-60 text-[11px] truncate max-w-[120px]">
                  via <span className="font-semibold">{getClientName(post.tags)}</span>
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {isRepostChoiceOpen && (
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
                  setIsRepostChoiceOpen(false);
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
                  setIsRepostChoiceOpen(false);
                  openComposer('quote');
                }}
                className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white transition"
              >
                ✍️ 引用
              </button>

              <button
                type="button"
                onClick={() => setIsRepostChoiceOpen(false)}
                className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-gray-300 transition"
              >
                キャンセル
              </button>
            </div>
          </div>
        </div>
      )}

      {composerMode && (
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
                <span className="font-bold truncate">{displayName}</span>
                <span className="text-[11px] opacity-60 truncate">{formatNpub(post.pubkey)}</span>
              </div>
              <p className="whitespace-pre-wrap break-words text-slate-200 line-clamp-4">
                {post.content}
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
                    className="p-2 rounded-xl text-lg hover:bg-slate-800 text-gray-300 transition"
                    title="絵文字を挿入"
                  >
                    🙂
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploading}
                    className="p-2 rounded-xl text-lg hover:bg-slate-800 text-gray-300 transition disabled:opacity-50"
                    title="画像・動画を添付"
                  >
                    {isUploading ? '⏳' : '🖼️'}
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
