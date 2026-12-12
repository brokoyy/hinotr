import { useState, useEffect } from 'react';
import { nip19 } from 'nostr-tools';
import type { Event as NostrEvent } from 'nostr-tools';
import type { TimelinePost } from '../../types/nostr';
import { pool, DEFAULT_RELAYS, normalizeRelayUrl } from '../../lib/nostr';
import { PostContent } from './PostContent';
import { parseSfxSong, extractSfxSongTitleFromTags } from './SfxSongCard';

interface EmbeddedProfile {
  name?: string;
  display_name?: string;
  picture?: string;
}

interface EmbeddedNoteCardProps {
  beacon: string;
  onOpenThread?: (post: TimelinePost) => void;
  onSelectHashtag?: (tag: string) => void;
}

export function EmbeddedNoteCard({
  beacon,
  onOpenThread,
  onSelectHashtag,
}: EmbeddedNoteCardProps) {
  const [targetEvent, setTargetEvent] = useState<NostrEvent | null>(null);
  const [mergedTags, setMergedTags] = useState<string[][]>([]);
  const [profile, setProfile] = useState<EmbeddedProfile | null>(null);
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
            const data = JSON.parse(profileEvent.content);
            setProfile({
              name: data.name,
              display_name: data.display_name,
              picture: data.picture,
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
      {addrTitle && !isSfxSongEvent && (
        <div className="font-bold text-xs truncate" style={{ color: '#f8fafc' }}>
          {addrTitle}
        </div>
      )}
      <div className="min-w-0" style={{ color: '#e2e8f0' }}>
        <PostContent
          content={displayContent}
          tags={mergedTags}
          onSelectHashtag={onSelectHashtag}
          onOpenThread={onOpenThread}
        />
      </div>
    </div>
  );
}
