import type { Task, TaskCreateInput, TaskUpdateInput } from '@/src/api/types';
import type { QueuedMutation } from '@/src/offline/queue';

/** A task plus any not-yet-synced local changes. */
export type LocalTask = Task & {
  /** True when the row only exists locally (queued create). */
  pendingSync?: boolean;
};

function taskFromCreate(
  mutation: QueuedMutation,
  input: TaskCreateInput,
  userId: string,
): LocalTask {
  return {
    id: mutation.taskId,
    user_id: userId,
    title: input.title,
    notes: input.notes ?? null,
    due_at_utc: input.due_at ?? null,
    repeat_rule: input.repeat_rule ?? null,
    status: 'pending',
    source: input.source ?? 'text',
    original_utterance: input.original_utterance ?? null,
    parse_confidence: input.parse_confidence ?? null,
    created_at: mutation.createdAt,
    updated_at: mutation.createdAt,
    pendingSync: true,
  };
}

function applyUpdate(task: Task, patch: TaskUpdateInput): Task {
  return {
    ...task,
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
    ...(patch.due_at !== undefined ? { due_at_utc: patch.due_at } : {}),
    ...(patch.repeat_rule !== undefined ? { repeat_rule: patch.repeat_rule } : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
  };
}

/**
 * Overlay the offline mutation queue on the last server snapshot so the UI shows
 * exactly what will be sent once connectivity returns. Mutations are applied in
 * queue order, matching the order `flushQueue` sends them.
 */
export function mergeTasks(
  serverTasks: Task[],
  mutations: QueuedMutation[],
  userId: string,
): LocalTask[] {
  const tasks = new Map<string, LocalTask>();
  for (const task of serverTasks) {
    tasks.set(task.id, { ...task });
  }

  for (const mutation of mutations) {
    switch (mutation.type) {
      case 'create': {
        const input = (mutation.payload ?? {}) as TaskCreateInput;
        if (!input.title) {
          break;
        }
        tasks.set(mutation.taskId, taskFromCreate(mutation, input, userId));
        break;
      }
      case 'update': {
        const task = tasks.get(mutation.taskId);
        if (task) {
          tasks.set(mutation.taskId, applyUpdate(task, (mutation.payload ?? {}) as TaskUpdateInput));
        }
        break;
      }
      case 'complete': {
        const task = tasks.get(mutation.taskId);
        if (task) {
          tasks.set(mutation.taskId, { ...task, status: 'done' });
        }
        break;
      }
      case 'delete': {
        tasks.delete(mutation.taskId);
        break;
      }
    }
  }

  return [...tasks.values()];
}
