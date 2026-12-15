import { onlineManager } from '@tanstack/react-query';

import { apiClient } from '@/src/api';
import { NetworkError } from '@/src/api/client';
import type { Task, TaskCreateInput, TaskUpdateInput } from '@/src/api/types';
import { isTempId } from '@/src/api/types';
import { enqueueMutation } from '@/src/offline/queueService';
import { queryClient } from '@/src/query/client';
import { taskKeys } from '@/src/tasks/keys';

/**
 * Task mutations always leave the UI in a consistent state:
 * - online: call the API, then patch the cached list;
 * - offline (or the request fails with a network error): queue the mutation in
 *   SQLite and let `mergeTasks` overlay it on the last server snapshot.
 */

function newTempId(): string {
  return `temp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function patchCache(updater: (tasks: Task[]) => Task[]): void {
  queryClient.setQueryData<Task[]>(taskKeys.all, (previous) => updater(previous ?? []));
}

async function enqueue(
  mutation: Parameters<typeof enqueueMutation>[0],
): Promise<void> {
  await enqueueMutation(mutation);
  await queryClient.invalidateQueries({ queryKey: taskKeys.queue });
}

function isNetworkFailure(error: unknown): boolean {
  return error instanceof NetworkError;
}

export async function createTask(input: TaskCreateInput): Promise<void> {
  if (onlineManager.isOnline()) {
    try {
      const created = await apiClient.createTask(input);
      patchCache((tasks) => [...tasks.filter((task) => task.id !== created.id), created]);
      return;
    } catch (error) {
      if (!isNetworkFailure(error)) {
        throw error;
      }
    }
  }

  await enqueue({ type: 'create', taskId: newTempId(), payload: input });
}

export async function updateTask(task: Task, input: TaskUpdateInput): Promise<void> {
  if (!isTempId(task.id) && onlineManager.isOnline()) {
    try {
      const updated = await apiClient.updateTask(task.id, input);
      patchCache((tasks) => tasks.map((item) => (item.id === updated.id ? updated : item)));
      return;
    } catch (error) {
      if (!isNetworkFailure(error)) {
        throw error;
      }
    }
  }

  await enqueue({ type: 'update', taskId: task.id, payload: input });
}

export async function completeTask(task: Task): Promise<void> {
  if (!isTempId(task.id) && onlineManager.isOnline()) {
    try {
      const updated = await apiClient.completeTask(task.id);
      patchCache((tasks) => tasks.map((item) => (item.id === updated.id ? updated : item)));
      return;
    } catch (error) {
      if (!isNetworkFailure(error)) {
        throw error;
      }
    }
  }

  await enqueue({ type: 'complete', taskId: task.id, payload: null });
}

export async function deleteTask(task: Task): Promise<void> {
  if (!isTempId(task.id) && onlineManager.isOnline()) {
    try {
      await apiClient.deleteTask(task.id);
      patchCache((tasks) => tasks.filter((item) => item.id !== task.id));
      return;
    } catch (error) {
      if (!isNetworkFailure(error)) {
        throw error;
      }
    }
  }

  await enqueue({ type: 'delete', taskId: task.id, payload: null });
}
