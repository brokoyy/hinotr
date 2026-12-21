import React, { useState, useEffect, useMemo } from 'react';
import { nip19 } from 'nostr-tools';
import {
  Settings,
  Sun,
  Moon,
  Check,
  CheckCircle2,
  Square,
  X,
  Wrench,
  AlertTriangle,
  AlertCircle,
  Fingerprint,
  Copy,
  Ticket,
  Globe,
  Lock,
} from 'lucide-react';
import type { Theme } from '../types/nostr';
import type { LiveHistoryVisibility } from '../types/liveHistoryTypes';
import {
  HINOTR_CLIENT_NAME,
  HINOTR_CREATOR_PUBKEY_HEX,
  DEFAULT_HINOTR_PICTURE_URL,
  publishHinotrHandlerEvent,
  loadStoredRelayConfigs,
  saveStoredRelayConfigs,
  publishNip65Relays,
  getDefaultRelayConfigs,
  normalizeRelayUrl,
  parsePrivateKeyInput,
  type RelayConfig,
  type StoredAuth,
} from '../lib/nostr';
import {
  importExistingKeyToNosskey,
  exportCurrentKeyFromNosskey,
} from '../lib/nosskeyAuth';
import {
  loadMediaCompressionSettings,
  saveMediaCompressionSettings,
  type MediaCompressionSettings,
} from '../lib/mediaCompression';
import {
  loadProfilePicturesSetting,
  saveProfilePicturesSetting,
} from '../lib/avatarSettings';
import {
  DEFAULT_LIVE_HISTORY_SETTINGS,
  loadLiveHistorySettings,
  saveLiveHistorySettings,
  loadMyLiveHistory,
} from '../utils/liveHistoryStorage';
import { publishPublicLiveHistory } from '../lib/liveHistoryNostr';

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
  theme,
  setTheme,
  auth,
  compressionSettings,
  onChangeCompressionSettings,
}) => {
  const [localCompression, setLocalCompression] = useState<MediaCompressionSettings>(() =>
    compressionSettings ?? loadMediaCompressionSettings()
  );
  const [loadProfilePictures, setLoadProfilePictures] = useState<boolean>(() =>
    loadProfilePicturesSetting()
  );
  const [liveHistoryVisibility, setLiveHistoryVisibility] = useState<LiveHistoryVisibility>(
    DEFAULT_LIVE_HISTORY_SETTINGS.visibility
  );
  const [isSyncingLiveHistory, setIsSyncingLiveHistory] = useState(false);
  const [liveHistoryStatus, setLiveHistoryStatus] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const [confirmNsecLogout, setConfirmNsecLogout] = useState(false);
  const [showNsecValue, setShowNsecValue] = useState(false);
  const [copied, setCopied] = useState(false);
  const [exportedNosskeyPrivkeyHex, setExportedNosskeyPrivkeyHex] = useState<string | null>(null);
  const [isExportingNosskeyKey, setIsExportingNosskeyKey] = useState(false);
  const [nosskeyExportError, setNosskeyExportError] = useState<string | null>(null);

  // パスキー（Nosskey）作成用ステート
  const [manualKeyInput, setManualKeyInput] = useState('');
  const [isCreatingPasskey, setIsCreatingPasskey] = useState(false);
  const [passkeyResult, setPasskeyResult] = useState<{
    ok: boolean;
    text: string;
    npub?: string;
  } | null>(null);
  const [passkeyCopied, setPasskeyCopied] = useState(false);

  // リレー設定用ステート
  const [relayConfigs, setRelayConfigs] = useState<RelayConfig[]>(() =>
    loadStoredRelayConfigs()
  );
  const [newRelayUrl, setNewRelayUrl] = useState('');
  const [relayError, setRelayError] = useState<string | null>(null);
  const [relayStatusMessage, setRelayStatusMessage] = useState<string | null>(null);
  const [isPublishingRelays, setIsPublishingRelays] = useState(false);

  // NIP-89 (kind: 31990) 発行フォーム用ステート
  const [handlerName, setHandlerName] = useState(HINOTR_CLIENT_NAME);
  const [handlerAbout, setHandlerAbout] = useState("A Nostr client by B'z fans, for B'z fans.");
  const [handlerAppUrl, setHandlerAppUrl] = useState(() =>
    typeof window !== 'undefined' ? window.location.origin : ''
  );
  const [handlerPicture, setHandlerPicture] = useState(DEFAULT_HINOTR_PICTURE_URL);
  const [isPublishingHandler, setIsPublishingHandler] = useState(false);
  const [handlerResult, setHandlerResult] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  useEffect(() => {
    if (compressionSettings) {
      setLocalCompression(compressionSettings);
    } else if (isOpen) {
      setLocalCompression(loadMediaCompressionSettings());
    }
  }, [compressionSettings, isOpen]);

  useEffect(() => {
    if (isOpen) {
      setLoadProfilePictures(loadProfilePicturesSetting());
      setRelayConfigs(loadStoredRelayConfigs());
      setLiveHistoryVisibility(
        auth?.pubkey
          ? loadLiveHistorySettings(auth.pubkey).visibility
          : DEFAULT_LIVE_HISTORY_SETTINGS.visibility
      );
      setLiveHistoryStatus(null);
      setRelayError(null);
      setRelayStatusMessage(null);
    } else {
      setConfirmNsecLogout(false);
      setShowNsecValue(false);
      setCopied(false);
      setExportedNosskeyPrivkeyHex(null);
      setIsExportingNosskeyKey(false);
      setNosskeyExportError(null);
      setManualKeyInput('');
      setPasskeyResult(null);
      setPasskeyCopied(false);
      setHandlerResult(null);
      setNewRelayUrl('');
      setRelayError(null);
      setRelayStatusMessage(null);
      setLiveHistoryStatus(null);
    }
  }, [isOpen, auth?.pubkey]);

  const activePrivkeyHex =
    auth?.method === 'nsec' ? auth.privkeyHex : exportedNosskeyPrivkeyHex;

  const encodedNsec = useMemo(() => {
    if (!activePrivkeyHex) return null;
    try {
      const matched = activePrivkeyHex.match(/.{1,2}/g);
      if (!matched) return null;
      const bytes = new Uint8Array(matched.map((byte) => parseInt(byte, 16)));
      return nip19.nsecEncode(bytes);
    } catch {
      return null;
    }
  }, [activePrivkeyHex]);

  if (!isOpen) return null;

  const isDark = theme === 'dark';
  const isNsecLogin = auth?.method === 'nsec';
  const isNosskeyLogin = auth?.method === 'nosskey';
  const isCreator = auth?.pubkey === HINOTR_CREATOR_PUBKEY_HEX;
  const currentCompression = compressionSettings ?? localCompression;

  const updateCompression = (partial: Partial<MediaCompressionSettings>) => {
    const next = { ...currentCompression, ...partial };
    setLocalCompression(next);
    saveMediaCompressionSettings(next);
    onChangeCompressionSettings?.(next);
  };

  const handleToggleProfilePictures = () => {
    const next = !loadProfilePictures;
    setLoadProfilePictures(next);
    saveProfilePicturesSetting(next);
  };

  const handleChangeLiveHistoryVisibility = async (
    nextVisibility: LiveHistoryVisibility
  ) => {
    if (!auth?.pubkey || isSyncingLiveHistory) return;

    saveLiveHistorySettings(auth.pubkey, { visibility: nextVisibility });
    setLiveHistoryVisibility(nextVisibility);
    setLiveHistoryStatus(null);

    if (nextVisibility === 'private') {
      setLiveHistoryStatus({
        ok: true,
        text: '非公開に設定しました（アプリ上の公開表示を停止）。',
      });
      return;
    }

    setIsSyncingLiveHistory(true);
    try {
      const history = loadMyLiveHistory(auth.pubkey);
      const signed = await publishPublicLiveHistory({
        pubkey: auth.pubkey,
        auth: auth ?? null,
        history,
      });
      setLiveHistoryStatus({
        ok: true,
        text: `公開に設定し、Nostrリレーへ同期しました (${signed.id.slice(0, 10)}...)`,
      });
    } catch (e: any) {
      console.error('MY LIVE-GYM HISTORY 公開同期エラー:', e);
      setLiveHistoryStatus({
        ok: false,
        text:
          e?.message ||
          '公開設定は保存しましたが、Nostrリレーへの同期に失敗しました。',
      });
    } finally {
      setIsSyncingLiveHistory(false);
    }
  };

  // 既存アカウントのパスキー（Nosskey）作成（wrap mode）
  const handleCreatePasskeyForExistingAccount = async () => {
    if (!auth || isCreatingPasskey || isNosskeyLogin) return;

    setIsCreatingPasskey(true);
    setPasskeyResult(null);
    setPasskeyCopied(false);

    try {
      let privkeyHex = auth.method === 'nsec' ? auth.privkeyHex : undefined;

      if (!privkeyHex) {
        const parsed = parsePrivateKeyInput(manualKeyInput);
        if (!parsed) {
          throw new Error(
            'NIP-07 ログイン中のため、秘密鍵（nsec1... または 64桁hex）を入力してください。'
          );
        }
        privkeyHex = parsed.privkeyHex;
      }

      const linkedPubkey = await importExistingKeyToNosskey(privkeyHex, {
        preserveCurrentKey: true,
      });
      const npub = nip19.npubEncode(linkedPubkey);

      if (linkedPubkey !== auth.pubkey) {
        setPasskeyResult({
          ok: true,
          npub,
          text: `パスキーを作成しましたが、現在のアカウントと公開鍵が異なります: ${npub}`,
        });
      } else {
        setPasskeyResult({
          ok: true,
          npub,
          text: `現在のアカウントに紐づくパスキーを作成しました: ${npub}`,
        });
      }
      setManualKeyInput('');
    } catch (e: any) {
      setPasskeyResult({
        ok: false,
        text: e?.message || 'パスキーの作成に失敗しました。',
      });
    } finally {
      setIsCreatingPasskey(false);
    }
  };

  const handleCopyPasskeyNpub = async () => {
    if (!passkeyResult?.npub) return;
    try {
      await navigator.clipboard.writeText(passkeyResult.npub);
      setPasskeyCopied(true);
      setTimeout(() => setPasskeyCopied(false), 2000);
    } catch {}
  };

  // リレー追加
  const handleAddRelay = (e?: React.FormEvent) => {
    e?.preventDefault();
    setRelayError(null);
    setRelayStatusMessage(null);

    let formatted = normalizeRelayUrl(newRelayUrl);
    if (!formatted) return;

    if (!formatted.startsWith('wss://') && !formatted.startsWith('ws://')) {
      formatted = `wss://${formatted}`;
    }

    try {
      const parsed = new URL(formatted);
      if (parsed.protocol !== 'wss:' && parsed.protocol !== 'ws:') {
        setRelayError('wss:// または ws:// で始まるURLを入力してください。');
        return;
      }
    } catch {
      setRelayError('有効なリレーURLを入力してください（例: wss://relay.damus.io）。');
      return;
    }

    if (relayConfigs.some((r) => normalizeRelayUrl(r.url) === formatted)) {
      setRelayError('このリレーはすでに登録されています。');
      return;
    }

    const updated = saveStoredRelayConfigs([
      ...relayConfigs,
      { url: formatted, read: true, write: true },
    ]);
    setRelayConfigs(updated);
    setNewRelayUrl('');
    setRelayStatusMessage('リレーを追加しました（ローカル反映済み）');
  };

  // Read / Write 切り替え
  const handleToggleRelayFlag = (targetUrl: string, key: 'read' | 'write') => {
    setRelayError(null);
    setRelayStatusMessage(null);

    const next = relayConfigs.map((r) =>
      r.url === targetUrl ? { ...r, [key]: !r[key] } : r
    );
    const updated = saveStoredRelayConfigs(next);
    setRelayConfigs(updated);
  };

  // リレー削除
  const handleRemoveRelay = (targetUrl: string) => {
    setRelayError(null);
    setRelayStatusMessage(null);

    if (relayConfigs.length <= 1) {
      setRelayError('最低1つのリレーを残してください。');
      return;
    }
    const next = relayConfigs.filter((r) => r.url !== targetUrl);
    const updated = saveStoredRelayConfigs(next);
    setRelayConfigs(updated);
    setRelayStatusMessage('リレーを削除しました');
  };

  // デフォルトリレーに戻す
  const handleResetRelays = () => {
    setRelayError(null);
    const defaults = saveStoredRelayConfigs(getDefaultRelayConfigs());
    setRelayConfigs(defaults);
    setRelayStatusMessage('初期リレー設定に戻しました');
  };

  // NIP-65 (kind: 10002) としてリレーに保存発行
  const handlePublishRelays = async () => {
    if (isPublishingRelays) return;
    setRelayError(null);
    setRelayStatusMessage(null);
    setIsPublishingRelays(true);

    try {
      const signed = await publishNip65Relays(relayConfigs, auth);
      setRelayStatusMessage(`Nostr（kind: 10002）に保存しました (${signed.id.slice(0, 10)}...)`);
    } catch (e: any) {
      setRelayError(e?.message || 'リレー設定の保存に失敗しました。');
    } finally {
      setIsPublishingRelays(false);
    }
  };

  const executeLogout = () => {
    setConfirmNsecLogout(false);
    setShowNsecValue(false);
    setCopied(false);
    setExportedNosskeyPrivkeyHex(null);
    setNosskeyExportError(null);
    onLogout();
    onClose();
  };

  const handleLogoutClick = () => {
    if (isNsecLogin || isNosskeyLogin) {
      setConfirmNsecLogout(true);
      return;
    }
    executeLogout();
  };

  const ensureNosskeyPrivkeyHex = async (): Promise<string | null> => {
    if (exportedNosskeyPrivkeyHex) return exportedNosskeyPrivkeyHex;
    setNosskeyExportError(null);
    setIsExportingNosskeyKey(true);
    try {
      const hex = await exportCurrentKeyFromNosskey();
      setExportedNosskeyPrivkeyHex(hex);
      return hex;
    } catch (e: any) {
      setNosskeyExportError(
        e?.message || 'パスキーから秘密鍵を取得できませんでした。'
      );
      return null;
    } finally {
      setIsExportingNosskeyKey(false);
    }
  };

  const encodeHexToNsec = (hex: string): string => {
    try {
      const matched = hex.trim().toLowerCase().match(/.{1,2}/g);
      if (!matched) return hex;
      const bytes = new Uint8Array(matched.map((b) => parseInt(b, 16)));
      return nip19.nsecEncode(bytes);
    } catch {
      return hex;
    }
  };

  const copyTextToClipboard = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {}

    // モバイル/WebAuthn後のフォールバック（textarea 経由）
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  };

  const handleToggleShowNsec = async () => {
    if (showNsecValue) {
      setShowNsecValue(false);
      return;
    }
    if (isNosskeyLogin && !exportedNosskeyPrivkeyHex) {
      const hex = await ensureNosskeyPrivkeyHex();
      if (!hex) return;
    }
    setShowNsecValue(true);
  };

  const handleCopyNsec = async () => {
    let hex = activePrivkeyHex;
    if (!hex && isNosskeyLogin) {
      hex = await ensureNosskeyPrivkeyHex();
      if (!hex) return;
    }
    if (!hex) return;

    const valueToCopy = encodeHexToNsec(hex);
    const ok = await copyTextToClipboard(valueToCopy);

    if (ok) {
      setNosskeyExportError(null);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      // コピー権限が拒否された場合のみ画面表示して手動回収できるようにする
      setShowNsecValue(true);
      setNosskeyExportError(
        '自動コピーできなかったため、下の秘密鍵を長押しまたは選択してコピーしてください。'
      );
    }
  };

  const handlePublishHandler = async () => {
    if (!auth || !isCreator || isPublishingHandler) return;

    setIsPublishingHandler(true);
    setHandlerResult(null);
    try {
      const signed = await publishHinotrHandlerEvent(auth, {
        name: handlerName,
        about: handlerAbout,
        appUrl: handlerAppUrl,
        picture: handlerPicture,
        targetRelays: relayConfigs.filter((r) => r.write).map((r) => r.url),
      });
      setHandlerResult({
        ok: true,
        text: `発行完了 (event id: ${signed.id.slice(0, 12)}...)`,
      });
    } catch (e: any) {
      console.error('kind: 31990 発行エラー:', e);
      setHandlerResult({
        ok: false,
        text: `発行失敗: ${e?.message || '不明なエラー'}`,
      });
    } finally {
      setIsPublishingHandler(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 max-w-md w-full shadow-xl text-gray-900 dark:text-gray-100 space-y-6 my-auto max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center border-b border-gray-200 dark:border-gray-700 pb-3">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Settings size={20} strokeWidth={2} />
            <span>設定</span>
          </h2>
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
            <span className="inline-flex items-center gap-1.5">
              {theme === 'light' ? (
                <>
                  <Sun size={15} strokeWidth={2} className="text-amber-500" />
                  <span>Light</span>
                </>
              ) : (
                <>
                  <Moon size={15} strokeWidth={2} className="text-amber-300" />
                  <span>Dark</span>
                </>
              )}
            </span>
          </button>
        </div>

        {/* 表示・メディア設定 */}
        <div className="space-y-3">
          <h3 className="font-semibold text-sm text-gray-500 dark:text-gray-400">
            表示・メディア設定
          </h3>
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50 divide-y divide-gray-200 dark:divide-gray-700">
            <button
              type="button"
              onClick={handleToggleProfilePictures}
              className="w-full py-2.5 px-4 hover:bg-gray-100 dark:hover:bg-gray-700/80 text-xs flex items-center justify-between transition rounded-t-xl text-left"
            >
              <div>
                <div className="font-bold">プロフィール画像読み込み</div>
                <div className="text-[11px] text-gray-500 dark:text-gray-400">
                  {loadProfilePictures
                    ? '読み込みあり（未設定時はダミーアイコン）'
                    : '読み込みなし（ダミーアイコンを表示）'}
                </div>
              </div>
              <span className="font-bold inline-flex items-center gap-1">
                {loadProfilePictures ? (
                  <>
                    <Check size={15} strokeWidth={2.4} className="text-emerald-500" />
                    <span>あり</span>
                  </>
                ) : (
                  <>
                    <Square size={15} strokeWidth={2} className="opacity-60" />
                    <span>なし</span>
                  </>
                )}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                updateCompression({ compressImage: !currentCompression.compressImage })
              }
              className="w-full py-2.5 px-4 hover:bg-gray-100 dark:hover:bg-gray-700/80 text-xs flex items-center justify-between transition text-left"
            >
              <div>
                <div className="font-bold">画像圧縮</div>
                <div className="text-[11px] text-gray-500 dark:text-gray-400">
                  {currentCompression.compressImage
                    ? '圧縮あり（短い辺 1024px）'
                    : '圧縮なし（オリジナルサイズ）'}
                </div>
              </div>
              <span className="font-bold inline-flex items-center gap-1">
                {currentCompression.compressImage ? (
                  <>
                    <Check size={15} strokeWidth={2.4} className="text-emerald-500" />
                    <span>あり</span>
                  </>
                ) : (
                  <>
                    <Square size={15} strokeWidth={2} className="opacity-60" />
                    <span>なし</span>
                  </>
                )}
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
              <span className="font-bold inline-flex items-center gap-1">
                {currentCompression.compressVideo ? (
                  <>
                    <Check size={15} strokeWidth={2.4} className="text-emerald-500" />
                    <span>あり</span>
                  </>
                ) : (
                  <>
                    <Square size={15} strokeWidth={2} className="opacity-60" />
                    <span>なし</span>
                  </>
                )}
              </span>
            </button>
          </div>
        </div>

        {/* MY LIVE-GYM HISTORY 公開設定 */}
        {auth?.pubkey && (
          <div className="space-y-3">
            <h3 className="font-semibold text-sm text-gray-500 dark:text-gray-400">
              MY LIVE-GYM HISTORY
            </h3>
            <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50 p-3.5 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold inline-flex items-center gap-1.5">
                  <Ticket size={14} className="text-orange-500" />
                  <span>公開設定</span>
                </span>
                {isSyncingLiveHistory && (
                  <span className="text-[11px] text-gray-500 dark:text-gray-400">
                    同期中...
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isSyncingLiveHistory}
                  onClick={() => handleChangeLiveHistoryVisibility('public')}
                  className={`py-2 px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50 ${
                    liveHistoryVisibility === 'public'
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200'
                  }`}
                >
                  <Globe size={13} />
                  <span>公開</span>
                </button>

                <button
                  type="button"
                  disabled={isSyncingLiveHistory}
                  onClick={() => handleChangeLiveHistoryVisibility('private')}
                  className={`py-2 px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50 ${
                    liveHistoryVisibility === 'private'
                      ? 'bg-slate-800 dark:bg-slate-200 border-slate-800 dark:border-slate-200 text-white dark:text-slate-900'
                      : 'bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200'
                  }`}
                >
                  <Lock size={13} />
                  <span>非公開</span>
                </button>
              </div>

              <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-relaxed">
                初期設定は「非公開」です。非公開に変更するとアプリ上の公開表示は停止されますが、Nostrリレーに一度公開されたデータは完全に削除できない場合があります。
              </p>

              {liveHistoryStatus && (
                <p
                  className={`text-[11px] break-all flex items-start gap-1 ${
                    liveHistoryStatus.ok
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-500'
                  }`}
                >
                  {liveHistoryStatus.ok ? (
                    <CheckCircle2 size={13} className="flex-shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle size={13} className="flex-shrink-0 mt-0.5" />
                  )}
                  <span>{liveHistoryStatus.text}</span>
                </p>
              )}
            </div>
          </div>
        )}

        {/* パスキー（Nosskey）作成セクション */}
        {auth && (
          <div className="space-y-3">
            <h3 className="font-semibold text-sm text-gray-500 dark:text-gray-400">
              パスキー（Nosskey）
            </h3>
            <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50 p-3.5 space-y-2.5 text-xs">
              <div className="font-bold flex items-center gap-1.5">
                <Fingerprint size={15} className="text-sky-500" />
                <span>既存アカウントのパスキー化</span>
              </div>

              {isNosskeyLogin ? (
                <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-relaxed">
                  すでに Nosskey（パスキー）でログイン中です。別端末へ引き継ぐ場合は、端末のパスキー同期に加えて鍵情報（NostrKeyInfo）のバックアップも控えておいてください。
                </p>
              ) : (
                <>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 leading-relaxed">
                    {isNsecLogin
                      ? '現在ログイン中の秘密鍵をパスキーで暗号化して登録します（現在のログイン状態は維持されます）。'
                      : 'NIP-07 拡張機能からは秘密鍵を取得できないため、パスキー化する秘密鍵（nsec1... または 64桁hex）を入力してください。'}
                  </p>

                  {!isNsecLogin && (
                    <input
                      type="password"
                      value={manualKeyInput}
                      onChange={(e) => setManualKeyInput(e.target.value)}
                      placeholder="nsec1... または 64桁 hex"
                      autoComplete="off"
                      className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs font-mono"
                    />
                  )}

                  <button
                    type="button"
                    onClick={handleCreatePasskeyForExistingAccount}
                    disabled={isCreatingPasskey || (!isNsecLogin && !manualKeyInput.trim())}
                    className="w-full py-2 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-bold transition"
                  >
                    {isCreatingPasskey ? 'パスキーを作成中...' : 'パスキーを作成'}
                  </button>
                </>
              )}

              {passkeyResult && (
                <div className="space-y-1.5 pt-1">
                  <p
                    className={`text-[11px] break-all flex items-start gap-1 ${
                      passkeyResult.ok
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-500'
                    }`}
                  >
                    {passkeyResult.ok ? (
                      <CheckCircle2 size={13} className="flex-shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle size={13} className="flex-shrink-0 mt-0.5" />
                    )}
                    <span>{passkeyResult.text}</span>
                  </p>
                  {passkeyResult.ok && passkeyResult.npub && (
                    <button
                      type="button"
                      onClick={handleCopyPasskeyNpub}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-600 text-[11px] font-semibold"
                    >
                      <Copy size={12} />
                      <span>{passkeyCopied ? 'npub をコピーしました' : 'npub をコピー'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* リレー設定（Read / Write / 追加 / 削除） */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-sm text-gray-500 dark:text-gray-400">
              リレー設定（Read / Write）
            </h3>
            <button
              type="button"
              onClick={handleResetRelays}
              className="text-[11px] text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 underline"
            >
              デフォルト設定に戻す
            </button>
          </div>

          {/* リレー追加フォーム */}
          <form onSubmit={handleAddRelay} className="flex gap-2">
            <input
              type="text"
              value={newRelayUrl}
              onChange={(e) => setNewRelayUrl(e.target.value)}
              placeholder="wss://relay.example.com"
              className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs font-mono"
            />
            <button
              type="submit"
              className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex-shrink-0 transition"
            >
              追加
            </button>
          </form>

          {/* 登録済みリレー一覧 */}
          <div className="bg-gray-100 dark:bg-gray-700/50 p-2.5 rounded-xl space-y-2 max-h-60 overflow-y-auto">
            {relayConfigs.map((relay) => (
              <div
                key={relay.url}
                className="flex items-center justify-between gap-2 bg-white dark:bg-gray-800/90 px-2.5 py-2 rounded-lg border border-gray-200/80 dark:border-gray-700 min-w-0"
              >
                <span
                  className="text-xs font-mono text-gray-800 dark:text-gray-200 truncate flex-1 min-w-0"
                  title={relay.url}
                >
                  {relay.url}
                </span>

                <div className="flex items-center gap-1 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleRelayFlag(relay.url, 'read')}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold transition ${
                      relay.read
                        ? 'bg-emerald-600 text-white'
                        : 'bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-400'
                    }`}
                    title="タイムライン取得（Read）"
                  >
                    R
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleRelayFlag(relay.url, 'write')}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold transition ${
                      relay.write
                        ? 'bg-sky-600 text-white'
                        : 'bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-400'
                    }`}
                    title="投稿送信（Write）"
                  >
                    W
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveRelay(relay.url)}
                    className="ml-1 p-1 rounded text-red-500 hover:bg-red-500/10 transition flex items-center justify-center"
                    title="削除"
                    aria-label="削除"
                  >
                    <X size={13} strokeWidth={2.2} />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400 px-1">
            <span>R = Read（受信） / W = Write（送信）</span>
            <span>{relayConfigs.length} 件</span>
          </div>

          {auth && (
            <button
              type="button"
              onClick={handlePublishRelays}
              disabled={isPublishingRelays}
              className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 dark:bg-slate-600 dark:hover:bg-slate-500 disabled:opacity-50 text-white text-xs font-bold transition"
            >
              {isPublishingRelays
                ? 'Nostr に送信中...'
                : 'リレー設定を Nostr（kind: 10002）に保存'}
            </button>
          )}

          {relayError && (
            <p className="text-[11px] text-red-500 font-medium break-words flex items-center gap-1">
              <AlertCircle size={13} strokeWidth={2} className="flex-shrink-0" />
              <span>{relayError}</span>
            </p>
          )}
          {relayStatusMessage && (
            <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono break-all flex items-center gap-1">
              <CheckCircle2 size={13} strokeWidth={2} className="flex-shrink-0" />
              <span>{relayStatusMessage}</span>
            </p>
          )}
        </div>

        {/* 作成者アカウントでログイン中のみ表示される NIP-89 (kind: 31990) 発行セクション */}
        {isCreator && (
          <div className="space-y-3 rounded-xl border border-blue-400/40 bg-blue-50/60 dark:bg-blue-950/30 p-3.5">
            <h3 className="font-bold text-xs text-blue-700 dark:text-blue-300 flex items-center gap-1.5">
              <Wrench size={14} strokeWidth={2} />
              <span>NIP-89 アプリ情報（kind: 31990）発行</span>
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
                  placeholder={DEFAULT_HINOTR_PICTURE_URL}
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
              {handlerResult && (
                <p
                  className={`text-[11px] font-mono break-all pt-1 flex items-center gap-1 ${
                    handlerResult.ok
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-500'
                  }`}
                >
                  {handlerResult.ok ? (
                    <CheckCircle2 size={13} strokeWidth={2} className="flex-shrink-0" />
                  ) : (
                    <AlertCircle size={13} strokeWidth={2} className="flex-shrink-0" />
                  )}
                  <span>{handlerResult.text}</span>
                </p>
              )}
            </div>
          </div>
        )}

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
              <div className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <AlertTriangle size={15} strokeWidth={2} className="flex-shrink-0" />
                <span>秘密鍵の回収忘れにご注意ください</span>
              </div>
              <p className="text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                {isNosskeyLogin
                  ? 'パスキー（Nosskey）ログイン中です。ログアウト前に、念のため秘密鍵（nsec）を控えておくことをおすすめします。'
                  : '秘密鍵ログイン中のため、ログアウトするとこの端末に保存されている秘密鍵が削除されます。再ログイン用に秘密鍵を控えているか必ずご確認ください。'}
              </p>

              {(isNsecLogin || isNosskeyLogin) && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={handleToggleShowNsec}
                      disabled={isExportingNosskeyKey}
                      className="underline text-amber-800 dark:text-amber-300 font-semibold disabled:opacity-50"
                    >
                      {isExportingNosskeyKey
                        ? '取得中...'
                        : showNsecValue
                          ? '秘密鍵を隠す'
                          : '秘密鍵を表示する'}
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyNsec}
                      disabled={isExportingNosskeyKey}
                      className="px-2.5 py-1 rounded-lg bg-amber-200/80 dark:bg-amber-800/70 text-amber-950 dark:text-amber-100 font-semibold hover:opacity-90 disabled:opacity-50 transition"
                    >
                      {copied ? 'コピーしました' : '秘密鍵をコピー'}
                    </button>
                  </div>
                  {nosskeyExportError && (
                    <p className="text-[11px] text-red-600 dark:text-red-400">
                      {nosskeyExportError}
                    </p>
                  )}
                  {showNsecValue && (encodedNsec || activePrivkeyHex) && (
                    <div className="p-2 rounded-lg bg-black/10 dark:bg-black/40 font-mono text-[11px] break-all select-all">
                      {encodedNsec || activePrivkeyHex}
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
                    setExportedNosskeyPrivkeyHex(null);
                    setNosskeyExportError(null);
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
                  {isNosskeyLogin ? 'ログアウト' : '秘密鍵を削除してログアウト'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
