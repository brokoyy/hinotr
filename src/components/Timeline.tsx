import { useState, useEffect, useRef, useCallback } from 'react';
import { ChevronDown } from 'lucide-react';
import { PostCard, type PostCardPost } from './PostCard';
import { getDefaultHinotoriDateString } from '../hooks/useNostrTimeline';
import type { AppMode, TimelinePost } from '../types/nostr';
import type { StoredAuth } from '../lib/nostr';

interface UserProfileSummary {
  name?: string;
  display_name?: string;
  picture?: string;
  about?: string;
  banner?: string;
  nip05?: string;
  website?: string;
}

interface TimelineProps {
  posts: TimelinePost[];
  pendingPosts: TimelinePost[];
  onLoadNew: () => void;
  onAtTopChange?: (isAtTop: boolean) => void;
  onOpenThread?: (post: PostCardPost) => void;
  onSelectHashtag?: (tag: string) => void;
  onSelectUser?: (pubkey: string, profile?: UserProfileSummary | null) => void;
  onOpenComposer?: () => void;
  onLoadMoreFromPhantom?: () => void;
  onLoadMoreHinotori?: () => void;
  isLoadingMoreHinotori?: boolean;
  onReturnToPhantom?: () => void;
  hinotoriDate?: string;
  hinotoriFocusTimestamp?: number | null;
  onHinotoriFocusApplied?: () => void;
  mode: AppMode;
  auth?: StoredAuth | null;
}

const TOP_THRESHOLD = 24;
const PHANTOM_FADE_START_SECONDS = 25 * 60; // 25分（1500秒）経過後から薄くなり始める
const PHANTOM_TTL_SECONDS = 30 * 60;        // 30分（1800秒）で消える

function getPageScrollTop(): number {
  return Math.max(
    window.scrollY || 0,
    document.documentElement?.scrollTop || 0,
    document.body?.scrollTop || 0
  );
}

function getPostTimestamp(post: TimelinePost): number {
  const extended = post as TimelinePost & {
    repostedBy?: { created_at: number };
    sortTimestamp?: number;
  };
  return extended.repostedBy?.created_at ?? extended.sortTimestamp ?? post.created_at;
}

function getPhantomPostOpacity(post: TimelinePost, nowSec: number): number {
  const baseTimestamp = getPostTimestamp(post);
  const elapsed = Math.max(0, nowSec - baseTimestamp);

  if (elapsed < PHANTOM_FADE_START_SECONDS) {
    return 1;
  }

  const fadeDuration = PHANTOM_TTL_SECONDS - PHANTOM_FADE_START_SECONDS; // 5分（300秒）
  const progress = Math.min(1, (elapsed - PHANTOM_FADE_START_SECONDS) / fadeDuration);
  // 25分時点で 1.0 → 30分直前で 0.15 まで徐々に薄くなる
  return Math.max(0.15, Number((1 - progress * 0.85).toFixed(3)));
}

export function Timeline({
  posts,
  pendingPosts,
  onLoadNew,
  onAtTopChange,
  onOpenThread,
  onSelectHashtag,
  onSelectUser,
  onOpenComposer,
  onLoadMoreFromPhantom,
  onLoadMoreHinotori,
  isLoadingMoreHinotori = false,
  onReturnToPhantom,
  hinotoriDate,
  hinotoriFocusTimestamp,
  onHinotoriFocusApplied,
  mode,
  auth,
}: TimelineProps) {
  const [scrolledToTop, setScrolledToTop] = useState(true);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const atTopCallbackRef = useRef(onAtTopChange);
  atTopCallbackRef.current = onAtTopChange;

  const postRefs = useRef(new Map<string, HTMLDivElement>());
  const rafScrollRef = useRef<number | null>(null);

  const updateScrollPosition = useCallback(() => {
    const atTop = getPageScrollTop() <= TOP_THRESHOLD;
    setScrolledToTop((prev) => {
      if (prev !== atTop) {
        atTopCallbackRef.current?.(atTop);
      }
      return atTop;
    });
  }, []);

  const scheduleScrollCheck = useCallback(() => {
    if (rafScrollRef.current !== null) return;
    rafScrollRef.current = requestAnimationFrame(() => {
      rafScrollRef.current = null;
      updateScrollPosition();
    });
  }, [updateScrollPosition]);

  useEffect(() => {
    updateScrollPosition();

    window.addEventListener('scroll', scheduleScrollCheck, { passive: true });
    document.addEventListener('scroll', scheduleScrollCheck, { passive: true, capture: true });

    return () => {
      window.removeEventListener('scroll', scheduleScrollCheck);
      document.removeEventListener('scroll', scheduleScrollCheck, { capture: true });
      if (rafScrollRef.current !== null) {
        cancelAnimationFrame(rafScrollRef.current);
        rafScrollRef.current = null;
      }
    };
  }, [updateScrollPosition, scheduleScrollCheck, mode]);

  useEffect(() => {
    if (mode !== 'PHANTOM') return;

    setNowSec(Math.floor(Date.now() / 1000));
    const timer = setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 5000);

    return () => clearInterval(timer);
  }, [mode]);

  // HINOTORI遷移時：30分前（hinotoriFocusTimestamp）付近の投稿へ初期スクロール（初回描画待ちリトライ付き）
  useEffect(() => {
    if (mode !== 'HINOTORI' || !hinotoriFocusTimestamp || posts.length === 0) return;

    let cancelled = false;
    let rafId = 0;
    let attempts = 0;
    const maxAttempts = 20;

    let targetKey: string | null = null;
    let minDiff = Infinity;

    for (const post of posts) {
      const ts = getPostTimestamp(post);
      const diff = Math.abs(ts - hinotoriFocusTimestamp);
      if (diff < minDiff) {
        minDiff = diff;
        targetKey = (post as any).timelineKey || post.id;
      }
    }

    if (!targetKey) {
      onHinotoriFocusApplied?.();
      return;
    }

    const tryScrollToTarget = () => {
      if (cancelled) return;
      const el = postRefs.current.get(targetKey!);

      if (el) {
        const headerHeight =
          document.querySelector('header')?.getBoundingClientRect().height ?? 88;
        const top =
          el.getBoundingClientRect().top + getPageScrollTop() - headerHeight - 8;
        window.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
        onHinotoriFocusApplied?.();
        return;
      }

      attempts += 1;
      if (attempts < maxAttempts) {
        rafId = requestAnimationFrame(tryScrollToTarget);
      } else {
        onHinotoriFocusApplied?.();
      }
    };

    rafId = requestAnimationFrame(tryScrollToTarget);

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [mode, hinotoriFocusTimestamp, posts, onHinotoriFocusApplied]);

  const handleBannerClick = () => {
    onLoadNew();
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleScrollToTop = () => {
    const isTodayInHinotori =
      mode === 'HINOTORI' &&
      Boolean(hinotoriDate) &&
      hinotoriDate === getDefaultHinotoriDateString();

    if (isTodayInHinotori && onReturnToPhantom) {
      onReturnToPhantom();
      requestAnimationFrame(() => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
      return;
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="flex-1 relative">
      {!scrolledToTop && pendingPosts.length > 0 && (
        <div className="fixed top-20 left-0 right-0 z-30 flex justify-center pointer-events-none px-4">
          <button
            type="button"
            onClick={handleBannerClick}
            className="pointer-events-auto bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold px-4 py-2 rounded-full shadow-lg transition-transform active:scale-95 flex items-center gap-1.5"
          >
            <span>新着投稿が {pendingPosts.length} 件あります</span>
            <svg className="w-3.5 h-3.5 animate-bounce" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 15l7-7 7 7" />
            </svg>
          </button>
        </div>
      )}

      <div>
        {posts.map((post) => {
          const itemKey = (post as any).timelineKey || post.id;
          const opacity =
            mode === 'PHANTOM' ? getPhantomPostOpacity(post, nowSec) : 1;
          const isFading = opacity < 1;

          return (
            <div
              key={itemKey}
              ref={(node) => {
                if (node) {
                  postRefs.current.set(itemKey, node);
                } else {
                  postRefs.current.delete(itemKey);
                }
              }}
              style={{
                ...(isFading ? { opacity } : {}),
                contain: 'layout style',
              }}
              className={isFading ? 'transition-opacity duration-1000' : undefined}
            >
              <PostCard
                post={post as PostCardPost}
                mode={mode}
                auth={auth}
                onOpenThread={onOpenThread}
                onSelectHashtag={onSelectHashtag}
                onSelectUser={onSelectUser}
              />
            </div>
          );
        })}

        {/* PHANTOMモード最下部：30分前付近からHINOTORIモードへ引き継ぐ導線 */}
        {mode === 'PHANTOM' && onLoadMoreFromPhantom && (
          <div className="py-6 px-4 border-t border-gray-200/60 dark:border-white/10 flex flex-col items-center justify-center gap-2">
            <button
              type="button"
              onClick={onLoadMoreFromPhantom}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full text-xs font-bold bg-orange-500/15 hover:bg-orange-500/25 text-orange-500 border border-orange-500/30 transition active:scale-95 cursor-pointer"
            >
              <ChevronDown size={14} strokeWidth={2.2} />
              <span>もっと読み込む</span>
            </button>
          </div>
        )}

        {/* HINOTORIモード最下部：さらに過去（3時間単位）へ遡る導線 */}
        {mode === 'HINOTORI' && onLoadMoreHinotori && (
          <div className="py-6 px-4 border-t border-gray-200/60 dark:border-white/10 flex flex-col items-center justify-center gap-2">
            <button
              type="button"
              disabled={isLoadingMoreHinotori}
              onClick={onLoadMoreHinotori}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full text-xs font-bold bg-orange-500/15 hover:bg-orange-500/25 disabled:opacity-50 text-orange-500 border border-orange-500/30 transition active:scale-95 cursor-pointer"
            >
              <ChevronDown size={14} strokeWidth={2.2} />
              <span>{isLoadingMoreHinotori ? '読み込み中...' : 'もっと読み込む'}</span>
            </button>
          </div>
        )}
      </div>

      {(!scrolledToTop || (mode === 'PHANTOM' && Boolean(auth?.pubkey) && onOpenComposer)) && (
        <div className="fixed bottom-6 right-6 lg:right-auto lg:left-[calc(50%+20rem)] lg:bottom-6 z-40 flex flex-col items-center gap-3">
          {!scrolledToTop && (
            <button
              type="button"
              onClick={handleScrollToTop}
              aria-label="一番上へ戻る"
              title="一番上へ戻る"
              className="w-14 h-14 bg-blue-600 hover:bg-blue-500 text-white rounded-full shadow-2xl overflow-hidden flex items-center justify-center transition-all duration-200 active:scale-95 hover:scale-105"
            >
              <img
                src="/tak.png"
                alt=""
                className="w-full h-full object-cover rounded-full pointer-events-none select-none"
              />
            </button>
          )}

          {mode === 'PHANTOM' && Boolean(auth?.pubkey) && onOpenComposer && (
            <button
              type="button"
              onClick={onOpenComposer}
              aria-label="投稿する"
              title="投稿する"
              className="w-14 h-14 bg-blue-600 hover:bg-blue-500 text-white rounded-full shadow-2xl overflow-hidden flex items-center justify-center transition-all duration-200 active:scale-95 hover:scale-105"
            >
              <img
                src="/178.png"
                alt=""
                className="w-full h-full object-cover rounded-full pointer-events-none select-none"
              />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
