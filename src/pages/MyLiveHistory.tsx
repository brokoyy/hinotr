import { useState } from 'react';
import { ArrowLeft, Plus, RefreshCw, Ticket, Sparkles, Lock, Globe } from 'lucide-react';
import type { AppMode } from '../types/nostr';
import type { StoredAuth } from '../lib/nostr';
import type { LiveHistoryEntry } from '../utils/liveHistoryStorage';
import { useMyLiveHistory } from '../hooks/useMyLiveHistory';
import { usePublicLiveHistory } from '../hooks/usePublicLiveHistory';
import { LiveHistoryCard } from '../components/LiveHistoryCard';
import { LiveHistorySelector } from '../components/LiveHistorySelector';

export interface MyLiveHistoryProps {
  isOpen: boolean;
  targetPubkey: string | null;
  auth: StoredAuth | null;
  mode: AppMode;
  isDark: boolean;
  onClose: () => void;
}

export function MyLiveHistory({
  isOpen,
  targetPubkey,
  auth,
  mode,
  isDark,
  onClose,
}: MyLiveHistoryProps) {
  const [isSelectorOpen, setIsSelectorOpen] = useState(false);

  const isOwnProfile = Boolean(
    targetPubkey && auth?.pubkey && targetPubkey === auth.pubkey
  );

  const myHistory = useMyLiveHistory({
    pubkey: isOwnProfile ? targetPubkey : null,
    auth,
  });

  const publicHistory = usePublicLiveHistory({
    pubkey: !isOwnProfile ? targetPubkey : null,
    enabled: isOpen && !isOwnProfile && Boolean(targetPubkey),
  });

  if (!isOpen || !targetPubkey) return null;

  const isHinotori = mode === 'HINOTORI';

  const pageBg = isDark
    ? isHinotori
      ? 'bg-stone-950 text-orange-50'
      : 'bg-slate-950 text-slate-100'
    : isHinotori
      ? 'bg-orange-50 text-slate-900'
      : 'bg-sky-50 text-slate-900';

  const headerBg = isDark
    ? isHinotori
      ? 'bg-stone-950/90 border-orange-500/20'
      : 'bg-slate-950/90 border-white/10'
    : isHinotori
      ? 'bg-orange-50/90 border-orange-200'
      : 'bg-sky-50/90 border-slate-200';

  const cardSurface = isDark
    ? isHinotori
      ? 'bg-stone-900/80 border-orange-500/20'
      : 'bg-slate-900/80 border-slate-800'
    : 'bg-white border-slate-200';

  const subText = isDark ? 'text-slate-400' : 'text-slate-500';
  const accentBtn = isHinotori
    ? 'bg-orange-600 hover:bg-orange-500 text-white'
    : 'bg-sky-600 hover:bg-sky-500 text-white';

  const entries = isOwnProfile ? myHistory.entries : publicHistory.entries;
  const totalCount = isOwnProfile ? myHistory.totalCount : publicHistory.totalCount;
  const firstLive = isOwnProfile ? myHistory.firstLive : publicHistory.firstLive;
  const isLoading = !isOwnProfile && publicHistory.isLoading;

  const handleDeleteEntry = async (entry: LiveHistoryEntry) => {
    if (!isOwnProfile) return;
    const confirmed = window.confirm(`「${entry.name}」を参戦履歴から削除しますか？`);
    if (!confirmed) return;

    if (entry.source === 'tour') {
      await myHistory.removeTour(entry.id);
    } else {
      await myHistory.removeCustomLive(entry.id);
    }
  };

  return (
    <div className={`fixed inset-0 z-[70] flex flex-col overflow-hidden ${pageBg}`}>
      {/* ヘッダー */}
      <header
        className={`sticky top-0 z-10 backdrop-blur border-b px-3 py-3 ${headerBg}`}
      >
        <div className="max-w-xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="プロフィールへ戻る"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-bold transition cursor-pointer ${
                isDark ? 'hover:bg-white/10 text-slate-200' : 'hover:bg-black/5 text-slate-700'
              }`}
            >
              <ArrowLeft size={16} />
              <span className="hidden sm:inline">プロフィールへ戻る</span>
            </button>
          </div>

          <h1 className="text-sm sm:text-base font-black tracking-wide truncate">
            MY LIVE-GYM HISTORY
          </h1>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            {isOwnProfile ? (
              <button
                type="button"
                onClick={() => setIsSelectorOpen(true)}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold shadow-sm transition cursor-pointer ${accentBtn}`}
              >
                <Plus size={14} />
                <span>追加</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => publicHistory.refetch()}
                aria-label="再読み込み"
                className={`inline-flex items-center justify-center w-8 h-8 rounded-full transition cursor-pointer ${
                  isDark ? 'hover:bg-white/10 text-slate-300' : 'hover:bg-black/5 text-slate-600'
                }`}
              >
                <RefreshCw size={15} className={publicHistory.isLoading ? 'animate-spin' : ''} />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* メインコンテンツ */}
      <main className="flex-1 overflow-y-auto px-4 py-5">
        <div className="max-w-xl mx-auto space-y-5 pb-12">
          {/* サマリー */}
          <section className="grid grid-cols-2 gap-3">
            <div className={`rounded-2xl border p-4 shadow-sm ${cardSurface}`}>
              <div className={`flex items-center gap-1.5 text-[11px] font-bold mb-1 ${subText}`}>
                <Ticket size={14} />
                <span>登録済みツアー数</span>
              </div>
              <div className="text-2xl font-black font-mono">
                {totalCount}
                <span className={`text-xs font-bold ml-1 ${subText}`}>公演</span>
              </div>
            </div>

            <div className={`rounded-2xl border p-4 shadow-sm ${cardSurface}`}>
              <div className={`flex items-center gap-1.5 text-[11px] font-bold mb-1 ${subText}`}>
                <Sparkles size={14} />
                <span>初参戦ツアー</span>
              </div>
              {firstLive ? (
                <div className="min-w-0">
                  <div className={`text-[11px] font-mono font-bold ${subText}`}>
                    {firstLive.year}
                  </div>
                  <div className="text-xs sm:text-sm font-bold truncate" title={firstLive.name}>
                    {firstLive.shortName || firstLive.name}
                  </div>
                </div>
              ) : (
                <div className={`text-xs font-semibold ${subText}`}>未登録</div>
              )}
            </div>
          </section>

          {/* 公開状態バッジ（自分のみ） */}
          {isOwnProfile && (
            <div className="flex items-center justify-between gap-2 text-xs px-1">
              <div className="flex items-center gap-1.5">
                {myHistory.isPublic ? (
                  <>
                    <Globe size={14} className="text-emerald-500" />
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      公開中（Nostrリレーへ同期）
                    </span>
                  </>
                ) : (
                  <>
                    <Lock size={14} className={subText} />
                    <span className={subText}>非公開（この端末のみ表示）</span>
                  </>
                )}
              </div>

              {myHistory.isSyncing && (
                <span className={`text-[11px] ${subText}`}>同期中...</span>
              )}
            </div>
          )}

          {/* エラー表示 */}
          {isOwnProfile && myHistory.syncError && (
            <div className="rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300">
              {myHistory.syncError}
            </div>
          )}
          {!isOwnProfile && publicHistory.error && (
            <div className="rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300">
              {publicHistory.error}
            </div>
          )}

          {/* 一覧 */}
          <section className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-xs font-bold tracking-wider uppercase opacity-80">
                登録済みツアー一覧（新しい順）
              </h2>
            </div>

            {isLoading ? (
              <div className={`rounded-2xl border p-8 text-center text-xs ${cardSurface} ${subText}`}>
                参戦履歴を読み込み中...
              </div>
            ) : entries.length === 0 ? (
              <div className={`rounded-2xl border p-8 text-center space-y-3 ${cardSurface}`}>
                <p className={`text-sm font-bold ${subText}`}>
                  {isOwnProfile
                    ? 'まだ参戦履歴が登録されていません。'
                    : '公開されている参戦履歴はありません。'}
                </p>
                {isOwnProfile && (
                  <button
                    type="button"
                    onClick={() => setIsSelectorOpen(true)}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold transition cursor-pointer ${accentBtn}`}
                  >
                    <Plus size={14} />
                    <span>ツアーを追加する</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {entries.map((entry) => (
                  <LiveHistoryCard
                    key={`${entry.source}-${entry.id}`}
                    entry={entry}
                    mode={mode}
                    isDark={isDark}
                    canDelete={isOwnProfile}
                    onDelete={isOwnProfile ? handleDeleteEntry : undefined}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      </main>

      {/* ツアー追加・編集モーダル（自分のみ） */}
      {isOwnProfile && (
        <LiveHistorySelector
          isOpen={isSelectorOpen}
          onClose={() => setIsSelectorOpen(false)}
          selectedTourIds={myHistory.history.tourIds}
          onSaveTourIds={myHistory.updateTourSelections}
          onAddCustomLive={myHistory.addCustomLive}
          mode={mode}
          isDark={isDark}
          isSaving={myHistory.isSyncing}
        />
      )}
    </div>
  );
}
