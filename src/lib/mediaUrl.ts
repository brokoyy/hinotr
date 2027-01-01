export function isLocalOrPrivateHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  );
}

/**
 * <img> / <video> / アバター / リアクション画像用のURL正規化。
 * - ローカル/プライベートIPは null（ブロック）
 * - http:// は https:// に昇格（Mixed Content 対策）
 * - 相対パス（/Illumination.png など）はそのまま許可
 */
export function sanitizeMediaUrl(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (isLocalOrPrivateHost(parsed.hostname)) {
      return null;
    }

    if (parsed.protocol === 'http:') {
      parsed.protocol = 'https:';
      return parsed.toString();
    }

    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }

    return null;
  } catch {
    return null;
  }
}
