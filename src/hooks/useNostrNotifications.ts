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

const STORAGE_KEY_NOTIFICATIONS = 'hinotr_notifications_cache';

function getTargetEventId(event: NostrEvent): string | undefined {
  const eTags = event.tags.filter((tag) => tag[0] === 'e' && tag[1]);
  if (eTags.length > 0) {
    const replyTag = eTags.find((tag) => tag[3] === 'reply');
    if (replyTag) return replyTag[1];
    const targetTag = eTags[eTags.length - 1];
    return targetTag ? targetTag[1] : undefined;
  }

  const upperETags = event.tags.filter((tag) => tag[0] === 'E' && tag[1]);
  if (upperETags.length > 0) {
    const targetTag = upperETags[upperETags.length - 1];
    return targetTag ? targetTag[1] : undefined;
  }

  return undefined;
}

export function useNostrNotifications(pubkey: string | null) {
  const [rawEvents, setRawEvents] = useState<NostrEvent[]>(() => {
    if (!pubkey) return [];
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_NOTIFICATIONS}_${pubkey}`);
      return saved ? (JSON.parse(saved) as NostrEvent[]) : [];
    } catch {
      return [];
    }
  });
  const [targetEvents, setTargetEvents] = useState<Record<string, NostrEvent>>({});
  const [profiles, setProfiles] = useState<Record<string, UserProfileMeta>>({});
  const [loading, setLoading] = useState<boolean>(false);
  const [relayVersion, setRelayVersion] = useState(0);

  useEffect(() => {
    const onRelaysUpdated = () => setRelayVersion((v) => v + 1);
    window.addEventListener('hinotr:relays-updated', onRelaysUpdated);
    return () => window.removeEventListener('hinotr:relays-updated', onRelaysUpdated);
  }, []);

  useEffect(() => {
    if (!pubkey) {
      setRawEvents([]);
      return;
    }

    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_NOTIFICATIONS}_${pubkey}`);
      if (saved) {
        setRawEvents(JSON.parse(saved) as NostrEvent[]);
      }
    } catch {}

    const activeRelays = getReadRelays();
    const relayTargets = Array.from(
      new Set([...activeRelays, ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
    );
    const pool = new SimplePool();
    setLoading(true);

    const fetchedTargetIds = new Set<string>();
    const fetchedProfilePubkeys = new Set<string>();

    const handleIncomingEvent = (event: NostrEvent) => {
      if (event.pubkey === pubkey) return;

      setRawEvents((prev) => {
        if (prev.some((n) => n.id === event.id)) return prev;
        const next = [event, ...prev]
          .sort((a, b) => b.created_at - a.created_at)
          .slice(0, 80);
        try {
          localStorage.setItem(`${STORAGE_KEY_NOTIFICATIONS}_${pubkey}`, JSON.stringify(next));
        } catch {}
        return next;
      });

      const targetEventId = getTargetEventId(event);
      if (targetEventId && !fetchedTargetIds.has(targetEventId)) {
        fetchedTargetIds.add(targetEventId);
        pool
          .get(relayTargets, { ids: [targetEventId] })
          .then((target) => {
            if (target) {
              setTargetEvents((prev) => ({ ...prev, [targetEventId]: target }));
            }
          })
          .catch(() => {});
      }

      if (!fetchedProfilePubkeys.has(event.pubkey)) {
        fetchedProfilePubkeys.add(event.pubkey);
        pool
          .get(relayTargets, { kinds: [0], authors: [event.pubkey] })
          .then((profileEvent) => {
            if (profileEvent) {
              try {
                const profile: UserProfileMeta = JSON.parse(profileEvent.content);
                setProfiles((prev) => ({ ...prev, [event.pubkey]: profile }));
              } catch {}
            }
          })
          .catch(() => {});
      }
    };

    const primaryFilter: Filter = {
      '#p': [pubkey],
      kinds: [1, 6, 7, 1111],
      limit: 50,
    };

    const nip22RootFilter: Filter = {
      '#P': [pubkey],
      kinds: [1111],
      limit: 30,
    };

    const sub1 = pool.subscribeMany(relayTargets, [primaryFilter] as any, {
      onevent: handleIncomingEvent,
      oneose() {
        setLoading(false);
      },
    });

    const sub2 = pool.subscribeMany(relayTargets, [nip22RootFilter] as any, {
      onevent: handleIncomingEvent,
    });

    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_NOTIFICATIONS}_${pubkey}`);
      if (saved) {
        const cachedList = JSON.parse(saved) as NostrEvent[];
        for (const ev of cachedList.slice(0, 30)) {
          const targetEventId = getTargetEventId(ev);
          if (targetEventId && !fetchedTargetIds.has(targetEventId)) {
            fetchedTargetIds.add(targetEventId);
            pool
              .get(relayTargets, { ids: [targetEventId] })
              .then((target) => {
                if (target) {
                  setTargetEvents((prev) => ({ ...prev, [targetEventId]: target }));
                }
              })
              .catch(() => {});
          }
          if (!fetchedProfilePubkeys.has(ev.pubkey)) {
            fetchedProfilePubkeys.add(ev.pubkey);
            pool
              .get(relayTargets, { kinds: [0], authors: [ev.pubkey] })
              .then((profileEvent) => {
                if (profileEvent) {
                  try {
                    const profile: UserProfileMeta = JSON.parse(profileEvent.content);
                    setProfiles((prev) => ({ ...prev, [ev.pubkey]: profile }));
                  } catch {}
                }
              })
              .catch(() => {});
          }
        }
      }
    } catch {}

    const fallbackTimer = setTimeout(() => {
      setLoading(false);
    }, 5000);

    return () => {
      clearTimeout(fallbackTimer);
      sub1.close();
      sub2.close();
      pool.close(relayTargets);
    };
  }, [pubkey, relayVersion]);

  const notifications: NotificationItem[] = useMemo(() => {
    return rawEvents
      .map((event) => {
        const targetEventId = getTargetEventId(event);
        return {
          ...event,
          targetEvent: targetEventId ? targetEvents[targetEventId] : undefined,
          userProfile: profiles[event.pubkey],
        };
      })
      .sort((a, b) => b.created_at - a.created_at);
  }, [rawEvents, targetEvents, profiles]);

  return { notifications, loading };
}
