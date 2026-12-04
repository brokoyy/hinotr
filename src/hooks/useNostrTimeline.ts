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

export function useNostrTimeline(
  pubkey: string | null,
  mode: AppMode,
  isAtTop: boolean = true
) {
  const [phantomPosts, setPhantomPosts] = useState<TimelinePost[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_POSTS_PHANTOM);
      return saved ? JSON.parse(saved) : [];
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
  const [relays, setRelays] = useState<string[]>(DEFAULT_RELAYS);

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
      return;
    }

    let isMounted = true;
    let activeRelays: string[] = DEFAULT_RELAYS;
    let intervalId: ReturnType<typeof setInterval> | undefined;
    let isPolling = false;

    const init = async () => {
      try {
        // Kind 10002 からユーザーのリレーを取得（なければ DEFAULT_RELAYS）
        const relayListEvents = (await pool.querySync(DEFAULT_RELAYS, {
          kinds: [10002],
          authors: [pubkey],
          limit: 1,
        } as any)) as NostrEvent[];

        if (!isMounted) return;

        let userRelays = DEFAULT_RELAYS;
        if (relayListEvents.length > 0) {
          const parsed = parseNip65Relays(relayListEvents[0]);
          if (parsed.length > 0) {
            userRelays = Array.from(new Set([...parsed, ...DEFAULT_RELAYS]));
          }
        }
        activeRelays = userRelays;
        setRelays(userRelays);

        // Kind 0 からプロフィール取得
        const profileEvents = (await pool.querySync(userRelays, {
          kinds: [0],
          authors: [pubkey],
          limit: 1,
        } as any)) as NostrEvent[];

        if (isMounted && profileEvents.length > 0) {
          try {
            const parsedProfile = JSON.parse(profileEvents[0].content);
            setUserProfile(parsedProfile);
            localStorage.setItem(STORAGE_KEY_PROFILE, JSON.stringify(parsedProfile));
          } catch {}
        }

        // Kind 3 からフォローリスト取得
        const contactEvents = (await pool.querySync(userRelays, {
          kinds: [3],
          authors: [pubkey],
          limit: 1,
        } as any)) as NostrEvent[];

        if (!isMounted) return;

        const follows: string[] = [];
        if (contactEvents.length > 0) {
          for (const tag of contactEvents[0].tags) {
            if (tag[0] === 'p' && tag[1]) {
              follows.push(tag[1]);
            }
          }
        }
        const targetAuthors = Array.from(new Set([pubkey, ...follows]));

        const now = Math.floor(Date.now() / 1000);

        if (mode === 'PHANTOM') {
          // 直近10分以内の投稿を取得
          const rawPosts = (await pool.querySync(userRelays, {
            kinds: [1],
            since: now - 600,
            limit: 50,
            authors: targetAuthors,
          } as any)) as NostrEvent[];

          if (!isMounted) return;

          const validPosts = rawPosts
            .filter((p) => now - p.created_at < 600)
            .map((p) => ({ ...p, reactions: [] }))
            .sort((a, b) => b.created_at - a.created_at) as TimelinePost[];

          setPhantomPosts((prev) => {
            const existingIds = new Set(prev.map((p) => p.id));
            const newItems = validPosts.filter((p) => !existingIds.has(p.id));
            const merged = [...newItems, ...prev]
              .filter((p) => now - p.created_at < 600)
              .sort((a, b) => b.created_at - a.created_at);
            try {
              localStorage.setItem(STORAGE_KEY_POSTS_PHANTOM, JSON.stringify(merged));
            } catch {}
            return merged;
          });

          // 1秒ごとのリアルタイムポーリング
          intervalId = setInterval(async () => {
            if (!isMounted || document.visibilityState !== 'visible' || isPolling) return;
            isPolling = true;

            try {
              const latestQueryTime = Math.floor(Date.now() / 1000) - 600;
              const newRawPosts = (await pool.querySync(userRelays, {
                kinds: [1],
                since: latestQueryTime,
                limit: 30,
                authors: targetAuthors,
              } as any)) as NostrEvent[];

              if (!isMounted || newRawPosts.length === 0) return;

              const existingIds = new Set([
                ...phantomPostsRef.current.map((p) => p.id),
                ...pendingPostsRef.current.map((p) => p.id),
              ]);

              const brandNew = newRawPosts.filter((p) => !existingIds.has(p.id));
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
                    const updated = [...uniqueNew, ...prev].sort(
                      (a, b) => b.created_at - a.created_at
                    );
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
                    return [...uniqueNew, ...prev].sort(
                      (a, b) => b.created_at - a.created_at
                    );
                  });
                }
              }
            } catch (err) {
              console.error('バックグラウンド更新エラー:', err);
            } finally {
              isPolling = false;
            }
          }, 1000);
        } else {
          // HINOTORIモード：ちょうど1年前（365日前）から6時間分の投稿を取得
          const oneYearAgo = now - 365 * 86400;
          const sixHoursSeconds = 6 * 3600;
          const sinceTime = oneYearAgo - sixHoursSeconds;
          const untilTime = oneYearAgo;

          const rawPosts = (await pool.querySync(userRelays, {
            kinds: [1],
            since: sinceTime,
            until: untilTime,
            limit: 100,
            authors: targetAuthors,
          } as any)) as NostrEvent[];

          if (!isMounted) return;

          const formatted = rawPosts
            .filter((p) => p.created_at >= sinceTime && p.created_at <= untilTime)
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

    init();

    return () => {
      isMounted = false;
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
