import { useState, useEffect, useRef, useCallback } from 'react';
import { SimplePool, type Event as NostrEvent } from 'nostr-tools';
import type { AppMode, TimelinePost, UserProfile } from '../types/nostr';
import { getUserRelays, getFollowList, DEFAULT_RELAYS } from '../lib/nostr';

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
    const pool = new SimplePool();
    let intervalId: ReturnType<typeof setInterval> | undefined;
    let isPolling = false;

    const init = async () => {
      try {
        const userRelays = await getUserRelays(pubkey);
        if (!isMounted) return;
        setRelays(userRelays);

        // プロフィール取得
        const profileEvents = (await pool.querySync(userRelays, {
          kinds: [0],
          authors: [pubkey],
          limit: 1,
        } as any)) as NostrEvent[];

        if (isMounted && profileEvents.length > 0) {
          try {
            const parsed = JSON.parse(profileEvents[0].content);
            setUserProfile(parsed);
            localStorage.setItem(STORAGE_KEY_PROFILE, JSON.stringify(parsed));
          } catch {}
        }

        // フォローリスト取得
        const follows = await getFollowList(pubkey, userRelays);
        if (!isMounted) return;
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
          // HINOTORIモード（過去24時間〜10分前の投稿）
          const rawPosts = (await pool.querySync(userRelays, {
            kinds: [1],
            since: now - 86400,
            until: now - 600,
            limit: 100,
            authors: targetAuthors,
          } as any)) as NostrEvent[];

          if (!isMounted) return;

          const formatted = rawPosts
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
      pool.close(relays);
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
