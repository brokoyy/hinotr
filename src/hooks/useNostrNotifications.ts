import { useState, useEffect, useMemo } from 'react';
import type { Event as NostrEvent, Filter } from 'nostr-tools';
import { SimplePool } from 'nostr-tools';
import { DEFAULT_RELAYS, getReadRelays, normalizeRelayUrl } from '../lib/nostr';

export interface UserProfileMeta {
  name?: string;
  display_name?: string;
  picture?: string;
}

export interface NotificationItem extends NostrEvent {
  targetEvent?: NostrEvent;
  userProfile?: UserProfileMeta;
}

const STORAGE_KEY_NOTIFICATIONS = 'hinotr_notifications_v1';

function getTargetEventId(event: NostrEvent): string | undefined {
  const eTags = event.tags.filter((tag) => tag[0] === 'e' && tag[1]);
  if (eTags.length > 0) {
    const replyTag = eTags.find((tag) => tag[3] === 'reply');
    if (replyTag) return replyTag[1];
    return eTags[eTags.length - 1][1];
  }

  const upperETags = event.tags.filter((tag) => tag[0] === 'E' && tag[1]);
  if (upperETags.length > 0) {
    return upperETags[upperETags.length - 1][1];
  }

  return undefined;
}

export function useNostrNotifications(pubkey: string | null) {
  const [rawEvents, setRawEvents] = useState<NostrEvent[]>([]);
  const [targetEvents, setTargetEvents] = useState<Record<string, NostrEvent>>({});
  const [profiles, setProfiles] = useState<Record<string, UserProfileMeta>>({});
  const [loading, setLoading] = useState<boolean>(false);
  const [relayVersion, setRelayVersion] = useState(0);

  useEffect(() => {
    const handleRelaysUpdated = () => setRelayVersion((v) => v + 1);
    window.addEventListener('hinotr:relays-updated', handleRelaysUpdated);
    return () => window.removeEventListener('hinotr:relays-updated', handleRelaysUpdated);
  }, []);

  useEffect(() => {
    if (!pubkey) {
      setRawEvents([]);
      setTargetEvents({});
      setProfiles({});
      setLoading(false);
      return;
    }

    let isMounted = true;
    const cacheKey = `${STORAGE_KEY_NOTIFICATIONS}_${pubkey}`;

    try {
      const saved = localStorage.getItem(cacheKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0 && isMounted) {
          setRawEvents(parsed);
        }
      }
    } catch {}

    const readRelays = getReadRelays();
    const relayTargets = Array.from(
      new Set([...readRelays, ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
    );

    const pool = new SimplePool();
    setLoading(true);

    const requestedTargetIds = new Set<string>();
    const requestedProfilePubkeys = new Set<string>();

    const ensureMeta = (event: NostrEvent) => {
      const targetId = getTargetEventId(event);
      if (targetId && !requestedTargetIds.has(targetId)) {
        requestedTargetIds.add(targetId);
        const subTarget = pool.subscribeMany(
          relayTargets,
          [{ ids: [targetId], limit: 1 }] as any,
          {
            onevent(target: NostrEvent) {
              if (!isMounted) return;
              setTargetEvents((prev) => (prev[targetId] ? prev : { ...prev, [targetId]: target }));
            },
            oneose() {
              subTarget.close();
            },
          }
        );
        setTimeout(() => subTarget.close(), 3000);
      }

      if (!requestedProfilePubkeys.has(event.pubkey)) {
        requestedProfilePubkeys.add(event.pubkey);
        const subProfile = pool.subscribeMany(
          relayTargets,
          [{ kinds: [0], authors: [event.pubkey], limit: 1 }] as any,
          {
            onevent(profileEvent: NostrEvent) {
              if (!isMounted) return;
              try {
                const parsedProfile = JSON.parse(profileEvent.content) as UserProfileMeta;
                setProfiles((prev) =>
                  prev[event.pubkey] ? prev : { ...prev, [event.pubkey]: parsedProfile }
                );
              } catch {}
            },
            oneose() {
              subProfile.close();
            },
          }
        );
        setTimeout(() => subProfile.close(), 3000);
      }
    };

    const handleEvent = (event: NostrEvent) => {
      if (!isMounted || !event?.id || !event?.pubkey || event.pubkey === pubkey) return;
      ensureMeta(event);

      setRawEvents((prev) => {
        if (prev.some((item) => item.id === event.id)) return prev;
        const next = [event, ...prev]
          .sort((a, b) => b.created_at - a.created_at)
          .slice(0, 80);
        try {
          localStorage.setItem(cacheKey, JSON.stringify(next));
        } catch {}
        return next;
      });
    };

    // キャッシュ済みイベントのメタデータも取得
    try {
      const saved = localStorage.getItem(cacheKey);
      if (saved) {
        const cached = JSON.parse(saved) as NostrEvent[];
        for (const ev of cached.slice(0, 25)) {
          ensureMeta(ev);
        }
      }
    } catch {}

    const pFilter: Filter = {
      '#p': [pubkey],
      kinds: [1, 6, 7, 1111],
      limit: 50,
    };

    const upperPFilter: Filter = {
      '#P': [pubkey],
      kinds: [1111],
      limit: 30,
    };

    const subP = pool.subscribeMany(relayTargets, [pFilter] as any, {
      onevent: handleEvent,
      oneose() {
        if (isMounted) setLoading(false);
      },
    });

    const subUpperP = pool.subscribeMany(relayTargets, [upperPFilter] as any, {
      onevent: handleEvent,
    });

    const loadingTimer = setTimeout(() => {
      if (isMounted) setLoading(false);
    }, 3500);

    return () => {
      isMounted = false;
      clearTimeout(loadingTimer);
      subP.close();
      subUpperP.close();
      pool.close(relayTargets);
    };
  }, [pubkey, relayVersion]);

  const notifications: NotificationItem[] = useMemo(() => {
    return rawEvents
      .map((event) => {
        const targetId = getTargetEventId(event);
        return {
          ...event,
          targetEvent: targetId ? targetEvents[targetId] : undefined,
          userProfile: profiles[event.pubkey],
        };
      })
      .sort((a, b) => b.created_at - a.created_at);
  }, [rawEvents, targetEvents, profiles]);

  return { notifications, loading };
}
