import React, { useState, useMemo, useEffect } from 'react';
import { nip19 } from 'nostr-tools';
import { Play, ExternalLink } from 'lucide-react';
import type { TimelinePost } from '../../types/nostr';
import { pool, getReadRelays, DEFAULT_RELAYS, normalizeRelayUrl } from '../../lib/nostr';
import { sanitizeMediaUrl } from '../../lib/mediaUrl';
import { LinkCard } from './LinkCard';
import { EmbeddedNoteCard } from './EmbeddedNoteCard';
import { MentionText } from './MentionText';
import { ParsedContent } from '../EmojiParser';
import {
  parseSfxSong,
  extractSfxSongTitleFromTags,
  SfxSongCard,
  type SfxSongData,
} from './SfxSongCard';
import { ImageLightboxModal } from '../ImageLightboxModal';

const MAX_QUOTE_DEPTH = 3;

const IMAGE_URL_REGEX = /^https?:\/\/[^\s]+?\.(?:png|jpg|jpeg|gif|webp)(?:\?[^\s]*)?$/i;
const INLINE_IMAGE_REGEX = /(https?:\/\/[^\s]+?\.(?:png|jpg|jpeg|gif|webp)(?:\?[^\s]*)?)/gi;
const VIDEO_URL_REGEX = /^https?:\/\/[^\s]+?\.(?:mp4|webm|mov)(?:\?[^\s]*)?$/i;
const GENERAL_URL_REGEX = /^https?:\/\/[^\s]+$/i;
const ANY_URL_REGEX = /(https?:\/\/[^\s]+)/gi;
const STANDALONE_EVENT_BEACON_REGEX =
  /^(?:nostr:)?(nevent1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+|note1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+|naddr1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)$/i;
const INLINE_EVENT_BEACON_REGEX =
  /((?:nostr:)?(?:nevent1|note1|naddr1)[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)/gi;
const ANY_IMAGE_REGEX = /(https?:\/\/[^\s]+?\.(?:png|jpg|jpeg|gif|webp)(?:\?[^\s]*)?)/gi;

const HINOTR_BANNER_SRC = '/hinotr_banner_1200x630.png';

function extractSfxSongNaddr(text: string | undefined): string | null {
  if (!text) return null;
  const queryMatch = text.match(/[?&]song=(naddr1[0-9a-z]+)/i);
  if (queryMatch?.[1]) return queryMatch[1];
  const directMatch = text.match(/\b(naddr1[0-9a-z]+)\b/i);
  return directMatch?.[1] ?? null;
}

function cleanUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/[),.!?;:'"\]>]+$/, '');
}

function isHinotrUrl(rawUrl: string): boolean {
  const cleaned = cleanUrl(rawUrl);
  try {
    const parsed = new URL(cleaned);
    const host = parsed.hostname.toLowerCase();
    return host === 'hinotr.vercel.app' || host === 'hinotr.bewith.bz';
  } catch {
    return false;
  }
}

function findHinotrUrlInText(text: string): string | null {
  for (const match of text.matchAll(ANY_URL_REGEX)) {
    const cleaned = cleanUrl(match[0]);
    if (isHinotrUrl(cleaned)) return cleaned;
  }
  return null;
}

function HinotrLinkCard({ url }: { url: string }) {
  const [imgError, setImgError] = useState(false);

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="my-2 block rounded-xl overflow-hidden border border-slate-700/80 bg-slate-900/90 hover:border-blue-500/60 transition group max-w-md"
    >
      <div className="w-full aspect-[1200/630] bg-slate-950 overflow-hidden border-b border-slate-800">
        {!imgError ? (
          <img
            src={HINOTR_BANNER_SRC}
            alt="hinotr"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
            hinotr
          </div>
        )}
      </div>

      <div className="px-3.5 py-2.5 space-y-1">
        <div className="text-sm font-bold text-white">hinotr</div>
        <div className="text-xs text-slate-300 leading-snug">
          A Nostr client by B&apos;z fans, for B&apos;z fans.
        </div>
        <div className="pt-1 flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
          <span className="truncate">{url}</span>
          <ExternalLink size={12} className="flex-shrink-0 opacity-75" />
        </div>
      </div>
    </a>
  );
}

interface YouTubeInfo {
  id: string;
  url: string;
}

function extractYouTubeInfo(rawUrl: string): YouTubeInfo | null {
  const cleaned = cleanUrl(rawUrl);
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    let videoId: string | null = null;

    if (host === 'youtu.be') {
      videoId = parsed.pathname.split('/').filter(Boolean)[0] || null;
    } else if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com'
    ) {
      if (parsed.pathname === '/watch') {
        videoId = parsed.searchParams.get('v');
      } else {
        const parts = parsed.pathname.split('/').filter(Boolean);
        if (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') {
          videoId = parts[1] || null;
        }
      }
    }

    if (!videoId || !/^[a-zA-Z0-9_-]{6,}$/.test(videoId)) {
      return null;
    }

    return { id: videoId, url: cleaned };
  } catch {
    return null;
  }
}

function findYouTubeInText(text: string): YouTubeInfo | null {
  for (const match of text.matchAll(ANY_URL_REGEX)) {
    const info = extractYouTubeInfo(match[0]);
    if (info) return info;
  }
  return null;
}

function YouTubeLinkCard({ info }: { info: YouTubeInfo }) {
  const [thumbError, setThumbError] = useState(false);
  const thumbnailUrl = `https://i.ytimg.com/vi/${info.id}/hqdefault.jpg`;

  return (
    <a
      href={info.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="my-2 block rounded-xl overflow-hidden border border-slate-700/80 bg-slate-900/90 hover:border-red-500/60 transition group max-w-md"
    >
      <div className="relative aspect-video w-full bg-black overflow-hidden">
        {!thumbError ? (
          <img
            src={thumbnailUrl}
            alt="YouTube thumbnail"
            onError={() => setThumbError(true)}
            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-slate-900 text-xs text-slate-400">
            YouTube
          </div>
        )}
        <div className="absolute inset-0 bg-black/25 group-hover:bg-black/15 transition-colors flex items-center justify-center">
          <div className="w-12 h-12 rounded-full bg-red-600/95 text-white flex items-center justify-center shadow-lg">
            <Play size={20} className="fill-current ml-0.5" />
          </div>
        </div>
      </div>

      <div className="px-3 py-2 flex items-center justify-between gap-2 text-xs text-slate-300 border-t border-slate-800">
        <span className="truncate font-mono text-[11px] opacity-85">{info.url}</span>
        <ExternalLink size={13} className="flex-shrink-0 opacity-70" />
      </div>
    </a>
  );
}

function QuoteEllipsis({ keyId }: { keyId: string }) {
  return (
    <span
      key={keyId}
      className="inline-block my-1 px-2 py-0.5 rounded bg-slate-800/70 text-xs text-slate-400 select-none"
      title="引用は3回まで表示されます"
    >
      …
    </span>
  );
}

interface PostContentProps {
  content: string;
  tags: string[][];
  isMain?: boolean;
  quoteDepth?: number;
  clampThreshold?: {
    chars?: number;
    lines?: number;
    images?: number;
  };
  onSelectHashtag?: (tag: string) => void;
  onOpenThread?: (post: TimelinePost) => void;
  onSelectUser?: (pubkey: string) => void;
}

export function PostContent({
  content,
  tags,
  isMain = false,
  quoteDepth = 0,
  clampThreshold,
  onSelectHashtag,
  onOpenThread,
  onSelectUser,
}: PostContentProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [zoomedImageUrl, setZoomedImageUrl] = useState<string | null>(null);
  const [fetchedSfxSong, setFetchedSfxSong] = useState<SfxSongData | null>(null);

  const directSfxSong = useMemo(() => {
    const tagTitle = extractSfxSongTitleFromTags(tags);
    return parseSfxSong(content, tagTitle, tags);
  }, [content, tags]);

  useEffect(() => {
    let cancelled = false;

    if (directSfxSong) {
      setFetchedSfxSong(null);
      return;
    }

    const naddr = extractSfxSongNaddr(content);
    if (!naddr) {
      setFetchedSfxSong(null);
      return;
    }

    let decoded: ReturnType<typeof nip19.decode> | null = null;
    try {
      decoded = nip19.decode(naddr);
    } catch {
      setFetchedSfxSong(null);
      return;
    }

    if (!decoded || decoded.type !== 'naddr') {
      setFetchedSfxSong(null);
      return;
    }

    const { kind, pubkey: addrPubkey, identifier, relays: addrRelays } = decoded.data;
    const queryRelays = Array.from(
      new Set([
        ...(Array.isArray(addrRelays) ? addrRelays : []),
        ...getReadRelays(),
        ...DEFAULT_RELAYS,
      ])
    )
      .map((url) => normalizeRelayUrl(url))
      .filter((url): url is string => Boolean(url));

    pool
      .querySync(queryRelays, {
        kinds: [kind],
        authors: [addrPubkey],
        ...(identifier ? { '#d': [identifier] } : {}),
        limit: 1,
      } as any)
      .then((events) => {
        if (cancelled) return;
        const ev = events?.[0];
        if (!ev) {
          setFetchedSfxSong(null);
          return;
        }
        const tagTitle = extractSfxSongTitleFromTags(ev.tags);
        const parsed = parseSfxSong(ev.content, tagTitle, ev.tags);
        setFetchedSfxSong(parsed);
      })
      .catch(() => {
        if (!cancelled) setFetchedSfxSong(null);
      });

    return () => {
      cancelled = true;
    };
  }, [directSfxSong, content]);

  const sfxSong = directSfxSong ?? fetchedSfxSong;

  if (directSfxSong) {
    return (
      <div className="min-w-0 max-w-full my-1">
        <SfxSongCard song={directSfxSong} compact={!isMain} />
      </div>
    );
  }

  const charLimit = clampThreshold?.chars ?? 260;
  const lineLimit = clampThreshold?.lines ?? 6;
  const imageLimit = clampThreshold?.images ?? 2;

  const lines = content.split(/\r?\n/);
  const imageCount = (content.match(ANY_IMAGE_REGEX) || []).length;
  const isLongPost =
    !isMain &&
    (content.length > charLimit || lines.length > lineLimit || imageCount >= imageLimit);
  const shouldClamp = isLongPost && !isExpanded;

  const hasEmojiTag = tags.some((t) => t[0] === 'emoji' && t[1] && t[2]);

  const renderTextChunk = (text: string, keyPrefix: string) => {
    if (hasEmojiTag) {
      return <ParsedContent key={keyPrefix} content={text} tags={tags} />;
    }
    return (
      <MentionText
        key={keyPrefix}
        text={text}
        tags={tags}
        onSelectHashtag={onSelectHashtag}
        onSelectUser={onSelectUser}
      />
    );
  };

  const renderTextWithEventCards = (text: string, keyPrefix: string): React.ReactNode[] => {
    const nodes: React.ReactNode[] = [];
    let lastIndex = 0;
    const regex = new RegExp(INLINE_EVENT_BEACON_REGEX.source, 'gi');
    let match: RegExpExecArray | null;

    while ((match = regex.exec(text)) !== null) {
      const beacon = match[1];
      const startIndex = match.index;

      if (startIndex > lastIndex) {
        const beforeText = text.slice(lastIndex, startIndex);
        if (beforeText.trim()) {
          nodes.push(
            <p
              key={`${keyPrefix}-p-${lastIndex}`}
              className={`whitespace-pre-wrap break-words min-w-0 ${
                isMain ? 'text-base leading-relaxed' : 'text-sm leading-normal'
              }`}
            >
              {renderTextChunk(beforeText, `${keyPrefix}-txt-${lastIndex}`)}
            </p>
          );
        }
      }

      if (quoteDepth >= MAX_QUOTE_DEPTH) {
        nodes.push(<QuoteEllipsis keyId={`${keyPrefix}-card-${startIndex}`} />);
      } else {
        nodes.push(
          <EmbeddedNoteCard
            key={`${keyPrefix}-card-${startIndex}`}
            beacon={beacon}
            quoteDepth={quoteDepth + 1}
            onOpenThread={onOpenThread}
            onSelectHashtag={onSelectHashtag}
            onSelectUser={onSelectUser}
          />
        );
      }

      lastIndex = startIndex + beacon.length;
    }

    if (lastIndex < text.length) {
      const restText = text.slice(lastIndex);
      if (restText.trim()) {
        nodes.push(
          <p
            key={`${keyPrefix}-p-${lastIndex}`}
            className={`whitespace-pre-wrap break-words min-w-0 ${
              isMain ? 'text-base leading-relaxed' : 'text-sm leading-normal'
            }`}
          >
            {renderTextChunk(restText, `${keyPrefix}-txt-${lastIndex}`)}
          </p>
        );
      }
    }

    return nodes;
  };

  const renderOrderedLine = (line: string, lineIndex: number) => {
    const trimmed = line.trim();
    if (!trimmed) {
      return <div key={`br-${lineIndex}`} className="h-3" />;
    }

    if (STANDALONE_EVENT_BEACON_REGEX.test(trimmed)) {
      if (quoteDepth >= MAX_QUOTE_DEPTH) {
        return <QuoteEllipsis keyId={`beacon-${lineIndex}`} />;
      }
      return (
        <EmbeddedNoteCard
          key={`beacon-${lineIndex}`}
          beacon={trimmed}
          quoteDepth={quoteDepth + 1}
          onOpenThread={onOpenThread}
          onSelectHashtag={onSelectHashtag}
          onSelectUser={onSelectUser}
        />
      );
    }

    if (IMAGE_URL_REGEX.test(trimmed)) {
      const safeImgUrl = sanitizeMediaUrl(trimmed);
      if (!safeImgUrl) return null;
      return (
        <img
          key={`img-${lineIndex}`}
          src={safeImgUrl}
          alt="media"
          onClick={(e) => {
            e.stopPropagation();
            setZoomedImageUrl(safeImgUrl);
          }}
          className="my-2 rounded-lg max-h-96 max-w-full object-cover block cursor-zoom-in"
          onError={(e) => (e.currentTarget.style.display = 'none')}
        />
      );
    }

    if (VIDEO_URL_REGEX.test(trimmed)) {
      const safeVidUrl = sanitizeMediaUrl(trimmed);
      if (!safeVidUrl) return null;
      return (
        <video
          key={`vid-${lineIndex}`}
          src={safeVidUrl}
          controls
          onClick={(e) => e.stopPropagation()}
          className="my-2 rounded-lg max-h-96 max-w-full w-full block"
        />
      );
    }

    const ytFromLine = findYouTubeInText(trimmed);
    const hinotrFromLine = findHinotrUrlInText(trimmed);

    if (GENERAL_URL_REGEX.test(trimmed)) {
      if (hinotrFromLine) {
        return <HinotrLinkCard key={`hinotr-${lineIndex}`} url={hinotrFromLine} />;
      }
      if (ytFromLine) {
        return <YouTubeLinkCard key={`yt-${lineIndex}`} info={ytFromLine} />;
      }
      return <LinkCard key={`url-${lineIndex}`} url={trimmed} />;
    }

    const parts = line.split(INLINE_IMAGE_REGEX);
    const hasInlineImage = parts.some((part) => IMAGE_URL_REGEX.test(part.trim()));

    if (!hasInlineImage) {
      const eventNodes = renderTextWithEventCards(line, `line-${lineIndex}`);
      return (
        <div key={`line-${lineIndex}`} className="min-w-0 space-y-1">
          {eventNodes.length > 0 ? (
            eventNodes
          ) : (
            <p
              className={`whitespace-pre-wrap break-words min-w-0 ${
                isMain ? 'text-base leading-relaxed' : 'text-sm leading-normal'
              }`}
            >
              {renderTextChunk(line, `line-raw-${lineIndex}`)}
            </p>
          )}
          {hinotrFromLine && <HinotrLinkCard url={hinotrFromLine} />}
          {ytFromLine && <YouTubeLinkCard info={ytFromLine} />}
        </div>
      );
    }

    return (
      <div key={`line-mixed-${lineIndex}`} className="min-w-0 space-y-1">
        {parts.map((part, partIndex) => {
          if (!part) return null;
          const trimmedPart = part.trim();
          if (IMAGE_URL_REGEX.test(trimmedPart)) {
            const safeInlineImgUrl = sanitizeMediaUrl(trimmedPart);
            if (!safeInlineImgUrl) return null;
            return (
              <img
                key={`inline-img-${lineIndex}-${partIndex}`}
                src={safeInlineImgUrl}
                alt="media"
                onClick={(e) => {
                  e.stopPropagation();
                  setZoomedImageUrl(safeInlineImgUrl);
                }}
                className="my-2 rounded-lg max-h-96 max-w-full object-cover block cursor-zoom-in"
                onError={(e) => (e.currentTarget.style.display = 'none')}
              />
            );
          }
          if (!trimmedPart) return null;
          const ytInPart = findYouTubeInText(part);
          const hinotrInPart = findHinotrUrlInText(part);
          const partEventNodes = renderTextWithEventCards(
            part,
            `inline-${lineIndex}-${partIndex}`
          );
          return (
            <div key={`inline-txt-${lineIndex}-${partIndex}`} className="min-w-0 space-y-1">
              {partEventNodes.length > 0 ? (
                partEventNodes
              ) : (
                <p
                  className={`whitespace-pre-wrap break-words min-w-0 ${
                    isMain ? 'text-base leading-relaxed' : 'text-sm leading-normal'
                  }`}
                >
                  {renderTextChunk(part, `inline-raw-${lineIndex}-${partIndex}`)}
                </p>
              )}
              {hinotrInPart && <HinotrLinkCard url={hinotrInPart} />}
              {ytInPart && <YouTubeLinkCard info={ytInPart} />}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="min-w-0 max-w-full overflow-hidden">
      <div className={shouldClamp ? 'max-h-72 overflow-hidden relative' : ''}>
        {lines.map((line, idx) => renderOrderedLine(line, idx))}
        {shouldClamp && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-slate-950/85 to-transparent" />
        )}
      </div>

      {sfxSong && (
        <div className="mt-2.5">
          <SfxSongCard song={sfxSong} compact={!isMain} />
        </div>
      )}

      {isLongPost && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setIsExpanded((prev) => !prev);
          }}
          className="mt-2 text-xs font-bold text-blue-500 hover:text-blue-400 transition"
        >
          {isExpanded ? '折りたたむ' : '続きを読む'}
        </button>
      )}

      <ImageLightboxModal
        imageUrl={zoomedImageUrl}
        alt="拡大表示"
        onClose={() => setZoomedImageUrl(null)}
      />
    </div>
  );
}
