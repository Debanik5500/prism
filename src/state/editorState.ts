import {
  addNode,
  connect,
  disconnect,
  moveEdge,
  moveNode,
  removeNode,
  renameNode,
  setCanvasSize,
  setParam,
  type Result,
} from '../domain/graph';
import type { GraphDoc, NodeInstance, ParamValue } from '../domain/types';

export const HISTORY_LIMIT = 200;

export interface EditorState {
  doc: GraphDoc;
  past: GraphDoc[];
  future: GraphDoc[];
  selectedId: string | null;
  /** Consecutive edits that share a key (e.g. slider drags) collapse into one undo step. */
  coalesceKey: string | null;
  notice: { kind: 'error' | 'info'; text: string } | null;
}

export type EditorAction =
  | { type: 'load'; doc: GraphDoc }
  | { type: 'addNode'; node: NodeInstance }
  | { type: 'moveNode'; id: string; x: number; y: number }
  | { type: 'deleteNode'; id: string }
  | { type: 'rename'; id: string; label: string }
  | { type: 'setParam'; id: string; key: string; value: ParamValue }
  | { type: 'setName'; name: string }
  | { type: 'setSize'; width: number; height: number }
  | { type: 'connect'; edgeId: string; from: string; to: string; input: string }
  | { type: 'moveEdge'; edgeId: string; to: string; input: string }
  | { type: 'disconnect'; edgeId: string }
  | { type: 'select'; id: string | null }
  /** Ends a coalesced edit (e.g. a slider was released) so the next change starts a new undo step. */
  | { type: 'endEdit' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'notify'; kind: 'error' | 'info'; text: string }
  | { type: 'dismissNotice' };

export function createEditorState(doc: GraphDoc): EditorState {
  return { doc, past: [], future: [], selectedId: null, coalesceKey: null, notice: null };
}

function commit(state: EditorState, result: Result<GraphDoc>, coalesceKey: string | null = null): EditorState {
  if (!result.ok) return { ...state, notice: { kind: 'error', text: result.error } };
  const sameStep = coalesceKey !== null && state.coalesceKey === coalesceKey && state.past.length > 0;
  const past = sameStep ? state.past : [...state.past, state.doc].slice(-HISTORY_LIMIT);
  return { ...state, doc: result.value, past, future: [], coalesceKey, notice: null };
}

/** Like commit, but for operations that always succeed. */
const apply = (state: EditorState, doc: GraphDoc, coalesceKey: string | null = null) =>
  commit(state, { ok: true, value: doc }, coalesceKey);

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case 'load':
      return createEditorState(action.doc);

    case 'addNode':
      return { ...apply(state, addNode(state.doc, action.node)), selectedId: action.node.id };

    case 'moveNode':
      return apply(state, moveNode(state.doc, action.id, action.x, action.y), null);

    case 'deleteNode':
      return {
        ...apply(state, removeNode(state.doc, action.id)),
        selectedId: state.selectedId === action.id ? null : state.selectedId,
      };

    case 'rename':
      return commit(state, renameNode(state.doc, action.id, action.label));

    case 'setParam':
      return commit(state, setParam(state.doc, action.id, action.key, action.value), `param:${action.id}:${action.key}`);

    case 'setName':
      return commit(
        state,
        action.name.trim()
          ? { ok: true, value: { ...state.doc, name: action.name.trim().slice(0, 80) } }
          : { ok: false, error: 'Project name cannot be empty.' },
        'name',
      );

    case 'setSize':
      return commit(state, setCanvasSize(state.doc, action.width, action.height), `size`);

    case 'connect':
      return commit(state, connect(state.doc, action.edgeId, action.from, action.to, action.input));

    case 'moveEdge':
      return commit(state, moveEdge(state.doc, action.edgeId, action.to, action.input));

    case 'disconnect':
      return apply(state, disconnect(state.doc, action.edgeId));

    case 'select':
      return { ...state, selectedId: action.id };

    case 'endEdit':
      return state.coalesceKey === null ? state : { ...state, coalesceKey: null };

    case 'undo': {
      const prev = state.past[state.past.length - 1];
      if (!prev) return { ...state, notice: { kind: 'info', text: 'Nothing to undo.' } };
      return {
        ...state,
        doc: prev,
        past: state.past.slice(0, -1),
        future: [state.doc, ...state.future],
        coalesceKey: null,
        selectedId: prev.nodes.some((n) => n.id === state.selectedId) ? state.selectedId : null,
        notice: null,
      };
    }

    case 'redo': {
      const next = state.future[0];
      if (!next) return { ...state, notice: { kind: 'info', text: 'Nothing to redo.' } };
      return {
        ...state,
        doc: next,
        past: [...state.past, state.doc],
        future: state.future.slice(1),
        coalesceKey: null,
        selectedId: next.nodes.some((n) => n.id === state.selectedId) ? state.selectedId : null,
        notice: null,
      };
    }

    case 'notify':
      return { ...state, notice: { kind: action.kind, text: action.text } };

    case 'dismissNotice':
      return { ...state, notice: null };
  }
}
