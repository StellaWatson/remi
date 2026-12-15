import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';

import { apiClient } from '@/src/api';
import { useAuthStore } from '@/src/auth/authStore';
import { sqliteQueueBackend } from '@/src/offline/sqliteQueue';
import { taskKeys } from '@/src/tasks/keys';
import { type LocalTask, mergeTasks } from '@/src/tasks/localTasks';
import {
  type TaskBuckets,
  groupByDay,
  partitionTasks,
} from '@/src/utils/dates';

const MINUTE_MS = 60_000;

/** Re-render periodically so "overdue" and day buckets stay fresh. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), MINUTE_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export type TasksState = {
  tasks: LocalTask[];
  buckets: TaskBuckets;
  upcomingGroups: ReturnType<typeof groupByDay>;
  pendingCount: number;
  isLoading: boolean;
  isRefreshing: boolean;
  error: Error | null;
  refetch: () => Promise<unknown>;
  now: Date;
  timezone: string;
};

export function useTasks(): TasksState {
  const userId = useAuthStore((state) => state.user?.id ?? '');
  const timezone = useAuthStore((state) => state.user?.timezone ?? 'UTC');
  const now = useNow();

  const tasksQuery = useQuery({
    queryKey: taskKeys.all,
    queryFn: () => apiClient.listTasks('all'),
    enabled: Boolean(userId),
  });

  const queueQuery = useQuery({
    queryKey: taskKeys.queue,
    queryFn: async () => {
      try {
        return await sqliteQueueBackend.list();
      } catch {
        // The database may be unavailable (web preview); degrade to server data.
        return [];
      }
    },
    enabled: Boolean(userId),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
  });

  const tasks = useMemo(
    () => mergeTasks(tasksQuery.data ?? [], queueQuery.data ?? [], userId),
    [tasksQuery.data, queueQuery.data, userId],
  );

  const buckets = useMemo(
    () => partitionTasks(tasks, timezone, now),
    [tasks, timezone, now],
  );

  const upcomingGroups = useMemo(
    () => groupByDay(buckets.upcoming, timezone, now),
    [buckets.upcoming, timezone, now],
  );

  return {
    tasks,
    buckets,
    upcomingGroups,
    pendingCount: queueQuery.data?.length ?? 0,
    isLoading: tasksQuery.isPending && Boolean(userId),
    isRefreshing: tasksQuery.isRefetching,
    error: (tasksQuery.error as Error | null) ?? null,
    refetch: async () => {
      await Promise.all([
        tasksQuery.refetch(),
        queueQuery.refetch(),
      ]);
    },
    now,
    timezone,
  };
}
