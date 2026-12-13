import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import {
  X,
  User,
  Edit2,
  Check,
  Copy,
  CheckCircle2,
  ExternalLink,
  AlertCircle,
  Loader2,
  UserPlus,
  UserCheck,
  Zap,
  Globe,
  RefreshCw,
  Award,
  Camera,
  Image as ImageIcon,
} from 'lucide-react';
import { nip19 } from 'nostr-tools';
import type { Event as NostrEvent } from 'nostr-tools';
import {
  pool,
  DEFAULT_RELAYS,
  getReadRelays,
  getWriteRelays,
  normalizeRelayUrl,
  signNostrEvent,
  buildClientTag,
  type StoredAuth,
} from '../lib/nostr';
import {
  fetchUserProfileBadges,
  getYakitofuUrl,
  type ProfileBadgeItem,
} from '../lib/badges';
import { PostCard } from './PostCard';

export interface ProfileModalUserProfile {
  pubkey?: string;
  name?: string;
  display_name?: string;
  displayName?: string;
  about?: string;
  picture?: string;
  banner?: string;
  nip05?: string;
  lud16?: string;
  website?: string;
  [key: string]: any;
}

export interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  pubkey: string | null;
  auth: StoredAuth | null;
  theme?: 'dark' | 'light';
  isDark?: boolean;
  mode?: any;
  initialProfile?: ProfileModalUserProfile | null;
  onOpenProfile?: (pubkey: string, profile?: any) => void;
  onReply?: (target: any) => void;
  onSelectTag?: (tag: string) => void;
  onQuotePost?: (post: any) => void;
  onProfileUpdated?: (profile: ProfileModalUserProfile) => void;
  [key: string]: any;
}

const MAX_BADGE_SLOTS = 11;

function encodeNpubSafe(pubkey: string): string {
  try {
    return nip19.npubEncode(pubkey);
  } catch {
    return pubkey;
  }
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  isOpen,
  onClose,
  pubkey,
  auth,
  theme,
  isDark: isDarkProp,
  initialProfile,
  onOpenProfile,
  onReply,
  onSelectTag,
  onQuotePost,
  onProfileUpdated,
}) => {
  const resolvedIsDark = typeof isDarkProp === 'boolean' ? isDarkProp : theme !== 'light';
  const resolvedTheme: 'dark' | 'light' = resolvedIsDark ? 'dark' : 'light';
  const isOwnProfile = Boolean(auth?.pubkey && pubkey && auth.pubkey === pubkey);

  const [profile, setProfile] = useState<ProfileModalUserProfile | null>(null);
  const [profileEvent, setProfileEvent] = useState<NostrEvent | null>(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(false);

  const [posts, setPosts] = useState<NostrEvent[]>([]);
  const [isLoadingPosts, setIsLoadingPosts] = useState(false);
  const [profilesMap, setProfilesMap] = useState<Record<string, ProfileModalUserProfile>>({});

  const [badges, setBadges] = useState<ProfileBadgeItem[]>([]);
  const [isBadgesExpanded, setIsBadgesExpanded] = useState(false);

  const [isFollowing, setIsFollowing] = useState(false);
  const [isUpdatingFollow, setIsUpdatingFollow] = useState(false);
  const [myContactEvent, setMyContactEvent] = useState<NostrEvent | null>(null);

  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editAbout, setEditAbout] = useState('');
  const [editPicture, setEditPicture] = useState('');
  const [editBanner, setEditBanner] = useState('');
  const [editNip05, setEditNip05] = useState('');
  const [editLud16, setEditLud16] = useState('');
  const [editWebsite, setEditWebsite] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const [copiedNpub, setCopiedNpub] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fetchedPubkeysRef = useRef<Set<string>>(new Set());

  const npub = useMemo(() => (pubkey ? encodeNpubSafe(pubkey) : ''), [pubkey]);

  const readRelays = useMemo(
    () =>
      Array.from(
        new Set([...getReadRelays(), ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
      ),
    []
  );

  const writeRelays = useMemo(
    () =>
      Array.from(
        new Set([...getWriteRelays(), ...DEFAULT_RELAYS].map(normalizeRelayUrl).filter(Boolean))
      ),
    []
  );

  const fetchProfilesForPubkeys = useCallback(
    async (targetPubkeys: string[]) => {
      const missing = Array.from(new Set(targetPubkeys)).filter(
        (pk) => pk && !fetchedPubkeysRef.current.has(pk)
      );
      if (missing.length === 0) return;

      missing.forEach((pk) => fetchedPubkeysRef.current.add(pk));

      try {
        const events = await pool.querySync(readRelays, {
          kinds: [0],
          authors: missing,
          limit: missing.length * 2,
        } as any);

        const latestByPubkey = new Map<string, NostrEvent>();
        for (const ev of events) {
          const prev = latestByPubkey.get(ev.pubkey);
          if (!prev || ev.created_at > prev.created_at) {
            latestByPubkey.set(ev.pubkey, ev);
          }
        }

        const nextMap: Record<string, ProfileModalUserProfile> = {};
        for (const [pk, ev] of latestByPubkey.entries()) {
          try {
            const parsed = JSON.parse(ev.content || '{}');
            nextMap[pk] = {
              pubkey: pk,
              name: parsed.name || '',
              display_name: parsed.display_name || parsed.displayName || '',
              about: parsed.about || '',
              picture: parsed.picture || '',
              banner: parsed.banner || '',
              nip05: parsed.nip05 || '',
              lud16: parsed.lud16 || '',
              website: parsed.website || '',
            };
          } catch {}
        }

        if (Object.keys(nextMap).length > 0) {
          setProfilesMap((prev) => ({ ...prev, ...nextMap }));
        }
      } catch (err) {
        console.error('関連プロフィール取得失敗:', err);
      }
    },
    [readRelays]
  );

  const loadAllData = useCallback(async () => {
    if (!isOpen || !pubkey) return;

    setIsLoadingProfile(true);
    setIsLoadingPosts(true);
    setStatusMessage(null);
    setProfile(initialProfile ? { ...initialProfile, pubkey } : null);
    setProfileEvent(null);
    setPosts([]);
    setBadges([]);
    setIsBadgesExpanded(false);
    setIsEditing(false);

    try {
      const [kind0Events, kind1Events, badgeResult, contactEvents] = await Promise.all([
        pool
          .querySync(readRelays, {
            kinds: [0],
            authors: [pubkey],
            limit: 5,
          } as any)
          .catch(() => [] as NostrEvent[]),
        pool
          .querySync(readRelays, {
            kinds: [1, 6],
            authors: [pubkey],
            limit: 30,
          } as any)
          .catch(() => [] as NostrEvent[]),
        fetchUserProfileBadges(pubkey, readRelays).catch(() => ({
          badges: [] as ProfileBadgeItem[],
          profileBadgesEvent: null,
        })),
        auth?.pubkey && auth.pubkey !== pubkey
          ? pool
              .querySync(readRelays, {
                kinds: [3],
                authors: [auth.pubkey],
                limit: 5,
              } as any)
              .catch(() => [] as NostrEvent[])
          : Promise.resolve([] as NostrEvent[]),
      ]);

      if (kind0Events.length > 0) {
        const latest0 = [...kind0Events].sort((a, b) => b.created_at - a.created_at)[0];
        setProfileEvent(latest0);
        try {
          const parsed = JSON.parse(latest0.content || '{}');
          const nextProfile: ProfileModalUserProfile = {
            ...(initialProfile || {}),
            pubkey,
            name: parsed.name ?? initialProfile?.name ?? '',
            display_name:
              parsed.display_name ??
              parsed.displayName ??
              initialProfile?.display_name ??
              initialProfile?.displayName ??
              '',
            about: parsed.about ?? initialProfile?.about ?? '',
            picture: parsed.picture ?? initialProfile?.picture ?? '',
            banner: parsed.banner ?? initialProfile?.banner ?? '',
            nip05: parsed.nip05 ?? initialProfile?.nip05 ?? '',
            lud16: parsed.lud16 ?? initialProfile?.lud16 ?? '',
            website: parsed.website ?? initialProfile?.website ?? '',
          };
          setProfile(nextProfile);
          setProfilesMap((prev) => ({ ...prev, [pubkey]: nextProfile }));
        } catch {
          setProfile({ ...(initialProfile || {}), pubkey });
        }
      } else {
        setProfile({ ...(initialProfile || {}), pubkey });
      }

      setBadges(badgeResult.badges || []);

      if (contactEvents.length > 0) {
        const latest3 = [...contactEvents].sort((a, b) => b.created_at - a.created_at)[0];
        setMyContactEvent(latest3);
        const followed = latest3.tags.some((t) => t[0] === 'p' && t[1] === pubkey);
        setIsFollowing(followed);
      } else {
        setMyContactEvent(null);
        setIsFollowing(false);
      }

      const dedupedPosts = Array.from(
        new Map(kind1Events.map((ev) => [ev.id, ev])).values()
      ).sort((a, b) => b.created_at - a.created_at);
      setPosts(dedupedPosts);

      const extraPubkeys = new Set<string>([pubkey]);
      for (const ev of dedupedPosts) {
        extraPubkeys.add(ev.pubkey);
        for (const tag of ev.tags || []) {
          if (tag[0] === 'p' && tag[1]) {
            extraPubkeys.add(tag[1]);
          }
        }
        if (ev.kind === 6 && ev.content) {
          try {
            const inner = JSON.parse(ev.content);
            if (inner?.pubkey) extraPubkeys.add(inner.pubkey);
          } catch {}
        }
      }
      fetchProfilesForPubkeys(Array.from(extraPubkeys));
    } finally {
      setIsLoadingProfile(false);
      setIsLoadingPosts(false);
    }
  }, [isOpen, pubkey, auth?.pubkey, initialProfile, readRelays, fetchProfilesForPubkeys]);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  const startEditing = () => {
    setEditName(profile?.name || '');
    setEditDisplayName(profile?.display_name || profile?.displayName || '');
    setEditAbout(profile?.about || '');
    setEditPicture(profile?.picture || '');
    setEditBanner(profile?.banner || '');
    setEditNip05(profile?.nip05 || '');
    setEditLud16(profile?.lud16 || '');
    setEditWebsite(profile?.website || '');
    setStatusMessage(null);
    setIsEditing(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth || !isOwnProfile || isSavingProfile) return;

    setIsSavingProfile(true);
    setStatusMessage(null);

    try {
      let baseContent: Record<string, any> = {};
      if (profileEvent?.content) {
        try {
          baseContent = JSON.parse(profileEvent.content);
        } catch {}
      }

      const updatedContent: Record<string, any> = {
        ...baseContent,
        name: editName.trim(),
        display_name: editDisplayName.trim(),
        about: editAbout,
        picture: editPicture.trim(),
        banner: editBanner.trim(),
        nip05: editNip05.trim(),
        lud16: editLud16.trim(),
        website: editWebsite.trim(),
      };

      const template = {
        kind: 0,
        created_at: Math.floor(Date.now() / 1000),
        tags: [buildClientTag()],
        content: JSON.stringify(updatedContent),
      };

      const signed = await signNostrEvent(template, auth);
      if (!signed) {
        throw new Error('プロフィール更新イベントの署名に失敗しました。');
      }

      await Promise.allSettled(pool.publish(writeRelays, signed as any));

      const nextProfile: ProfileModalUserProfile = {
        pubkey: auth.pubkey,
        name: updatedContent.name,
        display_name: updatedContent.display_name,
        about: updatedContent.about,
        picture: updatedContent.picture,
        banner: updatedContent.banner,
        nip05: updatedContent.nip05,
        lud16: updatedContent.lud16,
        website: updatedContent.website,
      };

      setProfile(nextProfile);
      setProfileEvent(signed as NostrEvent);
      setProfilesMap((prev) => ({ ...prev, [auth.pubkey]: nextProfile }));
      setIsEditing(false);
      setStatusMessage({ type: 'success', text: 'プロフィールを更新しました。' });
      onProfileUpdated?.(nextProfile);
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'プロフィールの更新に失敗しました。',
      });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleToggleFollow = async () => {
    if (!auth || !pubkey || isOwnProfile || isUpdatingFollow) return;

    setIsUpdatingFollow(true);
    setStatusMessage(null);

    try {
      let latestContact = myContactEvent;
      try {
        const fetched = await pool.querySync(readRelays, {
          kinds: [3],
          authors: [auth.pubkey],
          limit: 5,
        } as any);
        if (fetched.length > 0) {
          latestContact = [...fetched].sort((a, b) => b.created_at - a.created_at)[0];
        }
      } catch {}

      const existingTags = Array.isArray(latestContact?.tags) ? [...latestContact!.tags] : [];
      const currentlyFollowing = existingTags.some((t) => t[0] === 'p' && t[1] === pubkey);

      let nextTags: string[][];
      if (currentlyFollowing) {
        nextTags = existingTags.filter((t) => !(t[0] === 'p' && t[1] === pubkey));
      } else {
        nextTags = [...existingTags, ['p', pubkey, writeRelays[0] || DEFAULT_RELAYS[0], '']];
      }

      const template = {
        kind: 3,
        created_at: Math.floor(Date.now() / 1000),
        tags: nextTags,
        content: latestContact?.content ?? '',
      };

      const signed = await signNostrEvent(template, auth);
      if (!signed) {
        throw new Error('フォローリストの署名に失敗しました。');
      }

      await Promise.allSettled(pool.publish(writeRelays, signed as any));
      setMyContactEvent(signed as NostrEvent);
      setIsFollowing(!currentlyFollowing);
      setStatusMessage({
        type: 'success',
        text: !currentlyFollowing ? 'フォローしました。' : 'フォローを解除しました。',
      });
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: err?.message || 'フォロー状態の更新に失敗しました。',
      });
    } finally {
      setIsUpdatingFollow(false);
    }
  };

  const handleCopyNpub = async () => {
    if (!npub) return;
    try {
      await navigator.clipboard.writeText(npub);
      setCopiedNpub(true);
      setTimeout(() => setCopiedNpub(false), 1800);
    } catch {}
  };

  const handleCopyLink = async () => {
    if (!npub) return;
    try {
      const shareUrl = `${window.location.origin}/?p=${npub}`;
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {}
  };

  if (!isOpen || !pubkey) return null;

  const rawDisplayName = profile?.display_name || profile?.displayName || profile?.name || '';
  const displayName = rawDisplayName.trim() || `${npub.slice(0, 12)}...`;
  const userName = profile?.name?.trim();
  const websiteHref =
    profile?.website && /^https?:\/\//i.test(profile.website.trim())
      ? profile.website.trim()
      : profile?.website?.trim()
      ? `https://${profile.website.trim()}`
      : '';

  const hasOverflowBadges = !isBadgesExpanded && badges.length > MAX_BADGE_SLOTS;
  const displayedBadges = hasOverflowBadges
    ? badges.slice(0, MAX_BADGE_SLOTS - 1)
    : badges;
  const overflowBadgeCount = hasOverflowBadges
    ? Math.min(99, badges.length - (MAX_BADGE_SLOTS - 1))
    : 0;

  const PostCardAny = PostCard as React.ComponentType<any>;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className={`relative w-full max-w-2xl max-h-[92vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden ${
          resolvedIsDark
            ? 'bg-[#090d14] border-slate-800 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`flex items-center justify-between px-4 py-3 border-b ${
            resolvedIsDark ? 'border-slate-800 bg-[#0d131d]' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <User className="w-4 h-4 text-sky-400 shrink-0" />
            <span className="font-bold text-sm truncate">{displayName}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={loadAllData}
              title="再読み込み"
              className={`p-1.5 rounded-full transition ${
                resolvedIsDark
                  ? 'text-slate-400 hover:text-white hover:bg-slate-800'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-slate-200'
              }`}
            >
              <RefreshCw
                className={`w-4 h-4 ${isLoadingProfile || isLoadingPosts ? 'animate-spin' : ''}`}
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className={`p-1.5 rounded-full transition ${
                resolvedIsDark
                  ? 'text-slate-400 hover:text-white hover:bg-slate-800'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-slate-200'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          <div
            className={`relative h-32 sm:h-40 w-full overflow-hidden ${
              resolvedIsDark
                ? 'bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900'
                : 'bg-gradient-to-r from-sky-100 via-indigo-100 to-slate-200'
            }`}
          >
            {profile?.banner && (
              <img
                src={profile.banner}
                alt="バナー"
                className="w-full h-full object-cover"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
              />
            )}
          </div>

          <div className="px-4 sm:px-6 pb-5">
            <div className="flex items-end justify-between gap-3 -mt-11 sm:-mt-12 mb-3">
              <div
                className={`w-20 h-20 sm:w-24 sm:h-24 rounded-full border-4 overflow-hidden shrink-0 flex items-center justify-center ${
                  resolvedIsDark
                    ? 'border-[#090d14] bg-slate-800'
                    : 'border-white bg-slate-200'
                }`}
              >
                {profile?.picture ? (
                  <img
                    src={profile.picture}
                    alt={displayName}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                ) : (
                  <User className="w-10 h-10 text-slate-400" />
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-12">
                <button
                  type="button"
                  onClick={handleCopyNpub}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                    resolvedIsDark
                      ? 'border-slate-700 bg-slate-900/80 hover:bg-slate-800 text-slate-200'
                      : 'border-slate-300 bg-white hover:bg-slate-100 text-slate-700'
                  }`}
                >
                  {copiedNpub ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>npub</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyLink}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                    resolvedIsDark
                      ? 'border-slate-700 bg-slate-900/80 hover:bg-slate-800 text-slate-200'
                      : 'border-slate-300 bg-white hover:bg-slate-100 text-slate-700'
                  }`}
                >
                  {copiedLink ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <ExternalLink className="w-3.5 h-3.5" />
                  )}
                  <span>リンク</span>
                </button>

                {isOwnProfile ? (
                  <button
                    type="button"
                    onClick={isEditing ? () => setIsEditing(false) : startEditing}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
                      resolvedIsDark
                        ? 'border-slate-600 bg-slate-900 hover:bg-slate-800 text-white'
                        : 'border-slate-300 bg-slate-900 hover:bg-slate-800 text-white'
                    }`}
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>{isEditing ? '編集を閉じる' : 'プロフィールを編集'}</span>
                  </button>
                ) : (
                  auth && (
                    <button
                      type="button"
                      onClick={handleToggleFollow}
                      disabled={isUpdatingFollow}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition disabled:opacity-50 ${
                        isFollowing
                          ? resolvedIsDark
                            ? 'border border-slate-600 bg-slate-900 hover:bg-rose-950/50 hover:border-rose-500/50 text-slate-200'
                            : 'border border-slate-300 bg-white hover:bg-rose-50 hover:border-rose-300 text-slate-800'
                          : 'bg-sky-500 hover:bg-sky-400 text-white'
                      }`}
                    >
                      {isUpdatingFollow ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isFollowing ? (
                        <UserCheck className="w-3.5 h-3.5 text-sky-400" />
                      ) : (
                        <UserPlus className="w-3.5 h-3.5" />
                      )}
                      <span>{isFollowing ? 'フォロー中' : 'フォローする'}</span>
                    </button>
                  )
                )}
              </div>
            </div>

            {statusMessage && (
              <div
                className={`mb-3 px-3 py-2 rounded-xl text-xs flex items-center gap-2 border ${
                  statusMessage.type === 'success'
                    ? resolvedIsDark
                      ? 'bg-emerald-950/40 border-emerald-700/50 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : resolvedIsDark
                    ? 'bg-rose-950/40 border-rose-700/50 text-rose-300'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {statusMessage.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{statusMessage.text}</span>
              </div>
            )}

            {isEditing ? (
              <form
                onSubmit={handleSaveProfile}
                className={`space-y-3 p-4 rounded-2xl border mb-4 ${
                  resolvedIsDark
                    ? 'bg-slate-900/60 border-slate-800'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      表示名（display_name）
                    </label>
                    <input
                      type="text"
                      value={editDisplayName}
                      onChange={(e) => setEditDisplayName(e.target.value)}
                      className={`w-full px-3 py-2 rounded-xl text-sm border outline-none ${
                        resolvedIsDark
                          ? 'bg-slate-950 border-slate-700 text-white focus:border-sky-500'
                          : 'bg-white border-slate-300 text-slate-900 focus:border-sky-500'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      ユーザー名（name）
                    </label>
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className={`w-full px-3 py-2 rounded-xl text-sm border outline-none ${
                        resolvedIsDark
                          ? 'bg-slate-950 border-slate-700 text-white focus:border-sky-500'
                          : 'bg-white border-slate-300 text-slate-900 focus:border-sky-500'
                      }`}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    自己紹介（about）
                  </label>
                  <textarea
                    rows={4}
                    value={editAbout}
                    onChange={(e) => setEditAbout(e.target.value)}
                    className={`w-full px-3 py-2 rounded-xl text-sm border outline-none ${
                      resolvedIsDark
                        ? 'bg-slate-950 border-slate-700 text-white focus:border-sky-500'
                        : 'bg-white border-slate-300 text-slate-900 focus:border-sky-500'
                    }`}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="flex items-center gap-1 text-xs font-medium text-slate-400 mb-1">
                      <Camera className="w-3.5 h-3.5" />
                      <span>アイコン画像URL（picture）</span>
                    </label>
                    <input
                      type="url"
                      value={editPicture}
                      onChange={(e) => setEditPicture(e.target.value)}
                      placeholder="https://..."
                      className={`w-full px-3 py-2 rounded-xl text-sm border outline-none ${
                        resolvedIsDark
                          ? 'bg-slate-950 border-slate-700 text-white focus:border-sky-500'
                          : 'bg-white border-slate-300 text-slate-900 focus:border-sky-500'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-1 text-xs font-medium text-slate-400 mb-1">
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>バナー画像URL（banner）</span>
                    </label>
                    <input
                      type="url"
                      value={editBanner}
                      onChange={(e) => setEditBanner(e.target.value)}
                      placeholder="https://..."
                      className={`w-full px-3 py-2 rounded-xl text-sm border outline-none ${
                        resolvedIsDark
                          ? 'bg-slate-950 border-slate-700 text-white focus:border-sky-500'
                          : 'bg-white border-slate-300 text-slate-900 focus:border-sky-500'
                      }`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      NIP-05認証
                    </label>
                    <input
                      type="text"
                      value={editNip05}
                      onChange={(e) => setEditNip05(e.target.value)}
                      placeholder="name@example.com"
                      className={`w-full px-3 py-2 rounded-xl text-sm border outline-none ${
                        resolvedIsDark
                          ? 'bg-slate-950 border-slate-700 text-white focus:border-sky-500'
                          : 'bg-white border-slate-300 text-slate-900 focus:border-sky-500'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Lightningアドレス（lud16）
                    </label>
                    <input
                      type="text"
                      value={editLud16}
                      onChange={(e) => setEditLud16(e.target.value)}
                      placeholder="you@walletofsatoshi.com"
                      className={`w-full px-3 py-2 rounded-xl text-sm border outline-none ${
                        resolvedIsDark
                          ? 'bg-slate-950 border-slate-700 text-white focus:border-sky-500'
                          : 'bg-white border-slate-300 text-slate-900 focus:border-sky-500'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1">
                      Webサイト
                    </label>
                    <input
                      type="text"
                      value={editWebsite}
                      onChange={(e) => setEditWebsite(e.target.value)}
                      placeholder="https://..."
                      className={`w-full px-3 py-2 rounded-xl text-sm border outline-none ${
                        resolvedIsDark
                          ? 'bg-slate-950 border-slate-700 text-white focus:border-sky-500'
                          : 'bg-white border-slate-300 text-slate-900 focus:border-sky-500'
                      }`}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsEditing(false)}
                    className={`px-4 py-1.5 rounded-full text-xs font-medium border ${
                      resolvedIsDark
                        ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                        : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    キャンセル
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingProfile}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-white disabled:opacity-50"
                  >
                    {isSavingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>保存する</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-2.5">
                <div>
                  <h2 className="text-lg sm:text-xl font-extrabold leading-tight">{displayName}</h2>
                  {userName && <p className="text-xs sm:text-sm text-slate-400">@{userName}</p>}
                  {profile?.nip05 && (
                    <p className="text-xs sm:text-sm text-sky-400 break-all mt-0.5">
                      {profile.nip05}
                    </p>
                  )}
                  {profile?.lud16 && (
                    <p className="inline-flex items-center gap-1 text-xs sm:text-sm text-amber-400 break-all mt-0.5">
                      <Zap className="w-3.5 h-3.5 shrink-0 fill-amber-400" />
                      <span>{profile.lud16}</span>
                    </p>
                  )}
                </div>

                {profile?.about && (
                  <p
                    className={`text-sm whitespace-pre-wrap break-words leading-relaxed ${
                      resolvedIsDark ? 'text-slate-200' : 'text-slate-800'
                    }`}
                  >
                    {profile.about}
                  </p>
                )}

                {websiteHref && (
                  <div className="pt-0.5">
                    <a
                      href={websiteHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs sm:text-sm text-sky-400 hover:underline break-all"
                    >
                      <Globe className="w-3.5 h-3.5 shrink-0" />
                      <span>{profile?.website}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </div>
                )}

                {badges.length > 0 && (
                  <div className="pt-2">
                    <div className="grid grid-cols-11 gap-1.5 items-center">
                      {displayedBadges.map((b) => {
                        const imgSrc = b.definition.thumb || b.definition.image;
                        const href = getYakitofuUrl(b.definition);
                        return (
                          <a
                            key={b.coordinate}
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            aria-label={b.definition.name}
                            title={
                              b.definition.description
                                ? `${b.definition.name} - ${b.definition.description}（Yakitofuで開く）`
                                : `${b.definition.name}（Yakitofuで開く）`
                            }
                            className={`aspect-square w-full rounded-full overflow-hidden border flex items-center justify-center transition hover:scale-105 ${
                              resolvedIsDark
                                ? 'bg-purple-500/15 border-purple-400/35 text-purple-200'
                                : 'bg-purple-50 border-purple-200 text-purple-900'
                            }`}
                          >
                            {imgSrc ? (
                              <img
                                src={imgSrc}
                                alt={b.definition.name}
                                className="w-full h-full object-cover"
                                onError={(e) => {
                                  e.currentTarget.style.display = 'none';
                                }}
                              />
                            ) : (
                              <Award className="w-3/5 h-3/5 text-purple-400" />
                            )}
                          </a>
                        );
                      })}

                      {hasOverflowBadges && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setIsBadgesExpanded(true);
                          }}
                          aria-label={`ほか${badges.length - (MAX_BADGE_SLOTS - 1)}個のバッジを2行目以降に表示`}
                          title={`ほか${badges.length - (MAX_BADGE_SLOTS - 1)}個のバッジを表示`}
                          className={`aspect-square w-full rounded-full border flex items-center justify-center font-mono font-bold leading-none select-none transition hover:scale-105 cursor-pointer ${
                            overflowBadgeCount >= 10
                              ? 'text-[9px] sm:text-[10px]'
                              : 'text-[11px] sm:text-xs'
                          } ${
                            resolvedIsDark
                              ? 'bg-white/[0.06] hover:bg-white/[0.12] border-slate-600 text-slate-200'
                              : 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                          }`}
                        >
                          +{overflowBadgeCount}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <p className="text-[11px] font-mono text-slate-500 break-all pt-1">{npub}</p>
              </div>
            )}
          </div>

          <div className={`border-t ${resolvedIsDark ? 'border-slate-800' : 'border-slate-200'}`}>
            <div
              className={`px-4 sm:px-6 py-2.5 text-xs font-bold border-b ${
                resolvedIsDark
                  ? 'border-slate-800 bg-[#0d131d] text-slate-300'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              投稿一覧
            </div>

            {isLoadingPosts ? (
              <div className="py-10 flex items-center justify-center text-slate-400 gap-2 text-sm">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>投稿を読み込み中...</span>
              </div>
            ) : posts.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                投稿が見つかりませんでした。
              </div>
            ) : (
              <div
                className={`divide-y ${resolvedIsDark ? 'divide-slate-800/80' : 'divide-slate-200'}`}
              >
                {posts.map((post) => (
                  <PostCardAny
                    key={post.id}
                    event={post}
                    post={post}
                    profiles={profilesMap}
                    auth={auth}
                    theme={resolvedTheme}
                    isDark={resolvedIsDark}
                    onOpenProfile={onOpenProfile}
                    onReply={onReply}
                    onSelectTag={onSelectTag}
                    onQuotePost={onQuotePost}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
