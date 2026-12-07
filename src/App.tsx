import { useState, useEffect, useRef } from 'react';
import type { AppMode, Theme } from './types/nostr';
import { loginWithNip07, type StoredAuth } from './lib/nostr';
import { useNostrTimeline } from './hooks/useNostrTimeline';
import { useNostrNotifications } from './hooks/useNostrNotifications';
import { Header } from './components/Header';
import { Timeline } from './components/Timeline';
import { PostForm } from './components/PostForm';
import { ProfileModal } from './components/ProfileModal';
import { SettingsModal } from './components/SettingsModal';
import { NotificationsModal } from './components/NotificationsModal';
import { PrivateKeyLoginModal } from './components/PrivateKeyLoginModal';
import { ThreadModal } from './components/ThreadModal';
import { HashtagModal } from './components/HashtagModal';
import type { PostCardPost } from './components/PostCard';

const STORAGE_KEY_PUBKEY = 'hinotr_pubkey';
const STORAGE_KEY_AUTH = 'hinotr_auth';
const STORAGE_KEY_THEME = 'hinotr_theme';
const STORAGE_KEY_LAST_READ = 'hinotr_last_read_time';

function loadInitialAuth(): StoredAuth | null {
  try {
    const savedAuth = localStorage.getItem(STORAGE_KEY_AUTH);
    if (savedAuth) {
      const parsed = JSON.parse(savedAuth) as StoredAuth;
      if (parsed?.pubkey && (parsed.method === 'nip07' || parsed.method === 'nsec')) {
        return parsed;
      }
    }
  } catch {}

  try {
    const legacyPubkey = localStorage.getItem(STORAGE_KEY_PUBKEY);
    if (legacyPubkey) {
      return { method: 'nip07', pubkey: legacyPubkey };
    }
  } catch {}

  return null;
}

export default function App() {
  const [mode, setMode] = useState<AppMode>('PHANTOM');

  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const savedTheme = localStorage.getItem(STORAGE_KEY_THEME);
      if (savedTheme === 'light' || savedTheme === 'dark') {
        return savedTheme;
      }
    } catch (e) {}
    return 'light';
  });

  const [auth, setAuth] = useState<StoredAuth | null>(() => loadInitialAuth());
  const [isPrivateKeyModalOpen, setIsPrivateKeyModalOpen] = useState(false);
  const [isPostFormOpen, setIsPostFormOpen] = useState(false);
  const [profileTarget, setProfileTarget] = useState<{
    pubkey: string;
    initialProfile?: {
      name?: string;
      display_name?: string;
      about?: string;
      picture?: string;
      banner?: string;
      nip05?: string;
      website?: string;
    } | null;
  } | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [selectedThreadPost, setSelectedThreadPost] = useState<PostCardPost | null>(null);
  const [selectedHashtag, setSelectedHashtag] = useState<string | null>(null);
  const [isAtTop, setIsAtTop] = useState(true);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const pubkey = auth?.pubkey ?? null;

  const [lastReadTime, setLastReadTime] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_LAST_READ);
      return saved ? Number(saved) : 0;
    } catch {
      return 0;
    }
  });

  useEffect(() => {
    try {
      if (auth) {
        localStorage.setItem(STORAGE_KEY_AUTH, JSON.stringify(auth));
        localStorage.setItem(STORAGE_KEY_PUBKEY, auth.pubkey);
      } else {
        localStorage.removeItem(STORAGE_KEY_AUTH);
        localStorage.removeItem(STORAGE_KEY_PUBKEY);
      }
    } catch (e) {}
  }, [auth]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_THEME, theme);
    } catch (e) {}

    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  const { posts, pendingPosts, loadNewPosts, relays, userProfile } = useNostrTimeline(
    pubkey,
    mode,
    isAtTop
  );
  const { notifications, loading: notificationsLoading } = useNostrNotifications(pubkey);

  useEffect(() => {
    if (isAtTop && pendingPosts.length > 0) {
      loadNewPosts();
    }
  }, [isAtTop, pendingPosts.length, loadNewPosts]);

  const hasUnread = notifications.length > 0 && notifications[0].created_at > lastReadTime;

  const handleOpenNotifications = () => {
    setIsNotificationsOpen(true);
    if (notifications.length > 0) {
      const latestTime = notifications[0].created_at;
      setLastReadTime(latestTime);
      try {
        localStorage.setItem(STORAGE_KEY_LAST_READ, String(latestTime));
      } catch {}
    }
  };

  const handleLogin = async () => {
    const key = await loginWithNip07();
    if (key) {
      setAuth({ method: 'nip07', pubkey: key });
    }
  };

  const handlePrivateKeyLoginSuccess = ({
    pubkey: derivedPubkey,
    privkeyHex,
  }: {
    pubkey: string;
    privkeyHex: string;
  }) => {
    setAuth({
      method: 'nsec',
      pubkey: derivedPubkey,
      privkeyHex,
    });
  };

  const handleLogout = () => {
    setAuth(null);
  };

  const themeClasses = {
    PHANTOM: {
      light: 'bg-gradient-to-b from-white via-white/90 to-blue-400 text-slate-900',
      dark: 'bg-gradient-to-b from-black via-slate-950 to-blue-950 text-white',
    },
    HINOTORI: {
      light: 'bg-gradient-to-b from-white to-orange-300 text-slate-900',
      dark: 'bg-gradient-to-b from-black via-orange-950 to-orange-900 text-white',
    },
  }[mode][theme];

  return (
    <div className={`min-h-screen overflow-x-clip transition-colors duration-500 ${themeClasses}`}>
      <div
        ref={scrollContainerRef}
        className="max-w-xl mx-auto min-h-screen border-x border-white/10 flex flex-col relative overflow-x-clip"
      >
        <Header
          mode={mode}
          setMode={setMode}
          theme={theme}
          setTheme={setTheme}
          pubkey={pubkey}
          userProfile={userProfile}
          onLogin={handleLogin}
          onOpenSettings={() => {
            if (pubkey) {
              setProfileTarget({ pubkey, initialProfile: userProfile });
            }
          }}
          onOpenNotifications={handleOpenNotifications}
          hasUnread={hasUnread}
        />

        <main className="flex-1 flex flex-col min-w-0">
          {!pubkey && (
            <div className="p-12 text-center text-sm opacity-80 flex flex-col items-center gap-4">
              <p>NIP-07 拡張機能または秘密鍵でログインするとタイムラインが表示されます。</p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handleLogin}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white transition"
                >
                  NIP-07 でログイン
                </button>
                <button
                  type="button"
                  onClick={() => setIsPrivateKeyModalOpen(true)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-white border border-white/15 transition"
                >
                  秘密鍵でログイン
                </button>
              </div>
            </div>
          )}

          {pubkey && posts.length === 0 && (
            <div className="p-8 text-center text-xs opacity-60">
              タイムラインを読み込み中...
            </div>
          )}

          {pubkey && posts.length > 0 && (
            <Timeline
              posts={posts}
              pendingPosts={pendingPosts}
              onLoadNew={loadNewPosts}
              onAtTopChange={setIsAtTop}
              onOpenThread={(targetPost) => setSelectedThreadPost(targetPost)}
              onSelectHashtag={(tag) => setSelectedHashtag(tag)}
              onSelectUser={(targetPubkey, targetProfile) =>
                setProfileTarget({ pubkey: targetPubkey, initialProfile: targetProfile })
              }
              mode={mode}
              auth={auth}
            />
          )}
        </main>

        {mode === 'PHANTOM' && pubkey && (
          <button
            type="button"
            onClick={() => setIsPostFormOpen(true)}
            className="fixed bottom-6 right-6 lg:left-[calc(50%+30rem)] lg:bottom-6 w-14 h-14 bg-blue-600 hover:bg-blue-500 text-white rounded-full shadow-2xl flex items-center justify-center transition-all duration-200 active:scale-95 hover:scale-105 z-40"
            title="投稿する"
          >
            <svg className="w-7 h-7 fill-current" viewBox="0 0 512 512">
              <path d="M447.1 64.9c-29.2-29.2-76.6-29.2-105.8 0L77.7 328.5c-7.5 7.5-12.8 16.8-15.1 27L41.3 454.4c-3.1 13.7 9 25.8 22.7 22.7l98.9-21.3c10.2-2.2 19.5-7.6 27-15.1L447.2 170.7c29.2-29.2 29.2-76.6 0-105.8zM147.2 419.2l-58.4 12.6 12.6-58.4L278 194.2l45.8 45.8-176.6 179.2zM336.5 208.5l-45.8-45.8 43.1-43.1c14.6-14.6 38.3-14.6 52.9 0l31.5 31.5c14.6 14.6 14.6 38.3 0 52.9l-81.7 44.5z" />
              <path fill="#2563EB" d="M192.2 301.2l128-128c6.2-6.2 6.2-16.4 0-22.6s-16.4-6.2-22.6 0l-128 128c-6.2 6.2-6.2 16.4 0 22.6s16.4 6.2 22.6 0z" />
            </svg>
          </button>
        )}

        <ThreadModal
          post={selectedThreadPost}
          onClose={() => setSelectedThreadPost(null)}
          onSelectHashtag={(tag) => setSelectedHashtag(tag)}
          onOpenThread={(targetPost) => setSelectedThreadPost(targetPost as PostCardPost)}
          mode={mode}
          theme={theme}
          auth={auth}
        />

        <HashtagModal
          hashtag={selectedHashtag}
          onClose={() => setSelectedHashtag(null)}
          onSelectHashtag={(tag) => setSelectedHashtag(tag)}
          onOpenThread={(targetPost) => {
            setSelectedHashtag(null);
            setSelectedThreadPost(targetPost as PostCardPost);
          }}
          mode={mode}
          theme={theme}
          auth={auth}
        />

        <PrivateKeyLoginModal
          isOpen={isPrivateKeyModalOpen}
          onClose={() => setIsPrivateKeyModalOpen(false)}
          onSuccess={handlePrivateKeyLoginSuccess}
        />

        <PostForm
          isOpen={isPostFormOpen}
          onClose={() => setIsPostFormOpen(false)}
          pubkey={pubkey}
          auth={auth}
        />

        <ProfileModal
          isOpen={Boolean(profileTarget?.pubkey)}
          pubkey={profileTarget?.pubkey ?? null}
          auth={auth}
          mode={mode}
          initialProfile={profileTarget?.initialProfile}
          onClose={() => setProfileTarget(null)}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onSelectHashtag={(tag) => setSelectedHashtag(tag)}
          onOpenThread={(targetPost) => {
            setProfileTarget(null);
            setSelectedThreadPost(targetPost as PostCardPost);
          }}
          isDark={theme === 'dark'}
        />

        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          onLogout={handleLogout}
          relays={relays}
          theme={theme}
          setTheme={setTheme}
          auth={auth}
        />

        <NotificationsModal
          isOpen={isNotificationsOpen}
          onClose={() => setIsNotificationsOpen(false)}
          theme={theme}
          notifications={notifications}
          loading={notificationsLoading}
        />
      </div>
    </div>
  );
}
