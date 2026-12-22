import type { ReactNode } from 'react';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Order, OrderInput, PaymentProvider } from '@/src/api/types';
import { Button } from '@/src/components/ui/Button';
import { fmt, useStrings } from '@/src/i18n';
import { usePayment, usePaymentProviders } from '@/src/payments/usePayment';
import { fonts, sage, spacing, useTheme } from '@/src/theme';

const NAMES: Record<PaymentProvider, string> = { click: 'Click', payme: 'Payme' };
const ORDER: PaymentProvider[] = ['click', 'payme'];

type Props = {
  /** What is being bought; the price shown must match the server's. */
  input: OrderInput;
  /** Formatted price, e.g. "5 000 so‘m". */
  price: string;
  /** Art and text at the top of the sheet. */
  header: ReactNode;
  /** Small print under the pay button. */
  note?: string;
  closeTitle: string;
  paidTitle: string;
  paidAction?: { title: string; onPress: (order: Order) => void };
  onPaid?: (order: Order) => void;
  onClose: () => void;
};

/**
 * Bottom sheet for one purchase with Click or Payme: choose, pay on the
 * provider's page, then wait here until the server hears from the provider.
 */
export function PaySheet({ input, price, header, note, closeTitle, paidTitle, paidAction, onPaid, onClose }: Props) {
  const theme = useTheme();
  const s = useStrings();
  const w = s.wardrobe;
  const p = s.payment;
  const insets = useSafeAreaInsets();
  const providers = usePaymentProviders();
  const payment = usePayment(onPaid);
  const open = providers.data?.providers ?? [];
  const [picked, setPicked] = useState<PaymentProvider | null>(null);
  // Keep the user's pick unless that provider is closed while another is open.
  const method = picked && (!open.length || open.includes(picked)) ? picked : (open[0] ?? 'click');
  const methodName = NAMES[payment.order?.provider ?? method];
  // When nothing is open yet, show both, with the button off.
  const shown = open.length ? ORDER.filter((id) => open.includes(id)) : ORDER;
  const hints: Record<PaymentProvider, string> = { click: w.clickHint, payme: w.paymeHint };

  let body: ReactNode;
  if (payment.phase === 'waiting') {
    body = (
      <View style={styles.block} testID="pay-waiting">
        <Text style={[styles.title, { color: theme.text }]} accessibilityLiveRegion="polite">
          {fmt(p.waitingTitle, { method: methodName })}
        </Text>
        <Text style={[styles.body, { color: theme.textMuted }]}>{fmt(p.waitingBody, { method: methodName })}</Text>
        {payment.order ? (
          <Text style={[styles.orderNumber, { color: theme.text }]} testID="pay-order">
            {fmt(p.order, { number: payment.order.number })}
          </Text>
        ) : null}
        <Button title={fmt(p.reopen, { method: methodName })} onPress={payment.reopen} testID="pay-reopen" />
        <Button title={p.cancel} variant="ghost" onPress={payment.reset} testID="pay-cancel" />
      </View>
    );
  } else if (payment.phase === 'paid' && payment.order) {
    const order = payment.order;
    body = (
      <View style={styles.block} testID="pay-paid">
        <Text style={[styles.paidTitle, { color: theme.text }]} accessibilityLiveRegion="polite">
          {paidTitle}
        </Text>
        <Text style={[styles.body, styles.center, { color: theme.success }]}>{p.paid}</Text>
        {paidAction ? (
          <Button title={paidAction.title} onPress={() => paidAction.onPress(order)} testID="pay-paid-action" />
        ) : null}
        <Button title={closeTitle} variant="ghost" onPress={onClose} testID="buy-close" />
      </View>
    );
  } else if (payment.phase === 'expired') {
    body = (
      <View style={styles.block} testID="pay-expired">
        <Text style={[styles.body, { color: theme.text }]}>{p.expired}</Text>
        <Button title={p.again} onPress={payment.reset} testID="pay-again" />
      </View>
    );
  } else {
    body = (
      <View style={styles.block}>
        <Text style={[styles.legend, { color: theme.text }]}>{w.payWith}</Text>
        <View accessibilityRole="radiogroup" style={styles.methods}>
          {shown.map((id) => {
            const selected = id === method;
            return (
              <Pressable
                key={id}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                onPress={() => setPicked(id)}
                style={[styles.method, { backgroundColor: theme.surface, borderColor: selected ? sage.bar : theme.border }]}
                testID={`pay-${NAMES[id]}`}
              >
                <View style={[styles.radio, { borderColor: sage.bar }]}>
                  {selected ? <View style={[styles.radioDot, { backgroundColor: sage.bar }]} /> : null}
                </View>
                <Text style={[styles.methodName, { color: theme.text }]}>{NAMES[id]}</Text>
                <Text style={[styles.methodHint, { color: theme.textMuted }]}>{hints[id]}</Text>
              </Pressable>
            );
          })}
        </View>
        <Button
          title={fmt(w.pay, { price, method: NAMES[method] })}
          onPress={() => payment.start(input, method)}
          disabled={!open.includes(method)}
          loading={payment.phase === 'starting'}
          testID="buy-pay"
        />
        {payment.phase === 'failed' ? (
          <Text style={[styles.error, { color: theme.danger }]} accessibilityLiveRegion="polite" testID="pay-failed">
            {p.failed}
          </Text>
        ) : null}
        {providers.isSuccess && !open.length ? (
          <Text style={[styles.soon, { color: theme.text }]} testID="buy-soon">
            {w.paySoon}
          </Text>
        ) : null}
        {providers.data?.test_mode ? (
          <Text style={[styles.testMode, { color: theme.text }]} testID="pay-test-mode">
            {p.testMode}
          </Text>
        ) : null}
        {note ? <Text style={[styles.note, { color: theme.textMuted }]}>{note}</Text> : null}
        <Button title={closeTitle} variant="ghost" onPress={onClose} testID="buy-close" />
      </View>
    );
  }

  return (
    <Modal transparent animationType="slide" visible onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={closeTitle} testID="buy-backdrop" />
      <View
        style={[styles.sheet, { backgroundColor: theme.surfaceElevated, paddingBottom: spacing.lg + insets.bottom }]}
        testID="buy-sheet"
      >
        <View style={[styles.handle, { backgroundColor: theme.border }]} />
        {header}
        {body}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(31, 42, 20, 0.45)' },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.md,
  },
  handle: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center' },
  block: { gap: spacing.md },
  title: { fontFamily: fonts.bold, fontSize: 20, lineHeight: 26 },
  paidTitle: { fontFamily: fonts.bold, fontSize: 24, lineHeight: 30, textAlign: 'center' },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21 },
  center: { textAlign: 'center' },
  orderNumber: { fontFamily: fonts.bold, fontSize: 15 },
  legend: { fontFamily: fonts.bold, fontSize: 14 },
  methods: { gap: spacing.sm },
  method: {
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 2,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  methodName: { flex: 1, fontFamily: fonts.bold, fontSize: 16 },
  methodHint: { fontFamily: fonts.regular, fontSize: 13 },
  error: { fontFamily: fonts.regular, fontSize: 14, textAlign: 'center' },
  soon: { fontFamily: fonts.bold, fontSize: 14, textAlign: 'center' },
  testMode: {
    fontFamily: fonts.bold,
    fontSize: 13,
    textAlign: 'center',
    backgroundColor: '#FFE7A3',
    borderRadius: 10,
    paddingVertical: 6,
    overflow: 'hidden',
  },
  note: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, textAlign: 'center' },
});
