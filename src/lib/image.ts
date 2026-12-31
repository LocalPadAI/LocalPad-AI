/** Token images are redrawn on this device, which drops location, camera and any other metadata. */
export const IMAGE_LIMITS = { sourceBytes: 10 * 1024 * 1024, side: 512, bytes: 256 * 1024, pixels: 60_000_000 } as const;
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';

export type PreparedImage = { blob: Blob; width: number; height: number };
export type ImageResult = { ok: true; image: PreparedImage } | { ok: false; message: string };

/** Reads the first bytes, because a file name or a declared type can say anything. */
export function sniffImage(head: Uint8Array): 'png' | 'jpeg' | 'webp' | 'gif' | null {
  const text = String.fromCharCode(...head.slice(0, 12));
  if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
  if (text.startsWith('\xff\xd8\xff')) return 'jpeg';
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'webp';
  if (text.startsWith('GIF87a') || text.startsWith('GIF89a')) return 'gif';
  return null;
}

export function fitWithin(width: number, height: number, side: number): { width: number; height: number } {
  const scale = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export async function prepareImage(file: Blob): Promise<ImageResult> {
  if (file.size > IMAGE_LIMITS.sourceBytes) return { ok: false, message: `This image is ${(file.size / 1048576).toFixed(1)} MB. Choose one under 10 MB.` };
  const kind = sniffImage(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (!kind) return { ok: false, message: 'LocalPad cannot use this kind of file. Choose a PNG, JPEG, WebP or GIF.' };
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return { ok: false, message: 'This image is damaged and cannot be opened. Try another file.' };
  try {
    if (bitmap.width * bitmap.height > IMAGE_LIMITS.pixels) return { ok: false, message: 'This image has too many pixels to open here. Choose a smaller one.' };
    let side: number = IMAGE_LIMITS.side;
    for (let attempt = 0; attempt < 5; attempt++) {
      const size = fitWithin(bitmap.width, bitmap.height, side);
      const blob = await draw(bitmap, size.width, size.height, 0.88 - attempt * 0.12);
      if (!blob) break;
      if (blob.size <= IMAGE_LIMITS.bytes) return { ok: true, image: { blob, ...size } };
      if (attempt > 0) side = Math.round(side * 0.75);
    }
    return { ok: false, message: 'This image could not be made small enough. Choose a simpler one.' };
  } finally {
    bitmap.close();
  }
}

/** Safari cannot write WebP and answers with PNG, which is redrawn and stripped just the same. */
function draw(bitmap: ImageBitmap, width: number, height: number, quality: number): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return Promise.resolve(null);
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, width, height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the image'));
    reader.readAsDataURL(blob);
  });
}

/** Decoded by hand: the page policy does not allow fetching data addresses. */
export function dataUrlToBlob(url: string): Blob | null {
  const match = /^data:(image\/[a-z+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(url);
  if (!match) return null;
  try {
    const raw = atob(match[2]!);
    return new Blob([Uint8Array.from(raw, (c) => c.charCodeAt(0))], { type: match[1]! });
  } catch {
    return null;
  }
}
