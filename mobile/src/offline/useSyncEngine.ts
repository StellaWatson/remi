import { useEffect } from 'react';

import { useAuthStore } from '@/src/auth/authStore';
import { useIsOnline } from '@/src/offline/network';
import { useSyncStore } from '@/src/offline/queueService';
import { queryClient } from '@/src/query/client';
import { taskKeys } from '@/src/tasks/keys';

/**
 * Flush queued offline mutations when the user signs in and every time the
 * device comes back online. After a flush that changed something, refetch the
 * task list so temporary ids are replaced by server ids.
 */
export function useSyncEngine(): void {
  const status = useAuthStore((state) => state.status);
  const isOnline = useIsOnline();
  const sync = useSyncStore((state) => state.sync);
  const refresh = useSyncStore((state) => state.refresh);

  useEffect(() => {
    if (status !== 'signedIn') {
      return;
    }
    void refresh();
  }, [status, refresh]);

  useEffect(() => {
    if (status !== 'signedIn' || !isOnline) {
      return;
    }

    let active = true;
    void (async () => {
      const result = await sync();
      if (!active || (result.processed === 0 && result.dropped === 0)) {
        return;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: taskKeys.all }),
        queryClient.invalidateQueries({ queryKey: taskKeys.queue }),
      ]);
    })();

    return () => {
      active = false;
    };
  }, [status, isOnline, sync]);
}
