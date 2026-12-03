import { useState, useEffect, useRef } from 'react';
import type { NostrEvent, AppMode, TimelinePost } from '../types/nostr';
import { pool, DEFAULT_RELAYS } from '../lib/nostr';

export interface UserProfile {
  picture?: string;
  name?: string;
}

const STORAGE_KEY_RELAYS = 'hinotr_relays';
const STORAGE_KEY_POSTS_PHANTOM = 'hinotr_cached_posts_phantom';
const STORAGE_KEY_POSTS_HINOTORI = 'hinotr_cached_posts_hinotori';

export function useNostrTimeline(
  pubkey: string | null,
  mode: AppMode,
  isAtTop: boolean = true
) {
  // モードごとに独立したキャッシュを持つ
  const [phantomPosts, setPhantomPosts] = useState<TimelinePost[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_POSTS_PHANTOM);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  });

  const [hinotoriPosts, setHinotoriPosts] = useState<TimelinePost[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_POSTS_HINOTORI);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  });

  // 現在のモードに応じたpostsを返す
  const posts = mode === 'PHANTOM' ? phantomPosts : hinotoriPosts;

  const [pendingPosts, setPendingPosts] = useState<TimelinePost[]>([]);
  const [follows, setFollows] = useState<string[]>([]);

  const [relays] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_RELAYS);
      if (saved) {
        const parsedRelays = JSON.parse(saved);
        if (Array.isArray(parsedRelays) && parsedRelays.length > 0) return parsedRelays;
      }
    } catch (e) {}
    return DEFAULT_RELAYS;
  });

  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [, setLoading] = useState<boolean>(false);

  // 最後にフェッチした際の targetAuthors を保持（変更時に再フェッチさせるため）
  const lastFetchedAuthorsRef = useRef<string>('');

  // ポーリングや非同期処理で最新の状態を参照するためのRef
  const phantomPostsRef = useRef(phantomPosts);
  phantomPostsRef.current = phantomPosts;
  const pendingPostsRef = useRef(pendingPosts);
  pendingPostsRef.current = pendingPosts;
  const isAtTopRef = useRef(isAtTop);
  isAtTopRef.current = isAtTop;

  // 1. ユーザープロフィールの取得
  useEffect(() => {
    let isMounted = true;
    if (!pubkey) {
      setUserProfile(null);
      return;
    }

    const fetchUserData = async () => {
      try {
        const searchTarget = Array.from(new Set([...DEFAULT_RELAYS, 'wss://relay-jp.nostr.wirednet.jp']));
        const profileEvents = await pool.querySync(searchTarget, {
          kinds: [0],
          authors: [pubkey],
          limit: 1,
        } as any);

        if (isMounted && profileEvents.length > 0) {
          const metadata = JSON.parse(profileEvents[0].content);
          setUserProfile({
            picture: metadata.picture,
            name: metadata.display_name || metadata.name,
          });
        }
      } catch (e) {
        console.error('ユーザーデータの取得失敗:', e);
      }
    };

    fetchUserData();
    return () => { isMounted = false; };
  }, [pubkey]);

  // 2. フォローリスト取得 (Kind 3)
  useEffect(() => {
    let isMounted = true;
    if (!pubkey) {
      setFollows([]);
      return;
    }

    setFollows([pubkey]);

    const fetchFollows = async () => {
      try {
        const targetRelays = Array.from(new Set([...relays, 'wss://purplepag.es']));
        const events = await pool.querySync(targetRelays, {
          kinds: [3],
          authors: [pubkey],
          limit: 1,
        } as any);

        if (isMounted && events.length > 0) {
          const followPubkeys = events[0].tags
            .filter((tag) => tag[0] === 'p')
            .map((tag) => tag[1]);
          if (followPubkeys.length > 0) {
            setFollows([...followPubkeys, pubkey]);
          }
        }
      } catch (error) {
        console.error('フォローリストの取得に失敗:', error);
      }
    };

    fetchFollows();
    return () => { isMounted = false; };
  }, [pubkey, relays]);

  // 3. 共通のターゲットオーサー定義
  const targetAuthors = follows.length > 0 && pubkey ? follows : (pubkey ? [pubkey] : []);
  const authorsKey = targetAuthors.join(',');

  // 4. メインのタイムライン取得処理
  useEffect(() => {
    let isMounted = true;
    if (!pubkey) return;

    const fetchKey = `${mode}_${authorsKey}`;
    if (lastFetchedAuthorsRef.current === fetchKey) return;

    const fetchPosts = async () => {
      const now = Math.floor(Date.now() / 1000);
      let filter: any = {};

      if (mode === 'PHANTOM') {
        const tenMinutesAgo = now - 600;
        filter = { kinds: [1], since: tenMinutesAgo, limit: 100, authors: targetAuthors };
      } else {
        const ONE_YEAR = 365 * 24 * 60 * 60;
        const SIX_HOURS = 6 * 60 * 60;
        const oneYearAgoNow = now - ONE_YEAR;

        filter = {
          kinds: [1],
          since: oneYearAgoNow - SIX_HOURS,
          until: oneYearAgoNow,
          limit: 300,
          authors: targetAuthors,
        };
      }

      setLoading(true);
      try {
        const rawPosts = (await pool.querySync(relays, filter as any)) as NostrEvent[];
        if (isMounted) {
          const currentTime = Math.floor(Date.now() / 1000);

          const processedEvents = mode === 'PHANTOM'
            ? rawPosts.filter((post) => currentTime - post.created_at < 600)
            : rawPosts;

          const postIds = new Set(processedEvents.map((p) => p.id));

          let rawReactions: NostrEvent[] = [];
          if (postIds.size > 0) {
            try {
              rawReactions = (await pool.querySync(relays, {
                kinds: [7],
                limit: 500,
              } as any)) as NostrEvent[];
            } catch (err) {
              console.error('リアクション取得エラー:', err);
            }
          }

          const postsWithReactions = processedEvents.map((post) => {
            const reactions = rawReactions.filter((r: NostrEvent) => {
              const eTag = r.tags.find((t) => t[0] === 'e');
              return eTag && postIds.has(eTag[1]) && eTag[1] === post.id;
            });
            return { ...post, reactions };
          });

          const sorted = postsWithReactions.sort((a, b) => b.created_at - a.created_at) as TimelinePost[];

          if (mode === 'PHANTOM') {
            setPhantomPosts(sorted);
            localStorage.setItem(STORAGE_KEY_POSTS_PHANTOM, JSON.stringify(sorted));
          } else {
            setHinotoriPosts(sorted);
            localStorage.setItem(STORAGE_KEY_POSTS_HINOTORI, JSON.stringify(sorted));
          }

          lastFetchedAuthorsRef.current = fetchKey;
          setPendingPosts([]);
        }
      } catch (e) {
        console.error('投稿の取得失敗:', e);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchPosts();

    // タブがアクティブに戻ってきたときに再同期するリスナー
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        lastFetchedAuthorsRef.current = '';
        fetchPosts();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // PHANTOMモード時のリアルタイムポーリング（1秒間隔）
    let intervalId: any;
    let isPolling = false;

    if (mode === 'PHANTOM') {
      intervalId = setInterval(async () => {
        if (!isMounted || document.visibilityState !== 'visible' || isPolling) return;
        isPolling = true;

        try {
          const latestQueryTime = Math.floor(Date.now() / 1000) - 600;
          const newRawPosts = (await pool.querySync(relays, {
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
            const formatted = validNew.map((p) => ({ ...p, reactions: [] })) as TimelinePost[];

            if (isAtTopRef.current) {
              // 一番上にいるときはバナーを出さず即座にタイムラインへ反映
              setPhantomPosts((prev) => {
                const prevIds = new Set(prev.map((p) => p.id));
                const uniqueNew = formatted.filter((p) => !prevIds.has(p.id));
                if (uniqueNew.length === 0) return prev;
                const updated = [...uniqueNew, ...prev].sort((a, b) => b.created_at - a.created_at);
                try {
                  localStorage.setItem(STORAGE_KEY_POSTS_PHANTOM, JSON.stringify(updated));
                } catch {}
                return updated;
              });
            } else {
              // 遡っているときは保留してバナー表示対象にする
              setPendingPosts((prev) => {
                const prevIds = new Set(prev.map((p) => p.id));
                const uniqueNew = formatted.filter((p) => !prevIds.has(p.id));
                if (uniqueNew.length === 0) return prev;
                return [...uniqueNew, ...prev].sort((a, b) => b.created_at - a.created_at);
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
    };
  }, [authorsKey, mode, pubkey, relays]);

  const loadNewPosts = () => {
    if (pendingPosts.length === 0) return;
    setPhantomPosts((prev) => {
      const prevIds = new Set(prev.map((p) => p.id));
      const uniquePending = pendingPosts.filter((p) => !prevIds.has(p.id));
      const updated = [...uniquePending, ...prev].sort((a, b) => b.created_at - a.created_at) as TimelinePost[];
      try {
        localStorage.setItem(STORAGE_KEY_POSTS_PHANTOM, JSON.stringify(updated));
      } catch {}
      return updated;
    });
    setPendingPosts([]);
  };

  // PHANTOMのタイマー（古い投稿を消す）
  useEffect(() => {
    if (mode !== 'PHANTOM') return;

    const interval = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const now = Math.floor(Date.now() / 1000);

      setPhantomPosts((prevPosts) => {
        const filtered = prevPosts
          .filter((post) => now - post.created_at < 600)
          .map((post) => ({
            ...post,
            isFading: now - post.created_at >= 540,
          }));
        return filtered;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [mode]);

  return { posts, pendingPosts, loadNewPosts, relays, userProfile };
}
