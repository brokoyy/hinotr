import { useState, useEffect, useRef, useCallback } from 'react';
import { PostCard, type PostCardPost } from './PostCard';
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
  mode: AppMode;
  auth?: StoredAuth | null;
}

const TOP_THRESHOLD = 24;

function getPageScrollTop(): number {
  return Math.max(
    window.scrollY || 0,
    document.documentElement?.scrollTop || 0,
    document.body?.scrollTop || 0
  );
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
  mode,
  auth,
}: TimelineProps) {
  const [isAtTop, setIsAtTop] = useState(true);
  const onAtTopChangeRef = useRef(onAtTopChange);
  onAtTopChangeRef.current = onAtTopChange;

  const updateScrollPosition = useCallback(() => {
    const atTop = getPageScrollTop() <= TOP_THRESHOLD;
    setIsAtTop((prev) => {
      if (prev !== atTop) {
        onAtTopChangeRef.current?.(atTop);
      }
      return atTop;
    });
  }, []);

  useEffect(() => {
    updateScrollPosition();

    window.addEventListener('scroll', updateScrollPosition, { passive: true });
    document.addEventListener('scroll', updateScrollPosition, { passive: true, capture: true });

    return () => {
      window.removeEventListener('scroll', updateScrollPosition);
      document.removeEventListener('scroll', updateScrollPosition, { capture: true });
    };
  }, [updateScrollPosition, mode]);

  const handleBannerClick = () => {
    onLoadNew();
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleScrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="flex-1 relative">
      {!isAtTop && pendingPosts.length > 0 && (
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
        {posts.map((post) => (
          <PostCard
            key={(post as any).timelineKey || post.id}
            post={post as PostCardPost}
            mode={mode}
            auth={auth}
            onOpenThread={onOpenThread}
            onSelectHashtag={onSelectHashtag}
            onSelectUser={onSelectUser}
          />
        ))}
      </div>

      {(!isAtTop || (mode === 'PHANTOM' && Boolean(auth?.pubkey) && onOpenComposer)) && (
        <div className="fixed bottom-6 right-6 lg:right-auto lg:left-[calc(50%+20rem)] lg:bottom-6 z-40 flex flex-col items-center gap-3">
          {!isAtTop && (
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
