import { ApiError } from '@/src/api/client';
import type { Task, TaskCreateInput, TaskUpdateInput } from '@/src/api/types';
import { isTempId } from '@/src/api/types';

export type QueuedMutationType = 'create' | 'update' | 'complete' | 'delete';

export interface QueuedMutation {
  id: number;
  type: QueuedMutationType;
  /** Server UUID, or a temporary id while the create is still queued. */
  taskId: string;
  payload: TaskCreateInput | TaskUpdateInput | null;
  createdAt: string;
}

export interface NewQueuedMutation {
  type: QueuedMutationType;
  taskId: string;
  payload: TaskCreateInput | TaskUpdateInput | null;
}

/**
 * Persistence boundary for the sync queue. The SQLite implementation lives in
 * `sqliteQueue.ts`; tests use an in-memory fake, so this module stays pure.
 */
export interface QueueBackend {
  list(): Promise<QueuedMutation[]>;
  add(mutation: NewQueuedMutation): Promise<void>;
  remove(id: number): Promise<void>;
  resolveId(taskId: string): Promise<string | null>;
  saveIdMapping(tempId: string, serverId: string): Promise<void>;
  rewriteTaskId(from: string, to: string): Promise<void>;
  dropByTaskId(taskId: string): Promise<void>;
  count(): Promise<number>;
  clear(): Promise<void>;
}

export interface QueueApi {
  createTask(input: TaskCreateInput): Promise<Task>;
  updateTask(taskId: string, input: TaskUpdateInput): Promise<Task>;
  completeTask(taskId: string): Promise<Task>;
  deleteTask(taskId: string): Promise<void>;
}

export type FlushResult = {
  processed: number;
  dropped: number;
  remaining: number;
  error?: unknown;
};

function isClientError(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500;
}

/**
 * Apply queued mutations in creation order.
 *
 * - 4xx responses are permanent: drop that mutation (and dependants of a
 *   rejected create) so the queue cannot get stuck forever.
 * - Network and 5xx errors are transient: stop and keep the rest for later.
 * - After a queued create succeeds, later rows are rewritten from the temporary
 *   id to the real server id so updates/completes/deletes still resolve.
 */
export async function flushQueue(
  backend: QueueBackend,
  api: QueueApi,
): Promise<FlushResult> {
  const pending = await backend.list();
  let processed = 0;
  let dropped = 0;

  for (const mutation of pending) {
    const resolvedId = await backend.resolveId(mutation.taskId);
    const taskId = resolvedId ?? mutation.taskId;

    if (mutation.type !== 'create' && isTempId(taskId)) {
      // The create this mutation depends on was rejected, so the task does not
      // exist server-side. Drop instead of retrying forever.
      await backend.remove(mutation.id);
      dropped += 1;
      continue;
    }

    try {
      switch (mutation.type) {
        case 'create': {
          const created = await api.createTask(mutation.payload as TaskCreateInput);
          await backend.saveIdMapping(mutation.taskId, created.id);
          await backend.rewriteTaskId(mutation.taskId, created.id);
          break;
        }
        case 'update':
          await api.updateTask(taskId, mutation.payload as TaskUpdateInput);
          break;
        case 'complete':
          await api.completeTask(taskId);
          break;
        case 'delete':
          await api.deleteTask(taskId);
          break;
      }
      await backend.remove(mutation.id);
      processed += 1;
    } catch (error) {
      if (isClientError(error)) {
        await backend.remove(mutation.id);
        if (mutation.type === 'create') {
          await backend.dropByTaskId(mutation.taskId);
        }
        dropped += 1;
        continue;
      }

      return {
        processed,
        dropped,
        remaining: await backend.count(),
        error,
      };
    }
  }

  return { processed, dropped, remaining: await backend.count() };
}
