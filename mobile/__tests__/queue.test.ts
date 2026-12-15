import { flushQueue, type QueueBackend, type QueuedMutation } from '@/src/offline/queue';
import { ApiError } from '@/src/api/client';

class MemoryBackend implements QueueBackend {
  private rows: QueuedMutation[] = [];
  private nextId = 1;
  private map = new Map<string, string>();

  async list(): Promise<QueuedMutation[]> {
    return [...this.rows];
  }

  async add(mutation: Omit<QueuedMutation, 'id' | 'createdAt'>): Promise<void> {
    this.rows.push({
      id: this.nextId++,
      createdAt: new Date().toISOString(),
      ...mutation,
    });
  }

  async remove(id: number): Promise<void> {
    this.rows = this.rows.filter((row) => row.id !== id);
  }

  async resolveId(taskId: string): Promise<string | null> {
    return this.map.get(taskId) ?? null;
  }

  async saveIdMapping(tempId: string, serverId: string): Promise<void> {
    this.map.set(tempId, serverId);
  }

  async rewriteTaskId(from: string, to: string): Promise<void> {
    this.rows = this.rows.map((row) => (row.taskId === from ? { ...row, taskId: to } : row));
  }

  async dropByTaskId(taskId: string): Promise<void> {
    this.rows = this.rows.filter((row) => row.taskId !== taskId);
  }

  async count(): Promise<number> {
    return this.rows.length;
  }

  async clear(): Promise<void> {
    this.rows = [];
    this.map.clear();
  }
}

describe('flushQueue', () => {
  it('replays create then rewrites later mutations to the server id', async () => {
    const backend = new MemoryBackend();
    await backend.add({
      type: 'create',
      taskId: 'temp-1',
      payload: { title: 'Offline', source: 'text' },
    });
    await backend.add({
      type: 'update',
      taskId: 'temp-1',
      payload: { title: 'Offline edited' },
    });
    await backend.add({ type: 'complete', taskId: 'temp-1', payload: null });

    const api = {
      createTask: jest.fn(async () => ({ id: 'srv-1' }) as any),
      updateTask: jest.fn(async () => ({}) as any),
      completeTask: jest.fn(async () => ({}) as any),
      deleteTask: jest.fn(async () => undefined),
    };

    const result = await flushQueue(backend, api);

    expect(result).toEqual({ processed: 3, dropped: 0, remaining: 0 });
    expect(api.createTask).toHaveBeenCalledTimes(1);
    expect(api.updateTask).toHaveBeenCalledWith('srv-1', { title: 'Offline edited' });
    expect(api.completeTask).toHaveBeenCalledWith('srv-1');
  });

  it('drops a permanent 4xx and removes dependants of a rejected create', async () => {
    const backend = new MemoryBackend();
    await backend.add({ type: 'create', taskId: 'temp-bad', payload: { title: '' } });
    await backend.add({ type: 'update', taskId: 'temp-bad', payload: { title: 'x' } });
    await backend.add({ type: 'create', taskId: 'temp-ok', payload: { title: 'Ok' } });

    const api = {
      createTask: jest.fn(async (input: any) => {
        if (input.title === '') {
          throw new ApiError(422, 'Title must not be blank');
        }
        return { id: 'srv-ok' } as any;
      }),
      updateTask: jest.fn(async () => ({}) as any),
      completeTask: jest.fn(async () => ({}) as any),
      deleteTask: jest.fn(async () => undefined),
    };

    const result = await flushQueue(backend, api);

    expect(result.processed).toBe(1);
    expect(result.dropped).toBe(2); // bad create + its dependent update
    expect(result.remaining).toBe(0);
    expect(api.updateTask).not.toHaveBeenCalled();
  });

  it('stops on a transient network error and keeps remaining rows', async () => {
    const backend = new MemoryBackend();
    await backend.add({ type: 'delete', taskId: 'srv-1', payload: null });
    await backend.add({ type: 'delete', taskId: 'srv-2', payload: null });

    const api = {
      createTask: jest.fn(),
      updateTask: jest.fn(),
      completeTask: jest.fn(),
      deleteTask: jest.fn(async () => {
        throw new Error('network down');
      }),
    };

    const result = await flushQueue(backend, api);

    expect(result.processed).toBe(0);
    expect(result.remaining).toBe(2);
    expect(result.error).toBeInstanceOf(Error);
  });
});
