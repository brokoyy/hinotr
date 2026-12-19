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

const STORAGE_KEY_PROFILE = 'hinotr_user_profile';
const STORAGE_KEY_FOLLOWS = 'hinotr_user_follows';

export const INITIAL_WINDOW_MINUTES = 178;
export const INITIAL_WINDOW_SECONDS = INITIAL_WINDOW_MINUTES * 60; // 178分（10680秒）
export const LOAD_MORE_WINDOW_SECONDS = INITIAL_WINDOW_SECONDS; // 「もっと読み込む」も178分単位で遡る
export const PHANTOM_BOUNDARY_SECONDS = 35 * 60; // 35分境界（参考定数）

const POLL_INTERVAL_MS = 1000;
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

function getReactionTargetEventIds(ev: NostrEvent): string[] {
  if (!Array.isArray(ev.tags)) return [];
  const ids = new Set<string>();
  for (const t of ev.tags) {
    if ((t[0] === 'e' || t[0] === 'E') && t[1]) {
      ids.add(t[1]);
    }
  }
  return Array.from(ids);
}

function isReplyPost(post: Pick<NostrEvent, 'kind' | 'tags' | 'content'>): boolean {
  if (post.kind !== 1) return false;
  if (hasQuoteReference(post as NostrEvent)) return false;
  return Boolean(getReplyTargetEventId(post as NostrEvent));
}

function isTimelineVisiblePost(post: ExtendedTimelinePost): boolean {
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

function isHistoricalHinotoriDate(hinotoriDate?: string): boolean {
  return Boolean(hinotoriDate && hinotoriDate !== getDefaultHinotoriDateString());
}

function getTargetEndTimestamp(
  hinotoriDate?: string,
  focusTimestamp?: number | null
): number {
  if (typeof focusTimestamp === 'number' && Number.isFinite(focusTimestamp) && focusTimestamp > 0) {
    return Math.floor(focusTimestamp);
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (!hinotoriDate || hinotoriDate === getDefaultHinotoriDateString()) {
    return nowSec;
  }
  const safeDateStr = clampHinotoriDateString(hinotoriDate);
  const now = new Date();
  const [yStr, mStr, dStr] = safeDateStr.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);

  // 指定日の現在時刻付近を基準に178分前までを取得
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
  return nowSec;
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
  _mode: AppMode = 'PHANTOM',
  isAtTop: boolean = true,
  hinotoriDate?: string,
  hinotoriFocusTimestamp?: number | null
) {
  const [timelinePosts, setTimelinePosts] = useState<ExtendedTimelinePost[]>([]);
  const [pendingPosts, setPendingPosts] = useState<ExtendedTimelinePost[]>([]);
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(false);
  const [isLoadingMoreHinotori, setIsLoadingMoreHinotori] = useState<boolean>(false);
  const [isLoadingNewerHinotori, setIsLoadingNewerHinotori] = useState<boolean>(false);

  const [relays, setRelays] = useState<string[]>(() => getReadRelays());

  const [userProfile, setUserProfile] = useState<UserProfile | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_PROFILE);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const timelinePostsRef = useRef<ExtendedTimelinePost[]>(timelinePosts);
  timelinePostsRef.current = timelinePosts;

  const pendingPostsRef = useRef<ExtendedTimelinePost[]>(pendingPosts);
  pendingPostsRef.current = pendingPosts;

  const isAtTopRef = useRef<boolean>(isAtTop);
  isAtTopRef.current = isAtTop;

  const hinotoriDateRef = useRef<string | undefined>(hinotoriDate);
  hinotoriDateRef.current = hinotoriDate;

  const hinotoriFocusRef = useRef<number | null | undefined>(hinotoriFocusTimestamp);
  hinotoriFocusRef.current = hinotoriFocusTimestamp;

  const relaysRef = useRef<string[]>(relays);
  relaysRef.current = relays;

  const allowedAuthorsRef = useRef<Set<string>>(new Set(pubkey ? [pubkey] : []));
  const replyIdsByParentRef = useRef(new Map<string, Set<string>>());
  const reactionsByTargetRef = useRef(new Map<string, Map<string, NostrEvent>>());
  const metadataFetchedForPubkeyRef = useRef<string | null>(null);
  const oldestCursorRef = useRef<number | null>(null);
  const isFetchingMoreRef = useRef<boolean>(false);
  const isFetchingNewerRef = useRef<boolean>(false);
  const isMountedRef = useRef<boolean>(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      pool.close(relaysRef.current);
    };
  }, []);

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

  const registerReactionEvents = useCallback((events: NostrEvent[]) => {
    let changed = false;
    for (const ev of events) {
      if (!ev?.id || ev.kind !== 7) continue;
      const targetIds = getReactionTargetEventIds(ev);
      if (targetIds.length === 0) continue;

      for (const targetId of targetIds) {
        let map = reactionsByTargetRef.current.get(targetId);
        if (!map) {
          map = new Map<string, NostrEvent>();
          reactionsByTargetRef.current.set(targetId, map);
        }
        if (!map.has(ev.id)) {
          map.set(ev.id, ev);
          changed = true;
        }
      }
    }
    return changed;
  }, []);

  const fetchReactionsForPosts = useCallback(
    async (relayList: string[], posts: ExtendedTimelinePost[]) => {
      const targetIds = Array.from(
        new Set(
          posts
            .flatMap((p) => [p.id, p.repostedBy?.repostEventId])
            .filter((id): id is string => Boolean(id))
        )
      );
      if (targetIds.length === 0) return false;

      const chunks: string[][] = [];
      for (let i = 0; i < targetIds.length; i += AUTHORS_CHUNK_SIZE) {
        chunks.push(targetIds.slice(i, i + AUTHORS_CHUNK_SIZE));
      }

      const results = await Promise.all(
        chunks.map((chunk) =>
          queryWithTimeout<NostrEvent>(relayList, {
            kinds: [7],
            '#e': chunk,
            limit: 500,
          })
        )
      );

      const allReactions = results.flat();
      return registerReactionEvents(allReactions);
    },
    [registerReactionEvents]
  );

  const applyPostAnnotations = useCallback(
    (list: ExtendedTimelinePost[]): ExtendedTimelinePost[] => {
      const hasReplies = replyIdsByParentRef.current.size > 0;
      const hasReactions = reactionsByTargetRef.current.size > 0;
      if (!hasReplies && !hasReactions) return list;

      let mutated = false;
      const next = list.map((p) => {
        let updated = p;

        if (hasReplies) {
          const count = replyIdsByParentRef.current.get(p.id)?.size ?? 0;
          if (count > 0 && count !== (p.replyCount ?? 0)) {
            mutated = true;
            updated = { ...updated, replyCount: Math.max(p.replyCount ?? 0, count) };
          }
        }

        if (hasReactions) {
          const reactionMap = reactionsByTargetRef.current.get(p.id);
          if (reactionMap && reactionMap.size > 0) {
            const merged = new Map<string, NostrEvent>();
            for (const r of p.reactions || []) {
              if (r?.id) merged.set(r.id, r);
            }
            for (const [id, r] of reactionMap.entries()) {
              merged.set(id, r);
            }
            const nextReactions = Array.from(merged.values());
            if (nextReactions.length !== (p.reactions?.length ?? 0)) {
              mutated = true;
              updated = { ...updated, reactions: nextReactions };
            }
          }
        }

        return updated;
      });
      return mutated ? next : list;
    },
    []
  );

  const mergePosts = useCallback(
    (items: ExtendedTimelinePost[]) => {
      if (items.length === 0) return;
      setTimelinePosts((prev) => {
        const prevKeys = new Set(prev.map(getPostUniqueKey));
        const uniqueNew = items
          .filter(isTimelineVisiblePost)
          .filter((p) => !prevKeys.has(getPostUniqueKey(p)));
        if (uniqueNew.length === 0) return applyPostAnnotations(prev);
        return applyPostAnnotations([...uniqueNew, ...prev]).sort(
          (a, b) => getPostSortTime(b) - getPostSortTime(a)
        );
      });
    },
    [applyPostAnnotations]
  );

  const loadNewPosts = useCallback(() => {
    if (isHistoricalHinotoriDate(hinotoriDateRef.current)) {
      setPendingPosts([]);
      return;
    }
    const currentPending = pendingPostsRef.current;
    if (currentPending.length === 0) return;

    mergePosts(currentPending);
    setPendingPosts([]);
  }, [mergePosts]);

  // 現在の末尾よりさらに過去を「もっと読み込む」で178分単位で追加取得
  const loadMoreHinotori = useCallback(async () => {
    if (!pubkey || isFetchingMoreRef.current) return;
    isFetchingMoreRef.current = true;
    setIsLoadingMoreHinotori(true);

    try {
      const currentPosts = timelinePostsRef.current;
      const oldestPostTime =
        currentPosts.length > 0
          ? getPostSortTime(currentPosts[currentPosts.length - 1])
          : null;

      const untilTime =
        oldestPostTime !== null
          ? oldestPostTime
          : oldestCursorRef.current !== null
          ? oldestCursorRef.current
          : getTargetEndTimestamp(hinotoriDateRef.current, hinotoriFocusRef.current) -
            INITIAL_WINDOW_SECONDS;

      const sinceTime = untilTime - LOAD_MORE_WINDOW_SECONDS;
      const targetAuthors = Array.from(allowedAuthorsRef.current);
      const targetRelays = relaysRef.current;

      const rawEvents = await queryPostsByAuthorsChunked(
        targetRelays,
        targetAuthors,
        {
          kinds: [1, 6],
          since: sinceTime,
          until: untilTime,
          limit: 120,
        }
      );

      registerReplyEvents(rawEvents);

      const formatted = await resolveTimelineEvents(
        targetRelays,
        rawEvents,
        allowedAuthorsRef.current,
        (ts) => ts >= sinceTime && ts <= untilTime
      );

      oldestCursorRef.current = sinceTime;
      mergePosts(formatted);
      const reactionsChanged = await fetchReactionsForPosts(targetRelays, formatted);
      if (reactionsChanged && isMountedRef.current) {
        setTimelinePosts((prev) => applyPostAnnotations(prev));
      }
    } catch (err) {
      console.error('過去投稿の追加読み込みエラー:', err);
    } finally {
      isFetchingMoreRef.current = false;
      setIsLoadingMoreHinotori(false);
    }
  }, [pubkey, registerReplyEvents, mergePosts, fetchReactionsForPosts, applyPostAnnotations]);

  // 現在の先頭より新しい側（178分後まで）を追加取得
  const loadNewerHinotori = useCallback(async () => {
    if (!pubkey || isFetchingNewerRef.current) return;
    isFetchingNewerRef.current = true;
    setIsLoadingNewerHinotori(true);

    try {
      const currentPosts = timelinePostsRef.current;
      const newestPostTime =
        currentPosts.length > 0
          ? Math.max(...currentPosts.map(getPostSortTime))
          : getTargetEndTimestamp(hinotoriDateRef.current, hinotoriFocusRef.current);

      const sinceTime = newestPostTime + 1;
      const nowSec = Math.floor(Date.now() / 1000);
      const untilTime = Math.min(nowSec, sinceTime + LOAD_MORE_WINDOW_SECONDS);
      if (sinceTime > untilTime) return;

      const targetAuthors = Array.from(allowedAuthorsRef.current);
      const targetRelays = relaysRef.current;

      const rawEvents = await queryPostsByAuthorsChunked(
        targetRelays,
        targetAuthors,
        {
          kinds: [1, 6],
          since: sinceTime,
          until: untilTime,
          limit: 120,
        }
      );

      registerReplyEvents(rawEvents);

      const formatted = await resolveTimelineEvents(
        targetRelays,
        rawEvents,
        allowedAuthorsRef.current,
        (ts) => ts >= sinceTime && ts <= untilTime
      );

      mergePosts(formatted);
      const reactionsChanged = await fetchReactionsForPosts(targetRelays, formatted);
      if (reactionsChanged && isMountedRef.current) {
        setTimelinePosts((prev) => applyPostAnnotations(prev));
      }
    } catch (err) {
      console.error('未来投稿の追加読み込みエラー:', err);
    } finally {
      isFetchingNewerRef.current = false;
      setIsLoadingNewerHinotori(false);
    }
  }, [pubkey, registerReplyEvents, mergePosts, fetchReactionsForPosts, applyPostAnnotations]);

  // 初期取得（現在〜178分前、または指定日〜178分前）＆メタデータ取得＆1秒ポーリング
  useEffect(() => {
    if (!pubkey) {
      setTimelinePosts([]);
      setUserProfile(null);
      setPendingPosts([]);
      setHasLoadedOnce(false);
      allowedAuthorsRef.current = new Set();
      replyIdsByParentRef.current = new Map();
      reactionsByTargetRef.current = new Map();
      metadataFetchedForPubkeyRef.current = null;
      oldestCursorRef.current = null;
      return;
    }

    let isMounted = true;
    let activeRelays: string[] = getReadRelays();
    setRelays(activeRelays);

    const isHistorical = isHistoricalHinotoriDate(hinotoriDate);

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

    const fetchInitialWindow = async (
      isTabReturn: boolean = false,
      forceMetadata: boolean = false
    ) => {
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
              Array.from(
                new Set([...activeRelays, ...DEFAULT_RELAYS].map(normalizeRelayUrl))
              ),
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

        const endSec = getTargetEndTimestamp(hinotoriDateRef.current);
        const startSec = endSec - INITIAL_WINDOW_SECONDS;
        oldestCursorRef.current = startSec;

        const rawEvents = await queryPostsByAuthorsChunked(
          userRelays,
          targetAuthors,
          {
            kinds: [1, 6],
            since: startSec,
            until: endSec,
            limit: 150,
          }
        );

        if (!isMounted) return;

        registerReplyEvents(rawEvents);

        const validPosts = await resolveTimelineEvents(
          userRelays,
          rawEvents,
          allowedAuthorsRef.current,
          (ts) => ts >= startSec && ts <= endSec
        );

        if (!isMounted) return;

        const visiblePosts = validPosts.filter(isTimelineVisiblePost);
        setTimelinePosts((prev) => {
          const existingKeys = new Set(prev.map(getPostUniqueKey));
          const newItems = visiblePosts.filter(
            (p) => !existingKeys.has(getPostUniqueKey(p))
          );
          if (newItems.length === 0 && prev.length > 0) {
            return applyPostAnnotations(prev);
          }
          return applyPostAnnotations([...newItems, ...prev]).sort(
            (a, b) => getPostSortTime(b) - getPostSortTime(a)
          );
        });

        const reactionsChanged = await fetchReactionsForPosts(userRelays, visiblePosts);
        if (reactionsChanged && isMounted) {
          setTimelinePosts((prev) => applyPostAnnotations(prev));
        }
      } catch (err) {
        console.error('タイムライン初期取得エラー:', err);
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
      fetchInitialWindow(false, true);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchInitialWindow(true, false);
      }
    };

    setTimelinePosts([]);
    setPendingPosts([]);
    fetchInitialWindow(false, false);
    window.addEventListener('hinotr:relays-updated', handleRelaysUpdated);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // 今日以外の年月日指定中は「現在時刻の新着ポーリング」を行わない
    if (!isHistorical) {
      intervalId = setInterval(async () => {
        if (!isMounted || document.visibilityState !== 'visible' || isPolling) return;
        if (isHistoricalHinotoriDate(hinotoriDateRef.current)) return;
        isPolling = true;

        try {
          const targetAuthors = Array.from(allowedAuthorsRef.current);
          if (targetAuthors.length === 0) return;

          const currentPosts = timelinePostsRef.current;
          const latestKnownTime =
            currentPosts.length > 0
              ? Math.max(...currentPosts.map(getPostSortTime))
              : Math.floor(Date.now() / 1000) - 60;

          const sinceTime = Math.max(0, latestKnownTime - 15);
          const newRawEvents = await queryPostsByAuthorsChunked(
            activeRelays,
            targetAuthors,
            {
              kinds: [1, 6],
              since: sinceTime,
              limit: 60,
            }
          );

          if (!isMounted) return;

          const replyCountsChanged = registerReplyEvents(newRawEvents);

          const resolvedNew = await resolveTimelineEvents(
            activeRelays,
            newRawEvents,
            allowedAuthorsRef.current
          );

          if (!isMounted) return;

          const visibleNew = resolvedNew.filter(isTimelineVisiblePost);
          const existingKeys = new Set([
            ...timelinePostsRef.current.map(getPostUniqueKey),
            ...pendingPostsRef.current.map(getPostUniqueKey),
          ]);

          const uniqueNew = visibleNew.filter(
            (p) => !existingKeys.has(getPostUniqueKey(p))
          );

          const reactionsChanged = await fetchReactionsForPosts(
            activeRelays,
            timelinePostsRef.current
          );

          if (!isMounted) return;

          if (uniqueNew.length > 0 || replyCountsChanged || reactionsChanged) {
            if (isAtTopRef.current) {
              setTimelinePosts((prev) => {
                const prevKeys = new Set(prev.map(getPostUniqueKey));
                const trulyNew = uniqueNew.filter(
                  (p) => !prevKeys.has(getPostUniqueKey(p))
                );
                return applyPostAnnotations([...trulyNew, ...prev]).sort(
                  (a, b) => getPostSortTime(b) - getPostSortTime(a)
                );
              });
            } else {
              if (replyCountsChanged || reactionsChanged) {
                setTimelinePosts((prev) => applyPostAnnotations(prev));
              }
              if (uniqueNew.length > 0) {
                setPendingPosts((prev) => {
                  const prevKeys = new Set(prev.map(getPostUniqueKey));
                  const trulyNew = uniqueNew.filter(
                    (p) => !prevKeys.has(getPostUniqueKey(p))
                  );
                  if (trulyNew.length === 0) return prev;
                  return [...trulyNew, ...prev].sort(
                    (a, b) => getPostSortTime(b) - getPostSortTime(a)
                  );
                });
              }
            }
          }
        } catch (err) {
          console.error('バックグラウンド更新エラー:', err);
        } finally {
          isPolling = false;
        }
      }, POLL_INTERVAL_MS);
    }

    return () => {
      isMounted = false;
      window.removeEventListener('hinotr:relays-updated', handleRelaysUpdated);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (intervalId) clearInterval(intervalId);
    };
  }, [
    pubkey,
    hinotoriDate,
    registerReplyEvents,
    fetchReactionsForPosts,
    applyPostAnnotations,
  ]);

  return {
    posts: timelinePosts,
    phantomPosts: timelinePosts,
    pendingPosts,
    loadNewPosts,
    loadMoreHinotori,
    loadMore: loadMoreHinotori,
    isLoadingMoreHinotori,
    loadNewerHinotori,
    isLoadingNewerHinotori,
    relays,
    userProfile,
    hasLoadedOnce,
  };
}
