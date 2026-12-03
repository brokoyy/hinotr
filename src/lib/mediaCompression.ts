export interface MediaCompressionSettings {
  compressImage: boolean; // デフォルト: true（短辺1024px）
  compressVideo: boolean; // デフォルト: true（長辺640px）
}

const STORAGE_KEY = 'hinotr_media_compression_v1';
const MAX_IMAGE_SHORT_SIDE = 1024;
const MAX_VIDEO_LONG_SIDE = 640;

export const DEFAULT_MEDIA_COMPRESSION: MediaCompressionSettings = {
  compressImage: true,
  compressVideo: true,
};

export function loadMediaCompressionSettings(): MediaCompressionSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_MEDIA_COMPRESSION;
    const parsed = JSON.parse(raw);
    return {
      compressImage:
        typeof parsed.compressImage === 'boolean'
          ? parsed.compressImage
          : DEFAULT_MEDIA_COMPRESSION.compressImage,
      compressVideo:
        typeof parsed.compressVideo === 'boolean'
          ? parsed.compressVideo
          : DEFAULT_MEDIA_COMPRESSION.compressVideo,
    };
  } catch {
    return DEFAULT_MEDIA_COMPRESSION;
  }
}

export function saveMediaCompressionSettings(settings: MediaCompressionSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ストレージ制限時などは無視
  }
}

// 画像圧縮：短い辺を 1024px 以内に収める（アスペクト比維持・拡大なし）
export async function compressImageFile(
  file: File,
  enabled: boolean
): Promise<File> {
  if (!enabled || !file.type.startsWith('image/') || file.type === 'image/gif') {
    return file;
  }

  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = bitmap;
    const shortSide = Math.min(width, height);

    if (shortSide <= MAX_IMAGE_SHORT_SIDE) {
      return file;
    }

    const scale = MAX_IMAGE_SHORT_SIDE / shortSide;
    const targetWidth = Math.round(width * scale);
    const targetHeight = Math.round(height * scale);

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);

    const outputType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const quality = outputType === 'image/jpeg' ? 0.85 : undefined;

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, outputType, quality)
    );
    if (!blob) return file;

    const ext = outputType === 'image/png' ? 'png' : 'jpg';
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
    return new File([blob], `${baseName}.${ext}`, { type: outputType });
  } finally {
    bitmap.close();
  }
}

// 動画圧縮：長い辺を 640px 想定（WASM等のエンコーダ導入時にここへ実装）
export async function compressVideoFile(
  file: File,
  enabled: boolean
): Promise<File> {
  if (!enabled || !file.type.startsWith('video/')) {
    return file;
  }
  // 現状は元ファイルを返却（必要に応じて ffmpeg.wasm 等で MAX_VIDEO_LONG_SIDE=640 へ縮小処理を追加）
  void MAX_VIDEO_LONG_SIDE;
  return file;
}
