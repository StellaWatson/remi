import type {
  NewQueuedMutation,
  QueueBackend,
  QueuedMutation,
} from '@/src/offline/queue';

/**
 * Web preview fallback. Native uses SQLite (`sqliteQueue.ts`).
 * This keeps the UI runnable in a browser; queued mutations are in-memory only.
 */
let rows: QueuedMutation[] = [];
let nextId = 1;
const idMap = new Map<string, string>();

export const sqliteQueueBackend: QueueBackend = {
  async list(): Promise<QueuedMutation[]> {
    return [...rows];
  },
  async add(mutation: NewQueuedMutation): Promise<void> {
    rows.push({ id: nextId++, createdAt: new Date().toISOString(), ...mutation });
  },
  async remove(id: number): Promise<void> {
    rows = rows.filter((row) => row.id !== id);
  },
  async resolveId(taskId: string): Promise<string | null> {
    return idMap.get(taskId) ?? null;
  },
  async saveIdMapping(tempId: string, serverId: string): Promise<void> {
    idMap.set(tempId, serverId);
  },
  async rewriteTaskId(from: string, to: string): Promise<void> {
    rows = rows.map((row) => (row.taskId === from ? { ...row, taskId: to } : row));
  },
  async dropByTaskId(taskId: string): Promise<void> {
    rows = rows.filter((row) => row.taskId !== taskId);
  },
  async count(): Promise<number> {
    return rows.length;
  },
  async clear(): Promise<void> {
    rows = [];
    idMap.clear();
  },
};
