import { useState, type FormEvent } from 'react';
import { parsePrivateKeyInput } from '../lib/nostr';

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

  if (!isOpen) return null;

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
          <h2 className="text-base font-bold">秘密鍵でログイン</h2>
          <button
            type="button"
            onClick={handleClose}
            className="text-xs opacity-70 hover:opacity-100"
          >
            閉じる
          </button>
        </div>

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
              className="w-full rounded-lg bg-slate-800 border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-400"
            />
          </div>

          {errorMsg && <p className="text-xs text-red-400">{errorMsg}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={handleClose}
              className="px-3.5 py-2 rounded-lg text-xs bg-slate-800 hover:bg-slate-700"
            >
              キャンセル
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white"
            >
              端末に保存してログイン
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
