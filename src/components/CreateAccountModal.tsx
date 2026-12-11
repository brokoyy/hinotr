import React, { useState } from 'react';
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools';
import { ArrowLeft, KeyRound, UserPlus, X, Copy, Check } from 'lucide-react';
import type { Theme } from '../types/nostr';
import {
  pool,
  DEFAULT_RELAYS,
  getWriteRelays,
  normalizeRelayUrl,
  signNostrEvent,
  buildClientTag,
  type StoredAuth,
} from '../lib/nostr';

interface CreateAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  theme: Theme;
  onSuccess: (authData: {
    pubkey: string;
    privkeyHex: string;
    auth: StoredAuth;
  }) => void;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function getTargetRelays(): string[] {
  const writeRelays = getWriteRelays();
  return Array.from(
    new Set([...writeRelays, ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
  );
}

export const CreateAccountModal: React.FC<CreateAccountModalProps> = ({
  isOpen,
  onClose,
  theme,
  onSuccess,
}) => {
  const [step, setStep] = useState<'intro' | 'profile'>('intro');
  const [username, setUsername] = useState('');
  const [generatedKeys, setGeneratedKeys] = useState<{
    privkeyHex: string;
    pubkey: string;
    nsec: string;
  } | null>(null);
  const [copiedNsec, setCopiedNsec] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const isDark = theme === 'dark';

  const resetAndClose = () => {
    setStep('intro');
    setUsername('');
    setGeneratedKeys(null);
    setCopiedNsec(false);
    setIsCreating(false);
    setErrorMsg(null);
    onClose();
  };

  const handleGenerateKey = () => {
    setErrorMsg(null);
    const skBytes = generateSecretKey();
    const privkeyHex = bytesToHex(skBytes);
    const pubkey = getPublicKey(skBytes);
    const nsec = nip19.nsecEncode(skBytes);
    setGeneratedKeys({ privkeyHex, pubkey, nsec });
    setStep('profile');
  };

  const handleCopyNsec = async () => {
    if (!generatedKeys?.nsec) return;
    try {
      await navigator.clipboard.writeText(generatedKeys.nsec);
      setCopiedNsec(true);
      setTimeout(() => setCopiedNsec(false), 1800);
    } catch {}
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!generatedKeys || isCreating) return;

    const trimmedName = username.trim();
    if (!trimmedName) {
      setErrorMsg('ユーザー名を入力してください。');
      return;
    }

    setIsCreating(true);
    setErrorMsg(null);

    const nextAuth: StoredAuth = {
      method: 'nsec',
      pubkey: generatedKeys.pubkey,
      privkeyHex: generatedKeys.privkeyHex,
    };

    try {
      const profileContent = JSON.stringify({
        name: trimmedName,
        display_name: trimmedName,
      });

      const kind0Template = {
        kind: 0,
        created_at: Math.floor(Date.now() / 1000),
        tags: [buildClientTag()],
        content: profileContent,
      };

      const signedEvent = await signNostrEvent(kind0Template, nextAuth);
      if (signedEvent) {
        const relays = getTargetRelays();
        if (relays.length > 0) {
          await Promise.allSettled(pool.publish(relays, signedEvent as any));
        }
      }
    } catch (err) {
      console.error('プロフィール公開エラー（アカウント作成自体は継続）:', err);
    } finally {
      setIsCreating(false);
    }

    onSuccess({
      pubkey: generatedKeys.pubkey,
      privkeyHex: generatedKeys.privkeyHex,
      auth: nextAuth,
    });
    resetAndClose();
  };

  return (
    <div
      onClick={resetAndClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-3xl border p-6 shadow-2xl space-y-5 ${
          isDark
            ? 'bg-zinc-900 border-white/10 text-white'
            : 'bg-white border-gray-200 text-gray-900'
        }`}
      >
        {/* モーダルヘッダー */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {step === 'profile' ? (
              <button
                type="button"
                onClick={() => {
                  setStep('intro');
                  setErrorMsg(null);
                }}
                aria-label="戻る"
                className={`p-1.5 rounded-full transition cursor-pointer ${
                  isDark ? 'hover:bg-white/10' : 'hover:bg-gray-100'
                }`}
              >
                <ArrowLeft size={18} />
              </button>
            ) : (
              <span
                className={`w-7 h-7 rounded-lg flex items-center justify-center text-sm font-bold ${
                  isDark ? 'bg-emerald-500/20 text-emerald-300' : 'bg-emerald-100 text-emerald-700'
                }`}
              >
                N
              </span>
            )}
            <h2 className="text-base font-bold">Nostr ログイン</h2>
          </div>

          <button
            type="button"
            onClick={resetAndClose}
            aria-label="閉じる"
            className={`p-1.5 rounded-full opacity-75 hover:opacity-100 transition cursor-pointer ${
              isDark ? 'hover:bg-white/10' : 'hover:bg-gray-100'
            }`}
          >
            <X size={18} />
          </button>
        </div>

        {/* ステップ1：新規登録（添付2枚目風） */}
        {step === 'intro' && (
          <div className="py-3 text-center space-y-6">
            <div className="space-y-2.5">
              <h3 className="text-xl font-bold">新規登録</h3>
              <p
                className={`text-sm leading-relaxed ${
                  isDark ? 'text-zinc-300' : 'text-gray-600'
                }`}
              >
                Nostr にはメールアドレスの登録がありません。かわりに、ここで作る秘密鍵（パスワードのようなもの）でログインします。
              </p>
            </div>

            <button
              type="button"
              onClick={handleGenerateKey}
              className="w-full py-3.5 px-5 rounded-full font-bold text-sm bg-emerald-400 hover:bg-emerald-300 text-zinc-950 flex items-center justify-center gap-2 transition active:scale-[0.99] cursor-pointer"
            >
              <KeyRound size={16} />
              <span>秘密鍵を作る</span>
            </button>
          </div>
        )}

        {/* ステップ2：Nostr のアカウントを作成（添付3枚目風） */}
        {step === 'profile' && (
          <form onSubmit={handleCreateAccount} className="py-2 space-y-5">
            <div className="text-center space-y-2">
              <h3 className="text-xl font-bold">Nostr のアカウントを作成</h3>
              <p
                className={`text-sm leading-relaxed ${
                  isDark ? 'text-zinc-300' : 'text-gray-600'
                }`}
              >
                お好きなユーザー名を決めてください。あとからいつでも変えられます。
              </p>
            </div>

            <div className="space-y-3">
              <div className="relative">
                <input
                  type="text"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder="ユーザー名を入力"
                  autoFocus
                  className={`w-full px-4 py-3 rounded-xl border text-sm focus:outline-none transition ${
                    isDark
                      ? 'bg-zinc-950/70 border-zinc-700 focus:border-emerald-400 text-white placeholder:text-zinc-500'
                      : 'bg-gray-50 border-gray-300 focus:border-emerald-500 text-gray-900 placeholder:text-gray-400'
                  }`}
                />
              </div>

              {generatedKeys && (
                <div
                  className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                    isDark
                      ? 'bg-zinc-950/60 border-white/10 text-zinc-300'
                      : 'bg-gray-50 border-gray-200 text-gray-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold opacity-80">秘密鍵（nsec）</span>
                    <button
                      type="button"
                      onClick={handleCopyNsec}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 hover:underline cursor-pointer"
                    >
                      {copiedNsec ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedNsec ? 'コピーしました' : 'コピー'}</span>
                    </button>
                  </div>
                  <div className="font-mono break-all text-[11px] opacity-80">
                    {generatedKeys.nsec}
                  </div>
                </div>
              )}

              {errorMsg && (
                <p className="text-xs text-rose-400 font-medium">{errorMsg}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isCreating}
              className="w-full py-3.5 px-5 rounded-full font-bold text-sm bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 text-zinc-950 flex items-center justify-center gap-2 transition active:scale-[0.99] cursor-pointer"
            >
              <UserPlus size={16} />
              <span>{isCreating ? '作成中...' : 'アカウントを作成'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
