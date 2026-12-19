import React, { useState } from 'react';
import { generateSecretKey, getPublicKey } from 'nostr-tools';
import { ArrowLeft, Fingerprint, KeyRound, UserPlus, X } from 'lucide-react';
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
    privkeyHex?: string;
    auth: StoredAuth;
  }) => void;
  onCreatePasskey?: (params: {
    username: string;
    publishProfile: (auth: StoredAuth) => Promise<void>;
  }) => Promise<StoredAuth | null>;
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
  onCreatePasskey,
}) => {
  const [step, setStep] = useState<'intro' | 'profile' | 'passkey'>('intro');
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

  const secondaryPasskeyButtonClass = isDark
    ? 'bg-white/5 hover:bg-white/10 text-zinc-100 border border-white/15'
    : 'bg-gray-100 hover:bg-gray-200 text-gray-900 border border-gray-300';

  const resetAndClose = () => {
    setStep('intro');
    setUsername('');
    setGeneratedKeys(null);
    setIsCreating(false);
    setErrorMsg(null);
    onClose();
  };

  const publishProfile = async (authData: StoredAuth, displayName: string) => {
    try {
      const profileContent = JSON.stringify({
        name: displayName,
        display_name: displayName,
      });

      const kind0Template = {
        kind: 0,
        created_at: Math.floor(Date.now() / 1000),
        tags: [buildClientTag()],
        content: profileContent,
      };

      const signedEvent = await signNostrEvent(kind0Template, authData);
      if (signedEvent) {
        const relays = getTargetRelays();
        if (relays.length > 0) {
          await Promise.allSettled(pool.publish(relays, signedEvent as any));
        }
      }
    } catch (err) {
      console.error('プロフィール公開エラー（アカウント作成自体は継続）:', err);
    }
  };

  const handleGenerateKey = () => {
    setErrorMsg(null);
    const skBytes = generateSecretKey();
    const privkeyHex = bytesToHex(skBytes);
    const pubkey = getPublicKey(skBytes);
    setGeneratedKeys({ privkeyHex, pubkey });
    setStep('profile');
  };

  const handleOpenPasskeyStep = () => {
    setErrorMsg(null);
    setGeneratedKeys(null);
    setStep('passkey');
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
      await publishProfile(nextAuth, trimmedName);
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

  const handleCreatePasskeyAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating) return;

    const trimmedName = username.trim();
    if (!trimmedName) {
      setErrorMsg('ユーザー名を入力してください。');
      return;
    }

    setIsCreating(true);
    setErrorMsg(null);

    try {
      let authData: StoredAuth | null = null;

      if (onCreatePasskey) {
        authData = await onCreatePasskey({
          username: trimmedName,
          publishProfile: (auth) => publishProfile(auth, trimmedName),
        });
      } else {
        const nip07 = (window as any)?.nostr;
        if (!nip07?.getPublicKey) {
          throw new Error(
            'Nosskey連携ハンドラが未設定です。Nosskey / パスキー対応環境をご確認ください。'
          );
        }
        const pubkey = await nip07.getPublicKey();
        if (!pubkey) {
          throw new Error('公開鍵を取得できませんでした。');
        }
        authData = {
          method: 'nip07',
          pubkey,
        } as StoredAuth;
        await publishProfile(authData, trimmedName);
      }

      if (!authData?.pubkey) {
        throw new Error('パスキーでのアカウント作成が完了しませんでした。');
      }

      onSuccess({
        pubkey: authData.pubkey,
        auth: authData,
      });
      resetAndClose();
    } catch (err: any) {
      console.error('Nosskeyアカウント作成エラー:', err);
      setErrorMsg(
        err?.message || 'Nosskeyでの新規アカウント作成に失敗しました。'
      );
    } finally {
      setIsCreating(false);
    }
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
            {step === 'profile' || step === 'passkey' ? (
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
                パスキーを作成してログインすることもできます。
                <br />
                秘密鍵はログアウト時にコピー・保管しておきましょう。
              </p>
            </div>

            <div className="space-y-3">
              <button
                type="button"
                onClick={handleGenerateKey}
                className={`w-full py-3.5 px-5 rounded-full font-bold text-sm flex items-center justify-center gap-2 transition active:scale-[0.99] cursor-pointer ${primaryOrangeButtonClass}`}
              >
                <KeyRound size={16} />
                <span>秘密鍵を作る</span>
              </button>

              <button
                type="button"
                onClick={handleOpenPasskeyStep}
                className={`w-full py-3.5 px-5 rounded-full font-bold text-sm flex items-center justify-center gap-2 transition active:scale-[0.99] cursor-pointer ${secondaryPasskeyButtonClass}`}
              >
                <Fingerprint size={16} />
                <span>Nosskeyで新規アカウントを作成</span>
              </button>
            </div>
          </div>
        )}

        {/* ステップ2：Nostr のアカウントを作成（秘密鍵） */}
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

        {/* ステップ2（パスキー）：Nosskey で新規アカウントを作成 */}
        {step === 'passkey' && (
          <form onSubmit={handleCreatePasskeyAccount} className="py-2 space-y-5">
            <div className="text-center space-y-2">
              <h3 className="text-xl font-bold">パスキーでアカウントを作成</h3>
              <p
                className={`text-sm leading-relaxed ${
                  isDark ? 'text-zinc-300' : 'text-gray-600'
                }`}
              >
                端末のパスキー（Nosskey）を使って作成します。
                <br />
                好きなユーザー名を決めてください。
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
              <Fingerprint size={16} />
              <span>{isCreating ? 'パスキー作成中...' : 'パスキーで作成'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
