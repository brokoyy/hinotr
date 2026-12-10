import React, { useState, useMemo } from 'react';
import { nip19 } from 'nostr-tools';
import { Disc3, X, Send } from 'lucide-react';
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
  onPostToForm?: (text: string) => void;
}

function getTodayMmDd(): string {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${mm}-${dd}`;
}

function formatReleaseLine(item: BzReleaseItem): string {
  const artistPrefix = item.artist && item.artist !== "B'z" ? `[${item.artist}] ` : '';
  return `${item.year}年 ${artistPrefix}『${item.title}』 (${item.category})`;
}

function buildPostDraft(items: BzReleaseItem[]): string {
  const now = new Date();
  const dateLabel = `${now.getMonth() + 1}/${now.getDate()}`;
  return items
    .map((item) => {
      const artistPrefix = item.artist && item.artist !== "B'z" ? `[${item.artist}] ` : '';
      return `今日のB'zは…（${dateLabel}） ${item.year}年 ${artistPrefix}『${item.title}』 (${item.category}) の発売日！`;
    })
    .join('\n');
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
  onPostToForm,
}) => {
  const isDark = theme === 'dark';

  const todayReleases = useMemo<BzReleaseItem[]>(() => {
    const mmdd = getTodayMmDd();
    return BZ_RELEASES.filter((item) => item.mmdd === mmdd);
  }, []);

  const [isModalOpen, setIsModalOpen] = useState(false);

  const formatNpub = (hexKey: string) => {
    try {
      const npub = nip19.npubEncode(hexKey);
      return `@${npub.slice(0, 12)}...${npub.slice(-8)}`;
    } catch (e) {
      return `@${hexKey.slice(0, 8)}...${hexKey.slice(-8)}`;
    }
  };

  const scrollText =
    todayReleases.length > 0
      ? todayReleases.map(formatReleaseLine).join(' ／ ')
      : '今日のリリース作品はありません';

  const handlePostClick = (targetItems: BzReleaseItem[]) => {
    if (targetItems.length === 0) return;
    const draft = buildPostDraft(targetItems);
    onPostToForm?.(draft);
    setIsModalOpen(false);
  };

  return (
    <>
      <style>{`
        @keyframes hinotr-bz-ticker {
          0% {
            transform: translate3d(0%, 0, 0);
          }
          100% {
            transform: translate3d(-50%, 0, 0);
          }
        }
        .hinotr-bz-ticker-track {
          display: inline-flex;
          width: max-content;
          animation: hinotr-bz-ticker 18s linear infinite;
          will-change: transform;
        }
        .hinotr-bz-row:hover .hinotr-bz-ticker-track {
          animation-play-state: paused;
        }
        @media (prefers-reduced-motion: reduce) {
          .hinotr-bz-ticker-track {
            animation: none;
            transform: none;
          }
        }
      `}</style>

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

        {/* 今日のB'zは…（左ラベル固定・右側のみ電光掲示板・1行全体タップで詳細ウィンドウ） */}
        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          className={`hinotr-bz-row w-full flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] border min-w-0 text-left transition cursor-pointer select-none ${
            isDark
              ? 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-gray-200'
              : 'bg-gray-50 hover:bg-gray-100 border-gray-200/80 text-gray-700'
          }`}
          title="タップして詳細を表示"
        >
          <Disc3
            size={13}
            strokeWidth={2}
            className={`flex-shrink-0 ${
              mode === 'PHANTOM' ? 'text-blue-400' : 'text-orange-500'
            }`}
          />
          <span className="font-bold flex-shrink-0 whitespace-nowrap opacity-85">
            今日のB'zは…
          </span>

          {/* 右側スクロール枠 */}
          <div className="flex-1 min-w-0 overflow-hidden whitespace-nowrap">
            {todayReleases.length > 0 ? (
              <div className="hinotr-bz-ticker-track">
                <span className="pr-10">{scrollText}</span>
                <span className="pr-10" aria-hidden="true">
                  {scrollText}
                </span>
              </div>
            ) : (
              <span className="opacity-60">リリース作品なし</span>
            )}
          </div>
        </button>
      </header>

      {/* 「今日のB'zは…」詳細ウィンドウ */}
      {isModalOpen && (
        <div
          onClick={() => setIsModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-2xl border p-5 shadow-xl space-y-4 ${
              isDark
                ? 'bg-slate-900 border-white/15 text-white'
                : 'bg-white border-gray-200 text-gray-900'
            }`}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <Disc3
                  size={16}
                  className={mode === 'PHANTOM' ? 'text-blue-400' : 'text-orange-500'}
                />
                <h3 className="text-base font-bold">今日のB'zは…</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-full hover:bg-white/10 opacity-75 hover:opacity-100 transition"
                aria-label="閉じる"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {todayReleases.length > 0 ? (
              <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                {todayReleases.map((item, idx) => (
                  <div
                    key={`${item.year}-${item.title}-${idx}`}
                    className={`p-3 rounded-xl border space-y-1.5 ${
                      isDark
                        ? 'bg-slate-950/80 border-white/10'
                        : 'bg-gray-50 border-gray-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs opacity-75">
                      <span>
                        {item.year}年 ・ {item.category}
                        {item.artist && item.artist !== "B'z" ? ` ・ ${item.artist}` : ''}
                      </span>
                      {onPostToForm && (
                        <button
                          type="button"
                          onClick={() => handlePostClick([item])}
                          className="text-[11px] font-bold text-blue-400 hover:underline flex-shrink-0 cursor-pointer"
                        >
                          これだけ投稿
                        </button>
                      )}
                    </div>
                    <div className="text-sm font-bold leading-snug">
                      『{item.title}』
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-6 text-center text-sm opacity-70">
                今日のリリース作品はありません
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  isDark
                    ? 'bg-white/10 hover:bg-white/20 text-gray-200'
                    : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                }`}
              >
                閉じる
              </button>
              {todayReleases.length > 0 && onPostToForm && (
                <button
                  type="button"
                  onClick={() => handlePostClick(todayReleases)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  投稿する
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
