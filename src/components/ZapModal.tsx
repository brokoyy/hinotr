import React, { useState, useEffect } from 'react';
import { Zap, X, Loader2 } from 'lucide-react';
import { PRESET_ZAP_AMOUNTS, sendZap } from '../lib/zap';
import type { StoredAuth } from '../lib/nostr';
import type { Event as NostrEvent } from 'nostr-tools';

interface ZapModalProps {
  isOpen: boolean;
  onClose: () => void;
  recipientPubkey: string;
  recipientName: string;
  recipientLud16?: string;
  targetEvent?: NostrEvent | null;
  auth?: StoredAuth | null;
  isDark?: boolean;
  onSuccess?: (amountSats: number, comment?: string) => void;
}

export const ZapModal: React.FC<ZapModalProps> = ({
  isOpen,
  onClose,
  recipientPubkey,
  recipientName,
  recipientLud16,
  targetEvent,
  auth,
  isDark = true,
  onSuccess,
}) => {
  const [selectedPreset, setSelectedPreset] = useState<number | null>(178);
  const [customAmount, setCustomAmount] = useState<string>('178');
  const [comment, setComment] = useState<string>('');
  const [isSending, setIsSending] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedPreset(178);
      setCustomAmount('178');
      setComment('');
      setErrorMsg(null);
      setStatusMsg(null);
    }
  }, [isOpen, recipientPubkey]);

  if (!isOpen) return null;

  const effectiveAmount = Number(customAmount);
  const hasLud16 = Boolean(recipientLud16 && recipientLud16.trim());

  const handleSelectPreset = (val: number) => {
    setSelectedPreset(val);
    setCustomAmount(String(val));
    setErrorMsg(null);
  };

  const handleCustomChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setCustomAmount(raw);
    const num = Number(raw);
    if ((PRESET_ZAP_AMOUNTS as readonly number[]).includes(num)) {
      setSelectedPreset(num);
    } else {
      setSelectedPreset(null);
    }
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSending) return;

    setErrorMsg(null);
    setStatusMsg(null);

    if (!hasLud16 || !recipientLud16) {
      setErrorMsg('このユーザーのプロフィールに Lightning アドレス（lud16）が設定されていません。');
      return;
    }

    if (!Number.isFinite(effectiveAmount) || effectiveAmount <= 0) {
      setErrorMsg('1以上の Zap 額（sats）を入力してください。');
      return;
    }

    const trimmedComment = comment.trim() || undefined;

    setIsSending(true);
    try {
      const result = await sendZap({
        amountSats: effectiveAmount,
        comment,
        recipientPubkey,
        recipientLud16,
        targetEvent,
        auth,
      });

      onSuccess?.(effectiveAmount, trimmedComment);

      if (result.paidViaWebLn) {
        setStatusMsg(`${effectiveAmount.toLocaleString()} sats の Zap を送信しました！`);
        setTimeout(() => {
          onClose();
        }, 900);
      } else {
        setStatusMsg('ウォレットアプリを起動しました。インボイスを確認して支払ってください。');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Zap の送信に失敗しました。');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-0 bg-black/70 backdrop-blur-xs z-50 flex items-center justify-center p-4"
    >
      <div
        className={`w-full max-w-sm rounded-2xl p-5 border shadow-2xl space-y-4 ${
          isDark
            ? 'bg-slate-900 border-white/10 text-white'
            : 'bg-white border-orange-200 text-slate-900'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-700/40 pb-3">
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-full bg-amber-400/15 text-amber-400">
              <Zap size={16} strokeWidth={2.2} />
            </span>
            <div>
              <h3 className="text-sm font-bold">Zap を送る</h3>
              <p className="text-[11px] opacity-65 truncate max-w-[200px]">{recipientName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="p-1.5 rounded-lg opacity-70 hover:opacity-100 transition"
          >
            <X size={16} />
          </button>
        </div>

        <div className="text-[11px] font-mono opacity-65 truncate">
          LN: {hasLud16 ? recipientLud16 : '未設定'}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* プリセット6種類 */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold opacity-80">
              金額を選択（sats）
            </label>
            <div className="grid grid-cols-3 gap-2">
              {PRESET_ZAP_AMOUNTS.map((amt) => {
                const isActive = selectedPreset === amt && Number(customAmount) === amt;
                return (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => handleSelectPreset(amt)}
                    className={`py-2 px-2.5 rounded-xl text-xs font-mono font-bold border transition flex items-center justify-center gap-1 ${
                      isActive
                        ? 'bg-amber-400 text-slate-950 border-amber-300 shadow'
                        : isDark
                          ? 'bg-slate-800/90 hover:bg-slate-700 border-white/10 text-slate-100'
                          : 'bg-orange-50 hover:bg-orange-100 border-orange-200 text-slate-800'
                    }`}
                  >
                    <Zap size={12} strokeWidth={2.2} className="flex-shrink-0" />
                    <span>{amt.toLocaleString()}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 手動入力 */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold opacity-80">
              手動入力（sats）
            </label>
            <input
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              value={customAmount}
              onChange={handleCustomChange}
              placeholder="任意の sats を入力"
              className={`w-full px-3 py-2 rounded-xl border text-sm font-mono focus:outline-none focus:border-amber-400 ${
                isDark
                  ? 'bg-slate-800 border-white/15 text-white'
                  : 'bg-orange-50/50 border-orange-200 text-slate-900'
              }`}
            />
          </div>

          {/* コメント（任意） */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold opacity-80">
              メッセージ（任意）
            </label>
            <input
              type="text"
              maxLength={140}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="応援コメントなど..."
              className={`w-full px-3 py-2 rounded-xl border text-xs focus:outline-none focus:border-amber-400 ${
                isDark
                  ? 'bg-slate-800 border-white/15 text-white'
                  : 'bg-orange-50/50 border-orange-200 text-slate-900'
              }`}
            />
          </div>

          {errorMsg && (
            <p className="text-xs text-red-400 font-medium break-words">{errorMsg}</p>
          )}
          {statusMsg && (
            <p className="text-xs text-emerald-400 font-medium break-words">{statusMsg}</p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={isSending}
              className="px-4 py-2 rounded-xl text-xs font-bold opacity-75 hover:opacity-100 transition"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={isSending || !hasLud16 || !(effectiveAmount > 0)}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-slate-950 transition flex items-center gap-1.5"
            >
              {isSending ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>準備中...</span>
                </>
              ) : (
                <>
                  <Zap size={14} strokeWidth={2.3} />
                  <span>
                    {effectiveAmount > 0
                      ? `${effectiveAmount.toLocaleString()} sats Zap`
                      : 'Zap を送る'}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
