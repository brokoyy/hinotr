import React, { useState, useMemo, useEffect } from 'react';
import { nip19 } from 'nostr-tools';
import { Disc3, Calendar, ChevronDown, X } from 'lucide-react';
import type { AppMode, Theme } from '../types/nostr';
import type { UserProfile } from '../hooks/useNostrTimeline';
import { BZ_RELEASES, type BzReleaseItem } from '../data/bzReleases';
import {
  loadProfilePicturesSetting,
  AVATAR_SETTINGS_CHANGED_EVENT,
} from '../lib/avatarSettings';
import { DummyAvatar } from './DummyAvatar';
import { DatePickerModal } from './DatePickerModal';

interface HeaderProps {
  mode: AppMode;
  setMode?: (mode: AppMode) => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  pubkey: string | null;
  userProfile?: UserProfile | null;
  onLogin?: () => void;
  onOpenSettings: () => void;
  onOpenNotifications?: () => void;
  hasUnread?: boolean;
  onPostToForm?: (text: string) => void;
  hinotoriDate?: string;
  onChangeHinotoriDate?: (dateStr: string) => void;
  onSelectPhantom?: () => void;
  onSelectHinotori?: () => void;
  onScrollToTop?: () => void;
}

const MIN_HINOTORI_DATE = '2020-01-01';

function getTodayMmDd(): string {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${mm}-${dd}`;
}

function getTodayIsoDate(): string {
  const now = new Date();
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatReleaseLine(item: BzReleaseItem): string {
  const artistPrefix = item.artist && item.artist !== "B'z" ? `[${item.artist}] ` : '';
  return `${item.year}年 ${artistPrefix}『${item.title}』 (${item.category})`;
}

function buildSinglePostDraft(item: BzReleaseItem): string {
  const artistPrefix = item.artist && item.artist !== "B'z" ? `[${item.artist}] ` : '';
  return `今日のB'zは… ${item.year}年 ${artistPrefix}『${item.title}』 (${item.category}) の発売日！\n#hinotr`;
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
  hinotoriDate,
  onChangeHinotoriDate,
  onSelectPhantom,
  onSelectHinotori,
  onScrollToTop,
}) => {
  const isDark = theme === 'dark';

  const todayReleases = useMemo<BzReleaseItem[]>(() => {
    const mmdd = getTodayMmDd();
    return BZ_RELEASES.filter((item) => item.mmdd === mmdd);
  }, []);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDateModalOpen, setIsDateModalOpen] = useState(false);
  const [loadProfilePictures, setLoadProfilePictures] = useState<boolean>(() =>
    loadProfilePicturesSetting()
  );

  useEffect(() => {
    const handleAvatarSettingChanged = (event: Event) => {
      const customEvent = event as CustomEvent<boolean>;
      if (typeof customEvent.detail === 'boolean') {
        setLoadProfilePictures(customEvent.detail);
      } else {
        setLoadProfilePictures(loadProfilePicturesSetting());
      }
    };

    window.addEventListener(AVATAR_SETTINGS_CHANGED_EVENT, handleAvatarSettingChanged);
    return () => {
      window.removeEventListener(AVATAR_SETTINGS_CHANGED_EVENT, handleAvatarSettingChanged);
    };
  }, []);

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

  const handleSelectItemToPost = (item: BzReleaseItem) => {
    if (!onPostToForm) return;
    onPostToForm(buildSinglePostDraft(item));
    setIsModalOpen(false);
  };

  const handlePhantomClick = () => {
    if (onSelectPhantom) {
      onSelectPhantom();
      return;
    }
    setMode?.('PHANTOM');
    if (onScrollToTop) {
      onScrollToTop();
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleHinotoriClick = () => {
    if (onSelectHinotori) {
      onSelectHinotori();
      return;
    }
    setMode?.('HINOTORI');
  };

  const todayIso = getTodayIsoDate();
  const activeHinotoriDate = hinotoriDate || todayIso;
  const isHinotori = mode === 'HINOTORI';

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
        className={`sticky top-0 z-30 backdrop-blur-md border-b px-4 py-2.5 flex flex-col gap-2 ${
          isDark
            ? 'bg-slate-950/90 border-white/10 text-white'
            : 'bg-white/90 border-gray-200 text-gray-900 shadow-sm'
        }`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-bold tracking-tight">hinotr</h1>
          </div>

          {/* モード切り替え＆ジャンプタブ */}
          <div
            role="group"
            aria-label={`現在のモード: ${mode}`}
            className={`relative grid grid-cols-2 p-1 rounded-xl text-xs font-semibold border select-none ${
              isDark
                ? 'bg-black/30 border-white/10'
                : 'bg-gray-100 border-gray-200'
            }`}
          >
            {/* スライドする背景ピル */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-0.25rem)] rounded-lg transition-transform duration-300 ease-out ${
                isHinotori ? 'translate-x-full' : 'translate-x-0'
              } ${
                isDark
                  ? 'bg-white/20'
                  : 'bg-white shadow-sm'
              }`}
            />

            <button
              type="button"
              onClick={handlePhantomClick}
              className={`relative z-10 px-3 py-1.5 text-center rounded-lg transition-colors duration-300 cursor-pointer ${
                !isHinotori
                  ? isDark
                    ? 'text-blue-400 font-bold'
                    : 'text-blue-600 font-bold'
                  : isDark
                  ? 'text-gray-400 hover:text-gray-200'
                  : 'text-gray-500 hover:text-gray-800'
              }`}
            >
              PHANTOM
            </button>
            <button
              type="button"
              onClick={handleHinotoriClick}
              className={`relative z-10 px-3 py-1.5 text-center rounded-lg transition-colors duration-300 cursor-pointer ${
                isHinotori
                  ? isDark
                    ? 'text-orange-400 font-bold'
                    : 'text-orange-600 font-bold'
                  : isDark
                  ? 'text-gray-400 hover:text-gray-200'
                  : 'text-gray-500 hover:text-gray-800'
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
                {loadProfilePictures && userProfile?.picture ? (
                  <img
                    src={userProfile.picture}
                    alt="Profile"
                    className="w-7 h-7 rounded-full object-cover"
                  />
                ) : (
                  <DummyAvatar
                    pubkey={pubkey}
                    alt="Profile"
                    className="w-7 h-7 rounded-full object-cover"
                  />
                )}
                <span className="text-xs font-mono opacity-80 hidden sm:inline">
                  {formatNpub(pubkey)}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* PHANTOMモード：今日のB'zは… */}
        {mode === 'PHANTOM' ? (
          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className={`hinotr-bz-row w-full min-h-[36px] flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border min-w-0 text-left transition cursor-pointer select-none ${
              isDark
                ? 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-gray-200'
                : 'bg-gray-50 hover:bg-gray-100 border-gray-200/80 text-gray-700'
            }`}
            title="タップして詳細を表示"
          >
            <Disc3
              size={14}
              strokeWidth={2}
              className="flex-shrink-0 text-blue-400"
            />
            <span className="font-bold flex-shrink-0 whitespace-nowrap opacity-85">
              今日のB'zは…
            </span>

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
        ) : (
          /* HINOTORIモード：2020/01/01以降の指定年月日に戻れるカレンダー選択UI */
          <div
            className={`w-full min-h-[36px] flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border ${
              isDark
                ? 'bg-white/[0.04] border-white/10 text-gray-200'
                : 'bg-gray-50 border-gray-200/80 text-gray-700'
            }`}
          >
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsDateModalOpen(true)}
                className="flex items-center gap-1.5 font-bold whitespace-nowrap opacity-90 cursor-pointer"
              >
                <Calendar size={14} strokeWidth={2} className="flex-shrink-0 text-orange-400" />
                <span>日付を指定：</span>
              </button>
              <button
                type="button"
                onClick={() => setIsDateModalOpen(true)}
                className={`px-2.5 py-0.5 rounded border text-xs font-mono flex items-center gap-1.5 transition cursor-pointer focus:outline-none focus:border-orange-400 ${
                  isDark
                    ? 'bg-slate-900 hover:bg-slate-800 border-white/15 text-white'
                    : 'bg-white hover:bg-gray-50 border-gray-300 text-gray-900'
                }`}
              >
                <span>{activeHinotoriDate.replace(/-/g, '/')}</span>
                <ChevronDown size={13} className="opacity-65" />
              </button>
            </div>

            {activeHinotoriDate !== todayIso && onChangeHinotoriDate && (
              <button
                type="button"
                onClick={() => onChangeHinotoriDate(todayIso)}
                className="text-[11px] font-bold text-blue-500 hover:underline cursor-pointer whitespace-nowrap"
              >
                今日へ戻る
              </button>
            )}
          </div>
        )}
      </header>

      {/* HINOTORI日付選択モーダル */}
      <DatePickerModal
        isOpen={isDateModalOpen}
        value={activeHinotoriDate}
        minDate={MIN_HINOTORI_DATE}
        maxDate={todayIso}
        onChange={(nextDate) => {
          const clamped = nextDate < MIN_HINOTORI_DATE ? MIN_HINOTORI_DATE : nextDate;
          onChangeHinotoriDate?.(clamped);
        }}
        onClose={() => setIsDateModalOpen(false)}
        isDark={isDark}
      />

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
                <Disc3 size={16} className="text-blue-400" />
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
              <div className="flex flex-col gap-2.5 max-h-80 overflow-y-auto pr-1">
                {todayReleases.map((item, idx) => (
                  <button
                    key={`${item.year}-${item.title}-${idx}`}
                    type="button"
                    onClick={() => handleSelectItemToPost(item)}
                    disabled={!onPostToForm}
                    className={`w-full p-3 rounded-xl border space-y-1.5 text-left transition ${
                      onPostToForm
                        ? isDark
                          ? 'bg-slate-950/80 hover:bg-slate-800/90 border-white/10 hover:border-blue-500/50 cursor-pointer'
                          : 'bg-gray-50 hover:bg-blue-50/70 border-gray-200 hover:border-blue-300 cursor-pointer'
                        : isDark
                        ? 'bg-slate-950/80 border-white/10'
                        : 'bg-gray-50 border-gray-200'
                    }`}
                  >
                    <div className="text-xs opacity-75">
                      {item.year}年 ・ {item.category}
                      {item.artist && item.artist !== "B'z" ? ` ・ ${item.artist}` : ''}
                    </div>
                    <div className="text-sm font-bold leading-snug">
                      『{item.title}』
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="py-6 text-center text-sm opacity-70">
                今日のリリース作品はありません
              </div>
            )}

            <div className="flex items-center justify-end pt-2">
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
            </div>
          </div>
        </div>
      )}
    </>
  );
};
