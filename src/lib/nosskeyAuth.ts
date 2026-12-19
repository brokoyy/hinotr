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

  if (mode === 'register' && typeof mgr.create === 'function') {
    await mgr.create();
  } else if (typeof mgr.authenticate === 'function') {
    await mgr.authenticate();
  } else if (typeof mgr.login === 'function') {
    await mgr.login();
  }

  const pubkey: string =
    typeof mgr.getPublicKey === 'function'
      ? await mgr.getPublicKey()
      : mgr.pubkey;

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
