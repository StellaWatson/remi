import { useRouter } from 'expo-router';
import { useState } from 'react';

import { ApiError } from '@/src/api/client';
import type { LocalTask } from '@/src/tasks/localTasks';
import { completeTask, updateTask } from '@/src/tasks/actions';

function describeActionError(error: unknown): string {
  if (error instanceof ApiError) {
    return error.detail;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Could not update the task.';
}

/** Shared list behaviour: complete/reopen a task, open the editor, report errors. */
export function useTaskListActions() {
  const router = useRouter();
  const [actionError, setActionError] = useState<string | null>(null);

  const toggle = async (task: LocalTask): Promise<void> => {
    try {
      setActionError(null);
      if (task.status === 'done') {
        await updateTask(task, { status: 'pending' });
      } else {
        await completeTask(task);
      }
    } catch (error) {
      setActionError(describeActionError(error));
    }
  };

  const open = (task: LocalTask): void => {
    router.push({ pathname: '/task/[id]', params: { id: task.id } });
  };

  return { toggle, open, actionError, clearActionError: () => setActionError(null) };
}
