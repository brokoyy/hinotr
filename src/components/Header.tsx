import React, { useState, useMemo } from 'react';
import { nip19 } from 'nostr-tools';
import { Disc3 } from 'lucide-react';
import type { AppMode, Theme } from '../types/nostr';
import type { UserProfile } from '../hooks/useNostrTimeline';
import { BZ_RELEASES, type BzReleaseItem } from '../data/bzReleases';

interface HeaderProps {
  mode: AppMode;
  setMode: (mode: AppMode) => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  pubkey: string | null;
  userProfile?: UserProfile | null;
  onLogin?: () => void;
  onOpenSettings: () => void;
  onOpenNotifications?: () => void;
  hasUnread?: boolean;
}

function getTodayMmDd(): string {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${mm}-${dd}`;
}

export const Header: React.FC<HeaderProps> = ({
  mode,
  setMode,
  theme,
  pubkey,
  userProfile,
  onOpenSettings,
  onOpenNotifications,
  hasUnread = false,
}) => {
  const isDark = theme === 'dark';

  const todayReleases = useMemo<BzReleaseItem[]>(() => {
    const mmdd = getTodayMmDd();
    return BZ_RELEASES.filter((item) => item.mmdd === mmdd);
  }, []);

  const [releaseIndex, setReleaseIndex] = useState(0);

  const currentRelease =
    todayReleases.length > 0
      ? todayReleases[releaseIndex % todayReleases.length]
      : null;

  const handleCycleRelease = () => {
    if (todayReleases.length <= 1) return;
    setReleaseIndex((prev) => (prev + 1) % todayReleases.length);
  };

  const formatNpub = (hexKey: string) => {
    try {
      const npub = nip19.npubEncode(hexKey);
      return `@${npub.slice(0, 12)}...${npub.slice(-8)}`;
    } catch (e) {
      return `@${hexKey.slice(0, 8)}...${hexKey.slice(-8)}`;
    }
  };

  const releaseLabel = currentRelease
    ? `今日のB'zは… ${currentRelease.year}年『${currentRelease.title}』(${currentRelease.category})`
    : `今日のB'zは… リリース作品なし`;

  return (
    <header
      className={`sticky top-0 z-30 backdrop-blur-md transition-colors duration-300 border-b px-4 py-2.5 flex flex-col gap-2 ${
        isDark
          ? 'bg-slate-950/90 border-white/10 text-white'
          : 'bg-white/90 border-gray-200 text-gray-900 shadow-sm'
      }`}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-bold tracking-tight">hinotr</h1>
        </div>

        {/* モード切り替えタブ */}
        <div
          className={`flex items-center p-1 rounded-xl text-xs font-semibold border ${
            isDark
              ? 'bg-black/30 border-white/10'
              : 'bg-gray-100 border-gray-200'
          }`}
        >
          <button
            onClick={() => setMode('PHANTOM')}
            className={`px-3 py-1.5 rounded-lg transition-all ${
              mode === 'PHANTOM'
                ? isDark
                  ? 'bg-white/20 text-blue-400 font-bold'
                  : 'bg-white text-blue-600 shadow-sm font-bold'
                : isDark
                ? 'text-gray-400 hover:text-white'
                : 'text-gray-500 hover:text-gray-900'
            }`}
          >
            PHANTOM
          </button>
          <button
            onClick={() => setMode('HINOTORI')}
            className={`px-3 py-1.5 rounded-lg transition-all ${
              mode === 'HINOTORI'
                ? isDark
                  ? 'bg-white/20 text-orange-400 font-bold'
                  : 'bg-white text-orange-600 shadow-sm font-bold'
                : isDark
                ? 'text-gray-400 hover:text-white'
                : 'text-gray-500 hover:text-gray-900'
            }`}
          >
            HINOTORI
          </button>
        </div>

        <div className="flex items-center gap-2">
          {/* 通知ボタン */}
          <button
            onClick={onOpenNotifications}
            aria-label="通知"
            className={`p-1.5 text-sm rounded-xl transition border relative flex items-center justify-center ${
              hasUnread
                ? isDark
                  ? 'bg-orange-500/20 border-orange-500/50 text-orange-400 animate-pulse'
                  : 'bg-orange-100 border-orange-300 text-orange-600 animate-pulse shadow-sm'
                : isDark
                ? 'bg-white/10 hover:bg-white/20 text-white border-white/10'
                : 'bg-gray-100 hover:bg-gray-200 text-gray-800 border-gray-200'
            }`}
            title="通知"
          >
            <img
              src="/phantom.png"
              alt=""
              className="w-6 h-6 object-contain rounded-full pointer-events-none select-none"
            />
            {hasUnread && (
              <span className="absolute top-1 right-1 w-2 h-2 bg-orange-500 rounded-full animate-ping" />
            )}
          </button>

          {/* ログイン後のプロフィール＆設定ボタン */}
          {pubkey && (
            <button
              onClick={onOpenSettings}
              className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl transition border ${
                isDark
                  ? 'bg-white/10 hover:bg-white/20 border-white/10'
                  : 'bg-gray-100 hover:bg-gray-200 border-gray-200'
              }`}
              title="設定"
            >
              {userProfile?.picture ? (
                <img
                  src={userProfile.picture}
                  alt="Profile"
                  className="w-7 h-7 rounded-full object-cover"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-slate-300 dark:bg-slate-700 animate-pulse" />
              )}
              <span className="text-xs font-mono opacity-80 hidden sm:inline">
                {formatNpub(pubkey)}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* 今日のB'zは…（同日リリース作品表示） */}
      <div
        onClick={handleCycleRelease}
        title={
          todayReleases.length > 1
            ? `${releaseLabel}（タップで他の同日リリースを表示: ${releaseIndex + 1}/${todayReleases.length}）`
            : releaseLabel
        }
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] border min-w-0 ${
          todayReleases.length > 1 ? 'cursor-pointer' : ''
        } ${
          isDark
            ? 'bg-white/[0.04] border-white/10 text-gray-200'
            : 'bg-gray-50 border-gray-200/80 text-gray-700'
        }`}
      >
        <Disc3
          size={13}
          strokeWidth={2}
          className={`flex-shrink-0 ${
            mode === 'PHANTOM' ? 'text-blue-400' : 'text-orange-500'
          }`}
        />
        <span className="font-bold flex-shrink-0 opacity-80">今日のB'zは…</span>
        {currentRelease ? (
          <span className="truncate">
            <span className="font-mono opacity-75 mr-1">{currentRelease.year}年</span>
            <span className="font-semibold">『{currentRelease.title}』</span>
            <span className="opacity-65 ml-1">({currentRelease.category})</span>
            {todayReleases.length > 1 && (
              <span className="ml-1.5 text-[10px] opacity-60">
                [{releaseIndex + 1}/{todayReleases.length}]
              </span>
            )}
          </span>
        ) : (
          <span className="opacity-60 truncate">リリース作品なし</span>
        )}
      </div>
    </header>
  );
};
