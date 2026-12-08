import { nip19 } from 'nostr-tools';
import type { Event as NostrEvent } from 'nostr-tools';
import {
  DEFAULT_RELAYS,
  getReadRelays,
  getWriteRelays,
  normalizeRelayUrl,
  signNostrEvent,
  buildClientTag,
  type StoredAuth,
} from './nostr';

export const PRESET_ZAP_AMOUNTS = [9, 21, 69, 178, 504, 1090] as const;

export interface LnurlPayInfo {
  callback: string;
  minSendable: number; // msats
  maxSendable: number; // msats
  allowsNostr?: boolean;
  nostrPubkey?: string;
}

export function resolveLnurlPayUrl(lud16: string): string | null {
  const trimmed = lud16.trim();
  if (!trimmed) return null;

  const parts = trimmed.split('@');
  if (parts.length !== 2) return null;
  const [name, domain] = parts;
  if (!name || !domain) return null;

  return `https://${domain}/.well-known/lnurlp/${encodeURIComponent(name)}`;
}

export async function fetchLnurlPayInfo(lud16: string): Promise<LnurlPayInfo> {
  const endpoint = resolveLnurlPayUrl(lud16);
  if (!endpoint) {
    throw new Error('有効な Lightning アドレス（例: name@wallet.example）が設定されていません。');
  }

  const res = await fetch(endpoint);
  if (!res.ok) {
    throw new Error(`LNURL情報の取得に失敗しました (${res.status})`);
  }

  const data = await res.json();
  if (!data?.callback || typeof data.minSendable !== 'number' || typeof data.maxSendable !== 'number') {
    throw new Error('LNURL-pay レスポンスの形式が不正です。');
  }

  return {
    callback: data.callback,
    minSendable: data.minSendable,
    maxSendable: data.maxSendable,
    allowsNostr: Boolean(data.allowsNostr),
    nostrPubkey: typeof data.nostrPubkey === 'string' ? data.nostrPubkey : undefined,
  };
}

export async function sendZap({
  amountSats,
  comment = '',
  recipientPubkey,
  recipientLud16,
  targetEvent,
  auth,
}: {
  amountSats: number;
  comment?: string;
  recipientPubkey: string;
  recipientLud16: string;
  targetEvent?: NostrEvent | null;
  auth?: StoredAuth | null;
}): Promise<{ invoice: string; paidViaWebLn: boolean }> {
  if (!Number.isFinite(amountSats) || amountSats <= 0) {
    throw new Error('Zap額（sats）は1以上の数値を入力してください。');
  }

  const amountMsats = Math.round(amountSats * 1000);
  const payInfo = await fetchLnurlPayInfo(recipientLud16);

  if (amountMsats < payInfo.minSendable || amountMsats > payInfo.maxSendable) {
    const minSat = Math.ceil(payInfo.minSendable / 1000);
    const maxSat = Math.floor(payInfo.maxSendable / 1000);
    throw new Error(`送信可能範囲は ${minSat.toLocaleString()} 〜 ${maxSat.toLocaleString()} sats です。`);
  }

  const relays = Array.from(
    new Set([...getWriteRelays(), ...getReadRelays(), ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
  );

  const tags: string[][] = [
    ['relays', ...relays],
    ['amount', String(amountMsats)],
    ['p', recipientPubkey],
    buildClientTag(),
  ];

  if (targetEvent?.id) {
    tags.push(['e', targetEvent.id]);
    const coord = targetEvent.tags?.find((t) => t[0] === 'd')?.[1];
    if (coord !== undefined && (targetEvent.kind === 30023 || (targetEvent.kind >= 30000 && targetEvent.kind < 40000))) {
      tags.push(['a', `${targetEvent.kind}:${targetEvent.pubkey}:${coord}`]);
    }
  }

  const zapRequestTemplate = {
    kind: 9734,
    created_at: Math.floor(Date.now() / 1000),
    tags,
    content: comment.trim(),
  };

  const signedZapRequest = await signNostrEvent(zapRequestTemplate, auth);
  if (!signedZapRequest) {
    throw new Error('Zapリクエスト（kind: 9734）の署名に失敗しました。ログイン状態を確認してください。');
  }

  const separator = payInfo.callback.includes('?') ? '&' : '?';
  const params = new URLSearchParams({
    amount: String(amountMsats),
    nostr: JSON.stringify(signedZapRequest),
  });
  if (comment.trim()) {
    params.set('comment', comment.trim());
  }

  const invoiceRes = await fetch(`${payInfo.callback}${separator}${params.toString()}`);
  if (!invoiceRes.ok) {
    throw new Error(`インボイスの取得に失敗しました (${invoiceRes.status})`);
  }

  const invoiceData = await invoiceRes.json();
  const invoice: string | undefined = invoiceData?.pr;
  if (!invoice) {
    throw new Error(invoiceData?.reason || 'Lightning インボイスを取得できませんでした。');
  }

  const webln = (window as any)?.webln;
  if (webln && typeof webln.enable === 'function' && typeof webln.sendPayment === 'function') {
    try {
      await webln.enable();
      await webln.sendPayment(invoice);
      return { invoice, paidViaWebLn: true };
    } catch (weblnErr) {
      console.warn('WebLN 支払いに失敗したため lightning: URI にフォールバックします:', weblnErr);
    }
  }

  try {
    const npub = nip19.npubEncode(recipientPubkey);
    console.info(`Zap invoice generated for ${npub}:`, invoice);
  } catch {}

  window.location.href = `lightning:${invoice}`;
  return { invoice, paidViaWebLn: false };
}
