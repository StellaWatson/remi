import { StyleSheet, Text, View } from 'react-native';

import { PaySheet } from '@/src/components/PaySheet';
import { Remi } from '@/src/components/Remi';
import { fmt, useStrings } from '@/src/i18n';
import { fonts, radius, spacing, useTheme } from '@/src/theme';
import { formatUzs, type Outfit, type WardrobeItem } from '@/src/wardrobe/catalog';

type Props = {
  item: WardrobeItem | null;
  /** The look being tried on, so the sheet shows Remi wearing the item. */
  preview: Outfit;
  /** Put the item on once it is bought. */
  onWear?: (item: WardrobeItem) => void;
  onClose: () => void;
};

/** Buying one shop item with Click or Payme. The server unlocks it once paid. */
export function BuySheet({ item, preview, onWear, onClose }: Props) {
  const theme = useTheme();
  const s = useStrings();
  const w = s.wardrobe;
  if (!item) return null;

  const text = s.items[item.id];
  const price = formatUzs(item.priceUzs ?? 0, s.common.currency);

  return (
    <PaySheet
      input={{ kind: 'wardrobe_item', item_id: item.id }}
      price={price}
      note={fmt(w.oneTime, { name: text.name })}
      closeTitle={w.keepTrying}
      paidTitle={fmt(w.bought, { name: text.name })}
      paidAction={
        onWear
          ? {
              title: w.wearIt,
              onPress: () => {
                onWear(item);
                onClose();
              },
            }
          : undefined
      }
      onClose={onClose}
      header={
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
      }
    />
  );
}

const styles = StyleSheet.create({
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
});
