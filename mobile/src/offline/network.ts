import NetInfo from '@react-native-community/netinfo';
import { onlineManager } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

let configured = false;

/** Connect TanStack Query's online state to the device's real connectivity. */
export function configureOnlineManager(): void {
  if (configured) {
    return;
  }
  configured = true;
  onlineManager.setEventListener((setOnline) =>
    NetInfo.addEventListener((state) => {
      setOnline(Boolean(state.isConnected && state.isInternetReachable !== false));
    }),
  );
}

export function useIsOnline(): boolean {
  const [online, setOnline] = useState(() => onlineManager.isOnline());
  useEffect(() => {
    const unsubscribe = onlineManager.subscribe(setOnline);
    return unsubscribe;
  }, []);
  return online;
}
