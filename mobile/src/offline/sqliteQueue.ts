import * as SQLite from 'expo-sqlite';

import type {
  NewQueuedMutation,
  QueueBackend,
  QueuedMutation,
  QueuedMutationType,
} from '@/src/offline/queue';

const SCHEMA = `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS pending_mutations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  task_id TEXT NOT NULL,
  payload TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS task_id_map (
  temp_id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL
);
`;

type PendingRow = {
  id: number;
  type: string;
  task_id: string;
  payload: string | null;
  created_at: string;
};

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = SQLite.openDatabaseAsync('voicetodo.db').then(async (db) => {
      await db.execAsync(SCHEMA);
      return db;
    });
  }
  return databasePromise;
}

export const sqliteQueueBackend: QueueBackend = {
  async list(): Promise<QueuedMutation[]> {
    const db = await getDatabase();
    const rows = await db.getAllAsync<PendingRow>(
      'SELECT id, type, task_id, payload, created_at FROM pending_mutations ORDER BY id ASC',
    );
    return rows.map((row) => ({
      id: row.id,
      type: row.type as QueuedMutationType,
      taskId: row.task_id,
      payload: row.payload ? JSON.parse(row.payload) : null,
      createdAt: row.created_at,
    }));
  },

  async add(mutation: NewQueuedMutation): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
      'INSERT INTO pending_mutations (type, task_id, payload, created_at) VALUES (?, ?, ?, ?)',
      mutation.type,
      mutation.taskId,
      mutation.payload ? JSON.stringify(mutation.payload) : null,
      new Date().toISOString(),
    );
  },

  async remove(id: number): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM pending_mutations WHERE id = ?', id);
  },

  async resolveId(taskId: string): Promise<string | null> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ server_id: string }>(
      'SELECT server_id FROM task_id_map WHERE temp_id = ?',
      taskId,
    );
    return row?.server_id ?? null;
  },

  async saveIdMapping(tempId: string, serverId: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync(
      'INSERT OR REPLACE INTO task_id_map (temp_id, server_id) VALUES (?, ?)',
      tempId,
      serverId,
    );
  },

  async rewriteTaskId(from: string, to: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('UPDATE pending_mutations SET task_id = ? WHERE task_id = ?', to, from);
  },

  async dropByTaskId(taskId: string): Promise<void> {
    const db = await getDatabase();
    await db.runAsync('DELETE FROM pending_mutations WHERE task_id = ?', taskId);
  },

  async count(): Promise<number> {
    const db = await getDatabase();
    const row = await db.getFirstAsync<{ total: number }>(
      'SELECT COUNT(*) AS total FROM pending_mutations',
    );
    return row?.total ?? 0;
  },

  async clear(): Promise<void> {
    const db = await getDatabase();
    await db.execAsync('DELETE FROM pending_mutations; DELETE FROM task_id_map;');
  },
};
