import { createPortal } from 'react-dom';
import { Repeat2, Quote } from 'lucide-react';

interface RepostChoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDirectRepost: () => void | Promise<void>;
  onQuoteRepost: () => void;
}

export function RepostChoiceModal({
  isOpen,
  onClose,
  onDirectRepost,
  onQuoteRepost,
}: RepostChoiceModalProps) {
  if (!isOpen) return null;

  return createPortal(
    <div
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      style={{ zIndex: 9998 }}
      className="fixed inset-0 bg-black/70 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-slate-900 border border-white/10 p-5 rounded-2xl w-full max-w-xs shadow-2xl text-white space-y-4"
      >
        <h3 className="text-base font-bold text-center">リポストしますか？</h3>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={async (e) => {
              e.stopPropagation();
              onClose();
              await onDirectRepost();
            }}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-green-600 hover:bg-green-500 text-white transition flex items-center justify-center gap-1.5"
          >
            <Repeat2 size={14} strokeWidth={1.8} />
            <span>リポスト</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
              onQuoteRepost();
            }}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white transition flex items-center justify-center gap-1.5"
          >
            <Quote size={14} strokeWidth={1.8} />
            <span>引用</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-gray-300 transition"
          >
            キャンセル
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
