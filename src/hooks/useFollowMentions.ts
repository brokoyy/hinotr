import React, { useState, useEffect, useRef } from 'react';
import { nip19 } from 'nostr-tools';
import { pool, DEFAULT_RELAYS } from '../lib/nostr';

export interface MentionUser {
  pubkey: string;
  npub: string;
  name: string;
  picture?: string;
}

interface UseFollowMentionsOptions {
  enabled: boolean;
  pubkey?: string | null;
  content: string;
  onChangeContent: (nextContent: string) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}

export function useFollowMentions({
  enabled,
  pubkey,
  content,
  onChangeContent,
  textareaRef,
}: UseFollowMentionsOptions) {
  const [follows, setFollows] = useState<MentionUser[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStartIndex, setMentionStartIndex] = useState<number>(-1);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);

  useEffect(() => {
    if (!enabled) {
      setMentionQuery(null);
      setMentionStartIndex(-1);
      return;
    }

    let isMounted = true;
    if (!pubkey) return;

    const fetchFollowsAndProfiles = async () => {
      try {
        const targetRelays = Array.from(new Set([...DEFAULT_RELAYS, 'wss://purplepag.es']));
        const events = await pool.querySync(targetRelays, {
          kinds: [3],
          authors: [pubkey],
          limit: 1,
        } as any);

        if (!isMounted || events.length === 0) return;

        const followPubkeys = events[0].tags
          .filter((t) => t[0] === 'p')
          .map((t) => t[1]);

        if (followPubkeys.length === 0) return;

        const profileEvents = await pool.querySync(DEFAULT_RELAYS, {
          kinds: [0],
          authors: followPubkeys.slice(0, 50),
        } as any);

        const userMap = new Map<string, MentionUser>();

        followPubkeys.forEach((pk) => {
          try {
            const np = nip19.npubEncode(pk);
            userMap.set(pk, { pubkey: pk, npub: np, name: np.slice(0, 10) + '...' });
          } catch {}
        });

        profileEvents.forEach((ev) => {
          try {
            const meta = JSON.parse(ev.content);
            const np = nip19.npubEncode(ev.pubkey);
            userMap.set(ev.pubkey, {
              pubkey: ev.pubkey,
              npub: np,
              name: meta.display_name || meta.name || np.slice(0, 10) + '...',
              picture: meta.picture,
            });
          } catch {}
        });

        if (isMounted) {
          setFollows(Array.from(userMap.values()));
        }
      } catch (e) {
        console.error('メンション用フォロー情報の取得失敗:', e);
      }
    };

    fetchFollowsAndProfiles();
    return () => {
      isMounted = false;
    };
  }, [enabled, pubkey]);

  const handleTextChangeForMention = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    const cursorPosition = e.target.selectionStart;

    if (mentionQuery !== null || val.includes('@')) {
      const textBeforeCursor = val.slice(0, cursorPosition);
      const lastAtIndex = textBeforeCursor.lastIndexOf('@');

      if (lastAtIndex !== -1) {
        const charBeforeAt = lastAtIndex > 0 ? textBeforeCursor[lastAtIndex - 1] : ' ';
        if (/\s/.test(charBeforeAt)) {
          const query = textBeforeCursor.slice(lastAtIndex + 1);
          if (!/\s/.test(query)) {
            setMentionQuery(query);
            setMentionStartIndex(lastAtIndex);
            setSelectedIndex(0);
            return;
          }
        }
      }
    }

    if (mentionQuery !== null) {
      setMentionQuery(null);
      setMentionStartIndex(-1);
    }
  };

  const filteredFollows =
    mentionQuery !== null
      ? follows
          .filter(
            (user) =>
              user.name.toLowerCase().includes(mentionQuery.toLowerCase()) ||
              user.npub.toLowerCase().includes(mentionQuery.toLowerCase())
          )
          .slice(0, 5)
      : [];

  const selectMention = (user: MentionUser) => {
    if (mentionStartIndex === -1) return;
    const textarea = textareaRef.current;
    if (!textarea) return;

    const cursorPosition = textarea.selectionStart;
    const before = content.slice(0, mentionStartIndex);
    const after = content.slice(cursorPosition);

    const mentionText = `@${user.name} `;
    const newContent = before + mentionText + after;

    onChangeContent(newContent);
    setMentionQuery(null);
    setMentionStartIndex(-1);

    const newCursorPos = mentionStartIndex + mentionText.length;
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(newCursorPos, newCursorPos);
    }, 0);
  };

  const handleMentionKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null && filteredFollows.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % filteredFollows.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + filteredFollows.length) % filteredFollows.length);
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        selectMention(filteredFollows[selectedIndex]);
      } else if (e.key === 'Escape') {
        setMentionQuery(null);
        setMentionStartIndex(-1);
      }
    }
  };

  const resetMention = () => {
    setMentionQuery(null);
    setMentionStartIndex(-1);
  };

  return {
    follows,
    mentionQuery,
    filteredFollows,
    selectedIndex,
    handleTextChangeForMention,
    handleMentionKeyDown,
    selectMention,
    resetMention,
  };
}
