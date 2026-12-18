import { useState, useEffect, useMemo, useRef } from 'react';
import type { Event as NostrEvent, Filter } from 'nostr-tools';
import { DEFAULT_RELAYS, getReadRelays, normalizeRelayUrl, pool } from '../lib/nostr';
import {
  extractBadgeCoordinateFromEvent,
  fetchBadgeDefinitionsByCoordinates,
  type BadgeDefinition,
} from '../lib/badges';
import { parseZapReceiptEvent, type ZapHistoryEntry } from '../lib/zapHistory';

export interface UserProfileMeta {
  name?: string;
  display_name?: string;
  picture?: string;
}

export interface ZapNotificationInfo {
  senderPubkey: string;
  amountSats: number;
  comment?: string;
  targetEventId?: string;
}

export interface NotificationItem extends NostrEvent {
  targetEvent?: NostrEvent;
  userProfile?: UserProfileMeta;
  badgeInfo?: BadgeDefinition;
  badgeCoordinate?: string;
  zapInfo?: ZapNotificationInfo;
}

const STORAGE_KEY_NOTIFICATIONS = 'hinotr_notifications_v1';
const REALTIME_WATCH_INTERVAL_MS = 1000;

function parseZapReceiptForNotification(event: NostrEvent): ZapHistoryEntry | null {
  if (event.kind !== 9735) return null;

  const parsed = parseZapReceiptEvent(event);
  if (parsed) return parsed;

  // プロフィール宛てなど `e` タグがない kind:9735 にも対応
  const bolt11Tag = event.tags.find((t) => t[0] === 'bolt11' && t[1]);
  const descTag = event.tags.find((t) => t[0] === 'description' && t[1]);
  const pTag = event.tags.find((t) => t[0] === 'p' && t[1]);

  let senderPubkey = pTag?.[1] || event.pubkey;
  let comment = '';
  let amountSats = 0;

  if (descTag?.[1]) {
    try {
      const zapRequest = JSON.parse(descTag[1]) as {
        pubkey?: string;
        content?: string;
        tags?: string[][];
      };
      if (zapRequest.pubkey) senderPubkey = zapRequest.pubkey;
      if (typeof zapRequest.content === 'string') comment = zapRequest.content.trim();

      const amountTag = zapRequest.tags?.find((t) => t[0] === 'amount' && t[1]);
      if (amountTag?.[1]) {
        const msats = Number(amountTag[1]);
        if (Number.isFinite(msats) && msats > 0) {
          amountSats = Math.round(msats / 1000);
        }
      }
    } catch {}
  }

  if (amountSats <= 0 && bolt11Tag?.[1]) {
    const match = bolt11Tag[1].toLowerCase().match(/^ln(?:bc|tb|tbs|bcrt)(\d+)([munp])?/);
    if (match) {
      const num = Number(match[1]);
      if (Number.isFinite(num) && num > 0) {
        const unit = match[2];
        if (!unit) amountSats = num * 100_000_000;
        else if (unit === 'm') amountSats = Math.round(num * 100_000);
        else if (unit === 'u') amountSats = Math.round(num * 100);
        else if (unit === 'n') amountSats = Math.round(num * 0.1);
        else if (unit === 'p') amountSats = Math.round(num * 0.0001);
      }
    }
  }

  const eTag = event.tags.find((t) => t[0] === 'e' && t[1]);
  return {
    id: event.id,
    targetEventId: eTag?.[1] || '',
    senderPubkey,
    amountSats,
    createdAt: event.created_at,
    comment: comment || undefined,
    source: 'relay',
  };
}

function getTargetEventId(event: NostrEvent): string | undefined {
  if (event.kind === 9735) {
    const zap = parseZapReceiptForNotification(event);
    if (zap?.targetEventId) return zap.targetEventId;
  }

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

function getActorPubkey(event: NostrEvent): string {
  if (event.kind === 9735) {
    const zap = parseZapReceiptForNotification(event);
    if (zap?.senderPubkey) return zap.senderPubkey;
  }
  return event.pubkey;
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
  const [badgeDefs, setBadgeDefs] = useState<Record<string, BadgeDefinition>>({});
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
      setBadgeDefs({});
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
    const requestedBadgeCoords = new Set<string>();
    const metaTimers: Array<ReturnType<typeof setTimeout>> = [];
    const metaCleanups: Array<() => void> = [];

    const ensureBadgeMeta = (event: NostrEvent) => {
      if (event.kind !== 8) return;
      const coord = extractBadgeCoordinateFromEvent(event);
      if (!coord || requestedBadgeCoords.has(coord)) return;
      requestedBadgeCoords.add(coord);

      fetchBadgeDefinitionsByCoordinates([coord], relayTargets).then((defs) => {
        if (!isMounted || !defs[coord]) return;
        setBadgeDefs((prev) => ({ ...prev, [coord]: defs[coord] }));
      });
    };

    const ensureMeta = (event: NostrEvent) => {
      ensureBadgeMeta(event);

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

      const actorPubkey = getActorPubkey(event);
      if (actorPubkey && !requestedProfilePubkeys.has(actorPubkey)) {
        requestedProfilePubkeys.add(actorPubkey);
        const stopProfile = subscribeFilterSafe(
          relayTargets,
          { kinds: [0], authors: [actorPubkey], limit: 1 } as Filter,
          (profileEvent) => {
            if (!isMounted) return;
            try {
              const parsedProfile = JSON.parse(profileEvent.content) as UserProfileMeta;
              setProfiles((prev) =>
                prev[actorPubkey] ? prev : { ...prev, [actorPubkey]: parsedProfile }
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
      if (!isMounted || !event?.id || !event?.pubkey) return;
      if (event.kind !== 9735 && event.pubkey === pubkey) return;

      const actorPubkey = getActorPubkey(event);
      if (event.kind === 9735 && actorPubkey === pubkey) return;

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
        kinds: [1, 6, 7, 8, 1111, 9735],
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
        const actorPubkey = getActorPubkey(event);
        const badgeCoord =
          event.kind === 8 ? extractBadgeCoordinateFromEvent(event) || undefined : undefined;
        const parsedFromCoord = (() => {
          if (!badgeCoord) return undefined;
          const parts = badgeCoord.split(':');
          if (parts.length < 3) return undefined;
          return {
            coordinate: badgeCoord,
            issuerPubkey: parts[1],
            dTag: parts.slice(2).join(':'),
            name: parts.slice(2).join(':'),
          };
        })();

        const zapParsed =
          event.kind === 9735 ? parseZapReceiptForNotification(event) : null;

        return {
          ...event,
          targetEvent: targetId ? targetEvents[targetId] : undefined,
          userProfile: profiles[actorPubkey],
          badgeCoordinate: badgeCoord,
          badgeInfo: badgeCoord ? badgeDefs[badgeCoord] || parsedFromCoord : undefined,
          zapInfo: zapParsed
            ? {
                senderPubkey: zapParsed.senderPubkey,
                amountSats: zapParsed.amountSats,
                comment: zapParsed.comment,
                targetEventId: zapParsed.targetEventId || undefined,
              }
            : undefined,
        };
      })
      .sort((a, b) => b.created_at - a.created_at);
  }, [rawEvents, targetEvents, profiles, badgeDefs]);

  return { notifications, loading };
}
