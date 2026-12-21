import { useState, useEffect, useCallback, useMemo } from 'react';
import type { LiveCategory, MyLiveHistory } from '../types/liveHistoryTypes';
import {
  DEFAULT_LIVE_HISTORY,
  buildLiveHistoryEntries,
  getFirstLiveEntry,
} from '../utils/liveHistoryStorage';
import { fetchPublicLiveHistory } from '../lib/liveHistoryNostr';

export interface UsePublicLiveHistoryOptions {
  pubkey: string | null | undefined;
  /**
   * 自分自身のプロフィールを見ているときなど、
   * 外部リレーからの取得をスキップしたい場合に false を指定します。
   */
  enabled?: boolean;
}

export function usePublicLiveHistory({
  pubkey,
  enabled = true,
}: UsePublicLiveHistoryOptions) {
  const [history, setHistory] = useState<MyLiveHistory>(DEFAULT_LIVE_HISTORY);
  const [isPublic, setIsPublic] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!pubkey || !enabled) {
      setHistory(DEFAULT_LIVE_HISTORY);
      setIsPublic(false);
      setIsLoading(false);
      setError(null);
      setUpdatedAt(null);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const result = await fetchPublicLiveHistory(pubkey);
      if (result && result.history) {
        setHistory(result.history);
        setIsPublic(true);
        setUpdatedAt(result.createdAt ?? null);
      } else {
        setHistory(DEFAULT_LIVE_HISTORY);
        setIsPublic(false);
        setUpdatedAt(null);
      }
    } catch (err: any) {
      console.error('MY LIVE-GYM HISTORY 公開データ取得エラー:', err);
      setHistory(DEFAULT_LIVE_HISTORY);
      setIsPublic(false);
      setUpdatedAt(null);
      setError(err?.message || '公開履歴の取得に失敗しました。');
    } finally {
      setIsLoading(false);
    }
  }, [pubkey, enabled]);

  useEffect(() => {
    let isCancelled = false;

    const run = async () => {
      if (!pubkey || !enabled) {
        if (!isCancelled) {
          setHistory(DEFAULT_LIVE_HISTORY);
          setIsPublic(false);
          setIsLoading(false);
          setError(null);
          setUpdatedAt(null);
        }
        return;
      }

      if (!isCancelled) {
        setIsLoading(true);
        setError(null);
      }

      try {
        const result = await fetchPublicLiveHistory(pubkey);
        if (isCancelled) return;

        if (result && result.history) {
          setHistory(result.history);
          setIsPublic(true);
          setUpdatedAt(result.createdAt ?? null);
        } else {
          setHistory(DEFAULT_LIVE_HISTORY);
          setIsPublic(false);
          setUpdatedAt(null);
        }
      } catch (err: any) {
        if (isCancelled) return;
        console.error('MY LIVE-GYM HISTORY 公開データ取得エラー:', err);
        setHistory(DEFAULT_LIVE_HISTORY);
        setIsPublic(false);
        setUpdatedAt(null);
        setError(err?.message || '公開履歴の取得に失敗しました。');
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    };

    run();

    return () => {
      isCancelled = true;
    };
  }, [pubkey, enabled]);

  const entries = useMemo(() => buildLiveHistoryEntries(history), [history]);

  const entriesByCategory = useMemo(() => {
    const grouped: Record<LiveCategory, typeof entries> = {
      'live-gym': [],
      showcase: [],
      'bz-presents': [],
      'koshi-inaba': [],
      'tak-matsumoto': [],
      other: [],
    };
    for (const entry of entries) {
      grouped[entry.category].push(entry);
    }
    return grouped;
  }, [entries]);

  const firstLive = useMemo(() => getFirstLiveEntry(entries), [entries]);

  return {
    history,
    entries,
    entriesByCategory,
    totalCount: entries.length,
    firstLive,
    isPublic,
    hasPublicHistory: isPublic && entries.length > 0,
    isLoading,
    error,
    updatedAt,
    refetch: load,
  };
}
