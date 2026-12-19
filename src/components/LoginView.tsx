import React, { useState } from 'react';
import { ArrowLeft, Fingerprint, KeyRound, ShieldCheck, UserPlus } from 'lucide-react';
import type { Theme } from '../types/nostr';

interface LoginViewProps {
  theme: Theme;
  onLoginNip07: () => void;
  onLoginNosskey: (mode?: 'register' | 'authenticate') => void;
  onOpenPrivateKeyModal: () => void;
  onOpenCreateAccount: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  theme,
  onLoginNip07,
  onLoginNosskey,
  onOpenPrivateKeyModal,
  onOpenCreateAccount,
}) => {
  const [showLoginMethods, setShowLoginMethods] = useState(false);
  const isDark = theme === 'dark';

  const loginButtonClass = isDark
    ? 'bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/30'
    : 'bg-[#E3F8FE] hover:bg-[#CFF0FA] text-sky-950 border border-sky-200/90';

  const createAccountButtonClass = isDark
    ? 'bg-orange-400/20 hover:bg-orange-400/30 text-orange-200 border border-orange-300/30'
    : 'bg-[#FEE9D6] hover:bg-[#FDD8B5] text-orange-950 border border-orange-200/90';

  const secondaryButtonClass = isDark
    ? 'bg-slate-800/80 hover:bg-slate-700/80 text-slate-100 border-white/15'
    : 'bg-white/90 hover:bg-slate-50 text-slate-800 border-slate-200 shadow-2xs';

  return (
    <div className="flex-1 flex flex-col justify-between px-6 pt-6 pb-6 text-center">
      {/* 上部案内＆アクションボタン群 */}
      <div className="flex-1 flex flex-col items-center justify-center gap-5 min-h-[220px]">
        <p className="text-sm leading-relaxed opacity-85 max-w-xs">
          NIP-07 拡張機能、パスキー（Nosskey）、
          <br />
          または秘密鍵でログインすると
          <br />
          タイムラインが表示されます。
        </p>

        {!showLoginMethods ? (
          <div className="w-full max-w-xs flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={() => setShowLoginMethods(true)}
              className={`w-56 py-3 px-6 rounded-full text-sm font-bold shadow-xs transition active:scale-95 cursor-pointer ${loginButtonClass}`}
            >
              ログイン
            </button>

            <button
              type="button"
              onClick={onOpenCreateAccount}
              className={`w-56 py-3 px-6 rounded-full text-sm font-bold shadow-xs transition active:scale-95 cursor-pointer ${createAccountButtonClass}`}
            >
              新しく始める
            </button>
          </div>
        ) : (
          <div className="w-full max-w-xs flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={onLoginNip07}
              className={`w-60 py-3 px-5 rounded-full text-sm font-bold shadow-xs flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer ${loginButtonClass}`}
            >
              <ShieldCheck size={16} />
              <span>NIP-07 でログイン</span>
            </button>

            <button
              type="button"
              onClick={() => onLoginNosskey('authenticate')}
              className={`w-60 py-3 px-5 rounded-full text-sm font-bold border flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer ${secondaryButtonClass}`}
            >
              <Fingerprint size={16} />
              <span>Nosskey でログイン</span>
            </button>

            <button
              type="button"
              onClick={() => onLoginNosskey('register')}
              className={`w-60 py-2.5 px-5 rounded-full text-xs font-bold border flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer ${createAccountButtonClass}`}
            >
              <UserPlus size={14} />
              <span>Nosskeyで新規アカウントを作成</span>
            </button>

            <button
              type="button"
              onClick={onOpenPrivateKeyModal}
              className={`w-60 py-3 px-5 rounded-full text-sm font-bold border flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer ${secondaryButtonClass}`}
            >
              <KeyRound size={16} />
              <span>秘密鍵でログイン</span>
            </button>

            <button
              type="button"
              onClick={() => setShowLoginMethods(false)}
              className="mt-1 inline-flex items-center gap-1 text-xs opacity-70 hover:opacity-100 transition cursor-pointer"
            >
              <ArrowLeft size={13} />
              <span>戻る</span>
            </button>
          </div>
        )}
      </div>

      {/* 下寄り中央：Illumination.png とクライアント説明文 */}
      <div className="pt-4 flex flex-col items-center justify-end gap-2.5">
        <img
          src="/Illumination.png"
          alt="hinotr"
          className="w-32 sm:w-36 h-auto object-contain select-none pointer-events-none drop-shadow-md"
        />
        <p className="text-xs sm:text-sm font-medium tracking-wide opacity-80">
          A Nostr client by B&apos;z fans, for B&apos;z fans.
        </p>
      </div>
    </div>
  );
};
