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

    let isMounted = true;

    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_NOTIFICATIONS}_${pubkey}`);
      if (saved) {
        const parsed = JSON.parse(saved) as NostrEvent[];
        if (Array.isArray(parsed) && parsed.length > 0 && isMounted) {
          setRawEvents(parsed);
        }
      }
    } catch {}

    const activeRelays = getReadRelays();
    const relayTargets = Array.from(
      new Set([
        ...activeRelays,
        ...DEFAULT_RELAYS,
        'wss://relay.nostr.band',
        'wss://nos.lol',
      ].map(normalizeRelayUrl).filter(Boolean))
    );

    const pool = new SimplePool();
    setLoading(true);

    const fetchedTargetIds = new Set<string>();
    const fetchedProfilePubkeys = new Set<string>();

    const fetchMetaForEvent = (event: NostrEvent) => {
      const targetEventId = getTargetEventId(event);
      if (targetEventId && !fetchedTargetIds.has(targetEventId)) {
        fetchedTargetIds.add(targetEventId);
        pool
          .get(relayTargets, { ids: [targetEventId] })
          .then((target) => {
            if (target && isMounted) {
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
            if (profileEvent && isMounted) {
              try {
                const profile: UserProfileMeta = JSON.parse(profileEvent.content);
                setProfiles((prev) => ({ ...prev, [event.pubkey]: profile }));
              } catch {}
            }
          })
          .catch(() => {});
      }
    };

    const mergeEvents = (incomingList: NostrEvent[]) => {
      if (!isMounted || incomingList.length === 0) return;

      const filtered = incomingList.filter((ev) => ev && ev.pubkey && ev.pubkey !== pubkey);
      if (filtered.length === 0) return;

      for (const ev of filtered) {
        fetchMetaForEvent(ev);
      }

      setRawEvents((prev) => {
        const map = new Map<string, NostrEvent>();
        for (const item of prev) {
          map.set(item.id, item);
        }
        for (const item of filtered) {
          map.set(item.id, item);
        }
        const merged = Array.from(map.values())
          .sort((a, b) => b.created_at - a.created_at)
          .slice(0, 80);

        try {
          localStorage.setItem(`${STORAGE_KEY_NOTIFICATIONS}_${pubkey}`, JSON.stringify(merged));
        } catch {}
        return merged;
      });
    };

    // 1. querySync で過去の通知を一括取得
    const runInitialQuery = async () => {
      try {
        const [pEvents, upperPEvents] = await Promise.all([
          pool.querySync(relayTargets, {
            '#p': [pubkey],
            kinds: [1, 6, 7, 1111],
            limit: 60,
          } as any),
          pool.querySync(relayTargets, {
            '#P': [pubkey],
            kinds: [1111],
            limit: 30,
          } as any),
        ]);

        if (!isMounted) return;
        mergeEvents([...(pEvents || []), ...(upperPEvents || [])]);
      } catch (e) {
        console.error('通知の初期取得エラー:', e);
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    runInitialQuery();

    // 2. リアルタイム購読
    const sinceNow = Math.floor(Date.now() / 1000) - 60;
    const liveFilter: Filter = {
      '#p': [pubkey],
      kinds: [1, 6, 7, 1111],
      since: sinceNow,
    };

    let sub: { close: () => void } | null = null;
    try {
      sub = pool.subscribeMany(relayTargets, [liveFilter] as any, {
        onevent(event: NostrEvent) {
          mergeEvents([event]);
        },
        oneose() {
          if (isMounted) setLoading(false);
        },
      });
    } catch {
      try {
        sub = pool.subscribeMany(relayTargets, liveFilter as any, {
          onevent(event: NostrEvent) {
            mergeEvents([event]);
          },
          oneose() {
            if (isMounted) setLoading(false);
          },
        });
      } catch {}
    }

    const fallbackTimer = setTimeout(() => {
      if (isMounted) setLoading(false);
    }, 4000);

    return () => {
      isMounted = false;
      clearTimeout(fallbackTimer);
      try {
        sub?.close();
      } catch {}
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
