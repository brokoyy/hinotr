import { nip19 } from 'nostr-tools';
import type { Event as NostrEvent } from 'nostr-tools';
import { pool } from './nostr';

export interface ZapHistoryEntry {
  id: string;
  targetEventId: string;
  senderPubkey: string;
  amountSats: number;
  createdAt: number;
  comment?: string;
  source: 'local' | 'relay';
}

const ZAP_HISTORY_STORAGE_PREFIX = 'hinotr_zap_history_';
export const ZAP_HISTORY_UPDATED_EVENT = 'hinotr:zap-history-updated';

function decodeBolt11AmountSats(bolt11: string): number {
  const match = bolt11.toLowerCase().match(/^ln(?:bc|tb|tbs|bcrt)(\d+)([munp])?/);
  if (!match) return 0;

  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return 0;

  const unit = match[2];
  if (!unit) return num * 100_000_000;
  if (unit === 'm') return Math.round(num * 100_000);
  if (unit === 'u') return Math.round(num * 100);
  if (unit === 'n') return Math.round(num * 0.1);
  if (unit === 'p') return Math.round(num * 0.0001);
  return 0;
}

export function parseZapReceiptEvent(ev: NostrEvent): ZapHistoryEntry | null {
  if (ev.kind !== 9735) return null;

  const eTag = ev.tags.find((t) => t[0] === 'e' && t[1]);
  if (!eTag?.[1]) return null;

  const bolt11Tag = ev.tags.find((t) => t[0] === 'bolt11' && t[1]);
  const descTag = ev.tags.find((t) => t[0] === 'description' && t[1]);
  const pTag = ev.tags.find((t) => t[0] === 'p' && t[1]);

  let senderPubkey = pTag?.[1] || ev.pubkey;
  let comment = '';
  let amountSats = 0;

  if (descTag?.[1]) {
    try {
      const zapRequest = JSON.parse(descTag[1]) as {
        pubkey?: string;
        content?: string;
        tags?: string[][];
      };
      if (zapRequest.pubkey) senderPubkey = zapRequest.pubkey;
      if (typeof zapRequest.content === 'string') comment = zapRequest.content.trim();

      const amountTag = zapRequest.tags?.find((t) => t[0] === 'amount' && t[1]);
      if (amountTag?.[1]) {
        const msats = Number(amountTag[1]);
        if (Number.isFinite(msats) && msats > 0) {
          amountSats = Math.round(msats / 1000);
        }
      }
    } catch {}
  }

  if (amountSats <= 0 && bolt11Tag?.[1]) {
    amountSats = decodeBolt11AmountSats(bolt11Tag[1]);
  }

  return {
    id: ev.id,
    targetEventId: eTag[1],
    senderPubkey,
    amountSats,
    createdAt: ev.created_at,
    comment: comment || undefined,
    source: 'relay',
  };
}

export function loadLocalZapHistory(targetEventId: string): ZapHistoryEntry[] {
  try {
    const raw = localStorage.getItem(`${ZAP_HISTORY_STORAGE_PREFIX}${targetEventId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ZapHistoryEntry =>
        item &&
        typeof item.id === 'string' &&
        typeof item.targetEventId === 'string' &&
        typeof item.amountSats === 'number'
    );
  } catch {
    return [];
  }
}

export function recordLocalZapHistory(
  entry: Omit<ZapHistoryEntry, 'source'>
): ZapHistoryEntry[] {
  const existing = loadLocalZapHistory(entry.targetEventId);
  const nextEntry: ZapHistoryEntry = { ...entry, source: 'local' };
  const merged = [nextEntry, ...existing.filter((e) => e.id !== nextEntry.id)].sort(
    (a, b) => b.createdAt - a.createdAt
  );

  try {
    localStorage.setItem(
      `${ZAP_HISTORY_STORAGE_PREFIX}${entry.targetEventId}`,
      JSON.stringify(merged)
    );
    window.dispatchEvent(
      new CustomEvent(ZAP_HISTORY_UPDATED_EVENT, {
        detail: { targetEventId: entry.targetEventId, entries: merged },
      })
    );
  } catch {}

  return merged;
}

export async function fetchRelayZapHistory(
  targetEventIds: string[],
  relays: string[]
): Promise<Record<string, ZapHistoryEntry[]>> {
  const uniqueIds = Array.from(new Set(targetEventIds.filter(Boolean)));
  const grouped: Record<string, ZapHistoryEntry[]> = {};
  for (const id of uniqueIds) grouped[id] = [];
  if (uniqueIds.length === 0) return grouped;

  const events = await pool.querySync(relays, {
    kinds: [9735],
    '#e': uniqueIds,
    limit: Math.max(100, uniqueIds.length * 5),
  } as any);

  for (const ev of events) {
    const parsed = parseZapReceiptEvent(ev);
    if (!parsed || !grouped[parsed.targetEventId]) continue;
    if (!grouped[parsed.targetEventId].some((item) => item.id === parsed.id)) {
      grouped[parsed.targetEventId].push(parsed);
    }
  }

  for (const id of uniqueIds) {
    grouped[id].sort((a, b) => b.createdAt - a.createdAt);
  }

  return grouped;
}

export function mergeZapHistory(
  localEntries: ZapHistoryEntry[],
  relayEntries: ZapHistoryEntry[]
): ZapHistoryEntry[] {
  const map = new Map<string, ZapHistoryEntry>();

  for (const r of relayEntries) {
    map.set(r.id, r);
  }

  for (const l of localEntries) {
    const hasMatchingReceipt = relayEntries.some(
      (r) =>
        r.senderPubkey === l.senderPubkey &&
        r.amountSats === l.amountSats &&
        Math.abs(r.createdAt - l.createdAt) <= 180
    );
    if (!hasMatchingReceipt && !map.has(l.id)) {
      map.set(l.id, l);
    }
  }

  return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
}

export function formatShortPubkey(pubkey: string): string {
  if (!pubkey) return 'unknown';
  try {
    const npub = nip19.npubEncode(pubkey);
    return `${npub.slice(0, 10)}...${npub.slice(-4)}`;
  } catch {
    return `${pubkey.slice(0, 8)}...`;
  }
}
