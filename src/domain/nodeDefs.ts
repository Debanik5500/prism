import type { NodeKind, ParamValue } from './types';

export type ParamSpec =
  | { type: 'number'; default: number; min: number; max: number; step: number; integer?: boolean; label: string }
  | { type: 'color'; default: string; label: string }
  | { type: 'select'; default: string; options: string[]; label: string }
  | { type: 'image'; default: string; label: string };

export interface NodeDef {
  kind: NodeKind;
  title: string;
  description: string;
  inputs: string[];
  params: Record<string, ParamSpec>;
}

export const BLEND_MODES = ['normal', 'multiply', 'screen', 'add', 'difference'] as const;

export const NODE_DEFS: Record<NodeKind, NodeDef> = {
  solid: {
    kind: 'solid',
    title: 'Solid',
    description: 'Fills the canvas with one color.',
    inputs: [],
    params: {
      color: { type: 'color', default: '#3366cc', label: 'Color' },
      alpha: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Alpha' },
    },
  },
  gradient: {
    kind: 'gradient',
    title: 'Gradient',
    description: 'Linear gradient between two colors.',
    inputs: [],
    params: {
      colorA: { type: 'color', default: '#ff7a18', label: 'Start color' },
      colorB: { type: 'color', default: '#af002d', label: 'End color' },
      angle: { type: 'number', default: 90, min: 0, max: 360, step: 1, label: 'Angle (deg)' },
    },
  },
  noise: {
    kind: 'noise',
    title: 'Noise',
    description: 'Deterministic grayscale value noise.',
    inputs: [],
    params: {
      seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed' },
      scale: { type: 'number', default: 32, min: 1, max: 256, step: 1, integer: true, label: 'Cell size (px)' },
    },
  },
  image: {
    kind: 'image',
    title: 'Local image',
    description: 'A PNG, JPEG or WebP you pick from disk, fitted and centered.',
    inputs: [],
    params: {
      src: { type: 'image', default: '', label: 'Image' },
    },
  },
  blend: {
    kind: 'blend',
    title: 'Blend',
    description: 'Composites the top input over the base input.',
    inputs: ['base', 'top'],
    params: {
      mode: { type: 'select', default: 'normal', options: [...BLEND_MODES], label: 'Mode' },
      opacity: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Opacity' },
    },
  },
  transform: {
    kind: 'transform',
    title: 'Transform',
    description: 'Offset, scale and rotate the input around the canvas center.',
    inputs: ['in'],
    params: {
      dx: { type: 'number', default: 0, min: -1024, max: 1024, step: 1, integer: true, label: 'Offset X' },
      dy: { type: 'number', default: 0, min: -1024, max: 1024, step: 1, integer: true, label: 'Offset Y' },
      scale: { type: 'number', default: 1, min: 0.05, max: 8, step: 0.01, label: 'Scale' },
      rotation: { type: 'number', default: 0, min: -360, max: 360, step: 1, label: 'Rotation (deg)' },
    },
  },
  blur: {
    kind: 'blur',
    title: 'Blur',
    description: 'Alpha-aware box blur (three passes, gaussian-like).',
    inputs: ['in'],
    params: {
      radius: { type: 'number', default: 4, min: 0, max: 64, step: 1, integer: true, label: 'Radius (px)' },
    },
  },
  output: {
    kind: 'output',
    title: 'Output',
    description: 'The image shown in the preview and written by PNG export.',
    inputs: ['in'],
    params: {},
  },
};

export const NODE_KINDS = Object.keys(NODE_DEFS) as NodeKind[];

export function defaultParams(kind: NodeKind): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  for (const [key, spec] of Object.entries(NODE_DEFS[kind].params)) out[key] = spec.default;
  return out;
}
