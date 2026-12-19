import { NosskeyManager } from 'nosskey-sdk';
import type { EventTemplate } from 'nostr-tools';
import type { NostrEvent } from '../types/nostr';

let managerInstance: NosskeyManager | null = null;

function getNosskeyManager(): NosskeyManager {
  if (!managerInstance) {
    managerInstance = new NosskeyManager();
  }
  return managerInstance;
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
      const credentialId = passkey?.credentialId ?? passkey?.id;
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

export async function signWithNosskey(
  template: EventTemplate
): Promise<NostrEvent> {
  const mgr = getNosskeyManager() as any;
  if (typeof mgr.signEvent !== 'function') {
    throw new Error('Nosskey の署名メソッドが見つかりません。');
  }
  return (await mgr.signEvent(template)) as unknown as NostrEvent;
}
