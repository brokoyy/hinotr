import React from 'react';
import { nip19 } from 'nostr-tools';
import type { AppMode, Theme } from '../types/nostr';
import type { UserProfile } from '../hooks/useNostrTimeline';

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

  const formatNpub = (hexKey: string) => {
    try {
      const npub = nip19.npubEncode(hexKey);
      return `@${npub.slice(0, 12)}...${npub.slice(-8)}`;
    } catch (e) {
      return `@${hexKey.slice(0, 8)}...${hexKey.slice(-8)}`;
    }
  };

  return (
    <header
      className={`sticky top-0 z-30 backdrop-blur-md transition-colors duration-300 border-b px-4 py-3 flex items-center justify-between ${
        isDark
          ? 'bg-slate-950/90 border-white/10 text-white'
          : 'bg-white/90 border-gray-200 text-gray-900 shadow-sm'
      }`}
    >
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
    </header>
  );
};
