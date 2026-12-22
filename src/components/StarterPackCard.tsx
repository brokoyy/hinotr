import { useEffect, useState, useCallback } from 'react';
import { RefreshCw, UserPlus, Check, Users, Sparkles } from 'lucide-react';
import type { AppMode } from '../types/nostr';
import {
  fetchStarterPackUsers,
  type StarterPackUser,
} from '../lib/starterPack';

export interface StarterPackCardProps {
  myPubkey: string | null;
  followingPubkeys: string[];
  mode: AppMode;
  isDark: boolean;
  onFollow: (pubkey: string) => Promise<void> | void;
  onFollowMany?: (pubkeys: string[]) => Promise<void> | void;
  onOpenProfile?: (pubkey: string) => void;
}

export function StarterPackCard({
  myPubkey,
  followingPubkeys,
  mode,
  isDark,
  onFollow,
  onFollowMany,
  onOpenProfile,
}: StarterPackCardProps) {
  const [users, setUsers] = useState<StarterPackUser[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pendingPubkeys, setPendingPubkeys] = useState<Set<string>>(new Set());
  const [isFollowingAll, setIsFollowingAll] = useState(false);

  const isHinotori = mode === 'HINOTORI';

  const cardSurface = isDark
    ? isHinotori
      ? 'bg-stone-900/80 border-orange-500/20 text-orange-50'
      : 'bg-slate-900/80 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';

  const itemSurface = isDark
    ? isHinotori
      ? 'bg-stone-950/60 border-orange-500/15'
      : 'bg-slate-950/60 border-slate-800'
    : 'bg-slate-50/80 border-slate-200';

  const subText = isDark ? 'text-slate-400' : 'text-slate-500';
  const accentBtn = isHinotori
    ? 'bg-orange-600 hover:bg-orange-500 text-white'
    : 'bg-sky-600 hover:bg-sky-500 text-white';
  const accentBadge = isHinotori
    ? isDark
      ? 'bg-orange-500/15 text-orange-300 border-orange-400/30'
      : 'bg-orange-100 text-orange-800 border-orange-300'
    : isDark
      ? 'bg-sky-500/15 text-sky-300 border-sky-400/30'
      : 'bg-sky-100 text-sky-800 border-sky-300';

  const loadUsers = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const exclude = [
        ...(myPubkey ? [myPubkey] : []),
        ...followingPubkeys,
      ];
      const fetched = await fetchStarterPackUsers({
        excludePubkeys: exclude,
        limit: 8,
      });
      setUsers(fetched);
    } catch (err: any) {
      console.error('スターターパック取得エラー:', err);
      setError('ユーザー一覧の取得に失敗しました。もう一度お試しください。');
    } finally {
      setIsLoading(false);
    }
  }, [myPubkey, followingPubkeys]);

  useEffect(() => {
    loadUsers();
    // 初回表示時のみ自動取得（シャッフルはボタンで実行）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myPubkey]);

  const followingSet = new Set(followingPubkeys);
  const unfollowedUsers = users.filter((u) => !followingSet.has(u.pubkey));

  const handleFollowOne = async (pubkey: string) => {
    setPendingPubkeys((prev) => new Set(prev).add(pubkey));
    try {
      await onFollow(pubkey);
    } finally {
      setPendingPubkeys((prev) => {
        const next = new Set(prev);
        next.delete(pubkey);
        return next;
      });
    }
  };

  const handleFollowAll = async () => {
    if (unfollowedUsers.length === 0) return;
    setIsFollowingAll(true);
    try {
      const targets = unfollowedUsers.map((u) => u.pubkey);
      if (onFollowMany) {
        await onFollowMany(targets);
      } else {
        for (const pk of targets) {
          await onFollow(pk);
        }
      }
    } finally {
      setIsFollowingAll(false);
    }
  };

  return (
    <section
      className={`rounded-2xl border p-4 sm:p-5 shadow-sm space-y-4 ${cardSurface}`}
    >
      {/* 説明ヘッダー */}
      <div className="space-y-1.5">
        <div
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${accentBadge}`}
        >
          <Sparkles size={12} />
          <span>スターターパック</span>
        </div>
        <h2 className="text-base sm:text-lg font-black leading-snug">
          まずは気になる人をフォローしてみよう
        </h2>
        <p className={`text-xs sm:text-sm leading-relaxed ${subText}`}>
          まだ誰もフォローしていないため、タイムラインが空っぽになっています。
          直近で投稿しているユーザー（Botを除く）をランダムにピックアップしました。
          フォローすると、ここにみんなの投稿が流れるようになります。
        </p>
      </div>

      {/* 操作ボタン行 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={loadUsers}
          disabled={isLoading}
          className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-xs font-bold border transition cursor-pointer disabled:opacity-50 ${
            isDark
              ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
              : 'border-slate-300 text-slate-700 hover:bg-slate-100'
          }`}
        >
          <RefreshCw size={13} className={isLoading ? 'animate-spin' : ''} />
          <span>別の人を表示</span>
        </button>

        {unfollowedUsers.length > 0 && (
          <button
            type="button"
            onClick={handleFollowAll}
            disabled={isFollowingAll || isLoading}
            className={`inline-flex items-center gap-1.5 h-9 px-4 rounded-full text-xs font-bold transition cursor-pointer disabled:opacity-50 ${accentBtn}`}
          >
            <Users size={14} />
            <span>
              {isFollowingAll
                ? 'フォロー中...'
                : `まとめてフォロー（${unfollowedUsers.length}人）`}
            </span>
          </button>
        )}
      </div>

      {/* ユーザー一覧 */}
      {isLoading ? (
        <div className={`py-10 text-center text-xs ${subText}`}>
          直近で投稿しているユーザーを探しています...
        </div>
      ) : error ? (
        <div className="rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2.5 text-xs text-red-600 dark:text-red-300">
          {error}
        </div>
      ) : users.length === 0 ? (
        <div className={`py-8 text-center text-xs ${subText}`}>
          見つかりませんでした。「別の人を表示」を押して再検索してください。
        </div>
      ) : (
        <div className="space-y-2.5">
          {users.map((user) => {
            const isFollowing = followingSet.has(user.pubkey);
            const isPending = pendingPubkeys.has(user.pubkey);
            return (
              <div
                key={user.pubkey}
                className={`flex items-start gap-3 p-3 rounded-xl border ${itemSurface}`}
              >
                {/* アイコン */}
                <button
                  type="button"
                  onClick={() => onOpenProfile?.(user.pubkey)}
                  className="shrink-0 cursor-pointer"
                >
                  {user.picture ? (
                    <img
                      src={user.picture}
                      alt={user.displayName}
                      className="w-10 h-10 rounded-full object-cover bg-slate-200 dark:bg-slate-800"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full flex items-center justify-center bg-slate-300 dark:bg-slate-700 text-xs font-bold">
                      {user.displayName.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                </button>

                {/* 名前・自己紹介 */}
                <div className="flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => onOpenProfile?.(user.pubkey)}
                    className="text-left block w-full cursor-pointer"
                  >
                    <div className="text-sm font-bold truncate">
                      {user.displayName}
                    </div>
                    {user.nip05 && (
                      <div className={`text-[11px] truncate ${subText}`}>
                        {user.nip05}
                      </div>
                    )}
                  </button>
                  {user.about && (
                    <p
                      className={`mt-1 text-xs leading-snug line-clamp-2 break-words ${subText}`}
                    >
                      {user.about}
                    </p>
                  )}
                </div>

                {/* フォローボタン */}
                <button
                  type="button"
                  onClick={() => handleFollowOne(user.pubkey)}
                  disabled={isFollowing || isPending || isFollowingAll}
                  className={`shrink-0 inline-flex items-center gap-1 h-8 px-3 rounded-full text-xs font-bold transition cursor-pointer disabled:cursor-default ${
                    isFollowing
                      ? isDark
                        ? 'bg-slate-800 text-slate-300 border border-slate-700'
                        : 'bg-slate-200 text-slate-600'
                      : accentBtn
                  }`}
                >
                  {isFollowing ? (
                    <>
                      <Check size={13} />
                      <span>フォロー中</span>
                    </>
                  ) : (
                    <>
                      <UserPlus size={13} />
                      <span>{isPending ? '...' : 'フォロー'}</span>
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
