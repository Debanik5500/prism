import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { NODE_DEFS } from '../domain/nodeDefs';
import type { NodeInstance } from '../domain/types';
import type { Pixels } from '../engine/operators';
import { paintThumbnail } from '../app/canvasIO';
import { HEADER_H, NODE_W, PAD, PORT_ROW, THUMB_H, nodeHeight } from './layout';

interface NodeViewProps {
  node: NodeInstance;
  x: number;
  y: number;
  selected: boolean;
  connectedInputs: Set<string>;
  result?: Pixels;
  error?: string;
  onBodyPointerDown: (e: ReactPointerEvent) => void;
  onInputPointerDown: (e: ReactPointerEvent, input: string) => void;
  onOutputPointerDown: (e: ReactPointerEvent) => void;
}

export function NodeView(props: NodeViewProps) {
  const { node, x, y, selected, connectedInputs, result, error } = props;
  const thumb = useRef<HTMLCanvasElement>(null);
  const def = NODE_DEFS[node.kind];
  const hasOutput = node.kind !== 'output';

  useEffect(() => {
    if (thumb.current && result) paintThumbnail(thumb.current, result);
  }, [result]);

  return (
    <div
      className={`node node-${node.kind}${selected ? ' selected' : ''}${error ? ' has-error' : ''}`}
      data-testid="node"
      data-node-id={node.id}
      data-kind={node.kind}
      style={{ left: x, top: y, width: NODE_W, height: nodeHeight(node) }}
      onPointerDown={props.onBodyPointerDown}
    >
      <div className="node-header" style={{ height: HEADER_H }}>
        <span className="node-title">{node.label}</span>
        <span className="node-kind">{def.title}</span>
      </div>
      <div className="node-thumb" style={{ margin: `0 ${PAD}px`, height: THUMB_H }}>
        <canvas ref={thumb} width={NODE_W - PAD * 2} height={THUMB_H} />
        {!result && (
          <span className="node-thumb-msg" title={error}>
            {error ? `Error: ${error}` : 'Rendering...'}
          </span>
        )}
      </div>
      {def.inputs.map((input, i) => {
        const connected = connectedInputs.has(input);
        return (
          <div
            key={input}
            className={`port port-in${connected ? ' connected' : ''}`}
            data-testid="input-port"
            data-input-port
            data-node={node.id}
            data-input={input}
            style={{ top: HEADER_H + THUMB_H + PAD + i * PORT_ROW, height: PORT_ROW }}
            onPointerDown={(e) => props.onInputPointerDown(e, input)}
            title={connected ? `Drag to move this link, drop on empty canvas to unplug` : `Input "${input}"`}
          >
            <span className="port-dot" />
            <span className="port-label">{input}</span>
          </div>
        );
      })}
      {hasOutput && (
        <div
          className="port port-out"
          data-testid="output-port"
          data-output-port
          data-node={node.id}
          style={{ top: HEADER_H + THUMB_H / 2 - PORT_ROW / 2, height: PORT_ROW }}
          onPointerDown={props.onOutputPointerDown}
          title="Drag to a matching input to connect"
        >
          <span className="port-dot" />
        </div>
      )}
    </div>
  );
}
