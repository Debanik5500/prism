import { PNG } from 'pngjs';
import type { Pixels } from '../src/engine/operators';
import type { Edge, GraphDoc, NodeInstance } from '../src/domain/types';
import { SAMPLE_PROJECTS } from '../src/samples';

export function makeDoc(nodes: NodeInstance[], edges: Edge[] = [], size = 16): GraphDoc {
  return { format: 'prism-graph', version: 1, name: 'Test', size: { width: size, height: size }, nodes, edges };
}

export function node(id: string, kind: NodeInstance['kind'], params: Record<string, string | number> = {}): NodeInstance {
  return { id, kind, label: id, x: 0, y: 0, params: params as NodeInstance['params'] };
}

export function sampleDoc(id: string): GraphDoc {
  const found = SAMPLE_PROJECTS.find((s) => s.id === id);
  if (!found) throw new Error(`no sample ${id}`);
  return found.doc;
}

/** Decodes every data URL image used by a graph, using the same PNG decoder the tests trust. */
export function decodedImages(doc: GraphDoc): Map<string, Pixels> {
  const out = new Map<string, Pixels>();
  for (const n of doc.nodes) {
    const src = n.kind === 'image' ? String(n.params.src) : '';
    if (!src) continue;
    const png = PNG.sync.read(Buffer.from(src.split(',')[1], 'base64'));
    out.set(src, { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) });
  }
  return out;
}

export function pixelAt(p: Pixels, x: number, y: number): [number, number, number, number] {
  const i = (y * p.width + x) * 4;
  return [p.data[i], p.data[i + 1], p.data[i + 2], p.data[i + 3]];
}

export function uniform(width: number, height: number, rgba: [number, number, number, number]): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { width, height, data };
}
