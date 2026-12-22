import { useState, useEffect, useCallback } from 'react';

interface OgpData {
  title?: string;
  description?: string;
  image?: { url: string };
  url?: string;
}

interface LinkCardProps {
  url: string;
}

interface CachedOgp {
  data: OgpData;
  fetchedAt: number;
}

const CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6時間
const memoryCache = new Map<string, CachedOgp>();

export function LinkCard({ url }: LinkCardProps) {
  const [ogp, setOgp] = useState<OgpData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [imgError, setImgError] = useState(false);

  const getYouTubeInfo = (targetUrl: string) => {
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
    const match = targetUrl.match(regExp);
    return match && match[2].length === 11 ? match[2] : null;
  };

  const youtubeId = getYouTubeInfo(url);

  const fetchOgp = useCallback(
    async (force = false, isMountedRef?: { current: boolean }) => {
      const now = Date.now();
      const cached = memoryCache.get(url);

      if (!force && cached && now - cached.fetchedAt < CACHE_TTL_MS) {
        setOgp(cached.data);
        setImgError(false);
        setLoading(false);
        return;
      }

      if (force) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const endpoint = new URL('https://api.microlink.io');
        endpoint.searchParams.set('url', url);
        if (force) {
          endpoint.searchParams.set('force', 'true');
        }

        const res = await fetch(endpoint.toString());
        const json = await res.json();

        if (isMountedRef && !isMountedRef.current) return;

        if (json.status === 'success' && json.data) {
          memoryCache.set(url, { data: json.data, fetchedAt: Date.now() });
          setOgp(json.data);
          setImgError(false);
        }
      } catch {
        // 取得失敗時は既存表示を維持
      } finally {
        if (!isMountedRef || isMountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [url]
  );

  useEffect(() => {
    const isMountedRef = { current: true };
    if (youtubeId) {
      setLoading(false);
      return;
    }

    fetchOgp(false, isMountedRef);

    return () => {
      isMountedRef.current = false;
    };
  }, [url, youtubeId, fetchOgp]);

  if (youtubeId) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="block min-w-0 max-w-full border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-900 rounded-xl overflow-hidden transition-all duration-200 group my-2 text-slate-900 dark:text-slate-100"
      >
        <div className="flex flex-col sm:flex-row min-w-0">
          <img
            src={`https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg`}
            alt="YouTube thumbnail"
            className="w-full sm:w-48 h-32 object-cover flex-shrink-0"
          />
          <div className="p-3 flex flex-col justify-center min-w-0 flex-1">
            <span className="inline-block px-1.5 py-0.5 bg-red-500/10 text-red-500 text-[10px] font-bold rounded w-max mb-1">
              YouTube
            </span>
            <h4 className="font-bold text-xs truncate group-hover:text-blue-500 dark:group-hover:text-blue-400">
              YouTube Video
            </h4>
            <span className="text-[10px] opacity-40 truncate mt-1">{url}</span>
          </div>
        </div>
      </a>
    );
  }

  return (
    <div className="relative min-w-0 max-w-full border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-900 rounded-xl overflow-hidden transition-all duration-200 group my-2 text-slate-900 dark:text-slate-100">
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="block min-w-0"
      >
        {loading ? (
          <div className="p-3 text-xs opacity-50 truncate">プレビューを読み込み中... ({url})</div>
        ) : ogp && (ogp.title || ogp.image) ? (
          <div className="flex flex-col sm:flex-row min-w-0">
            {ogp.image?.url && !imgError && (
              <img
                src={ogp.image.url}
                alt="OGP preview"
                className="w-full sm:w-48 h-32 object-cover flex-shrink-0"
                onError={() => setImgError(true)}
              />
            )}
            <div className="p-3 flex flex-col justify-center min-w-0 flex-1 pr-16">
              {ogp.title && (
                <h4 className="font-bold text-xs truncate group-hover:text-blue-500 dark:group-hover:text-blue-400">
                  {ogp.title}
                </h4>
              )}
              {ogp.description && (
                <p className="text-xs opacity-60 line-clamp-2 my-1">
                  {ogp.description}
                </p>
              )}
              <span className="text-[10px] opacity-40 truncate">{url}</span>
            </div>
          </div>
        ) : (
          <div className="p-3 text-xs text-blue-500 dark:text-blue-400 underline truncate">{url}</div>
        )}
      </a>

      {!youtubeId && !loading && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            fetchOgp(true);
          }}
          disabled={refreshing}
          className="absolute top-2 right-2 px-2 py-0.5 text-[10px] rounded border border-slate-300 dark:border-slate-700 bg-white/90 dark:bg-slate-800/90 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50"
          title="OGPを再取得"
        >
          {refreshing ? '更新中...' : '再取得'}
        </button>
      )}
    </div>
  );
}
