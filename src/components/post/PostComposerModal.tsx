import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { nip19 } from 'nostr-tools';
import type { Event as NostrEvent } from 'nostr-tools';
import { Smile, ImagePlus, Loader2 } from 'lucide-react';
import type { AppMode } from '../../types/nostr';
import {
  pool,
  DEFAULT_RELAYS,
  getWriteRelays,
  normalizeRelayUrl,
  signNostrEvent,
  buildClientTag,
  type StoredAuth,
} from '../../lib/nostr';
import {
  loadMediaCompressionSettings,
  compressImageFile,
  compressVideoFile,
} from '../../lib/mediaCompression';
import { useFollowMentions, type MentionUser } from '../../hooks/useFollowMentions';
import { EmojiPicker } from '../EmojiPicker';

export type ComposerMode = 'reply' | 'quote' | null;

interface PostComposerModalProps {
  composerMode: ComposerMode;
  targetEvent: NostrEvent | null;
  targetDisplayName: string;
  mode: AppMode;
  auth?: StoredAuth | null;
  onClose: () => void;
  onPublished?: (params: {
    composerMode: Exclude<ComposerMode, null>;
    targetEvent: NostrEvent;
    signedEvent: NostrEvent;
  }) => void;
}

function getRootEventId(ev: NostrEvent): string | undefined {
  const eTags = ev.tags.filter((t) => t[0] === 'e' && t[1]);
  const rootTag = eTags.find((t) => t[3] === 'root');
  if (rootTag) return rootTag[1];
  if (eTags.length > 0) return eTags[0][1];
  return undefined;
}

function getPublishTargetRelays(): string[] {
  const writeRelays = getWriteRelays();
  return Array.from(
    new Set([...writeRelays, ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
  );
}

export function PostComposerModal({
  composerMode,
  targetEvent,
  targetDisplayName,
  mode,
  auth,
  onClose,
  onPublished,
}: PostComposerModalProps) {
  const [content, setContent] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const isOpen = Boolean(composerMode && targetEvent);

  const {
    follows,
    mentionQuery,
    filteredFollows,
    selectedIndex,
    handleTextChangeForMention,
    handleMentionKeyDown,
    selectMention,
    resetMention,
  } = useFollowMentions({
    enabled: isOpen,
    pubkey: auth?.pubkey ?? null,
    content,
    onChangeContent: setContent,
    textareaRef,
  });

  useEffect(() => {
    if (isOpen) {
      setContent('');
      setShowEmojiPicker(false);
      resetMention();
      setTimeout(() => {
        textareaRef.current?.focus();
      }, 0);
    }
  }, [isOpen, composerMode, targetEvent?.id]);

  if (!isOpen || !composerMode || !targetEvent) return null;

  const formatNpub = (hexKey: string) => {
    try {
      const npub = nip19.npubEncode(hexKey);
      return `@${npub.slice(0, 12)}...${npub.slice(-8)}`;
    } catch {
      return `@${hexKey.slice(0, 8)}...${hexKey.slice(-8)}`;
    }
  };

  const handleClose = () => {
    if (isSubmitting || isUploading) return;
    setShowEmojiPicker(false);
    resetMention();
    onClose();
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setContent(e.target.value);
    handleTextChangeForMention(e);
  };

  const handleSelectEmoji = (emoji: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      setContent((prev) => prev + emoji);
      return;
    }

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const next = content.substring(0, start) + emoji + content.substring(end);

    setContent(next);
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
    if (mode === 'HINOTORI' || isSubmitting || !content.trim()) return;

    setIsSubmitting(true);
    try {
      const tags: string[][] = [buildClientTag()];

      if (composerMode === 'reply') {
        const rootId = getRootEventId(targetEvent) || targetEvent.id;
        if (rootId !== targetEvent.id) {
          tags.push(['e', rootId, '', 'root']);
        }
        tags.push(['e', targetEvent.id, '', 'reply']);
        tags.push(['p', targetEvent.pubkey]);
      } else if (composerMode === 'quote') {
        tags.push(['q', targetEvent.id]);
        tags.push(['p', targetEvent.pubkey]);
      }

      follows.forEach((user: MentionUser) => {
        if (content.includes(`@${user.name}`) && user.pubkey !== targetEvent.pubkey) {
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

      let finalContent = content;
      if (composerMode === 'quote') {
        const noteId = nip19.noteEncode(targetEvent.id);
        const beacon = `nostr:${noteId}`;
        if (!finalContent.includes(noteId)) {
          finalContent = `${finalContent.trim()}\n${beacon}`;
        }
      }

      const template = {
        kind: 1,
        created_at: Math.floor(Date.now() / 1000),
        tags,
        content: finalContent,
      };

      const signedEvent = await signNostrEvent(template, auth);
      if (!signedEvent) {
        throw new Error('投稿イベントの署名に失敗しました。');
      }

      await Promise.allSettled(pool.publish(getPublishTargetRelays(), signedEvent as any));

      onPublished?.({
        composerMode,
        targetEvent,
        signedEvent,
      });

      setContent('');
      setShowEmojiPicker(false);
      resetMention();
      onClose();
    } catch (error) {
      console.error('送信失敗:', error);
      alert('送信に失敗しました。ログイン状態や拡張機能を確認してください。');
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div
      onClick={(e) => e.stopPropagation()}
      style={{ zIndex: 9999 }}
      className="fixed inset-0 bg-black/70 flex items-center justify-center p-4"
    >
      <div className="bg-slate-900 border border-white/10 p-4 rounded-2xl w-full max-w-lg shadow-2xl text-white relative space-y-3">
        <h2 className="text-lg font-bold">
          {composerMode === 'reply' ? '返信' : '引用リポスト'}
        </h2>

        <div className="p-3 rounded-xl bg-slate-800/80 border border-white/10 text-xs space-y-1.5 max-h-36 overflow-y-auto">
          <div className="flex items-center justify-between gap-2 text-slate-300">
            <span className="font-bold truncate">{targetDisplayName}</span>
            <span className="text-[11px] opacity-60 truncate">
              {formatNpub(targetEvent.pubkey)}
            </span>
          </div>
          <p className="whitespace-pre-wrap break-words text-slate-200 line-clamp-4">
            {targetEvent.content}
          </p>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="relative">
            <textarea
              ref={textareaRef}
              value={content}
              onChange={handleTextChange}
              onKeyDown={handleMentionKeyDown}
              onPaste={handlePaste}
              placeholder={
                isUploading
                  ? 'アップロード中...'
                  : composerMode === 'reply'
                    ? '返信を入力... (@でメンション)'
                    : '引用コメントを入力... (@でメンション)'
              }
              disabled={isUploading}
              className="w-full h-28 bg-slate-800 border border-white/10 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-blue-500 resize-none disabled:opacity-50"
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
                  pubkey={auth?.pubkey ?? null}
                  onSelect={handleSelectEmoji}
                  onClose={() => setShowEmojiPicker(false)}
                />
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClose}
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
                    : composerMode === 'reply'
                      ? '返信する'
                      : '引用投稿する'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
