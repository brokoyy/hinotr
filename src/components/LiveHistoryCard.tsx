import { Trash2 } from 'lucide-react';
import type { AppMode } from '../types/nostr';
import type { LiveCategory } from '../types/liveHistoryTypes';
import type { LiveHistoryEntry } from '../utils/liveHistoryStorage';

export interface LiveHistoryCardProps {
  entry: LiveHistoryEntry;
  mode: AppMode;
  isDark: boolean;
  canDelete?: boolean;
  onDelete?: (entry: LiveHistoryEntry) => void;
}

const CATEGORY_LABEL: Record<LiveCategory, string> = {
  'live-gym': 'LIVE-GYM',
  showcase: 'Showcase',
  'bz-presents': "B'z presents",
  'koshi-inaba': 'Koshi Inaba',
  'tak-matsumoto': 'Tak Matsumoto',
  other: 'その他',
};

function getCategoryAccent(category: LiveCategory, mode: AppMode, isDark: boolean) {
  switch (category) {
    case 'live-gym':
      return mode === 'HINOTORI'
        ? {
            stubBg: isDark ? 'bg-orange-500/20' : 'bg-orange-100',
            stubText: isDark ? 'text-orange-300' : 'text-orange-700',
            badge: isDark
              ? 'bg-orange-500/20 text-orange-300 border-orange-400/30'
              : 'bg-orange-100 text-orange-800 border-orange-300',
            border: isDark ? 'border-orange-500/30' : 'border-orange-200',
          }
        : {
            stubBg: isDark ? 'bg-sky-500/20' : 'bg-sky-100',
            stubText: isDark ? 'text-sky-300' : 'text-sky-700',
            badge: isDark
              ? 'bg-sky-500/20 text-sky-300 border-sky-400/30'
              : 'bg-sky-100 text-sky-800 border-sky-300',
            border: isDark ? 'border-sky-500/30' : 'border-sky-200',
          };
    case 'showcase':
      return {
        stubBg: isDark ? 'bg-emerald-500/20' : 'bg-emerald-100',
        stubText: isDark ? 'text-emerald-300' : 'text-emerald-700',
        badge: isDark
          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
          : 'bg-emerald-100 text-emerald-800 border-emerald-300',
        border: isDark ? 'border-emerald-500/30' : 'border-emerald-200',
      };
    case 'bz-presents':
      return {
        stubBg: isDark ? 'bg-purple-500/20' : 'bg-purple-100',
        stubText: isDark ? 'text-purple-300' : 'text-purple-700',
        badge: isDark
          ? 'bg-purple-500/20 text-purple-300 border-purple-400/30'
          : 'bg-purple-100 text-purple-800 border-purple-300',
        border: isDark ? 'border-purple-500/30' : 'border-purple-200',
      };
    case 'koshi-inaba':
      return {
        stubBg: isDark ? 'bg-rose-500/20' : 'bg-rose-100',
        stubText: isDark ? 'text-rose-300' : 'text-rose-700',
        badge: isDark
          ? 'bg-rose-500/20 text-rose-300 border-rose-400/30'
          : 'bg-rose-100 text-rose-800 border-rose-300',
        border: isDark ? 'border-rose-500/30' : 'border-rose-200',
      };
    case 'tak-matsumoto':
      return {
        stubBg: isDark ? 'bg-amber-500/20' : 'bg-amber-100',
        stubText: isDark ? 'text-amber-300' : 'text-amber-700',
        badge: isDark
          ? 'bg-amber-500/20 text-amber-300 border-amber-400/30'
          : 'bg-amber-100 text-amber-800 border-amber-300',
        border: isDark ? 'border-amber-500/30' : 'border-amber-200',
      };
    case 'other':
    default:
      return {
        stubBg: isDark ? 'bg-slate-700/60' : 'bg-slate-200/80',
        stubText: isDark ? 'text-slate-300' : 'text-slate-700',
        badge: isDark
          ? 'bg-slate-700/60 text-slate-300 border-slate-600'
          : 'bg-slate-100 text-slate-700 border-slate-300',
        border: isDark ? 'border-slate-700' : 'border-slate-300',
      };
  }
}

export function LiveHistoryCard({
  entry,
  mode,
  isDark,
  canDelete = false,
  onDelete,
}: LiveHistoryCardProps) {
  const accent = getCategoryAccent(entry.category, mode, isDark);

  const cardBg = isDark
    ? mode === 'HINOTORI'
      ? 'bg-stone-900/90 text-orange-50'
      : 'bg-slate-900/90 text-slate-100'
    : 'bg-white text-slate-900';

  const notchBg = isDark
    ? mode === 'HINOTORI'
      ? 'bg-stone-950'
      : 'bg-slate-950'
    : mode === 'HINOTORI'
      ? 'bg-orange-50'
      : 'bg-sky-50';

  const dividerColor = isDark ? 'border-slate-700/80' : 'border-slate-300/90';

  return (
    <div
      className={`relative flex items-stretch rounded-2xl border overflow-hidden shadow-sm transition hover:shadow-md ${cardBg} ${accent.border}`}
    >
      {/* 左側：開催年スタブ */}
      <div
        className={`w-20 sm:w-24 flex-shrink-0 flex flex-col items-center justify-center px-2 py-3 text-center ${accent.stubBg} ${accent.stubText}`}
      >
        <span className="text-[10px] font-bold tracking-widest uppercase opacity-75">
          YEAR
        </span>
        <span className="text-lg sm:text-xl font-black font-mono leading-tight mt-0.5">
          {entry.year ?? '----'}
        </span>
      </div>

      {/* ミシン目＆上下の切り欠き */}
      <div className={`relative w-0 border-l-2 border-dashed ${dividerColor}`}>
        <span
          aria-hidden="true"
          className={`absolute -top-2 -left-2 w-4 h-4 rounded-full border-b ${accent.border} ${notchBg}`}
        />
        <span
          aria-hidden="true"
          className={`absolute -bottom-2 -left-2 w-4 h-4 rounded-full border-t ${accent.border} ${notchBg}`}
        />
      </div>

      {/* 右側：ツアー名・カテゴリー・削除ボタン */}
      <div className="flex-1 min-w-0 flex items-center justify-between gap-2 pl-4 pr-3 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 mb-1">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border tracking-wide ${accent.badge}`}
            >
              {CATEGORY_LABEL[entry.category]}
            </span>
          </div>
          <h3 className="text-sm sm:text-[15px] font-bold leading-snug break-words">
            {entry.name}
          </h3>
        </div>

        {canDelete && onDelete && (
          <button
            type="button"
            onClick={() => onDelete(entry)}
            aria-label={`${entry.name} を削除`}
            title="削除"
            className={`inline-flex items-center justify-center w-8 h-8 rounded-full flex-shrink-0 transition cursor-pointer ${
              isDark
                ? 'text-slate-400 hover:text-red-400 hover:bg-red-500/15'
                : 'text-slate-500 hover:text-red-600 hover:bg-red-50'
            }`}
          >
            <Trash2 size={15} strokeWidth={1.8} />
          </button>
        )}
      </div>
    </div>
  );
}
