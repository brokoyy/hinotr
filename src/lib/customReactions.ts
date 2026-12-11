import type { AppMode } from '../types/nostr';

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

const RAW_PHANTOM_EMOJIS: Array<{ shortcode: string; url: string }> = [
  { shortcode: 'GDrainbow', url: 'https://image.nostr.build/4726d05fc5476eebaf6adfb32f991689baa6e116b8c98d5e4e3910681fc487c6.png' },
  { shortcode: 'GDred', url: 'https://image.nostr.build/5ce35114a4d1af584c9fbbaaa31cc8dcfde44f7901f8495c1d8bde1b6254f1e5.png' },
  { shortcode: 'GDorange', url: 'https://image.nostr.build/59245834928d280176b166031d66f757a5b362451b68c2f6c454862fe44f8065.png' },
  { shortcode: 'GDyellow', url: 'https://image.nostr.build/c63f0a01f94a432eb792cb964bd93920e28331a7043846e28d8e02155786b337.png' },
  { shortcode: 'GDgreen', url: 'https://image.nostr.build/0fadc33e0b289a435a17c011efd18fec2d50e6662f87aa9db505c68de5a55e18.png' },
  { shortcode: 'GDlightblue', url: 'https://image.nostr.build/dc1328651c34e572050d96fc99b7e5b3a22af9c45c3724575715605387673b63.png' },
  { shortcode: 'GDblue', url: 'https://image.nostr.build/7f7fcd242efeeb75e80cd53bf303240fad64acb7550356ef208b9739b22adfe6.png' },
  { shortcode: 'GDviolet', url: 'https://image.nostr.build/f4e59d9b40c28a1be62a9eeee04640daf928bfbee2256b3d8504c40ee851f737.png' },
  { shortcode: 'brotherhood', url: 'https://image.nostr.build/f7d6f33d2ed92c56f4734c419eaec5dba46d0855f4e97027afd0a837aff4aefd.png' },
];

const RAW_HINOTORI_EMOJIS: Array<{ shortcode: string; url: string }> = [
  { shortcode: 'RRred', url: 'https://image.nostr.build/376d90c6be16913a3923e9c9405f980e7462f0071a7cd575e7ba00dd548083b3.png' },
  { shortcode: 'RRorange', url: 'https://image.nostr.build/e59db1e69b6565df54b5126fdadae988b5f1d6087896f5cfc3f2bd43ea933eec.png' },
  { shortcode: 'RRyellow', url: 'https://image.nostr.build/e21d7cb0e260de91bff384d0cc79b2581bd68f87484291aff2495e43f3fd217d.png' },
  { shortcode: 'RRgreen', url: 'https://image.nostr.build/9824498117ec33566abc62280067ba21d952ba2f6ec0b08594df3a678fd6399d.png' },
  { shortcode: 'RRlightblue', url: 'https://image.nostr.build/e27fa5b32673db7c7508c409c620f10f20d9989e9dff04926a7cbe38e240a739.png' },
  { shortcode: 'RRblue', url: 'https://image.nostr.build/7a82c03ecaf8b2dfe2732d42d1e2aada5995a7996892bcc93d7327002917fb22.png' },
  { shortcode: 'RRviolet', url: 'https://image.nostr.build/addedd9daa82252c1fe2b37eed30eee47dea273c6f06c060b4d00d80f551cf9d.png' },
  { shortcode: "we'llbealright", url: 'https://image.nostr.build/c537ac68e93cf6c33f7b078a2f6099c72724d87759d721f6d6068a97de9079d0.png' },
  { shortcode: 'illumination', url: 'https://image.nostr.build/156bb9f71bf73f6983657a2b5a44f3079a6ccd76d4507cfcb8712058abeb6fbf.png' },
];

function mapToCustomReactions(
  items: Array<{ shortcode: string; url: string }>
): CustomReactionEmoji[] {
  return items.map((item) => ({
    shortcode: item.shortcode,
    content: `:${item.shortcode}:`,
    url: item.url,
    localFallbackUrl: `/emojis/${item.shortcode}.png`,
  }));
}

export const CUSTOM_REACTION_EMOJIS: CustomReactionEmoji[] =
  mapToCustomReactions(RAW_PHANTOM_EMOJIS);

export const HINOTORI_REACTION_EMOJIS: CustomReactionEmoji[] =
  mapToCustomReactions(RAW_HINOTORI_EMOJIS);

export const ALL_CUSTOM_REACTION_EMOJIS: CustomReactionEmoji[] = [
  ...CUSTOM_REACTION_EMOJIS,
  ...HINOTORI_REACTION_EMOJIS,
];

export function pickRandomCustomReaction(mode?: AppMode): CustomReactionEmoji {
  const poolList =
    mode === 'HINOTORI' ? HINOTORI_REACTION_EMOJIS : CUSTOM_REACTION_EMOJIS;
  const index = Math.floor(Math.random() * poolList.length);
  return poolList[index];
}

export function findCustomReactionByShortcode(
  shortcode?: string
): CustomReactionEmoji | undefined {
  if (!shortcode) return undefined;
  return ALL_CUSTOM_REACTION_EMOJIS.find((emoji) => emoji.shortcode === shortcode);
}

export function findCustomReactionByContent(
  content?: string
): CustomReactionEmoji | undefined {
  if (!content) return undefined;
  const trimmed = content.trim();
  const match = /^:([^:\s]+):$/.exec(trimmed);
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
  const shortcodeMatch = /^:([^:\s]+):$/.exec(trimmed);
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
