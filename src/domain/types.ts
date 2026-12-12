export type NodeKind = 'solid' | 'gradient' | 'noise' | 'image' | 'blend' | 'transform' | 'blur' | 'output';

export type ParamValue = number | string;

export interface NodeInstance {
  id: string;
  kind: NodeKind;
  label: string;
  x: number;
  y: number;
  params: Record<string, ParamValue>;
}

/** Edges always leave the single `out` port of `from` and enter the named input port of `to`. */
export interface Edge {
  id: string;
  from: string;
  to: string;
  input: string;
}

export interface GraphDoc {
  format: 'prism-graph';
  version: 1;
  name: string;
  size: { width: number; height: number };
  nodes: NodeInstance[];
  edges: Edge[];
}

export const MAX_CANVAS_SIZE = 1024;
export const MIN_CANVAS_SIZE = 16;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 4096;
