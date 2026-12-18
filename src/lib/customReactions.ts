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
  { shortcode: 'GDrainbow', url: 'https://image.nostr.build/4a6e3c9b379c405c649d4b6424d298490f132764535b7cb867909b4bf6254e4c.png' },
  { shortcode: 'GDred', url: 'https://image.nostr.build/1377b4c594deac57bf1e49ddc879ffe74aeb637f04893485dc75a67cc812afc7.png' },
  { shortcode: 'GDorange', url: 'https://image.nostr.build/67640a2532267275519a13610d090e7cf3ca77f0989594d203eab8dd3adeb36a.png' },
  { shortcode: 'GDyellow', url: 'https://image.nostr.build/a9ec64da609d1f486f038426af7c648c53f755a45785d45ecc16980fcf4bcb84.png' },
  { shortcode: 'GDgreen', url: 'https://image.nostr.build/8d318a8610816cc4ec8000925a5807b97f532a263faf0b3476df183ac1bae5e2.png' },
  { shortcode: 'GDlightblue', url: 'https://image.nostr.build/2906c75e1ade37098ad7fa9d400c2359bd0f45e5e038e127f856f3f4d7ee89e0.png' },
  { shortcode: 'GDblue', url: 'https://image.nostr.build/d7d9975b46ab7974080dae77da0b1950433bc3d5dc2032dc851c9f346d797457.png' },
  { shortcode: 'GDviolet', url: 'https://image.nostr.build/c9d76900b540a4db6a5da34f299e01075a4756f46ab60a9435f73409debb4b0c.png' },
  { shortcode: "we'llbealright", url: 'https://image.nostr.build/7e6acf427793796de83bf42d71e87f0250a8d3972f8479ce4f3334f6ca01d2df.png' },
];

const RAW_HINOTORI_EMOJIS: Array<{ shortcode: string; url: string }> = [
  { shortcode: 'RRred', url: 'https://image.nostr.build/1bbc8df1e1c46fedb460d9b69030a2573404b9cc922afa8d408d032e750774a8.png' },
  { shortcode: 'RRorange', url: 'https://image.nostr.build/cd6cbf6fecafbbaedb6b696ee4d977bc339619c0b87507f8db3bf071bc43ad6e.png' },
  { shortcode: 'RRyellow', url: 'https://image.nostr.build/bbba4ebd97c3e35203d65be705a8bcc0c956fbc93b5f29b81d1e76d9f65bd9a1.png' },
  { shortcode: 'RRgreen', url: 'https://image.nostr.build/75e22a06ed2a11baac9c236f7aef03805bfcd7d76f2b480d0dac05756b682920.png' },
  { shortcode: 'RRlightblue', url: 'https://image.nostr.build/32c0a883edb924c4d6d47bd02c3266ef4c5f537d095d71d01f0edcf158236154.png' },
  { shortcode: 'RRblue', url: 'https://image.nostr.build/0ab883d8d12684981648d33ae7636f569166a4a1cc50654d7274f98bfcdd20f9.png' },
  { shortcode: 'RRviolet', url: 'https://image.nostr.build/ee01bcb6d0b36d6bc06bee1d14386ddf105a3158f21927fd165b9e734af74ab3.png' },
  { shortcode: 'RRmeisai', url: 'https://image.nostr.build/d45b080bb3194b436310ea9b083c815aa0dd818180f68ef36b7d61966b990d40.png' },
  { shortcode: 'TyphoonNo15', url: 'https://image.nostr.build/c4e672dc8f3f558691772edf543cdcfcf04e8b9ede6cb5110306372d9bb8f8e3.png' },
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
