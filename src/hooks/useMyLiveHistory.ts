import { useState, useEffect, useCallback, useMemo } from 'react';
import type { StoredAuth } from '../lib/nostr';
import type {
  CustomLive,
  LiveCategory,
  LiveHistorySettings,
  LiveHistoryVisibility,
  MyLiveHistory,
} from '../types/liveHistoryTypes';
import {
  DEFAULT_LIVE_HISTORY,
  DEFAULT_LIVE_HISTORY_SETTINGS,
  loadMyLiveHistory,
  saveMyLiveHistory,
  loadLiveHistorySettings,
  saveLiveHistorySettings,
  buildLiveHistoryEntries,
  getFirstLiveEntry,
  normalizeCustomLiveName,
} from '../utils/liveHistoryStorage';
import {
  fetchPublicLiveHistory,
  publishPublicLiveHistory,
} from '../lib/liveHistoryNostr';

export interface UseMyLiveHistoryOptions {
  pubkey: string | null | undefined;
  auth?: StoredAuth | null;
}

export interface AddCustomLiveInput {
  name: string;
  year?: number | null;
}

export function useMyLiveHistory({ pubkey, auth }: UseMyLiveHistoryOptions) {
  const [history, setHistory] = useState<MyLiveHistory>(DEFAULT_LIVE_HISTORY);
  const [settings, setSettings] = useState<LiveHistorySettings>(
    DEFAULT_LIVE_HISTORY_SETTINGS
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);

  useEffect(() => {
    let isCancelled = false;

    if (!pubkey) {
      setHistory(DEFAULT_LIVE_HISTORY);
      setSettings(DEFAULT_LIVE_HISTORY_SETTINGS);
      setSyncError(null);
      return;
    }

    const localHistory = loadMyLiveHistory(pubkey);
    const localSettings = loadLiveHistorySettings(pubkey);
    setHistory(localHistory);
    setSettings(localSettings);
    setSyncError(null);

    // 端末が変わっても npub ごとに復元できるよう、リレーから取得
    const loadFromRelay = async () => {
      try {
        const result = await fetchPublicLiveHistory(pubkey);
        if (isCancelled || !result?.history) return;

        const isLocalEmpty =
          localHistory.tourIds.length === 0 &&
          localHistory.customLives.length === 0;

        if (isLocalEmpty || localSettings.visibility === 'public') {
          saveMyLiveHistory(pubkey, result.history);
          setHistory(result.history);

          if (localSettings.visibility !== 'public') {
            const nextSettings: LiveHistorySettings = { visibility: 'public' };
            saveLiveHistorySettings(pubkey, nextSettings);
            setSettings(nextSettings);
          }

          if (result.createdAt) {
            setLastSyncedAt(result.createdAt);
          }
        }
      } catch (err) {
        console.error('MY LIVE-GYM HISTORY リレー復元エラー:', err);
      }
    };

    loadFromRelay();

    return () => {
      isCancelled = true;
    };
  }, [pubkey]);

  const syncToNostrIfPublic = useCallback(
    async (
      nextHistory: MyLiveHistory,
      nextVisibility: LiveHistoryVisibility
    ) => {
      if (!pubkey || nextVisibility !== 'public') {
        return;
      }

      setIsSyncing(true);
      setSyncError(null);
      try {
        await publishPublicLiveHistory({
          pubkey,
          auth: auth ?? null,
          history: nextHistory,
        });
        setLastSyncedAt(Math.floor(Date.now() / 1000));
      } catch (err: any) {
        console.error('MY LIVE-GYM HISTORY 公開同期エラー:', err);
        setSyncError(
          err?.message || 'Nostrリレーへの公開同期に失敗しました。'
        );
      } finally {
        setIsSyncing(false);
      }
    },
    [pubkey, auth]
  );

  const commitHistory = useCallback(
    async (nextHistory: MyLiveHistory) => {
      if (!pubkey) return;

      const normalized: MyLiveHistory = {
        version: 1,
        tourIds: Array.from(new Set(nextHistory.tourIds.filter(Boolean))),
        customLives: nextHistory.customLives,
      };

      saveMyLiveHistory(pubkey, normalized);
      setHistory(normalized);
      await syncToNostrIfPublic(normalized, settings.visibility);
    },
    [pubkey, settings.visibility, syncToNostrIfPublic]
  );

  const updateTourSelections = useCallback(
    async (nextTourIds: string[]) => {
      await commitHistory({
        ...history,
        tourIds: nextTourIds,
      });
    },
    [commitHistory, history]
  );

  const removeTour = useCallback(
    async (tourId: string) => {
      await commitHistory({
        ...history,
        tourIds: history.tourIds.filter((id) => id !== tourId),
      });
    },
    [commitHistory, history]
  );

  const addCustomLive = useCallback(
    async ({ name, year = null }: AddCustomLiveInput): Promise<{
      ok: boolean;
      error?: string;
    }> => {
      const trimmedName = name.trim();
      if (!trimmedName) {
        return { ok: false, error: 'イベント名を入力してください。' };
      }

      const normalizedYear =
        typeof year === 'number' && Number.isFinite(year) ? year : null;
      const targetKey = `${normalizeCustomLiveName(trimmedName)}::${normalizedYear ?? ''}`;

      const isDuplicate = history.customLives.some((item) => {
        const itemKey = `${normalizeCustomLiveName(item.name)}::${item.year ?? ''}`;
        return itemKey === targetKey;
      });

      if (isDuplicate) {
        return { ok: false, error: '同じイベントはすでに登録されています。' };
      }

      const id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `custom-${crypto.randomUUID()}`
          : `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      const nextCustom: CustomLive = {
        id,
        name: trimmedName,
        year: normalizedYear,
      };

      await commitHistory({
        ...history,
        customLives: [...history.customLives, nextCustom],
      });

      return { ok: true };
    },
    [commitHistory, history]
  );

  const removeCustomLive = useCallback(
    async (customId: string) => {
      await commitHistory({
        ...history,
        customLives: history.customLives.filter((item) => item.id !== customId),
      });
    },
    [commitHistory, history]
  );

  const setVisibility = useCallback(
    async (visibility: LiveHistoryVisibility) => {
      if (!pubkey) return;
      const nextSettings: LiveHistorySettings = { visibility };
      saveLiveHistorySettings(pubkey, nextSettings);
      setSettings(nextSettings);
      setSyncError(null);

      if (visibility === 'public') {
        await syncToNostrIfPublic(history, 'public');
      }
    },
    [pubkey, history, syncToNostrIfPublic]
  );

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
    visibility: settings.visibility,
    isPublic: settings.visibility === 'public',
    isSyncing,
    syncError,
    lastSyncedAt,
    updateTourSelections,
    removeTour,
    addCustomLive,
    removeCustomLive,
    setVisibility,
    resyncPublicHistory: () => syncToNostrIfPublic(history, settings.visibility),
  };
}
