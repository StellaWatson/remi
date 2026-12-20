import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';

import { apiClient } from '@/src/api';
import { useAuthStore } from '@/src/auth/authStore';
import { buildGarden } from '@/src/progress/progress';
import { useTasks } from '@/src/tasks/useTasks';
import { itemById, type Outfit, resolveOutfit, sameOutfit } from '@/src/wardrobe/catalog';
import { pushPendingOutfit, serverOutfit, wardrobeKey } from '@/src/wardrobe/sync';
import { useWardrobe } from '@/src/wardrobe/wardrobeStore';

const NOTHING_OWNED: ReadonlySet<string> = new Set();

/**
 * Remi's level, owned items and the outfit Remi wears everywhere in the app.
 * Works offline from the cached tasks and the last wardrobe the server sent.
 */
export function useRemiOutfit(): { level: number; outfit: Outfit; owned: ReadonlySet<string> } {
  const signedIn = useAuthStore((state) => Boolean(state.user?.id));
  const { tasks, timezone, now } = useTasks();
  const saved = useWardrobe((state) => state.outfit);
  const pending = useWardrobe((state) => state.pending);

  const wardrobe = useQuery({
    queryKey: wardrobeKey,
    queryFn: () => apiClient.getWardrobe(),
    enabled: signedIn,
  });
  const data = wardrobe.data;

  // A pick made on this device goes to the server; otherwise the server's pick wins.
  useEffect(() => {
    if (!signedIn) return;
    if (pending) {
      void pushPendingOutfit();
      return;
    }
    if (!data) return;
    const fromServer = serverOutfit(data);
    const current = useWardrobe.getState().outfit;
    const same = fromServer && current ? sameOutfit(fromServer, current) : fromServer === current;
    if (!same) useWardrobe.getState().adopt(fromServer);
  }, [signedIn, pending, data]);

  // Carrots are counted the same way on both sides; the device may know about
  // tasks finished offline, the server about tasks from another device.
  const localLevel = useMemo(
    () => buildGarden(tasks, timezone, now).level.current.level,
    [tasks, timezone, now],
  );
  const level = Math.max(localLevel, data?.level ?? 1);

  const owned = useMemo(
    () => (data ? new Set(data.owned.filter((id) => itemById(id))) : NOTHING_OWNED),
    [data],
  );
  const outfit = useMemo(() => resolveOutfit(saved, level, owned), [saved, level, owned]);
  return { level, outfit, owned };
}
