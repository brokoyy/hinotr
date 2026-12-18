import React, { useState, useEffect, memo } from 'react';

interface DummyAvatarProps {
  pubkey: string;
  alt?: string;
  className?: string;
  onClick?: (e: React.MouseEvent) => void;
  title?: string;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface AvatarPalette {
  circle: Rgb;
  text: Rgb;
  artwork: Rgb;
}

const BASE_DUMMY_IMAGE_SRC = '/dummyicon.png';
const renderedDataUrlCache = new Map<string, string>();
let baseImagePromise: Promise<HTMLImageElement> | null = null;

function clampByte(n: number): number {
  if (n <= 0) return 0;
  if (n >= 255) return 255;
  return Math.round(n);
}

function clamp01(n: number): number {
  if (n <= 0) return 0;
  if (n >= 1) return 1;
  return n;
}

function hashPubkey(pubkey: string): number {
  let h = 2166136261;
  const input = pubkey || 'default';
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp01(s);
  const light = clamp01(l);

  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;

  let rPrime = 0;
  let gPrime = 0;
  let bPrime = 0;

  if (hue < 60) {
    rPrime = c;
    gPrime = x;
  } else if (hue < 120) {
    rPrime = x;
    gPrime = c;
  } else if (hue < 180) {
    gPrime = c;
    bPrime = x;
  } else if (hue < 240) {
    gPrime = x;
    bPrime = c;
  } else if (hue < 300) {
    rPrime = x;
    bPrime = c;
  } else {
    rPrime = c;
    bPrime = x;
  }

  return {
    r: clampByte((rPrime + m) * 255),
    g: clampByte((gPrime + m) * 255),
    b: clampByte((bPrime + m) * 255),
  };
}

function buildPaletteForPubkey(pubkey: string): AvatarPalette {
  const seed = hashPubkey(pubkey);

  // 3パーツ（丸・文字・絵柄）が混ざりにくく、かつ毎回違う組み合わせになるよう色相を分離
  const circleHue = seed % 360;
  const textOffset = 95 + ((seed >>> 8) % 120); // 95〜214度
  const artworkOffset = 195 + ((seed >>> 16) % 120); // 195〜314度

  const textHue = (circleHue + textOffset) % 360;
  const artworkHue = (circleHue + artworkOffset) % 360;

  const circleSat = 0.52 + (((seed >>> 20) % 28) / 100); // 0.52〜0.79
  const circleLight = 0.68 + (((seed >>> 24) % 14) / 100); // 0.68〜0.81

  const textSat = 0.72 + (((seed >>> 4) % 22) / 100); // 0.72〜0.93
  const textLight = 0.42 + (((seed >>> 10) % 16) / 100); // 0.42〜0.57

  const artworkSat = 0.58 + (((seed >>> 14) % 26) / 100); // 0.58〜0.83
  const artworkLight = 0.28 + (((seed >>> 22) % 16) / 100); // 0.28〜0.43

  return {
    circle: hslToRgb(circleHue, circleSat, circleLight),
    text: hslToRgb(textHue, textSat, textLight),
    artwork: hslToRgb(artworkHue, artworkSat, artworkLight),
  };
}

function mixRgb(base: Rgb, target: Rgb, factor: number): Rgb {
  const t = clamp01(factor);
  return {
    r: clampByte(base.r * (1 - t) + target.r * t),
    g: clampByte(base.g * (1 - t) + target.g * t),
    b: clampByte(base.b * (1 - t) + target.b * t),
  };
}

function getBaseDummyImage(): Promise<HTMLImageElement> {
  if (baseImagePromise) return baseImagePromise;

  baseImagePromise = new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = (err) => {
      baseImagePromise = null;
      reject(err);
    };
    img.src = BASE_DUMMY_IMAGE_SRC;
  });

  return baseImagePromise;
}

async function generateColoredDummyIcon(pubkey: string): Promise<string> {
  const cacheKey = pubkey || 'default';
  const cached = renderedDataUrlCache.get(cacheKey);
  if (cached) return cached;

  const img = await getBaseDummyImage();
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return BASE_DUMMY_IMAGE_SRC;

  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(img, 0, 0, size, size);

  const imageData = ctx.getImageData(0, 0, size, size);
  const data = imageData.data;
  const palette = buildPaletteForPubkey(cacheKey);

  // 基準色：
  // 1. 絵柄（花・茎・葉＋hinotr）: 緑系（g が高く r, b が低い）＋ hinotr 領域の緑寄り滲み
  // 2. 円周文字: 水色/シアン系（b が高く r が低い）
  // 3. 丸（背景円）: サーモン/ピーチ系
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3];
    if (alpha === 0) continue;

    const pixelIndex = i >> 2;
    const x = pixelIndex % size;
    const y = Math.floor(pixelIndex / size);

    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const chroma = maxC - minC;
    const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

    // 花の細い白線・ハイライトは維持
    const isHighlightWhite = luma > 0.84 && chroma < 38;
    if (isHighlightWhite) continue;

    const isHinotrBand = y >= size * 0.55 && y <= size * 0.82 && x >= size * 0.18 && x <= size * 0.82;
    const rawArtworkScore = clamp01(((g - r) * 0.7 + (g - b) * 0.5) / 65);
    const artworkScore = isHinotrBand
      ? Math.max(rawArtworkScore, clamp01(((g - r) * 0.5 + (g - b) * 0.35) / 45))
      : rawArtworkScore;
    const textScore = isHinotrBand
      ? 0
      : clamp01(((b - r) * 0.75 + (b - g) * 0.25) / 65);

    const shadeFactor = clamp01(0.68 + luma * 0.55);

    if (artworkScore > 0.2) {
      const shaded = {
        r: clampByte(palette.artwork.r * shadeFactor),
        g: clampByte(palette.artwork.g * shadeFactor),
        b: clampByte(palette.artwork.b * shadeFactor),
      };
      const next = mixRgb({ r, g, b }, shaded, artworkScore);
      data[i] = next.r;
      data[i + 1] = next.g;
      data[i + 2] = next.b;
    } else if (textScore > 0.25) {
      const shaded = {
        r: clampByte(palette.text.r * shadeFactor),
        g: clampByte(palette.text.g * shadeFactor),
        b: clampByte(palette.text.b * shadeFactor),
      };
      const next = mixRgb({ r, g, b }, shaded, textScore);
      data[i] = next.r;
      data[i + 1] = next.g;
      data[i + 2] = next.b;
    } else {
      const shaded = {
        r: clampByte(palette.circle.r * shadeFactor),
        g: clampByte(palette.circle.g * shadeFactor),
        b: clampByte(palette.circle.b * shadeFactor),
      };
      const next = mixRgb({ r, g, b }, shaded, 0.92);
      data[i] = next.r;
      data[i + 1] = next.g;
      data[i + 2] = next.b;
    }
  }

  ctx.putImageData(imageData, 0, 0);
  const url = canvas.toDataURL('image/png');
  renderedDataUrlCache.set(cacheKey, url);
  return url;
}

function DummyAvatarInner({
  pubkey,
  alt = '',
  className = 'w-10 h-10 rounded-full object-cover',
  onClick,
  title,
}: DummyAvatarProps) {
  const [src, setSrc] = useState<string>(
    () => renderedDataUrlCache.get(pubkey) || BASE_DUMMY_IMAGE_SRC
  );

  useEffect(() => {
    let active = true;
    const cached = renderedDataUrlCache.get(pubkey);
    if (cached) {
      setSrc(cached);
      return;
    }

    setSrc(BASE_DUMMY_IMAGE_SRC);
    generateColoredDummyIcon(pubkey)
      .then((generatedUrl) => {
        if (active) {
          setSrc(generatedUrl);
        }
      })
      .catch(() => {
        if (active) {
          setSrc(BASE_DUMMY_IMAGE_SRC);
        }
      });

    return () => {
      active = false;
    };
  }, [pubkey]);

  return (
    <img
      src={src}
      alt={alt}
      title={title}
      decoding="async"
      onClick={onClick}
      className={className}
    />
  );
}

export const DummyAvatar = memo(DummyAvatarInner);
