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
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* ペグ（3連×2） */}
      <g fill="currentColor" opacity="0.9">
        <circle cx="25.2" cy="3.6" r="1.15" />
        <circle cx="27.3" cy="5.7" r="1.15" />
        <circle cx="29.4" cy="7.8" r="1.15" />
        <circle cx="28.2" cy="2.6" r="1.15" />
        <circle cx="30.3" cy="4.7" r="1.15" />
        <circle cx="32.4" cy="6.8" r="1.15" />
      </g>

      {/* ヘッドストック & ネック */}
      <path
        d="M26.6 3.2L32.8 9.4L30.4 11.8L28.4 9.8L19.4 18.8L17.4 16.8L26.4 7.8L24.2 5.6L26.6 3.2Z"
        fill="currentColor"
      />

      {/* フレットライン（ネック上） */}
      <g stroke="#2563EB" strokeWidth="0.9" opacity="0.7">
        <line x1="25.1" y1="9.1" x2="27.1" y2="11.1" />
        <line x1="22.8" y1="11.4" x2="24.8" y2="13.4" />
        <line x1="20.5" y1="13.7" x2="22.5" y2="15.7" />
      </g>

      {/* レスポール風シングルカッタウェイボディ */}
      <path
        d="M17.2 14.8C15.5 13.5 13.1 13.8 11.7 15.2C10.7 16.2 10.6 17.5 9.5 17.9C7.9 18.4 6.1 19.0 4.8 20.3C2.1 23.0 2.2 27.6 5.2 30.6C8.2 33.6 12.8 33.7 15.5 31.0C16.8 29.7 17.5 27.9 18.0 26.3C18.3 25.2 19.5 25.0 20.6 23.9C21.7 22.8 22.0 21.3 21.4 20.1C20.9 19.2 19.7 19.5 19.1 18.9L17.1 16.9C16.5 16.3 18.1 15.5 17.2 14.8Z"
        fill="currentColor"
      />

      {/* ボディ外周のバインディング風ハイライト */}
      <path
        d="M16.6 15.8C15.3 14.8 13.4 15.0 12.3 16.1C11.5 16.9 11.4 18.0 10.3 18.5C8.8 19.1 7.0 19.6 5.7 20.9C3.4 23.2 3.5 27.2 6.0 29.7C8.5 32.2 12.5 32.3 14.8 30.0"
        stroke="#93C5FD"
        strokeWidth="0.9"
        strokeLinecap="round"
        opacity="0.65"
      />

      {/* フロント・リア ハムバッカーピックアップ */}
      <rect
        x="13.2"
        y="18.3"
        width="5.1"
        height="2.4"
        rx="0.6"
        transform="rotate(45 13.2 18.3)"
        fill="#1E3A8A"
      />
      <rect
        x="10.2"
        y="21.3"
        width="5.1"
        height="2.4"
        rx="0.6"
        transform="rotate(45 10.2 21.3)"
        fill="#1E3A8A"
      />

      {/* ピックアップポールピース */}
      <g fill="#DBEAFE" opacity="0.85">
        <circle cx="13.6" cy="19.5" r="0.45" />
        <circle cx="12.7" cy="20.4" r="0.45" />
        <circle cx="11.8" cy="21.3" r="0.45" />
        <circle cx="10.6" cy="22.5" r="0.45" />
        <circle cx="9.7" cy="23.4" r="0.45" />
        <circle cx="8.8" cy="24.3" r="0.45" />
      </g>

      {/* ブリッジ & テールピース */}
      <line
        x1="7.4"
        y1="25.2"
        x2="11.1"
        y2="28.9"
        stroke="#1E3A8A"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <line
        x1="5.4"
        y1="27.2"
        x2="9.1"
        y2="30.9"
        stroke="#1E3A8A"
        strokeWidth="1.8"
        strokeLinecap="round"
      />

      {/* コントロールノブ（4つ） */}
      <g fill="#1E3A8A">
        <circle cx="11.9" cy="29.4" r="1.05" />
        <circle cx="14.1" cy="28.5" r="1.05" />
        <circle cx="13.4" cy="26.4" r="1.05" />
        <circle cx="15.5" cy="25.5" r="1.05" />
      </g>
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
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* マイクグリル（上部球体） */}
      <circle cx="24.2" cy="9.2" r="4.8" fill="currentColor" />

      {/* グリルメッシュのライン */}
      <g stroke="#1E3A8A" strokeWidth="1.05" strokeLinecap="round" opacity="0.75">
        <path d="M20.4 7.3C22.4 7.8 25.6 11.0 26.1 13.0" />
        <path d="M21.8 5.4C24.2 6.4 27.4 9.6 28.4 12.0" />
        <path d="M20.0 9.6C21.6 11.2 24.2 13.8 25.8 15.4" />
      </g>

      {/* グリルリング（赤のアクセント） */}
      <line
        x1="20.5"
        y1="6.3"
        x2="27.1"
        y2="12.9"
        stroke="#EF4444"
        strokeWidth="1.8"
        strokeLinecap="round"
      />

      {/* マイクグリップ */}
      <line
        x1="20.7"
        y1="12.7"
        x2="15.6"
        y2="17.8"
        stroke="currentColor"
        strokeWidth="3.8"
        strokeLinecap="round"
      />

      {/* グリップのハイライト */}
      <line
        x1="19.9"
        y1="12.2"
        x2="15.3"
        y2="16.8"
        stroke="#93C5FD"
        strokeWidth="1.0"
        strokeLinecap="round"
        opacity="0.7"
      />

      {/* マイクホルダー（クリップ部） */}
      <path
        d="M14.3 15.9L17.5 19.1"
        stroke="#EF4444"
        strokeWidth="2.8"
        strokeLinecap="round"
      />

      {/* 斜めに傾けたマイクスタンドのポール */}
      <line
        x1="15.9"
        y1="17.5"
        x2="7.8"
        y2="31.2"
        stroke="currentColor"
        strokeWidth="2.9"
        strokeLinecap="round"
      />

      {/* スタンドジョイント */}
      <circle cx="7.8" cy="31.2" r="1.6" fill="#EF4444" />

      {/* スタンドベース */}
      <line
        x1="4.2"
        y1="31.6"
        x2="12.6"
        y2="31.6"
        stroke="currentColor"
        strokeWidth="3.1"
        strokeLinecap="round"
      />
    </svg>
  );
}
