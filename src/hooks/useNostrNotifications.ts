import { useState, useEffect, useMemo } from 'react';
import type { Event as NostrEvent, Filter } from 'nostr-tools';
import { SimplePool } from 'nostr-tools';
import { DEFAULT_RELAYS, getReadRelays } from '../lib/nostr';

export interface UserProfileMeta {
  name?: string;
  display_name?: string;
  picture?: string;
}

export interface NotificationItem extends NostrEvent {
  targetEvent?: NostrEvent;
  userProfile?: UserProfileMeta;
}

// 確実に対象の投稿ID（eタグ / NIP-22のEタグ）を抽出するヘルパー関数
function getTargetEventId(event: NostrEvent): string | undefined {
  const eTags = event.tags.filter((tag) => tag[0] === 'e' && tag[1]);
  if (eTags.length > 0) {
    const replyTag = eTags.find((tag) => tag[3] === 'reply');
    if (replyTag) return replyTag[1];
    const targetTag = eTags[eTags.length - 1];
    return targetTag ? targetTag[1] : undefined;
  }

  // NIP-22 (kind: 1111) でルート投稿のみ指している場合の大文字 E タグ
  const upperETags = event.tags.filter((tag) => tag[0] === 'E' && tag[1]);
  if (upperETags.length > 0) {
    const targetTag = upperETags[upperETags.length - 1];
    return targetTag ? targetTag[1] : undefined;
  }

  return undefined;
}

export function useNostrNotifications(pubkey: string | null) {
  const [rawEvents, setRawEvents] = useState<NostrEvent[]>([]);
  const [targetEvents, setTargetEvents] = useState<Record<string, NostrEvent>>({});
  const [profiles, setProfiles] = useState<Record<string, UserProfileMeta>>({});
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    if (!pubkey) {
      setRawEvents([]);
      return;
    }

    const activeRelays = getReadRelays();
    const relayTargets = activeRelays.length > 0 ? activeRelays : DEFAULT_RELAYS;
    const pool = new SimplePool();
    setLoading(true);

    const fetchedTargetIds = new Set<string>();
    const fetchedProfilePubkeys = new Set<string>();

    const filters: Filter[] = [
      {
        '#p': [pubkey],
        kinds: [1, 6, 7, 1111],
        limit: 50,
      },
      {
        '#P': [pubkey],
        kinds: [1111],
        limit: 30,
      },
    ];

    const sub = pool.subscribeMany(
      relayTargets,
      filters as any,
      {
        onevent(event: NostrEvent) {
          if (event.pubkey === pubkey) return;

          setRawEvents((prev) => {
            if (prev.some((n) => n.id === event.id)) return prev;
            return [event, ...prev];
          });

          // ターゲット投稿の取得
          const targetEventId = getTargetEventId(event);
          if (targetEventId && !fetchedTargetIds.has(targetEventId)) {
            fetchedTargetIds.add(targetEventId);
            pool.get(relayTargets, { ids: [targetEventId] }).then((target) => {
              if (target) {
                setTargetEvents((prev) => ({ ...prev, [targetEventId]: target }));
              }
            }).catch(() => {});
          }

          // 送信者プロフィールの取得
          if (!fetchedProfilePubkeys.has(event.pubkey)) {
            fetchedProfilePubkeys.add(event.pubkey);
            pool.get(relayTargets, { kinds: [0], authors: [event.pubkey] }).then((profileEvent) => {
              if (profileEvent) {
                try {
                  const profile: UserProfileMeta = JSON.parse(profileEvent.content);
                  setProfiles((prev) => ({ ...prev, [event.pubkey]: profile }));
                } catch {}
              }
            }).catch(() => {});
          }
        },
        oneose() {
          setLoading(false);
        },
      }
    );

    const fallbackTimer = setTimeout(() => {
      setLoading(false);
    }, 3000);

    return () => {
      clearTimeout(fallbackTimer);
      sub.close();
      pool.close(relayTargets);
    };
  }, [pubkey]);

  // グループ化を行わず、受信した通知イベントを個別にリスト化して新しい順にソートする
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
