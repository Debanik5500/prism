import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { evaluateGraph, topoOrder } from '../../src/engine/evaluate';
import { SAMPLE_PROJECTS } from '../../src/samples';
import { decodedImages, makeDoc, node, pixelAt } from '../helpers';

describe('evaluateGraph', () => {
  it('orders inputs before the nodes that consume them', () => {
    const doc = makeDoc(
      [node('o', 'output'), node('b', 'blur'), node('s', 'solid', { color: '#ffffff', alpha: 1 })],
      [
        { id: 'e1', from: 's', to: 'b', input: 'in' },
        { id: 'e2', from: 'b', to: 'o', input: 'in' },
      ],
    );
    const order = topoOrder(doc);
    expect(order.indexOf('s')).toBeLessThan(order.indexOf('b'));
    expect(order.indexOf('b')).toBeLessThan(order.indexOf('o'));
  });

  it('computes a simple solid -> output chain to exact pixels', () => {
    const doc = makeDoc(
      [node('s', 'solid', { color: '#ff0000', alpha: 1 }), node('o', 'output')],
      [{ id: 'e1', from: 's', to: 'o', input: 'in' }],
      4,
    );
    const { outputs, errors } = evaluateGraph(doc, new Map());
    expect(errors.size).toBe(0);
    expect(pixelAt(outputs.get('o')!, 3, 3)).toEqual([255, 0, 0, 255]);
  });

  it('reports an unconnected input on the node and an upstream failure downstream', () => {
    const doc = makeDoc(
      [node('i', 'image', { src: '' }), node('b', 'blur', { radius: 2 }), node('o', 'output')],
      [
        { id: 'e1', from: 'i', to: 'b', input: 'in' },
        { id: 'e2', from: 'b', to: 'o', input: 'in' },
      ],
    );
    const { errors } = evaluateGraph(doc, new Map());
    expect(errors.get('i')).toBe('Choose an image file in the Inspector.');
    expect(errors.get('b')).toMatch(/Upstream "i" has an error/);
    expect(errors.get('o')).toMatch(/Upstream "b" has an error/);
  });

  it('flags a blend that is missing its top input without crashing', () => {
    const doc = makeDoc(
      [node('s', 'solid', { color: '#ffffff', alpha: 1 }), node('bl', 'blend', { mode: 'normal', opacity: 1 })],
      [{ id: 'e1', from: 's', to: 'bl', input: 'base' }],
    );
    const { errors, outputs } = evaluateGraph(doc, new Map());
    expect(errors.get('bl')).toBe('Input "top" is not connected.');
    expect(outputs.has('s')).toBe(true);
  });

  it('passes a decoded PNG through an image node to the output pixel for pixel', () => {
    const png = new PNG({ width: 2, height: 2 });
    png.data.set([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]);
    const src = `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`;
    const doc = makeDoc([node('i', 'image', { src }), node('o', 'output')], [{ id: 'e1', from: 'i', to: 'o', input: 'in' }], 2);
    const { errors, outputs } = evaluateGraph(doc, decodedImages(doc));
    expect(errors.size).toBe(0);
    const out = outputs.get('o')!;
    expect(pixelAt(out, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(out, 1, 0)).toEqual([0, 255, 0, 255]);
    expect(pixelAt(out, 0, 1)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(out, 1, 1)).toEqual([255, 255, 255, 255]);
  });

  it('says an image is still decoding until its pixels are supplied', () => {
    const src = 'data:image/png;base64,AAAA';
    const doc = makeDoc([node('i', 'image', { src })]);
    expect(evaluateGraph(doc, new Map()).errors.get('i')).toBe('Image is still decoding.');
  });

  it('evaluates every bundled sample graph without errors', () => {
    for (const sample of SAMPLE_PROJECTS) {
      const { errors, outputs } = evaluateGraph(sample.doc, decodedImages(sample.doc));
      expect([...errors.entries()], sample.id).toEqual([]);
      const out = sample.doc.nodes.find((n) => n.kind === 'output')!;
      const px = outputs.get(out.id)!;
      expect(px.width).toBe(sample.doc.size.width);
      expect(px.height).toBe(sample.doc.size.height);
    }
  });

  it('is deterministic: two evaluations of a sample are byte-identical', () => {
    const sample = SAMPLE_PROJECTS[0].doc;
    const out = sample.nodes.find((n) => n.kind === 'output')!.id;
    const a = evaluateGraph(sample, new Map()).outputs.get(out)!;
    const b = evaluateGraph(sample, new Map()).outputs.get(out)!;
    expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(true);
  });
});
