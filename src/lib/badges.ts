import type { Event as NostrEvent, Filter } from 'nostr-tools';
import {
  pool,
  DEFAULT_RELAYS,
  getReadRelays,
  getWriteRelays,
  normalizeRelayUrl,
  signNostrEvent,
  buildClientTag,
  type StoredAuth,
} from './nostr';

export const YAKITOFU_BASE_URL = 'https://yakitofu.org/';

const BADGE_DISCOVERY_RELAYS = [
  'wss://yabu.me',
  'wss://relay.damus.io',
  'wss://r.kojira.io',
  'wss://nostr.bitcoiner.social',
  'wss://nostr.land',
  'wss://nostr.mom',
  'wss://nos.lol',
  'wss://relay.nostr.band',
  'wss://relay.primal.net',
  'wss://relay-jp.nostr.wirednet.jp',
  'wss://nostr-relay.nokotaro.com',
];

export interface BadgeDefinition {
  coordinate: string; // "30009:<issuerPubkey>:<dTag>"
  issuerPubkey: string;
  dTag: string;
  name: string;
  description?: string;
  image?: string;
  thumb?: string;
  event?: NostrEvent;
}

export interface ProfileBadgeItem {
  coordinate: string;
  awardEventId?: string;
  relayHint?: string;
  definition: BadgeDefinition;
  awardEvent?: NostrEvent;
}

export function getBadgeReadRelays(extraRelays: string[] = []): string[] {
  return Array.from(
    new Set(
      [...getReadRelays(), ...DEFAULT_RELAYS, ...BADGE_DISCOVERY_RELAYS, ...extraRelays]
        .map(normalizeRelayUrl)
        .filter(Boolean)
    )
  );
}

export function getBadgeWriteRelays(): string[] {
  return Array.from(
    new Set(
      [
        ...getWriteRelays(),
        ...DEFAULT_RELAYS,
        'wss://yabu.me',
        'wss://relay.damus.io',
        'wss://r.kojira.io',
        'wss://nostr.bitcoiner.social',
        'wss://nostr.land',
        'wss://nostr.mom',
      ]
        .map(normalizeRelayUrl)
        .filter(Boolean)
    )
  );
}

export function getYakitofuUrl(_badge?: Partial<BadgeDefinition> | null): string {
  return YAKITOFU_BASE_URL;
}

function isValidUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function queryAllRelaysIndividually(
  relays: string[],
  filter: Filter,
  timeoutMs = 4000
): Promise<NostrEvent[]> {
  const uniqueRelays = Array.from(new Set(relays.map(normalizeRelayUrl).filter(Boolean)));
  if (uniqueRelays.length === 0) return [];

  const tasks = uniqueRelays.map(async (relayUrl) => {
    try {
      const queryPromise = pool.querySync([relayUrl], filter as any);
      const timeoutPromise = new Promise<NostrEvent[]>((resolve) =>
        setTimeout(() => resolve([]), timeoutMs)
      );
      const res = await Promise.race([queryPromise, timeoutPromise]);
      return Array.isArray(res) ? res : [];
    } catch {
      return [];
    }
  });

  const settled = await Promise.allSettled(tasks);
  const byId = new Map<string, NostrEvent>();

  for (const item of settled) {
    if (item.status !== 'fulfilled') continue;
    for (const ev of item.value) {
      if (ev?.id && !byId.has(ev.id)) {
        byId.set(ev.id, ev);
      }
    }
  }

  return Array.from(byId.values());
}

export function parseBadgeCoordinate(
  coord: string | undefined
): { kind: number; pubkey: string; dTag: string } | null {
  if (!coord) return null;
  const parts = coord.split(':');
  if (parts.length < 3) return null;
  const kind = Number(parts[0]);
  const pubkey = parts[1];
  const dTag = parts.slice(2).join(':');
  if (!Number.isFinite(kind) || !pubkey || !dTag) return null;
  return { kind, pubkey, dTag };
}

export function extractBadgeCoordinateFromEvent(ev: NostrEvent): string | null {
  if (!Array.isArray(ev?.tags)) return null;
  const aTag = ev.tags.find(
    (t) => t[0] === 'a' && typeof t[1] === 'string' && t[1].startsWith('30009:')
  );
  return aTag ? aTag[1] : null;
}

export function parseBadgeDefinitionEvent(ev: NostrEvent): BadgeDefinition | null {
  if (!ev || ev.kind !== 30009) return null;
  const dTag = ev.tags?.find((t) => t[0] === 'd')?.[1] || '';
  if (!dTag) return null;

  const coordinate = `30009:${ev.pubkey}:${dTag}`;
  const nameTag = ev.tags?.find((t) => t[0] === 'name')?.[1]?.trim();
  const descTag = ev.tags?.find((t) => t[0] === 'description')?.[1]?.trim();
  const imageTag = ev.tags?.find((t) => t[0] === 'image')?.[1]?.trim();
  const thumbTag = ev.tags?.find((t) => t[0] === 'thumb')?.[1]?.trim();

  const validImage = isValidUrl(imageTag) ? imageTag : undefined;
  const validThumb = isValidUrl(thumbTag) ? thumbTag : undefined;

  return {
    coordinate,
    issuerPubkey: ev.pubkey,
    dTag,
    name: nameTag || dTag,
    description: descTag,
    image: validImage,
    thumb: validThumb || validImage,
    event: ev,
  };
}

export function extractProfileBadgePairs(
  profileBadgesEvent: NostrEvent | null | undefined
): Array<{ coordinate: string; awardEventId?: string; relayHint?: string }> {
  if (!profileBadgesEvent || !Array.isArray(profileBadgesEvent.tags)) return [];

  const pairs: Array<{ coordinate: string; awardEventId?: string; relayHint?: string }> = [];
  const tags = profileBadgesEvent.tags;

  for (let i = 0; i < tags.length; i++) {
    const tag = tags[i];
    if (tag[0] === 'a' && typeof tag[1] === 'string' && tag[1].startsWith('30009:')) {
      const coordinate = tag[1];
      const relayHint = tag[2] || undefined;
      const nextTag = tags[i + 1];
      let awardEventId: string | undefined;

      if (nextTag && nextTag[0] === 'e' && typeof nextTag[1] === 'string') {
        awardEventId = nextTag[1];
        i += 1;
      }

      if (!pairs.some((p) => p.coordinate === coordinate)) {
        pairs.push({ coordinate, awardEventId, relayHint });
      }
    }
  }

  return pairs;
}

export async function fetchBadgeDefinitionsByCoordinates(
  coordinates: string[],
  relays: string[] = getBadgeReadRelays()
): Promise<Record<string, BadgeDefinition>> {
  const uniqueCoords = Array.from(new Set(coordinates.filter(Boolean)));
  const result: Record<string, BadgeDefinition> = {};
  if (uniqueCoords.length === 0) return result;

  const parsedList = uniqueCoords
    .map((coord) => ({ coord, parsed: parseBadgeCoordinate(coord) }))
    .filter(
      (entry): entry is { coord: string; parsed: { kind: number; pubkey: string; dTag: string } } =>
        Boolean(entry.parsed && entry.parsed.kind === 30009)
    );

  if (parsedList.length === 0) return result;

  const targetRelays = getBadgeReadRelays(relays);

  try {
    const authors = Array.from(new Set(parsedList.map((p) => p.parsed.pubkey)));
    const events = await queryAllRelaysIndividually(
      targetRelays,
      {
        kinds: [30009],
        authors,
        limit: Math.max(200, uniqueCoords.length * 15),
      },
      4000
    );

    const latestByCoord = new Map<string, NostrEvent>();
    for (const ev of events) {
      const def = parseBadgeDefinitionEvent(ev);
      if (!def) continue;
      if (!uniqueCoords.includes(def.coordinate)) continue;
      const existing = latestByCoord.get(def.coordinate);
      if (!existing || ev.created_at > existing.created_at) {
        latestByCoord.set(def.coordinate, ev);
      }
    }

    for (const [coord, ev] of latestByCoord.entries()) {
      const def = parseBadgeDefinitionEvent(ev);
      if (def) {
        result[coord] = def;
      }
    }
  } catch (err) {
    console.error('バッジ定義（kind 30009）取得失敗:', err);
  }

  for (const coord of uniqueCoords) {
    if (!result[coord]) {
      const parsed = parseBadgeCoordinate(coord);
      if (parsed) {
        result[coord] = {
          coordinate: coord,
          issuerPubkey: parsed.pubkey,
          dTag: parsed.dTag,
          name: parsed.dTag,
        };
      }
    }
  }

  return result;
}

export async function fetchUserProfileBadges(
  pubkey: string,
  relays: string[] = getBadgeReadRelays()
): Promise<{ badges: ProfileBadgeItem[]; profileBadgesEvent: NostrEvent | null }> {
  if (!pubkey) return { badges: [], profileBadgesEvent: null };

  const initialRelays = getBadgeReadRelays(relays);

  try {
    const events30008 = await queryAllRelaysIndividually(
      initialRelays,
      {
        kinds: [30008],
        authors: [pubkey],
        '#d': ['profile_badges'],
        limit: 10,
      },
      4000
    );

    const latest30008 =
      events30008.length > 0
        ? [...events30008].sort((a, b) => b.created_at - a.created_at)[0]
        : null;

    if (!latest30008) {
      return { badges: [], profileBadgesEvent: null };
    }

    const pairs = extractProfileBadgePairs(latest30008);
    if (pairs.length === 0) {
      return { badges: [], profileBadgesEvent: latest30008 };
    }

    const hintRelays: string[] = [];
    const eIdsFromTags: string[] = [];
    for (const tag of latest30008.tags) {
      if ((tag[0] === 'a' || tag[0] === 'e') && typeof tag[2] === 'string' && tag[2]) {
        hintRelays.push(tag[2]);
      }
      if (tag[0] === 'e' && typeof tag[1] === 'string' && tag[1]) {
        eIdsFromTags.push(tag[1]);
      }
    }

    const combinedRelays = getBadgeReadRelays([...initialRelays, ...hintRelays]);
    const coords = pairs.map((p) => p.coordinate);

    // kind: 30009（定義）と kind: 8（授与イベント）を並列で取得
    const [defs, awardsByCoord] = await Promise.all([
      fetchBadgeDefinitionsByCoordinates(coords, combinedRelays),
      (async () => {
        const map = new Map<string, NostrEvent>();
        const awardQueries: Promise<NostrEvent[]>[] = [
          queryAllRelaysIndividually(
            combinedRelays,
            {
              kinds: [8],
              '#p': [pubkey],
              limit: 100,
            },
            4000
          ),
        ];
        if (eIdsFromTags.length > 0) {
          awardQueries.push(
            queryAllRelaysIndividually(
              combinedRelays,
              {
                ids: Array.from(new Set(eIdsFromTags)),
                limit: Math.max(50, eIdsFromTags.length * 2),
              },
              3500
            )
          );
        }

        const awardResults = await Promise.all(awardQueries);
        const allAwards = awardResults
          .flat()
          .filter((ev) => ev?.kind === 8)
          .sort((a, b) => b.created_at - a.created_at);

        for (const ev8 of allAwards) {
          const pTags = (ev8.tags || []).filter((t) => t[0] === 'p' && t[1]).map((t) => t[1]);
          if (!pTags.includes(pubkey)) continue;

          const aCoord = extractBadgeCoordinateFromEvent(ev8);
          if (!aCoord || !coords.includes(aCoord)) continue;

          const def = defsOrFallback(aCoord);
          if (def?.issuerPubkey && ev8.pubkey !== def.issuerPubkey) continue;

          if (!map.has(aCoord)) {
            map.set(aCoord, ev8);
          }
        }
        return map;

        function defsOrFallback(c: string) {
          const parsed = parseBadgeCoordinate(c);
          return parsed ? { issuerPubkey: parsed.pubkey } : undefined;
        }
      })(),
    ]);

    const badges: ProfileBadgeItem[] = pairs.map((pair) => {
      const def = defs[pair.coordinate] || {
        coordinate: pair.coordinate,
        issuerPubkey: '',
        dTag: pair.coordinate.split(':')[2] || 'badge',
        name: pair.coordinate.split(':')[2] || 'Badge',
      };
      return {
        coordinate: pair.coordinate,
        awardEventId: pair.awardEventId,
        relayHint: pair.relayHint,
        definition: def,
        awardEvent: awardsByCoord.get(pair.coordinate),
      };
    });

    return { badges, profileBadgesEvent: latest30008 };
  } catch (err) {
    console.error('プロフィールバッジ（kind 30008）取得失敗:', err);
    return { badges: [], profileBadgesEvent: null };
  }
}

export async function publishBadgeToProfile(params: {
  auth: StoredAuth;
  coordinate: string;
  awardEventId?: string;
  relayHint?: string;
}): Promise<NostrEvent> {
  const { auth, coordinate, awardEventId, relayHint } = params;
  const readRelays = getBadgeReadRelays();
  const writeRelays = getBadgeWriteRelays();

  let existingEvent: NostrEvent | null = null;
  try {
    const existingList = await queryAllRelaysIndividually(
      readRelays,
      {
        kinds: [30008],
        authors: [auth.pubkey],
        '#d': ['profile_badges'],
        limit: 5,
      },
      3000
    );
    if (existingList.length > 0) {
      existingEvent = [...existingList].sort((a, b) => b.created_at - a.created_at)[0];
    }
  } catch {}

  const existingPairs = extractProfileBadgePairs(existingEvent);
  const nextPairs = existingPairs.filter((p) => p.coordinate !== coordinate);
  nextPairs.push({
    coordinate,
    awardEventId,
    relayHint: relayHint || writeRelays[0] || DEFAULT_RELAYS[0],
  });

  const nextTags: string[][] = [['d', 'profile_badges']];
  for (const pair of nextPairs) {
    const aEntry = pair.relayHint
      ? ['a', pair.coordinate, pair.relayHint]
      : ['a', pair.coordinate];
    nextTags.push(aEntry);
    if (pair.awardEventId) {
      nextTags.push(
        pair.relayHint ? ['e', pair.awardEventId, pair.relayHint] : ['e', pair.awardEventId]
      );
    }
  }
  nextTags.push(buildClientTag());

  const template = {
    kind: 30008,
    created_at: Math.floor(Date.now() / 1000),
    tags: nextTags,
    content: existingEvent?.content ?? '',
  };

  const signedEvent = await signNostrEvent(template, auth);
  if (!signedEvent) {
    throw new Error('プロフィールバッジ（kind 30008）の署名に失敗しました。');
  }

  await Promise.allSettled(pool.publish(writeRelays, signedEvent as any));
  return signedEvent;
}
