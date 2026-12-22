import { useState, useEffect } from 'react';
import { XEmbedCard, extractXPostInfo } from './XEmbedCard';

interface OgpData {
  title?: string;
  description?: string;
  image?: { url: string };
  url?: string;
}

interface LinkCardProps {
  url: string;
}

export function LinkCard({ url }: LinkCardProps) {
  const [ogp, setOgp] = useState<OgpData | null>(null);
  const [loading, setLoading] = useState(true);

  const xPostInfo = extractXPostInfo(url);

  const getYouTubeInfo = (targetUrl: string) => {
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
    const match = targetUrl.match(regExp);
    return match && match[2].length === 11 ? match[2] : null;
  };

  const youtubeId = getYouTubeInfo(url);

  useEffect(() => {
    let isMounted = true;
    if (xPostInfo || youtubeId) {
      setLoading(false);
      return;
    }

    fetch(`https://api.microlink.io?url=${encodeURIComponent(url)}`)
      .then((res) => res.json())
      .then((data) => {
        if (isMounted && data.status === 'success') {
          setOgp(data.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [url, xPostInfo, youtubeId]);

  if (xPostInfo) {
    return <XEmbedCard info={xPostInfo} />;
  }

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
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="block min-w-0 max-w-full border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-900 rounded-xl overflow-hidden transition-all duration-200 group my-2 text-slate-900 dark:text-slate-100"
    >
      {loading ? (
        <div className="p-3 text-xs opacity-50 truncate">プレビューを読み込み中... ({url})</div>
      ) : ogp && (ogp.title || ogp.image) ? (
        <div className="flex flex-col sm:flex-row min-w-0">
          {ogp.image?.url && (
            <img
              src={ogp.image.url}
              alt="OGP preview"
              className="w-full sm:w-48 h-32 object-cover flex-shrink-0"
              onError={(e) => (e.currentTarget.style.display = 'none')}
            />
          )}
          <div className="p-3 flex flex-col justify-center min-w-0 flex-1">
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
  );
}
