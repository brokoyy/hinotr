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
    </div>
  );
}
