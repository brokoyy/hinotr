import { NosskeyManager } from 'nosskey-sdk';
import type { EventTemplate, VerifiedEvent } from 'nostr-tools';
import type { AuthMethod, NostrSigner } from './signer';

const STORAGE_KEY = 'hinotr_auth_method';

let managerInstance: NosskeyManager | null = null;

function getNosskeyManager(): NosskeyManager {
  if (!managerInstance) {
    managerInstance = new NosskeyManager();
  }
  return managerInstance;
}

export async function loginWithNosskey(mode: 'register' | 'authenticate'): Promise<{
  pubkey: string;
  signer: NostrSigner;
}> {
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

  localStorage.setItem(STORAGE_KEY, 'nosskey');

  const signer: NostrSigner = {
    method: 'nosskey',
    getPublicKey: async () => pubkey,
    signEvent: async (event: EventTemplate): Promise<VerifiedEvent> => {
      if (typeof mgr.signEvent === 'function') {
        return await mgr.signEvent(event);
      }
      throw new Error('Nosskey の署名メソッドが見つかりません。');
    },
  };

  return { pubkey, signer };
}

export function getSavedAuthMethod(): AuthMethod | null {
  if (typeof window === 'undefined') return null;
  const v = localStorage.getItem(STORAGE_KEY);
  return v === 'nosskey' || v === 'nip07' ? v : null;
}

export function clearSavedAuthMethod(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(STORAGE_KEY);
}
