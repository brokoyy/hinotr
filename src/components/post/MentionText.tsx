import { useState, useEffect } from 'react';
import { nip19 } from 'nostr-tools';
import { pool, DEFAULT_RELAYS, getReadRelays, normalizeRelayUrl } from '../../lib/nostr';
import { HashtagClickableText } from '../HashtagModal';
import { ParsedContent } from '../EmojiParser';

const MENTION_REGEX =
  /(nostr:)?((?:npub1|nprofile1)[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)/gi;

interface MentionTextProps {
  text: string;
  tags: string[][];
  onSelectHashtag?: (tag: string) => void;
  onSelectUser?: (pubkey: string) => void;
}

function decodeMentionPubkey(bech32: string): string | null {
  try {
    const decoded = nip19.decode(bech32);
    if (decoded.type === 'npub') return decoded.data;
    if (decoded.type === 'nprofile') return decoded.data.pubkey;
    return null;
  } catch {
    return null;
  }
}

function formatMentionLabel(rawName: string | undefined, bech32: string): string {
  if (rawName && rawName.trim()) {
    const trimmed = rawName.trim();
    return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
  }
  return `@${bech32.slice(0, 8)}...`;
}

export function MentionText({
  text,
  tags,
  onSelectHashtag,
  onSelectUser,
}: MentionTextProps) {
  const [resolvedNames, setResolvedNames] = useState<Record<string, string>>({});

  useEffect(() => {
    let isMounted = true;
    const matches = Array.from(text.matchAll(MENTION_REGEX));
    if (matches.length === 0) return;

    const tokenList = Array.from(new Set(matches.map((m) => m[2])));
    const pubkeyToTokens = new Map<string, string[]>();

    for (const token of tokenList) {
      const pk = decodeMentionPubkey(token);
      if (pk) {
        const list = pubkeyToTokens.get(pk) || [];
        list.push(token);
        pubkeyToTokens.set(pk, list);
      }
    }

    const pubkeysToFetch = Array.from(pubkeyToTokens.keys());
    if (pubkeysToFetch.length === 0) return;

    const relays = Array.from(
      new Set(
        [
          ...(() => {
            try {
              return getReadRelays();
            } catch {
              return [];
            }
          })(),
          ...DEFAULT_RELAYS,
        ]
          .map(normalizeRelayUrl)
          .filter(Boolean)
      )
    );

    const fetchNames = async () => {
      try {
        const events = await pool.querySync(relays, {
          kinds: [0],
          authors: pubkeysToFetch,
        } as any);

        const latestByPubkey = new Map<string, { created_at: number; name: string }>();
        for (const ev of events) {
          try {
            const data = JSON.parse(ev.content);
            const name = data.display_name || data.name;
            if (name) {
              const prev = latestByPubkey.get(ev.pubkey);
              if (!prev || ev.created_at >= prev.created_at) {
                latestByPubkey.set(ev.pubkey, { created_at: ev.created_at, name });
              }
            }
          } catch {}
        }

        const fetchedMap: Record<string, string> = {};
        for (const [pk, info] of latestByPubkey.entries()) {
          const tokens = pubkeyToTokens.get(pk) || [];
          for (const tok of tokens) {
            fetchedMap[tok] = info.name;
          }
        }

        if (isMounted && Object.keys(fetchedMap).length > 0) {
          setResolvedNames((prev) => ({ ...prev, ...fetchedMap }));
        }
      } catch {}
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
  const regex = new RegExp(MENTION_REGEX.source, 'gi');
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const fullMatch = match[0];
    const token = match[2];
    const startIndex = match.index;

    if (startIndex > lastIndex) {
      parts.push(renderSegment(text.slice(lastIndex, startIndex), `text-${lastIndex}`));
    }

    const targetPubkey = decodeMentionPubkey(token);
    const label = formatMentionLabel(resolvedNames[token], token);

    parts.push(
      <button
        key={`npub-${startIndex}`}
        type="button"
        onClick={(e) => {
          if (!targetPubkey || !onSelectUser) return;
          e.stopPropagation();
          onSelectUser(targetPubkey);
        }}
        title={fullMatch}
        className={`text-blue-400 font-semibold bg-blue-500/10 hover:bg-blue-500/20 px-1 rounded inline-block max-w-full truncate align-bottom ${
          targetPubkey && onSelectUser ? 'cursor-pointer hover:underline' : 'cursor-default'
        }`}
      >
        {label}
      </button>
    );

    lastIndex = startIndex + fullMatch.length;
  }

  if (lastIndex < text.length) {
    parts.push(renderSegment(text.slice(lastIndex), `text-${lastIndex}`));
  }

  return <>{parts.length > 0 ? parts : renderSegment(text, 'text-full')}</>;
}
