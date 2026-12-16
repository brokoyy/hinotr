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
  onAutoModeChange?: (mode: AppMode) => void;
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
  isDark?: boolean;
}

const TOP_THRESHOLD = 24;

// 境界タイムライン（秒）
const FADE_OUT_START_SECONDS = 20 * 60; // 20分（1200秒）から薄くなり始める
const BOUNDARY_30M_SECONDS = 30 * 60;   // 30分（1800秒）でPHANTOM ⇔ HINOTORI切替
const FADE_IN_END_SECONDS = 40 * 60;    // 40分（2400秒）で濃く復帰・オレンジ完了

const MIN_TRANSITION_OPACITY = 0.25;
const TIME_TICK_INTERVAL_MS = 10000;

type RgbColor = { r: number; g: number; b: number };

const LIGHT_PHANTOM_BG: RgbColor = { r: 224, g: 242, b: 254 };
const LIGHT_HINOTORI_BG: RgbColor = { r: 255, g: 237, b: 213 };

const DARK_PHANTOM_BG: RgbColor = { r: 15, g: 23, b: 42 };
const DARK_HINOTORI_BG: RgbColor = { r: 41, g: 20, b: 10 };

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

function clamp01(val: number): number {
  if (val <= 0) return 0;
  if (val >= 1) return 1;
  return val;
}

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function lerpRgb(from: RgbColor, to: RgbColor, t: number): RgbColor {
  const clamped = clamp01(t);
  return {
    r: lerpChannel(from.r, to.r, clamped),
    g: lerpChannel(from.g, to.g, clamped),
    b: lerpChannel(from.b, to.b, clamped),
  };
}

function getTimelinePostVisualStyle(
  post: TimelinePost,
  nowSec: number,
  isDark: boolean
): {
  opacity: number;
  backgroundColor: string;
  isTransitioning: boolean;
} {
  const elapsed = Math.max(0, nowSec - getPostTimestamp(post));
  const blueBg = isDark ? DARK_PHANTOM_BG : LIGHT_PHANTOM_BG;
  const orangeBg = isDark ? DARK_HINOTORI_BG : LIGHT_HINOTORI_BG;

  if (elapsed < FADE_OUT_START_SECONDS) {
    return {
      opacity: 1,
      backgroundColor: `rgba(${blueBg.r}, ${blueBg.g}, ${blueBg.b}, ${isDark ? 0.55 : 0.7})`,
      isTransitioning: false,
    };
  }

  if (elapsed < BOUNDARY_30M_SECONDS) {
    const progress =
      (elapsed - FADE_OUT_START_SECONDS) /
      (BOUNDARY_30M_SECONDS - FADE_OUT_START_SECONDS);
    const opacity = Number(
      (1 - clamp01(progress) * (1 - MIN_TRANSITION_OPACITY)).toFixed(3)
    );
    return {
      opacity,
      backgroundColor: `rgba(${blueBg.r}, ${blueBg.g}, ${blueBg.b}, ${isDark ? 0.55 : 0.7})`,
      isTransitioning: true,
    };
  }

  if (elapsed < FADE_IN_END_SECONDS) {
    const progress =
      (elapsed - BOUNDARY_30M_SECONDS) /
      (FADE_IN_END_SECONDS - BOUNDARY_30M_SECONDS);
    const t = clamp01(progress);
    const opacity = Number(
      (MIN_TRANSITION_OPACITY + t * (1 - MIN_TRANSITION_OPACITY)).toFixed(3)
    );
    const mixed = lerpRgb(blueBg, orangeBg, t);
    const alpha = isDark ? 0.55 + t * 0.2 : 0.7 + t * 0.15;

    return {
      opacity,
      backgroundColor: `rgba(${mixed.r}, ${mixed.g}, ${mixed.b}, ${alpha.toFixed(2)})`,
      isTransitioning: true,
    };
  }

  return {
    opacity: 1,
    backgroundColor: `rgba(${orangeBg.r}, ${orangeBg.g}, ${orangeBg.b}, ${isDark ? 0.75 : 0.85})`,
    isTransitioning: false,
  };
}

export function Timeline({
  posts,
  pendingPosts,
  onLoadNew,
  onAtTopChange,
  onAutoModeChange,
  onOpenThread,
  onSelectHashtag,
  onSelectUser,
  onOpenComposer,
  onLoadMoreFromPhantom,
  onLoadMoreHinotori,
  isLoadingMoreHinotori = false,
  hinotoriDate,
  hinotoriFocusTimestamp,
  onHinotoriFocusApplied,
  mode,
  auth,
  isDark = false,
}: TimelineProps) {
  const [scrolledToTop, setScrolledToTop] = useState(true);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  const atTopCallbackRef = useRef(onAtTopChange);
  atTopCallbackRef.current = onAtTopChange;

  const autoModeCallbackRef = useRef(onAutoModeChange);
  autoModeCallbackRef.current = onAutoModeChange;

  const postsRef = useRef(posts);
  postsRef.current = posts;

  const hinotoriDateRef = useRef(hinotoriDate);
  hinotoriDateRef.current = hinotoriDate;

  const currentModeRef = useRef(mode);
  currentModeRef.current = mode;

  const postRefs = useRef(new Map<string, HTMLDivElement>());
  const rafScrollRef = useRef<number | null>(null);

  const evaluateViewportMode = useCallback(() => {
    const activeDate = hinotoriDateRef.current;
    const isToday = !activeDate || activeDate === getDefaultHinotoriDateString();

    if (!isToday) {
      if (currentModeRef.current !== 'HINOTORI') {
        autoModeCallbackRef.current?.('HINOTORI');
      }
      return;
    }

    const currentPosts = postsRef.current;
    if (currentPosts.length === 0) return;

    const headerBottom =
      document.querySelector('header')?.getBoundingClientRect().bottom ?? 96;
    const probeY = headerBottom + 24;

    let activePost: TimelinePost | null = null;

    for (const post of currentPosts) {
      const key = (post as any).timelineKey || post.id;
      const el = postRefs.current.get(key);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.bottom >= probeY) {
        activePost = post;
        break;
      }
    }

    if (!activePost) {
      activePost = currentPosts[currentPosts.length - 1];
    }

    const currentSec = Math.floor(Date.now() / 1000);
    const elapsed = Math.max(0, currentSec - getPostTimestamp(activePost));
    const nextMode: AppMode = elapsed >= BOUNDARY_30M_SECONDS ? 'HINOTORI' : 'PHANTOM';

    if (currentModeRef.current !== nextMode) {
      autoModeCallbackRef.current?.(nextMode);
    }
  }, []);

  const updateScrollPosition = useCallback(() => {
    const atTop = getPageScrollTop() <= TOP_THRESHOLD;
    setScrolledToTop((prev) => {
      if (prev !== atTop) {
        atTopCallbackRef.current?.(atTop);
      }
      return atTop;
    });
    evaluateViewportMode();
  }, [evaluateViewportMode]);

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
  }, [updateScrollPosition, scheduleScrollCheck]);

  useEffect(() => {
    setNowSec(Math.floor(Date.now() / 1000));
    evaluateViewportMode();
    const timer = setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
      evaluateViewportMode();
    }, TIME_TICK_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [evaluateViewportMode, posts.length, hinotoriDate]);

  useEffect(() => {
    if (!hinotoriFocusTimestamp || posts.length === 0) return;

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
        evaluateViewportMode();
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
  }, [hinotoriFocusTimestamp, posts, onHinotoriFocusApplied, evaluateViewportMode]);

  const handleBannerClick = () => {
    onLoadNew();
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleScrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLoadMoreClick = onLoadMoreHinotori || onLoadMoreFromPhantom;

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
          const visual = getTimelinePostVisualStyle(post, nowSec, isDark);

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
                opacity: visual.opacity,
                backgroundColor: visual.backgroundColor,
                contain: 'layout style',
              }}
              className={visual.isTransitioning ? 'transition-[opacity,background-color] duration-700' : undefined}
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

        {handleLoadMoreClick && (
          <div className="py-6 px-4 border-t border-gray-200/60 dark:border-white/10 flex flex-col items-center justify-center gap-2">
            <button
              type="button"
              disabled={isLoadingMoreHinotori}
              onClick={handleLoadMoreClick}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full text-xs font-bold bg-orange-500/15 hover:bg-orange-500/25 disabled:opacity-50 text-orange-600 dark:text-orange-400 border border-orange-500/30 transition active:scale-95 cursor-pointer"
            >
              <ChevronDown size={14} strokeWidth={2.2} />
              <span>{isLoadingMoreHinotori ? '読み込み中...' : 'もっと読み込む'}</span>
            </button>
          </div>
        )}
      </div>

      {(!scrolledToTop || (Boolean(auth?.pubkey) && onOpenComposer)) && (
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

          {Boolean(auth?.pubkey) && onOpenComposer && (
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
