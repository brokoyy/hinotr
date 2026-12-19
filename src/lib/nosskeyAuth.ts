import { NosskeyManager } from 'nosskey-sdk';
import type { EventTemplate } from 'nostr-tools';
import type { NostrEvent } from '../types/nostr';

let managerInstance: NosskeyManager | null = null;
const NOSSKEY_CACHE_TIMEOUT_MS = 24 * 60 * 60 * 1000;

function getNosskeyManager(): NosskeyManager {
  if (!managerInstance) {
    managerInstance = new NosskeyManager({
      cacheOptions: {
        enabled: true,
        timeoutMs: NOSSKEY_CACHE_TIMEOUT_MS,
      },
    } as any);
  }
  return managerInstance;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(clean)) {
    throw new Error('秘密鍵（64桁hex）の形式が正しくありません。');
  }
  const matched = clean.match(/.{1,2}/g);
  if (!matched) {
    throw new Error('秘密鍵（64桁hex）の解析に失敗しました。');
  }
  return new Uint8Array(matched.map((byte) => parseInt(byte, 16)));
}

export async function loginWithNosskey(
  mode: 'register' | 'authenticate' = 'authenticate'
): Promise<string> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential) {
    throw new Error('このブラウザはパスキー（WebAuthn）に対応していません。');
  }

  const mgr = getNosskeyManager() as any;

  try {
    if (mode === 'register') {
      const passkey = await mgr.createPasskey?.();
      const credentialId = passkey?.credentialId ?? passkey?.id ?? passkey;
      const keyInfo = await mgr.createNostrKey?.(credentialId);
      if (keyInfo && typeof mgr.setCurrentKeyInfo === 'function') {
        mgr.setCurrentKeyInfo(keyInfo);
      }
    } else {
      if (typeof mgr.loginWithPasskey !== 'function') {
        throw new Error('NosskeyManager.loginWithPasskey が見つかりません。');
      }
      const result = await mgr.loginWithPasskey();
      const keyInfo = result?.keyInfo ?? result;
      if (keyInfo && typeof mgr.setCurrentKeyInfo === 'function') {
        mgr.setCurrentKeyInfo(keyInfo);
      }
    }
  } catch (error: any) {
    // パスキー未登録やキャンセル時の分かりやすいメッセージ
    if (error?.name === 'NotAllowedError') {
      throw new Error(
        'パスキーが見つからないか、操作がキャンセルされました。\n初めての場合は「パスキーを新規作成」から登録してください。'
      );
    }
    throw error;
  }

  const pubkey: string =
    typeof mgr.getPublicKey === 'function' ? await mgr.getPublicKey() : '';

  if (!pubkey) {
    throw new Error('Nosskey から公開鍵を取得できませんでした。');
  }

  return pubkey;
}

export async function importExistingKeyToNosskey(
  privkeyHex: string,
  options: { preserveCurrentKey?: boolean } = {}
): Promise<string> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential) {
    throw new Error('このブラウザはパスキー（WebAuthn）に対応していません。');
  }

  const mgr = getNosskeyManager() as any;
  if (typeof mgr.importNostrKey !== 'function') {
    throw new Error('NosskeyManager.importNostrKey が見つかりません。');
  }

  const prevKeyInfo =
    options.preserveCurrentKey && typeof mgr.getCurrentKeyInfo === 'function'
      ? await mgr.getCurrentKeyInfo()
      : null;

  try {
    const passkey =
      typeof mgr.createPasskey === 'function' ? await mgr.createPasskey() : undefined;
    const credentialId = passkey?.credentialId ?? passkey?.id ?? passkey;
    const seckeyBytes = hexToBytes(privkeyHex);

    const keyInfo = await mgr.importNostrKey(seckeyBytes, credentialId);
    if (keyInfo && typeof mgr.setCurrentKeyInfo === 'function') {
      mgr.setCurrentKeyInfo(keyInfo);
    }

    const pubkey: string =
      typeof mgr.getPublicKey === 'function' ? await mgr.getPublicKey() : '';

    if (!pubkey) {
      throw new Error('Nosskey から公開鍵を取得できませんでした。');
    }

    if (options.preserveCurrentKey && prevKeyInfo && typeof mgr.setCurrentKeyInfo === 'function') {
      mgr.setCurrentKeyInfo(prevKeyInfo);
    }

    return pubkey;
  } catch (error: any) {
    if (options.preserveCurrentKey && prevKeyInfo && typeof mgr.setCurrentKeyInfo === 'function') {
      try {
        mgr.setCurrentKeyInfo(prevKeyInfo);
      } catch {}
    }

    if (error?.name === 'NotAllowedError') {
      throw new Error(
        'パスキーの作成がキャンセルされたか、許可されませんでした。'
      );
    }
    throw error;
  }
}

export async function exportCurrentKeyFromNosskey(): Promise<string> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential) {
    throw new Error('このブラウザはパスキー（WebAuthn）に対応していません。');
  }

  const mgr = getNosskeyManager() as any;
  if (typeof mgr.exportNostrKey !== 'function') {
    throw new Error('NosskeyManager.exportNostrKey が見つかりません。');
  }

  const keyInfo =
    typeof mgr.getCurrentKeyInfo === 'function'
      ? await mgr.getCurrentKeyInfo()
      : null;

  if (!keyInfo) {
    throw new Error('現在の Nosskey の鍵情報（NostrKeyInfo）が見つかりません。');
  }

  const exported = await mgr.exportNostrKey(keyInfo);
  const privkeyHex =
    typeof exported === 'string'
      ? exported.trim().toLowerCase()
      : exported?.privkeyHex ?? exported?.seckey ?? '';

  if (typeof privkeyHex !== 'string' || !/^[0-9a-f]{64}$/.test(privkeyHex)) {
    throw new Error('秘密鍵のエクスポートに失敗しました。');
  }

  return privkeyHex;
}

export async function signWithNosskey(
  template: EventTemplate
): Promise<NostrEvent> {
  const mgr = getNosskeyManager() as any;
  if (typeof mgr.signEvent !== 'function') {
    throw new Error('Nosskey の署名メソッドが見つかりません。');
  }
  return (await mgr.signEvent(template)) as unknown as NostrEvent;
}
