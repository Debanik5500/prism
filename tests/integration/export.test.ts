import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { evaluateGraph } from '../../src/engine/evaluate';
import { validateGraphDoc } from '../../src/domain/graph';
import { SAMPLE_PROJECTS } from '../../src/samples';
import { decodedImages, makeDoc, node, pixelAt } from '../helpers';

/** Encodes pixels to PNG bytes with pngjs, the format the app's browser export also produces. */
function encodePng(p: { width: number; height: number; data: Uint8ClampedArray }): Buffer {
  const png = new PNG({ width: p.width, height: p.height });
  png.data = Buffer.from(p.data);
  return PNG.sync.write(png);
}

describe('PNG export bytes', () => {
  it('a known fixture (solid red, 16 x 16) exports as a PNG whose decoded pixels match exactly', () => {
    const doc = makeDoc(
      [node('s', 'solid', { color: '#ff0000', alpha: 1 }), node('o', 'output')],
      [{ id: 'e', from: 's', to: 'o', input: 'in' }],
      16,
    );
    const out = evaluateGraph(doc, new Map()).outputs.get('o')!;
    const bytes = encodePng(out);
    expect(bytes.subarray(1, 4).toString('ascii')).toBe('PNG');
    const decoded = PNG.sync.read(bytes);
    expect(decoded.width).toBe(16);
    expect(decoded.height).toBe(16);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = (y * 16 + x) * 4;
      expect([...decoded.data.subarray(i, i + 4)]).toEqual([255, 0, 0, 255]);
    }
  });

  it('a 2 x 1 gradient fixture round-trips through PNG with the exact values computed by hand', () => {
    const doc = makeDoc(
      [node('g', 'gradient', { colorA: '#000000', colorB: '#ffffff', angle: 0 }), node('o', 'output')],
      [{ id: 'e', from: 'g', to: 'o', input: 'in' }],
      16,
    );
    const out = evaluateGraph(doc, new Map()).outputs.get('o')!;
    const decoded = PNG.sync.read(encodePng(out));
    // left-most column and right-most column of a 16 px ramp: t = 0.5/16 and 15.5/16
    expect(decoded.data[0]).toBe(Math.round((0.5 / 16) * 255));
    expect(decoded.data[(15) * 4]).toBe(Math.round((15.5 / 16) * 255));
  });

  it('every bundled sample exports a PNG at its canvas size that decodes to the engine output', () => {
    for (const s of SAMPLE_PROJECTS) {
      const out = s.doc.nodes.find((n) => n.kind === 'output')!;
      const pixels = evaluateGraph(s.doc, decodedImages(s.doc)).outputs.get(out.id)!;
      const decoded = PNG.sync.read(encodePng(pixels));
      expect(decoded.width).toBe(s.doc.size.width);
      expect(decoded.height).toBe(s.doc.size.height);
      expect(Buffer.from(decoded.data).equals(Buffer.from(pixels.data))).toBe(true);
    }
  });

  it('the sunset poster is not blank: its center pixel carries the sky gradient', () => {
    const s = SAMPLE_PROJECTS[0];
    const out = s.doc.nodes.find((n) => n.kind === 'output')!;
    const px = evaluateGraph(s.doc, new Map()).outputs.get(out.id)!;
    const [r, g, b, a] = pixelAt(px, 256, 256);
    expect(a).toBe(255);
    expect(r).toBeGreaterThan(g);
    expect(b).toBeLessThan(r);
  });
});

describe('JSON project file', () => {
  it('round-trips losslessly through validateGraphDoc', () => {
    for (const s of SAMPLE_PROJECTS) {
      const parsed = JSON.parse(JSON.stringify(s.doc));
      const back = validateGraphDoc(parsed);
      expect(back.ok).toBe(true);
      if (back.ok) expect(back.value).toEqual(s.doc);
    }
  });

  it('invalid JSON content is rejected with a message naming the broken part', () => {
    const r = validateGraphDoc({ format: 'prism-graph', version: 1, name: 'x', size: { width: 16, height: 16 }, nodes: [{ id: 'a', kind: 'solid', x: 0, y: 0, params: { color: 'nope' } }], edges: [] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/#rrggbb/);
  });
});
