import { NODE_DEFS } from '../domain/nodeDefs';
import type { GraphDoc, NodeInstance } from '../domain/types';
import { blend, blur, fitImage, gradient, noise, solid, warp, type BlendMode, type Pixels } from './operators';

export interface EvalResult {
  /** Output image of every node that evaluated successfully. */
  outputs: Map<string, Pixels>;
  /** Human-readable error for every node that failed, including nodes downstream of a failure. */
  errors: Map<string, string>;
}

/** Topological order (inputs before consumers). Throws if the graph has a loop. */
export function topoOrder(doc: GraphDoc): string[] {
  const order: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const visit = (id: string) => {
    const s = state.get(id);
    if (s === 'done') return;
    if (s === 'visiting') throw new Error('Graph contains a loop.');
    state.set(id, 'visiting');
    for (const e of doc.edges) if (e.to === id && byId.has(e.from)) visit(e.from);
    state.set(id, 'done');
    order.push(id);
  };
  for (const n of doc.nodes) visit(n.id);
  return order;
}

function computeNode(node: NodeInstance, inputs: Record<string, Pixels>, doc: GraphDoc, images: Map<string, Pixels>): Pixels {
  const { width, height } = doc.size;
  const p = node.params;
  switch (node.kind) {
    case 'solid':
      return solid(width, height, String(p.color), Number(p.alpha));
    case 'gradient':
      return gradient(width, height, String(p.colorA), String(p.colorB), Number(p.angle));
    case 'noise':
      return noise(width, height, Number(p.seed), Number(p.scale));
    case 'image': {
      const src = String(p.src);
      if (!src) throw new Error('Choose an image file in the Inspector.');
      const pixels = images.get(src);
      if (!pixels) throw new Error('Image is still decoding.');
      return fitImage(pixels, width, height);
    }
    case 'blend':
      return blend(inputs.base, inputs.top, String(p.mode) as BlendMode, Number(p.opacity));
    case 'transform':
      return warp(inputs.in, width, height, {
        scale: Number(p.scale),
        rotation: Number(p.rotation),
        dx: Number(p.dx),
        dy: Number(p.dy),
      });
    case 'blur':
      return blur(inputs.in, Number(p.radius));
    case 'output':
      return inputs.in;
  }
}

/**
 * Whole-graph, deterministic evaluation. Every node is computed at the document size.
 * `images` maps an image node's data URL to its decoded pixels (decoding happens outside the engine).
 */
export function evaluateGraph(doc: GraphDoc, images: Map<string, Pixels>): EvalResult {
  const outputs = new Map<string, Pixels>();
  const errors = new Map<string, string>();
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));

  for (const id of topoOrder(doc)) {
    const node = byId.get(id)!;
    const def = NODE_DEFS[node.kind];
    const inputs: Record<string, Pixels> = {};
    let failure: string | null = null;

    for (const socket of def.inputs) {
      const edge = doc.edges.find((e) => e.to === id && e.input === socket);
      if (!edge) {
        failure = `Input "${socket}" is not connected.`;
        break;
      }
      const upstream = outputs.get(edge.from);
      if (!upstream) {
        failure = `Upstream "${byId.get(edge.from)?.label ?? edge.from}" has an error.`;
        break;
      }
      inputs[socket] = upstream;
    }

    if (failure) {
      errors.set(id, failure);
      continue;
    }
    try {
      outputs.set(id, computeNode(node, inputs, doc, images));
    } catch (err) {
      errors.set(id, err instanceof Error ? err.message : String(err));
    }
  }
  return { outputs, errors };
}
