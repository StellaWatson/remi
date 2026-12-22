import { Toast } from '@ant-design/react-native';
import { Ionicons } from '@expo/vector-icons';
import { Stack } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BuySheet } from '@/src/components/BuySheet';
import { Remi } from '@/src/components/Remi';
import { fmt, useStrings } from '@/src/i18n';
import { Button } from '@/src/components/ui/Button';
import { Screen } from '@/src/components/ui/Screen';
import { fonts, radius, sage, spacing, useTheme } from '@/src/theme';
import {
  formatUzs,
  isUnlocked,
  ITEMS,
  lockReason,
  type Outfit,
  outfitItems,
  sameOutfit,
  SHOP_PRICE_RANGE,
  type Slot,
  SLOTS,
  type WardrobeItem,
} from '@/src/wardrobe/catalog';
import { useRemiOutfit } from '@/src/wardrobe/useRemiOutfit';
import { useWardrobe } from '@/src/wardrobe/wardrobeStore';

// Card thumbnails zoom in on where the item sits: head and face, or the chest.
const THUMB_SIZE = 120;
const THUMB_OFFSET: Record<Slot, number> = { head: -2, face: -24, neck: -66 };

/**
 * Remi's wardrobe: try anything on for free, wear what is unlocked. Earned items
 * come from levels; shop items show their price until purchases are available.
 */
export default function WardrobeScreen() {
  const theme = useTheme();
  const s = useStrings();
  const w = s.wardrobe;
  const { level, outfit: worn, owned } = useRemiOutfit();
  const wear = useWardrobe((state) => state.wear);
  const [slot, setSlot] = useState<Slot>('head');
  // null until the user tries something on, so the preview follows the worn
  // look while tasks (and so the level) are still loading.
  const [draft, setDraft] = useState<Outfit | null>(null);
  const preview = draft ?? worn;

  const changed = !sameOutfit(preview, worn);
  const locked = useMemo(
    () =>
      outfitItems(preview)
        .map((item) => lockReason(item, level, owned, s))
        .filter((reason): reason is string => !!reason),
    [preview, level, owned, s],
  );
  // The first item in the look that can be bought now (a shop item not owned, level reached).
  const buyable = outfitItems(preview).find(
    (item) => item.tier !== 'earned' && !owned.has(item.id) && level >= item.level,
  );
  const [buying, setBuying] = useState<WardrobeItem | null>(null);
  const previewNames = outfitItems(preview).map((item) => s.items[item.id].name);
  const price = (amount: number) => formatUzs(amount, s.common.currency);

  const tryOn = (target: Slot, id: WardrobeItem['id'] | null) => {
    const next = { ...preview };
    if (id === null || preview[target] === id) delete next[target];
    else next[target] = id;
    setDraft(next);
  };

  const save = () => {
    wear(preview);
    setDraft(null);
    Toast.success({ content: w.worn, duration: 1.5 });
  };

  const items = ITEMS.filter((item) => item.slot === slot);

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: w.title }} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.stage, { backgroundColor: theme.surfaceElevated }]}>
          <View style={styles.ground} />
          <Remi
            pose="hello"
            size={150}
            outfit={preview}
            accessibilityLabel={
              fmt(w.wearingA11y, { items: previewNames.length ? previewNames.join(', ') : w.nothing })
            }
          />
          <Text style={[styles.stageCaption, { color: theme.textMuted }]} testID="wardrobe-caption">
            {fmt(changed ? w.tryingOn : w.look, { items: previewNames.length ? previewNames.join(' · ') : w.nothing })}
          </Text>
        </View>

        <View style={[styles.segments, { backgroundColor: theme.surface }]} accessibilityRole="tablist">
          {SLOTS.map((item) => {
            const selected = item.id === slot;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => setSlot(item.id)}
                style={[styles.segment, selected && { backgroundColor: sage.bar }]}
                testID={`slot-${item.id}`}
              >
                <Text style={[styles.segmentText, { color: selected ? sage.bubble : theme.text }]}>{w[item.id]}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.grid}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: !preview[slot] }}
            accessibilityLabel={w.noneA11y}
            onPress={() => tryOn(slot, null)}
            style={[
              styles.card,
              { backgroundColor: theme.surface, borderColor: !preview[slot] ? sage.bar : 'transparent' },
            ]}
            testID={`item-none-${slot}`}
          >
            <View style={styles.cardArt}>
              <Ionicons name="close-circle-outline" size={34} color={theme.textMuted} />
            </View>
            <Text style={[styles.cardName, { color: theme.text }]}>{w.none}</Text>
          </Pressable>

          {items.map((item) => {
            const selected = preview[slot] === item.id;
            const wearing = worn[slot] === item.id;
            const unlocked = isUnlocked(item, level, owned);
            const levelGated = level < item.level;
            let badge: string;
            if (wearing) badge = w.wearing;
            else if (unlocked) badge = item.tier === 'earned' ? w.earned : w.yours;
            else if (item.tier === 'earned') badge = fmt(w.level, { level: item.level });
            else badge = price(item.priceUzs ?? 0);
            const text = s.items[item.id];
            const gateText = levelGated && item.tier !== 'earned' ? fmt(w.fromLevel, { level: item.level }) : null;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${text.name}. ${w.tiers[item.tier]}. ${badge}${gateText ? `, ${gateText}` : ''}. ${text.description} ${w.tryOnHint}`}
                onPress={() => tryOn(slot, item.id)}
                style={[
                  styles.card,
                  { backgroundColor: theme.surface, borderColor: selected ? sage.bar : 'transparent' },
                ]}
                testID={`item-${item.id}`}
              >
                <View style={styles.cardArt}>
                  <View style={{ marginTop: THUMB_OFFSET[slot] }}>
                    <Remi pose="hello" size={THUMB_SIZE} outfit={{ [slot]: item.id }} accessibilityLabel={null} />
                  </View>
                </View>
                <Text style={[styles.cardName, { color: theme.text }]} numberOfLines={1}>
                  {text.name}
                </Text>
                <View style={styles.badgeRow}>
                  {!unlocked ? <Ionicons name="lock-closed" size={12} color={theme.textMuted} /> : null}
                  <Text
                    style={[
                      styles.badge,
                      { color: wearing || unlocked ? theme.success : item.tier === 'earned' ? theme.textMuted : theme.text },
                    ]}
                  >
                    {badge}
                  </Text>
                </View>
                {levelGated && item.tier !== 'earned' ? (
                  <Text style={[styles.cardHint, { color: theme.textMuted }]}>{gateText}</Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.note, { backgroundColor: theme.surface }]}>
          <Text style={[styles.noteText, { color: theme.textMuted }]}>
            {fmt(w.note, { min: price(SHOP_PRICE_RANGE.min), max: price(SHOP_PRICE_RANGE.max) })}
          </Text>
        </View>
      </ScrollView>

      {changed ? (
        <View style={[styles.footer, { backgroundColor: theme.surfaceElevated, borderTopColor: theme.border }]}>
          {locked.length ? (
            <Text style={[styles.lockText, { color: theme.textMuted }]} testID="wardrobe-locked">
              {locked.join(' ')} {w.shopSoon}
            </Text>
          ) : null}
          <View style={styles.footerButtons}>
            <View style={styles.flex}>
              <Button title={w.undo} variant="secondary" onPress={() => setDraft(null)} />
            </View>
            <View style={styles.flexWide}>
              {buyable ? (
                <Button
                  title={fmt(w.buy, { name: s.items[buyable.id].name })}
                  onPress={() => setBuying(buyable)}
                  testID="wardrobe-buy"
                />
              ) : (
                <Button
                  title={locked.length ? w.notUnlocked : w.wear}
                  disabled={locked.length > 0}
                  onPress={save}
                  testID="wardrobe-wear"
                />
              )}
            </View>
          </View>
        </View>
      ) : null}
      <BuySheet
        item={buying}
        preview={preview}
        onWear={(item) => {
          wear({ ...worn, [item.slot]: item.id });
          setDraft(null);
          Toast.success({ content: w.worn, duration: 1.5 });
        }}
        onClose={() => setBuying(null)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.xl,
    paddingBottom: spacing.xxl * 2,
    gap: spacing.md,
  },
  flex: {
    flex: 1,
  },
  flexWide: {
    flex: 2,
  },
  stage: {
    borderRadius: 24,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    alignItems: 'center',
    overflow: 'hidden',
    gap: spacing.sm,
  },
  ground: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 64,
    backgroundColor: '#DDE6BE',
  },
  stageCaption: {
    fontSize: 14,
    fontFamily: fonts.bold,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
  segments: {
    flexDirection: 'row',
    borderRadius: radius.pill,
    padding: 4,
    gap: 4,
  },
  segment: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentText: {
    fontSize: 15,
    fontFamily: fonts.bold,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  card: {
    width: '31.5%',
    minHeight: 150,
    borderRadius: 18,
    borderWidth: 2,
    padding: spacing.sm,
    alignItems: 'center',
    gap: 2,
  },
  cardArt: {
    height: 84,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'flex-start',
    overflow: 'hidden',
  },
  cardName: {
    fontSize: 13,
    fontFamily: fonts.bold,
    textAlign: 'center',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  badge: {
    fontSize: 12,
    fontFamily: fonts.bold,
  },
  cardHint: {
    fontSize: 11,
    fontFamily: fonts.regular,
  },
  note: {
    borderRadius: 18,
    padding: spacing.lg,
  },
  noteText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: fonts.regular,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  lockText: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: fonts.regular,
  },
  footerButtons: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
});
