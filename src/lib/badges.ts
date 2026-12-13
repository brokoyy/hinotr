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

// 日本語圏・Yakitofu・主要クライアントで広く使われる補完用リレー
const BADGE_DISCOVERY_RELAYS = [
  'wss://yabu.me',
  'wss://r.kojira.io',
  'wss://relay-jp.nostr.wirednet.jp',
  'wss://nostr-relay.nokotaro.com',
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.nostr.band',
  'wss://relay.snort.social',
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
      [...getWriteRelays(), ...DEFAULT_RELAYS, 'wss://yabu.me', 'wss://nos.lol', 'wss://relay.damus.io']
        .map(normalizeRelayUrl)
        .filter(Boolean)
    )
  );
}

export function getYakitofuUrl(_badge?: Partial<BadgeDefinition> | null): string {
  return YAKITOFU_BASE_URL;
}

/**
 * 複数リレーから取りこぼしなくイベントを集約するヘルパー
 * （一部のリレーだけ先にEOSEを返しても、最大 maxWaitMs まで他のリレーの応答を待つ）
 */
function collectEventsFromRelays(
  relays: string[],
  filter: Filter,
  maxWaitMs = 2800
): Promise<NostrEvent[]> {
  const uniqueRelays = Array.from(new Set(relays.map(normalizeRelayUrl).filter(Boolean)));
  if (uniqueRelays.length === 0) return Promise.resolve([]);

  return new Promise((resolve) => {
    const eventsById = new Map<string, NostrEvent>();
    let settled = false;
    let eoseCount = 0;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        sub.close();
      } catch {}
      resolve(Array.from(eventsById.values()));
    };

    const timer = setTimeout(finish, maxWaitMs);

    const sub = pool.subscribeMany(uniqueRelays, [filter] as any, {
      onevent(ev: NostrEvent) {
        if (ev?.id && !eventsById.has(ev.id)) {
          eventsById.set(ev.id, ev);
        }
      },
      oneose() {
        eoseCount += 1;
        if (eoseCount >= uniqueRelays.length) {
          finish();
        }
      },
    } as any);
  });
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

  return {
    coordinate,
    issuerPubkey: ev.pubkey,
    dTag,
    name: nameTag || dTag,
    description: descTag,
    image: imageTag,
    thumb: thumbTag || imageTag,
    event: ev,
  };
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
    const events = await collectEventsFromRelays(
      targetRelays,
      {
        kinds: [30009],
        authors,
        limit: Math.max(200, uniqueCoords.length * 15),
      },
      2800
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

export async function fetchUserProfileBadges(
  pubkey: string,
  relays: string[] = getBadgeReadRelays()
): Promise<{ badges: ProfileBadgeItem[]; profileBadgesEvent: NostrEvent | null }> {
  if (!pubkey) return { badges: [], profileBadgesEvent: null };

  const initialRelays = getBadgeReadRelays(relays);

  try {
    // 全リレーから kind: 30008 を集めて、確実に created_at が最新のものを採用する
    const events = await collectEventsFromRelays(
      initialRelays,
      {
        kinds: [30008],
        authors: [pubkey],
        '#d': ['profile_badges'],
        limit: 20,
      },
      2500
    );

    const latestEvent =
      events.length > 0
        ? [...events].sort((a, b) => b.created_at - a.created_at)[0]
        : null;

    if (!latestEvent) {
      return { badges: [], profileBadgesEvent: null };
    }

    const pairs = extractProfileBadgePairs(latestEvent);
    if (pairs.length === 0) {
      return { badges: [], profileBadgesEvent: latestEvent };
    }

    // kind: 30008 内のリレーヒント（aタグ・eタグの第3要素）もすべて収集
    const hintRelays: string[] = [];
    for (const tag of latestEvent.tags) {
      if ((tag[0] === 'a' || tag[0] === 'e') && typeof tag[2] === 'string' && tag[2]) {
        hintRelays.push(tag[2]);
      }
    }

    const combinedRelays = getBadgeReadRelays([...initialRelays, ...hintRelays]);
    const defs = await fetchBadgeDefinitionsByCoordinates(
      pairs.map((p) => p.coordinate),
      combinedRelays
    );

    const badges: ProfileBadgeItem[] = pairs.map((pair) => ({
      coordinate: pair.coordinate,
      awardEventId: pair.awardEventId,
      relayHint: pair.relayHint,
      definition: defs[pair.coordinate] || {
        coordinate: pair.coordinate,
        issuerPubkey: '',
        dTag: pair.coordinate.split(':')[2] || 'badge',
        name: pair.coordinate.split(':')[2] || 'Badge',
      },
    }));

    return { badges, profileBadgesEvent: latestEvent };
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
    const existingList = await collectEventsFromRelays(
      readRelays,
      {
        kinds: [30008],
        authors: [auth.pubkey],
        '#d': ['profile_badges'],
        limit: 10,
      },
      2200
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
