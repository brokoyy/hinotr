import { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';

declare global {
  interface Window {
    twttr?: {
      widgets?: {
        createTweet: (
          tweetId: string,
          element: HTMLElement,
          options?: Record<string, unknown>
        ) => Promise<HTMLElement | undefined>;
      };
    };
  }
}

export interface XPostInfo {
  id: string;
  url: string;
}

let twitterWidgetsPromise: Promise<void> | null = null;

function cleanXUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/[),.!?;:'"\]>]+$/, '');
}

export function extractXPostInfo(rawUrl: string): XPostInfo | null {
  const cleaned = cleanXUrl(rawUrl);
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    if (
      host !== 'x.com' &&
      host !== 'twitter.com' &&
      host !== 'mobile.twitter.com'
    ) {
      return null;
    }

    const match = parsed.pathname.match(
      /\/(?:[^/]+\/)?(?:status|statuses|i\/web\/status)\/(\d+)/i
    );
    if (!match?.[1]) return null;

    return { id: match[1], url: cleaned };
  } catch {
    return null;
  }
}

function loadTwitterWidgets(): Promise<void> {
  if (window.twttr?.widgets?.createTweet) {
    return Promise.resolve();
  }
  if (twitterWidgetsPromise) {
    return twitterWidgetsPromise;
  }

  twitterWidgetsPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://platform.twitter.com/widgets.js"]'
    );

    const onReady = () => {
      if (window.twttr?.widgets?.createTweet) {
        resolve();
      } else {
        twitterWidgetsPromise = null;
        reject(new Error('twttr.widgets.createTweet unavailable'));
      }
    };

    const onError = () => {
      twitterWidgetsPromise = null;
      reject(new Error('Failed to load X widgets.js'));
    };

    if (existing) {
      existing.addEventListener('load', onReady, { once: true });
      existing.addEventListener('error', onError, { once: true });
      // すでに読み込み済みでイベントが発火しないケースの保険
      window.setTimeout(() => {
        if (window.twttr?.widgets?.createTweet) resolve();
      }, 300);
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://platform.twitter.com/widgets.js';
    script.async = true;
    script.charset = 'utf-8';
    script.onload = onReady;
    script.onerror = onError;
    document.head.appendChild(script);
  });

  return twitterWidgetsPromise;
}

function detectIsDark(): boolean {
  if (typeof document === 'undefined') return true;
  return document.documentElement.classList.contains('dark');
}

export function XEmbedCard({ info }: { info: XPostInfo }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'fallback'>('loading');
  const [isDark, setIsDark] = useState<boolean>(() => detectIsDark());

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const observer = new MutationObserver(() => {
      setIsDark(detectIsDark());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    container.innerHTML = '';
    setStatus('loading');

    const timeoutId = window.setTimeout(() => {
      if (cancelled) return;
      const hasIframeOrTweet =
        container.querySelector('iframe, .twitter-tweet') !== null;
      if (!hasIframeOrTweet) {
        setStatus('fallback');
      }
    }, 4500);

    loadTwitterWidgets()
      .then(() => {
        if (cancelled || !window.twttr?.widgets?.createTweet) {
          return undefined;
        }
        return window.twttr.widgets.createTweet(info.id, container, {
          theme: isDark ? 'dark' : 'light',
          lang: 'ja',
          dnt: true,
          conversation: 'none',
        });
      })
      .then((el) => {
        if (cancelled) return;
        window.clearTimeout(timeoutId);
        if (el && container.querySelector('iframe, .twitter-tweet')) {
          setStatus('ready');
        } else {
          setStatus('fallback');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        window.clearTimeout(timeoutId);
        console.debug('XEmbedCard fallback:', err);
        setStatus('fallback');
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [info.id, isDark]);

  if (status === 'fallback') {
    return (
      <a
        href={info.url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="my-2 flex items-center justify-between gap-2 rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-xs text-slate-300 hover:border-slate-500 transition max-w-md"
      >
        <span className="truncate font-mono text-[11px]">{info.url}</span>
        <ExternalLink size={13} className="flex-shrink-0 opacity-75" />
      </a>
    );
  }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="my-2 w-full max-w-md overflow-hidden rounded-xl"
    >
      {status === 'loading' && (
        <div className="rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-3 text-xs text-slate-400">
          Xのポストを読み込み中...
        </div>
      )}
      <div
        ref={containerRef}
        className={
          status === 'ready'
            ? 'w-full [&_.twitter-tweet]:!my-0 [&_.twitter-tweet]:!max-w-full'
            : 'hidden'
        }
      />
    </div>
  );
}
