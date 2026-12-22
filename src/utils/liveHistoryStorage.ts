import { LIVE_TOURS } from '../data/liveTours';
import type {
  CustomLive,
  LiveCategory,
  LiveHistorySettings,
  LiveHistoryVisibility,
  LiveTour,
  MyLiveHistory,
} from '../types/liveHistoryTypes';

const HISTORY_STORAGE_PREFIX = 'hinotr_live_gym_history_v1_';
const SETTINGS_STORAGE_PREFIX = 'hinotr_live_gym_settings_v1_';

export const DEFAULT_LIVE_HISTORY: MyLiveHistory = {
  version: 1,
  tourIds: [],
  customLives: [],
};

export const DEFAULT_LIVE_HISTORY_SETTINGS: LiveHistorySettings = {
  visibility: 'public',
};

export interface LiveHistoryEntry {
  id: string;
  source: 'tour' | 'custom';
  category: LiveCategory;
  year: number | null;
  name: string;
  shortName: string;
  sortOrder: number;
  tour?: LiveTour;
  customLive?: CustomLive;
}

export function normalizeCustomLiveName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeVisibility(value: unknown): LiveHistoryVisibility {
  return value === 'private' ? 'private' : 'public';
}

function sanitizeCustomLives(raw: unknown): CustomLive[] {
  if (!Array.isArray(raw)) return [];

  const seen = new Set<string>();
  const result: CustomLive[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!name) continue;

    const year =
      typeof obj.year === 'number' && Number.isFinite(obj.year)
        ? Math.trunc(obj.year)
        : null;
    const dedupeKey = `${normalizeCustomLiveName(name)}::${year ?? ''}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim()
        : `custom-${dedupeKey}`;

    result.push({ id, name, year });
  }

  return result;
}

export function sanitizeMyLiveHistory(raw: unknown): MyLiveHistory {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_LIVE_HISTORY, tourIds: [], customLives: [] };
  }

  const obj = raw as Record<string, unknown>;
  const validTourIds = new Set(LIVE_TOURS.map((tour) => tour.id));
  const rawTourIds = Array.isArray(obj.tourIds) ? obj.tourIds : [];

  const tourIds = Array.from(
    new Set(
      rawTourIds.filter(
        (id): id is string => typeof id === 'string' && validTourIds.has(id)
      )
    )
  );

  return {
    version: 1,
    tourIds,
    customLives: sanitizeCustomLives(obj.customLives),
  };
}

function getHistoryStorageKey(pubkey: string): string {
  return `${HISTORY_STORAGE_PREFIX}${pubkey}`;
}

function getSettingsStorageKey(pubkey: string): string {
  return `${SETTINGS_STORAGE_PREFIX}${pubkey}`;
}

export function loadMyLiveHistory(pubkey: string): MyLiveHistory {
  if (!pubkey) {
    return { ...DEFAULT_LIVE_HISTORY, tourIds: [], customLives: [] };
  }

  try {
    const raw = localStorage.getItem(getHistoryStorageKey(pubkey));
    if (!raw) {
      return { ...DEFAULT_LIVE_HISTORY, tourIds: [], customLives: [] };
    }
    return sanitizeMyLiveHistory(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_LIVE_HISTORY, tourIds: [], customLives: [] };
  }
}

export function saveMyLiveHistory(pubkey: string, history: MyLiveHistory): void {
  if (!pubkey) return;
  const sanitized = sanitizeMyLiveHistory(history);
  try {
    localStorage.setItem(getHistoryStorageKey(pubkey), JSON.stringify(sanitized));
  } catch {}
}

export function loadLiveHistorySettings(pubkey: string): LiveHistorySettings {
  if (!pubkey) {
    return { ...DEFAULT_LIVE_HISTORY_SETTINGS };
  }

  try {
    const raw = localStorage.getItem(getSettingsStorageKey(pubkey));
    if (!raw) {
      return { ...DEFAULT_LIVE_HISTORY_SETTINGS };
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      visibility: normalizeVisibility(parsed?.visibility),
    };
  } catch {
    return { ...DEFAULT_LIVE_HISTORY_SETTINGS };
  }
}

export function saveLiveHistorySettings(
  pubkey: string,
  settings: LiveHistorySettings
): void {
  if (!pubkey) return;
  const normalized: LiveHistorySettings = {
    visibility: normalizeVisibility(settings?.visibility),
  };
  try {
    localStorage.setItem(getSettingsStorageKey(pubkey), JSON.stringify(normalized));
  } catch {}
}

export function buildLiveHistoryEntries(history: MyLiveHistory): LiveHistoryEntry[] {
  const sanitized = sanitizeMyLiveHistory(history);
  const tourMap = new Map(LIVE_TOURS.map((tour) => [tour.id, tour]));
  const entries: LiveHistoryEntry[] = [];

  for (const tourId of sanitized.tourIds) {
    const tour = tourMap.get(tourId);
    if (!tour) continue;
    entries.push({
      id: tour.id,
      source: 'tour',
      category: tour.category,
      year: tour.year,
      name: tour.name,
      shortName: tour.shortName,
      sortOrder: tour.sortOrder,
      tour,
    });
  }

  for (const custom of sanitized.customLives) {
    entries.push({
      id: custom.id,
      source: 'custom',
      category: 'other',
      year: custom.year,
      name: custom.name,
      shortName: custom.name,
      sortOrder: custom.year !== null ? custom.year * 100 : -1,
      customLive: custom,
    });
  }

  // 年代の新しい順（同年は sortOrder 降順、年未設定は末尾）
  return entries.sort((a, b) => {
    const aHasYear = a.year !== null;
    const bHasYear = b.year !== null;
    if (aHasYear && !bHasYear) return -1;
    if (!aHasYear && bHasYear) return 1;
    if (a.year !== b.year) {
      return (b.year ?? 0) - (a.year ?? 0);
    }
    if (b.sortOrder !== a.sortOrder) {
      return b.sortOrder - a.sortOrder;
    }
    return a.name.localeCompare(b.name, 'ja');
  });
}

export function getFirstLiveEntry(entries: LiveHistoryEntry[]): LiveHistoryEntry | null {
  const dated = entries.filter((entry) => entry.year !== null);
  if (dated.length === 0) return null;

  return [...dated].sort((a, b) => {
    if (a.year !== b.year) {
      return (a.year ?? 0) - (b.year ?? 0);
    }
    if (a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder;
    }
    return a.name.localeCompare(b.name, 'ja');
  })[0];
}
