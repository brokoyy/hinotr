export interface CustomReactionEmoji {
  shortcode: string;
  content: string;
  url: string;
  localFallbackUrl: string;
}

export interface StoredReactionInfo {
  shortcode?: string;
  content: string;
  url?: string;
  localFallbackUrl?: string;
}

const RAW_CUSTOM_EMOJIS: Array<{ shortcode: string; url: string }> = [
  { shortcode: 'GDrainbow', url: 'https://image.nostr.build/4726d05fc5476eebaf6adfb32f991689baa6e116b8c98d5e4e3910681fc487c6.png' },
  { shortcode: 'GDred', url: 'https://image.nostr.build/5ce35114a4d1af584c9fbbaaa31cc8dcfde44f7901f8495c1d8bde1b6254f1e5.png' },
  { shortcode: 'GDorange', url: 'https://image.nostr.build/59245834928d280176b166031d66f757a5b362451b68c2f6c454862fe44f8065.png' },
  { shortcode: 'GDyellow', url: 'https://image.nostr.build/c63f0a01f94a432eb792cb964bd93920e28331a7043846e28d8e02155786b337.png' },
  { shortcode: 'GDgreen', url: 'https://image.nostr.build/0fadc33e0b289a435a17c011efd18fec2d50e6662f87aa9db505c68de5a55e18.png' },
  { shortcode: 'GDlightblue', url: 'https://image.nostr.build/dc1328651c34e572050d96fc99b7e5b3a22af9c45c3724575715605387673b63.png' },
  { shortcode: 'GDblue', url: 'https://image.nostr.build/7f7fcd242efeeb75e80cd53bf303240fad64acb7550356ef208b9739b22adfe6.png' },
  { shortcode: 'GDviolet', url: 'https://image.nostr.build/f4e59d9b40c28a1be62a9eeee04640daf928bfbee2256b3d8504c40ee851f737.png' },
];

export const CUSTOM_REACTION_EMOJIS: CustomReactionEmoji[] = RAW_CUSTOM_EMOJIS.map((item) => ({
  shortcode: item.shortcode,
  content: `:${item.shortcode}:`,
  url: item.url,
  localFallbackUrl: `/emojis/${item.shortcode}.png`,
}));

export function pickRandomCustomReaction(): CustomReactionEmoji {
  const index = Math.floor(Math.random() * CUSTOM_REACTION_EMOJIS.length);
  return CUSTOM_REACTION_EMOJIS[index];
}

export function findCustomReactionByShortcode(shortcode?: string): CustomReactionEmoji | undefined {
  if (!shortcode) return undefined;
  return CUSTOM_REACTION_EMOJIS.find((emoji) => emoji.shortcode === shortcode);
}

export function findCustomReactionByContent(content?: string): CustomReactionEmoji | undefined {
  if (!content) return undefined;
  const trimmed = content.trim();
  const match = /^:([A-Za-z0-9_-]+):$/.exec(trimmed);
  if (!match) return undefined;
  return findCustomReactionByShortcode(match[1]);
}

export function serializeStoredReaction(info: StoredReactionInfo): string {
  return JSON.stringify(info);
}

export function parseStoredReaction(raw: string | null): StoredReactionInfo | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && typeof parsed.content === 'string') {
      return {
        shortcode: parsed.shortcode,
        content: parsed.content,
        url: parsed.url,
        localFallbackUrl: parsed.localFallbackUrl,
      };
    }
  } catch {}

  const matchedCustom = findCustomReactionByContent(raw);
  if (matchedCustom) {
    return {
      shortcode: matchedCustom.shortcode,
      content: matchedCustom.content,
      url: matchedCustom.url,
      localFallbackUrl: matchedCustom.localFallbackUrl,
    };
  }

  return { content: raw };
}

export function resolveReactionImageUrl(
  content: string,
  tags?: string[][],
  preferLocalFallback = false
): string | undefined {
  const trimmed = (content || '').trim();
  const shortcodeMatch = /^:([A-Za-z0-9_-]+):$/.exec(trimmed);
  const shortcode = shortcodeMatch?.[1];

  const customDef = findCustomReactionByShortcode(shortcode);
  if (preferLocalFallback && customDef?.localFallbackUrl) {
    return customDef.localFallbackUrl;
  }

  if (Array.isArray(tags) && shortcode) {
    const tagMatch = tags.find((t) => t[0] === 'emoji' && t[1] === shortcode && t[2]);
    if (tagMatch?.[2]) return tagMatch[2];
  }

  if (customDef?.url) return customDef.url;
  return customDef?.localFallbackUrl;
}
