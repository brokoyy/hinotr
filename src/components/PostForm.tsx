import React, { useState, useRef, useEffect } from 'react';
import { Smile, ImagePlus, Loader2 } from 'lucide-react';
import { pool, DEFAULT_RELAYS, signNostrEvent, buildClientTag, type StoredAuth } from '../lib/nostr';
import { EmojiPicker } from './EmojiPicker';
import { nip19 } from 'nostr-tools';
import {
  loadMediaCompressionSettings,
  compressImageFile,
  compressVideoFile,
} from '../lib/mediaCompression';

interface PostFormProps {
  isOpen: boolean;
  onClose: () => void;
  pubkey?: string | null;
  auth?: StoredAuth | null;
  initialContent?: string;
}

interface MentionUser {
  pubkey: string;
  npub: string;
  name: string;
  picture?: string;
}

export function PostForm({ isOpen, onClose, pubkey, auth, initialContent }: PostFormProps) {
  const [content, setContent] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activePubkey = auth?.pubkey ?? pubkey ?? null;

  const [follows, setFollows] = useState<MentionUser[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStartIndex, setMentionStartIndex] = useState<number>(-1);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);

  useEffect(() => {
    if (isOpen && initialContent) {
      setContent(initialContent);
      setTimeout(() => {
        textareaRef.current?.focus();
      }, 0);
    }
  }, [isOpen, initialContent]);

  useEffect(() => {
    if (!isOpen) {
      setShowEmojiPicker(false);
      setMentionQuery(null);
      return;
    }

    let isMounted = true;
    if (!activePubkey) return;

    const fetchFollowsAndProfiles = async () => {
      try {
        const targetRelays = Array.from(new Set([...DEFAULT_RELAYS, 'wss://purplepag.es']));
        const events = await pool.querySync(targetRelays, {
          kinds: [3],
          authors: [activePubkey],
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
          } catch (e) {}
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
          } catch (e) {}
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
  }, [isOpen, activePubkey]);

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    const cursorPosition = e.target.selectionStart;
    setContent(val);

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

    setContent(newContent);
    setMentionQuery(null);
    setMentionStartIndex(-1);

    const newCursorPos = mentionStartIndex + mentionText.length;
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(newCursorPos, newCursorPos);
    }, 0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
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
      }
    }
  };

  const handleSelectEmoji = (emoji: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      setContent((prev) => prev + emoji);
      return;
    }

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const newContent = content.substring(0, start) + emoji + content.substring(end);

    setContent(newContent);
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + emoji.length, start + emoji.length);
    }, 0);
  };

  const uploadFile = async (file: File) => {
    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) return;

    setIsUploading(true);

    try {
      const settings = loadMediaCompressionSettings();
      const processedFile = file.type.startsWith('image/')
        ? await compressImageFile(file, settings.compressImage)
        : file.type.startsWith('video/')
          ? await compressVideoFile(file, settings.compressVideo)
          : file;

      const uploadUrl = 'https://nostr.build/api/v2/nip96/upload';

      const authEventTemplate = {
        kind: 27235,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['u', uploadUrl],
          ['method', 'POST'],
        ],
        content: '',
      };

      const signedAuthEvent = await signNostrEvent(authEventTemplate, auth);
      if (!signedAuthEvent) {
        throw new Error('認証イベントの署名に失敗しました。');
      }

      const authHeader = `Nostr ${btoa(JSON.stringify(signedAuthEvent))}`;

      const formData = new FormData();
      formData.append('file', processedFile);

      const response = await fetch(uploadUrl, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
        },
        body: formData,
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`アップロード失敗 (${response.status}): ${errText}`);
      }

      const data = await response.json();
      const mediaUrl =
        data.data?.[0]?.url ||
        data.data?.url ||
        data.url ||
        data.file?.url ||
        data.nip94_event?.tags?.find((t: string[]) => t[0] === 'url')?.[1];

      if (mediaUrl) {
        setContent((prev) => {
          const trimmed = prev.trim();
          return trimmed ? `${trimmed}\n${mediaUrl}` : mediaUrl;
        });
      } else {
        throw new Error('レスポンス内にメディアURLが見つかりませんでした: ' + JSON.stringify(data));
      }
    } catch (error) {
      console.error('メディアアップロードエラー:', error);
      alert('ファイルのアップロードに失敗しました。');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    await uploadFile(files[0]);
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (isUploading) return;

    const items = e.clipboardData?.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          const ext = file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
          const namedFile = file.name
            ? file
            : new File([file], `clipboard.${ext}`, { type: file.type });

          e.preventDefault();
          await uploadFile(namedFile);
          break;
        }
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;

    setIsSubmitting(true);
    try {
      const tags: string[][] = [buildClientTag()];

      follows.forEach((user) => {
        if (content.includes(`@${user.name}`)) {
          tags.push(['p', user.pubkey]);
        }
      });

      const hashtagRegex = /(?:^|[\s\u3000])#([^\s\u3000#.,!?;:'"()[\]{}<>]+)/g;
      const addedHashtags = new Set<string>();
      let match: RegExpExecArray | null;

      while ((match = hashtagRegex.exec(content)) !== null) {
        const normalizedTag = match[1].toLowerCase();
        if (normalizedTag && !addedHashtags.has(normalizedTag)) {
          addedHashtags.add(normalizedTag);
          tags.push(['t', normalizedTag]);
        }
      }

      const template = {
        kind: 1,
        created_at: Math.floor(Date.now() / 1000),
        tags,
        content,
      };

      const signedEvent = await signNostrEvent(template, auth);
      if (!signedEvent) {
        throw new Error('投稿イベントの署名に失敗しました。');
      }

      await pool.publish(DEFAULT_RELAYS, signedEvent as any);
      setContent('');
      setShowEmojiPicker(false);
      setMentionQuery(null);
      onClose();
    } catch (error) {
      console.error('投稿失敗:', error);
      alert('投稿に失敗しました。ログイン状態や拡張機能を確認してください。');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-black/70 flex items-start justify-center pt-[22vh] sm:items-center sm:pt-4 p-4 z-50 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-slate-900 border border-white/10 p-4 rounded-2xl w-full max-w-lg shadow-2xl text-white relative"
      >
        <h2 className="text-lg font-bold mb-3">投稿</h2>

        <form onSubmit={handleSubmit}>
          <div className="relative">
            <textarea
              ref={textareaRef}
              value={content}
              onChange={handleTextChange}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={isUploading ? 'アップロード中...' : '今なにしてる？ (@でメンション)'}
              disabled={isUploading}
              className="w-full h-24 sm:h-32 bg-slate-800 border border-white/10 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-blue-500 resize-none disabled:opacity-50"
            />

            {mentionQuery !== null && filteredFollows.length > 0 && (
              <div className="absolute left-0 bottom-full mb-2 w-full bg-slate-800 border border-white/15 rounded-xl shadow-xl overflow-hidden z-20">
                <div className="p-1 text-xs text-gray-400 border-b border-white/10 px-3">
                  メンバーを選択 (@{mentionQuery})
                </div>
                {filteredFollows.map((user, idx) => (
                  <div
                    key={user.pubkey}
                    onClick={() => selectMention(user)}
                    className={`flex items-center gap-2 px-3 py-2 cursor-pointer transition ${
                      idx === selectedIndex
                        ? 'bg-blue-600/40 text-white'
                        : 'hover:bg-slate-700 text-gray-200'
                    }`}
                  >
                    {user.picture ? (
                      <img
                        src={user.picture}
                        alt=""
                        className="w-6 h-6 rounded-full object-cover"
                      />
                    ) : (
                      <div className="w-6 h-6 rounded-full bg-slate-700 flex items-center justify-center text-xs">
                        ?
                      </div>
                    )}
                    <div className="truncate text-xs">
                      <span className="font-bold">{user.name}</span>
                      <span className="text-gray-400 ml-2 text-[10px]">{user.npub}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between mt-3">
            <div className="flex items-center gap-1 relative">
              <button
                type="button"
                onClick={() => setShowEmojiPicker((prev) => !prev)}
                className="p-2 rounded-xl hover:bg-slate-800 text-gray-300 transition flex items-center justify-center"
                title="絵文字を挿入"
                aria-label="絵文字を挿入"
              >
                <Smile size={18} strokeWidth={1.8} />
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                className="p-2 rounded-xl hover:bg-slate-800 text-gray-300 transition disabled:opacity-50 flex items-center justify-center"
                title="画像・動画を添付"
                aria-label="画像・動画を添付"
              >
                {isUploading ? (
                  <Loader2 size={18} strokeWidth={1.8} className="animate-spin" />
                ) : (
                  <ImagePlus size={18} strokeWidth={1.8} />
                )}
              </button>

              <input
                type="file"
                ref={fileInputRef}
                onChange={handleImageUpload}
                accept="image/*,video/*"
                className="hidden"
              />

              {showEmojiPicker && (
                <EmojiPicker
                  theme="dark"
                  pubkey={activePubkey}
                  onSelect={handleSelectEmoji}
                  onClose={() => setShowEmojiPicker(false)}
                />
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-bold text-gray-400 hover:text-white"
              >
                キャンセル
              </button>
              <button
                type="submit"
                disabled={isSubmitting || isUploading || !content.trim()}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition"
              >
                {isSubmitting
                  ? '送信中...'
                  : isUploading
                    ? 'アップロード中...'
                    : '投稿する'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
