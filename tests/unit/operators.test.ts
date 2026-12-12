import { describe, expect, it } from 'vitest';
import { blend, blur, gradient, noise, solid, warp, createPixels, type Pixels } from '../../src/engine/operators';
import { pixelAt, uniform } from '../helpers';

describe('solid and gradient', () => {
  it('fills every pixel with the exact color and alpha', () => {
    const p = solid(2, 2, '#3366cc', 1);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) expect(pixelAt(p, x, y)).toEqual([0x33, 0x66, 0xcc, 255]);
    expect(pixelAt(solid(1, 1, '#ffffff', 0.5), 0, 0)[3]).toBe(128);
  });

  it('gradient at angle 0 ramps left to right with known values at pixel centers', () => {
    const p = gradient(2, 1, '#000000', '#ffffff', 0);
    // t = (x + 0.5 - 1) / 2 + 0.5 -> 0.25 and 0.75 -> 64 and 191
    expect(pixelAt(p, 0, 0)).toEqual([64, 64, 64, 255]);
    expect(pixelAt(p, 1, 0)).toEqual([191, 191, 191, 255]);
  });

  it('gradient at 90 degrees runs top to bottom', () => {
    const p = gradient(1, 4, '#000000', '#ffffff', 90);
    expect(pixelAt(p, 0, 0)[0]).toBeLessThan(pixelAt(p, 0, 3)[0]);
  });

  it('rejects malformed colors instead of producing garbage', () => {
    expect(() => solid(1, 1, 'blue', 1)).toThrow(/Invalid color/);
  });
});

describe('noise', () => {
  it('is deterministic for a seed, differs between seeds, and is opaque grayscale', () => {
    const a = noise(32, 32, 5, 8);
    const b = noise(32, 32, 5, 8);
    const c = noise(32, 32, 6, 8);
    expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(true);
    expect(Buffer.from(a.data).equals(Buffer.from(c.data))).toBe(false);
    for (let i = 0; i < a.data.length; i += 4) {
      expect(a.data[i]).toBe(a.data[i + 1]);
      expect(a.data[i]).toBe(a.data[i + 2]);
      expect(a.data[i + 3]).toBe(255);
    }
  });
});

describe('blend', () => {
  const white = uniform(1, 1, [255, 255, 255, 255]);
  const black = uniform(1, 1, [0, 0, 0, 255]);

  it('normal mode at 50% alpha mixes halfway', () => {
    // top alpha 128/255 = 0.502: result = (1 - 0.502) * white = 0.498 -> 127
    const half = uniform(1, 1, [0, 0, 0, 128]);
    const out = blend(white, half, 'normal', 1);
    expect(pixelAt(out, 0, 0)).toEqual([127, 127, 127, 255]);
  });

  it('opacity scales the top layer', () => {
    const out = blend(white, black, 'normal', 0.5);
    expect(pixelAt(out, 0, 0)).toEqual([128, 128, 128, 255]);
  });

  it('multiply, screen, add and difference follow their formulas', () => {
    const grey = uniform(1, 1, [128, 128, 128, 255]);
    const hi = uniform(1, 1, [255, 255, 255, 255]);
    expect(pixelAt(blend(grey, hi, 'multiply', 1), 0, 0)[0]).toBe(128);
    expect(pixelAt(blend(black, grey, 'screen', 1), 0, 0)[0]).toBe(128);
    expect(pixelAt(blend(grey, grey, 'add', 1), 0, 0)[0]).toBe(255);
    expect(pixelAt(blend(hi, uniform(1, 1, [64, 64, 64, 255]), 'difference', 1), 0, 0)[0]).toBe(191);
  });

  it('a transparent base shows the top layer unchanged', () => {
    const clear = uniform(1, 1, [0, 0, 0, 0]);
    const red = uniform(1, 1, [255, 0, 0, 255]);
    expect(pixelAt(blend(clear, red, 'multiply', 1), 0, 0)).toEqual([255, 0, 0, 255]);
  });

  it('refuses inputs of different sizes', () => {
    expect(() => blend(createPixels(2, 2), createPixels(3, 3), 'normal', 1)).toThrow(/same size/);
  });
});

describe('warp (transform and image fit)', () => {
  const dot = (): Pixels => {
    const p = createPixels(4, 4);
    p.data.set([255, 0, 0, 255], 0); // red at (0,0)
    return p;
  };

  it('identity transform reproduces the source exactly', () => {
    const src = dot();
    const out = warp(src, 4, 4, { scale: 1, rotation: 0, dx: 0, dy: 0 });
    expect(Buffer.from(out.data).equals(Buffer.from(src.data))).toBe(true);
  });

  it('a 1 px offset moves the dot exactly one pixel and leaves transparent space behind', () => {
    const out = warp(dot(), 4, 4, { scale: 1, rotation: 0, dx: 1, dy: 0 });
    expect(pixelAt(out, 1, 0)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(out, 0, 0)[3]).toBe(0);
  });

  it('scale 2 about the center enlarges the image', () => {
    const src = createPixels(2, 2);
    src.data.fill(255);
    const out = warp(src, 4, 4, { scale: 2, rotation: 0, dx: 0, dy: 0 });
    // the 2x2 source is enlarged to cover the whole 4x4 output; its outer half-pixel rim fades (bilinear edge)
    expect(pixelAt(out, 1, 1)[3]).toBe(255);
    expect(pixelAt(out, 2, 2)[3]).toBe(255);
    expect(pixelAt(out, 0, 0)[3]).toBeLessThan(255);
  });
});

describe('blur', () => {
  it('leaves a uniform opaque field unchanged in its interior', () => {
    const out = blur(uniform(9, 9, [100, 150, 200, 255]), 2);
    expect(pixelAt(out, 4, 4)).toEqual([100, 150, 200, 255]);
  });

  it('spreads a single opaque pixel into its neighbours', () => {
    const src = createPixels(9, 9);
    src.data.set([255, 255, 255, 255], (4 * 9 + 4) * 4);
    const out = blur(src, 1);
    expect(pixelAt(out, 4, 4)[3]).toBeLessThan(255);
    expect(pixelAt(out, 5, 4)[3]).toBeGreaterThan(0);
  });

  it('is alpha-aware: transparent pixels do not drag color toward black', () => {
    const src = createPixels(8, 1);
    for (let x = 0; x < 4; x++) src.data.set([255, 0, 0, 255], x * 4);
    // right half: fully transparent, but with black RGB stored
    const out = blur(src, 1);
    const [r, g, b, a] = pixelAt(out, 4, 0);
    expect(a).toBeGreaterThan(0);
    expect(r).toBe(255);
    expect(g).toBe(0);
    expect(b).toBe(0);
  });

  it('radius 0 is a copy', () => {
    const src = uniform(3, 3, [1, 2, 3, 4]);
    const out = blur(src, 0);
    expect(Buffer.from(out.data).equals(Buffer.from(src.data))).toBe(true);
    expect(out.data).not.toBe(src.data);
  });
});
