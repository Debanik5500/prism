import { addNode, connect, createGraph, makeNode, validateGraphDoc } from '../domain/graph';
import type { GraphDoc } from '../domain/types';
import sunsetPoster from './sunset-poster.json';
import tintedNoise from './tinted-noise.json';
import framedCollage from './framed-collage.json';

export interface SampleProject {
  id: string;
  doc: GraphDoc;
}

function checked(id: string, raw: unknown): SampleProject {
  const result = validateGraphDoc(raw);
  if (!result.ok) throw new Error(`Bundled sample "${id}" is invalid: ${result.error}`);
  return { id, doc: result.value };
}

/** The three original, synthetic sample graphs. Reset to samples restores these. */
export const SAMPLE_PROJECTS: SampleProject[] = [
  checked('sample-sunset-poster', sunsetPoster),
  checked('sample-tinted-noise', tintedNoise),
  checked('sample-framed-collage', framedCollage),
];

/** A new, nearly empty project: one Solid wired into an Output so the preview shows something immediately. */
export function blankProject(name: string): GraphDoc {
  let doc = createGraph(name);
  doc = addNode(doc, makeNode('solid-1', 'solid', 40, 60));
  doc = addNode(doc, makeNode('output-1', 'output', 300, 60));
  const linked = connect(doc, 'edge-1', 'solid-1', 'output-1', 'in');
  if (!linked.ok) throw new Error(linked.error);
  return linked.value;
}
