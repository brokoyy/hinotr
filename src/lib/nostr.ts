import { SimplePool, getPublicKey, nip19, finalizeEvent, type EventTemplate } from 'nostr-tools';
import type { NostrEvent } from '../types/nostr';

// デフォルト接続用リレー
export const DEFAULT_RELAYS = [
  'wss://r.kojira.io',
  'wss://relay-jp.nostr.wirednet.jp',
  'wss://nos.lol',
  'wss://relay.nostr.band',
];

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

export function buildClientTag(): string[] {
  return [
    'client',
    HINOTR_CLIENT_NAME,
    HINOTR_NIP89_ADDRESS,
    HINOTR_NIP89_RELAY_HINT,
  ];
}

export type AuthMethod = 'nip07' | 'nsec';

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
  const readRelays: string[] = [];
  for (const tag of event.tags) {
    if (tag[0] === 'r' && tag[1]) {
      const url = tag[1];
      const marker = tag[2]; // 'read', 'write', または未指定
      if (!marker || marker === 'read') {
        readRelays.push(url);
      }
    }
  }
  return readRelays;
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
    new Set([...(params.targetRelays || []), ...DEFAULT_RELAYS])
  );

  const tags: string[][] = [
    ['d', HINOTR_NIP89_D_TAG],
    ['k', '1'],
    ['k', '6'],
    ['k', '7'],
    ['web', `${baseUrl}/<bech32>`, 'nevent'],
    ['web', baseUrl],
  ];

  const profilePayload: Record<string, string> = {
    name: appName,
    display_name: appName,
    about:
      params.about?.trim() ||
      'PHANTOM & HINOTORI timeline Nostr web client',
  };

  if (params.picture?.trim()) {
    profilePayload.picture = params.picture.trim();
  }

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
