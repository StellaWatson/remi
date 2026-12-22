import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';

/** App pages a payment may return to (the server sends only these). */
const NEXT = /^\/(wardrobe|birthdays|birthday\/[0-9a-f-]{36})$/;

/**
 * The payment return page sends the phone to voicetodo://payment-done?next=...
 * Usually the checkout browser catches that address and closes itself, leaving
 * the user on the page they paid from. If the link opens the app instead, go
 * back to that page, or open it when the app had been closed.
 */
export default function PaymentDone() {
  const router = useRouter();
  const { next } = useLocalSearchParams<{ next?: string }>();
  useEffect(() => {
    if (router.canGoBack()) router.back();
    else router.replace((next && NEXT.test(next) ? next : '/') as Href);
  }, [router, next]);
  return null;
}
