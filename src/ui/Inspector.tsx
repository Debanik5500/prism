import { useEffect, useRef, useState } from 'react';
import { NODE_DEFS, type ParamSpec } from '../domain/nodeDefs';
import type { GraphDoc, NodeInstance, ParamValue } from '../domain/types';
import { MAX_CANVAS_SIZE, MIN_CANVAS_SIZE } from '../domain/types';
import type { Pixels } from '../engine/operators';
import { paintThumbnail, readImageFile } from '../app/canvasIO';
import type { EditorAction } from '../state/editorState';

interface InspectorProps {
  doc: GraphDoc;
  selected: NodeInstance | null;
  nodeError?: string;
  preview?: Pixels;
  previewError?: string;
  dispatch: (action: EditorAction) => void;
}

export function Inspector({ doc, selected, nodeError, preview, previewError, dispatch }: InspectorProps) {
  return (
    <aside className="inspector" aria-label="Inspector">
      <section className="panel">
        <h2>Output preview</h2>
        <PreviewCanvas pixels={preview} size={doc.size} error={previewError} />
        <p className="muted small">
          {doc.size.width} x {doc.size.height} px. Every change re-renders the whole graph on the CPU.
        </p>
      </section>

      {selected ? (
        <NodeSection doc={doc} node={selected} error={nodeError} dispatch={dispatch} />
      ) : (
        <CanvasSection doc={doc} dispatch={dispatch} />
      )}
    </aside>
  );
}

function PreviewCanvas({ pixels, size, error }: { pixels?: Pixels; size: { width: number; height: number }; error?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const ratio = size.height / size.width;
  const width = 256;
  const height = Math.round(width * ratio);
  useEffect(() => {
    if (ref.current && pixels) paintThumbnail(ref.current, pixels);
  }, [pixels]);
  return (
    <div className="preview-frame" style={{ aspectRatio: `${size.width} / ${size.height}` }} data-testid="preview">
      <canvas ref={ref} width={width} height={Math.max(1, height)} />
      {!pixels && <span className="preview-msg">{error ?? 'No output yet'}</span>}
    </div>
  );
}

function NodeSection({ doc, node, error, dispatch }: { doc: GraphDoc; node: NodeInstance; error?: string; dispatch: InspectorProps['dispatch'] }) {
  const def = NODE_DEFS[node.kind];
  const [label, setLabel] = useState(node.label);
  useEffect(() => setLabel(node.label), [node.id, node.label]);

  const commitLabel = () => {
    if (label.trim() !== node.label) dispatch({ type: 'rename', id: node.id, label });
  };

  const incoming = def.inputs.map((input) => {
    const edge = doc.edges.find((e) => e.to === node.id && e.input === input);
    const source = edge && doc.nodes.find((n) => n.id === edge.from);
    return { input, edge, source };
  });
  const outgoingCount = doc.edges.filter((e) => e.from === node.id).length;

  return (
    <section className="panel" data-testid="node-inspector">
      <h2>{def.title}</h2>
      <p className="muted small">{def.description}</p>
      <label className="field">
        <span>Name</span>
        <input
          data-testid="node-name"
          value={label}
          maxLength={60}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={commitLabel}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </label>

      {error && <p className="notice-error small" data-testid="node-error">{error}</p>}

      {Object.entries(def.params).map(([key, spec]) => (
        <ParamControl
          key={key}
          spec={spec}
          value={node.params[key]}
          onChange={(value) => dispatch({ type: 'setParam', id: node.id, key, value })}
          onDone={() => dispatch({ type: 'endEdit' })}
          testId={`param-${key}`}
        />
      ))}

      {def.inputs.length > 0 && (
        <div className="field">
          <span>Inputs</span>
          {incoming.map(({ input, edge, source }) => (
            <div className="link-row" key={input}>
              <span>
                {input}: {source ? <strong>{source.label}</strong> : <em className="muted">not connected</em>}
              </span>
              {edge && (
                <button type="button" className="small-btn" onClick={() => dispatch({ type: 'disconnect', edgeId: edge.id })}>
                  Unplug
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {node.kind !== 'output' && <p className="muted small">Feeds {outgoingCount} link{outgoingCount === 1 ? '' : 's'}.</p>}

      <button type="button" className="danger" onClick={() => dispatch({ type: 'deleteNode', id: node.id })}>
        Delete node
      </button>
    </section>
  );
}

function ParamControl({
  spec,
  value,
  onChange,
  onDone,
  testId,
}: {
  spec: ParamSpec;
  value: ParamValue;
  onChange: (v: ParamValue) => void;
  onDone: () => void;
  testId: string;
}) {
  switch (spec.type) {
    case 'number':
      return (
        <div className="field" data-testid={testId}>
          <span>{spec.label}</span>
          <div className="number-row">
            <input
              type="range"
              aria-label={spec.label}
              min={spec.min}
              max={spec.max}
              step={spec.step}
              value={Number(value)}
              onChange={(e) => onChange(Number(e.target.value))}
              onPointerUp={onDone}
              onKeyUp={onDone}
            />
            <NumberInput value={Number(value)} min={spec.min} max={spec.max} step={spec.step} label={spec.label} onCommit={onChange} onDone={onDone} />
          </div>
        </div>
      );
    case 'color':
      return (
        <label className="field" data-testid={testId}>
          <span>{spec.label}</span>
          <div className="number-row">
            <input type="color" value={String(value)} onChange={(e) => onChange(e.target.value)} onBlur={onDone} />
            <code>{String(value)}</code>
          </div>
        </label>
      );
    case 'select':
      return (
        <label className="field" data-testid={testId}>
          <span>{spec.label}</span>
          <select value={String(value)} onChange={(e) => onChange(e.target.value)}>
            {spec.options.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </label>
      );
    case 'image':
      return <ImagePicker value={String(value)} onChange={onChange} testId={testId} label={spec.label} />;
  }
}

function NumberInput({
  value,
  min,
  max,
  step,
  label,
  onCommit,
  onDone,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  onCommit: (v: number) => void;
  onDone: () => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);
  // Only resync from the document when the user is not typing; the reducer rejects bad values with a notice.
  useEffect(() => {
    if (!focused) setDraft(String(value));
  }, [value, focused]);

  const commit = () => {
    setFocused(false);
    const n = Number(draft);
    if (draft.trim() !== '' && Number.isFinite(n) && n !== value) onCommit(n);
    onDone();
  };

  return (
    <input
      type="number"
      aria-label={`${label} value`}
      className="num"
      min={min}
      max={max}
      step={step}
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function ImagePicker({ value, onChange, testId, label }: { value: string; onChange: (v: string) => void; testId: string; label: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await readImageFile(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="field" data-testid={testId}>
      <span>{label}</span>
      <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Choose image" disabled={busy} onChange={(e) => pick(e.target.files?.[0])} />
      {value ? (
        <div className="link-row">
          <span className="muted small">Image embedded in project ({Math.round(value.length / 1024)} KB)</span>
          <button type="button" className="small-btn" onClick={() => onChange('')}>
            Remove
          </button>
        </div>
      ) : (
        <p className="muted small">No image chosen. This node outputs nothing until you pick one.</p>
      )}
      {error && <p className="notice-error small" data-testid="image-error">{error}</p>}
    </div>
  );
}

function CanvasSection({ doc, dispatch }: { doc: GraphDoc; dispatch: InspectorProps['dispatch'] }) {
  return (
    <section className="panel" data-testid="canvas-settings">
      <h2>Canvas</h2>
      <p className="muted small">Select a node to edit its settings. Size applies to every node in this graph.</p>
      <div className="field">
        <span>Width and height (px)</span>
        <div className="number-row">
          <NumberInput
            value={doc.size.width}
            min={MIN_CANVAS_SIZE}
            max={MAX_CANVAS_SIZE}
            step={1}
            label="Canvas width"
            onCommit={(w) => dispatch({ type: 'setSize', width: w, height: doc.size.height })}
            onDone={() => dispatch({ type: 'endEdit' })}
          />
          <NumberInput
            value={doc.size.height}
            min={MIN_CANVAS_SIZE}
            max={MAX_CANVAS_SIZE}
            step={1}
            label="Canvas height"
            onCommit={(h) => dispatch({ type: 'setSize', width: doc.size.width, height: h })}
            onDone={() => dispatch({ type: 'endEdit' })}
          />
        </div>
      </div>
      <p className="muted small">Shortcuts: Delete removes the selected node, Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z redoes.</p>
    </section>
  );
}
