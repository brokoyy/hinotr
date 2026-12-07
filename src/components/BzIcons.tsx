import React from 'react';

interface BzIconProps {
  size?: number;
  className?: string;
}

/**
 * レスポール風エレキギター（一番上へ戻るボタン用）
 */
export function BzGuitarIcon({ size = 24, className = '' }: BzIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* ヘッドストック & ネック */}
      <path
        d="M17.8 2.4L21.6 6.2L19.9 7.9L18.6 6.6L13.1 12.1L11.9 10.9L17.4 5.4L16.1 4.1L17.8 2.4Z"
        fill="currentColor"
      />
      {/* レスポール風シングルカッタウェイボディ */}
      <path
        d="M11.6 9.6C10.5 8.8 9.0 9.0 8.1 9.9C7.4 10.6 7.3 11.4 6.6 11.6C5.6 11.9 4.4 12.3 3.5 13.2C1.7 15.0 1.8 18.0 3.8 20.0C5.8 22.0 8.8 22.1 10.6 20.3C11.5 19.4 11.9 18.2 12.2 17.2C12.4 16.5 13.2 16.4 13.9 15.7C14.6 15.0 14.8 14.0 14.4 13.2C14.1 12.6 13.3 12.8 12.9 12.4L11.6 11.1C11.2 10.7 12.2 10.1 11.6 9.6Z"
        fill="currentColor"
      />
      {/* ハムバッカーピックアップ（2基） */}
      <rect
        x="8.7"
        y="12.1"
        width="3.2"
        height="1.5"
        rx="0.4"
        transform="rotate(45 8.7 12.1)"
        fill="#1E3A8A"
      />
      <rect
        x="6.7"
        y="14.1"
        width="3.2"
        height="1.5"
        rx="0.4"
        transform="rotate(45 6.7 14.1)"
        fill="#1E3A8A"
      />
      {/* ブリッジ */}
      <line
        x1="5.0"
        y1="16.4"
        x2="7.4"
        y2="18.8"
        stroke="#1E3A8A"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * ライブボーカルマイク＆スタンド（新規投稿ボタン用）
 */
export function BzMicIcon({ size = 24, className = '' }: BzIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* マイクグリル（上部球体） */}
      <circle cx="15.8" cy="6.2" r="3.1" fill="currentColor" />
      {/* グリルリング（赤のアクセント） */}
      <line
        x1="13.4"
        y1="4.4"
        x2="17.6"
        y2="8.6"
        stroke="#EF4444"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      {/* マイクグリップ */}
      <path
        d="M13.5 8.5L10.3 11.7"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      {/* マイクホルダー */}
      <path
        d="M9.6 10.6L11.4 12.4"
        stroke="#EF4444"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      {/* 斜めに傾けたマイクスタンドのポール */}
      <line
        x1="10.5"
        y1="11.5"
        x2="5.2"
        y2="20.5"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      {/* スタンドベース */}
      <line
        x1="2.8"
        y1="20.8"
        x2="8.4"
        y2="20.8"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
