import { useState, useEffect, useCallback } from 'react';
import { nip19 } from 'nostr-tools';
import type { Event as NostrEvent } from 'nostr-tools';
import { RotateCw, ExternalLink } from 'lucide-react';
import type { TimelinePost } from '../../types/nostr';
import { pool, DEFAULT_RELAYS, getReadRelays, normalizeRelayUrl } from '../../lib/nostr';
import {
  loadProfilePicturesSetting,
  AVATAR_SETTINGS_CHANGED_EVENT,
} from '../../lib/avatarSettings';
import { DummyAvatar } from '../DummyAvatar';
import { PostContent } from './PostContent';
import { parseSfxSong, extractSfxSongTitleFromTags } from './SfxSongCard';

const MAX_QUOTE_DEPTH = 3;

interface EmbeddedProfile {
  name?: string;
  display_name?: string;
  picture?: string;
}

interface EmbeddedNoteCardProps {
  beacon: string;
  quoteDepth?: number;
  onOpenThread?: (post: TimelinePost) => void;
  onSelectHashtag?: (tag: string) => void;
  onSelectUser?: (pubkey: string) => void;
}

function getAllCandidateRelays(extraRelays?: string[]): string[] {
  const readRelays = (() => {
    try {
      return getReadRelays();
    } catch {
      return [];
    }
  })();

  return Array.from(
    new Set(
      [...(extraRelays || []), ...readRelays, ...DEFAULT_RELAYS]
        .map(normalizeRelayUrl)
        .filter(Boolean)
    )
  );
}

export function EmbeddedNoteCard({
  beacon,
  quoteDepth = 1,
  onOpenThread,
  onSelectHashtag,
  onSelectUser,
}: EmbeddedNoteCardProps) {
  const [targetEvent, setTargetEvent] = useState<NostrEvent | null>(null);
  const [mergedTags, setMergedTags] = useState<string[][]>([]);
  const [profile, setProfile] = useState<EmbeddedProfile | null>(null);
  const [loading, setLoading] = useState(quoteDepth <= MAX_QUOTE_DEPTH);
  const [attemptKey, setAttemptKey] = useState(0);
  const [loadProfilePictures, setLoadProfilePictures] = useState<boolean>(() =>
    loadProfilePicturesSetting()
  );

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

  const cleanBeacon = beacon.replace(/^nostr:/i, '').trim();

  const buildFallbackEventFromBeacon = (): TimelinePost | null => {
    try {
      const decoded = nip19.decode(cleanBeacon);
      if (decoded.type === 'note') {
        return {
          id: decoded.data,
          pubkey: '',
          created_at: 0,
          kind: 1,
          tags: [],
          content: '',
          sig: '',
        } as unknown as TimelinePost;
      }
      if (decoded.type === 'nevent') {
        return {
          id: decoded.data.id,
          pubkey: decoded.data.author || '',
          created_at: 0,
          kind: decoded.data.kind || 1,
          tags: [],
          content: '',
          sig: '',
        } as unknown as TimelinePost;
      }
      if (decoded.type === 'naddr') {
        return {
          id: `naddr:${decoded.data.kind}:${decoded.data.pubkey}:${decoded.data.identifier || ''}`,
          pubkey: decoded.data.pubkey,
          created_at: 0,
          kind: decoded.data.kind,
          tags: decoded.data.identifier ? [['d', decoded.data.identifier]] : [],
          content: '',
          sig: '',
        } as unknown as TimelinePost;
      }
    } catch {}
    return null;
  };

  const formatPubkey = (hex: string) => {
    try {
      const npub = nip19.npubEncode(hex);
      return `@${npub.slice(0, 8)}...${npub.slice(-4)}`;
    } catch {
      return `@${hex.slice(0, 6)}...`;
    }
  };

  const retryFetch = useCallback(() => {
    if (quoteDepth > MAX_QUOTE_DEPTH) return;
    setTargetEvent(null);
    setLoading(true);
    setAttemptKey((prev) => prev + 1);
  }, [quoteDepth]);

  useEffect(() => {
    if (quoteDepth > MAX_QUOTE_DEPTH) {
      setLoading(false);
      return;
    }

    let isMounted = true;

    const fetchTarget = async () => {
      setLoading(true);
      try {
        const decoded = nip19.decode(cleanBeacon);
        let event: NostrEvent | null = null;
        let queryRelays = getAllCandidateRelays();

        if (decoded.type === 'note' || decoded.type === 'nevent') {
          const eventId = decoded.type === 'note' ? decoded.data : decoded.data.id;
          const extraRelays = decoded.type === 'nevent' ? decoded.data.relays : undefined;
          queryRelays = getAllCandidateRelays(extraRelays);

          if (eventId) {
            event = await pool.get(queryRelays, { ids: [eventId] });
            if (!event) {
              const queried = await pool.querySync(queryRelays, {
                ids: [eventId],
                limit: 3,
              } as any);
              if (queried.length > 0) {
                event = queried[0];
              }
            }
          }
        } else if (decoded.type === 'naddr') {
          const { kind, pubkey: addrPubkey, identifier, relays: addrRelays } = decoded.data;
          queryRelays = getAllCandidateRelays(addrRelays);

          const baseFilter: Record<string, any> = {
            kinds: [kind],
            authors: [addrPubkey],
            limit: 5,
          };

          let matchedEvents: NostrEvent[] = [];
          if (identifier) {
            matchedEvents = await pool.querySync(queryRelays, {
              ...baseFilter,
              '#d': [identifier],
            } as any);
          }

          if (matchedEvents.length === 0) {
            matchedEvents = await pool.querySync(queryRelays, baseFilter as any);
          }

          if (matchedEvents.length > 0) {
            event = matchedEvents.sort((a, b) => b.created_at - a.created_at)[0];
          }
        }

        if (event && isMounted) {
          setTargetEvent(event);

          let tagsToUse = event.tags || [];
          const hasEmojiTag = tagsToUse.some((t) => t[0] === 'emoji');
          if (event.kind === 7 && !hasEmojiTag) {
            const refEventId = [...tagsToUse]
              .reverse()
              .find((t) => t[0] === 'e' && t[1])?.[1];
            if (refEventId) {
              const parentEvent = await pool.get(queryRelays, { ids: [refEventId] });
              if (parentEvent?.tags?.length) {
                const parentEmojis = parentEvent.tags.filter((t) => t[0] === 'emoji');
                if (parentEmojis.length > 0) {
                  tagsToUse = [...tagsToUse, ...parentEmojis];
                }
              }
            }
          }

          if (isMounted) {
            setMergedTags(tagsToUse);
          }

          const profileEvent = await pool.get(queryRelays, {
            kinds: [0],
            authors: [event.pubkey],
          });
          if (profileEvent && isMounted) {
            try {
              const data = JSON.parse(profileEvent.content);
              setProfile({
                name: data.name,
                display_name: data.display_name,
                picture: data.picture,
              });
            } catch {}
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
  }, [cleanBeacon, attemptKey, quoteDepth]);

  if (quoteDepth > MAX_QUOTE_DEPTH) {
    return (
      <span
        onClick={(e) => e.stopPropagation()}
        className="inline-block my-1 px-2 py-0.5 rounded bg-slate-800/70 text-xs text-slate-400 select-none"
        title="引用は3回まで表示されます"
      >
        …
      </span>
    );
  }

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
    const fallbackPost = buildFallbackEventFromBeacon();
    return (
      <div
        onClick={(e) => {
          e.stopPropagation();
          if (fallbackPost && onOpenThread) {
            onOpenThread(fallbackPost);
          }
        }}
        className={`my-2 p-3 rounded-xl text-xs font-mono flex items-center justify-between gap-2 min-w-0 ${
          fallbackPost && onOpenThread ? 'cursor-pointer hover:brightness-110 transition' : ''
        }`}
        style={{
          backgroundColor: '#0f172a',
          borderColor: '#1e293b',
          color: '#94a3b8',
          borderWidth: '1px',
        }}
      >
        <span className="truncate">引用投稿が見つかりませんでした ({beacon})</span>
        <div className="flex items-center gap-1 flex-shrink-0">
          {fallbackPost && onOpenThread && (
            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-white/5 text-[11px] text-slate-200">
              <span>開く</span>
              <ExternalLink size={11} />
            </span>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              retryFetch();
            }}
            title="再読み込み"
            aria-label="再読み込み"
            className="p-1 rounded hover:bg-white/10 text-slate-300 flex-shrink-0 cursor-pointer"
          >
            <RotateCw size={12} />
          </button>
        </div>
      </div>
    );
  }

  const displayName = profile?.display_name || profile?.name || targetEvent.pubkey.slice(0, 8);
  const addrTitle = targetEvent.tags?.find((t) => t[0] === 'title' && t[1])?.[1] || null;
  const displayContent =
    targetEvent.kind === 7 && targetEvent.content === '+' ? '♡' : targetEvent.content;
  const isSfxSongEvent = Boolean(
    parseSfxSong(displayContent, extractSfxSongTitleFromTags(mergedTags))
  );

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
        <div
          onClick={(e) => {
            if (!onSelectUser) return;
            e.stopPropagation();
            onSelectUser(targetEvent.pubkey);
          }}
          className={`flex items-center gap-2 min-w-0 ${
            onSelectUser ? 'hover:opacity-85 cursor-pointer' : ''
          }`}
        >
          {loadProfilePictures && profile?.picture ? (
            <img
              src={profile.picture}
              alt=""
              className="w-5 h-5 rounded-full object-cover flex-shrink-0"
            />
          ) : (
            <DummyAvatar
              pubkey={targetEvent.pubkey}
              alt={displayName}
              className="w-5 h-5 rounded-full object-cover flex-shrink-0"
            />
          )}
          <span className="font-bold truncate max-w-[120px]">{displayName}</span>
          <span className="truncate" style={{ color: '#94a3b8' }}>
            {formatPubkey(targetEvent.pubkey)}
          </span>
        </div>
      </div>
      {addrTitle && !isSfxSongEvent && (
        <div className="font-bold text-xs truncate" style={{ color: '#f8fafc' }}>
          {addrTitle}
        </div>
      )}
      <div className="min-w-0" style={{ color: '#e2e8f0' }}>
        <PostContent
          content={displayContent}
          tags={mergedTags}
          quoteDepth={quoteDepth}
          onSelectHashtag={onSelectHashtag}
          onOpenThread={onOpenThread}
          onSelectUser={onSelectUser}
        />
      </div>
    </div>
  );
}
