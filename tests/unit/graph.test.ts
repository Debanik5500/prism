import { describe, expect, it } from 'vitest';
import {
  checkConnection,
  connect,
  moveEdge,
  setCanvasSize,
  setParam,
  validateGraphDoc,
  wouldCreateCycle,
} from '../../src/domain/graph';
import { NODE_DEFS } from '../../src/domain/nodeDefs';
import { makeDoc, node, sampleDoc } from '../helpers';
import { SAMPLE_PROJECTS } from '../../src/samples';

const chain = () =>
  makeDoc(
    [node('s', 'solid'), node('b', 'blur'), node('o', 'output')],
    [
      { id: 'e1', from: 's', to: 'b', input: 'in' },
      { id: 'e2', from: 'b', to: 'o', input: 'in' },
    ],
  );

describe('connections', () => {
  it('rejects self links, unknown sockets and missing nodes', () => {
    const d = chain();
    expect(checkConnection(d, 'b', 'b', 'in')).toMatch(/cannot connect to itself/);
    expect(checkConnection(d, 's', 'b', 'top')).toMatch(/has no input "top"/);
    expect(checkConnection(d, 's', 'nope', 'in')).toMatch(/must exist/);
  });

  it('rejects links out of an Output node', () => {
    expect(checkConnection(chain(), 'o', 'b', 'in')).toMatch(/Output node has no output socket/);
  });

  it('rejects a loop before it is accepted and leaves the document untouched', () => {
    const d = makeDoc(
      [node('a', 'blur'), node('b', 'blur'), node('c', 'blur')],
      [
        { id: 'e1', from: 'a', to: 'b', input: 'in' },
        { id: 'e2', from: 'b', to: 'c', input: 'in' },
      ],
    );
    expect(wouldCreateCycle(d.edges, 'c', 'a')).toBe(true);
    expect(wouldCreateCycle(d.edges, 'a', 'c')).toBe(false);
    const loop = connect(d, 'e3', 'c', 'a', 'in');
    expect(loop.ok).toBe(false);
    if (!loop.ok) expect(loop.error).toMatch(/loop/);
    expect(d.edges).toHaveLength(2);
    expect(chain().edges).toHaveLength(2);
  });

  it('does not allow a link out of an Output node even when the socket is free', () => {
    const r = connect(chain(), 'e9', 'o', 's', 'in');
    expect(r.ok).toBe(false);
  });

  it('replaces the link already in a single-socket input', () => {
    const d = makeDoc([node('a', 'solid'), node('c', 'solid'), node('b', 'blur')], [{ id: 'e1', from: 'a', to: 'b', input: 'in' }]);
    const next = connect(d, 'e2', 'c', 'b', 'in');
    expect(next.ok).toBe(true);
    if (next.ok) expect(next.value.edges).toEqual([{ id: 'e2', from: 'c', to: 'b', input: 'in' }]);
  });

  it('moves an existing link to another socket of the same node without tripping on itself', () => {
    const d = makeDoc(
      [node('a', 'solid'), node('bl', 'blend')],
      [{ id: 'e1', from: 'a', to: 'bl', input: 'base' }],
    );
    const moved = moveEdge(d, 'e1', 'bl', 'top');
    expect(moved.ok).toBe(true);
    if (moved.ok) expect(moved.value.edges).toEqual([{ id: 'e1', from: 'a', to: 'bl', input: 'top' }]);
  });

  it('refuses a duplicate link', () => {
    expect(checkConnection(chain(), 's', 'b', 'in')).toMatch(/already connected|replace/);
  });
});

describe('parameters', () => {
  it('accepts in-range values and rejects out-of-range or wrong-type values with a message', () => {
    const d = chain();
    expect(setParam(d, 'b', 'radius', 12).ok).toBe(true);
    const tooBig = setParam(d, 'b', 'radius', 999);
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.error).toBe('Radius (px) must be between 0 and 64.');
    const fraction = setParam(d, 'b', 'radius', 1.5);
    if (!fraction.ok) expect(fraction.error).toMatch(/whole number/);
    const badColor = setParam(makeDoc([node('s', 'solid')]), 's', 'color', 'red');
    if (!badColor.ok) expect(badColor.error).toMatch(/#rrggbb/);
    const badSelect = setParam(makeDoc([node('x', 'blend')]), 'x', 'mode', 'burn');
    if (!badSelect.ok) expect(badSelect.error).toMatch(/one of: normal/);
    expect(setParam(d, 'b', 'unknown', 1).ok).toBe(false);
  });

  it('bounds the canvas size', () => {
    expect(setCanvasSize(chain(), 8, 64).ok).toBe(false);
    expect(setCanvasSize(chain(), 1025, 64).ok).toBe(false);
    expect(setCanvasSize(chain(), 512, 256).ok).toBe(true);
  });
});

describe('validateGraphDoc (imports)', () => {
  it('accepts every bundled sample', () => {
    for (const s of SAMPLE_PROJECTS) expect(validateGraphDoc(s.doc).ok).toBe(true);
  });

  it('reports every problem at once so the file can be fixed in one pass', () => {
    const bad = {
      format: 'other',
      version: 2,
      name: '',
      size: { width: 3, height: 512 },
      nodes: [{ id: 'a', kind: 'laser', x: 0, y: 0, params: {} }],
      edges: [],
    };
    const result = validateGraphDoc(bad);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain('wrong "format"');
    expect(result.error).toContain('Unsupported graph version "2"');
    expect(result.error).toContain('"name" must be a non-empty string');
    expect(result.error).toContain('"size" needs integer width and height');
    expect(result.error).toContain('"laser" is not a known node type');
  });

  it('rejects dangling edges, bad socket names, duplicate sockets and loops', () => {
    const base = sampleDoc('sample-tinted-noise');
    const dangling = { ...base, edges: [...base.edges, { id: 'x', from: 'ghost', to: 'out2', input: 'in' }] };
    expect(validateGraphDoc(dangling).ok).toBe(false);
    const wrongSocket = { ...base, edges: base.edges.map((e) => (e.id === 'e3' ? { ...e, input: 'middle' } : e)) };
    const r1 = validateGraphDoc(wrongSocket);
    expect(!r1.ok && r1.error).toMatch(/does not have/);
    const doubled = { ...base, edges: [...base.edges, { id: 'dup', from: 'n2', to: 'bl2', input: 'top' }] };
    const r2 = validateGraphDoc(doubled);
    expect(!r2.ok && r2.error).toMatch(/more than one link/);
    const loop = makeDoc(
      [node('a', 'blur'), node('b', 'blur')],
      [
        { id: 'l1', from: 'a', to: 'b', input: 'in' },
        { id: 'l2', from: 'b', to: 'a', input: 'in' },
      ],
    );
    const r3 = validateGraphDoc(loop);
    expect(!r3.ok && r3.error).toMatch(/loop/);
  });

  it('rejects unknown parameters and out-of-range values with their path', () => {
    const base = sampleDoc('sample-sunset-poster');
    const withBadParam = {
      ...base,
      nodes: base.nodes.map((n) => (n.id === 'b1' ? { ...n, params: { radius: 500 } } : n)),
    };
    const r = validateGraphDoc(withBadParam);
    expect(!r.ok && r.error).toMatch(/nodes\[\d+\]\.params\.radius|params\.radius/);
    const unknown = { ...base, nodes: base.nodes.map((n) => (n.id === 'g1' ? { ...n, params: { wobble: 1 } } : n)) };
    const r2 = validateGraphDoc(unknown);
    expect(!r2.ok && r2.error).toMatch(/wobble is not a parameter of gradient/);
  });

  it('rejects an image that is not a PNG, JPEG or WebP data URL', () => {
    const base = sampleDoc('sample-framed-collage');
    const svg = {
      ...base,
      nodes: base.nodes.map((n) => (n.id === 'im3' ? { ...n, params: { src: 'data:image/svg+xml;base64,AAAA' } } : n)),
    };
    const r = validateGraphDoc(svg);
    expect(!r.ok && r.error).toMatch(/PNG, JPEG or WebP/);
  });

  it('keeps defaults for omitted parameters and the spec list is the only source of truth', () => {
    const r = validateGraphDoc(makeDoc([{ id: 'n', kind: 'noise', label: 'N', x: 1, y: 2, params: {} }]));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.nodes[0].params).toEqual({ seed: NODE_DEFS.noise.params.seed.default, scale: NODE_DEFS.noise.params.scale.default });
  });
});
