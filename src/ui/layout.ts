import { NODE_DEFS } from '../domain/nodeDefs';
import type { NodeInstance } from '../domain/types';

/** Node geometry in world units. Ports are placed from these numbers, so edges and boxes always agree. */
export const NODE_W = 180;
export const HEADER_H = 26;
export const THUMB_H = 92;
export const PAD = 8;
export const PORT_ROW = 20;

export function nodeHeight(node: NodeInstance): number {
  return HEADER_H + THUMB_H + PAD + NODE_DEFS[node.kind].inputs.length * PORT_ROW + PAD;
}

/** World-space position of an input socket (left edge). */
export function inputPort(node: NodeInstance, index: number, at = node): { x: number; y: number } {
  return { x: at.x, y: at.y + HEADER_H + THUMB_H + PAD + index * PORT_ROW + PORT_ROW / 2 };
}

/** World-space position of the output socket (right edge, centered on the thumbnail). */
export function outputPort(node: NodeInstance, at = node): { x: number; y: number } {
  return { x: at.x + NODE_W, y: at.y + HEADER_H + THUMB_H / 2 };
}

/** Picks a nearby top-left spot for a new node that does not overlap existing nodes. */
export function freeSpot(nodes: { x: number; y: number }[], center: { x: number; y: number }): { x: number; y: number } {
  const GAP_X = NODE_W + 40;
  const GAP_Y = 200;
  const offsets = [
    [0, 0],
    [GAP_X, 0],
    [0, GAP_Y],
    [GAP_X, GAP_Y],
    [-GAP_X, 0],
    [-GAP_X, GAP_Y],
    [0, -GAP_Y],
    [GAP_X, -GAP_Y],
    [-GAP_X, -GAP_Y],
  ];
  const clear = (x: number, y: number) => nodes.every((n) => Math.abs(n.x - x) >= NODE_W + 20 || Math.abs(n.y - y) >= GAP_Y - 10);
  for (const [dx, dy] of offsets) {
    const x = center.x + dx;
    const y = center.y + dy;
    if (clear(x, y)) return { x, y };
  }
  return { x: center.x, y: Math.max(center.y, ...nodes.map((n) => n.y + GAP_Y)) + 40 };
}

export function edgePath(a: { x: number; y: number }, b: { x: number; y: number }): string {
  const dx = Math.max(40, Math.abs(b.x - a.x) / 2);
  return `M ${a.x} ${a.y} C ${a.x + dx} ${a.y}, ${b.x - dx} ${b.y}, ${b.x} ${b.y}`;
}
