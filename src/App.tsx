import { useState, useEffect, useRef, useCallback } from 'react';
import { nip19 } from 'nostr-tools';
import type { AppMode, Theme } from './types/nostr';
import {
  loginWithNip07,
  loginWithNosskey,
  pool,
  getReadRelays,
  getWriteRelays,
  DEFAULT_RELAYS,
  normalizeRelayUrl,
  signNostrEvent,
  buildClientTag,
  type StoredAuth,
} from './lib/nostr';
import { useNostrTimeline, getDefaultHinotoriDateString } from './hooks/useNostrTimeline';
import { useNostrNotifications, type NotificationItem } from './hooks/useNostrNotifications';
import { Header } from './components/Header';
import { Timeline } from './components/Timeline';
import { StarterPackCard } from './components/StarterPackCard';
import { PostForm } from './components/PostForm';
import { ProfileModal } from './components/ProfileModal';
import { SettingsModal } from './components/SettingsModal';
import { NotificationsModal } from './components/NotificationsModal';
import { PrivateKeyLoginModal } from './components/PrivateKeyLoginModal';
import { CreateAccountModal } from './components/CreateAccountModal';
import { LoginView } from './components/LoginView';
import { ThreadModal } from './components/ThreadModal';
import { HashtagModal } from './components/HashtagModal';
import { MyLiveHistory } from './pages/MyLiveHistory';
import type { PostCardPost } from './components/PostCard';

const STORAGE_KEY_PUBKEY = 'hinotr_pubkey';
const STORAGE_KEY_AUTH = 'hinotr_auth';
const STORAGE_KEY_THEME = 'hinotr_theme';
const STORAGE_KEY_LAST_READ = 'hinotr_last_read_time';
const INITIAL_INTRO_POST_TEXT = 'Hello Nostr！ Nostrで初投稿！ #Introductions #hinotr';
const BOUNDARY_30M_SECONDS = 30 * 60;

type OverlayKind = 'thread' | 'hashtag' | 'profile' | 'liveHistory';

function loadInitialAuth(): StoredAuth | null {
  try {
    const savedAuth = localStorage.getItem(STORAGE_KEY_AUTH);
    if (savedAuth) {
      const parsed = JSON.parse(savedAuth) as StoredAuth;
      if (
        parsed?.pubkey &&
        (parsed.method === 'nip07' || parsed.method === 'nsec' || parsed.method === 'nosskey')
      ) {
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

function getNotificationTargetId(item: NotificationItem): string | undefined {
  const eTags = (item.tags || []).filter((tag) => tag[0] === 'e' && tag[1]);
  if (eTags.length > 0) {
    const replyTag = eTags.find((tag) => tag[3] === 'reply');
    return replyTag ? replyTag[1] : eTags[eTags.length - 1][1];
  }
  const upperETags = (item.tags || []).filter((tag) => tag[0] === 'E' && tag[1]);
  if (upperETags.length > 0) {
    return upperETags[upperETags.length - 1][1];
  }
  return undefined;
}

function extractBech32FromUrl(): string | null {
  const candidates: string[] = [];

  const pathParts = window.location.pathname.split('/').filter(Boolean);
  if (pathParts.length > 0) {
    candidates.push(pathParts[pathParts.length - 1]);
  }

  if (window.location.hash) {
    const rawHash = window.location.hash.replace(/^#\/?/, '');
    const hashParts = rawHash.split('/').filter(Boolean);
    if (hashParts.length > 0) {
      candidates.push(hashParts[hashParts.length - 1]);
    }
  }

  const params = new URLSearchParams(window.location.search);
  for (const key of ['q', 'id', 'bech32', 'naddr', 'npub', 'nprofile', 'nevent', 'note']) {
    const val = params.get(key);
    if (val) candidates.push(val);
  }

  for (const raw of candidates) {
    const cleaned = decodeURIComponent(raw).replace(/^nostr:/i, '').trim();
    if (/^(npub1|nprofile1|naddr1|nevent1|note1)[0-9a-z]+$/i.test(cleaned)) {
      return cleaned;
    }
  }
  return null;
}

function resetUrlToHome() {
  try {
    if (
      extractBech32FromUrl() ||
      window.location.pathname !== '/' ||
      window.location.search ||
      window.location.hash
    ) {
      window.history.replaceState(null, '', '/');
    }
  } catch {}
}

export default function App() {
  const [mode, setMode] = useState<AppMode>('PHANTOM');
  const [hinotoriDate, setHinotoriDate] = useState<string>(() => getDefaultHinotoriDateString());
  const [hinotoriFocusTimestamp, setHinotoriFocusTimestamp] = useState<number | null>(null);
  const hinotoriAnchorClockRef = useRef<{ hours: number; minutes: number; seconds: number }>(
    (() => {
      const now = new Date();
      return {
        hours: now.getHours(),
        minutes: now.getMinutes(),
        seconds: now.getSeconds(),
      };
    })()
  );
  const [badgeRefreshKey, setBadgeRefreshKey] = useState(0);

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
  const [followingPubkeys, setFollowingPubkeys] = useState<string[]>([]);
  const [contactTags, setContactTags] = useState<string[][]>([]);
  const [contactContent, setContactContent] = useState<string>('');
  const [isContactsLoaded, setIsContactsLoaded] = useState(false);
  const [isEmptyTimelineSettled, setIsEmptyTimelineSettled] = useState(false);

  const [isPrivateKeyModalOpen, setIsPrivateKeyModalOpen] = useState(false);
  const [isCreateAccountModalOpen, setIsCreateAccountModalOpen] = useState(false);
  const [pendingProfileAfterAuth, setPendingProfileAfterAuth] = useState<string | null>(null);
  const [isPostFormOpen, setIsPostFormOpen] = useState(false);
  const [postDraftContent, setPostDraftContent] = useState<string>('');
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
  const [liveHistoryTargetPubkey, setLiveHistoryTargetPubkey] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [selectedThreadPost, setSelectedThreadPost] = useState<PostCardPost | null>(null);
  const [selectedHashtag, setSelectedHashtag] = useState<string | null>(null);
  const [overlayStack, setOverlayStack] = useState<OverlayKind[]>([]);
  const [isAtTop, setIsAtTop] = useState(true);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const pushOverlay = useCallback((kind: OverlayKind) => {
    setOverlayStack((prev) => [...prev.filter((k) => k !== kind), kind]);
  }, []);

  const removeOverlay = useCallback((kind: OverlayKind) => {
    setOverlayStack((prev) => prev.filter((k) => k !== kind));
  }, []);

  const getOverlayZIndex = useCallback(
    (kind: OverlayKind) => {
      const idx = overlayStack.indexOf(kind);
      return idx === -1 ? 60 : 60 + idx * 10;
    },
    [overlayStack]
  );

  const openThreadOverlay = useCallback(
    (targetPost: PostCardPost) => {
      setSelectedThreadPost(targetPost);
      pushOverlay('thread');
    },
    [pushOverlay]
  );

  const openHashtagOverlay = useCallback(
    (tag: string) => {
      setSelectedHashtag(tag);
      pushOverlay('hashtag');
    },
    [pushOverlay]
  );

  const openProfileOverlay = useCallback(
    (targetPubkey: string, targetProfile?: any) => {
      setProfileTarget({ pubkey: targetPubkey, initialProfile: targetProfile });
      pushOverlay('profile');
    },
    [pushOverlay]
  );

  const openLiveHistoryOverlay = useCallback(
    (targetPubkey: string) => {
      setLiveHistoryTargetPubkey(targetPubkey);
      pushOverlay('liveHistory');
    },
    [pushOverlay]
  );

  const pubkey = auth?.pubkey ?? null;
  const todayStr = getDefaultHinotoriDateString();
  const isHistoricalDateMode = mode === 'HINOTORI' && hinotoriDate !== todayStr;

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

  // 自分のフォローリスト（kind: 3）を取得
  useEffect(() => {
    let cancelled = false;

    if (!pubkey) {
      setFollowingPubkeys([]);
      setContactTags([]);
      setContactContent('');
      setIsContactsLoaded(true);
      return;
    }

    setIsContactsLoaded(false);
    const readRelays = Array.from(
      new Set([...getReadRelays(), ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
    );

    pool
      .querySync(readRelays, { kinds: [3], authors: [pubkey], limit: 5 } as any)
      .then((events) => {
        if (cancelled) return;
        const latest = Array.isArray(events)
          ? [...events].sort((a, b) => b.created_at - a.created_at)[0]
          : null;

        if (latest) {
          const tags = Array.isArray(latest.tags) ? latest.tags : [];
          const pTags = Array.from(
            new Set(
              tags
                .filter((t) => t[0] === 'p' && typeof t[1] === 'string' && t[1])
                .map((t) => t[1])
            )
          );
          setFollowingPubkeys(pTags);
          setContactTags(tags);
          setContactContent(typeof latest.content === 'string' ? latest.content : '');
        } else {
          setFollowingPubkeys([]);
          setContactTags([]);
          setContactContent('');
        }
      })
      .catch((err) => {
        console.error('フォローリスト取得エラー:', err);
      })
      .finally(() => {
        if (!cancelled) setIsContactsLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, [pubkey]);

  useEffect(() => {
    const targetBech32 = extractBech32FromUrl();
    if (!targetBech32) return;

    let decoded: ReturnType<typeof nip19.decode> | null = null;
    try {
      decoded = nip19.decode(targetBech32);
    } catch {
      return;
    }
    if (!decoded) return;

    resetUrlToHome();

    if (decoded.type === 'npub') {
      openProfileOverlay(decoded.data);
      return;
    }

    if (decoded.type === 'nprofile') {
      openProfileOverlay(decoded.data.pubkey);
      return;
    }

    const baseRelays = Array.from(
      new Set([...getReadRelays(), ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
    );

    if (decoded.type === 'note' || decoded.type === 'nevent') {
      const eventId = decoded.type === 'note' ? decoded.data : decoded.data.id;
      const extraRelays =
        decoded.type === 'nevent' && Array.isArray(decoded.data.relays)
          ? decoded.data.relays.map(normalizeRelayUrl).filter(Boolean)
          : [];
      const queryRelays = Array.from(new Set([...extraRelays, ...baseRelays]));

      pool
        .querySync(queryRelays, { ids: [eventId], limit: 1 } as any)
        .then((events) => {
          if (events && events[0]) {
            openThreadOverlay(events[0] as unknown as PostCardPost);
          }
        })
        .catch((err) => console.error('URLビーコン（note/nevent）取得失敗:', err));
      return;
    }

    if (decoded.type === 'naddr') {
      const { kind, pubkey: addrPubkey, identifier, relays: addrRelays } = decoded.data;
      const extraRelays = Array.isArray(addrRelays)
        ? addrRelays.map(normalizeRelayUrl).filter(Boolean)
        : [];
      const queryRelays = Array.from(new Set([...extraRelays, ...baseRelays]));

      pool
        .querySync(queryRelays, {
          kinds: [kind],
          authors: [addrPubkey],
          ...(identifier ? { '#d': [identifier] } : {}),
          limit: 1,
        } as any)
        .then((events) => {
          if (events && events[0]) {
            openThreadOverlay(events[0] as unknown as PostCardPost);
          } else {
            openProfileOverlay(addrPubkey);
          }
        })
        .catch((err) => console.error('URLビーコン（naddr）取得失敗:', err));
    }
  }, [openProfileOverlay, openThreadOverlay]);

  const {
    posts,
    pendingPosts,
    loadNewPosts,
    loadMoreHinotori,
    isLoadingMoreHinotori,
    loadNewerHinotori,
    isLoadingNewerHinotori,
    relays,
    userProfile,
  } = useNostrTimeline(
    pubkey,
    mode,
    isAtTop,
    hinotoriDate,
    hinotoriFocusTimestamp
  );
  const { notifications, loading: notificationsLoading } = useNostrNotifications(pubkey);

  // 空のタイムラインが一定時間続いたらスターターパックを表示する
  useEffect(() => {
    if (!pubkey || posts.length > 0) {
      setIsEmptyTimelineSettled(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setIsEmptyTimelineSettled(true);
    }, 2500);

    return () => window.clearTimeout(timer);
  }, [pubkey, posts.length, mode]);

  const handleFollowManyUsers = useCallback(
    async (targetPubkeys: string[]) => {
      if (!pubkey || !auth) return;

      const nextFollowing = Array.from(
        new Set([...followingPubkeys, ...targetPubkeys.filter(Boolean)])
      );
      const existingPTags = new Set(
        contactTags.filter((t) => t[0] === 'p' && t[1]).map((t) => t[1])
      );
      const nonPTags = contactTags.filter((t) => t[0] !== 'p');
      const mergedPTags = Array.from(new Set([...existingPTags, ...nextFollowing])).map(
        (pk) => ['p', pk]
      );

      const template = {
        kind: 3,
        created_at: Math.floor(Date.now() / 1000),
        tags: [...nonPTags, ...mergedPTags, buildClientTag()],
        content: contactContent,
      };

      const signed = await signNostrEvent(template, auth);
      if (!signed) {
        throw new Error('フォローリストの署名に失敗しました。');
      }

      const writeRelays = Array.from(
        new Set([...getWriteRelays(), ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
      );
      await Promise.allSettled(pool.publish(writeRelays, signed as any));

      setFollowingPubkeys(nextFollowing);
      setContactTags(signed.tags);
      loadNewPosts();
      loadMoreHinotori?.();
    },
    [pubkey, auth, followingPubkeys, contactTags, contactContent, loadNewPosts, loadMoreHinotori]
  );

  const handleFollowUser = useCallback(
    async (targetPubkey: string) => {
      await handleFollowManyUsers([targetPubkey]);
    },
    [handleFollowManyUsers]
  );

  const buildTimestampForDateAndClock = useCallback((dateStr: string) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const { hours, minutes, seconds } = hinotoriAnchorClockRef.current;
    const dt = new Date(y || 1970, (m || 1) - 1, d || 1, hours, minutes, seconds, 0);
    return Math.floor(dt.getTime() / 1000);
  }, []);

  const handleChangeHinotoriDate = useCallback(
    (nextDate: string) => {
      setHinotoriDate(nextDate);
      if (nextDate === getDefaultHinotoriDateString()) {
        setHinotoriFocusTimestamp(null);
        setMode('PHANTOM');
        window.scrollTo({ top: 0, behavior: 'auto' });
      } else {
        setHinotoriFocusTimestamp(buildTimestampForDateAndClock(nextDate));
        setMode('HINOTORI');
      }
    },
    [buildTimestampForDateAndClock]
  );

  const handleReturnToTodayPhantom = useCallback(() => {
    setHinotoriDate(getDefaultHinotoriDateString());
    setHinotoriFocusTimestamp(null);
    setMode('PHANTOM');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleJumpToSelectedDateSameTime = useCallback(() => {
    const currentDate = hinotoriDate || getDefaultHinotoriDateString();
    if (currentDate !== getDefaultHinotoriDateString()) {
      setHinotoriFocusTimestamp(buildTimestampForDateAndClock(currentDate));
      setMode('HINOTORI');
      return;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const boundaryTs = nowSec - BOUNDARY_30M_SECONDS;

    let bestOlderOrEqualTs: number | null = null;
    let oldestTs = Infinity;

    for (const p of posts) {
      const ts = p.repostedBy?.created_at ?? p.sortTimestamp ?? p.created_at;
      if (ts < oldestTs) {
        oldestTs = ts;
      }
      if (ts <= boundaryTs) {
        if (bestOlderOrEqualTs === null || ts > bestOlderOrEqualTs) {
          bestOlderOrEqualTs = ts;
        }
      }
    }

    const targetTs =
      bestOlderOrEqualTs !== null
        ? bestOlderOrEqualTs
        : Number.isFinite(oldestTs)
          ? oldestTs
          : boundaryTs;

    setHinotoriFocusTimestamp(targetTs);
    setMode('HINOTORI');

    if (posts.length === 0 || bestOlderOrEqualTs === null) {
      loadMoreHinotori?.();
    }
  }, [hinotoriDate, buildTimestampForDateAndClock, posts, loadMoreHinotori]);

  const handleHinotoriFocusApplied = useCallback(() => {
    if (hinotoriDate !== getDefaultHinotoriDateString()) {
      return;
    }
    setHinotoriFocusTimestamp(null);
  }, [hinotoriDate]);

  useEffect(() => {
    if (!isHistoricalDateMode && isAtTop && pendingPosts.length > 0) {
      loadNewPosts();
    }
  }, [isHistoricalDateMode, isAtTop, pendingPosts.length, loadNewPosts]);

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

  const handleSelectNotification = (item: NotificationItem) => {
    const isDirectPost = item.kind === 1 || item.kind === 1111;
    if (isDirectPost) {
      openThreadOverlay(item as unknown as PostCardPost);
      return;
    }
    if (item.targetEvent) {
      openThreadOverlay(item as unknown as PostCardPost);
      return;
    }
    const targetId = getNotificationTargetId(item);
    if (targetId) {
      openThreadOverlay({
        id: targetId,
        pubkey: '',
        created_at: 0,
        kind: 1,
        tags: [],
        content: '',
        sig: '',
      } as unknown as PostCardPost);
    }
  };

  const handleLogin = async () => {
    const returnPubkey = pendingProfileAfterAuth;
    const key = await loginWithNip07();
    if (key) {
      setAuth({ method: 'nip07', pubkey: key });
      setPendingProfileAfterAuth(null);
      if (returnPubkey) {
        openProfileOverlay(returnPubkey);
      }
    }
  };

  const handleLoginNosskey = async (mode: 'register' | 'authenticate' = 'authenticate') => {
    const returnPubkey = pendingProfileAfterAuth;
    const key = await loginWithNosskey(mode);
    if (key) {
      setAuth({ method: 'nosskey', pubkey: key });
      if (mode === 'register') {
        setHinotoriFocusTimestamp(null);
        setMode('PHANTOM');
        setPostDraftContent(INITIAL_INTRO_POST_TEXT);
        setIsPostFormOpen(true);
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
      setPendingProfileAfterAuth(null);
      if (returnPubkey) {
        openProfileOverlay(returnPubkey);
      }
    }
  };

  const handleCreatePasskeyAccount = async ({
    publishProfile,
  }: {
    username: string;
    publishProfile: (authData: StoredAuth) => Promise<void>;
  }): Promise<StoredAuth | null> => {
    const key = await loginWithNosskey('register');
    if (!key) {
      return null;
    }
    const nextAuth: StoredAuth = { method: 'nosskey', pubkey: key };
    await publishProfile(nextAuth);
    return nextAuth;
  };

  const handlePrivateKeyLoginSuccess = ({
    pubkey: derivedPubkey,
    privkeyHex,
  }: {
    pubkey: string;
    privkeyHex: string;
  }) => {
    const returnPubkey = pendingProfileAfterAuth;
    setAuth(
      privkeyHex
        ? { method: 'nsec', pubkey: derivedPubkey, privkeyHex }
        : { method: 'nip07', pubkey: derivedPubkey }
    );
    setPendingProfileAfterAuth(null);
    if (returnPubkey) {
      openProfileOverlay(returnPubkey);
    }
  };

  const handleCreateAccountSuccess = ({
    auth: createdAuth,
  }: {
    pubkey: string;
    privkeyHex?: string;
    auth: StoredAuth;
  }) => {
    const returnPubkey = pendingProfileAfterAuth;
    setHinotoriFocusTimestamp(null);
    setMode('PHANTOM');
    setAuth(createdAuth);
    setPostDraftContent(INITIAL_INTRO_POST_TEXT);
    setIsPostFormOpen(true);
    setPendingProfileAfterAuth(null);
    if (returnPubkey) {
      openProfileOverlay(returnPubkey);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleLogout = () => {
    setAuth(null);
    setFollowingPubkeys([]);
    setContactTags([]);
    setContactContent('');
    setLiveHistoryTargetPubkey(null);
    setOverlayStack([]);
    resetUrlToHome();
  };

  const themeClasses = {
    PHANTOM: {
      light: 'bg-sky-50 text-slate-900',
      dark: 'bg-slate-950 text-slate-100',
    },
    HINOTORI: {
      light: 'bg-orange-50 text-slate-900',
      dark: 'bg-stone-950 text-orange-50',
    },
  }[mode][theme];

  const shouldShowStarterPackOnEmpty =
    Boolean(pubkey) &&
    posts.length === 0 &&
    !isHistoricalDateMode &&
    isContactsLoaded &&
    (followingPubkeys.length === 0 || isEmptyTimelineSettled);

  return (
    <div className={`min-h-screen overflow-x-clip ${themeClasses}`}>
      <div
        ref={scrollContainerRef}
        className="max-w-xl mx-auto min-h-screen border-x border-slate-200/70 dark:border-white/10 flex flex-col relative overflow-x-clip"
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
              openProfileOverlay(pubkey, userProfile);
            }
          }}
          onOpenNotifications={handleOpenNotifications}
          hasUnread={hasUnread}
          onPostToForm={(draftText) => {
            setPostDraftContent(draftText);
            setIsPostFormOpen(true);
          }}
          hinotoriDate={hinotoriDate}
          onChangeHinotoriDate={handleChangeHinotoriDate}
          onSelectPhantom={handleReturnToTodayPhantom}
          onSelectHinotori={handleJumpToSelectedDateSameTime}
        />

        <main className="flex-1 flex flex-col min-w-0">
          {!pubkey && (
            <LoginView
              theme={theme}
              onLoginNip07={handleLogin}
              onLoginNosskey={handleLoginNosskey}
              onOpenPrivateKeyModal={() => setIsPrivateKeyModalOpen(true)}
              onOpenCreateAccount={() => setIsCreateAccountModalOpen(true)}
            />
          )}

          {pubkey && posts.length === 0 && !shouldShowStarterPackOnEmpty && (
            <div className="p-8 text-center text-xs opacity-70">
              タイムラインを読み込み中...
            </div>
          )}

          {shouldShowStarterPackOnEmpty && (
            <div className="p-4">
              <StarterPackCard
                myPubkey={pubkey}
                followingPubkeys={followingPubkeys}
                mode={mode}
                isDark={theme === 'dark'}
                onFollow={handleFollowUser}
                onFollowMany={handleFollowManyUsers}
                onOpenProfile={(targetPk) => openProfileOverlay(targetPk, null)}
              />
            </div>
          )}

          {pubkey && posts.length > 0 && (
            <Timeline
              posts={posts}
              pendingPosts={isHistoricalDateMode ? [] : pendingPosts}
              hideNewPostsBanner={isHistoricalDateMode}
              onLoadNew={loadNewPosts}
              onAtTopChange={setIsAtTop}
              onAutoModeChange={setMode}
              onOpenThread={openThreadOverlay}
              onSelectHashtag={openHashtagOverlay}
              onSelectUser={openProfileOverlay}
              onOpenComposer={() => {
                setPostDraftContent('');
                setIsPostFormOpen(true);
              }}
              onLoadMoreFromPhantom={handleJumpToSelectedDateSameTime}
              onJumpToTop={handleJumpToSelectedDateSameTime}
              onReturnToToday={handleReturnToTodayPhantom}
              onLoadMoreHinotori={loadMoreHinotori}
              isLoadingMoreHinotori={isLoadingMoreHinotori}
              onLoadMoreNewerHinotori={loadNewerHinotori}
              isLoadingNewerHinotori={isLoadingNewerHinotori}
              hinotoriDate={hinotoriDate}
              hinotoriFocusTimestamp={hinotoriFocusTimestamp}
              onHinotoriFocusApplied={handleHinotoriFocusApplied}
              mode={mode}
              auth={auth}
              isDark={theme === 'dark'}
              followingPubkeys={followingPubkeys}
              onFollowUser={handleFollowUser}
              onFollowManyUsers={handleFollowManyUsers}
            />
          )}

          {pubkey && posts.length === 0 && mode === 'PHANTOM' && (
            <div className="fixed bottom-6 right-6 lg:right-auto lg:left-[calc(50%+20rem)] lg:bottom-6 z-40">
              <button
                type="button"
                onClick={() => {
                  setPostDraftContent('');
                  setIsPostFormOpen(true);
                }}
                aria-label="投稿する"
                title="投稿する"
                className="w-14 h-14 bg-blue-600 hover:bg-blue-500 text-white rounded-full shadow-2xl overflow-hidden flex items-center justify-center transition-all duration-200 active:scale-95 hover:scale-105 cursor-pointer"
              >
                <img
                  src="/178.png"
                  alt=""
                  className="w-full h-full object-cover rounded-full pointer-events-none select-none"
                />
              </button>
            </div>
          )}
        </main>

        <div className="relative" style={{ zIndex: getOverlayZIndex('thread') }}>
          <ThreadModal
            post={selectedThreadPost}
            onClose={() => {
              setSelectedThreadPost(null);
              removeOverlay('thread');
              resetUrlToHome();
            }}
            onSelectHashtag={openHashtagOverlay}
            onOpenThread={(targetPost) => openThreadOverlay(targetPost as PostCardPost)}
            onSelectUser={(targetPubkey, targetProfile) =>
              openProfileOverlay(targetPubkey, targetProfile as any)
            }
            mode={mode}
            theme={theme}
            auth={auth}
          />
        </div>

        <div className="relative" style={{ zIndex: getOverlayZIndex('hashtag') }}>
          <HashtagModal
            hashtag={selectedHashtag}
            onClose={() => {
              setSelectedHashtag(null);
              removeOverlay('hashtag');
            }}
            onSelectHashtag={openHashtagOverlay}
            onOpenThread={(targetPost) => openThreadOverlay(targetPost as PostCardPost)}
            onSelectUser={(targetPubkey, targetProfile) =>
              openProfileOverlay(targetPubkey, targetProfile as any)
            }
            mode={mode}
            theme={theme}
            auth={auth}
          />
        </div>

        <PrivateKeyLoginModal
          isOpen={isPrivateKeyModalOpen}
          onClose={() => {
            setIsPrivateKeyModalOpen(false);
            setPendingProfileAfterAuth(null);
          }}
          onSuccess={handlePrivateKeyLoginSuccess}
        />

        <CreateAccountModal
          isOpen={isCreateAccountModalOpen}
          onClose={() => {
            setIsCreateAccountModalOpen(false);
            setPendingProfileAfterAuth(null);
          }}
          theme={theme}
          onCreatePasskey={handleCreatePasskeyAccount}
          onSuccess={handleCreateAccountSuccess}
        />

        <PostForm
          isOpen={isPostFormOpen}
          onClose={() => {
            setIsPostFormOpen(false);
            setPostDraftContent('');
          }}
          pubkey={pubkey}
          auth={auth}
          initialContent={postDraftContent}
        />

        <div className="relative" style={{ zIndex: getOverlayZIndex('profile') }}>
          <ProfileModal
            isOpen={Boolean(profileTarget?.pubkey)}
            pubkey={profileTarget?.pubkey ?? null}
            auth={auth}
            mode={mode}
            initialProfile={profileTarget?.initialProfile}
            badgeRefreshKey={badgeRefreshKey}
            onClose={() => {
              setProfileTarget(null);
              removeOverlay('profile');
              resetUrlToHome();
            }}
            onOpenSettings={() => setIsSettingsOpen(true)}
            onOpenLiveHistory={(targetPubkey) => openLiveHistoryOverlay(targetPubkey)}
            onOpenLogin={() => {
              const targetPk = profileTarget?.pubkey ?? null;
              setPendingProfileAfterAuth(targetPk);
              setProfileTarget(null);
              removeOverlay('profile');
              setIsPrivateKeyModalOpen(true);
            }}
            onOpenCreateAccount={() => {
              const targetPk = profileTarget?.pubkey ?? null;
              setPendingProfileAfterAuth(targetPk);
              setProfileTarget(null);
              removeOverlay('profile');
              setIsCreateAccountModalOpen(true);
            }}
            onSelectHashtag={openHashtagOverlay}
            onOpenThread={(targetPost: PostCardPost) => openThreadOverlay(targetPost)}
            onSelectUser={(targetPubkey: string, targetProfile?: any) =>
              openProfileOverlay(targetPubkey, targetProfile as any)
            }
            isDark={theme === 'dark'}
          />
        </div>

        <div className="relative" style={{ zIndex: getOverlayZIndex('liveHistory') }}>
          <MyLiveHistory
            isOpen={Boolean(liveHistoryTargetPubkey)}
            targetPubkey={liveHistoryTargetPubkey}
            auth={auth}
            mode={mode}
            isDark={theme === 'dark'}
            onClose={() => {
              setLiveHistoryTargetPubkey(null);
              removeOverlay('liveHistory');
            }}
          />
        </div>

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
          onSelectNotification={handleSelectNotification}
          auth={auth}
          onBadgeAssigned={() => setBadgeRefreshKey((k) => k + 1)}
        />
      </div>
    </div>
  );
}
