import React, { useState, useEffect, useRef, useMemo } from 'react';
import compactEmojis from 'emojibase-data/en/compact.json';
import type { AppMode, Theme } from '../types/nostr';
import {
  CUSTOM_REACTION_EMOJIS,
  HINOTORI_REACTION_EMOJIS,
  findCustomReactionByContent,
} from '../lib/customReactions';

interface EmojiPickerProps {
  onSelect: (emoji: string) => void;
  onClose: () => void;
  theme: Theme;
  pubkey?: string | null;
  mode?: AppMode;
}

interface CompactEmojiItem {
  unicode: string;
  group?: number;
  order?: number;
}

interface Category {
  name: string;
  icon: (mode?: AppMode) => string | React.ReactNode;
  groups?: number[];
  isFrequent?: boolean;
  isCustom?: boolean;
}

function getCustomTabIcon(mode?: AppMode) {
  const list =
    mode === 'HINOTORI' ? HINOTORI_REACTION_EMOJIS : CUSTOM_REACTION_EMOJIS;
  const primaryDef =
    mode === 'HINOTORI'
      ? list.find((e) => e.shortcode === 'RRred') || list[0]
      : list.find((e) => e.shortcode === 'GDrainbow') || list[0];

  const iconSrc =
    primaryDef?.url || primaryDef?.localFallbackUrl || '/emojis/GDrainbow.png';
  const fallbackSrc = primaryDef?.localFallbackUrl || '/emojis/GDrainbow.png';

  return (
    <img
      src={iconSrc}
      alt={primaryDef?.shortcode || 'custom'}
      className="w-4 h-4 object-contain"
      onError={(e) => {
        if (e.currentTarget.src !== window.location.origin + fallbackSrc) {
          e.currentTarget.src = fallbackSrc;
        }
      }}
    />
  );
}

// emojibase 公式グループ番号に合わせたマッピング:
// 0: Smileys & Emotion, 1: People & Body, 3: Animals & Nature,
// 4: Food & Drink, 5: Travel & Places, 6: Activities, 7: Objects, 8: Symbols, 9: Flags
const CATEGORY_DEFS: Category[] = [
  { name: 'よく使う', icon: () => '🕒', isFrequent: true },
  {
    name: 'カスタム絵文字',
    icon: (m) => getCustomTabIcon(m),
    isCustom: true,
  },
  { name: '顔・感情', icon: () => '😀', groups: [0] },
  { name: '人物・身体', icon: () => '👋', groups: [1] },
  { name: '動物・自然', icon: () => '🐶', groups: [3] },
  { name: '食べ物・飲み物', icon: () => '🍎', groups: [4] },
  { name: '旅行・乗り物', icon: () => '🚗', groups: [5] },
  { name: 'アクティビティ', icon: () => '⚽', groups: [6] },
  { name: 'オブジェクト・記号', icon: () => '💡', groups: [7, 8, 9] },
];

const STORAGE_KEY_PREFIX = 'hinotr_frequent_emojis_';
const DEFAULT_FREQUENT: string[] = [];

export const EmojiPicker: React.FC<EmojiPickerProps> = ({
  onSelect,
  onClose,
  theme,
  pubkey,
  mode = 'PHANTOM',
}) => {
  const [activeTab, setActiveTab] = useState(0);
  const [frequentEmojis, setFrequentEmojis] = useState<string[]>(DEFAULT_FREQUENT);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const categoryRefs = useRef<(HTMLDivElement | null)[]>([]);
  const isInternalScrolling = useRef(false);
  const scrollTimerRef = useRef<number | null>(null);

  const isDark = theme === 'dark';
  const storageKey = `${STORAGE_KEY_PREFIX}${pubkey || 'default'}`;

  const activeCustomEmojis = useMemo(
    () => (mode === 'HINOTORI' ? HINOTORI_REACTION_EMOJIS : CUSTOM_REACTION_EMOJIS),
    [mode]
  );

  const groupedEmojisByIndex = useMemo(() => {
    const items = compactEmojis as CompactEmojiItem[];

    return CATEGORY_DEFS.map((cat) => {
      if (cat.isFrequent || cat.isCustom || !cat.groups) return [];

      return items
        .filter((item) => item.group !== undefined && cat.groups!.includes(item.group))
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((item) => item.unicode);
    });
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setFrequentEmojis(parsed);
          return;
        }
      }
    } catch {}
    setFrequentEmojis(DEFAULT_FREQUENT);
  }, [storageKey]);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
      }
    };
  }, []);

  const handleSelectValue = (valueToInsert: string) => {
    onSelect(valueToInsert);
    setFrequentEmojis((prev) => {
      const updated = [valueToInsert, ...prev.filter((e) => e !== valueToInsert)].slice(0, 28);
      try {
        localStorage.setItem(storageKey, JSON.stringify(updated));
      } catch {}
      return updated;
    });
    onClose();
  };

  const handleTabClick = (idx: number) => {
    setActiveTab(idx);
    const targetEl = categoryRefs.current[idx];
    const container = scrollContainerRef.current;
    if (targetEl && container) {
      isInternalScrolling.current = true;
      const targetTop = targetEl.offsetTop - container.offsetTop;
      container.scrollTo({
        top: Math.max(0, targetTop),
        behavior: 'smooth',
      });

      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
      }
      scrollTimerRef.current = window.setTimeout(() => {
        isInternalScrolling.current = false;
      }, 450);
    }
  };

  const handleScroll = () => {
    if (isInternalScrolling.current) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const currentScrollTop = container.scrollTop;
    let currentIdx = 0;

    categoryRefs.current.forEach((el, idx) => {
      if (!el) return;
      const elTop = el.offsetTop - container.offsetTop;
      if (elTop <= currentScrollTop + 24) {
        currentIdx = idx;
      }
    });

    setActiveTab(currentIdx);
  };

  const renderEmojiButtonContent = (item: string) => {
    const custom = findCustomReactionByContent(item);
    if (custom) {
      const imgSrc = custom.url || custom.localFallbackUrl;
      return (
        <img
          src={imgSrc}
          alt={custom.content}
          className="w-5 h-5 object-contain"
          onError={(e) => {
            if (
              custom.localFallbackUrl &&
              e.currentTarget.src !== window.location.origin + custom.localFallbackUrl
            ) {
              e.currentTarget.src = custom.localFallbackUrl;
            }
          }}
        />
      );
    }
    return item;
  };

  return (
    <div
      className={`absolute bottom-12 left-0 w-80 rounded-2xl shadow-2xl border flex flex-col z-50 overflow-hidden ${
        isDark
          ? 'bg-gray-800 border-gray-700 text-gray-100'
          : 'bg-white border-gray-200 text-gray-900'
      }`}
    >
      <div
        className={`flex items-center justify-around px-1 py-2 border-b ${
          isDark ? 'bg-gray-900/50 border-gray-700' : 'bg-gray-50 border-gray-200'
        }`}
      >
        {CATEGORY_DEFS.map((cat, idx) => (
          <button
            key={cat.name}
            type="button"
            onClick={() => handleTabClick(idx)}
            title={cat.name}
            className={`p-1.5 rounded-xl text-base flex items-center justify-center transition ${
              activeTab === idx
                ? isDark
                  ? 'bg-gray-700 text-white font-bold scale-110'
                  : 'bg-gray-200 text-gray-900 font-bold shadow-2xs scale-110'
                : 'opacity-60 hover:opacity-100'
            }`}
          >
            {cat.icon(mode)}
          </button>
        ))}
      </div>

      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="p-3 h-60 overflow-y-auto space-y-4 scroll-smooth"
      >
        {CATEGORY_DEFS.map((cat, idx) => {
          const itemsToDisplay = cat.isCustom
            ? activeCustomEmojis.map((c) => c.content)
            : cat.isFrequent
              ? frequentEmojis
              : groupedEmojisByIndex[idx] || [];

          return (
            <div
              key={cat.name}
              ref={(el) => {
                categoryRefs.current[idx] = el;
              }}
            >
              <div className="text-[11px] font-bold text-gray-400 dark:text-gray-500 mb-1.5 px-1">
                {cat.name}
              </div>

              <div className="grid grid-cols-7 gap-1">
                {itemsToDisplay.map((item, eIdx) => {
                  const custom = findCustomReactionByContent(item);
                  return (
                    <button
                      key={`${cat.name}-${eIdx}-${item}`}
                      type="button"
                      onClick={() => handleSelectValue(item)}
                      title={custom ? custom.content : item}
                      className={`h-8 w-8 flex items-center justify-center text-lg rounded-lg transition ${
                        isDark ? 'hover:bg-gray-700' : 'hover:bg-gray-100'
                      }`}
                    >
                      {renderEmojiButtonContent(item)}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
