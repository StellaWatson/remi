import { mergeTasks } from '@/src/tasks/localTasks';

import type { QueuedMutation } from '@/src/offline/queue';
import type { Task } from '@/src/api/types';

function makeTask(partial: Partial<Task>): Task {
  return {
    id: partial.id ?? 'task-1',
    user_id: 'u1',
    title: partial.title ?? 'Task',
    notes: partial.notes ?? null,
    due_at_utc: partial.due_at_utc ?? null,
    repeat_rule: null,
    status: partial.status ?? 'pending',
    source: 'text',
    original_utterance: null,
    parse_confidence: null,
    created_at: partial.created_at ?? '2026-12-14T00:00:00+00:00',
    updated_at: partial.updated_at ?? '2026-12-14T00:00:00+00:00',
  };
}

describe('mergeTasks', () => {
  it('applies a queued create on top of the server snapshot', () => {
    const server = [makeTask({ id: 'server-1', title: 'Server task' })];
    const mutations: QueuedMutation[] = [
      {
        id: 1,
        type: 'create',
        taskId: 'temp-1',
        payload: { title: 'Offline task', notes: 'buy milk', due_at: null, source: 'text' },
        createdAt: '2026-12-14T09:00:00.000Z',
      },
    ];

    const merged = mergeTasks(server, mutations, 'u1');
    const created = merged.find((task) => task.id === 'temp-1');

    expect(created).toMatchObject({
      title: 'Offline task',
      notes: 'buy milk',
      pendingSync: true,
      user_id: 'u1',
    });
    expect(merged).toHaveLength(2);
  });

  it('applies update/complete/delete in queue order', () => {
    const server = [
      makeTask({ id: 'a', title: 'A' }),
      makeTask({ id: 'b', title: 'B' }),
    ];
    const mutations: QueuedMutation[] = [
      { id: 1, type: 'update', taskId: 'a', payload: { title: 'A edited' }, createdAt: 't1' },
      { id: 2, type: 'complete', taskId: 'a', payload: null, createdAt: 't2' },
      { id: 3, type: 'delete', taskId: 'b', payload: null, createdAt: 't3' },
    ];

    const merged = mergeTasks(server, mutations, 'u1');
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ id: 'a', title: 'A edited', status: 'done' });
  });
});
