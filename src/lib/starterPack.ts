import { pool, DEFAULT_RELAYS, normalizeRelayUrl } from './nostr';

export interface StarterPackUser {
  pubkey: string;
  name: string;
  displayName: string;
  picture?: string;
  about?: string;
  nip05?: string;
  lastPostedAt: number;
}

/**
 * Botアカウントっぽいプロフィールや投稿を除外する簡易判定
 */
function isLikelyBot(
  meta: Record<string, any> | undefined,
  sampleContent: string
): boolean {
  if (!meta) return false;

  // NIP-24 等の bot フラグ
  if (meta.bot === true || meta.bot === 'true' || meta.is_bot === true) {
    return true;
  }

  const name = `${meta.name ?? ''} ${meta.display_name ?? ''} ${meta.displayName ?? ''}`.toLowerCase();
  const about = String(meta.about ?? '').toLowerCase();
  const nip05 = String(meta.nip05 ?? '').toLowerCase();

  const botWordPattern = /\b(bot|rss|auto|feed|newsbot|bridge|relay|mirror|automated)\b/;
  if (
    botWordPattern.test(name) ||
    botWordPattern.test(about) ||
    botWordPattern.test(nip05) ||
    name.includes('ボット') ||
    about.includes('自動投稿') ||
    about.includes('定期投稿') ||
    about.includes('rss') ||
    about.includes('botアカウント')
  ) {
    return true;
  }

  // 極端にリンクだけ・定型RSSっぽい投稿を弾く（必要なければ外してOK）
  if (sampleContent.includes('[bot]') || sampleContent.includes('【自動】')) {
    return true;
  }

  return false;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export interface FetchStarterPackOptions {
  /** 自分自身の pubkey（除外するため） */
  excludePubkeys?: string[];
  /** ピックアップする人数 */
  limit?: number;
  /** 検索対象にする直近の投稿件数 */
  scanNotesLimit?: number;
}

export async function fetchStarterPackUsers({
  excludePubkeys = [],
  limit = 8,
  scanNotesLimit = 120,
}: FetchStarterPackOptions = {}): Promise<StarterPackUser[]> {
  const relays = Array.from(
    new Set(DEFAULT_RELAYS.map(normalizeRelayUrl).filter(Boolean))
  );
  if (relays.length === 0) return [];

  const excluded = new Set(excludePubkeys.filter(Boolean));
  const since = Math.floor(Date.now() / 1000) - 60 * 60 * 24 * 3; // 直近3日以内

  // 1. 直近の kind:1 を取得して投稿者を収集
  const notes = await pool.querySync(relays, {
    kinds: [1],
    since,
    limit: scanNotesLimit,
  } as any);

  if (!Array.isArray(notes) || notes.length === 0) return [];

  const authorMap = new Map<string, { lastPostedAt: number; sampleContent: string }>();

  for (const ev of notes) {
    const pk = ev?.pubkey;
    if (!pk || excluded.has(pk)) continue;

    // リプライだらけの投稿より通常の投稿を優先しつつ、最新時刻を記録
    const prev = authorMap.get(pk);
    if (!prev || ev.created_at > prev.lastPostedAt) {
      authorMap.set(pk, {
        lastPostedAt: ev.created_at,
        sampleContent: typeof ev.content === 'string' ? ev.content : '',
      });
    }
  }

  // 候補が多すぎると kind:0 取得が重くなるため、先にランダムで最大40人に絞る
  const candidatePubkeys = shuffle(Array.from(authorMap.keys())).slice(0, 40);
  if (candidatePubkeys.length === 0) return [];

  // 2. 候補者の kind:0（プロフィール）を一括取得
  const profiles = await pool.querySync(relays, {
    kinds: [0],
    authors: candidatePubkeys,
    limit: candidatePubkeys.length * 2,
  } as any);

  const metaMap = new Map<string, { createdAt: number; data: Record<string, any> }>();
  if (Array.isArray(profiles)) {
    for (const ev of profiles) {
      if (!ev?.pubkey || typeof ev.content !== 'string') continue;
      const prev = metaMap.get(ev.pubkey);
      if (prev && ev.created_at <= prev.createdAt) continue;
      try {
        const parsed = JSON.parse(ev.content);
        if (parsed && typeof parsed === 'object') {
          metaMap.set(ev.pubkey, { createdAt: ev.created_at, data: parsed });
        }
      } catch {
        // 不正JSONは無視
      }
    }
  }

  // 3. Bot除外 & プロフィール情報が最低限ある人に絞ってランダム選出
  const results: StarterPackUser[] = [];
  for (const pk of candidatePubkeys) {
    const meta = metaMap.get(pk)?.data;
    const info = authorMap.get(pk);
    if (!info) continue;

    // プロフィール（kind:0）が未設定の人は初心者向けのスターターパックでは省く
    if (!meta) continue;
    if (isLikelyBot(meta, info.sampleContent)) continue;

    const displayName = String(
      meta.display_name || meta.displayName || meta.name || ''
    ).trim();
    const name = String(meta.name || displayName || '').trim();
    if (!displayName && !name) continue;

    results.push({
      pubkey: pk,
      name: name || displayName,
      displayName: displayName || name,
      picture: typeof meta.picture === 'string' ? meta.picture : undefined,
      about: typeof meta.about === 'string' ? meta.about.trim() : undefined,
      nip05: typeof meta.nip05 === 'string' ? meta.nip05.trim() : undefined,
      lastPostedAt: info.lastPostedAt,
    });
  }

  return shuffle(results).slice(0, limit);
}
