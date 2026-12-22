import { nip44, type Event as NostrEvent } from 'nostr-tools';
import type { CustomLive, MyLiveHistory } from '../types/liveHistoryTypes';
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

export const LIVE_HISTORY_EVENT_KIND = 30078;
export const LIVE_HISTORY_D_TAG = 'hinotr:live-gym-history';
export const LIVE_HISTORY_PRIVATE_D_TAG = 'hinotr:live-gym-history-private';

export interface PublishPublicLiveHistoryParams {
  pubkey: string;
  auth: StoredAuth | null;
  history: MyLiveHistory;
}

export interface PublicLiveHistoryFetchResult {
  history: MyLiveHistory;
  createdAt: number;
  eventId: string;
}

interface PublicLiveHistoryPayload {
  version: 1;
  tourIds: string[];
  customLives: CustomLive[];
}

function getTargetReadRelays(): string[] {
  return Array.from(
    new Set([...getReadRelays(), ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
  );
}

function getTargetWriteRelays(): string[] {
  return Array.from(
    new Set([...getWriteRelays(), ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
  );
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(clean)) {
    throw new Error('秘密鍵の形式が不正です。');
  }
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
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
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim()
        : `custom-${name.toLowerCase()}-${year ?? 'none'}`;

    const dedupeKey = `${name.toLowerCase()}::${year ?? ''}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    result.push({ id, name, year });
  }

  return result;
}

function sanitizeHistoryPayload(raw: unknown): MyLiveHistory {
  if (!raw || typeof raw !== 'object') {
    return { version: 1, tourIds: [], customLives: [] };
  }
  const obj = raw as Record<string, unknown>;
  const tourIds = Array.isArray(obj.tourIds)
    ? Array.from(
        new Set(
          obj.tourIds.filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0
          )
        )
      )
    : [];

  return {
    version: 1,
    tourIds,
    customLives: sanitizeCustomLives(obj.customLives),
  };
}

function parseHistoryFromJson(rawText: string): MyLiveHistory | null {
  if (!rawText || !rawText.trim()) return null;
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    return sanitizeHistoryPayload(parsed);
  } catch {
    return null;
  }
}

async function encryptNip44ToSelf(
  pubkey: string,
  auth: StoredAuth | null,
  plaintext: string
): Promise<string> {
  if (auth?.method === 'nsec' && auth.privkeyHex) {
    const privBytes = hexToBytes(auth.privkeyHex);
    const conversationKey = nip44.v2.utils.getConversationKey(privBytes, pubkey);
    return nip44.v2.encrypt(plaintext, conversationKey);
  }

  const nostrExt = (window as any)?.nostr;
  if (nostrExt?.nip44?.encrypt) {
    return await nostrExt.nip44.encrypt(pubkey, plaintext);
  }

  throw new Error(
    'NIP-44暗号化に非対応のログイン方法です（秘密鍵またはNIP-44対応拡張機能が必要です）。'
  );
}

async function decryptNip44FromSelf(
  pubkey: string,
  auth: StoredAuth | null,
  ciphertext: string
): Promise<string> {
  if (auth?.method === 'nsec' && auth.privkeyHex) {
    const privBytes = hexToBytes(auth.privkeyHex);
    const conversationKey = nip44.v2.utils.getConversationKey(privBytes, pubkey);
    return nip44.v2.decrypt(ciphertext, conversationKey);
  }

  const nostrExt = (window as any)?.nostr;
  if (nostrExt?.nip44?.decrypt) {
    return await nostrExt.nip44.decrypt(pubkey, ciphertext);
  }

  throw new Error('NIP-44復号に非対応のログイン方法です。');
}

async function publishEventToRelays(
  template: {
    kind: number;
    created_at: number;
    tags: string[][];
    content: string;
  },
  pubkey: string,
  auth: StoredAuth | null
): Promise<NostrEvent> {
  const signedEvent = await signNostrEvent(template, auth);
  if (!signedEvent) {
    throw new Error(
      '参戦履歴イベントの署名に失敗しました。ログイン状態を確認してください。'
    );
  }

  if (signedEvent.pubkey !== pubkey) {
    throw new Error('署名された公開鍵と現在のアカウントが一致しません。');
  }

  const writeRelays = getTargetWriteRelays();
  const publishResults = await Promise.allSettled(
    pool.publish(writeRelays, signedEvent as any)
  );

  const hasFulfilled = publishResults.some((res) => res.status === 'fulfilled');
  if (!hasFulfilled && writeRelays.length > 0) {
    throw new Error('Nostrリレーへの送信に失敗しました。');
  }

  return signedEvent;
}

export async function publishPublicLiveHistory({
  pubkey,
  auth,
  history,
}: PublishPublicLiveHistoryParams): Promise<NostrEvent> {
  if (!pubkey) {
    throw new Error('公開鍵が取得できません。');
  }

  const sanitized = sanitizeHistoryPayload(history);
  const payload: PublicLiveHistoryPayload = {
    version: 1,
    tourIds: sanitized.tourIds,
    customLives: sanitized.customLives,
  };

  const tags: string[][] = [
    ['d', LIVE_HISTORY_D_TAG],
    ['app', 'hinotr'],
    ['t', 'bz-live-gym'],
    ...sanitized.tourIds.map((tourId) => ['r', `livegym:${tourId}`]),
    buildClientTag(),
  ];

  return publishEventToRelays(
    {
      kind: LIVE_HISTORY_EVENT_KIND,
      created_at: Math.floor(Date.now() / 1000),
      tags,
      content: JSON.stringify(payload),
    },
    pubkey,
    auth
  );
}

export async function publishPrivateLiveHistory({
  pubkey,
  auth,
  history,
}: PublishPublicLiveHistoryParams): Promise<NostrEvent> {
  if (!pubkey) {
    throw new Error('公開鍵が取得できません。');
  }

  const sanitized = sanitizeHistoryPayload(history);
  const payload: PublicLiveHistoryPayload = {
    version: 1,
    tourIds: sanitized.tourIds,
    customLives: sanitized.customLives,
  };

  const encryptedContent = await encryptNip44ToSelf(
    pubkey,
    auth,
    JSON.stringify(payload)
  );

  const tags: string[][] = [
    ['d', LIVE_HISTORY_PRIVATE_D_TAG],
    ['app', 'hinotr'],
    ['encrypted', 'nip44'],
    buildClientTag(),
  ];

  return publishEventToRelays(
    {
      kind: LIVE_HISTORY_EVENT_KIND,
      created_at: Math.floor(Date.now() / 1000),
      tags,
      content: encryptedContent,
    },
    pubkey,
    auth
  );
}

export async function fetchPublicLiveHistory(
  pubkey: string
): Promise<PublicLiveHistoryFetchResult | null> {
  if (!pubkey) return null;

  const readRelays = getTargetReadRelays();
  if (readRelays.length === 0) return null;

  const events = await pool.querySync(readRelays, {
    kinds: [LIVE_HISTORY_EVENT_KIND],
    authors: [pubkey],
    '#d': [LIVE_HISTORY_D_TAG],
    limit: 20,
  } as any);

  if (!Array.isArray(events) || events.length === 0) {
    return null;
  }

  const sorted = [...events].sort((a, b) => {
    if (b.created_at !== a.created_at) {
      return b.created_at - a.created_at;
    }
    return a.id.localeCompare(b.id);
  });

  for (const ev of sorted) {
    const parsed = parseHistoryFromJson(ev.content);
    if (parsed) {
      return {
        history: parsed,
        createdAt: ev.created_at,
        eventId: ev.id,
      };
    }
  }

  return null;
}

export async function fetchPrivateLiveHistory(
  pubkey: string,
  auth: StoredAuth | null
): Promise<PublicLiveHistoryFetchResult | null> {
  if (!pubkey) return null;

  const readRelays = getTargetReadRelays();
  if (readRelays.length === 0) return null;

  const events = await pool.querySync(readRelays, {
    kinds: [LIVE_HISTORY_EVENT_KIND],
    authors: [pubkey],
    '#d': [LIVE_HISTORY_PRIVATE_D_TAG],
    limit: 20,
  } as any);

  if (!Array.isArray(events) || events.length === 0) {
    return null;
  }

  const sorted = [...events].sort((a, b) => {
    if (b.created_at !== a.created_at) {
      return b.created_at - a.created_at;
    }
    return a.id.localeCompare(b.id);
  });

  for (const ev of sorted) {
    try {
      const decrypted = await decryptNip44FromSelf(pubkey, auth, ev.content);
      const parsed = parseHistoryFromJson(decrypted);
      if (parsed) {
        return {
          history: parsed,
          createdAt: ev.created_at,
          eventId: ev.id,
        };
      }
    } catch {
      // 復号できない古いイベントがあれば次を試す
    }
  }

  return null;
}
