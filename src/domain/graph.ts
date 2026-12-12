import { NODE_DEFS, NODE_KINDS, defaultParams, type ParamSpec } from './nodeDefs';
import {
  MAX_CANVAS_SIZE,
  MAX_IMAGE_BYTES,
  MIN_CANVAS_SIZE,
  type Edge,
  type GraphDoc,
  type NodeInstance,
  type NodeKind,
  type ParamValue,
} from './types';

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T = never>(error: string): Result<T> => ({ ok: false, error });

export function createGraph(name: string, size = { width: 512, height: 512 }): GraphDoc {
  return { format: 'prism-graph', version: 1, name, size: { ...size }, nodes: [], edges: [] };
}

export function makeNode(id: string, kind: NodeKind, x: number, y: number): NodeInstance {
  return { id, kind, label: NODE_DEFS[kind].title, x, y, params: defaultParams(kind) };
}

export function addNode(doc: GraphDoc, node: NodeInstance): GraphDoc {
  if (doc.nodes.some((n) => n.id === node.id)) return doc;
  return { ...doc, nodes: [...doc.nodes, node] };
}

export function moveNode(doc: GraphDoc, id: string, x: number, y: number): GraphDoc {
  return { ...doc, nodes: doc.nodes.map((n) => (n.id === id ? { ...n, x: Math.round(x), y: Math.round(y) } : n)) };
}

export function removeNode(doc: GraphDoc, id: string): GraphDoc {
  return {
    ...doc,
    nodes: doc.nodes.filter((n) => n.id !== id),
    edges: doc.edges.filter((e) => e.from !== id && e.to !== id),
  };
}

export function renameNode(doc: GraphDoc, id: string, label: string): Result<GraphDoc> {
  const trimmed = label.trim();
  if (!trimmed) return fail('Node name cannot be empty.');
  if (trimmed.length > 60) return fail('Node name must be 60 characters or fewer.');
  return ok({ ...doc, nodes: doc.nodes.map((n) => (n.id === id ? { ...n, label: trimmed } : n)) });
}

export function setCanvasSize(doc: GraphDoc, width: number, height: number): Result<GraphDoc> {
  const check = (v: number, axis: string) =>
    Number.isInteger(v) && v >= MIN_CANVAS_SIZE && v <= MAX_CANVAS_SIZE
      ? null
      : `${axis} must be a whole number from ${MIN_CANVAS_SIZE} to ${MAX_CANVAS_SIZE}.`;
  const err = check(width, 'Width') ?? check(height, 'Height');
  return err ? fail(err) : ok({ ...doc, size: { width, height } });
}

/** Checks one parameter value against its spec. Returns an error message or null. */
export function validateParam(spec: ParamSpec, value: unknown, label: string): string | null {
  switch (spec.type) {
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return `${label} must be a number.`;
      if (spec.integer && !Number.isInteger(value)) return `${label} must be a whole number.`;
      if (value < spec.min || value > spec.max) return `${label} must be between ${spec.min} and ${spec.max}.`;
      return null;
    }
    case 'color':
      return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? null : `${label} must be a #rrggbb color.`;
    case 'select':
      return typeof value === 'string' && spec.options.includes(value)
        ? null
        : `${label} must be one of: ${spec.options.join(', ')}.`;
    case 'image': {
      if (typeof value !== 'string') return `${label} must be a string.`;
      if (value === '') return null;
      if (!/^data:image\/(png|jpeg|webp);base64,/.test(value)) return `${label} must be a PNG, JPEG or WebP image.`;
      if (value.length > (MAX_IMAGE_BYTES * 4) / 3 + 100) return `${label} is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`;
      return null;
    }
  }
}

export function setParam(doc: GraphDoc, id: string, key: string, value: ParamValue): Result<GraphDoc> {
  const node = doc.nodes.find((n) => n.id === id);
  if (!node) return fail('Node not found.');
  const spec = NODE_DEFS[node.kind].params[key];
  if (!spec) return fail(`${NODE_DEFS[node.kind].title} has no parameter "${key}".`);
  const err = validateParam(spec, value, spec.label);
  if (err) return fail(err);
  return ok({ ...doc, nodes: doc.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, [key]: value } } : n)) });
}

/** Would an edge from -> to close a loop? True if `to` already reaches `from` through existing edges. */
export function wouldCreateCycle(edges: Edge[], from: string, to: string): boolean {
  if (from === to) return true;
  const stack = [to];
  const seen = new Set<string>();
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === from) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const e of edges) if (e.from === cur) stack.push(e.to);
  }
  return false;
}

/** Validates a prospective link. `ignoreEdgeId` lets an existing edge be moved without conflicting with itself. */
export function checkConnection(doc: GraphDoc, from: string, to: string, input: string, ignoreEdgeId?: string): string | null {
  const src = doc.nodes.find((n) => n.id === from);
  const dst = doc.nodes.find((n) => n.id === to);
  if (!src || !dst) return 'Both ends of a connection must exist.';
  if (from === to) return 'A node cannot connect to itself.';
  if (src.kind === 'output') return 'An Output node has no output socket.';
  if (!NODE_DEFS[dst.kind].inputs.includes(input)) return `${NODE_DEFS[dst.kind].title} has no input "${input}".`;
  const remaining = doc.edges.filter((e) => e.id !== ignoreEdgeId);
  if (remaining.some((e) => e.to === to && e.input === input && e.from === from)) return 'These nodes are already connected.';
  if (wouldCreateCycle(remaining, from, to)) return 'Rejected: this connection would create a loop.';
  return null;
}

export function connect(doc: GraphDoc, edgeId: string, from: string, to: string, input: string): Result<GraphDoc> {
  const err = checkConnection(doc, from, to, input);
  if (err) return fail(err);
  // A socket holds one link: a new link into it replaces the old one.
  const edges = doc.edges.filter((e) => !(e.to === to && e.input === input));
  return ok({ ...doc, edges: [...edges, { id: edgeId, from, to, input }] });
}

export function moveEdge(doc: GraphDoc, edgeId: string, to: string, input: string): Result<GraphDoc> {
  const edge = doc.edges.find((e) => e.id === edgeId);
  if (!edge) return fail('Link not found.');
  const err = checkConnection(doc, edge.from, to, input, edgeId);
  if (err) return fail(err);
  const edges = doc.edges
    .filter((e) => e.id !== edgeId && !(e.to === to && e.input === input))
    .concat({ ...edge, to, input });
  return ok({ ...doc, edges });
}

export function disconnect(doc: GraphDoc, edgeId: string): GraphDoc {
  return { ...doc, edges: doc.edges.filter((e) => e.id !== edgeId) };
}

/**
 * Validates an untrusted graph document (e.g. a JSON import or a stored record).
 * Returns every problem found so the user can fix the file, not just the first one.
 */
export function validateGraphDoc(raw: unknown): Result<GraphDoc> {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return fail('The file must contain a JSON object.');
  }
  const r = raw as Record<string, unknown>;
  if (r.format !== 'prism-graph') errors.push('Missing or wrong "format" (expected "prism-graph").');
  if (r.version !== 1) errors.push(`Unsupported graph version "${String(r.version)}" (expected 1).`);
  const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 80) : null;
  if (!name) errors.push('"name" must be a non-empty string.');

  const size = r.size as { width?: unknown; height?: unknown } | undefined;
  const sizeOk =
    size &&
    typeof size === 'object' &&
    [size.width, size.height].every((v) => Number.isInteger(v) && (v as number) >= MIN_CANVAS_SIZE && (v as number) <= MAX_CANVAS_SIZE);
  if (!sizeOk) errors.push(`"size" needs integer width and height from ${MIN_CANVAS_SIZE} to ${MAX_CANVAS_SIZE}.`);

  const nodesRaw = Array.isArray(r.nodes) ? r.nodes : null;
  const edgesRaw = Array.isArray(r.edges) ? r.edges : null;
  if (!nodesRaw) errors.push('"nodes" must be an array.');
  if (!edgesRaw) errors.push('"edges" must be an array.');
  if (!nodesRaw || !edgesRaw) return { ok: false, error: errors.join(' ') };

  const nodes: NodeInstance[] = [];
  const ids = new Set<string>();
  nodesRaw.forEach((item, i) => {
    const where = `nodes[${i}]`;
    const n = item as Record<string, unknown>;
    if (typeof n !== 'object' || n === null) return errors.push(`${where} must be an object.`);
    if (typeof n.id !== 'string' || !n.id) return errors.push(`${where}.id must be a non-empty string.`);
    if (ids.has(n.id)) return errors.push(`${where}.id "${n.id}" is duplicated.`);
    ids.add(n.id);
    if (!NODE_KINDS.includes(n.kind as NodeKind)) return errors.push(`${where}.kind "${String(n.kind)}" is not a known node type.`);
    const kind = n.kind as NodeKind;
    if (typeof n.x !== 'number' || typeof n.y !== 'number' || !Number.isFinite(n.x) || !Number.isFinite(n.y)) {
      errors.push(`${where} needs numeric x and y.`);
    }
    const label = typeof n.label === 'string' && n.label.trim() ? n.label.trim().slice(0, 60) : NODE_DEFS[kind].title;
    const specs = NODE_DEFS[kind].params;
    const params = (typeof n.params === 'object' && n.params !== null ? n.params : {}) as Record<string, unknown>;
    const clean: Record<string, ParamValue> = defaultParams(kind);
    for (const key of Object.keys(params)) {
      if (!specs[key]) errors.push(`${where}.params.${key} is not a parameter of ${kind}.`);
    }
    for (const [key, spec] of Object.entries(specs)) {
      if (!(key in params)) continue;
      const err = validateParam(spec, params[key], `${where}.params.${key}`);
      if (err) errors.push(err);
      else clean[key] = params[key] as ParamValue;
    }
    nodes.push({ id: n.id, kind, label, x: n.x as number, y: n.y as number, params: clean });
  });

  const edges: Edge[] = [];
  const socketsUsed = new Set<string>();
  edgesRaw.forEach((item, i) => {
    const where = `edges[${i}]`;
    const e = item as Record<string, unknown>;
    if (typeof e !== 'object' || e === null) return errors.push(`${where} must be an object.`);
    if (typeof e.id !== 'string' || !e.id) return errors.push(`${where}.id must be a non-empty string.`);
    const from = nodes.find((n) => n.id === e.from);
    const to = nodes.find((n) => n.id === e.to);
    if (!from) return errors.push(`${where} starts at unknown node "${String(e.from)}".`);
    if (!to) return errors.push(`${where} ends at unknown node "${String(e.to)}".`);
    if (from.kind === 'output') return errors.push(`${where}: an Output node has no output socket.`);
    if (typeof e.input !== 'string' || !NODE_DEFS[to.kind].inputs.includes(e.input)) {
      return errors.push(`${where} uses input "${String(e.input)}", which ${to.kind} does not have.`);
    }
    const socket = `${e.to}:${e.input}`;
    if (socketsUsed.has(socket)) return errors.push(`${where}: input "${e.input}" of "${to.label}" has more than one link.`);
    socketsUsed.add(socket);
    edges.push({ id: e.id, from: from.id, to: to.id, input: e.input });
  });

  for (const e of edges) {
    if (wouldCreateCycle(edges.filter((x) => x.id !== e.id), e.from, e.to)) {
      errors.push(`Edge "${e.id}" closes a loop, which graphs cannot contain.`);
      break;
    }
  }

  if (errors.length) return { ok: false, error: errors.join(' ') };
  return ok({
    format: 'prism-graph',
    version: 1,
    name: name as string,
    size: { width: (size as { width: number }).width, height: (size as { height: number }).height },
    nodes,
    edges,
  });
}

export function outputNodes(doc: GraphDoc): NodeInstance[] {
  return doc.nodes.filter((n) => n.kind === 'output');
}
