import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useBackButton } from '../hooks/useBackButton';

interface ImageLightboxModalProps {
  imageUrl: string | null;
  alt?: string;
  onClose: () => void;
}

const SWIPE_CLOSE_THRESHOLD = 120;

export const ImageLightboxModal: React.FC<ImageLightboxModalProps> = ({
  imageUrl,
  alt = '',
  onClose,
}) => {
  const isOpen = Boolean(imageUrl);
  const { closeFromUi } = useBackButton(isOpen, onClose);

  const startYRef = useRef<number | null>(null);
  const [dragY, setDragY] = useState(0);

  useEffect(() => {
    if (!isOpen) {
      setDragY(0);
      return;
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeFromUi();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, closeFromUi]);

  if (!imageUrl) return null;

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      startYRef.current = e.touches[0].clientY;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (startYRef.current === null || e.touches.length !== 1) return;
    const deltaY = e.touches[0].clientY - startYRef.current;
    if (deltaY > 0) {
      setDragY(deltaY);
    }
  };

  const handleTouchEnd = () => {
    if (dragY > SWIPE_CLOSE_THRESHOLD) {
      closeFromUi();
    } else {
      setDragY(0);
    }
    startYRef.current = null;
  };

  const backdropOpacity = Math.max(0.35, 1 - dragY / 360);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="画像の拡大表示"
      onClick={closeFromUi}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      style={{ backgroundColor: `rgba(0, 0, 0, ${0.95 * backdropOpacity})` }}
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 select-none"
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          closeFromUi();
        }}
        aria-label="閉じる"
        title="閉じる"
        className="fixed top-4 right-4 z-10 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition cursor-pointer"
      >
        <X size={20} strokeWidth={2} />
      </button>

      <img
        src={imageUrl}
        alt={alt}
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: `translateY(${dragY}px) scale(${Math.max(0.92, 1 - dragY / 1600)})`,
        }}
        className="max-w-full max-h-full object-contain rounded-lg transition-transform duration-75"
      />
    </div>
  );
};
