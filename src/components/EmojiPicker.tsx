import React, { useState, useEffect, useRef, useMemo } from 'react';
import compactEmojis from 'emojibase-data/en/compact.json';
import type { Theme } from '../types/nostr';
import { CUSTOM_REACTION_EMOJIS } from '../lib/customReactions';

interface EmojiPickerProps {
  onSelect: (emoji: string) => void;
  onClose: () => void;
  theme: Theme;
  pubkey?: string | null;
}

interface CompactEmojiItem {
  unicode: string;
  group?: number;
  order?: number;
}

interface Category {
  name: string;
  icon: string | React.ReactNode;
  groups?: number[];
  isFrequent?: boolean;
  isCustom?: boolean;
}

const GRAINBOW_DEF = CUSTOM_REACTION_EMOJIS.find((e) => e.shortcode === 'GDrainbow');
const GRAINBOW_ICON_SRC = GRAINBOW_DEF?.url || GRAINBOW_DEF?.localFallbackUrl || '/emojis/GDrainbow.png';
const GRAINBOW_FALLBACK_SRC = GRAINBOW_DEF?.localFallbackUrl || '/emojis/GDrainbow.png';

const CATEGORY_DEFS: Category[] = [
  { name: 'よく使う', icon: '🕒', isFrequent: true },
  {
    name: 'カスタム絵文字',
    icon: (
      <img
        src={GRAINBOW_ICON_SRC}
        alt="GDrainbow"
        className="w-4 h-4 object-contain"
        onError={(e) => {
          if (e.currentTarget.src !== window.location.origin + GRAINBOW_FALLBACK_SRC) {
            e.currentTarget.src = GRAINBOW_FALLBACK_SRC;
          }
        }}
      />
    ),
    isCustom: true,
  },
  { name: '顔・感情', icon: '😀', groups: [0] },
  { name: '人物・身体', icon: '👋', groups: [1] },
  { name: '動物・自然', icon: '🐶', groups: [3, 4] },
  { name: '食べ物・飲み物', icon: '🍎', groups: [5] },
  { name: 'アクティビティ', icon: '⚽', groups: [7] },
  { name: '旅行・乗り物', icon: '🚗', groups: [2, 6] },
  { name: 'オブジェクト・記号', icon: '💡', groups: [8, 9] },
];

const STORAGE_KEY_PREFIX = 'hinotr_frequent_emojis_';
const DEFAULT_FREQUENT: string[] = [];

export const EmojiPicker: React.FC<EmojiPickerProps> = ({
  onSelect,
  onClose,
  theme,
  pubkey,
}) => {
  const [activeTab, setActiveTab] = useState(0);
  const [frequentEmojis, setFrequentEmojis] = useState<string[]>(DEFAULT_FREQUENT);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const categoryRefs = useRef<(HTMLDivElement | null)[]>([]);
  const isInternalScrolling = useRef(false);

  const isDark = theme === 'dark';
  const storageKey = `${STORAGE_KEY_PREFIX}${pubkey || 'default'}`;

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
    if (targetEl && scrollContainerRef.current) {
      isInternalScrolling.current = true;
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setTimeout(() => {
        isInternalScrolling.current = false;
      }, 300);
    }
  };

  const handleScroll = () => {
    if (isInternalScrolling.current) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const containerTop = container.getBoundingClientRect().top;

    let currentIdx = 0;
    categoryRefs.current.forEach((el, idx) => {
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rect.top - containerTop <= 40) {
          currentIdx = idx;
        }
      }
    });
    setActiveTab(currentIdx);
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
            {cat.icon}
          </button>
        ))}
      </div>

      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="p-3 h-60 overflow-y-auto space-y-4 scroll-smooth"
      >
        {CATEGORY_DEFS.map((cat, idx) => {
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

              {cat.isCustom ? (
                <div className="grid grid-cols-4 gap-2">
                  {CUSTOM_REACTION_EMOJIS.map((custom) => {
                    const imgSrc = custom.url || custom.localFallbackUrl;
                    return (
                      <button
                        key={custom.shortcode}
                        type="button"
                        onClick={() => handleSelectValue(custom.content)}
                        title={custom.content}
                        className={`h-11 flex items-center justify-center rounded-lg transition ${
                          isDark ? 'hover:bg-gray-700' : 'hover:bg-gray-100'
                        }`}
                      >
                        <img
                          src={imgSrc}
                          alt={custom.content}
                          className="w-7 h-7 object-contain"
                          onError={(e) => {
                            if (
                              custom.localFallbackUrl &&
                              e.currentTarget.src !==
                                window.location.origin + custom.localFallbackUrl
                            ) {
                              e.currentTarget.src = custom.localFallbackUrl;
                            }
                          }}
                        />
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-7 gap-1">
                  {(cat.isFrequent ? frequentEmojis : groupedEmojisByIndex[idx] || []).map(
                    (emoji, eIdx) => (
                      <button
                        key={`${cat.name}-${eIdx}-${emoji}`}
                        type="button"
                        onClick={() => handleSelectValue(emoji)}
                        className={`h-8 w-8 flex items-center justify-center text-lg rounded-lg transition ${
                          isDark ? 'hover:bg-gray-700' : 'hover:bg-gray-100'
                        }`}
                      >
                        {emoji}
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
