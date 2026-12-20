import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fmt, LANGUAGES, useLanguage, useStrings } from '@/src/i18n';
import { fonts, radius, useTheme } from '@/src/theme';

/**
 * Globe button that opens a small dropdown with the three app languages
 * (Uzbek, Russian, English), each written in its own language.
 */
export function LanguageMenu() {
  const theme = useTheme();
  const s = useStrings();
  const language = useLanguage((state) => state.language);
  const setLanguage = useLanguage((state) => state.setLanguage);
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const current = LANGUAGES.find((item) => item.code === language) ?? LANGUAGES[0];

  // The globe sits at the left of the header, so the menu opens just below it.
  const show = () => setOpen(true);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={fmt(s.language.button, { language: current.label })}
        accessibilityState={{ expanded: open }}
        hitSlop={8}
        onPress={show}
        style={({ pressed }) => [styles.button, { opacity: pressed ? 0.7 : 1 }]}
        testID="language-button"
      >
        <Ionicons name="globe-outline" size={22} color={theme.text} />
        <Text style={[styles.code, { color: theme.text }]}>{current.short}</Text>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={s.common.close}
          style={styles.backdrop}
          onPress={() => setOpen(false)}
          testID="language-backdrop"
        />
        <View
          accessibilityRole="menu"
          accessibilityLabel={s.language.title}
          style={[
            styles.menu,
            { left: 12, top: insets.top + 54, backgroundColor: theme.surfaceElevated, borderColor: theme.border },
          ]}
        >
          {LANGUAGES.map((item) => {
            const selected = item.code === language;
            return (
              <Pressable
                key={item.code}
                accessibilityRole="menuitem"
                accessibilityState={{ selected }}
                accessibilityLanguage={item.code}
                onPress={() => {
                  setLanguage(item.code);
                  setOpen(false);
                }}
                style={({ pressed }) => [
                  styles.option,
                  { backgroundColor: selected ? theme.primarySoft : pressed ? theme.surfaceMuted : 'transparent' },
                ]}
                testID={`language-${item.code}`}
              >
                <Text style={[styles.short, { color: theme.textMuted }]}>{item.short}</Text>
                <Text style={[styles.label, { color: theme.text }]}>{item.label}</Text>
                {selected ? <Ionicons name="checkmark" size={20} color={theme.primaryText} /> : null}
              </Pressable>
            );
          })}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    minWidth: 44,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  code: {
    fontSize: 13,
    fontFamily: fonts.bold,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(31,42,20,0.12)',
  },
  menu: {
    position: 'absolute',
    width: 200,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 6,
    gap: 2,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  option: {
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  short: {
    width: 24,
    fontSize: 12,
    fontFamily: fonts.bold,
  },
  label: {
    flex: 1,
    fontSize: 16,
    fontFamily: fonts.bold,
  },
});
