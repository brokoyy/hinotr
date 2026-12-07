import React, { useState, useEffect } from 'react';
import { nip19 } from 'nostr-tools';
import { Settings, SquarePen, X, ExternalLink, Copy, Check } from 'lucide-react';
import {
  pool,
  DEFAULT_RELAYS,
  getReadRelays,
  getWriteRelays,
  normalizeRelayUrl,
  signNostrEvent,
  type StoredAuth,
} from '../lib/nostr';
import { useBackButton } from '../hooks/useBackButton';

interface ProfileModalProps {
  isOpen: boolean;
  pubkey: string | null;
  auth?: StoredAuth | null;
  initialProfile?: {
    name?: string;
    display_name?: string;
    about?: string;
    picture?: string;
    banner?: string;
    nip05?: string;
    website?: string;
  } | null;
  onClose: () => void;
  onOpenSettings: () => void;
  isDark?: boolean;
}

interface Kind0Metadata {
  name?: string;
  display_name?: string;
  about?: string;
  picture?: string;
  banner?: string;
  nip05?: string;
  website?: string;
}

export function ProfileModal({
  isOpen,
  pubkey,
  auth,
  initialProfile,
  onClose,
  onOpenSettings,
  isDark = true,
}: ProfileModalProps) {
  const { closeFromUi } = useBackButton(Boolean(isOpen && pubkey), onClose);

  const [metadata, setMetadata] = useState<Kind0Metadata | null>(initialProfile ?? null);
  const [rawContentObj, setRawContentObj] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [editForm, setEditForm] = useState<Kind0Metadata>({
    display_name: '',
    name: '',
    about: '',
    picture: '',
    banner: '',
    nip05: '',
    website: '',
  });

  useEffect(() => {
    if (!isOpen || !pubkey) {
      setIsEditing(false);
      return;
    }

    let isMounted = true;
    setLoading(true);
    if (initialProfile) {
      setMetadata(initialProfile);
    }

    const relays = Array.from(
      new Set([...getReadRelays(), ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
    );

    pool
      .querySync(relays, {
        kinds: [0],
        authors: [pubkey],
        limit: 5,
      } as any)
      .then((events) => {
        if (!isMounted || events.length === 0) return;
        const latest = events.sort((a, b) => b.created_at - a.created_at)[0];
        try {
          const parsed = JSON.parse(latest.content);
          setRawContentObj(parsed);
          setMetadata({
            name: parsed.name,
            display_name: parsed.display_name,
            about: parsed.about,
            picture: parsed.picture,
            banner: parsed.banner,
            nip05: parsed.nip05,
            website: parsed.website,
          });
        } catch (e) {
          console.error('Kind 0 JSONパース失敗:', e);
        }
      })
      .catch((e) => {
        console.error('Kind 0 取得失敗:', e);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, pubkey]);

  if (!isOpen || !pubkey) return null;

  const npub = (() => {
    try {
      return nip19.npubEncode(pubkey);
    } catch {
      return pubkey;
    }
  })();

  const displayName = metadata?.display_name || metadata?.name || `${npub.slice(0, 12)}...`;
  const handle = metadata?.name
    ? `@${metadata.name}`
    : `@${npub.slice(0, 10)}...${npub.slice(-4)}`;

  const handleCopyNpub = async () => {
    try {
      await navigator.clipboard.writeText(npub);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  const startEditing = () => {
    setEditForm({
      display_name: metadata?.display_name ?? '',
      name: metadata?.name ?? '',
      about: metadata?.about ?? '',
      picture: metadata?.picture ?? '',
      banner: metadata?.banner ?? '',
      nip05: metadata?.nip05 ?? '',
      website: metadata?.website ?? '',
    });
    setIsEditing(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    setIsSaving(true);
    try {
      const nextContentObj: Record<string, any> = {
        ...rawContentObj,
        display_name: editForm.display_name?.trim() || '',
        name: editForm.name?.trim() || '',
        about: editForm.about?.trim() || '',
        picture: editForm.picture?.trim() || '',
        banner: editForm.banner?.trim() || '',
        nip05: editForm.nip05?.trim() || '',
        website: editForm.website?.trim() || '',
      };

      const template = {
        kind: 0,
        created_at: Math.floor(Date.now() / 1000),
        tags: [],
        content: JSON.stringify(nextContentObj),
      };

      const signedEvent = await signNostrEvent(template, auth);
      if (!signedEvent) {
        throw new Error('プロフィールイベントの署名に失敗しました。');
      }

      const publishRelays = Array.from(
        new Set([...getWriteRelays(), ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
      );
      await Promise.allSettled(pool.publish(publishRelays, signedEvent as any));

      setRawContentObj(nextContentObj);
      setMetadata({
        display_name: nextContentObj.display_name,
        name: nextContentObj.name,
        about: nextContentObj.about,
        picture: nextContentObj.picture,
        banner: nextContentObj.banner,
        nip05: nextContentObj.nip05,
        website: nextContentObj.website,
      });
      setIsEditing(false);
    } catch (err) {
      console.error('プロフィール更新エラー:', err);
      alert('プロフィールの保存に失敗しました。ログイン状態を確認してください。');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      onClick={closeFromUi}
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-2xl border overflow-hidden shadow-2xl my-auto max-h-[90vh] overflow-y-auto ${
          isDark
            ? 'bg-slate-900 border-white/10 text-white'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* 上部バー：左に閉じる、右上に「プロフィール編集」＆「設定」 */}
        <div
          className={`sticky top-0 z-10 flex items-center justify-between gap-2 px-4 py-3 border-b backdrop-blur-md ${
            isDark
              ? 'bg-slate-900/95 border-slate-800'
              : 'bg-white/95 border-slate-200'
        }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={closeFromUi}
              aria-label="閉じる"
              className={`p-1.5 rounded-full transition flex-shrink-0 ${
                isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
              }`}
            >
              <X size={18} strokeWidth={2} />
            </button>
            <h2 className="text-sm font-bold truncate">
              {isEditing ? 'プロフィールを編集' : 'プロフィール'}
            </h2>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {!isEditing && (
              <button
                type="button"
                onClick={startEditing}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition ${
                  isDark
                    ? 'border-slate-700 hover:border-slate-500 hover:bg-slate-800'
                    : 'border-slate-300 hover:border-slate-400 hover:bg-slate-100'
                }`}
              >
                <SquarePen size={14} strokeWidth={1.8} />
                <span>プロフィール編集</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
              aria-label="設定"
              title="設定"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition ${
                isDark
                  ? 'border-slate-700 hover:border-slate-500 hover:bg-slate-800'
                  : 'border-slate-300 hover:border-slate-400 hover:bg-slate-100'
              }`}
            >
              <Settings size={14} strokeWidth={1.8} />
              <span>設定</span>
            </button>
          </div>
        </div>

        {isEditing ? (
          <form onSubmit={handleSaveProfile} className="p-5 space-y-3 text-xs">
            <div>
              <label className="block font-semibold opacity-75 mb-1">表示名 (display_name)</label>
              <input
                type="text"
                value={editForm.display_name ?? ''}
                onChange={(e) => setEditForm({ ...editForm, display_name: e.target.value })}
                className={`w-full px-3 py-2 rounded-xl border ${
                  isDark
                    ? 'bg-slate-800 border-white/10 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div>
              <label className="block font-semibold opacity-75 mb-1">ユーザーID (name)</label>
              <input
                type="text"
                value={editForm.name ?? ''}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                className={`w-full px-3 py-2 rounded-xl border ${
                  isDark
                    ? 'bg-slate-800 border-white/10 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div>
              <label className="block font-semibold opacity-75 mb-1">自己紹介 (about)</label>
              <textarea
                rows={3}
                value={editForm.about ?? ''}
                onChange={(e) => setEditForm({ ...editForm, about: e.target.value })}
                className={`w-full px-3 py-2 rounded-xl border resize-none ${
                  isDark
                    ? 'bg-slate-800 border-white/10 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div>
              <label className="block font-semibold opacity-75 mb-1">アイコン画像URL (picture)</label>
              <input
                type="text"
                value={editForm.picture ?? ''}
                onChange={(e) => setEditForm({ ...editForm, picture: e.target.value })}
                placeholder="https://..."
                className={`w-full px-3 py-2 rounded-xl border font-mono ${
                  isDark
                    ? 'bg-slate-800 border-white/10 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div>
              <label className="block font-semibold opacity-75 mb-1">バナー画像URL (banner)</label>
              <input
                type="text"
                value={editForm.banner ?? ''}
                onChange={(e) => setEditForm({ ...editForm, banner: e.target.value })}
                placeholder="https://..."
                className={`w-full px-3 py-2 rounded-xl border font-mono ${
                  isDark
                    ? 'bg-slate-800 border-white/10 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div>
              <label className="block font-semibold opacity-75 mb-1">NIP-05 (nip05)</label>
              <input
                type="text"
                value={editForm.nip05 ?? ''}
                onChange={(e) => setEditForm({ ...editForm, nip05: e.target.value })}
                placeholder="name@example.com"
                className={`w-full px-3 py-2 rounded-xl border ${
                  isDark
                    ? 'bg-slate-800 border-white/10 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div>
              <label className="block font-semibold opacity-75 mb-1">Webサイト (website)</label>
              <input
                type="text"
                value={editForm.website ?? ''}
                onChange={(e) => setEditForm({ ...editForm, website: e.target.value })}
                placeholder="https://..."
                className={`w-full px-3 py-2 rounded-xl border ${
                  isDark
                    ? 'bg-slate-800 border-white/10 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                disabled={isSaving}
                className="px-4 py-2 rounded-xl font-bold opacity-75 hover:opacity-100"
              >
                キャンセル
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold transition"
              >
                {isSaving ? '保存中...' : '保存する'}
              </button>
            </div>
          </form>
        ) : (
          <div>
            <div className="h-28 bg-slate-800 relative overflow-hidden">
              {metadata?.banner && (
                <img
                  src={metadata.banner}
                  alt="banner"
                  className="w-full h-full object-cover"
                  onError={(e) => (e.currentTarget.style.display = 'none')}
                />
              )}
            </div>

            <div className="px-5 pb-5">
              <div className="-mt-10 mb-3 flex items-end justify-between">
                {metadata?.picture ? (
                  <img
                    src={metadata.picture}
                    alt={displayName}
                    className={`w-20 h-20 rounded-full object-cover border-4 bg-slate-800 ${
                      isDark ? 'border-slate-900' : 'border-white'
                    }`}
                  />
                ) : (
                  <div
                    className={`w-20 h-20 rounded-full border-4 bg-slate-700 text-white flex items-center justify-center text-lg font-bold ${
                      isDark ? 'border-slate-900' : 'border-white'
                    }`}
                  >
                    {displayName.slice(0, 2).toUpperCase()}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleCopyNpub}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] border opacity-80 transition ${
                    isDark
                      ? 'border-slate-700 hover:border-slate-500'
                      : 'border-slate-300 hover:border-slate-400'
                  }`}
                >
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                  <span>{copied ? 'コピー済' : 'npub'}</span>
                </button>
              </div>

              {loading && !metadata ? (
                <div className="py-4 text-xs opacity-60">プロフィールを読み込み中...</div>
              ) : (
                <div className="space-y-2.5">
                  <div>
                    <div className="text-base font-bold leading-snug">{displayName}</div>
                    <div className="text-xs opacity-60">{handle}</div>
                    {metadata?.nip05 && (
                      <div className="text-xs text-blue-400 mt-0.5">{metadata.nip05}</div>
                    )}
                  </div>

                  {metadata?.about && (
                    <p className="text-xs leading-relaxed whitespace-pre-wrap break-words opacity-90">
                      {metadata.about}
                    </p>
                  )}

                  {metadata?.website && (
                    <a
                      href={metadata.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-blue-400 hover:underline break-all"
                    >
                      <span>{metadata.website}</span>
                      <ExternalLink size={12} />
                    </a>
                  )}

                  <div className="pt-2 border-t border-slate-800/40 text-[11px] font-mono opacity-50 break-all">
                    {npub}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
