import React, { useState, useEffect } from 'react';
import type { Theme } from '../types/nostr';
import {
  loadMediaCompressionSettings,
  saveMediaCompressionSettings,
  type MediaCompressionSettings,
} from '../lib/mediaCompression';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLogout: () => void;
  relays: string[];
  theme: Theme;
  setTheme: (theme: Theme) => void;
  compressionSettings?: MediaCompressionSettings;
  onChangeCompressionSettings?: (settings: MediaCompressionSettings) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  onLogout,
  relays,
  theme,
  setTheme,
  compressionSettings,
  onChangeCompressionSettings,
}) => {
  const [localCompression, setLocalCompression] = useState<MediaCompressionSettings>(() =>
    compressionSettings ?? loadMediaCompressionSettings()
  );

  useEffect(() => {
    if (compressionSettings) {
      setLocalCompression(compressionSettings);
    } else if (isOpen) {
      setLocalCompression(loadMediaCompressionSettings());
    }
  }, [compressionSettings, isOpen]);

  if (!isOpen) return null;

  const isDark = theme === 'dark';
  const currentCompression = compressionSettings ?? localCompression;

  const updateCompression = (partial: Partial<MediaCompressionSettings>) => {
    const next = { ...currentCompression, ...partial };
    setLocalCompression(next);
    saveMediaCompressionSettings(next);
    onChangeCompressionSettings?.(next);
  };

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 max-w-md w-full shadow-xl text-gray-900 dark:text-gray-100 space-y-6">
        <div className="flex justify-between items-center border-b border-gray-200 dark:border-gray-700 pb-3">
          <h2 className="text-xl font-bold">⚙️ 設定</h2>
          <button
            onClick={onClose}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
              isDark
                ? 'bg-gray-700 hover:bg-gray-600 text-white'
                : 'bg-gray-200 hover:bg-gray-300 text-gray-800'
            }`}
          >
            閉じる
          </button>
        </div>

        {/* テーマ切り替えセクション */}
        <div className="space-y-3">
          <h3 className="font-semibold text-sm text-gray-500 dark:text-gray-400">テーマ設定</h3>
          <button
            onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
            className="w-full py-2.5 px-4 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50 hover:bg-gray-100 dark:hover:bg-gray-700 text-xs font-bold flex items-center justify-between transition"
          >
            <span>表示モード</span>
            <span>{theme === 'light' ? '☀️ Light' : '🌙 Dark'}</span>
          </button>
        </div>

        {/* 画像・動画の圧縮設定 */}
        <div className="space-y-3">
          <h3 className="font-semibold text-sm text-gray-500 dark:text-gray-400">
            画像・動画の圧縮設定
          </h3>
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50 divide-y divide-gray-200 dark:divide-gray-700">
            <button
              type="button"
              onClick={() =>
                updateCompression({ compressImage: !currentCompression.compressImage })
              }
              className="w-full py-2.5 px-4 hover:bg-gray-100 dark:hover:bg-gray-700/80 text-xs flex items-center justify-between transition rounded-t-xl text-left"
            >
              <div>
                <div className="font-bold">画像圧縮</div>
                <div className="text-[11px] text-gray-500 dark:text-gray-400">
                  {currentCompression.compressImage
                    ? '圧縮あり（短い辺 1024px）'
                    : '圧縮なし（オリジナルサイズ）'}
                </div>
              </div>
              <span className="font-bold">
                {currentCompression.compressImage ? '✅ あり' : '⬜ なし'}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                updateCompression({ compressVideo: !currentCompression.compressVideo })
              }
              className="w-full py-2.5 px-4 hover:bg-gray-100 dark:hover:bg-gray-700/80 text-xs flex items-center justify-between transition rounded-b-xl text-left"
            >
              <div>
                <div className="font-bold">動画圧縮</div>
                <div className="text-[11px] text-gray-500 dark:text-gray-400">
                  {currentCompression.compressVideo
                    ? '圧縮あり（長い辺 640px）'
                    : '圧縮なし（オリジナルサイズ）'}
                </div>
              </div>
              <span className="font-bold">
                {currentCompression.compressVideo ? '✅ あり' : '⬜ なし'}
              </span>
            </button>
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="font-semibold text-sm text-gray-500 dark:text-gray-400">接続中リレー</h3>
          <div className="bg-gray-100 dark:bg-gray-700/50 p-3 rounded-xl space-y-2">
            {relays.map((relay) => (
              <div key={relay} className="text-xs font-mono text-gray-700 dark:text-gray-300 truncate">
                - {relay}
              </div>
            ))}
          </div>
        </div>

        <div className="border-t border-gray-200 dark:border-gray-700 pt-4">
          <button
            onClick={() => {
              onLogout();
              onClose();
            }}
            className="w-full py-2 bg-red-500/10 text-red-600 border border-red-200 dark:border-red-800/40 rounded-xl font-medium hover:bg-red-500 hover:text-white transition"
          >
            ログアウト
          </button>
        </div>
      </div>
    </div>
  );
};
