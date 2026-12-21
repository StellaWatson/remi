import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Remi } from '@/src/components/Remi';
import { Button } from '@/src/components/ui/Button';
import { fmt, useStrings } from '@/src/i18n';
import { fonts, radius, sage, spacing, useTheme } from '@/src/theme';
import { formatUzs, type Outfit, type WardrobeItem } from '@/src/wardrobe/catalog';

type Method = 'Click' | 'Payme';

type Props = {
  item: WardrobeItem | null;
  /** The look being tried on, so the sheet shows Remi wearing the item. */
  preview: Outfit;
  onClose: () => void;
};

/**
 * Buying one shop item with Click or Payme. Payments are not connected yet,
 * so the pay button is shown but disabled with "Payments open soon".
 */
export function BuySheet({ item, preview, onClose }: Props) {
  const theme = useTheme();
  const s = useStrings();
  const w = s.wardrobe;
  const insets = useSafeAreaInsets();
  const [method, setMethod] = useState<Method>('Click');
  if (!item) return null;

  const text = s.items[item.id];
  const price = formatUzs(item.priceUzs ?? 0, s.common.currency);
  const methods: { id: Method; hint: string }[] = [
    { id: 'Click', hint: w.clickHint },
    { id: 'Payme', hint: w.paymeHint },
  ];

  return (
    <Modal transparent animationType="slide" visible onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={w.keepTrying} testID="buy-backdrop" />
      <View
        style={[styles.sheet, { backgroundColor: theme.surfaceElevated, paddingBottom: spacing.lg + insets.bottom }]}
        testID="buy-sheet"
      >
        <View style={[styles.handle, { backgroundColor: theme.border }]} />
        <View style={styles.header}>
          <View style={[styles.art, { backgroundColor: '#DDE6BE' }]}>
            <View style={styles.artInner}>
              <Remi pose="hello" size={150} outfit={{ ...preview, [item.slot]: item.id }} accessibilityLabel={null} />
            </View>
          </View>
          <View style={styles.info}>
            <Text style={[styles.tier, { color: theme.primaryText, backgroundColor: theme.surface }]}>
              {w.tiers[item.tier]}
            </Text>
            <Text style={[styles.name, { color: theme.text }]} accessibilityRole="header">
              {text.name}
            </Text>
            <Text style={[styles.description, { color: theme.textMuted }]}>{text.description}</Text>
            <Text style={[styles.price, { color: theme.danger }]} testID="buy-price">
              {price}
            </Text>
          </View>
        </View>

        <Text style={[styles.legend, { color: theme.text }]}>{w.payWith}</Text>
        <View accessibilityRole="radiogroup" style={styles.methods}>
          {methods.map((option) => {
            const selected = option.id === method;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                onPress={() => setMethod(option.id)}
                style={[
                  styles.method,
                  { backgroundColor: theme.surface, borderColor: selected ? sage.bar : theme.border },
                ]}
                testID={`pay-${option.id}`}
              >
                <View style={[styles.radio, { borderColor: sage.bar }]}>
                  {selected ? <View style={[styles.radioDot, { backgroundColor: sage.bar }]} /> : null}
                </View>
                <Text style={[styles.methodName, { color: theme.text }]}>{option.id}</Text>
                <Text style={[styles.methodHint, { color: theme.textMuted }]}>{option.hint}</Text>
              </Pressable>
            );
          })}
        </View>

        <Button title={fmt(w.pay, { price, method })} onPress={() => undefined} disabled testID="buy-pay" />
        <Text style={[styles.soon, { color: theme.text }]} testID="buy-soon">
          {w.paySoon}
        </Text>
        <Text style={[styles.note, { color: theme.textMuted }]}>{fmt(w.oneTime, { name: text.name })}</Text>
        <Button title={w.keepTrying} variant="ghost" onPress={onClose} testID="buy-close" />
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
  header: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  art: { width: 132, height: 150, borderRadius: 22, overflow: 'hidden', alignItems: 'center' },
  artInner: { marginTop: 6 },
  info: { flex: 1, gap: 6 },
  tier: {
    alignSelf: 'flex-start',
    fontFamily: fonts.bold,
    fontSize: 12,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
    overflow: 'hidden',
  },
  name: { fontFamily: fonts.bold, fontSize: 26 },
  description: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19 },
  price: { fontFamily: fonts.bold, fontSize: 22 },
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
  soon: { fontFamily: fonts.bold, fontSize: 14, textAlign: 'center' },
  note: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, textAlign: 'center' },
});
