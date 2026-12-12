import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { blankProject, SAMPLE_PROJECTS } from './samples';
import { makeNode, outputNodes, validateGraphDoc } from './domain/graph';
import type { GraphDoc, NodeKind } from './domain/types';
import { evaluateGraph } from './engine/evaluate';
import type { Pixels } from './engine/operators';
import { createEditorState, editorReducer } from './state/editorState';
import { openPrismDb, type PrismDB } from './storage/db';
import {
  countProjects,
  deleteProject,
  listProjects,
  loadProject,
  resetToSamples,
  saveProject,
  type ProjectSummary,
} from './storage/projects';
import { decodeDataUrl, downloadBlob, pixelsToPngBlob } from './app/canvasIO';
import { GraphCanvas, type CanvasHandle } from './ui/GraphCanvas';
import { freeSpot } from './ui/layout';
import { Inspector } from './ui/Inspector';
import { Sidebar } from './ui/Sidebar';
import { Toolbar } from './ui/Toolbar';

const LAST_PROJECT_KEY = 'prism:lastProject';
const AUTOSAVE_MS = 400;

// localStorage only remembers which project to reopen for this browser. Failures are harmless.
const rememberProject = (id: string) => {
  try {
    localStorage.setItem(LAST_PROJECT_KEY, id);
  } catch {
    /* private mode or blocked storage */
  }
};
const recalledProject = (): string | null => {
  try {
    return localStorage.getItem(LAST_PROJECT_KEY);
  } catch {
    return null;
  }
};

const newId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'prism';

export default function App() {
  const [state, dispatch] = useReducer(editorReducer, undefined, () => createEditorState(blankProject('Untitled')));
  const [db, setDb] = useState<PrismDB | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState('');
  const [fatal, setFatal] = useState<string | null>(null);
  const [images, setImages] = useState<Map<string, Pixels>>(() => new Map());
  const [imageErrors, setImageErrors] = useState<Map<string, string>>(() => new Map());
  const canvasRef = useRef<CanvasHandle>(null);
  const savedDoc = useRef<GraphDoc | null>(null);
  const docRef = useRef({ id: currentId, doc: state.doc });
  docRef.current = { id: currentId, doc: state.doc };
  const pendingDecodes = useRef(new Set<string>());

  const refreshList = async (database: PrismDB) => setProjects(await listProjects(database));

  const saveNow = async (database: PrismDB, id: string, doc: GraphDoc) => {
    try {
      await saveProject(database, id, doc);
      savedDoc.current = doc;
      setSaveStatus('Saved');
      await refreshList(database);
    } catch (err) {
      setSaveStatus('Save failed');
      dispatch({ type: 'notify', kind: 'error', text: `Could not save: ${errText(err)}` });
    }
  };

  const openProject = async (database: PrismDB, id: string) => {
    // Write out unsaved edits to the project we are leaving before loading another.
    const leaving = docRef.current;
    if (leaving.id && leaving.doc !== savedDoc.current) await saveNow(database, leaving.id, leaving.doc);
    try {
      const doc = await loadProject(database, id);
      savedDoc.current = doc;
      dispatch({ type: 'load', doc });
      setCurrentId(id);
      rememberProject(id);
      setSaveStatus('Saved');
    } catch (err) {
      dispatch({ type: 'notify', kind: 'error', text: `Could not open project: ${errText(err)}` });
    }
  };

  // Startup: open the database, seed samples on first run, then reopen the last project.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const database = await openPrismDb();
        if ((await countProjects(database)) === 0) await resetToSamples(database, SAMPLE_PROJECTS);
        const list = await listProjects(database);
        if (cancelled) return;
        setDb(database);
        setProjects(list);
        const target = list.find((p) => p.id === recalledProject()) ?? list[0];
        if (target) await openProject(database, target.id);
      } catch (err) {
        if (!cancelled) setFatal(`Prism could not open its local database: ${errText(err)}`);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Autosave: debounced, and only when the document differs from the last saved copy.
  useEffect(() => {
    if (!db || !currentId || state.doc === savedDoc.current) return;
    const id = currentId;
    const doc = state.doc;
    setSaveStatus('Unsaved changes');
    const timer = setTimeout(() => void saveNow(db, id, doc), AUTOSAVE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.doc, currentId, db]);

  // Decode local images once each. Results are kept by data URL, so edits do not re-decode.
  useEffect(() => {
    for (const node of state.doc.nodes) {
      if (node.kind !== 'image') continue;
      const src = String(node.params.src);
      if (!src || images.has(src) || imageErrors.has(src) || pendingDecodes.current.has(src)) continue;
      pendingDecodes.current.add(src);
      decodeDataUrl(src)
        .then((px) => setImages((m) => new Map(m).set(src, px)))
        .catch((err) => setImageErrors((m) => new Map(m).set(src, errText(err))))
        .finally(() => pendingDecodes.current.delete(src));
    }
  }, [state.doc, images, imageErrors]);

  const evaluation = useMemo(() => {
    try {
      return evaluateGraph(state.doc, images);
    } catch (err) {
      return { outputs: new Map<string, Pixels>(), errors: new Map(state.doc.nodes.map((n) => [n.id, errText(err)])) };
    }
  }, [state.doc, images]);

  const errors = useMemo(() => {
    const merged = new Map(evaluation.errors);
    for (const node of state.doc.nodes) {
      const failed = node.kind === 'image' && imageErrors.get(String(node.params.src));
      if (failed) merged.set(node.id, failed);
    }
    return merged;
  }, [evaluation, state.doc, imageErrors]);

  const outputNode = outputNodes(state.doc)[0];
  const previewPixels = outputNode ? evaluation.outputs.get(outputNode.id) : undefined;
  const previewError = outputNode ? errors.get(outputNode.id) : 'Add an Output node to see a preview.';
  const selected = state.doc.nodes.find((n) => n.id === state.selectedId) ?? null;

  // Keyboard shortcuts. Typing in fields is left alone.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        dispatch({ type: 'undo' });
      } else if (mod && ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y')) {
        e.preventDefault();
        dispatch({ type: 'redo' });
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedId) {
        dispatch({ type: 'deleteNode', id: state.selectedId });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state.selectedId]);

  const addNodeAt = (kind: NodeKind) => {
    const c = canvasRef.current?.centerWorld() ?? { x: 40, y: 40 };
    const at = freeSpot(state.doc.nodes, c);
    dispatch({ type: 'addNode', node: makeNode(newId(kind), kind, at.x, at.y) });
  };

  const createProject = async (doc: GraphDoc) => {
    if (!db) return;
    const id = newId('project');
    try {
      await saveProject(db, id, doc);
      await refreshList(db);
      await openProject(db, id);
    } catch (err) {
      dispatch({ type: 'notify', kind: 'error', text: `Could not create project: ${errText(err)}` });
    }
  };

  const exportPng = async () => {
    if (!previewPixels) {
      dispatch({ type: 'notify', kind: 'error', text: previewError ?? 'Nothing to export yet.' });
      return;
    }
    try {
      downloadBlob(await pixelsToPngBlob(previewPixels), `${slug(state.doc.name)}.png`);
      dispatch({ type: 'notify', kind: 'info', text: `Exported ${slug(state.doc.name)}.png (${previewPixels.width} x ${previewPixels.height}).` });
    } catch (err) {
      dispatch({ type: 'notify', kind: 'error', text: `PNG export failed: ${errText(err)}` });
    }
  };

  const exportJson = () => {
    downloadBlob(new Blob([JSON.stringify(state.doc, null, 2)], { type: 'application/json' }), `${slug(state.doc.name)}.prism.json`);
  };

  const importJson = async (file: File) => {
    if (!db) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      dispatch({ type: 'notify', kind: 'error', text: `Import failed: "${file.name}" is not valid JSON.` });
      return;
    }
    const checked = validateGraphDoc(parsed);
    if (!checked.ok) {
      dispatch({ type: 'notify', kind: 'error', text: `Import failed: ${checked.error}` });
      return;
    }
    await createProject(checked.value);
    dispatch({ type: 'notify', kind: 'info', text: `Imported "${checked.value.name}" as a new project.` });
  };

  const deleteProjectById = async (id: string) => {
    if (!db) return;
    await deleteProject(db, id);
    const list = await listProjects(db);
    setProjects(list);
    if (id === currentId) {
      if (list[0]) await openProject(db, list[0].id);
      else await createProject(blankProject('Untitled'));
    }
  };

  const resetAll = async () => {
    if (!db) return;
    if (!window.confirm('Replace every saved project with the three samples? Your saved projects will be deleted.')) return;
    const ids = await resetToSamples(db, SAMPLE_PROJECTS);
    await refreshList(db);
    await openProject(db, ids[0]);
    dispatch({ type: 'notify', kind: 'info', text: 'Restored the three sample projects.' });
  };

  if (fatal) {
    return (
      <div className="fatal" role="alert">
        <h1>Prism could not start</h1>
        <p>{fatal}</p>
        <p className="muted">Check that this browser allows IndexedDB for this site, then reload.</p>
      </div>
    );
  }

  return (
    <div className="app">
      <Toolbar
        name={state.doc.name}
        canUndo={state.past.length > 0}
        canRedo={state.future.length > 0}
        saveStatus={currentId ? saveStatus : 'Loading...'}
        onRename={(name) => dispatch({ type: 'setName', name })}
        onUndo={() => dispatch({ type: 'undo' })}
        onRedo={() => dispatch({ type: 'redo' })}
        onExportPng={exportPng}
        onExportJson={exportJson}
        onImportFile={importJson}
        onResetSamples={resetAll}
      />
      {state.notice && (
        <div className={`notice notice-${state.notice.kind}`} role={state.notice.kind === 'error' ? 'alert' : 'status'} data-testid="notice">
          <span>{state.notice.text}</span>
          <button type="button" className="small-btn" onClick={() => dispatch({ type: 'dismissNotice' })} aria-label="Dismiss message">
            Dismiss
          </button>
        </div>
      )}
      <div className="workspace">
        <Sidebar
          projects={projects}
          currentId={currentId}
          onAdd={addNodeAt}
          onOpen={(id) => db && openProject(db, id)}
          onDelete={deleteProjectById}
          onNew={() => createProject(blankProject(nextUntitledName(projects)))}
        />
        <main className="stage">
          {currentId ? (
            <GraphCanvas
              key={currentId}
              ref={canvasRef}
              doc={state.doc}
              selectedId={state.selectedId}
              outputs={evaluation.outputs}
              errors={errors}
              dispatch={dispatch}
              newId={newId}
            />
          ) : (
            <div className="canvas-wrap loading">Loading projects...</div>
          )}
          <footer className="statusbar" data-testid="statusbar">
            {state.doc.nodes.length} nodes, {state.doc.edges.length} links. Drag from an output dot to an input dot to connect.
          </footer>
        </main>
        <Inspector
          doc={state.doc}
          selected={selected}
          nodeError={selected ? errors.get(selected.id) : undefined}
          preview={previewPixels}
          previewError={previewError}
          dispatch={dispatch}
        />
      </div>
    </div>
  );
}

/** Smallest "Untitled N" not already used by a saved project. */
function nextUntitledName(list: ProjectSummary[]): string {
  const taken = new Set(list.map((p) => p.name));
  let n = 1;
  while (taken.has(`Untitled ${n}`)) n++;
  return `Untitled ${n}`;
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
