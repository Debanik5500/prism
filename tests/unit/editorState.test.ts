import { describe, expect, it } from 'vitest';
import { createEditorState, editorReducer, HISTORY_LIMIT, type EditorAction, type EditorState } from '../../src/state/editorState';
import { makeDoc, node } from '../helpers';
import { makeNode } from '../../src/domain/graph';

const run = (state: EditorState, actions: EditorAction[]) => actions.reduce(editorReducer, state);

const start = () =>
  createEditorState(
    makeDoc(
      [node('s', 'solid', { color: '#000000', alpha: 1 }), node('o', 'output')],
      [{ id: 'e1', from: 's', to: 'o', input: 'in' }],
    ),
  );

describe('editor history', () => {
  it('undo and redo restore added nodes', () => {
    const s = run(start(), [{ type: 'addNode', node: makeNode('b', 'blur', 10, 10) }]);
    expect(s.doc.nodes.map((n) => n.id)).toContain('b');
    const undone = run(s, [{ type: 'undo' }]);
    expect(undone.doc.nodes.map((n) => n.id)).not.toContain('b');
    const redone = run(undone, [{ type: 'redo' }]);
    expect(redone.doc.nodes.map((n) => n.id)).toContain('b');
  });

  it('a slider drag (same parameter, no break) is one undo step', () => {
    const s = run(start(), [
      { type: 'setParam', id: 's', key: 'alpha', value: 0.9 },
      { type: 'setParam', id: 's', key: 'alpha', value: 0.7 },
      { type: 'setParam', id: 's', key: 'alpha', value: 0.4 },
    ]);
    expect(s.past).toHaveLength(1);
    const back = run(s, [{ type: 'undo' }]);
    expect(back.doc.nodes.find((n) => n.id === 's')!.params.alpha).toBe(1);
  });

  it('endEdit separates two drags on the same parameter into two steps', () => {
    const s = run(start(), [
      { type: 'setParam', id: 's', key: 'alpha', value: 0.5 },
      { type: 'endEdit' },
      { type: 'setParam', id: 's', key: 'alpha', value: 0.2 },
    ]);
    expect(s.past).toHaveLength(2);
  });

  it('a rejected edit changes nothing, adds no history and reports the reason', () => {
    const before = start();
    const s = run(before, [{ type: 'setParam', id: 's', key: 'alpha', value: 5 }]);
    expect(s.doc).toBe(before.doc);
    expect(s.past).toHaveLength(0);
    expect(s.notice).toEqual({ kind: 'error', text: 'Alpha must be between 0 and 1.' });
  });

  it('a rejected loop is refused without mutating state', () => {
    const doc = makeDoc(
      [node('a', 'blur'), node('b', 'blur')],
      [{ id: 'e1', from: 'a', to: 'b', input: 'in' }],
    );
    const s = run(createEditorState(doc), [{ type: 'connect', edgeId: 'e2', from: 'b', to: 'a', input: 'in' }]);
    expect(s.doc.edges).toHaveLength(1);
    expect(s.past).toHaveLength(0);
    expect(s.notice?.text).toMatch(/loop/);
  });

  it('undo and redo with empty stacks say so instead of failing', () => {
    expect(run(start(), [{ type: 'undo' }]).notice?.text).toBe('Nothing to undo.');
    expect(run(start(), [{ type: 'redo' }]).notice?.text).toBe('Nothing to redo.');
  });

  it('a new edit clears the redo stack', () => {
    const s = run(start(), [
      { type: 'setParam', id: 's', key: 'alpha', value: 0.5 },
      { type: 'undo' },
      { type: 'setParam', id: 's', key: 'alpha', value: 0.6 },
    ]);
    expect(s.future).toHaveLength(0);
  });

  it('deleting the selected node clears the selection; undo brings the node back', () => {
    const s = run(start(), [
      { type: 'select', id: 's' },
      { type: 'deleteNode', id: 's' },
    ]);
    expect(s.selectedId).toBeNull();
    expect(s.doc.edges).toHaveLength(0);
    const back = run(s, [{ type: 'undo' }]);
    expect(back.doc.nodes.some((n) => n.id === 's')).toBe(true);
    expect(back.doc.edges).toHaveLength(1);
  });

  it('keeps at most HISTORY_LIMIT undo steps', () => {
    const actions: EditorAction[] = [];
    for (let i = 0; i < HISTORY_LIMIT + 25; i++) {
      actions.push({ type: 'moveNode', id: 's', x: i, y: 0 }, { type: 'endEdit' });
    }
    expect(run(start(), actions).past).toHaveLength(HISTORY_LIMIT);
  });

  it('moving a node is one undoable step', () => {
    const s = run(start(), [{ type: 'moveNode', id: 's', x: 300, y: 200 }]);
    expect(s.doc.nodes.find((n) => n.id === 's')).toMatchObject({ x: 300, y: 200 });
    expect(run(s, [{ type: 'undo' }]).doc.nodes.find((n) => n.id === 's')).toMatchObject({ x: 0, y: 0 });
  });
});
