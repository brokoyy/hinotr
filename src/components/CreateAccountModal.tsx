import React, { useState } from 'react';
import { generateSecretKey, getPublicKey } from 'nostr-tools';
import { ArrowLeft, KeyRound, UserPlus, X } from 'lucide-react';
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
  } | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const isDark = theme === 'dark';

  const primaryOrangeButtonClass = isDark
    ? 'bg-orange-400/20 hover:bg-orange-400/30 text-orange-200 border border-orange-300/30'
    : 'bg-[#FEE9D6] hover:bg-[#FDD8B5] text-orange-950 border border-orange-200/90 shadow-xs';

  const resetAndClose = () => {
    setStep('intro');
    setUsername('');
    setGeneratedKeys(null);
    setIsCreating(false);
    setErrorMsg(null);
    onClose();
  };

  const handleGenerateKey = () => {
    setErrorMsg(null);
    const skBytes = generateSecretKey();
    const privkeyHex = bytesToHex(skBytes);
    const pubkey = getPublicKey(skBytes);
    setGeneratedKeys({ privkeyHex, pubkey });
    setStep('profile');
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
                  isDark
                    ? 'bg-orange-400/20 text-orange-200'
                    : 'bg-[#FEE9D6] text-orange-950 border border-orange-200/80'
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

        {/* ステップ1：新規登録 */}
        {step === 'intro' && (
          <div className="py-3 text-center space-y-6">
            <div className="space-y-2.5">
              <h3 className="text-xl font-bold">新規登録</h3>
              <p
                className={`text-sm leading-relaxed ${
                  isDark ? 'text-zinc-300' : 'text-gray-600'
                }`}
              >
                Nostr にはメールアドレスの登録がありません。
                <br />
                ここで秘密鍵(ログインキー)を作成します。
                <br />
                秘密鍵はログアウト時にコピー・保管しておきましょう。
              </p>
            </div>

            <button
              type="button"
              onClick={handleGenerateKey}
              className={`w-full py-3.5 px-5 rounded-full font-bold text-sm flex items-center justify-center gap-2 transition active:scale-[0.99] cursor-pointer ${primaryOrangeButtonClass}`}
            >
              <KeyRound size={16} />
              <span>秘密鍵を作る</span>
            </button>
          </div>
        )}

        {/* ステップ2：Nostr のアカウントを作成 */}
        {step === 'profile' && (
          <form onSubmit={handleCreateAccount} className="py-2 space-y-5">
            <div className="text-center space-y-2">
              <h3 className="text-xl font-bold">Nostr のアカウントを作成</h3>
              <p
                className={`text-sm leading-relaxed ${
                  isDark ? 'text-zinc-300' : 'text-gray-600'
                }`}
              >
                好きなユーザー名を決めてください。
                <br />
                あとからいつでも変更できます。
              </p>
            </div>

            <div className="space-y-2">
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
                    ? 'bg-zinc-950/70 border-zinc-700 focus:border-orange-300 text-white placeholder:text-zinc-500'
                    : 'bg-gray-50 border-gray-300 focus:border-orange-300 text-gray-900 placeholder:text-gray-400'
                }`}
              />

              {errorMsg && (
                <p className="text-xs text-rose-400 font-medium">{errorMsg}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isCreating}
              className={`w-full py-3.5 px-5 rounded-full font-bold text-sm disabled:opacity-50 flex items-center justify-center gap-2 transition active:scale-[0.99] cursor-pointer ${primaryOrangeButtonClass}`}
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
