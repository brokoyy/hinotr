import React, { useState, useEffect, useMemo } from 'react';
import { Pencil, Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from 'lucide-react';

interface DatePickerModalProps {
  isOpen: boolean;
  value: string; // 'YYYY-MM-DD'
  onChange: (newDate: string) => void;
  onClose: () => void;
  minDate?: string; // 'YYYY-MM-DD'
  maxDate?: string; // 'YYYY-MM-DD'
  isDark?: boolean;
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

function parseYmd(ymd: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec((ymd || '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }
  return { year, month, day };
}

function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatJapaneseDate(ymd: string): string {
  const parsed = parseYmd(ymd);
  if (!parsed) return ymd;
  return `${parsed.year}年${parsed.month}月${parsed.day}日`;
}

export function DatePickerModal({
  isOpen,
  value,
  onChange,
  onClose,
  minDate,
  maxDate,
  isDark = true,
}: DatePickerModalProps) {
  const initialParsed = parseYmd(value) || { year: 2025, month: 12, day: 10 };

  const [draftDate, setDraftDate] = useState<string>(value || '2025-12-10');
  const [viewYear, setViewYear] = useState<number>(initialParsed.year);
  const [viewMonth, setViewMonth] = useState<number>(initialParsed.month); // 1-12
  const [isInputMode, setIsInputMode] = useState<boolean>(false);
  const [manualText, setManualText] = useState<string>(value || '2025-12-10');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const base = value || '2025-12-10';
    const parsed = parseYmd(base) || { year: 2025, month: 12, day: 10 };
    setDraftDate(base);
    setViewYear(parsed.year);
    setViewMonth(parsed.month);
    setManualText(base);
    setIsInputMode(false);
    setErrorMsg(null);
  }, [isOpen, value]);

  const calendarCells = useMemo(() => {
    const firstDayOfWeek = new Date(viewYear, viewMonth - 1, 1).getDay(); // 0=日..6=土
    const daysInMonth = new Date(viewYear, viewMonth, 0).getDate();
    const cells: Array<{ day: number | null; ymd: string | null }> = [];

    for (let i = 0; i < firstDayOfWeek; i++) {
      cells.push({ day: null, ymd: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ day: d, ymd: formatYmd(viewYear, viewMonth, d) });
    }
    return cells;
  }, [viewYear, viewMonth]);

  if (!isOpen) return null;

  const handlePrevMonth = () => {
    setErrorMsg(null);
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    setErrorMsg(null);
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSelectDay = (ymd: string) => {
    if (minDate && ymd < minDate) return;
    if (maxDate && ymd > maxDate) return;
    setDraftDate(ymd);
    setManualText(ymd);
    setErrorMsg(null);
  };

  const handleToggleInputMode = () => {
    setErrorMsg(null);
    if (!isInputMode) {
      setManualText(draftDate);
      setIsInputMode(true);
    } else {
      const normalized = manualText.replace(/\//g, '-').trim();
      const parsed = parseYmd(normalized);
      if (parsed) {
        const ymd = formatYmd(parsed.year, parsed.month, parsed.day);
        setDraftDate(ymd);
        setViewYear(parsed.year);
        setViewMonth(parsed.month);
      }
      setIsInputMode(false);
    }
  };

  const handleConfirm = () => {
    let target = draftDate;

    if (isInputMode) {
      const normalized = manualText.replace(/\//g, '-').trim();
      const parsed = parseYmd(normalized);
      if (!parsed) {
        setErrorMsg('YYYY-MM-DD（例: 2025-12-10）形式で正しく入力してください。');
        return;
      }
      target = formatYmd(parsed.year, parsed.month, parsed.day);
    }

    if (minDate && target < minDate) {
      setErrorMsg(`${minDate} 以降の日付を指定してください。`);
      return;
    }

    if (maxDate && target > maxDate) {
      setErrorMsg(`${maxDate} 以前の日付を指定してください。`);
      return;
    }

    onChange(target);
    onClose();
  };

  const maxYear = parseYmd(maxDate || '')?.year ?? new Date().getFullYear();
  const minYear = parseYmd(minDate || '')?.year ?? 2020;
  const years = Array.from(
    { length: Math.max(1, maxYear - minYear + 1) },
    (_, i) => maxYear - i
  );

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-xs sm:max-w-sm rounded-3xl border shadow-2xl overflow-hidden ${
          isDark
            ? 'bg-zinc-900 border-zinc-800 text-zinc-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* ヘッダータイトル */}
        <div className="px-5 pt-4 pb-2 flex items-center justify-between">
          <span className="text-xs opacity-70">日付を選択してください</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="p-1 rounded-full opacity-60 hover:opacity-100 transition"
          >
            <X size={16} />
          </button>
        </div>

        {/* 選択中の日付表示 + 手入力切替ボタン */}
        <div className="px-5 pb-3 border-b border-zinc-800/80 flex items-center justify-between gap-2">
          <div className="text-xl sm:text-2xl font-medium tracking-tight truncate">
            {formatJapaneseDate(draftDate)}
          </div>
          <button
            type="button"
            onClick={handleToggleInputMode}
            title={isInputMode ? 'カレンダー表示に戻す' : '直接入力に切替'}
            aria-label={isInputMode ? 'カレンダー表示に戻す' : '直接入力に切替'}
            className={`p-2 rounded-full transition flex-shrink-0 ${
              isInputMode
                ? 'bg-orange-500/20 text-orange-400'
                : 'hover:bg-white/10 text-zinc-300'
            }`}
          >
            {isInputMode ? <CalendarIcon size={18} /> : <Pencil size={18} />}
          </button>
        </div>

        {isInputMode ? (
          /* 手入力モード */
          <div className="p-5 space-y-3">
            <label className="block text-xs opacity-75">
              年月日を入力（YYYY-MM-DD / YYYY/MM/DD）
            </label>
            <input
              type="text"
              value={manualText}
              onChange={(e) => {
                setManualText(e.target.value);
                setErrorMsg(null);
                const normalized = e.target.value.replace(/\//g, '-').trim();
                const parsed = parseYmd(normalized);
                if (parsed) {
                  setDraftDate(formatYmd(parsed.year, parsed.month, parsed.day));
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleConfirm();
                }
              }}
              autoFocus
              placeholder="2025-12-10"
              className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-mono focus:outline-none focus:border-orange-400 ${
                isDark
                  ? 'bg-zinc-950 border-zinc-700 text-white'
                  : 'bg-slate-50 border-slate-300 text-slate-900'
              }`}
            />
            {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}
          </div>
        ) : (
          /* カレンダーモード */
          <div className="p-4 space-y-3">
            {/* 年月セレクタ & 前月/翌月 */}
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-1.5">
                <select
                  value={viewYear}
                  onChange={(e) => setViewYear(Number(e.target.value))}
                  aria-label="年を選択"
                  className={`text-sm font-semibold rounded-lg px-2 py-1 border focus:outline-none ${
                    isDark
                      ? 'bg-zinc-900 border-zinc-700 text-zinc-100'
                      : 'bg-white border-slate-300 text-slate-900'
                  }`}
                >
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}年
                    </option>
                  ))}
                </select>
                <select
                  value={viewMonth}
                  onChange={(e) => setViewMonth(Number(e.target.value))}
                  aria-label="月を選択"
                  className={`text-sm font-semibold rounded-lg px-2 py-1 border focus:outline-none ${
                    isDark
                      ? 'bg-zinc-900 border-zinc-700 text-zinc-100'
                      : 'bg-white border-slate-300 text-slate-900'
                  }`}
                >
                  {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                    <option key={m} value={m}>
                      {m}月
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  aria-label="前の月"
                  className="p-1.5 rounded-full hover:bg-white/10 transition"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  aria-label="次の月"
                  className="p-1.5 rounded-full hover:bg-white/10 transition"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>

            {/* 曜日ヘッダー */}
            <div className="grid grid-cols-7 text-center text-xs opacity-65 py-1">
              {WEEKDAYS.map((w) => (
                <div key={w}>{w}</div>
              ))}
            </div>

            {/* 日付グリッド */}
            <div className="grid grid-cols-7 gap-y-1 text-center text-sm">
              {calendarCells.map((cell, i) => {
                if (!cell.day || !cell.ymd) {
                  return <div key={`empty-${i}`} className="h-9" />;
                }
                const isSelected = cell.ymd === draftDate;
                const isDisabled = Boolean(
                  (minDate && cell.ymd < minDate) || (maxDate && cell.ymd > maxDate)
                );

                return (
                  <button
                    key={cell.ymd}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => handleSelectDay(cell.ymd!)}
                    className={`mx-auto w-9 h-9 rounded-full flex items-center justify-center transition ${
                      isSelected
                        ? 'bg-orange-500 text-zinc-950 font-bold shadow'
                        : isDisabled
                          ? 'opacity-25 cursor-not-allowed'
                          : 'hover:bg-white/10'
                    }`}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            {errorMsg && <p className="text-xs text-red-400 px-1">{errorMsg}</p>}
          </div>
        )}

        {/* フッター（キャンセル / OK） */}
        <div className="px-5 py-3 flex items-center justify-end gap-2 border-t border-zinc-800/60">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-full text-xs font-bold text-orange-400 hover:bg-orange-500/10 transition"
          >
            キャンセル
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="px-5 py-2 rounded-full text-xs font-bold bg-orange-500 hover:bg-orange-400 text-zinc-950 transition"
          >
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
