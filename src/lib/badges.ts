import { nip19 } from 'nostr-tools';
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
export const PROFILE_BADGES_KIND = 10008;
export const LEGACY_PROFILE_BADGES_KIND = 30008;
export const LEGACY_PROFILE_BADGES_IDENTIFIER = 'profile_badges';

const BADGE_DISCOVERY_RELAYS = [
  'wss://yabu.me',
  'wss://relay.damus.io',
  'wss://r.kojira.io',
  'wss://nostr.bitcoiner.social',
  'wss://nos.lol',
  'wss://relay.nostr.band',
  'wss://relay.primal.net',
  'wss://relay-jp.nostr.wirednet.jp',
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
      ]
        .map(normalizeRelayUrl)
        .filter(Boolean)
    )
  );
}

export function getYakitofuUrl(
  badge?: (Partial<BadgeDefinition> & { relayHint?: string }) | null
): string {
  const parsed = parseBadgeCoordinate(badge?.coordinate);
  const pubkey = badge?.issuerPubkey || parsed?.pubkey || '';
  const identifier = badge?.dTag || parsed?.dTag || '';

  if (!pubkey || !identifier) {
    return YAKITOFU_BASE_URL;
  }

  const relays = Array.from(
    new Set(
      [badge?.relayHint, ...BADGE_DISCOVERY_RELAYS.slice(0, 3)]
        .map((r) => (r ? normalizeRelayUrl(r) : ''))
        .filter(Boolean)
    )
  );

  try {
    const naddr = nip19.naddrEncode({
      kind: 30009,
      pubkey,
      identifier,
      ...(relays.length > 0 ? { relays } : {}),
    });
    return `${YAKITOFU_BASE_URL}${naddr}`;
  } catch {
    return YAKITOFU_BASE_URL;
  }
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

function isLegacyProfileBadgesEvent(ev: NostrEvent): boolean {
  return (
    ev.kind === LEGACY_PROFILE_BADGES_KIND &&
    Array.isArray(ev.tags) &&
    ev.tags.some(([name, value]) => name === 'd' && value === LEGACY_PROFILE_BADGES_IDENTIFIER)
  );
}

export function isProfileBadgesEvent(ev: NostrEvent): boolean {
  return Boolean(ev && (ev.kind === PROFILE_BADGES_KIND || isLegacyProfileBadgesEvent(ev)));
}

function isPreferredProfileBadgesEvent(candidate: NostrEvent, current: NostrEvent): boolean {
  if (candidate.created_at !== current.created_at) {
    return candidate.created_at > current.created_at;
  }
  if (candidate.kind !== current.kind) {
    return candidate.kind === PROFILE_BADGES_KIND;
  }
  return candidate.id < current.id;
}

export function selectProfileBadgesEvent(
  first: NostrEvent | undefined,
  second: NostrEvent | undefined
): NostrEvent | undefined {
  if (first === undefined) return second;
  if (second === undefined) return first;
  return isPreferredProfileBadgesEvent(second, first) ? second : first;
}

async function queryAllRelaysIndividually(
  relays: string[],
  filter: Filter,
  timeoutMs = 3500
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
  const eTags = tags.filter((t) => t[0] === 'e' && typeof t[1] === 'string' && t[1]);

  for (let i = 0; i < tags.length; i++) {
    const tag = tags[i];
    if (tag[0] === 'a' && typeof tag[1] === 'string' && tag[1].startsWith('30009:')) {
      const coordinate = tag[1];
      const relayHint = tag[2] || undefined;
      const nextTag = tags[i + 1];
      let awardEventId: string | undefined;

      if (nextTag && nextTag[0] === 'e' && typeof nextTag[1] === 'string') {
        awardEventId = nextTag[1];
      } else if (eTags[pairs.length]) {
        awardEventId = eTags[pairs.length][1];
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
      3500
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
    const [events10008, events30008] = await Promise.all([
      queryAllRelaysIndividually(
        initialRelays,
        {
          kinds: [PROFILE_BADGES_KIND],
          authors: [pubkey],
          limit: 10,
        },
        3500
      ),
      queryAllRelaysIndividually(
        initialRelays,
        {
          kinds: [LEGACY_PROFILE_BADGES_KIND],
          authors: [pubkey],
          '#d': [LEGACY_PROFILE_BADGES_IDENTIFIER],
          limit: 10,
        },
        3500
      ),
    ]);

    let bestEvent: NostrEvent | undefined;
    for (const ev of [...events10008, ...events30008]) {
      if (!isProfileBadgesEvent(ev)) continue;
      bestEvent = selectProfileBadgesEvent(bestEvent, ev);
    }

    if (!bestEvent) {
      return { badges: [], profileBadgesEvent: null };
    }

    const pairs = extractProfileBadgePairs(bestEvent);
    if (pairs.length === 0) {
      return { badges: [], profileBadgesEvent: bestEvent };
    }

    const hintRelays: string[] = [];
    for (const tag of bestEvent.tags) {
      if ((tag[0] === 'a' || tag[0] === 'e') && typeof tag[2] === 'string' && tag[2]) {
        hintRelays.push(tag[2]);
      }
    }

    const combinedRelays = getBadgeReadRelays([...initialRelays, ...hintRelays]);
    const coords = pairs.map((p) => p.coordinate);
    const defs = await fetchBadgeDefinitionsByCoordinates(coords, combinedRelays);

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
      };
    });

    return { badges, profileBadgesEvent: bestEvent };
  } catch (err) {
    console.error('プロフィールバッジ取得失敗:', err);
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

  let existingEvent: NostrEvent | undefined;
  try {
    const [events10008, events30008] = await Promise.all([
      queryAllRelaysIndividually(
        readRelays,
        {
          kinds: [PROFILE_BADGES_KIND],
          authors: [auth.pubkey],
          limit: 5,
        },
        3000
      ),
      queryAllRelaysIndividually(
        readRelays,
        {
          kinds: [LEGACY_PROFILE_BADGES_KIND],
          authors: [auth.pubkey],
          '#d': [LEGACY_PROFILE_BADGES_IDENTIFIER],
          limit: 5,
        },
        3000
      ),
    ]);
    for (const ev of [...events10008, ...events30008]) {
      if (isProfileBadgesEvent(ev)) {
        existingEvent = selectProfileBadgesEvent(existingEvent, ev);
      }
    }
  } catch {}

  const existingPairs = extractProfileBadgePairs(existingEvent);
  const nextPairs = existingPairs.filter((p) => p.coordinate !== coordinate);
  nextPairs.push({
    coordinate,
    awardEventId,
    relayHint: relayHint || writeRelays[0] || DEFAULT_RELAYS[0],
  });

  const nextTags: string[][] = [];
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
    kind: PROFILE_BADGES_KIND,
    created_at: Math.floor(Date.now() / 1000),
    tags: nextTags,
    content: existingEvent?.content ?? '',
  };

  const signedEvent = await signNostrEvent(template, auth);
  if (!signedEvent) {
    throw new Error('プロフィールバッジ（kind 10008）の署名に失敗しました。');
  }

  await Promise.allSettled(pool.publish(writeRelays, signedEvent as any));
  return signedEvent;
}
