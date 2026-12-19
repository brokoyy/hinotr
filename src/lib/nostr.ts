import { SimplePool, getPublicKey, nip19, finalizeEvent, type EventTemplate } from 'nostr-tools';
import type { NostrEvent } from '../types/nostr';
import { loginWithNosskey as authWithNosskey, signWithNosskey } from './nosskeyAuth';

// デフォルト接続用リレー
export const DEFAULT_RELAYS = [
  'wss://r.kojira.io',
  'wss://relay-jp.nostr.wirednet.jp',
  'wss://yabu.me',
  'wss://snowflare.cc',
];

export interface RelayConfig {
  url: string;
  read: boolean;
  write: boolean;
}

export const STORAGE_KEY_RELAY_CONFIGS = 'hinotr_relay_configs';
export const STORAGE_KEY_RELAYS = 'hinotr_user_relays';

export function normalizeRelayUrl(url: string): string {
  return url.trim().replace(/\/+$/, '').toLowerCase();
}

export function getDefaultRelayConfigs(): RelayConfig[] {
  return DEFAULT_RELAYS.map((url) => ({
    url: normalizeRelayUrl(url),
    read: true,
    write: true,
  }));
}

export function loadStoredRelayConfigs(): RelayConfig[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_RELAY_CONFIGS);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const seen = new Set<string>();
        const result: RelayConfig[] = [];
        for (const item of parsed) {
          const url = normalizeRelayUrl(String(item?.url || ''));
          if (!url || seen.has(url)) continue;
          seen.add(url);
          result.push({
            url,
            read: item?.read !== false,
            write: item?.write !== false,
          });
        }
        if (result.length > 0) return result;
      }
    }
  } catch {}

  try {
    const legacy = localStorage.getItem(STORAGE_KEY_RELAYS);
    if (legacy) {
      const parsed = JSON.parse(legacy);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const seen = new Set<string>();
        const result: RelayConfig[] = [];
        for (const rawUrl of parsed) {
          const url = normalizeRelayUrl(String(rawUrl || ''));
          if (!url || seen.has(url)) continue;
          seen.add(url);
          result.push({ url, read: true, write: true });
        }
        if (result.length > 0) return result;
      }
    }
  } catch {}

  return getDefaultRelayConfigs();
}

export function saveStoredRelayConfigs(configs: RelayConfig[]): RelayConfig[] {
  const seen = new Set<string>();
  const normalized: RelayConfig[] = [];

  for (const item of configs) {
    const url = normalizeRelayUrl(item.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    normalized.push({
      url,
      read: Boolean(item.read),
      write: Boolean(item.write),
    });
  }

  try {
    localStorage.setItem(STORAGE_KEY_RELAY_CONFIGS, JSON.stringify(normalized));
    const readUrls = normalized.filter((r) => r.read).map((r) => r.url);
    localStorage.setItem(
      STORAGE_KEY_RELAYS,
      JSON.stringify(readUrls.length > 0 ? readUrls : DEFAULT_RELAYS)
    );
    window.dispatchEvent(new CustomEvent('hinotr:relays-updated', { detail: normalized }));
  } catch {}

  return normalized;
}

export function getReadRelays(): string[] {
  const configs = loadStoredRelayConfigs();
  const reads = configs.filter((r) => r.read).map((r) => r.url);
  return reads.length > 0 ? reads : DEFAULT_RELAYS;
}

export function getWriteRelays(): string[] {
  const configs = loadStoredRelayConfigs();
  const writes = configs.filter((r) => r.write).map((r) => r.url);
  return writes.length > 0 ? writes : DEFAULT_RELAYS;
}

export const pool = new SimplePool();

// NIP-89 (kind: 31990) クライアント識別子設定
export const HINOTR_CLIENT_NAME = 'hinotr';
export const HINOTR_CREATOR_NPUB =
  'npub178takzd7kyxec2drcnjczxhvkpx2yry0dvraaj7ydf3xv0m4wqpspgnjhp';
export const HINOTR_CREATOR_PUBKEY_HEX: string = (() => {
  try {
    const decoded = nip19.decode(HINOTR_CREATOR_NPUB);
    return decoded.type === 'npub' ? (decoded.data as string) : '';
  } catch {
    return '';
  }
})();
export const HINOTR_NIP89_D_TAG = 'hinotr';
export const HINOTR_NIP89_ADDRESS = `31990:${HINOTR_CREATOR_PUBKEY_HEX}:${HINOTR_NIP89_D_TAG}`;
export const HINOTR_NIP89_RELAY_HINT = 'wss://relay.nostr.band';
export const DEFAULT_HINOTR_PICTURE_URL =
  'https://image.nostr.build/45bb263f025e327d0f004d6363dd21badfabd37d77fe1a873ad0935c8f8dc944.png';

export function buildClientTag(): string[] {
  return [
    'client',
    HINOTR_CLIENT_NAME,
    HINOTR_NIP89_ADDRESS,
    HINOTR_NIP89_RELAY_HINT,
  ];
}

export type AuthMethod = 'nip07' | 'nsec' | 'nosskey';

export interface StoredAuth {
  method: AuthMethod;
  pubkey: string;
  privkeyHex?: string; // nsecログイン時のみ端末内（localStorage）に保管
}

export async function loginWithNip07(): Promise<string | null> {
  if (!window.nostr) {
    alert('NIP-07拡張機能（nos2x, Albyなど）が見つかりません。');
    return null;
  }
  try {
    const pubkey = await window.nostr.getPublicKey();
    return pubkey;
  } catch (error) {
    console.error('ログインに失敗しました:', error);
    return null;
  }
}

export async function loginWithNosskey(
  mode: 'register' | 'authenticate' = 'authenticate'
): Promise<string | null> {
  try {
    const pubkey = await authWithNosskey(mode);
    return pubkey;
  } catch (error) {
    console.error('Nosskey ログインに失敗しました:', error);
    alert(
      error instanceof Error
        ? error.message
        : 'Nosskey（パスキー）ログインに失敗しました。'
    );
    return null;
  }
}

export function parsePrivateKeyInput(rawInput: string): {
  privkeyHex: string;
  pubkey: string;
} | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  try {
    if (trimmed.startsWith('nsec1')) {
      const decoded = nip19.decode(trimmed);
      if (decoded.type !== 'nsec') return null;

      const bytes = decoded.data as Uint8Array;
      const privkeyHex = Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      const pubkey = getPublicKey(bytes);
      return { privkeyHex, pubkey };
    }

    if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
      const privkeyHex = trimmed.toLowerCase();
      const bytes = new Uint8Array(
        privkeyHex.match(/.{1,2}/g)!.map((byte) => parseInt(byte, 16))
      );
      const pubkey = getPublicKey(bytes);
      return { privkeyHex, pubkey };
    }

    return null;
  } catch (error) {
    console.error('秘密鍵の解析に失敗しました:', error);
    return null;
  }
}

function hexToBytes(hex: string): Uint8Array {
  const matched = hex.match(/.{1,2}/g);
  if (!matched) return new Uint8Array();
  return new Uint8Array(matched.map((byte) => parseInt(byte, 16)));
}

export async function signNostrEvent(
  template: EventTemplate,
  auth?: StoredAuth | null
): Promise<NostrEvent | null> {
  if (auth?.method === 'nsec' && auth.privkeyHex) {
    const bytes = hexToBytes(auth.privkeyHex);
    return finalizeEvent(template, bytes) as unknown as NostrEvent;
  }

  if (auth?.method === 'nosskey') {
    return await signWithNosskey(template);
  }

  if (auth?.method === 'nip07' || !auth) {
    if (!window.nostr?.signEvent) {
      throw new Error('署名手段（NIP-07拡張機能または秘密鍵）が見つかりません。');
    }
    const signed = await window.nostr.signEvent(template);
    return signed as unknown as NostrEvent;
  }

  return null;
}

// Kind 10002 から Read リレーを抽出
export function parseNip65Relays(event: NostrEvent): string[] {
  return parseNip65RelayConfigs(event)
    .filter((r) => r.read)
    .map((r) => r.url);
}

// Kind 10002 から Read / Write 設定付きで抽出
export function parseNip65RelayConfigs(event: NostrEvent): RelayConfig[] {
  const map = new Map<string, RelayConfig>();

  for (const tag of event.tags) {
    if (tag[0] === 'r' && tag[1]) {
      const url = normalizeRelayUrl(tag[1]);
      if (!url) continue;
      const marker = tag[2]?.toLowerCase(); // 'read' | 'write' | undefined

      const current = map.get(url) ?? { url, read: false, write: false };
      if (!marker) {
        current.read = true;
        current.write = true;
      } else if (marker === 'read') {
        current.read = true;
      } else if (marker === 'write') {
        current.write = true;
      }
      map.set(url, current);
    }
  }

  return Array.from(map.values());
}

// 設定されたリレーリストを NIP-65 (kind: 10002) としてリレーに保存・発行する
export async function publishNip65Relays(
  configs: RelayConfig[],
  auth?: StoredAuth | null
): Promise<NostrEvent> {
  const normalized = saveStoredRelayConfigs(configs);
  const validRelays = normalized.filter((r) => r.read || r.write);

  if (validRelays.length === 0) {
    throw new Error('少なくとも1つのリレーで Read または Write を有効にしてください。');
  }

  const tags: string[][] = validRelays.map((r) => {
    if (r.read && r.write) {
      return ['r', r.url];
    }
    if (r.read) {
      return ['r', r.url, 'read'];
    }
    return ['r', r.url, 'write'];
  });

  const template: EventTemplate = {
    kind: 10002,
    created_at: Math.floor(Date.now() / 1000),
    tags,
    content: '',
  };

  const signed = await signNostrEvent(template, auth);
  if (!signed) {
    throw new Error('リレーリスト（kind: 10002）の署名に失敗しました。');
  }

  const publishTargets = Array.from(
    new Set([...validRelays.map((r) => r.url), ...DEFAULT_RELAYS])
  );
  await Promise.allSettled(pool.publish(publishTargets, signed as any));
  return signed;
}

// NIP-89 (kind: 31990) Handler Information イベントを発行・更新する
export async function publishHinotrHandlerEvent(
  auth: StoredAuth,
  params: {
    name?: string;
    about?: string;
    picture?: string;
    appUrl?: string;
    targetRelays?: string[];
  } = {}
): Promise<NostrEvent> {
  if (!HINOTR_CREATOR_PUBKEY_HEX || auth.pubkey !== HINOTR_CREATOR_PUBKEY_HEX) {
    throw new Error('作成者アカウント（npub178takz...）でログインしている必要があります。');
  }

  const appName = (params.name || HINOTR_CLIENT_NAME).trim();
  const baseUrl = (params.appUrl || window.location.origin).replace(/\/+$/, '');
  const relaysToPublish = Array.from(
    new Set([...(params.targetRelays || []), ...DEFAULT_RELAYS].map(normalizeRelayUrl))
  );
  const relayHint = relaysToPublish[0] || normalizeRelayUrl(HINOTR_NIP89_RELAY_HINT);

  const tags: string[][] = [
    ['d', HINOTR_NIP89_D_TAG],
    ['k', '1'],
    ['k', '6'],
    ['k', '7'],
    ['web', `${baseUrl}/<bech32>`, 'nevent', relayHint],
    ['web', baseUrl],
    ...relaysToPublish.map((url) => ['r', url]),
  ];

  const pictureUrl = (params.picture || '').trim() || DEFAULT_HINOTR_PICTURE_URL;

  const profilePayload: Record<string, string> = {
    name: appName,
    display_name: appName,
    about:
      params.about?.trim() ||
      "A Nostr client by B'z fans, for B'z fans.",
    picture: pictureUrl,
  };

  const template: EventTemplate = {
    kind: 31990,
    created_at: Math.floor(Date.now() / 1000),
    tags,
    content: JSON.stringify(profilePayload),
  };

  const signed = await signNostrEvent(template, auth);
  if (!signed) {
    throw new Error('kind: 31990 イベントの署名に失敗しました。');
  }

  await Promise.allSettled(pool.publish(relaysToPublish, signed as any));
  return signed;
}
