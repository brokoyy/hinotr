import { useState, type FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import { parsePrivateKeyInput, loginWithNip07 } from '../lib/nostr';

interface PrivateKeyLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (payload: { pubkey: string; privkeyHex: string }) => void;
}

export function PrivateKeyLoginModal({
  isOpen,
  onClose,
  onSuccess,
}: PrivateKeyLoginModalProps) {
  const [keyInput, setKeyInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isNip07Loading, setIsNip07Loading] = useState(false);

  if (!isOpen) return null;

  const handleNip07Login = async () => {
    if (isNip07Loading) return;
    setIsNip07Loading(true);
    setErrorMsg(null);
    try {
      const key = await loginWithNip07();
      if (!key) {
        setErrorMsg('NIP-07 拡張機能が見つからないか、ログインがキャンセルされました。');
        return;
      }
      setKeyInput('');
      onSuccess({ pubkey: key, privkeyHex: '' });
      onClose();
    } catch (err) {
      console.error('NIP-07 ログイン失敗:', err);
      setErrorMsg('NIP-07 ログインに失敗しました。');
    } finally {
      setIsNip07Loading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parsePrivateKeyInput(keyInput);
    if (!parsed) {
      setErrorMsg('nsec1... または 64文字の16進数秘密鍵を入力してください。');
      return;
    }

    setKeyInput('');
    setErrorMsg(null);
    onSuccess(parsed);
    onClose();
  };

  const handleClose = () => {
    setKeyInput('');
    setErrorMsg(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-slate-900 text-white border border-white/15 p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">ログイン</h2>
          <button
            type="button"
            onClick={handleClose}
            className="text-xs opacity-70 hover:opacity-100 cursor-pointer"
          >
            閉じる
          </button>
        </div>

        {/* NIP-07 ログイン導線 */}
        <div className="space-y-2 pb-3 border-b border-white/10">
          <button
            type="button"
            onClick={handleNip07Login}
            disabled={isNip07Loading}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/30 flex items-center justify-center gap-2 transition disabled:opacity-50 cursor-pointer"
          >
            <ShieldCheck size={15} />
            <span>{isNip07Loading ? 'NIP-07 確認中...' : 'NIP-07 拡張機能でログイン'}</span>
          </button>
          <p className="text-[11px] opacity-65 leading-relaxed">
            Alby や nos2x などのブラウザ拡張機能をお使いの方はこちら（秘密鍵はアプリに保存されません）。
          </p>
        </div>

        {/* 秘密鍵ログインフォーム */}
        <p className="text-xs opacity-80 leading-relaxed">
          秘密鍵はこの端末のブラウザ（localStorage）に保存されます。外部サーバーへ送信は行いませんが、共有端末や信頼できない環境での利用は避けてください。
        </p>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold mb-1">
              秘密鍵（nsec1... / 64桁 hex）
            </label>
            <input
              type="password"
              value={keyInput}
              onChange={(e) => {
                setKeyInput(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="nsec1..."
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-lg bg-slate-800 border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-sky-300"
            />
          </div>

          {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={handleClose}
              className="px-3.5 py-2 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
            >
              キャンセル
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg text-xs font-bold bg-sky-500/25 hover:bg-sky-500/35 text-sky-100 border border-sky-400/30 transition cursor-pointer"
            >
              端末に保存してログイン
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
