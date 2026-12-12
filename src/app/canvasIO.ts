import { MAX_IMAGE_BYTES, MAX_IMAGE_DIMENSION } from '../domain/types';
import type { Pixels } from '../engine/operators';

const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

/** Reads a user-picked image as a data URL, rejecting unsupported types and oversize files with a clear message. */
export function readImageFile(file: File): Promise<string> {
  if (!ALLOWED_TYPES.includes(file.type)) {
    return Promise.reject(new Error(`"${file.name}" is not a PNG, JPEG or WebP image.`));
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return Promise.reject(new Error(`"${file.name}" is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Could not read "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

/** Decodes a data URL into straight RGBA pixels. Fails if the browser cannot decode the image. */
export async function decodeDataUrl(dataUrl: string): Promise<Pixels> {
  const img = new Image();
  img.src = dataUrl;
  try {
    await img.decode();
  } catch {
    throw new Error('The image file could not be decoded. Pick a different PNG, JPEG or WebP.');
  }
  if (img.naturalWidth > MAX_IMAGE_DIMENSION || img.naturalHeight > MAX_IMAGE_DIMENSION) {
    throw new Error(`Images must be at most ${MAX_IMAGE_DIMENSION} px on each side.`);
  }
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is unavailable in this browser.');
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  return { width: canvas.width, height: canvas.height, data };
}

function toImageData(p: Pixels): ImageData {
  return new ImageData(new Uint8ClampedArray(p.data), p.width, p.height);
}

/** Encodes pixels as PNG bytes using the browser's encoder. Output is lossless and keeps alpha. */
export async function pixelsToPngBlob(p: Pixels): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = p.width;
  canvas.height = p.height;
  canvas.getContext('2d')!.putImageData(toImageData(p), 0, 0);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG encoding failed.'))), 'image/png'),
  );
}

/** Paints pixels into a small canvas, letterboxed to keep the aspect ratio. */
export function paintThumbnail(target: HTMLCanvasElement, p: Pixels): void {
  const ctx = target.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, target.width, target.height);
  const scratch = document.createElement('canvas');
  scratch.width = p.width;
  scratch.height = p.height;
  scratch.getContext('2d')!.putImageData(toImageData(p), 0, 0);
  const s = Math.min(target.width / p.width, target.height / p.height);
  const w = p.width * s;
  const h = p.height * s;
  ctx.drawImage(scratch, (target.width - w) / 2, (target.height - h) / 2, w, h);
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
