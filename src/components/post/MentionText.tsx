import React, { useState, useEffect } from 'react';
import { nip19 } from 'nostr-tools';
import { pool, DEFAULT_RELAYS } from '../../lib/nostr';
import { HashtagClickableText } from '../HashtagModal';
import { ParsedContent } from '../EmojiParser';

const NPUB_REGEX = /(nostr:)?(npub1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)/gi;

interface MentionTextProps {
  text: string;
  tags: string[][];
  onSelectHashtag?: (tag: string) => void;
}

export function MentionText({ text, tags, onSelectHashtag }: MentionTextProps) {
  const [resolvedNames, setResolvedNames] = useState<Record<string, string>>({});

  useEffect(() => {
    let isMounted = true;
    const matches = Array.from(text.matchAll(NPUB_REGEX));
    if (matches.length === 0) return;

    const npubList = Array.from(new Set(matches.map((m) => m[2])));

    const fetchNames = async () => {
      const pubkeysToFetch: string[] = [];
      npubList.forEach((npub) => {
        try {
          const decoded = nip19.decode(npub);
          if (decoded.type === 'npub') {
            pubkeysToFetch.push(decoded.data);
          }
        } catch {}
      });

      if (pubkeysToFetch.length > 0) {
        try {
          const events = await pool.querySync(DEFAULT_RELAYS, {
            kinds: [0],
            authors: pubkeysToFetch,
          } as any);

          const fetchedMap: Record<string, string> = {};
          events.forEach((ev) => {
            try {
              const data = JSON.parse(ev.content);
              const name = data.display_name || data.name;
              const npub = nip19.npubEncode(ev.pubkey);
              if (name) fetchedMap[npub] = name;
            } catch {}
          });

          if (isMounted) {
            setResolvedNames((prev) => ({ ...prev, ...fetchedMap }));
          }
        } catch {}
      }
    };

    fetchNames();
    return () => {
      isMounted = false;
    };
  }, [text]);

  const hasEmojiTag = tags.some((t) => t[0] === 'emoji' && t[1] && t[2]);

  const renderSegment = (segment: string, key: string) => {
    if (hasEmojiTag) {
      return <ParsedContent key={key} content={segment} tags={tags} />;
    }
    return (
      <HashtagClickableText
        key={key}
        text={segment}
        tags={tags}
        onSelectHashtag={onSelectHashtag}
      />
    );
  };

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  const regex = new RegExp(NPUB_REGEX);
  let match;

  while ((match = regex.exec(text)) !== null) {
    const fullMatch = match[0];
    const npub = match[2];
    const startIndex = match.index;

    if (startIndex > lastIndex) {
      parts.push(renderSegment(text.slice(lastIndex, startIndex), `text-${lastIndex}`));
    }

    const displayName = resolvedNames[npub] || `@${npub.slice(0, 8)}...`;
    parts.push(
      <span
        key={`npub-${startIndex}`}
        className="text-blue-400 font-semibold bg-blue-500/10 px-1 rounded inline-block max-w-full truncate align-bottom"
      >
        @{displayName}
      </span>
    );

    lastIndex = startIndex + fullMatch.length;
  }

  if (lastIndex < text.length) {
    parts.push(renderSegment(text.slice(lastIndex), `text-${lastIndex}`));
  }

  return <>{parts.length > 0 ? parts : renderSegment(text, 'text-full')}</>;
}
