import { useState, useEffect, useRef, useCallback } from 'react';
import type { AppMode, TimelinePost, NostrEvent } from '../types/nostr';
import { DEFAULT_RELAYS, pool, parseNip65Relays } from '../lib/nostr';

export interface UserProfile {
  name?: string;
  display_name?: string;
  picture?: string;
  about?: string;
  nip05?: string;
}

const STORAGE_KEY_POSTS_PHANTOM = 'hinotr_posts_phantom';
const STORAGE_KEY_POSTS_HINOTORI = 'hinotr_posts_hinotori';
const STORAGE_KEY_PROFILE = 'hinotr_user_profile';
const STORAGE_KEY_FOLLOWS = 'hinotr_user_follows';
const STORAGE_KEY_RELAYS = 'hinotr_user_relays';

const QUERY_TIMEOUT_MS = 1500;
const TAB_RETURN_COOLDOWN_MS = 3000;

async function queryWithTimeout<T>(
  relayList: string[],
  filter: Record<string, unknown>,
  timeoutMs: number = QUERY_TIMEOUT_MS
): Promise<T[]> {
  return new Promise<T[]>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve([]);
      }
    }, timeoutMs);

    pool
      .querySync(relayList, filter as any)
      .then((res) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve((res as unknown as T[]) || []);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve([]);
        }
      });
  });
}

export function useNostrTimeline(
  pubkey: string | null,
  mode: AppMode,
  isAtTop: boolean = true
) {
  const [phantomPosts, setPhantomPosts] = useState<TimelinePost[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_POSTS_PHANTOM);
      if (!saved) return [];
      const parsed = JSON.parse(saved) as TimelinePost[];
      const now = Math.floor(Date.now() / 1000);
      return parsed.filter((p) => now - p.created_at < 600);
    } catch {
      return [];
    }
  });

  const [hinotoriPosts, setHinotoriPosts] = useState<TimelinePost[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_POSTS_HINOTORI);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [pendingPosts, setPendingPosts] = useState<TimelinePost[]>([]);
  const [relays, setRelays] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_RELAYS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return DEFAULT_RELAYS;
  });

  const [userProfile, setUserProfile] = useState<UserProfile | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_PROFILE);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const phantomPostsRef = useRef<TimelinePost[]>(phantomPosts);
  phantomPostsRef.current = phantomPosts;

  const pendingPostsRef = useRef<TimelinePost[]>(pendingPosts);
  pendingPostsRef.current = pendingPosts;

  const isAtTopRef = useRef<boolean>(isAtTop);
  isAtTopRef.current = isAtTop;

  const allowedAuthorsRef = useRef<Set<string>>(new Set(pubkey ? [pubkey] : []));
  const lastFetchAtRef = useRef<number>(0);

  const loadNewPosts = useCallback(() => {
    const currentPending = pendingPostsRef.current;
    if (currentPending.length === 0) return;

    setPhantomPosts((prev) => {
      const prevIds = new Set(prev.map((p) => p.id));
      const uniquePending = currentPending.filter((p) => !prevIds.has(p.id));
      const updated = [...uniquePending, ...prev].sort(
        (a, b) => b.created_at - a.created_at
      ) as TimelinePost[];
      try {
        localStorage.setItem(STORAGE_KEY_POSTS_PHANTOM, JSON.stringify(updated));
      } catch {}
      return updated;
    });

    setPendingPosts([]);
  }, []);

  useEffect(() => {
    if (!pubkey) {
      setUserProfile(null);
      setPendingPosts([]);
      allowedAuthorsRef.current = new Set();
      return;
    }

    let isMounted = true;
    let activeRelays: string[] = relays.length > 0 ? relays : DEFAULT_RELAYS;
    let intervalId: ReturnType<typeof setInterval> | undefined;
    let isPolling = false;

    const loadCachedFollows = (): string[] => {
      try {
        const saved = localStorage.getItem(`${STORAGE_KEY_FOLLOWS}_${pubkey}`);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) return parsed;
        }
      } catch {}
      return [];
    };

    const initialCachedFollows = loadCachedFollows();
    allowedAuthorsRef.current = new Set([pubkey, ...initialCachedFollows]);

    const fetchTimelineOnce = async (isTabReturn: boolean = false) => {
      if (!isMounted) return;
      if (isTabReturn && Date.now() - lastFetchAtRef.current < TAB_RETURN_COOLDOWN_MS) {
        return;
      }
      lastFetchAtRef.current = Date.now();

      try {
        const cachedFollows = loadCachedFollows();
        const initialAuthors = Array.from(new Set([pubkey, ...cachedFollows]));
        allowedAuthorsRef.current = new Set(initialAuthors);

        const [relayListEvents, profileEvents, contactEvents] = await Promise.all([
          queryWithTimeout<NostrEvent>(DEFAULT_RELAYS, {
            kinds: [10002],
            authors: [pubkey],
            limit: 1,
          }),
          queryWithTimeout<NostrEvent>(activeRelays, {
            kinds: [0],
            authors: [pubkey],
            limit: 1,
          }),
          queryWithTimeout<NostrEvent>(activeRelays, {
            kinds: [3],
            authors: [pubkey],
            limit: 1,
          }),
        ]);

        if (!isMounted) return;

        let userRelays = activeRelays;
        if (relayListEvents.length > 0) {
          const parsed = parseNip65Relays(relayListEvents[0]);
          if (parsed.length > 0) {
            userRelays = Array.from(new Set([...parsed, ...DEFAULT_RELAYS])).slice(0, 6);
            activeRelays = userRelays;
            setRelays(userRelays);
            try {
              localStorage.setItem(STORAGE_KEY_RELAYS, JSON.stringify(userRelays));
            } catch {}
          }
        }

        if (profileEvents.length > 0) {
          try {
            const parsedProfile = JSON.parse(profileEvents[0].content);
            setUserProfile(parsedProfile);
            localStorage.setItem(STORAGE_KEY_PROFILE, JSON.stringify(parsedProfile));
          } catch {}
        }

        const follows: string[] = [];
        if (contactEvents.length > 0) {
          for (const tag of contactEvents[0].tags) {
            if (tag[0] === 'p' && tag[1]) {
              follows.push(tag[1]);
            }
          }
          try {
            localStorage.setItem(`${STORAGE_KEY_FOLLOWS}_${pubkey}`, JSON.stringify(follows));
          } catch {}
        }

        const targetAuthors =
          follows.length > 0
            ? Array.from(new Set([pubkey, ...follows]))
            : initialAuthors;

        allowedAuthorsRef.current = new Set(targetAuthors);

        const now = Math.floor(Date.now() / 1000);

        if (mode === 'PHANTOM') {
          const rawPosts = await queryWithTimeout<NostrEvent>(userRelays, {
            kinds: [1],
            since: now - 600,
            limit: 50,
            authors: targetAuthors,
          });

          if (!isMounted) return;

          const validPosts = rawPosts
            .filter(
              (p) =>
                now - p.created_at < 600 &&
                allowedAuthorsRef.current.has(p.pubkey)
            )
            .map((p) => ({ ...p, reactions: [] }))
            .sort((a, b) => b.created_at - a.created_at) as TimelinePost[];

          setPhantomPosts((prev) => {
            const existingIds = new Set(prev.map((p) => p.id));
            const newItems = validPosts.filter((p) => !existingIds.has(p.id));
            const merged = [...newItems, ...prev]
              .filter(
                (p) =>
                  now - p.created_at < 600 &&
                  allowedAuthorsRef.current.has(p.pubkey)
              )
              .sort((a, b) => b.created_at - a.created_at);
            try {
              localStorage.setItem(STORAGE_KEY_POSTS_PHANTOM, JSON.stringify(merged));
            } catch {}
            return merged;
          });
        } else {
          // HINOTORIモード：ちょうど1年前（365日前）から6時間分の投稿を取得
          const oneYearAgo = now - 365 * 86400;
          const sixHoursSeconds = 6 * 3600;
          const sinceTime = oneYearAgo - sixHoursSeconds;
          const untilTime = oneYearAgo;

          const rawPosts = await queryWithTimeout<NostrEvent>(userRelays, {
            kinds: [1],
            since: sinceTime,
            until: untilTime,
            limit: 100,
            authors: targetAuthors,
          });

          if (!isMounted) return;

          const formatted = rawPosts
            .filter(
              (p) =>
                p.created_at >= sinceTime &&
                p.created_at <= untilTime &&
                allowedAuthorsRef.current.has(p.pubkey)
            )
            .map((p) => ({ ...p, reactions: [] }))
            .sort((a, b) => b.created_at - a.created_at) as TimelinePost[];

          setHinotoriPosts(formatted);
          try {
            localStorage.setItem(STORAGE_KEY_POSTS_HINOTORI, JSON.stringify(formatted));
          } catch {}
        }
      } catch (err) {
        console.error('タイムライン取得エラー:', err);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchTimelineOnce(true);
      }
    };

    fetchTimelineOnce(false);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    if (mode === 'PHANTOM') {
      intervalId = setInterval(async () => {
        if (!isMounted || document.visibilityState !== 'visible' || isPolling) return;
        isPolling = true;

        try {
          const targetAuthors = Array.from(allowedAuthorsRef.current);
          if (targetAuthors.length === 0) return;

          const latestQueryTime = Math.floor(Date.now() / 1000) - 600;
          const newRawPosts = await queryWithTimeout<NostrEvent>(activeRelays, {
            kinds: [1],
            since: latestQueryTime,
            limit: 30,
            authors: targetAuthors,
          });

          if (!isMounted || newRawPosts.length === 0) return;

          const existingIds = new Set([
            ...phantomPostsRef.current.map((p) => p.id),
            ...pendingPostsRef.current.map((p) => p.id),
          ]);

          const brandNew = newRawPosts.filter(
            (p) => !existingIds.has(p.id) && allowedAuthorsRef.current.has(p.pubkey)
          );
          if (brandNew.length === 0) return;

          const currentTime = Math.floor(Date.now() / 1000);
          const validNew = brandNew.filter((p) => currentTime - p.created_at < 600);

          if (validNew.length > 0) {
            const formatted = validNew.map((p) => ({
              ...p,
              reactions: [],
            })) as TimelinePost[];

            if (isAtTopRef.current) {
              setPhantomPosts((prev) => {
                const prevIds = new Set(prev.map((p) => p.id));
                const uniqueNew = formatted.filter((p) => !prevIds.has(p.id));
                if (uniqueNew.length === 0) return prev;
                const updated = [...uniqueNew, ...prev]
                  .filter((p) => allowedAuthorsRef.current.has(p.pubkey))
                  .sort((a, b) => b.created_at - a.created_at);
                try {
                  localStorage.setItem(STORAGE_KEY_POSTS_PHANTOM, JSON.stringify(updated));
                } catch {}
                return updated;
              });
            } else {
              setPendingPosts((prev) => {
                const prevIds = new Set(prev.map((p) => p.id));
                const uniqueNew = formatted.filter((p) => !prevIds.has(p.id));
                if (uniqueNew.length === 0) return prev;
                return [...uniqueNew, ...prev]
                  .filter((p) => allowedAuthorsRef.current.has(p.pubkey))
                  .sort((a, b) => b.created_at - a.created_at);
              });
            }
          }
        } catch (err) {
          console.error('バックグラウンド更新エラー:', err);
        } finally {
          isPolling = false;
        }
      }, 1000);
    }

    return () => {
      isMounted = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (intervalId) clearInterval(intervalId);
      pool.close(activeRelays);
    };
  }, [pubkey, mode]);

  const posts = mode === 'PHANTOM' ? phantomPosts : hinotoriPosts;

  return {
    posts,
    pendingPosts: mode === 'PHANTOM' ? pendingPosts : [],
    loadNewPosts,
    relays,
    userProfile,
  };
}
