import { Notice } from '@/src/components/ui/Ant';
import { useIsOnline } from '@/src/offline/network';
import { useSyncStore } from '@/src/offline/queueService';

/** Mirrors connectivity and queue state so offline behaviour is never a surprise. */
export function OfflineBanner() {
  const isOnline = useIsOnline();
  const pending = useSyncStore((state) => state.pending);
  const syncing = useSyncStore((state) => state.syncing);
  const lastError = useSyncStore((state) => state.lastError);

  if (isOnline && pending === 0 && !lastError) {
    return null;
  }

  let message: string;
  if (!isOnline) {
    message =
      pending > 0
        ? `Offline: ${pending} change${pending === 1 ? '' : 's'} saved on this device.`
        : 'Offline: showing saved tasks. New changes will sync later.';
  } else if (syncing) {
    message = 'Syncing changes…';
  } else if (pending > 0) {
    message = `${pending} change${pending === 1 ? '' : 's'} waiting to sync.`;
  } else {
    message = lastError ?? 'Changes are waiting to sync.';
  }

  return (
    <Notice icon={!isOnline ? 'disconnect' : 'cloud-upload'} tone={lastError && isOnline && !syncing ? 'danger' : 'info'}>
      {message}
    </Notice>
  );
}
