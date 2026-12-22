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
  handle: string | null;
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

    const parts = parsed.pathname.split('/').filter(Boolean);
    const statusIdx = parts.findIndex((p) =>
      ['status', 'statuses'].includes(p.toLowerCase())
    );
    const id = statusIdx >= 0 ? parts[statusIdx + 1] : null;
    if (!id || !/^\d+$/.test(id)) return null;

    const handle =
      statusIdx >= 1 && parts[statusIdx - 1].toLowerCase() !== 'web'
        ? `@${parts[statusIdx - 1]}`
        : null;

    return { id, handle, url: cleaned };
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

    const finish = () => {
      if (window.twttr?.widgets?.createTweet) {
        resolve();
      } else {
        twitterWidgetsPromise = null;
        reject(new Error('widgets unavailable'));
      }
    };

    const fail = () => {
      twitterWidgetsPromise = null;
      reject(new Error('widgets load error'));
    };

    if (existing) {
      existing.addEventListener('load', finish, { once: true });
      existing.addEventListener('error', fail, { once: true });
      window.setTimeout(() => {
        if (window.twttr?.widgets?.createTweet) resolve();
      }, 300);
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://platform.twitter.com/widgets.js';
    script.async = true;
    script.charset = 'utf-8';
    script.onload = finish;
    script.onerror = fail;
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
    if (!container) {
      setStatus('fallback');
      return;
    }

    let cancelled = false;
    container.innerHTML = '';
    setStatus('loading');

    const timeoutId = window.setTimeout(() => {
      if (cancelled) return;
      if (!container.querySelector('iframe, .twitter-tweet')) {
        setStatus('fallback');
      }
    }, 2500);

    loadTwitterWidgets()
      .then(() => {
        if (cancelled || !window.twttr?.widgets?.createTweet) return undefined;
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
      .catch(() => {
        if (cancelled) return;
        window.clearTimeout(timeoutId);
        setStatus('fallback');
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [info.id, isDark]);

  // 埋め込み不可・タイムアウト時は必ずクリックできるリンクカードを表示
  if (status === 'fallback') {
    return (
      <a
        href={info.url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="my-2 block rounded-xl border border-slate-700/80 bg-slate-900/90 hover:border-sky-500/60 px-3.5 py-3 transition max-w-md text-slate-100"
      >
        <div className="flex items-center justify-between gap-2 text-xs font-bold">
          <span className="truncate">
            Xのポスト{info.handle ? `（${info.handle}）` : ''}
          </span>
          <ExternalLink size={13} className="flex-shrink-0 opacity-75" />
        </div>
        <div className="mt-1 truncate font-mono text-[11px] text-sky-400 underline">
          {info.url}
        </div>
      </a>
    );
  }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="my-2 w-full max-w-md overflow-hidden rounded-xl"
    >
      {status === 'loading' && (
        <a
          href={info.url}
          target="_blank"
          rel="noopener noreferrer"
          className="block rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-3 text-xs text-slate-400 hover:text-sky-400 transition"
        >
          <div className="truncate">Xのポストを読み込み中...</div>
          <div className="mt-1 truncate font-mono text-[11px] underline">
            {info.url}
          </div>
        </a>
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
