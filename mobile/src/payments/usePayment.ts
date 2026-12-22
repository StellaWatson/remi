import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { apiClient } from '@/src/api';
import type { Order, OrderInput, PaymentProvider } from '@/src/api/types';
import { useAuthStore } from '@/src/auth/authStore';
import { birthdayKeys } from '@/src/birthdays/useBirthdays';
import { useLanguage } from '@/src/i18n';
import { wardrobeKey } from '@/src/wardrobe/sync';

/** How often to ask the server whether the provider confirmed the payment. */
export const POLL_MS = 3000;

export type PaymentPhase = 'idle' | 'starting' | 'waiting' | 'paid' | 'expired' | 'failed';

export const paymentProvidersKey = ['payment-providers'] as const;

/** Which providers take payments now (empty: "payments open soon"). */
export function usePaymentProviders() {
  const signedIn = useAuthStore((state) => Boolean(state.user?.id));
  return useQuery({
    queryKey: paymentProvidersKey,
    queryFn: () => apiClient.getPaymentProviders(),
    enabled: signedIn,
    staleTime: 5 * 60 * 1000,
  });
}

/** The address the server's return page sends the phone app back to. */
export const PAYMENT_RETURN_PATH = 'payment-done';

/**
 * Open Payme's or CLICK's page. On phones it opens in a browser session that
 * closes by itself when the return page sends the buyer back to the app; on
 * the web it opens in a new tab that the return page closes.
 */
export async function openCheckout(url: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      await WebBrowser.openBrowserAsync(url);
    } else {
      await WebBrowser.openAuthSessionAsync(url, Linking.createURL(PAYMENT_RETURN_PATH));
    }
  } catch {
    // The user can reopen it from the waiting screen.
  }
}

/**
 * One purchase: make the order, open the provider's page, then poll the order
 * until the provider confirms it. Nothing unlocks on the phone's word alone:
 * the server marks the order paid when Payme or CLICK calls it.
 */
export function usePayment(onPaid?: (order: Order) => void) {
  const queryClient = useQueryClient();
  const language = useLanguage((state) => state.language);
  const [orderId, setOrderId] = useState<string | null>(null);
  const handled = useRef<string | null>(null);

  // When the checkout closes, ask right away instead of waiting for the next poll.
  const checkout = async (id: string, url: string) => {
    await openCheckout(url);
    void queryClient.invalidateQueries({ queryKey: ['order', id] });
  };

  const create = useMutation({
    mutationFn: ({ input, provider }: { input: OrderInput; provider: PaymentProvider }) =>
      apiClient.createOrder({ ...input, provider, ui_language: language }),
    onSuccess: (order) => {
      queryClient.setQueryData(['order', order.id], order);
      setOrderId(order.id);
      if (order.pay_url) void checkout(order.id, order.pay_url);
    },
  });

  const order = useQuery({
    queryKey: ['order', orderId],
    queryFn: () => apiClient.getOrder(orderId as string, language),
    enabled: orderId !== null,
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? POLL_MS : false),
  });

  const current = orderId ? order.data : undefined;
  useEffect(() => {
    if (current?.status !== 'paid' || handled.current === current.id) return;
    handled.current = current.id;
    void queryClient.invalidateQueries({ queryKey: wardrobeKey });
    void queryClient.invalidateQueries({ queryKey: birthdayKeys.all });
    onPaid?.(current);
  }, [current, onPaid, queryClient]);

  let phase: PaymentPhase = 'idle';
  if (create.isPending) phase = 'starting';
  else if (create.isError) phase = 'failed';
  else if (current?.status === 'paid') phase = 'paid';
  else if (current?.status === 'expired' || current?.status === 'refunded') phase = 'expired';
  else if (current) phase = 'waiting';

  return {
    phase,
    order: current,
    start: (input: OrderInput, provider: PaymentProvider) => create.mutate({ input, provider }),
    reopen: () => {
      if (current?.pay_url) void checkout(current.id, current.pay_url);
    },
    reset: () => {
      create.reset();
      setOrderId(null);
    },
  };
}
