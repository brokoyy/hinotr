import { useState } from 'react';
import type { TimelinePost } from '../../types/nostr';
import { LinkCard } from './LinkCard';
import { EmbeddedNoteCard } from './EmbeddedNoteCard';
import { MentionText } from './MentionText';
import { ParsedContent } from '../EmojiParser';

const IMAGE_URL_REGEX = /^https?:\/\/[^\s]+?\.(?:png|jpg|jpeg|gif|webp)(?:\?[^\s]*)?$/i;
const INLINE_IMAGE_REGEX = /(https?:\/\/[^\s]+?\.(?:png|jpg|jpeg|gif|webp)(?:\?[^\s]*)?)/gi;
const VIDEO_URL_REGEX = /^https?:\/\/[^\s]+?\.(?:mp4|webm|mov)(?:\?[^\s]*)?$/i;
const GENERAL_URL_REGEX = /^https?:\/\/[^\s]+$/i;
const NOSTR_BEACON_REGEX =
  /^(?:nostr:)?(nevent1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+|note1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+|naddr1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)$/i;
const ANY_IMAGE_REGEX = /(https?:\/\/[^\s]+?\.(?:png|jpg|jpeg|gif|webp)(?:\?[^\s]*)?)/gi;

interface PostContentProps {
  content: string;
  tags: string[][];
  isMain?: boolean;
  clampThreshold?: {
    chars?: number;
    lines?: number;
    images?: number;
  };
  onSelectHashtag?: (tag: string) => void;
  onOpenThread?: (post: TimelinePost) => void;
}

export function PostContent({
  content,
  tags,
  isMain = false,
  clampThreshold,
  onSelectHashtag,
  onOpenThread,
}: PostContentProps) {
  const [isExpanded, setIsExpanded] = useState(false);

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

  const renderTextBody = (text: string) => {
    if (hasEmojiTag) {
      return <ParsedContent content={text} tags={tags} />;
    }
    return <MentionText text={text} tags={tags} onSelectHashtag={onSelectHashtag} />;
  };

  const renderOrderedLine = (line: string, lineIndex: number) => {
    const trimmed = line.trim();
    if (!trimmed) {
      return <div key={`br-${lineIndex}`} className="h-3" />;
    }

    if (NOSTR_BEACON_REGEX.test(trimmed)) {
      return (
        <EmbeddedNoteCard
          key={`beacon-${lineIndex}`}
          beacon={trimmed}
          onOpenThread={onOpenThread}
          onSelectHashtag={onSelectHashtag}
        />
      );
    }

    if (IMAGE_URL_REGEX.test(trimmed)) {
      return (
        <img
          key={`img-${lineIndex}`}
          src={trimmed}
          alt="media"
          onClick={(e) => e.stopPropagation()}
          className="my-2 rounded-lg max-h-96 max-w-full object-cover block"
          onError={(e) => (e.currentTarget.style.display = 'none')}
        />
      );
    }

    if (VIDEO_URL_REGEX.test(trimmed)) {
      return (
        <video
          key={`vid-${lineIndex}`}
          src={trimmed}
          controls
          onClick={(e) => e.stopPropagation()}
          className="my-2 rounded-lg max-h-96 max-w-full w-full block"
        />
      );
    }

    if (GENERAL_URL_REGEX.test(trimmed)) {
      return <LinkCard key={`url-${lineIndex}`} url={trimmed} />;
    }

    const parts = line.split(INLINE_IMAGE_REGEX);
    const hasInlineImage = parts.some((part) => IMAGE_URL_REGEX.test(part.trim()));

    if (!hasInlineImage) {
      return (
        <p
          key={`line-${lineIndex}`}
          className={`whitespace-pre-wrap break-words min-w-0 ${
            isMain ? 'text-base leading-relaxed' : 'text-sm leading-normal'
          }`}
        >
          {renderTextBody(line)}
        </p>
      );
    }

    return (
      <div key={`line-mixed-${lineIndex}`} className="min-w-0 space-y-1">
        {parts.map((part, partIndex) => {
          if (!part) return null;
          const trimmedPart = part.trim();
          if (IMAGE_URL_REGEX.test(trimmedPart)) {
            return (
              <img
                key={`inline-img-${lineIndex}-${partIndex}`}
                src={trimmedPart}
                alt="media"
                onClick={(e) => e.stopPropagation()}
                className="my-2 rounded-lg max-h-96 max-w-full object-cover block"
                onError={(e) => (e.currentTarget.style.display = 'none')}
              />
            );
          }
          if (!trimmedPart) return null;
          return (
            <p
              key={`inline-txt-${lineIndex}-${partIndex}`}
              className={`whitespace-pre-wrap break-words min-w-0 ${
                isMain ? 'text-base leading-relaxed' : 'text-sm leading-normal'
              }`}
            >
              {renderTextBody(part)}
            </p>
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
    </div>
  );
}
