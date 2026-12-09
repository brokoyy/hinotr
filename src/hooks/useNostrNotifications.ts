import { useState, useEffect, useMemo, useRef } from 'react';
import type { Event as NostrEvent, Filter } from 'nostr-tools';
import { DEFAULT_RELAYS, getReadRelays, normalizeRelayUrl, pool } from '../lib/nostr';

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
const REALTIME_WATCH_INTERVAL_MS = 1000;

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

function subscribeFilterSafe(
  relays: string[],
  filter: Filter,
  onEvent: (ev: NostrEvent) => void,
  onEose?: () => void
): () => void {
  let sub: any = null;
  try {
    sub = pool.subscribeMany(relays, filter as any, {
      onevent: onEvent,
      oneose: onEose,
    });
  } catch {
    try {
      sub = pool.subscribeMany(relays, [filter] as any, {
        onevent: onEvent,
        oneose: onEose,
      });
    } catch {
      onEose?.();
    }
  }

  return () => {
    try {
      sub?.close?.();
    } catch {}
  };
}

export function useNostrNotifications(pubkey: string | null) {
  const [rawEvents, setRawEvents] = useState<NostrEvent[]>([]);
  const [targetEvents, setTargetEvents] = useState<Record<string, NostrEvent>>({});
  const [profiles, setProfiles] = useState<Record<string, UserProfileMeta>>({});
  const [loading, setLoading] = useState<boolean>(false);
  const [relayVersion, setRelayVersion] = useState(0);

  const latestCreatedAtRef = useRef<number>(0);

  useEffect(() => {
    const handleRelaysUpdated = () => setRelayVersion((v) => v + 1);
    window.addEventListener('hinotr:relays-updated', handleRelaysUpdated);
    return () => window.removeEventListener('hinotr:relays-updated', handleRelaysUpdated);
  }, []);

  useEffect(() => {
    if (!pubkey) {
      latestCreatedAtRef.current = 0;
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
        const parsed = JSON.parse(saved) as NostrEvent[];
        if (Array.isArray(parsed) && parsed.length > 0 && isMounted) {
          setRawEvents(parsed);
          const maxTs = parsed.reduce((acc, ev) => Math.max(acc, ev.created_at || 0), 0);
          latestCreatedAtRef.current = maxTs;
        }
      }
    } catch {}

    const readRelays = getReadRelays();
    const relayTargets = Array.from(
      new Set([...readRelays, ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
    );

    setLoading(true);

    const requestedTargetIds = new Set<string>();
    const requestedProfilePubkeys = new Set<string>();
    const metaTimers: Array<ReturnType<typeof setTimeout>> = [];
    const metaCleanups: Array<() => void> = [];

    const ensureMeta = (event: NostrEvent) => {
      const targetId = getTargetEventId(event);
      if (targetId && !requestedTargetIds.has(targetId)) {
        requestedTargetIds.add(targetId);
        const stopTarget = subscribeFilterSafe(
          relayTargets,
          { ids: [targetId], limit: 1 } as Filter,
          (target) => {
            if (!isMounted) return;
            setTargetEvents((prev) => (prev[targetId] ? prev : { ...prev, [targetId]: target }));
          },
          () => stopTarget()
        );
        metaCleanups.push(stopTarget);
        metaTimers.push(setTimeout(stopTarget, 5000));
      }

      if (!requestedProfilePubkeys.has(event.pubkey)) {
        requestedProfilePubkeys.add(event.pubkey);
        const stopProfile = subscribeFilterSafe(
          relayTargets,
          { kinds: [0], authors: [event.pubkey], limit: 1 } as Filter,
          (profileEvent) => {
            if (!isMounted) return;
            try {
              const parsedProfile = JSON.parse(profileEvent.content) as UserProfileMeta;
              setProfiles((prev) =>
                prev[event.pubkey] ? prev : { ...prev, [event.pubkey]: parsedProfile }
              );
            } catch {}
          },
          () => stopProfile()
        );
        metaCleanups.push(stopProfile);
        metaTimers.push(setTimeout(stopProfile, 5000));
      }
    };

    const handleEvent = (event: NostrEvent) => {
      if (!isMounted || !event?.id || !event?.pubkey || event.pubkey === pubkey) return;
      ensureMeta(event);

      if ((event.created_at || 0) > latestCreatedAtRef.current) {
        latestCreatedAtRef.current = event.created_at;
      }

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

    try {
      const saved = localStorage.getItem(cacheKey);
      if (saved) {
        const cached = JSON.parse(saved) as NostrEvent[];
        for (const ev of cached.slice(0, 25)) {
          ensureMeta(ev);
        }
      }
    } catch {}

    const startSubscriptions = (sinceTs?: number) => {
      const pFilter: Filter = {
        '#p': [pubkey],
        kinds: [1, 6, 7, 1111],
        ...(sinceTs && sinceTs > 0 ? { since: sinceTs } : { limit: 50 }),
      };

      const upperPFilter: Filter = {
        '#P': [pubkey],
        kinds: [1111],
        ...(sinceTs && sinceTs > 0 ? { since: sinceTs } : { limit: 30 }),
      };

      const stopP = subscribeFilterSafe(relayTargets, pFilter, handleEvent, () => {
        if (isMounted) setLoading(false);
      });
      const stopUpperP = subscribeFilterSafe(relayTargets, upperPFilter, handleEvent);

      return () => {
        stopP();
        stopUpperP();
      };
    };

    let stopCurrentSubs = startSubscriptions();

    const loadingTimer = setTimeout(() => {
      if (isMounted) setLoading(false);
    }, 3500);

    const watchTimer = setInterval(() => {
      if (!isMounted) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      stopCurrentSubs();
      const since =
        latestCreatedAtRef.current > 0
          ? Math.max(0, latestCreatedAtRef.current - 5)
          : undefined;
      stopCurrentSubs = startSubscriptions(since);
    }, REALTIME_WATCH_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (!isMounted || document.visibilityState !== 'visible') return;
      stopCurrentSubs();
      const since =
        latestCreatedAtRef.current > 0
          ? Math.max(0, latestCreatedAtRef.current - 10)
          : undefined;
      stopCurrentSubs = startSubscriptions(since);
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      isMounted = false;
      clearTimeout(loadingTimer);
      clearInterval(watchTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      for (const t of metaTimers) clearTimeout(t);
      for (const fn of metaCleanups) fn();
      stopCurrentSubs();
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
