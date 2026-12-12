import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from 'react';
import { NODE_DEFS } from '../domain/nodeDefs';
import type { GraphDoc, NodeInstance } from '../domain/types';
import type { Pixels } from '../engine/operators';
import type { EditorAction } from '../state/editorState';
import { NodeView } from './NodeView';
import { NODE_W, edgePath, inputPort, nodeHeight, outputPort } from './layout';

export interface CanvasHandle {
  fit(): void;
  /** World coordinates at the center of the visible area. */
  centerWorld(): { x: number; y: number };
}

interface GraphCanvasProps {
  doc: GraphDoc;
  selectedId: string | null;
  outputs: Map<string, Pixels>;
  errors: Map<string, string>;
  dispatch: (action: EditorAction) => void;
  newId: (prefix: string) => string;
}

interface View {
  x: number;
  y: number;
  zoom: number;
}

type Drag =
  | { kind: 'pan'; sx: number; sy: number; ox: number; oy: number }
  | { kind: 'node'; id: string; sx: number; sy: number; ox: number; oy: number; x: number; y: number; moved: boolean }
  | { kind: 'link'; from: string }
  | { kind: 'relink'; edgeId: string; source: string };

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2.5;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const GraphCanvas = forwardRef<CanvasHandle, GraphCanvasProps>(function GraphCanvas(props, ref) {
  const { doc, selectedId, outputs, errors, dispatch, newId } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 40, y: 40, zoom: 1 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [live, setLive] = useState<{ id: string; x: number; y: number } | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  // Handlers attached to window must see the latest document, not the one from when they were created.
  const latest = useRef({ doc, dispatch, newId });
  latest.current = { doc, dispatch, newId };

  const worldFromClient = (cx: number, cy: number) => {
    const rect = wrapRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (cx - rect.left - v.x) / v.zoom, y: (cy - rect.top - v.y) / v.zoom };
  };

  const fit = () => {
    const el = wrapRef.current;
    if (!el) return;
    const { doc: d } = latest.current;
    const cw = el.clientWidth;
    const ch = el.clientHeight;
    if (d.nodes.length === 0) {
      setView({ x: 40, y: 40, zoom: 1 });
      return;
    }
    const minX = Math.min(...d.nodes.map((n) => n.x));
    const minY = Math.min(...d.nodes.map((n) => n.y));
    const maxX = Math.max(...d.nodes.map((n) => n.x + NODE_W));
    const maxY = Math.max(...d.nodes.map((n) => n.y + nodeHeight(n)));
    const bw = maxX - minX;
    const bh = maxY - minY;
    const zoom = clamp(Math.min((cw - 80) / bw, (ch - 80) / bh, 1.2), MIN_ZOOM, MAX_ZOOM);
    setView({ x: (cw - bw * zoom) / 2 - minX * zoom, y: (ch - bh * zoom) / 2 - minY * zoom, zoom });
  };

  useImperativeHandle(ref, () => ({
    fit,
    centerWorld: () => {
      const el = wrapRef.current;
      const v = viewRef.current;
      const cw = el?.clientWidth ?? 800;
      const ch = el?.clientHeight ?? 600;
      return { x: Math.round((cw / 2 - v.x) / v.zoom - NODE_W / 2), y: Math.round((ch / 2 - v.y) / v.zoom - 60) };
    },
  }));

  // Fit once on mount (the parent remounts this component per project).
  useEffect(() => {
    fit();
    return () => cleanupRef.current?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mouse wheel zooms around the cursor. Needs a non-passive listener so the page does not scroll.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      setView((v) => {
        const zoom = clamp(v.zoom * Math.exp(-e.deltaY * 0.0015), MIN_ZOOM, MAX_ZOOM);
        const k = zoom / v.zoom;
        return { zoom, x: mx - (mx - v.x) * k, y: my - (my - v.y) * k };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const zoomBy = (factor: number) => {
    const el = wrapRef.current!;
    const mx = el.clientWidth / 2;
    const my = el.clientHeight / 2;
    setView((v) => {
      const zoom = clamp(v.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      const k = zoom / v.zoom;
      return { zoom, x: mx - (mx - v.x) * k, y: my - (my - v.y) * k };
    });
  };

  /** Starts a drag and wires window listeners that end it on pointer release. */
  const beginDrag = (drag: Drag, onMove: (e: PointerEvent) => void, onUp: (e: PointerEvent) => void) => {
    cleanupRef.current?.();
    dragRef.current = drag;
    const move = (e: PointerEvent) => onMove(e);
    const up = (e: PointerEvent) => {
      onUp(e); // reads dragRef, so it must run before cleanup clears it
      cleanupRef.current?.();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    cleanupRef.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      dragRef.current = null;
      cleanupRef.current = null;
    };
  };

  const onBackgroundDown = (e: ReactPointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    dispatch({ type: 'select', id: null });
    const v = viewRef.current;
    beginDrag(
      { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: v.x, oy: v.y },
      (m) => {
        const d = dragRef.current;
        if (d?.kind !== 'pan') return;
        setView((cur) => ({ ...cur, x: d.ox + (m.clientX - d.sx), y: d.oy + (m.clientY - d.sy) }));
      },
      () => {},
    );
  };

  const onNodeDown = (e: ReactPointerEvent, node: NodeInstance) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    dispatch({ type: 'select', id: node.id });
    const zoom = viewRef.current.zoom;
    beginDrag(
      { kind: 'node', id: node.id, sx: e.clientX, sy: e.clientY, ox: node.x, oy: node.y, x: node.x, y: node.y, moved: false },
      (m) => {
        const d = dragRef.current;
        if (d?.kind !== 'node') return;
        const dx = (m.clientX - d.sx) / zoom;
        const dy = (m.clientY - d.sy) / zoom;
        if (Math.abs(dx) + Math.abs(dy) > 1) d.moved = true;
        d.x = Math.round(d.ox + dx);
        d.y = Math.round(d.oy + dy);
        setLive({ id: d.id, x: d.x, y: d.y });
      },
      () => {
        // One history entry per drag, written on release.
        const d = dragRef.current;
        setLive(null);
        if (d?.kind === 'node' && d.moved) latest.current.dispatch({ type: 'moveNode', id: d.id, x: d.x, y: d.y });
      },
    );
  };

  const onOutputDown = (e: ReactPointerEvent, nodeId: string) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    setCursor(worldFromClient(e.clientX, e.clientY));
    beginDrag(
      { kind: 'link', from: nodeId },
      (m) => setCursor(worldFromClient(m.clientX, m.clientY)),
      (u) => {
        setCursor(null);
        const target = inputUnder(u);
        if (target && target.node !== nodeId) {
          latest.current.dispatch({ type: 'connect', edgeId: latest.current.newId('edge'), from: nodeId, to: target.node, input: target.input });
        }
      },
    );
  };

  const onInputDown = (e: ReactPointerEvent, nodeId: string, input: string) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    const edge = latest.current.doc.edges.find((x) => x.to === nodeId && x.input === input);
    if (!edge) return; // only an existing link can be picked up from an input
    setCursor(worldFromClient(e.clientX, e.clientY));
    beginDrag(
      { kind: 'relink', edgeId: edge.id, source: edge.from },
      (m) => setCursor(worldFromClient(m.clientX, m.clientY)),
      (u) => {
        setCursor(null);
        const target = inputUnder(u);
        const { dispatch: send } = latest.current;
        if (target) {
          if (target.node !== nodeId || target.input !== input) {
            send({ type: 'moveEdge', edgeId: edge.id, to: target.node, input: target.input });
          }
          return;
        }
        // Dropped on empty canvas unplugs the link. Dropped on another node, it is left as it was.
        const el = document.elementFromPoint(u.clientX, u.clientY) as HTMLElement | null;
        if (!el?.closest('[data-node]')) send({ type: 'disconnect', edgeId: edge.id });
      },
    );
  };

  // Output ports and link previews need node positions, including one currently being dragged.
  const positionOf = (n: NodeInstance) => (live && live.id === n.id ? { ...n, x: live.x, y: live.y } : n);
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const connectedInputs = new Map<string, Set<string>>();
  for (const e of doc.edges) {
    if (!connectedInputs.has(e.to)) connectedInputs.set(e.to, new Set());
    connectedInputs.get(e.to)!.add(e.input);
  }

  const edgeShapes = doc.edges.flatMap((e) => {
    const from = byId.get(e.from);
    const to = byId.get(e.to);
    if (!from || !to) return [];
    const toIndex = NODE_DEFS[to.kind].inputs.indexOf(e.input);
    const d = edgePath(outputPort(positionOf(from)), inputPort(positionOf(to), toIndex));
    return [<path key={e.id} d={d} className="edge" data-testid="edge" data-from={e.from} data-to={e.to} data-input={e.input} />];
  });

  let preview: ReactElement | null = null;
  const dragging = dragRef.current;
  if (cursor && dragging && (dragging.kind === 'link' || dragging.kind === 'relink')) {
    const srcId = dragging.kind === 'link' ? dragging.from : dragging.source;
    const src = byId.get(srcId);
    if (src) {
      const a = outputPort(positionOf(src));
      preview = <path d={edgePath(a, cursor)} className="edge edge-preview" />;
    }
  }

  return (
    <div className="canvas-wrap" ref={wrapRef} onPointerDown={onBackgroundDown} data-testid="graph-canvas">
      <div
        className="canvas-grid"
        style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${24 * view.zoom}px ${24 * view.zoom}px` }}
      />
      <div className="world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
        <svg className="edges" width={1} height={1}>
          {edgeShapes}
          {preview}
        </svg>
        {doc.nodes.map((n) => {
          const p = positionOf(n);
          return (
            <NodeView
              key={n.id}
              node={n}
              x={p.x}
              y={p.y}
              selected={selectedId === n.id}
              connectedInputs={connectedInputs.get(n.id) ?? new Set()}
              result={outputs.get(n.id)}
              error={errors.get(n.id)}
              onBodyPointerDown={(e) => onNodeDown(e, n)}
              onInputPointerDown={(e, input) => onInputDown(e, n.id, input)}
              onOutputPointerDown={(e) => onOutputDown(e, n.id)}
            />
          );
        })}
      </div>
      <div className="canvas-controls" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" onClick={() => zoomBy(1 / 1.2)} aria-label="Zoom out">−</button>
        <span className="zoom-readout" data-testid="zoom">{Math.round(view.zoom * 100)}%</span>
        <button type="button" onClick={() => zoomBy(1.2)} aria-label="Zoom in">+</button>
        <button type="button" onClick={fit}>Fit</button>
      </div>
      {doc.nodes.length === 0 && <div className="canvas-empty">Add a node from the left panel to begin.</div>}
    </div>
  );
});

/** Finds the input socket under the pointer at release time. */
function inputUnder(e: PointerEvent): { node: string; input: string } | null {
  const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
  const port = el?.closest('[data-input-port]') as HTMLElement | null;
  if (!port?.dataset.node || !port.dataset.input) return null;
  return { node: port.dataset.node, input: port.dataset.input };
}
