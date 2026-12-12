import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, describe, expect, it } from 'vitest';
import { openPrismDb, DB_VERSION } from '../../src/storage/db';
import {
  countProjects,
  deleteProject,
  listProjects,
  loadProject,
  resetToSamples,
  saveProject,
} from '../../src/storage/projects';
import { SAMPLE_PROJECTS } from '../../src/samples';
import { addNode, connect, makeNode, setParam } from '../../src/domain/graph';
import { sampleDoc } from '../helpers';

let counter = 0;
const freshName = () => `prism-test-${Date.now()}-${counter++}`;
const opened: { close(): void }[] = [];

afterEach(() => {
  while (opened.length) opened.pop()!.close();
});

async function open(name: string) {
  const db = await openPrismDb(name);
  opened.push(db);
  return db;
}

describe('IndexedDB persistence', () => {
  it('seeds nothing by itself, but resetToSamples stores exactly the three samples', async () => {
    const db = await open(freshName());
    expect(await countProjects(db)).toBe(0);
    const ids = await resetToSamples(db, SAMPLE_PROJECTS);
    expect(ids).toHaveLength(3);
    expect((await listProjects(db)).map((p) => p.name).sort()).toEqual(
      SAMPLE_PROJECTS.map((s) => s.doc.name).sort(),
    );
  });

  it('create, edit, save, close, reopen: the edit survives a new connection', async () => {
    const name = freshName();
    let db = await open(name);
    const base = sampleDoc('sample-tinted-noise');
    const edited = setParam(base, 'n2', 'seed', 777);
    if (!edited.ok) throw new Error(edited.error);
    const withBlur = addNode(edited.value, makeNode('blur-new', 'blur', 20, 20));
    const linked = connect(withBlur, 'e-new', 'n2', 'blur-new', 'in');
    if (!linked.ok) throw new Error(linked.error);
    await saveProject(db, 'proj-1', linked.value);
    db.close();
    opened.length = 0;

    db = await open(name);
    const reloaded = await loadProject(db, 'proj-1');
    expect(reloaded.nodes.find((n) => n.id === 'n2')!.params.seed).toBe(777);
    expect(reloaded.nodes.some((n) => n.id === 'blur-new')).toBe(true);
    expect(reloaded.edges.some((e) => e.id === 'e-new')).toBe(true);
  });

  it('lists projects most-recently-saved first and deletes them', async () => {
    const db = await open(freshName());
    await saveProject(db, 'old', sampleDoc('sample-sunset-poster'), 1_000);
    await saveProject(db, 'new', sampleDoc('sample-tinted-noise'), 9_000);
    expect((await listProjects(db)).map((p) => p.id)).toEqual(['new', 'old']);
    await deleteProject(db, 'new');
    expect((await listProjects(db)).map((p) => p.id)).toEqual(['old']);
    await expect(loadProject(db, 'new')).rejects.toThrow(/no longer exists/);
  });

  it('a damaged stored record fails with a clear message instead of rendering broken data', async () => {
    const db = await open(freshName());
    await db.put('projects', { id: 'bad', name: 'Broken', updatedAt: 1, doc: { format: 'prism-graph', version: 1, name: 'Broken' } as never });
    await expect(loadProject(db, 'bad')).rejects.toThrow(/Stored project "Broken" is damaged/);
  });

  it('migrates a version-1 database (no index) to the current version without losing rows', async () => {
    const name = freshName();
    const legacy = await openDB(name, 1, {
      upgrade(d) {
        d.createObjectStore('projects', { keyPath: 'id' });
      },
    });
    await legacy.put('projects', { id: 'legacy', name: sampleDoc('sample-sunset-poster').name, updatedAt: 5, doc: sampleDoc('sample-sunset-poster') });
    legacy.close();

    const db = await open(name);
    expect(db.version).toBe(DB_VERSION);
    expect(db.objectStoreNames.contains('projects')).toBe(true);
    expect(db.transaction('projects').store.indexNames.contains('byUpdated')).toBe(true);
    const rows = await listProjects(db);
    expect(rows).toEqual([{ id: 'legacy', name: 'Sunset Poster', updatedAt: 5 }]);
  });
});
