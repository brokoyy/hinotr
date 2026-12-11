import React, { useState } from 'react';
import { ArrowLeft, KeyRound, ShieldCheck } from 'lucide-react';
import type { Theme } from '../types/nostr';

interface LoginViewProps {
  theme: Theme;
  onLoginNip07: () => void;
  onOpenPrivateKeyModal: () => void;
  onOpenCreateAccount: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  theme,
  onLoginNip07,
  onOpenPrivateKeyModal,
  onOpenCreateAccount,
}) => {
  const [showLoginMethods, setShowLoginMethods] = useState(false);
  const isDark = theme === 'dark';

  return (
    <div className="flex-1 flex flex-col justify-between px-6 pt-6 pb-6 text-center">
      {/* 上部案内＆アクションボタン群 */}
      <div className="flex-1 flex flex-col items-center justify-center gap-5 min-h-[220px]">
        <p className="text-sm leading-relaxed opacity-85 max-w-xs">
          NIP-07 拡張機能または秘密鍵でログインすると
          <br />
          タイムラインが表示されます。
        </p>

        {!showLoginMethods ? (
          <div className="w-full max-w-xs flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={() => setShowLoginMethods(true)}
              className="w-56 py-3 px-6 rounded-full text-sm font-bold bg-blue-600 hover:bg-blue-500 text-white shadow-md transition active:scale-95 cursor-pointer"
            >
              ログイン
            </button>

            <button
              type="button"
              onClick={onOpenCreateAccount}
              className="w-56 py-3 px-6 rounded-full text-sm font-bold bg-orange-500 hover:bg-orange-400 text-white shadow-md transition active:scale-95 cursor-pointer"
            >
              新しく始める
            </button>
          </div>
        ) : (
          <div className="w-full max-w-xs flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={onLoginNip07}
              className="w-60 py-3 px-5 rounded-full text-sm font-bold bg-blue-600 hover:bg-blue-500 text-white shadow-md flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer"
            >
              <ShieldCheck size={16} />
              <span>NIP-07 でログイン</span>
            </button>

            <button
              type="button"
              onClick={onOpenPrivateKeyModal}
              className={`w-60 py-3 px-5 rounded-full text-sm font-bold border flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer ${
                isDark
                  ? 'bg-slate-800 hover:bg-slate-700 text-white border-white/15'
                  : 'bg-white hover:bg-gray-50 text-slate-900 border-gray-300 shadow-xs'
              }`}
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
