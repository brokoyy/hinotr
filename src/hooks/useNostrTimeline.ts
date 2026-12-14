import { useState, useEffect, useRef, useCallback } from 'react';
import type { AppMode, TimelinePost, NostrEvent } from '../types/nostr';
import {
  DEFAULT_RELAYS,
  pool,
  parseNip65RelayConfigs,
  saveStoredRelayConfigs,
  getReadRelays,
  normalizeRelayUrl,
  STORAGE_KEY_RELAY_CONFIGS,
} from '../lib/nostr';

export interface UserProfile {
  name?: string;
  display_name?: string;
  picture?: string;
  about?: string;
  nip05?: string;
}

export interface RepostInfo {
  repostEventId: string;
  pubkey: string;
  created_at: number;
}

export type ExtendedTimelinePost = TimelinePost & {
  reactions?: NostrEvent[];
  repostedBy?: RepostInfo;
  timelineKey?: string;
  sortTimestamp?: number;
  replyCount?: number;
};

const STORAGE_KEY_POSTS_PHANTOM = 'hinotr_posts_phantom';
const STORAGE_KEY_POSTS_HINOTORI = 'hinotr_posts_hinotori';
const STORAGE_KEY_PROFILE = 'hinotr_user_profile';
const STORAGE_KEY_FOLLOWS = 'hinotr_user_follows';

const PHANTOM_TTL_SECONDS = 30 * 60; // 30分（1800秒）
const HINOTORI_WINDOW_SECONDS = 3 * 3600; // 3時間（10800秒）
const PHANTOM_POLL_INTERVAL_MS = 1000; // 新着ホバー優先で1秒間隔
const QUERY_TIMEOUT_MS = 1500;
const TAB_RETURN_COOLDOWN_MS = 3000;
const AUTHORS_CHUNK_SIZE = 100;
const MIN_HINOTORI_DATE = '2020-01-01';

const ANY_NOSTR_BEACON_REGEX =
  /(?:nostr:)?(?:nevent1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+|note1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+|naddr1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)/i;

function hasQuoteReference(ev: NostrEvent): boolean {
  if (Array.isArray(ev.tags) && ev.tags.some((t) => t[0] === 'q' && t[1])) {
    return true;
  }
  if (Array.isArray(ev.tags) && ev.tags.some((t) => t[0] === 'e' && t[3] === 'mention')) {
    return true;
  }
  return ANY_NOSTR_BEACON_REGEX.test(ev.content || '');
}

function getReplyTargetEventId(ev: NostrEvent): string | undefined {
  if (!Array.isArray(ev.tags)) return undefined;
  const eTags = ev.tags.filter((t) => t[0] === 'e' && t[1]);
  if (eTags.length > 0) {
    const replyTag = eTags.find((t) => t[3] === 'reply');
    if (replyTag) return replyTag[1];
    const nonMentionTag = eTags.find((t) => t[3] !== 'mention');
    if (nonMentionTag) return nonMentionTag[1];
    return eTags[eTags.length - 1][1];
  }
  const upperETags = ev.tags.filter((t) => t[0] === 'E' && t[1]);
  if (upperETags.length > 0) {
    return upperETags[upperETags.length - 1][1];
  }
  return undefined;
}

function isReplyPost(post: Pick<NostrEvent, 'kind' | 'tags' | 'content'>): boolean {
  if (post.kind !== 1) return false;
  if (hasQuoteReference(post as NostrEvent)) return false;
  return Boolean(getReplyTargetEventId(post as NostrEvent));
}

function isPhantomTimelineVisiblePost(post: ExtendedTimelinePost): boolean {
  if (post.repostedBy) return true;
  return !isReplyPost(post);
}

function clampHinotoriDateString(dateStr?: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return MIN_HINOTORI_DATE;
  }
  return dateStr < MIN_HINOTORI_DATE ? MIN_HINOTORI_DATE : dateStr;
}

export function getDefaultHinotoriDateString(): string {
  const d = new Date();
  const yyyy = String(d.getFullYear());
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return clampHinotoriDateString(`${yyyy}-${mm}-${dd}`);
}

function getHinotoriTargetTimestamp(hinotoriDate?: string): number {
  const safeDateStr = clampHinotoriDateString(hinotoriDate);
  const now = new Date();
  const [yStr, mStr, dStr] = safeDateStr.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);

  const target = new Date(
    year,
    month - 1,
    day,
    now.getHours(),
    now.getMinutes(),
    now.getSeconds(),
    0
  );
  if (!Number.isNaN(target.getTime())) {
    return Math.floor(target.getTime() / 1000);
  }
  return Math.floor(now.getTime() / 1000);
}

function safeWriteStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

async function queryWithTimeout<T>(
  relayList: string[],
  filter: Record<string, unknown>,
  timeoutMs: number = QUERY_TIMEOUT_MS
): Promise<T[]> {
  if (!relayList || relayList.length === 0) return [];
  return new Promise<T[]>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve([]);
      }
    }, timeoutMs);

    pool
      .querySync(relayList, filter as any)
      .then((res) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve((res as unknown as T[]) || []);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve([]);
        }
      });
  });
}

async function queryPostsByAuthorsChunked(
  relayList: string[],
  authors: string[],
  baseFilter: Record<string, unknown>
): Promise<NostrEvent[]> {
  if (authors.length === 0) {
    return queryWithTimeout<NostrEvent>(relayList, baseFilter);
  }

  const chunks: string[][] = [];
  for (let i = 0; i < authors.length; i += AUTHORS_CHUNK_SIZE) {
    chunks.push(authors.slice(i, i + AUTHORS_CHUNK_SIZE));
  }

  const results = await Promise.all(
    chunks.map((chunk) =>
      queryWithTimeout<NostrEvent>(relayList, {
        ...baseFilter,
        authors: chunk,
      })
    )
  );

  const map = new Map<string, NostrEvent>();
  for (const list of results) {
    for (const ev of list) {
      if (ev?.id && !map.has(ev.id)) {
        map.set(ev.id, ev);
      }
    }
  }
  return Array.from(map.values());
}

function getPostSortTime(post: ExtendedTimelinePost): number {
  return post.repostedBy?.created_at ?? post.sortTimestamp ?? post.created_at;
}

function getPostUniqueKey(post: ExtendedTimelinePost): string {
  if (post.timelineKey) return post.timelineKey;
  if (post.repostedBy) return `repost:${post.repostedBy.repostEventId}`;
  return `note:${post.id}`;
}

async function resolveTimelineEvents(
  relayList: string[],
  rawEvents: NostrEvent[],
  allowedAuthors: Set<string>,
  timeCheck?: (eventTimestamp: number) => boolean
): Promise<ExtendedTimelinePost[]> {
  const validSourceEvents = rawEvents.filter(
    (ev) =>
      ev &&
      ev.id &&
      allowedAuthors.has(ev.pubkey) &&
      (!timeCheck || timeCheck(ev.created_at))
  );

  const resolved: ExtendedTimelinePost[] = [];
  const missingTargetIds = new Set<string>();
  const pendingReposts: Array<{
    repostEvent: NostrEvent;
    targetId: string;
  }> = [];

  for (const ev of validSourceEvents) {
    if (ev.kind === 1) {
      resolved.push({
        ...ev,
        reactions: [],
        timelineKey: `note:${ev.id}`,
        sortTimestamp: ev.created_at,
      });
    } else if (ev.kind === 6) {
      let embeddedNote: NostrEvent | null = null;
      if (ev.content && ev.content.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(ev.content);
          if (parsed && parsed.id && parsed.pubkey && typeof parsed.content === 'string') {
            embeddedNote = parsed as NostrEvent;
          }
        } catch {}
      }

      if (embeddedNote) {
        resolved.push({
          ...embeddedNote,
          reactions: [],
          repostedBy: {
            repostEventId: ev.id,
            pubkey: ev.pubkey,
            created_at: ev.created_at,
          },
          timelineKey: `repost:${ev.id}`,
          sortTimestamp: ev.created_at,
        });
      } else {
        const eTag = ev.tags?.find((t) => t[0] === 'e' && t[1]);
        if (eTag?.[1]) {
          missingTargetIds.add(eTag[1]);
          pendingReposts.push({ repostEvent: ev, targetId: eTag[1] });
        }
      }
    }
  }

  if (missingTargetIds.size > 0) {
    const fetchedTargets = await queryWithTimeout<NostrEvent>(relayList, {
      ids: Array.from(missingTargetIds).slice(0, 60),
      kinds: [1],
    });
    const targetMap = new Map<string, NostrEvent>();
    for (const t of fetchedTargets) {
      if (t?.id) targetMap.set(t.id, t);
    }

    for (const item of pendingReposts) {
      const targetNote = targetMap.get(item.targetId);
      if (targetNote) {
        resolved.push({
          ...targetNote,
          reactions: [],
          repostedBy: {
            repostEventId: item.repostEvent.id,
            pubkey: item.repostEvent.pubkey,
            created_at: item.repostEvent.created_at,
          },
          timelineKey: `repost:${item.repostEvent.id}`,
          sortTimestamp: item.repostEvent.created_at,
        });
      }
    }
  }

  const uniqueMap = new Map<string, ExtendedTimelinePost>();
  for (const item of resolved) {
    const key = getPostUniqueKey(item);
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, item);
    }
  }

  return Array.from(uniqueMap.values()).sort(
    (a, b) => getPostSortTime(b) - getPostSortTime(a)
  );
}

export function useNostrTimeline(
  pubkey: string | null,
  mode: AppMode,
  isAtTop: boolean = true,
  hinotoriDate?: string,
  hinotoriFocusTimestamp?: number | null
) {
  const [phantomPosts, setPhantomPosts] = useState<ExtendedTimelinePost[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_POSTS_PHANTOM);
      if (!saved) return [];
      const parsed = JSON.parse(saved) as ExtendedTimelinePost[];
      const now = Math.floor(Date.now() / 1000);
      return parsed.filter(
        (p) =>
          now - getPostSortTime(p) < PHANTOM_TTL_SECONDS &&
          isPhantomTimelineVisiblePost(p)
      );
    } catch {
      return [];
    }
  });

  const [hinotoriPosts, setHinotoriPosts] = useState<ExtendedTimelinePost[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_POSTS_HINOTORI);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [pendingPosts, setPendingPosts] = useState<ExtendedTimelinePost[]>([]);
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(false);
  const [isLoadingMoreHinotori, setIsLoadingMoreHinotori] = useState<boolean>(false);

  const [relays, setRelays] = useState<string[]>(() => getReadRelays());

  const [userProfile, setUserProfile] = useState<UserProfile | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_PROFILE);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const phantomPostsRef = useRef<ExtendedTimelinePost[]>(phantomPosts);
  phantomPostsRef.current = phantomPosts;

  const hinotoriPostsRef = useRef<ExtendedTimelinePost[]>(hinotoriPosts);
  hinotoriPostsRef.current = hinotoriPosts;

  const pendingPostsRef = useRef<ExtendedTimelinePost[]>(pendingPosts);
  pendingPostsRef.current = pendingPosts;

  const isAtTopRef = useRef<boolean>(isAtTop);
  isAtTopRef.current = isAtTop;

  const hinotoriDateRef = useRef<string | undefined>(hinotoriDate);
  hinotoriDateRef.current = hinotoriDate;

  const hinotoriFocusTimestampRef = useRef<number | null | undefined>(hinotoriFocusTimestamp);
  hinotoriFocusTimestampRef.current = hinotoriFocusTimestamp;

  const relaysRef = useRef<string[]>(relays);
  relaysRef.current = relays;

  const allowedAuthorsRef = useRef<Set<string>>(new Set(pubkey ? [pubkey] : []));
  const replyIdsByParentRef = useRef(new Map<string, Set<string>>());
  const metadataFetchedForPubkeyRef = useRef<string | null>(null);
  const hinotoriOldestCursorRef = useRef<number | null>(null);
  const isFetchingMoreHinotoriRef = useRef<boolean>(false);

  const registerReplyEvents = useCallback((events: NostrEvent[]) => {
    let changed = false;
    for (const ev of events) {
      if (!ev?.id || !isReplyPost(ev)) continue;
      const targetId = getReplyTargetEventId(ev);
      if (!targetId) continue;

      let set = replyIdsByParentRef.current.get(targetId);
      if (!set) {
        set = new Set<string>();
        replyIdsByParentRef.current.set(targetId, set);
      }
      if (!set.has(ev.id)) {
        set.add(ev.id);
        changed = true;
      }
    }
    return changed;
  }, []);

  const applyReplyCounts = useCallback((list: ExtendedTimelinePost[]): ExtendedTimelinePost[] => {
    if (replyIdsByParentRef.current.size === 0) return list;
    let mutated = false;
    const next = list.map((p) => {
      const count = replyIdsByParentRef.current.get(p.id)?.size ?? 0;
      if (count > 0 && count !== (p.replyCount ?? 0)) {
        mutated = true;
        return { ...p, replyCount: Math.max(p.replyCount ?? 0, count) };
      }
      return p;
    });
    return mutated ? next : list;
  }, []);

  const appendToHinotoriIfCurrent = useCallback(
    (items: ExtendedTimelinePost[], persistToStorage: boolean = true) => {
      if (items.length === 0) return;
      const activeDate = hinotoriDateRef.current;
      const isDefaultToday = !activeDate || activeDate === getDefaultHinotoriDateString();
      if (!isDefaultToday || hinotoriFocusTimestampRef.current) return;

      setHinotoriPosts((prev) => {
        const prevKeys = new Set(prev.map(getPostUniqueKey));
        const uniqueNew = items.filter((p) => !prevKeys.has(getPostUniqueKey(p)));
        if (uniqueNew.length === 0) return prev;
        const merged = applyReplyCounts([...uniqueNew, ...prev]).sort(
          (a, b) => getPostSortTime(b) - getPostSortTime(a)
        );
        if (persistToStorage) {
          safeWriteStorage(STORAGE_KEY_POSTS_HINOTORI, merged);
        }
        return merged;
      });
    },
    [applyReplyCounts]
  );

  const loadNewPosts = useCallback(() => {
    const currentPending = pendingPostsRef.current;
    if (currentPending.length === 0) return;

    const now = Math.floor(Date.now() / 1000);
    let addedAllItems: ExtendedTimelinePost[] = [];

    setPhantomPosts((prev) => {
      const prevKeys = new Set(prev.map(getPostUniqueKey));
      const uniquePendingAll = currentPending.filter(
        (p) => !prevKeys.has(getPostUniqueKey(p))
      );
      addedAllItems = uniquePendingAll;

      const visiblePending = uniquePendingAll.filter(isPhantomTimelineVisiblePost);
      const updated = applyReplyCounts([...visiblePending, ...prev])
        .filter(
          (p) =>
            now - getPostSortTime(p) < PHANTOM_TTL_SECONDS &&
            isPhantomTimelineVisiblePost(p)
        )
        .sort((a, b) => getPostSortTime(b) - getPostSortTime(a));
      safeWriteStorage(STORAGE_KEY_POSTS_PHANTOM, updated);
      return updated;
    });

    appendToHinotoriIfCurrent(addedAllItems);
    setPendingPosts([]);
  }, [appendToHinotoriIfCurrent, applyReplyCounts]);

  const loadMoreHinotori = useCallback(async () => {
    if (!pubkey || isFetchingMoreHinotoriRef.current) return;
    isFetchingMoreHinotoriRef.current = true;
    setIsLoadingMoreHinotori(true);

    try {
      const currentPosts = hinotoriPostsRef.current;
      const oldestPostTime =
        currentPosts.length > 0
          ? getPostSortTime(currentPosts[currentPosts.length - 1])
          : null;

      const fallbackBase =
        typeof hinotoriFocusTimestampRef.current === 'number'
          ? hinotoriFocusTimestampRef.current
          : getHinotoriTargetTimestamp(
              hinotoriDateRef.current ?? getDefaultHinotoriDateString()
            );

      const untilTime =
        hinotoriOldestCursorRef.current !== null
          ? hinotoriOldestCursorRef.current
          : oldestPostTime !== null
          ? oldestPostTime
          : fallbackBase - HINOTORI_WINDOW_SECONDS;

      const sinceTime = untilTime - HINOTORI_WINDOW_SECONDS;
      const targetAuthors = Array.from(allowedAuthorsRef.current);
      const targetRelays = relaysRef.current;

      const rawEvents = await queryPostsByAuthorsChunked(
        targetRelays,
        targetAuthors,
        {
          kinds: [1, 6],
          since: sinceTime,
          until: untilTime,
          limit: 100,
        }
      );

      registerReplyEvents(rawEvents);

      const formatted = await resolveTimelineEvents(
        targetRelays,
        rawEvents,
        allowedAuthorsRef.current,
        (ts) => ts >= sinceTime && ts <= untilTime
      );

      hinotoriOldestCursorRef.current = sinceTime;

      setHinotoriPosts((prev) => {
        const map = new Map<string, ExtendedTimelinePost>();
        for (const existing of prev) {
          map.set(getPostUniqueKey(existing), existing);
        }
        for (const item of formatted) {
          const k = getPostUniqueKey(item);
          if (!map.has(k)) {
            map.set(k, item);
          }
        }
        const merged = applyReplyCounts(Array.from(map.values())).sort(
          (a, b) => getPostSortTime(b) - getPostSortTime(a)
        );
        safeWriteStorage(STORAGE_KEY_POSTS_HINOTORI, merged);
        return merged;
      });
    } catch (err) {
      console.error('HINOTORI追加読み込みエラー:', err);
    } finally {
      isFetchingMoreHinotoriRef.current = false;
      setIsLoadingMoreHinotori(false);
    }
  }, [pubkey, registerReplyEvents, applyReplyCounts]);

  // PHANTOM -> HINOTORI 切り替え時に、手元の phantomPosts を即座に hinotoriPosts へ反映
  useEffect(() => {
    if (mode !== 'HINOTORI') return;
    const isDefaultToday =
      !hinotoriDate || hinotoriDate === getDefaultHinotoriDateString();
    if (!isDefaultToday || hinotoriFocusTimestamp) return;

    const currentPhantom = phantomPostsRef.current;
    if (currentPhantom.length > 0) {
      appendToHinotoriIfCurrent(currentPhantom, false);
    }
  }, [mode, hinotoriDate, hinotoriFocusTimestamp, appendToHinotoriIfCurrent]);

  useEffect(() => {
    if (!pubkey) {
      setUserProfile(null);
      setPendingPosts([]);
      setHasLoadedOnce(false);
      allowedAuthorsRef.current = new Set();
      replyIdsByParentRef.current = new Map();
      metadataFetchedForPubkeyRef.current = null;
      hinotoriOldestCursorRef.current = null;
      return;
    }

    let isMounted = true;

    let activeRelays: string[] = getReadRelays();
    setRelays(activeRelays);

    let lastTabFetchMs = 0;
    let intervalId: ReturnType<typeof setInterval> | undefined;
    let isPolling = false;

    const loadCachedFollows = (): string[] => {
      try {
        const saved = localStorage.getItem(`${STORAGE_KEY_FOLLOWS}_${pubkey}`);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) return parsed;
        }
      } catch {}
      return [];
    };

    const initialCachedFollows = loadCachedFollows();
    allowedAuthorsRef.current = new Set([pubkey, ...initialCachedFollows]);

    const fetchHinotoriData = async (
      targetRelays: string[],
      targetAuthors: string[],
      nowSec: number,
      targetDateStr?: string,
      focusTs?: number | null
    ) => {
      const effectiveDateStr = targetDateStr ?? getDefaultHinotoriDateString();
      const baseTargetTimestamp =
        typeof focusTs === 'number'
          ? focusTs
          : getHinotoriTargetTimestamp(effectiveDateStr);
      const sinceTime = baseTargetTimestamp - HINOTORI_WINDOW_SECONDS;
      const untilTime =
        typeof focusTs === 'number'
          ? Math.max(baseTargetTimestamp + 30 * 60, nowSec)
          : baseTargetTimestamp;

      const rawEvents = await queryPostsByAuthorsChunked(
        targetRelays,
        targetAuthors,
        {
          kinds: [1, 6],
          since: sinceTime,
          until: untilTime,
          limit: 100,
        }
      );

      if (!isMounted) return;

      registerReplyEvents(rawEvents);

      const formatted = await resolveTimelineEvents(
        targetRelays,
        rawEvents,
        allowedAuthorsRef.current,
        (ts) => ts >= sinceTime && ts <= untilTime
      );

      if (!isMounted) return;

      hinotoriOldestCursorRef.current =
        hinotoriOldestCursorRef.current !== null
          ? Math.min(hinotoriOldestCursorRef.current, sinceTime)
          : sinceTime;

      setHinotoriPosts((prev) => {
        const map = new Map<string, ExtendedTimelinePost>();
        for (const item of formatted) {
          map.set(getPostUniqueKey(item), item);
        }
        const isDefaultToday =
          !effectiveDateStr || effectiveDateStr === getDefaultHinotoriDateString();
        if (isDefaultToday && !focusTs) {
          for (const existing of prev) {
            const k = getPostUniqueKey(existing);
            if (!map.has(k) && getPostSortTime(existing) <= nowSec) {
              map.set(k, existing);
            }
          }
        }
        const merged = applyReplyCounts(Array.from(map.values())).sort(
          (a, b) => getPostSortTime(b) - getPostSortTime(a)
        );
        setTimeout(() => {
          safeWriteStorage(STORAGE_KEY_POSTS_HINOTORI, merged);
        }, 0);
        return merged;
      });
    };

    const fetchTimelineOnce = async (isTabReturn: boolean = false, forceMetadata: boolean = false) => {
      if (!isMounted) return;
      if (isTabReturn && Date.now() - lastTabFetchMs < TAB_RETURN_COOLDOWN_MS) {
        return;
      }
      lastTabFetchMs = Date.now();

      try {
        const cachedFollows = loadCachedFollows();
        const initialAuthors = Array.from(new Set([pubkey, ...cachedFollows]));
        allowedAuthorsRef.current = new Set(initialAuthors);

        let userRelays = activeRelays;
        let targetAuthors = initialAuthors;

        const shouldFetchMetadata =
          forceMetadata || metadataFetchedForPubkeyRef.current !== pubkey;

        if (shouldFetchMetadata) {
          const hasLocalCustomRelays = !!localStorage.getItem(STORAGE_KEY_RELAY_CONFIGS);

          const [relayListEvents, profileEvents, contactEvents] = await Promise.all([
            queryWithTimeout<NostrEvent>(
              Array.from(new Set([...activeRelays, ...DEFAULT_RELAYS].map(normalizeRelayUrl))),
              {
                kinds: [10002],
                authors: [pubkey],
                limit: 1,
              }
            ),
            queryWithTimeout<NostrEvent>(activeRelays, {
              kinds: [0],
              authors: [pubkey],
              limit: 1,
            }),
            queryWithTimeout<NostrEvent>(activeRelays, {
              kinds: [3],
              authors: [pubkey],
              limit: 1,
            }),
          ]);

          if (!isMounted) return;

          metadataFetchedForPubkeyRef.current = pubkey;

          if (!hasLocalCustomRelays && relayListEvents.length > 0) {
            const parsedConfigs = parseNip65RelayConfigs(relayListEvents[0]);
            if (parsedConfigs.length > 0) {
              const savedConfigs = saveStoredRelayConfigs(parsedConfigs);
              const readUrls = savedConfigs.filter((r) => r.read).map((r) => r.url);
              if (readUrls.length > 0) {
                userRelays = readUrls;
                activeRelays = readUrls;
                setRelays(readUrls);
              }
            }
          }

          if (profileEvents.length > 0) {
            try {
              const parsedProfile = JSON.parse(profileEvents[0].content);
              setUserProfile(parsedProfile);
              safeWriteStorage(STORAGE_KEY_PROFILE, parsedProfile);
            } catch {}
          }

          const follows: string[] = [];
          if (contactEvents.length > 0) {
            for (const tag of contactEvents[0].tags) {
              if (tag[0] === 'p' && tag[1]) {
                follows.push(tag[1]);
              }
            }
            safeWriteStorage(`${STORAGE_KEY_FOLLOWS}_${pubkey}`, follows);
          }

          if (follows.length > 0) {
            targetAuthors = Array.from(new Set([pubkey, ...follows]));
          }
        }

        allowedAuthorsRef.current = new Set(targetAuthors);

        const now = Math.floor(Date.now() / 1000);

        if (mode === 'PHANTOM') {
          const rawEvents = await queryPostsByAuthorsChunked(
            userRelays,
            targetAuthors,
            {
              kinds: [1, 6],
              since: now - PHANTOM_TTL_SECONDS,
              limit: 100,
            }
          );

          if (!isMounted) return;

          registerReplyEvents(rawEvents);

          const validPosts = await resolveTimelineEvents(
            userRelays,
            rawEvents,
            allowedAuthorsRef.current,
            (ts) => now - ts < PHANTOM_TTL_SECONDS
          );

          if (!isMounted) return;

          const visibleValidPosts = validPosts.filter(isPhantomTimelineVisiblePost);

          setPhantomPosts((prev) => {
            const existingKeys = new Set(prev.map(getPostUniqueKey));
            const newItems = visibleValidPosts.filter(
              (p) => !existingKeys.has(getPostUniqueKey(p))
            );
            const merged = applyReplyCounts([...newItems, ...prev])
              .filter((p) => {
                const actorPubkey = p.repostedBy?.pubkey ?? p.pubkey;
                return (
                  now - getPostSortTime(p) < PHANTOM_TTL_SECONDS &&
                  allowedAuthorsRef.current.has(actorPubkey) &&
                  isPhantomTimelineVisiblePost(p)
                );
              })
              .sort((a, b) => getPostSortTime(b) - getPostSortTime(a));
            setTimeout(() => {
              safeWriteStorage(STORAGE_KEY_POSTS_PHANTOM, merged);
            }, 0);
            return merged;
          });

          appendToHinotoriIfCurrent(validPosts, false);
        } else {
          if ((hinotoriPostsRef.current.length > 0 || phantomPostsRef.current.length > 0) && isMounted) {
            setHasLoadedOnce(true);
          }
          await fetchHinotoriData(
            userRelays,
            targetAuthors,
            now,
            hinotoriDate,
            hinotoriFocusTimestamp
          );
        }
      } catch (err) {
        console.error('タイムライン取得エラー:', err);
      } finally {
        if (isMounted) {
          setHasLoadedOnce(true);
        }
      }
    };

    const handleRelaysUpdated = () => {
      const nextRead = getReadRelays();
      activeRelays = nextRead;
      setRelays(nextRead);
      lastTabFetchMs = 0;
      fetchTimelineOnce(false, true);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchTimelineOnce(true, false);
      }
    };

    hinotoriOldestCursorRef.current = null;
    fetchTimelineOnce(false, false);
    window.addEventListener('hinotr:relays-updated', handleRelaysUpdated);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    if (mode === 'PHANTOM') {
      intervalId = setInterval(async () => {
        if (!isMounted || document.visibilityState !== 'visible' || isPolling) return;
        isPolling = true;

        try {
          const currentTime = Math.floor(Date.now() / 1000);

          if (isAtTopRef.current) {
            setPhantomPosts((prev) => {
              const filtered = prev.filter(
                (p) =>
                  currentTime - getPostSortTime(p) < PHANTOM_TTL_SECONDS &&
                  isPhantomTimelineVisiblePost(p)
              );
              if (filtered.length !== prev.length) {
                setTimeout(() => {
                  safeWriteStorage(STORAGE_KEY_POSTS_PHANTOM, filtered);
                }, 0);
                return filtered;
              }
              return prev;
            });
          }

          const targetAuthors = Array.from(allowedAuthorsRef.current);
          if (targetAuthors.length === 0) return;

          const latestQueryTime = currentTime - PHANTOM_TTL_SECONDS;
          const newRawEvents = await queryPostsByAuthorsChunked(
            activeRelays,
            targetAuthors,
            {
              kinds: [1, 6],
              since: latestQueryTime,
              limit: 60,
            }
          );

          if (!isMounted || newRawEvents.length === 0) return;

          const replyCountsChanged = registerReplyEvents(newRawEvents);

          const resolvedNew = await resolveTimelineEvents(
            activeRelays,
            newRawEvents,
            allowedAuthorsRef.current,
            (ts) => currentTime - ts < PHANTOM_TTL_SECONDS
          );

          if (!isMounted) return;

          const existingKeys = new Set([
            ...phantomPostsRef.current.map(getPostUniqueKey),
            ...pendingPostsRef.current.map(getPostUniqueKey),
          ]);

          const validNewAll = resolvedNew.filter(
            (p) => !existingKeys.has(getPostUniqueKey(p))
          );
          const validNewVisible = validNewAll.filter(isPhantomTimelineVisiblePost);

          if (validNewAll.length > 0 || replyCountsChanged) {
            if (isAtTopRef.current) {
              setPhantomPosts((prev) => {
                const prevKeys = new Set(prev.map(getPostUniqueKey));
                const uniqueNew = validNewVisible.filter(
                  (p) => !prevKeys.has(getPostUniqueKey(p))
                );
                const combined = applyReplyCounts([...uniqueNew, ...prev]);
                if (uniqueNew.length === 0 && combined === prev) return prev;
                const updated = combined
                  .filter((p) => {
                    const actorPubkey = p.repostedBy?.pubkey ?? p.pubkey;
                    return (
                      currentTime - getPostSortTime(p) < PHANTOM_TTL_SECONDS &&
                      allowedAuthorsRef.current.has(actorPubkey) &&
                      isPhantomTimelineVisiblePost(p)
                    );
                  })
                  .sort((a, b) => getPostSortTime(b) - getPostSortTime(a));
                setTimeout(() => {
                  safeWriteStorage(STORAGE_KEY_POSTS_PHANTOM, updated);
                }, 0);
                return updated;
              });
              appendToHinotoriIfCurrent(validNewAll, false);
            } else {
              if (replyCountsChanged) {
                setPhantomPosts((prev) => {
                  const updated = applyReplyCounts(prev);
                  if (updated !== prev) {
                    setTimeout(() => {
                      safeWriteStorage(STORAGE_KEY_POSTS_PHANTOM, updated);
                    }, 0);
                  }
                  return updated;
                });
              }
              if (validNewAll.length > 0) {
                setPendingPosts((prev) => {
                  const prevKeys = new Set(prev.map(getPostUniqueKey));
                  const uniqueNew = validNewAll.filter(
                    (p) => !prevKeys.has(getPostUniqueKey(p))
                  );
                  if (uniqueNew.length === 0) return prev;
                  return [...uniqueNew, ...prev]
                    .filter((p) => currentTime - getPostSortTime(p) < PHANTOM_TTL_SECONDS)
                    .sort((a, b) => getPostSortTime(b) - getPostSortTime(a));
                });
              }
            }
          }
        } catch (err) {
          console.error('バックグラウンド更新エラー:', err);
        } finally {
          isPolling = false;
        }
      }, PHANTOM_POLL_INTERVAL_MS);
    }

    return () => {
      isMounted = false;
      window.removeEventListener('hinotr:relays-updated', handleRelaysUpdated);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (intervalId) clearInterval(intervalId);
      pool.close(activeRelays);
    };
  }, [
    pubkey,
    mode,
    hinotoriDate,
    hinotoriFocusTimestamp,
    appendToHinotoriIfCurrent,
    registerReplyEvents,
    applyReplyCounts,
  ]);

  const posts = mode === 'PHANTOM' ? phantomPosts : hinotoriPosts;
  const visiblePendingPosts =
    mode === 'PHANTOM'
      ? pendingPosts.filter(isPhantomTimelineVisiblePost)
      : [];

  return {
    posts,
    phantomPosts,
    pendingPosts: visiblePendingPosts,
    loadNewPosts,
    loadMoreHinotori,
    isLoadingMoreHinotori,
    relays,
    userProfile,
    hasLoadedOnce,
  };
}
