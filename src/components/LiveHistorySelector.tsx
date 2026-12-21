import React, { useState, useMemo, useEffect } from 'react';
import { X, Check, Plus } from 'lucide-react';
import type { AppMode } from '../types/nostr';
import type { LiveCategory } from '../types/liveHistoryTypes';
import { LIVE_TOURS } from '../data/liveTours';

export interface LiveHistorySelectorProps {
  isOpen: boolean;
  onClose: () => void;
  selectedTourIds: string[];
  onSaveTourIds: (nextTourIds: string[]) => Promise<void> | void;
  onAddCustomLive: (input: {
    name: string;
    year: number | null;
  }) => Promise<{ ok: boolean; error?: string }>;
  mode: AppMode;
  isDark: boolean;
  isSaving?: boolean;
}

const TABS: { key: LiveCategory; label: string }[] = [
  { key: 'live-gym', label: 'LIVE-GYM' },
  { key: 'showcase', label: 'Showcase' },
  { key: 'bz-presents', label: "B'z presents" },
  { key: 'koshi-inaba', label: 'Koshi Inaba' },
  { key: 'tak-matsumoto', label: 'Tak Matsumoto' },
  { key: 'other', label: 'その他' },
];

export function LiveHistorySelector({
  isOpen,
  onClose,
  selectedTourIds,
  onSaveTourIds,
  onAddCustomLive,
  mode,
  isDark,
  isSaving = false,
}: LiveHistorySelectorProps) {
  const [activeTab, setActiveTab] = useState<LiveCategory>('live-gym');
  const [draftTourIds, setDraftTourIds] = useState<string[]>(selectedTourIds);
  const [customName, setCustomName] = useState('');
  const [customYear, setCustomYear] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);
  const [isAddingCustom, setIsAddingCustom] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDraftTourIds(selectedTourIds);
      setCustomError(null);
    }
  }, [isOpen, selectedTourIds]);

  const toursForActiveTab = useMemo(() => {
    if (activeTab === 'other') return [];
    return LIVE_TOURS.filter((tour) => tour.category === activeTab).sort((a, b) => {
      if (b.year !== a.year) return b.year - a.year;
      return b.sortOrder - a.sortOrder;
    });
  }, [activeTab]);

  if (!isOpen) return null;

  const isHinotori = mode === 'HINOTORI';
  const accentBtn = isHinotori
    ? 'bg-orange-600 hover:bg-orange-500 text-white'
    : 'bg-sky-600 hover:bg-sky-500 text-white';
  const accentTabActive = isHinotori
    ? isDark
      ? 'bg-orange-500/20 text-orange-300 border-orange-400/50'
      : 'bg-orange-100 text-orange-800 border-orange-300'
    : isDark
      ? 'bg-sky-500/20 text-sky-300 border-sky-400/50'
      : 'bg-sky-100 text-sky-800 border-sky-300';

  const modalBg = isDark
    ? 'bg-slate-900 text-slate-100 border-slate-700'
    : 'bg-white text-slate-900 border-slate-200';
  const subText = isDark ? 'text-slate-400' : 'text-slate-500';
  const borderCol = isDark ? 'border-slate-700/80' : 'border-slate-200';
  const inputBg = isDark
    ? 'bg-slate-950 border-slate-700 text-slate-100'
    : 'bg-slate-50 border-slate-300 text-slate-900';

  const handleToggleTour = (tourId: string, tourName: string) => {
    const isCurrentlySelected = draftTourIds.includes(tourId);
    const wasSaved = selectedTourIds.includes(tourId);

    if (isCurrentlySelected) {
      if (wasSaved) {
        const confirmed = window.confirm(
          `「${tourName}」を参戦履歴から削除しますか？`
        );
        if (!confirmed) return;
      }
      setDraftTourIds((prev) => prev.filter((id) => id !== tourId));
    } else {
      setDraftTourIds((prev) => Array.from(new Set([...prev, tourId])));
    }
  };

  const handleSaveSelections = async () => {
    await onSaveTourIds(draftTourIds);
    onClose();
  };

  const handleSubmitCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomError(null);

    const trimmedName = customName.trim();
    if (!trimmedName) {
      setCustomError('イベント名を入力してください。');
      return;
    }

    let parsedYear: number | null = null;
    if (customYear.trim()) {
      const num = Number(customYear.trim());
      if (!Number.isInteger(num) || num < 1900 || num > 2100) {
        setCustomError('開催年は西暦4桁で入力してください。');
        return;
      }
      parsedYear = num;
    }

    setIsAddingCustom(true);
    try {
      const res = await onAddCustomLive({ name: trimmedName, year: parsedYear });
      if (!res.ok) {
        setCustomError(res.error || '追加に失敗しました。');
        return;
      }
      setCustomName('');
      setCustomYear('');
    } finally {
      setIsAddingCustom(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[80] bg-black/70 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg h-[82dvh] max-h-[760px] min-h-[520px] rounded-2xl border shadow-2xl overflow-hidden flex flex-col ${modalBg}`}
      >
        {/* ヘッダー */}
        <div
          className={`shrink-0 flex items-center justify-between px-4 py-3 border-b ${borderCol}`}
        >
          <h2 className="text-sm sm:text-base font-bold">ツアー・イベントを追加</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="shrink-0 inline-flex items-center justify-center w-8 h-8 rounded-full hover:bg-black/10 dark:hover:bg-white/10 transition cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* カテゴリータブ */}
        <div className={`shrink-0 px-4 py-3 border-b ${borderCol}`}>
          <div className="flex items-center gap-2 overflow-x-auto py-0.5">
            {TABS.map((tab) => {
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`h-9 px-3.5 rounded-full text-xs font-bold leading-none border whitespace-nowrap shrink-0 inline-flex items-center justify-center transition cursor-pointer ${
                    isActive
                      ? accentTabActive
                      : isDark
                        ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 本体 */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4">
          {activeTab !== 'other' ? (
            <div className="space-y-2">
              {toursForActiveTab.map((tour) => {
                const checked = draftTourIds.includes(tour.id);
                return (
                  <label
                    key={tour.id}
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                      checked
                        ? isHinotori
                          ? isDark
                            ? 'bg-orange-500/10 border-orange-400/50'
                            : 'bg-orange-50 border-orange-300'
                          : isDark
                            ? 'bg-sky-500/10 border-sky-400/50'
                            : 'bg-sky-50 border-sky-300'
                        : isDark
                          ? 'bg-slate-950/40 border-slate-800 hover:bg-slate-800/50'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleTour(tour.id, tour.name)}
                      className="sr-only"
                    />
                    <span
                      className={`mt-0.5 inline-flex items-center justify-center w-5 h-5 rounded-md border flex-shrink-0 transition ${
                        checked
                          ? isHinotori
                            ? 'bg-orange-500 border-orange-500 text-white'
                            : 'bg-sky-500 border-sky-500 text-white'
                          : isDark
                            ? 'border-slate-600 bg-slate-900'
                            : 'border-slate-300 bg-white'
                      }`}
                    >
                      {checked && <Check size={13} strokeWidth={3} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className={`text-[11px] font-mono font-bold ${subText}`}>
                        {tour.year}
                      </div>
                      <div className="text-sm font-bold leading-snug break-words">
                        {tour.name}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          ) : (
            <form onSubmit={handleSubmitCustom} className="space-y-4">
              <div className={`text-xs ${subText}`}>
                一覧にないイベントを自由入力で追加できます。
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">
                  イベント名 <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="例：ROCK AND ROLL..."
                  required
                  className={`w-full rounded-xl border px-3 py-2.5 text-sm focus:outline-none focus:ring-2 ${
                    isHinotori ? 'focus:ring-orange-500' : 'focus:ring-sky-500'
                  } ${inputBg}`}
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">
                  開催年（任意）
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  value={customYear}
                  onChange={(e) => setCustomYear(e.target.value)}
                  placeholder="例：2024"
                  min={1900}
                  max={2100}
                  className={`w-full rounded-xl border px-3 py-2.5 text-sm focus:outline-none focus:ring-2 ${
                    isHinotori ? 'focus:ring-orange-500' : 'focus:ring-sky-500'
                  } ${inputBg}`}
                />
              </div>

              {customError && (
                <p className="text-xs text-red-500 font-semibold">{customError}</p>
              )}

              <button
                type="submit"
                disabled={isAddingCustom || !customName.trim()}
                className={`w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-bold transition cursor-pointer disabled:opacity-50 ${accentBtn}`}
              >
                <Plus size={16} />
                <span>{isAddingCustom ? '追加中...' : 'その他のイベントを追加'}</span>
              </button>
            </form>
          )}
        </div>

        {/* フッター（全タブで高さを揃えるため常時表示） */}
        <div
          className={`shrink-0 flex items-center justify-between gap-3 px-4 py-3 border-t ${borderCol}`}
        >
          {activeTab !== 'other' ? (
            <>
              <span className={`text-xs ${subText}`}>
                選択中: <strong className="font-mono">{draftTourIds.length}</strong> 件
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className={`h-9 px-3.5 rounded-xl text-xs font-bold border transition cursor-pointer shrink-0 ${
                    isDark
                      ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                      : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={handleSaveSelections}
                  disabled={isSaving}
                  className={`h-9 px-4 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50 shrink-0 ${accentBtn}`}
                >
                  {isSaving ? '保存中...' : '保存する'}
                </button>
              </div>
            </>
          ) : (
            <div className="w-full h-9 flex items-center justify-end">
              <button
                type="button"
                onClick={onClose}
                className={`h-9 px-3.5 rounded-xl text-xs font-bold border transition cursor-pointer shrink-0 ${
                  isDark
                    ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                    : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                閉じる
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
