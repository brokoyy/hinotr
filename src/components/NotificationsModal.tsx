import React, { useState, useEffect } from 'react';
import {
  MessageCircle,
  Repeat2,
  Star,
  Sparkles,
  Award,
  Check,
  Loader2,
  ExternalLink,
  Zap,
} from 'lucide-react';
import type { Theme } from '../types/nostr';
import type { NotificationItem } from '../hooks/useNostrNotifications';
import type { StoredAuth } from '../lib/nostr';
import {
  loadProfilePicturesSetting,
  AVATAR_SETTINGS_CHANGED_EVENT,
} from '../lib/avatarSettings';
import {
  extractBadgeCoordinateFromEvent,
  getYakitofuUrl,
  publishBadgeToProfile,
} from '../lib/badges';
import { nip19 } from 'nostr-tools';
import { DummyAvatar } from './DummyAvatar';
import { ParsedContent } from './EmojiParser';

interface NotificationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  theme: Theme;
  notifications: NotificationItem[];
  loading: boolean;
  onSelectNotification?: (item: NotificationItem) => void;
  auth?: StoredAuth | null;
  onBadgeAssigned?: () => void;
}

const IMAGE_URL_REGEX = /(https?:\/\/[^\s]+\.(?:png|jpe?g|gif|webp|avif)(?:\?[^\s]*)?)/i;

function extractImageUrl(text?: string): string | null {
  if (!text) return null;
  const match = text.trim().match(IMAGE_URL_REGEX);
  return match ? match[1] : null;
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  isOpen,
  onClose,
  theme,
  notifications,
  loading,
  onSelectNotification,
  auth,
  onBadgeAssigned,
}) => {
  const [equippingId, setEquippingId] = useState<string | null>(null);
  const [equippedIds, setEquippedIds] = useState<Record<string, boolean>>({});
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [loadProfilePictures, setLoadProfilePictures] = useState<boolean>(() =>
    loadProfilePicturesSetting()
  );

  useEffect(() => {
    const handleAvatarSettingChanged = (event: Event) => {
      const customEvent = event as CustomEvent<boolean>;
      if (typeof customEvent.detail === 'boolean') {
        setLoadProfilePictures(customEvent.detail);
      } else {
        setLoadProfilePictures(loadProfilePicturesSetting());
      }
    };

    window.addEventListener(AVATAR_SETTINGS_CHANGED_EVENT, handleAvatarSettingChanged);
    return () => {
      window.removeEventListener(AVATAR_SETTINGS_CHANGED_EVENT, handleAvatarSettingChanged);
    };
  }, []);

  if (!isOpen) return null;

  const isDark = theme === 'dark';

  const formatPubkey = (hex: string) => {
    try {
      const npub = nip19.npubEncode(hex);
      return `${npub.slice(0, 8)}...${npub.slice(-4)}`;
    } catch {
      return `${hex.slice(0, 6)}...`;
    }
  };

  const getNotificationBadge = (kind: number) => {
    switch (kind) {
      case 1:
      case 1111:
        return {
          icon: <MessageCircle size={14} strokeWidth={1.8} />,
          label: 'リプライ',
          color: 'text-blue-500 bg-blue-500/10',
        };
      case 6:
        return {
          icon: <Repeat2 size={14} strokeWidth={1.8} />,
          label: 'リポスト',
          color: 'text-green-500 bg-green-500/10',
        };
      case 7:
        return {
          icon: <Star size={14} strokeWidth={1.8} />,
          label: 'リアクション',
          color: 'text-amber-400 bg-amber-400/10',
        };
      case 8:
        return {
          icon: <Award size={14} strokeWidth={1.8} />,
          label: 'バッジ授与',
          color: 'text-purple-400 bg-purple-500/15',
        };
      case 9735:
        return {
          icon: <Zap size={14} strokeWidth={2} />,
          label: 'Zap',
          color: 'text-yellow-400 bg-yellow-500/15',
        };
      default:
        return {
          icon: <Sparkles size={14} strokeWidth={1.8} />,
          label: '通知',
          color: 'text-orange-500 bg-orange-500/10',
        };
    }
  };

  const handleEquipBadge = async (e: React.MouseEvent, item: NotificationItem) => {
    e.stopPropagation();

    if (!auth?.pubkey) {
      setStatusMessage('バッジをプロフィールにセットするにはログインが必要です。');
      return;
    }

    const coordinate = item.badgeCoordinate || extractBadgeCoordinateFromEvent(item);
    if (!coordinate || equippingId === item.id) return;

    setEquippingId(item.id);
    setStatusMessage(null);

    try {
      await publishBadgeToProfile({
        auth,
        coordinate,
        awardEventId: item.id,
      });
      setEquippedIds((prev) => ({ ...prev, [item.id]: true }));
      setStatusMessage(
        `バッジ「${item.badgeInfo?.name || coordinate.split(':')[2] || 'Badge'}」をプロフィールにセットしました。`
      );
      onBadgeAssigned?.();
    } catch (err) {
      console.error('バッジセット失敗:', err);
      setStatusMessage('バッジのセットに失敗しました。ログイン状態やリレー接続を確認してください。');
    } finally {
      setEquippingId(null);
    }
  };

  const handleCardActivate = (item: NotificationItem) => {
    if (item.kind === 8) {
      window.open(getYakitofuUrl(item.badgeInfo), '_blank', 'noopener,noreferrer');
      onClose();
      return;
    }

    if (item.kind === 9735 && !item.targetEvent && item.zapInfo?.targetEventId) {
      onSelectNotification?.({
        ...item,
        targetEvent: {
          id: item.zapInfo.targetEventId,
          pubkey: auth?.pubkey || '',
          created_at: item.created_at,
          kind: 1,
          tags: [],
          content: '',
          sig: '',
        },
      });
      onClose();
      return;
    }

    onSelectNotification?.(item);
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div
        className={`rounded-2xl p-6 max-w-md w-full shadow-xl space-y-4 max-h-[80vh] flex flex-col ${
          isDark ? 'bg-gray-800 text-gray-100' : 'bg-white text-gray-900'
        }`}
      >
        <div className="flex justify-between items-center border-b border-gray-200 dark:border-gray-700 pb-3">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <img
              src="/phantom.png"
              alt=""
              className="w-6 h-6 object-contain rounded-full pointer-events-none select-none"
            />
            <span>通知</span>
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

        {statusMessage && (
          <div
            className={`px-3 py-2 rounded-xl text-xs border ${
              isDark
                ? 'bg-purple-500/15 border-purple-400/30 text-purple-200'
                : 'bg-purple-50 border-purple-200 text-purple-900'
            }`}
          >
            {statusMessage}
          </div>
        )}

        <div className="space-y-3 overflow-y-auto flex-1 pr-1 min-w-0">
          {loading && notifications.length === 0 && (
            <div className="py-8 text-center text-xs opacity-60">
              通知を読み込み中...
            </div>
          )}

          {!loading && notifications.length === 0 && (
            <div
              className={`p-6 rounded-xl border text-center text-xs opacity-70 ${
                isDark
                  ? 'bg-gray-700/30 border-gray-700 text-gray-300'
                  : 'bg-gray-50 border-gray-200 text-gray-600'
              }`}
            >
              まだ通知はありません。
            </div>
          )}

          {notifications.map((item) => {
            const badge = getNotificationBadge(item.kind);
            const actorPubkey =
              item.kind === 9735 && item.zapInfo?.senderPubkey
                ? item.zapInfo.senderPubkey
                : item.pubkey;
            const profile = item.userProfile;
            const userLabel = profile?.display_name || profile?.name || formatPubkey(actorPubkey);
            const isReply = item.kind === 1 || item.kind === 1111;
            const isBadgeAward = item.kind === 8;
            const isZap = item.kind === 9735;
            const badgeImage = item.badgeInfo?.thumb || item.badgeInfo?.image;
            const isEquipping = equippingId === item.id;
            const isEquipped = Boolean(equippedIds[item.id]);

            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => handleCardActivate(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleCardActivate(item);
                  }
                }}
                className={`p-3.5 rounded-xl border transition space-y-2.5 min-w-0 cursor-pointer text-left ${
                  isDark
                    ? 'bg-gray-700/40 border-gray-700 hover:bg-gray-700/70'
                    : 'bg-gray-50 border-gray-200 hover:bg-gray-100/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs min-w-0">
                  <span className={`px-2.5 py-1 rounded-full font-bold flex items-center gap-1.5 flex-shrink-0 ${badge.color}`}>
                    <span className="flex items-center">{badge.icon}</span>
                    <span className="font-mono">{badge.label}</span>
                  </span>

                  <div className="flex items-center gap-1.5 min-w-0">
                    {loadProfilePictures && profile?.picture ? (
                      <img
                        src={profile.picture}
                        alt={userLabel}
                        className="w-5 h-5 rounded-full object-cover flex-shrink-0"
                      />
                    ) : (
                      <DummyAvatar
                        pubkey={actorPubkey}
                        alt={userLabel}
                        className="w-5 h-5 rounded-full object-cover flex-shrink-0"
                      />
                    )}
                    <span className="font-medium opacity-90 truncate max-w-[140px]">
                      {userLabel}
                    </span>
                  </div>
                </div>

                {isZap && (
                  <div
                    className={`p-3 rounded-xl border space-y-1.5 min-w-0 ${
                      isDark
                        ? 'bg-yellow-500/10 border-yellow-400/25 text-yellow-100'
                        : 'bg-yellow-50 border-yellow-200 text-yellow-950'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs opacity-80">受け取ったZap</span>
                      <span className="text-sm font-extrabold font-mono text-yellow-400">
                        ⚡ {(item.zapInfo?.amountSats ?? 0).toLocaleString()} sats
                      </span>
                    </div>
                    {item.zapInfo?.comment && (
                      <p className="text-xs whitespace-pre-wrap break-words opacity-90">
                        「{item.zapInfo.comment}」
                      </p>
                    )}
                  </div>
                )}

                {isBadgeAward && (
                  <div
                    className={`p-3 rounded-xl border flex items-center justify-between gap-3 min-w-0 ${
                      isDark
                        ? 'bg-black/30 border-purple-400/20 text-gray-100'
                        : 'bg-white border-purple-200 text-gray-800'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {badgeImage ? (
                        <img
                          src={badgeImage}
                          alt={item.badgeInfo?.name || 'Badge'}
                          className="w-10 h-10 rounded-lg object-cover flex-shrink-0 bg-purple-500/10"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-purple-500/15 text-purple-400 flex items-center justify-center flex-shrink-0">
                          <Award size={18} />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate flex items-center gap-1">
                          <span>{item.badgeInfo?.name || item.badgeCoordinate || 'バッジ'}</span>
                          <ExternalLink size={11} className="opacity-60 flex-shrink-0" />
                        </div>
                        {item.badgeInfo?.description && (
                          <div className="text-[11px] opacity-70 line-clamp-1">
                            {item.badgeInfo.description}
                          </div>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isEquipping || isEquipped || !auth?.pubkey}
                      onClick={(e) => handleEquipBadge(e, item)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-bold border transition flex-shrink-0 cursor-pointer disabled:opacity-60 ${
                        isEquipped
                          ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                          : isDark
                            ? 'bg-purple-500/20 hover:bg-purple-500/30 border-purple-400/40 text-purple-200'
                            : 'bg-purple-100 hover:bg-purple-200 border-purple-300 text-purple-900'
                      }`}
                    >
                      {isEquipping ? (
                        <>
                          <Loader2 size={12} className="animate-spin" />
                          <span>セット中</span>
                        </>
                      ) : isEquipped ? (
                        <>
                          <Check size={12} />
                          <span>セット済</span>
                        </>
                      ) : (
                        <span>セットする</span>
                      )}
                    </button>
                  </div>
                )}

                {isReply && item.content && (
                  <div className="text-sm whitespace-pre-wrap break-words opacity-90 font-medium min-w-0">
                    <ParsedContent content={item.content} tags={item.tags} />
                  </div>
                )}

                {item.kind === 7 && item.content && (
                  <p className="text-xs opacity-80 break-words">
                    リアクション:{' '}
                    <span className="font-bold">
                      <ParsedContent content={item.content} tags={item.tags} />
                    </span>
                  </p>
                )}

                {item.targetEvent && (() => {
                  const targetImgUrl = extractImageUrl(item.targetEvent.content);
                  const isOnlyImageUrl =
                    Boolean(targetImgUrl) && item.targetEvent.content.trim() === targetImgUrl;

                  return (
                    <div
                      className={`mt-1 p-2.5 rounded-lg border text-xs space-y-1.5 min-w-0 ${
                        isDark
                          ? 'bg-black/30 border-white/10 text-gray-300'
                          : 'bg-white border-gray-200 text-gray-700 shadow-2xs'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 opacity-50 text-[10px] font-mono min-w-0">
                        <span className="flex-shrink-0">対象の投稿</span>
                        <span className="truncate">{formatPubkey(item.targetEvent.pubkey)}</span>
                      </div>

                      {!isOnlyImageUrl && item.targetEvent.content && (
                        <div className="line-clamp-2 opacity-90 break-words">
                          <ParsedContent
                            content={item.targetEvent.content}
                            tags={item.targetEvent.tags}
                          />
                        </div>
                      )}

                      {targetImgUrl && (
                        <img
                          src={targetImgUrl}
                          alt="対象の投稿画像"
                          loading="lazy"
                          className="max-h-36 w-auto rounded-md object-contain bg-black/10"
                        />
                      )}
                    </div>
                  );
                })()}

                <div className="text-[10px] opacity-40 text-right pt-1 font-mono">
                  {new Date(item.created_at * 1000).toLocaleString()}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
