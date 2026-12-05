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

function subscribeSingleFilter(
  pool: SimplePool,
  relays: string[],
  filter: Filter,
  onEvent: (ev: NostrEvent) => void,
  onEose?: () => void
): () => void {
  let sub: any = null;
  try {
    sub = pool.subscribeMany(relays, [filter] as any, {
      onevent: onEvent,
      oneose: onEose,
    });
  } catch {
    try {
      sub = pool.subscribeMany(relays, filter as any, {
        onevent: onEvent,
        oneose: onEose,
      });
    } catch (err) {
      console.warn('[notifications] subscribeMany failed:', err);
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
        const stopTargetSub = subscribeSingleFilter(
          pool,
          relayTargets,
          { ids: [targetEventId], limit: 1 } as Filter,
          (target) => {
            if (target && isMounted) {
              setTargetEvents((prev) => ({ ...prev, [targetEventId]: target }));
            }
          },
          () => stopTargetSub()
        );
        setTimeout(stopTargetSub, 3000);
      }

      if (!fetchedProfilePubkeys.has(event.pubkey)) {
        fetchedProfilePubkeys.add(event.pubkey);
        const stopProfileSub = subscribeSingleFilter(
          pool,
          relayTargets,
          { kinds: [0], authors: [event.pubkey], limit: 1 } as Filter,
          (profileEvent) => {
            if (profileEvent && isMounted) {
              try {
                const profile: UserProfileMeta = JSON.parse(profileEvent.content);
                setProfiles((prev) => ({ ...prev, [event.pubkey]: profile }));
              } catch {}
            }
          },
          () => stopProfileSub()
        );
        setTimeout(stopProfileSub, 3000);
      }
    };

    const addEvent = (event: NostrEvent) => {
      if (!isMounted || !event || !event.id || !event.pubkey || event.pubkey === pubkey) {
        return;
      }

      fetchMetaForEvent(event);

      setRawEvents((prev) => {
        if (prev.some((item) => item.id === event.id)) return prev;
        const merged = [event, ...prev]
          .sort((a, b) => b.created_at - a.created_at)
          .slice(0, 80);

        try {
          localStorage.setItem(`${STORAGE_KEY_NOTIFICATIONS}_${pubkey}`, JSON.stringify(merged));
        } catch {}
        return merged;
      });
    };

    // 既存キャッシュ分のメタデータ補完
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_NOTIFICATIONS}_${pubkey}`);
      if (saved) {
        const cachedList = JSON.parse(saved) as NostrEvent[];
        for (const ev of cachedList.slice(0, 25)) {
          fetchMetaForEvent(ev);
        }
      }
    } catch {}

    let eoseCount = 0;
    const markEose = () => {
      eoseCount += 1;
      if (eoseCount >= 1 && isMounted) {
        setLoading(false);
      }
    };

    const stopPSub = subscribeSingleFilter(
      pool,
      relayTargets,
      {
        '#p': [pubkey],
        kinds: [1, 6, 7, 1111],
        limit: 50,
      } as Filter,
      addEvent,
      markEose
    );

    const stopUpperPSub = subscribeSingleFilter(
      pool,
      relayTargets,
      {
        '#P': [pubkey],
        kinds: [1111],
        limit: 30,
      } as Filter,
      addEvent,
      markEose
    );

    const fallbackTimer = setTimeout(() => {
      if (isMounted) setLoading(false);
    }, 3500);

    return () => {
      isMounted = false;
      clearTimeout(fallbackTimer);
      stopPSub();
      stopUpperPSub();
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
