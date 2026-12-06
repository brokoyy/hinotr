import { useEffect, useRef } from 'react';

/**
 * isOpen が true の間、ブラウザ履歴に1ステップ積み、
 * 端末の「戻る」操作（popstate）で onClose を呼ぶフック
 */
export function useBackButton(isOpen: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const closedByUiRef = useRef(false);
  const pushedRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      pushedRef.current = false;
      closedByUiRef.current = false;
      return;
    }

    closedByUiRef.current = false;
    try {
      window.history.pushState({ hinotrModal: true, ts: Date.now() }, '');
      pushedRef.current = true;
    } catch {
      pushedRef.current = false;
    }

    const handlePopState = () => {
      if (closedByUiRef.current) {
        closedByUiRef.current = false;
        return;
      }
      pushedRef.current = false;
      onCloseRef.current();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [isOpen]);

  // 画面内の「←」や「閉じる」ボタンから閉じたときに呼ぶヘルパー
  const closeFromUi = () => {
    if (pushedRef.current) {
      closedByUiRef.current = true;
      pushedRef.current = false;
      onCloseRef.current();
      window.history.back();
    } else {
      onCloseRef.current();
    }
  };

  return { closeFromUi };
}
