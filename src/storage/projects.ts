import { validateGraphDoc } from '../domain/graph';
import type { GraphDoc } from '../domain/types';
import type { PrismDB, ProjectRecord } from './db';

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: number;
}

export async function listProjects(db: PrismDB): Promise<ProjectSummary[]> {
  const records = await db.getAllFromIndex('projects', 'byUpdated');
  return records
    .map(({ id, name, updatedAt }) => ({ id, name, updatedAt }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Loads and re-validates a stored project, so a damaged record produces a clear error instead of a crash. */
export async function loadProject(db: PrismDB, id: string): Promise<GraphDoc> {
  const rec = await db.get('projects', id);
  if (!rec) throw new Error('This project no longer exists.');
  const checked = validateGraphDoc(rec.doc);
  if (!checked.ok) throw new Error(`Stored project "${rec.name}" is damaged: ${checked.error}`);
  return checked.value;
}

export async function saveProject(db: PrismDB, id: string, doc: GraphDoc, now = Date.now()): Promise<ProjectRecord> {
  const record: ProjectRecord = { id, name: doc.name, updatedAt: now, doc };
  await db.put('projects', record);
  return record;
}

export async function deleteProject(db: PrismDB, id: string): Promise<void> {
  await db.delete('projects', id);
}

/** Replaces every stored project with the given seeds, in one transaction. Returns the new ids in order. */
export async function resetToSamples(db: PrismDB, samples: { id: string; doc: GraphDoc }[]): Promise<string[]> {
  const tx = db.transaction('projects', 'readwrite');
  await tx.store.clear();
  const now = Date.now();
  for (const [i, s] of samples.entries()) {
    await tx.store.put({ id: s.id, name: s.doc.name, updatedAt: now - i, doc: s.doc });
  }
  await tx.done;
  return samples.map((s) => s.id);
}

export async function countProjects(db: PrismDB): Promise<number> {
  return db.count('projects');
}
