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
  hueDeg: number;
  building: Rgb;
  light: Rgb;
}

const renderedDataUrlCache = new Map<string, string>();
let baseImagePromise: Promise<HTMLImageElement> | null = null;

function clampByte(n: number): number {
  if (n <= 0) return 0;
  if (n >= 255) return 255;
  return Math.round(n);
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
  const sat = Math.max(0, Math.min(1, s));
  const light = Math.max(0, Math.min(1, l));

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

// RGB色相回転（夕焼けグラデーションと外周クリーム色を空の色相に合わせる用）
function rotateHueRgb(r: number, g: number, b: number, angleDeg: number): Rgb {
  const rad = (angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);

  const sq3 = Math.sqrt(1 / 3);
  const a11 = cosA + (1 - cosA) / 3;
  const a12 = (1 - cosA) / 3 - sq3 * sinA;
  const a13 = (1 - cosA) / 3 + sq3 * sinA;

  const a21 = (1 - cosA) / 3 + sq3 * sinA;
  const a22 = cosA + (1 - cosA) / 3;
  const a23 = (1 - cosA) / 3 - sq3 * sinA;

  const a31 = (1 - cosA) / 3 - sq3 * sinA;
  const a32 = (1 - cosA) / 3 + sq3 * sinA;
  const a33 = cosA + (1 - cosA) / 3;

  return {
    r: clampByte(r * a11 + g * a12 + b * a13),
    g: clampByte(r * a21 + g * a22 + b * a23),
    b: clampByte(r * a31 + g * a32 + b * a33),
  };
}

function buildPaletteForPubkey(pubkey: string): AvatarPalette {
  const seed = hashPubkey(pubkey);
  // 0度（元の夕焼け）も含め、朝・昼・夕・夜など多彩な空になるよう色相を決定
  const hueDeg = seed % 360;

  // 建物は視認性を保つためやや落ち着いたトーン、光は映える明るいトーンを補色・対比寄りで選定
  const buildingHue = (hueDeg + 145 + ((seed >>> 8) % 70)) % 360;
  const lightHue = (buildingHue + 165) % 360;

  return {
    hueDeg,
    building: hslToRgb(buildingHue, 0.45, 0.24),
    light: hslToRgb(lightHue, 0.92, 0.68),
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
    img.src = '/dummyicon.png';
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
  if (!ctx) return '/dummyicon.png';

  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(img, 0, 0, size, size);

  const imageData = ctx.getImageData(0, 0, size, size);
  const data = imageData.data;
  const palette = buildPaletteForPubkey(cacheKey);

  // 元画像の基準色：
  // 外周クリーム色 ≈ (242, 224, 168) / 建物茶色 ≈ (74, 42, 18) / 光シアン ≈ (0, 255, 255)
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3];
    if (alpha === 0) continue;

    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    // 1. シアン領域（光・窓・マンホール内部など）：BとGが高く、Rが低い
    const cyanStrength = Math.min(1, Math.max(0, (Math.min(g, b) - r * 0.45) / 140));

    // 2. 建物・シルエットの濃い茶色領域：Rが中〜低めでBが低く、明るさが低い
    const maxChannel = Math.max(r, g, b);
    const minChannel = Math.min(r, g, b);
    const isWarmDark = r > b + 12 && maxChannel < 135 && minChannel < 95;
    const buildingStrength = isWarmDark
      ? Math.min(1, Math.max(0, (135 - maxChannel) / 85))
      : 0;

    // 3. 外周クリーム色領域：高明度かつ暖色寄りの淡い色
    const isOuterCream = r > 205 && g > 185 && b > 125 && r >= b + 20;

    // 空・夕焼けグラデーションは色相回転で変化させる
    let nextRgb = rotateHueRgb(r, g, b, palette.hueDeg);

    // 外周クリーム色は空の色相に少し寄せつつ、明るさを保って輪郭をわかりやすくする
    if (isOuterCream) {
      const shiftedBorder = rotateHueRgb(r, g, b, palette.hueDeg * 0.65);
      nextRgb = {
        r: clampByte(shiftedBorder.r * 0.65 + 235 * 0.35),
        g: clampByte(shiftedBorder.g * 0.65 + 232 * 0.35),
        b: clampByte(shiftedBorder.b * 0.65 + 225 * 0.35),
      };
    }

    // 建物色とシアン光色を合成
    if (buildingStrength > 0) {
      nextRgb = {
        r: clampByte(nextRgb.r * (1 - buildingStrength) + palette.building.r * buildingStrength),
        g: clampByte(nextRgb.g * (1 - buildingStrength) + palette.building.g * buildingStrength),
        b: clampByte(nextRgb.b * (1 - buildingStrength) + palette.building.b * buildingStrength),
      };
    }

    if (cyanStrength > 0) {
      // 元シアンの明るさニュアンスも少し残して立体感をキープ
      const brightnessFactor = 0.78 + (Math.min(g, b) / 255) * 0.28;
      const targetLight = {
        r: clampByte(palette.light.r * brightnessFactor),
        g: clampByte(palette.light.g * brightnessFactor),
        b: clampByte(palette.light.b * brightnessFactor),
      };
      nextRgb = {
        r: clampByte(nextRgb.r * (1 - cyanStrength) + targetLight.r * cyanStrength),
        g: clampByte(nextRgb.g * (1 - cyanStrength) + targetLight.g * cyanStrength),
        b: clampByte(nextRgb.b * (1 - cyanStrength) + targetLight.b * cyanStrength),
      };
    }

    data[i] = nextRgb.r;
    data[i + 1] = nextRgb.g;
    data[i + 2] = nextRgb.b;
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
  const [src, setSrc] = useState<string>(() => renderedDataUrlCache.get(pubkey) || '/dummyicon.png');

  useEffect(() => {
    let active = true;
    const cached = renderedDataUrlCache.get(pubkey);
    if (cached) {
      setSrc(cached);
      return;
    }

    setSrc('/dummyicon.png');
    generateColoredDummyIcon(pubkey)
      .then((generatedUrl) => {
        if (active) {
          setSrc(generatedUrl);
        }
      })
      .catch(() => {
        if (active) {
          setSrc('/dummyicon.png');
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
