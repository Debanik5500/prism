import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction, type StoreNames } from 'idb';
import type { GraphDoc } from '../domain/types';

export const DB_NAME = 'prism';
/** Bump when adding a migration below. Each migration runs once, in order, for databases older than it. */
export const DB_VERSION = 2;

export interface ProjectRecord {
  id: string;
  name: string;
  updatedAt: number;
  doc: GraphDoc;
}

export interface PrismDBSchema extends DBSchema {
  projects: {
    key: string;
    value: ProjectRecord;
    indexes: { byUpdated: number };
  };
}

export type PrismDB = IDBPDatabase<PrismDBSchema>;
type VersionChangeTx = IDBPTransaction<PrismDBSchema, StoreNames<PrismDBSchema>[], 'versionchange'>;

/** migrations[v] brings a database from v-1 to v. Never edit a shipped migration; add a new one. */
const migrations: Record<number, (db: PrismDB, tx: VersionChangeTx) => void> = {
  1: (db) => {
    db.createObjectStore('projects', { keyPath: 'id' });
  },
  2: (_db, tx) => {
    tx.objectStore('projects').createIndex('byUpdated', 'updatedAt');
  },
};

export function openPrismDb(name = DB_NAME): Promise<PrismDB> {
  return openDB<PrismDBSchema>(name, DB_VERSION, {
    upgrade(db, oldVersion, newVersion, tx) {
      const target = newVersion ?? DB_VERSION;
      for (let v = oldVersion + 1; v <= target; v++) migrations[v]?.(db, tx);
    },
  });
}
