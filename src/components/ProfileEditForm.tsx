import React, { useState, useEffect } from 'react';
import {
  pool,
  getWriteRelays,
  DEFAULT_RELAYS,
  normalizeRelayUrl,
  signNostrEvent,
  type StoredAuth,
} from '../lib/nostr';

export interface ProfileMetadata {
  name?: string;
  display_name?: string;
  about?: string;
  picture?: string;
  banner?: string;
  nip05?: string;
  website?: string;
  lud16?: string;
}

interface ProfileEditFormProps {
  initialMetadata: ProfileMetadata | null;
  rawContentObj?: Record<string, any>;
  auth?: StoredAuth | null;
  isDark?: boolean;
  onCancel: () => void;
  onSaved: (nextMetadata: ProfileMetadata, nextRawObj: Record<string, any>) => void;
}

function getPublishTargetRelays(): string[] {
  const writeRelays = getWriteRelays();
  return Array.from(
    new Set([...writeRelays, ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
  );
}

export function ProfileEditForm({
  initialMetadata,
  rawContentObj = {},
  auth,
  isDark = true,
  onCancel,
  onSaved,
}: ProfileEditFormProps) {
  const [form, setForm] = useState<ProfileMetadata>({
    display_name: '',
    name: '',
    about: '',
    picture: '',
    banner: '',
    nip05: '',
    website: '',
    lud16: '',
  });
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setForm({
      display_name: initialMetadata?.display_name ?? '',
      name: initialMetadata?.name ?? '',
      about: initialMetadata?.about ?? '',
      picture: initialMetadata?.picture ?? '',
      banner: initialMetadata?.banner ?? '',
      nip05: initialMetadata?.nip05 ?? '',
      website: initialMetadata?.website ?? '',
      lud16: initialMetadata?.lud16 ?? '',
    });
  }, [initialMetadata]);

  const inputClass = `w-full px-3 py-2 rounded-xl border ${
    isDark
      ? 'bg-black border-slate-700 text-white'
      : 'bg-white border-slate-300 text-slate-900'
  }`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth?.pubkey || isSaving) return;

    setIsSaving(true);
    try {
      const nextContentObj: Record<string, any> = {
        ...rawContentObj,
        display_name: form.display_name?.trim() || '',
        name: form.name?.trim() || '',
        about: form.about?.trim() || '',
        picture: form.picture?.trim() || '',
        banner: form.banner?.trim() || '',
        nip05: form.nip05?.trim() || '',
        website: form.website?.trim() || '',
        lud16: form.lud16?.trim() || '',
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

      await Promise.allSettled(pool.publish(getPublishTargetRelays(), signedEvent as any));

      const nextMetadata: ProfileMetadata = {
        display_name: nextContentObj.display_name,
        name: nextContentObj.name,
        about: nextContentObj.about,
        picture: nextContentObj.picture,
        banner: nextContentObj.banner,
        nip05: nextContentObj.nip05,
        website: nextContentObj.website,
        lud16: nextContentObj.lud16,
      };

      onSaved(nextMetadata, nextContentObj);
    } catch (err) {
      console.error('プロフィール更新エラー:', err);
      alert('プロフィールの保存に失敗しました。ログイン状態を確認してください。');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="p-5 space-y-3 text-xs">
      <div>
        <label className="block font-semibold opacity-75 mb-1">表示名 (display_name)</label>
        <input
          type="text"
          value={form.display_name ?? ''}
          onChange={(e) => setForm({ ...form, display_name: e.target.value })}
          className={inputClass}
        />
      </div>

      <div>
        <label className="block font-semibold opacity-75 mb-1">ユーザーID (name)</label>
        <input
          type="text"
          value={form.name ?? ''}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          className={inputClass}
        />
      </div>

      <div>
        <label className="block font-semibold opacity-75 mb-1">自己紹介 (about)</label>
        <textarea
          rows={3}
          value={form.about ?? ''}
          onChange={(e) => setForm({ ...form, about: e.target.value })}
          className={`${inputClass} resize-none`}
        />
      </div>

      <div>
        <label className="block font-semibold opacity-75 mb-1">アイコン画像URL (picture)</label>
        <input
          type="text"
          value={form.picture ?? ''}
          onChange={(e) => setForm({ ...form, picture: e.target.value })}
          placeholder="https://..."
          className={`${inputClass} font-mono`}
        />
      </div>

      <div>
        <label className="block font-semibold opacity-75 mb-1">バナー画像URL (banner)</label>
        <input
          type="text"
          value={form.banner ?? ''}
          onChange={(e) => setForm({ ...form, banner: e.target.value })}
          placeholder="https://..."
          className={`${inputClass} font-mono`}
        />
      </div>

      <div>
        <label className="block font-semibold opacity-75 mb-1">NIP-05 (nip05)</label>
        <input
          type="text"
          value={form.nip05 ?? ''}
          onChange={(e) => setForm({ ...form, nip05: e.target.value })}
          placeholder="name@example.com"
          className={inputClass}
        />
      </div>

      <div>
        <label className="block font-semibold opacity-75 mb-1">Webサイト (website)</label>
        <input
          type="text"
          value={form.website ?? ''}
          onChange={(e) => setForm({ ...form, website: e.target.value })}
          placeholder="https://..."
          className={inputClass}
        />
      </div>

      <div>
        <label className="block font-semibold opacity-75 mb-1">
          Lightning アドレス (lud16)
        </label>
        <input
          type="text"
          value={form.lud16 ?? ''}
          onChange={(e) => setForm({ ...form, lud16: e.target.value })}
          placeholder="name@wallet.example"
          className={`${inputClass} font-mono`}
        />
      </div>

      <div className="flex items-center justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={onCancel}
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
  );
}
