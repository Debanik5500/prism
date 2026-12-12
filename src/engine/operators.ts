/** Straight (non-premultiplied) RGBA8 image. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export type BlendMode = 'normal' | 'multiply' | 'screen' | 'add' | 'difference';

export function createPixels(width: number, height: number): Pixels {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

export function parseHex(hex: string): [number, number, number] {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) throw new Error(`Invalid color "${hex}".`);
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const toByte = (v: number) => Math.round(clamp01(v) * 255);

export function solid(width: number, height: number, hex: string, alpha: number): Pixels {
  const out = createPixels(width, height);
  const [r, g, b] = parseHex(hex);
  const a = toByte(alpha);
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = r;
    out.data[i + 1] = g;
    out.data[i + 2] = b;
    out.data[i + 3] = a;
  }
  return out;
}

/** Linear gradient. The 0..1 ramp spans the canvas extent along the angle, so both ends always touch the edges. */
export function gradient(width: number, height: number, hexA: string, hexB: string, angleDeg: number): Pixels {
  const out = createPixels(width, height);
  const A = parseHex(hexA);
  const B = parseHex(hexB);
  const rad = (angleDeg * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const extent = Math.abs(width * dx) + Math.abs(height * dy) || 1;
  const cx = width / 2;
  const cy = height / 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = clamp01(((x + 0.5 - cx) * dx + (y + 0.5 - cy) * dy) / extent + 0.5);
      const i = (y * width + x) * 4;
      out.data[i] = Math.round(A[0] + (B[0] - A[0]) * t);
      out.data[i + 1] = Math.round(A[1] + (B[1] - A[1]) * t);
      out.data[i + 2] = Math.round(A[2] + (B[2] - A[2]) * t);
      out.data[i + 3] = 255;
    }
  }
  return out;
}

/** Integer hash -> [0, 1). Deterministic across platforms because it only uses 32-bit integer math. */
function lattice(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Grayscale value noise: bilinear interpolation of hashed lattice values with smoothstep easing. */
export function noise(width: number, height: number, seed: number, cell: number): Pixels {
  const out = createPixels(width, height);
  for (let y = 0; y < height; y++) {
    const gy = y / cell;
    const iy = Math.floor(gy);
    const fy = gy - iy;
    const sy = fy * fy * (3 - 2 * fy);
    for (let x = 0; x < width; x++) {
      const gx = x / cell;
      const ix = Math.floor(gx);
      const fx = gx - ix;
      const sx = fx * fx * (3 - 2 * fx);
      const top = lattice(ix, iy, seed) + (lattice(ix + 1, iy, seed) - lattice(ix, iy, seed)) * sx;
      const bot = lattice(ix, iy + 1, seed) + (lattice(ix + 1, iy + 1, seed) - lattice(ix, iy + 1, seed)) * sx;
      const v = toByte(top + (bot - top) * sy);
      const i = (y * width + x) * 4;
      out.data[i] = v;
      out.data[i + 1] = v;
      out.data[i + 2] = v;
      out.data[i + 3] = 255;
    }
  }
  return out;
}

export interface WarpOptions {
  scale: number;
  rotation: number; // degrees
  dx: number;
  dy: number;
}

/**
 * Places `src` on a new canvas: the source center goes to the output center plus (dx, dy),
 * then the image is scaled and rotated about that point. Sampling is bilinear on premultiplied
 * color, so transparent edges do not pick up dark fringes. Pixels outside the source are transparent.
 */
export function warp(src: Pixels, outWidth: number, outHeight: number, opts: WarpOptions): Pixels {
  const out = createPixels(outWidth, outHeight);
  const rad = (opts.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const sw = src.width;
  const sh = src.height;
  const { data } = src;
  const sample = (px: number, py: number, acc: Float64Array) => {
    const x0 = Math.floor(px);
    const y0 = Math.floor(py);
    const fx = px - x0;
    const fy = py - y0;
    acc.fill(0);
    for (let j = 0; j < 2; j++) {
      for (let k = 0; k < 2; k++) {
        const xx = x0 + k;
        const yy = y0 + j;
        if (xx < 0 || yy < 0 || xx >= sw || yy >= sh) continue;
        const w = (k ? fx : 1 - fx) * (j ? fy : 1 - fy);
        const idx = (yy * sw + xx) * 4;
        const a = data[idx + 3] / 255;
        acc[0] += (data[idx] / 255) * a * w;
        acc[1] += (data[idx + 1] / 255) * a * w;
        acc[2] += (data[idx + 2] / 255) * a * w;
        acc[3] += a * w;
      }
    }
  };
  const acc = new Float64Array(4);
  const cxOut = outWidth / 2 + opts.dx;
  const cyOut = outHeight / 2 + opts.dy;
  for (let y = 0; y < outHeight; y++) {
    for (let x = 0; x < outWidth; x++) {
      const ox = x + 0.5 - cxOut;
      const oy = y + 0.5 - cyOut;
      const rx = (ox * cos + oy * sin) / opts.scale;
      const ry = (-ox * sin + oy * cos) / opts.scale;
      const sx = rx + sw / 2 - 0.5;
      const sy = ry + sh / 2 - 0.5;
      sample(sx, sy, acc);
      const a = acc[3];
      if (a <= 0) continue;
      const i = (y * outWidth + x) * 4;
      out.data[i] = toByte(acc[0] / a);
      out.data[i + 1] = toByte(acc[1] / a);
      out.data[i + 2] = toByte(acc[2] / a);
      out.data[i + 3] = toByte(a);
    }
  }
  return out;
}

/** Fits an image inside the canvas, preserving aspect ratio and centering it. */
export function fitImage(image: Pixels, width: number, height: number): Pixels {
  const s = Math.min(width / image.width, height / image.height);
  return warp(image, width, height, { scale: s, rotation: 0, dx: 0, dy: 0 });
}

function blendChannel(mode: BlendMode, cb: number, cs: number): number {
  switch (mode) {
    case 'multiply':
      return cb * cs;
    case 'screen':
      return cb + cs - cb * cs;
    case 'add':
      return Math.min(1, cb + cs);
    case 'difference':
      return Math.abs(cb - cs);
    default:
      return cs;
  }
}

/** Porter-Duff style compositing of `top` over `base` with a separable blend function. */
export function blend(base: Pixels, top: Pixels, mode: BlendMode, opacity: number): Pixels {
  if (base.width !== top.width || base.height !== top.height) throw new Error('Blend inputs must be the same size.');
  const out = createPixels(base.width, base.height);
  const n = base.width * base.height;
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    const ab = base.data[i + 3] / 255;
    const as = (top.data[i + 3] / 255) * clamp01(opacity);
    const ar = as + ab * (1 - as);
    if (ar <= 0) continue;
    for (let c = 0; c < 3; c++) {
      const cb = ab > 0 ? base.data[i + c] / 255 : 0;
      const cs = top.data[i + c] / 255;
      const mixed = blendChannel(mode, cb, cs);
      const val = ((1 - as) * ab * cb + (1 - ab) * as * cs + ab * as * mixed) / ar;
      out.data[i + c] = toByte(val);
    }
    out.data[i + 3] = toByte(ar);
  }
  return out;
}

/** One horizontal or vertical box pass over premultiplied interleaved RGBA floats, zero outside the image. */
function boxPass(buf: Float32Array<ArrayBuffer>, w: number, h: number, r: number, horizontal: boolean): Float32Array<ArrayBuffer> {
  const out = new Float32Array(buf.length);
  const norm = 1 / (2 * r + 1);
  const lines = horizontal ? h : w;
  const len = horizontal ? w : h;
  const step = horizontal ? 4 : 4 * w;
  const lineStep = horizontal ? 4 * w : 4;
  // Coordinates past the edge clamp to the edge pixel, so an opaque image stays opaque at its border.
  const at = (j: number) => (j < 0 ? 0 : j >= len ? len - 1 : j);
  for (let line = 0; line < lines; line++) {
    const base = line * lineStep;
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let j = -r; j <= r; j++) sum += buf[base + at(j) * step + c];
      for (let x = 0; x < len; x++) {
        out[base + x * step + c] = sum * norm;
        sum += buf[base + at(x + r + 1) * step + c] - buf[base + at(x - r) * step + c];
      }
    }
  }
  return out;
}

/** Alpha-aware blur: three box passes (horizontal + vertical each) approximate a gaussian. */
export function blur(src: Pixels, radius: number): Pixels {
  if (radius <= 0) return { ...src, data: new Uint8ClampedArray(src.data) };
  const { width: w, height: h } = src;
  let buf: Float32Array<ArrayBuffer> = new Float32Array(src.data.length);
  for (let i = 0; i < buf.length; i += 4) {
    const a = src.data[i + 3] / 255;
    buf[i] = (src.data[i] / 255) * a;
    buf[i + 1] = (src.data[i + 1] / 255) * a;
    buf[i + 2] = (src.data[i + 2] / 255) * a;
    buf[i + 3] = a;
  }
  for (let pass = 0; pass < 3; pass++) {
    buf = boxPass(buf, w, h, radius, true);
    buf = boxPass(buf, w, h, radius, false);
  }
  const out = createPixels(w, h);
  for (let i = 0; i < buf.length; i += 4) {
    const a = clamp01(buf[i + 3]);
    if (a <= 0) continue;
    out.data[i] = toByte(buf[i] / a);
    out.data[i + 1] = toByte(buf[i + 1] / a);
    out.data[i + 2] = toByte(buf[i + 2] / a);
    out.data[i + 3] = toByte(a);
  }
  return out;
}
