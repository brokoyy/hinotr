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

export type AuthMethod = 'nip07' | 'nsec';

export interface StoredAuth {
  method: AuthMethod;
  pubkey: string;
  // nsecログイン時のみ端末内に保持
  privkeyHex?: string;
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

/**
 * nsec または 64文字の hex 秘密鍵から hex秘密鍵と公開鍵を導出する
 */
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

      const bytes = decoded.data;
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

/**
 * 現在のログイン手段（NIP-07 または 端末保管の秘密鍵）でイベントに署名する
 */
export async function signNostrEvent(
  template: EventTemplate,
  auth: StoredAuth | null
): Promise<NostrEvent | null> {
  if (!auth) return null;

  if (auth.method === 'nsec' && auth.privkeyHex) {
    const bytes = new Uint8Array(
      auth.privkeyHex.match(/.{1,2}/g)!.map((byte) => parseInt(byte, 16))
    );
    return finalizeEvent(template, bytes) as unknown as NostrEvent;
  }

  if (auth.method === 'nip07' && window.nostr?.signEvent) {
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
