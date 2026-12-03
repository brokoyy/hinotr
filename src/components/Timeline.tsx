import { useRef, useState, useEffect, useCallback } from 'react';
import { PostCard } from './PostCard';
import type { AppMode, TimelinePost } from '../types/nostr';

interface TimelineProps {
  posts: TimelinePost[];
  pendingPosts: TimelinePost[];
  onLoadNew: (options?: { scrollToTop?: boolean }) => void;
  onAtTopChange?: (isAtTop: boolean) => void;
  mode: AppMode;
}

const TOP_THRESHOLD = 16;

export function Timeline({
  posts,
  pendingPosts,
  onLoadNew,
  onAtTopChange,
  mode,
}: TimelineProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isAtTop, setIsAtTop] = useState(true);

  const checkAtTop = useCallback(() => {
    const el = containerRef.current;
    if (!el) return true;
    return el.scrollTop <= TOP_THRESHOLD;
  }, []);

  // マウント時・表示切り替え時の初期スクロール位置を反映
  useEffect(() => {
    const atTop = checkAtTop();
    setIsAtTop(atTop);
    onAtTopChange?.(atTop);
  }, [checkAtTop, onAtTopChange, mode]);

  const handleScroll = useCallback(() => {
    const atTop = checkAtTop();
    setIsAtTop((prev) => {
      if (prev !== atTop) {
        onAtTopChange?.(atTop);
      }
      return atTop;
    });

    // 遡った状態から一番上へ戻ってきたときは未反映の新着を取り込む
    if (atTop && pendingPosts.length > 0) {
      onLoadNew({ scrollToTop: false });
    }
  }, [checkAtTop, onAtTopChange, onLoadNew, pendingPosts.length]);

  const handleBannerClick = () => {
    onLoadNew({ scrollToTop: true });
    containerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      className="flex-1 overflow-y-auto relative"
    >
      {!isAtTop && pendingPosts.length > 0 && (
        <div className="sticky top-3 z-30 flex justify-center pointer-events-none px-4">
          <button
            type="button"
            onClick={handleBannerClick}
            className="pointer-events-auto bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold px-4 py-2 rounded-full shadow-lg transition-all transform hover:scale-105 active:scale-95 flex items-center gap-1.5"
          >
            <span>新着投稿が {pendingPosts.length} 件あります</span>
            <svg className="w-3.5 h-3.5 animate-bounce" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 15l7-7 7 7" />
            </svg>
          </button>
        </div>
      )}

      <div>
        {posts.map((post) => (
          <PostCard key={post.id} post={post} mode={mode} />
        ))}
      </div>
    </div>
  );
}
