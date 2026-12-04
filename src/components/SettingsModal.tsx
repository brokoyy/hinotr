import React, { useState, useEffect, useMemo } from 'react';
import { nip19 } from 'nostr-tools';
import type { Theme } from '../types/nostr';
import {
  HINOTR_CLIENT_NAME,
  HINOTR_CREATOR_PUBKEY_HEX,
  publishHinotrHandlerEvent,
  type StoredAuth,
} from '../lib/nostr';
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
  auth?: StoredAuth | null;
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
  auth,
  compressionSettings,
  onChangeCompressionSettings,
}) => {
  const [localCompression, setLocalCompression] = useState<MediaCompressionSettings>(() =>
    compressionSettings ?? loadMediaCompressionSettings()
  );
  const [confirmNsecLogout, setConfirmNsecLogout] = useState(false);
  const [showNsecValue, setShowNsecValue] = useState(false);
  const [copied, setCopied] = useState(false);

  // NIP-89 (kind: 31990) 発行フォーム用ステート
  const [handlerName, setHandlerName] = useState(HINOTR_CLIENT_NAME);
  const [handlerAbout, setHandlerAbout] = useState('PHANTOM & HINOTORI timeline Nostr web client');
  const [handlerAppUrl, setHandlerAppUrl] = useState(() =>
    typeof window !== 'undefined' ? window.location.origin : ''
  );
  const [handlerPicture, setHandlerPicture] = useState('');
  const [isPublishingHandler, setIsPublishingHandler] = useState(false);
  const [handlerResultMessage, setHandlerResultMessage] = useState<string | null>(null);

  useEffect(() => {
    if (compressionSettings) {
      setLocalCompression(compressionSettings);
    } else if (isOpen) {
      setLocalCompression(loadMediaCompressionSettings());
    }
  }, [compressionSettings, isOpen]);

  useEffect(() => {
    if (!isOpen) {
      setConfirmNsecLogout(false);
      setShowNsecValue(false);
      setCopied(false);
      setHandlerResultMessage(null);
    }
  }, [isOpen]);

  const encodedNsec = useMemo(() => {
    if (auth?.method !== 'nsec' || !auth.privkeyHex) return null;
    try {
      const matched = auth.privkeyHex.match(/.{1,2}/g);
      if (!matched) return null;
      const bytes = new Uint8Array(matched.map((byte) => parseInt(byte, 16)));
      return nip19.nsecEncode(bytes);
    } catch {
      return null;
    }
  }, [auth]);

  if (!isOpen) return null;

  const isDark = theme === 'dark';
  const isNsecLogin = auth?.method === 'nsec';
  const isCreator = auth?.pubkey === HINOTR_CREATOR_PUBKEY_HEX;
  const currentCompression = compressionSettings ?? localCompression;

  const updateCompression = (partial: Partial<MediaCompressionSettings>) => {
    const next = { ...currentCompression, ...partial };
    setLocalCompression(next);
    saveMediaCompressionSettings(next);
    onChangeCompressionSettings?.(next);
  };

  const executeLogout = () => {
    setConfirmNsecLogout(false);
    setShowNsecValue(false);
    setCopied(false);
    onLogout();
    onClose();
  };

  const handleLogoutClick = () => {
    if (isNsecLogin) {
      setConfirmNsecLogout(true);
      return;
    }
    executeLogout();
  };

  const handleCopyNsec = async () => {
    const valueToCopy = encodedNsec || auth?.privkeyHex;
    if (!valueToCopy) return;
    try {
      await navigator.clipboard.writeText(valueToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setShowNsecValue(true);
    }
  };

  const handlePublishHandler = async () => {
    if (!auth || !isCreator || isPublishingHandler) return;

    setIsPublishingHandler(true);
    setHandlerResultMessage(null);
    try {
      const signed = await publishHinotrHandlerEvent(auth, {
        name: handlerName,
        about: handlerAbout,
        appUrl: handlerAppUrl,
        picture: handlerPicture,
        targetRelays: relays,
      });
      setHandlerResultMessage(`✅ 発行完了 (event id: ${signed.id.slice(0, 12)}...)`);
    } catch (e: any) {
      console.error('kind: 31990 発行エラー:', e);
      setHandlerResultMessage(`❌ 発行失敗: ${e?.message || '不明なエラー'}`);
    } finally {
      setIsPublishingHandler(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 max-w-md w-full shadow-xl text-gray-900 dark:text-gray-100 space-y-6 my-auto">
        <div className="flex justify-between items-center border-b border-gray-200 dark:border-gray-700 pb-3">
          <h2 className="text-xl font-bold">⚙️ 設定</h2>
          <button
            type="button"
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
            type="button"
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

        {/* 作成者アカウントでログイン中のみ表示される NIP-89 (kind: 31990) 発行セクション */}
        {isCreator && (
          <div className="space-y-3 rounded-xl border border-blue-400/40 bg-blue-50/60 dark:bg-blue-950/30 p-3.5">
            <h3 className="font-bold text-xs text-blue-700 dark:text-blue-300">
              🛠️ NIP-89 アプリ情報（kind: 31990）発行
            </h3>
            <div className="space-y-2 text-xs">
              <div>
                <label className="block text-[11px] opacity-75 mb-1">アプリ名</label>
                <input
                  type="text"
                  value={handlerName}
                  onChange={(e) => setHandlerName(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] opacity-75 mb-1">説明文（about）</label>
                <input
                  type="text"
                  value={handlerAbout}
                  onChange={(e) => setHandlerAbout(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] opacity-75 mb-1">アプリURL</label>
                <input
                  type="text"
                  value={handlerAppUrl}
                  onChange={(e) => setHandlerAppUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] opacity-75 mb-1">アイコン画像URL（任意）</label>
                <input
                  type="text"
                  value={handlerPicture}
                  onChange={(e) => setHandlerPicture(e.target.value)}
                  placeholder="https://.../icon.png"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs"
                />
              </div>
              <button
                type="button"
                onClick={handlePublishHandler}
                disabled={isPublishingHandler || !handlerName.trim()}
                className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold transition"
              >
                {isPublishingHandler ? 'リレーへ送信中...' : 'kind: 31990 をリレーに発行する'}
              </button>
              {handlerResultMessage && (
                <p className="text-[11px] font-mono break-all pt-1">{handlerResultMessage}</p>
              )}
            </div>
          </div>
        )}

        <div className="space-y-3">
          <h3 className="font-semibold text-sm text-gray-500 dark:text-gray-400">接続中リレー</h3>
          <div className="bg-gray-100 dark:bg-gray-700/50 p-3 rounded-xl space-y-2">
            {relays.map((relay) => (
              <div
                key={relay}
                className="text-xs font-mono text-gray-700 dark:text-gray-300 truncate"
              >
                - {relay}
              </div>
            ))}
          </div>
        </div>

        <div className="border-t border-gray-200 dark:border-gray-700 pt-4 space-y-3">
          {!confirmNsecLogout ? (
            <button
              type="button"
              onClick={handleLogoutClick}
              className="w-full py-2 bg-red-500/10 text-red-600 border border-red-200 dark:border-red-800/40 rounded-xl font-medium hover:bg-red-500 hover:text-white transition"
            >
              ログアウト
            </button>
          ) : (
            <div className="rounded-xl border border-amber-400/60 bg-amber-50 dark:bg-amber-950/50 p-3.5 space-y-3 text-xs">
              <div className="font-bold text-amber-800 dark:text-amber-300">
                ⚠️ 秘密鍵の回収忘れにご注意ください
              </div>
              <p className="text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                秘密鍵ログイン中のため、ログアウトするとこの端末に保存されている秘密鍵が削除されます。再ログイン用に秘密鍵を控えているか必ずご確認ください。
              </p>

              {(encodedNsec || auth?.privkeyHex) && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNsecValue((prev) => !prev)}
                      className="underline text-amber-800 dark:text-amber-300 font-semibold"
                    >
                      {showNsecValue ? '秘密鍵を隠す' : '秘密鍵を表示する'}
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyNsec}
                      className="px-2.5 py-1 rounded-lg bg-amber-200/80 dark:bg-amber-800/70 text-amber-950 dark:text-amber-100 font-semibold hover:opacity-90 transition"
                    >
                      {copied ? 'コピーしました' : '秘密鍵をコピー'}
                    </button>
                  </div>
                  {showNsecValue && (
                    <div className="p-2 rounded-lg bg-black/10 dark:bg-black/40 font-mono text-[11px] break-all select-all">
                      {encodedNsec || auth?.privkeyHex}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmNsecLogout(false);
                    setShowNsecValue(false);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-200 font-semibold"
                >
                  やめる
                </button>
                <button
                  type="button"
                  onClick={executeLogout}
                  className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold transition"
                >
                  秘密鍵を削除してログアウト
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
