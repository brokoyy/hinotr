import React, { useState, useEffect } from 'react';
import { nip19 } from 'nostr-tools';
import { Settings, SquarePen, X, ExternalLink, Copy, Check } from 'lucide-react';
import { pool, DEFAULT_RELAYS, getReadRelays, normalizeRelayUrl } from '../lib/nostr';
import { useBackButton } from '../hooks/useBackButton';

interface ProfileModalProps {
  pubkey: string | null;
  onClose: () => void;
  onOpenSettings: () => void;
  onEditProfile?: () => void;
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
  pubkey,
  onClose,
  onOpenSettings,
  onEditProfile,
  isDark = true,
}: ProfileModalProps) {
  const { closeFromUi } = useBackButton(Boolean(pubkey), onClose);

  const [metadata, setMetadata] = useState<Kind0Metadata | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!pubkey) return;
    let isMounted = true;
    setLoading(true);
    setMetadata(null);

    const relays = Array.from(
      new Set([...getReadRelays(), ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
    );

    pool
      .querySync(relays, {
        kinds: [0],
        authors: [pubkey],
        limit: 1,
      } as any)
      .then((events) => {
        if (!isMounted || events.length === 0) return;
        const latest = events.sort((a, b) => b.created_at - a.created_at)[0];
        try {
          const parsed = JSON.parse(latest.content);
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
  }, [pubkey]);

  if (!pubkey) return null;

  const npub = (() => {
    try {
      return nip19.npubEncode(pubkey);
    } catch {
      return pubkey;
    }
  })();

  const displayName = metadata?.display_name || metadata?.name || `${npub.slice(0, 12)}...`;
  const handle = metadata?.name ? `@${metadata.name}` : `@${npub.slice(0, 10)}...${npub.slice(-4)}`;

  const handleCopyNpub = async () => {
    try {
      await navigator.clipboard.writeText(npub);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };

  return (
    <div
      onClick={closeFromUi}
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-2xl border overflow-hidden shadow-2xl ${
          isDark
            ? 'bg-slate-900 border-white/10 text-white'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* モーダル上部バー：左に閉じる、右上に「プロフィール編集」と「設定」 */}
        <div
          className={`flex items-center justify-between gap-2 px-4 py-3 border-b ${
            isDark ? 'border-slate-800' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={closeFromUi}
              aria-label="閉じる"
              className="p-1.5 rounded-full hover:bg-slate-800/60 transition flex-shrink-0"
            >
              <X size={18} strokeWidth={2} />
            </button>
            <h2 className="text-sm font-bold truncate">プロフィール</h2>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {onEditProfile && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEditProfile();
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border border-slate-700 hover:border-slate-500 hover:bg-slate-800/80 transition"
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
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border border-slate-700 hover:border-slate-500 hover:bg-slate-800/80 transition"
            >
              <Settings size={14} strokeWidth={1.8} />
              <span>設定</span>
            </button>
          </div>
        </div>

        {/* バナー＆アバター */}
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
                  className="w-20 h-20 rounded-full object-cover border-4 border-slate-900 bg-slate-800"
                />
              ) : (
                <div className="w-20 h-20 rounded-full border-4 border-slate-900 bg-slate-700 text-white flex items-center justify-center text-lg font-bold">
                  {displayName.slice(0, 2).toUpperCase()}
                </div>
              )}

              <button
                type="button"
                onClick={handleCopyNpub}
                className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] border border-slate-700 hover:border-slate-500 opacity-80 transition"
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

                <div className="pt-2 border-t border-slate-800/80 text-[11px] font-mono opacity-50 break-all">
                  {npub}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
