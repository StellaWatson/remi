import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useStrings } from '@/src/i18n';
import { useReminderInbox } from '@/src/notifications/reminderInbox';
import { fonts, spacing, useTheme } from '@/src/theme';
import { speakAsRemi, stopSpeaking } from '@/src/voice/remiSpeaker';

/**
 * The reminder from a tapped notification, on top of every screen. Remi already
 * tried to say it; "Say it" repeats it (and is needed when the browser blocked
 * sound on a page that opened without a tap).
 */
export function ReminderBanner() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const s = useStrings().reminders;
  const text = useReminderInbox((state) => state.text);
  const clear = useReminderInbox((state) => state.clear);

  if (!text) return null;

  return (
    <View
      style={[styles.wrap, { top: insets.top + spacing.sm }]}
      pointerEvents="box-none"
      accessibilityLiveRegion="assertive"
    >
      <View style={[styles.card, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }]}>
        <Text style={[styles.label, { color: theme.textMuted }]}>⏰ {s.bannerTitle}</Text>
        <Text style={[styles.text, { color: theme.text }]} testID="reminder-banner-text">
          {text}
        </Text>
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            onPress={() => speakAsRemi(text)}
            style={[styles.button, { backgroundColor: theme.primary }]}
          >
            <Text style={styles.buttonText}>🔊 {s.sayIt}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              stopSpeaking();
              clear();
            }}
            style={[styles.button, { backgroundColor: theme.surfaceMuted }]}
          >
            <Text style={[styles.buttonText, { color: theme.text }]}>{s.dismiss}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    zIndex: 1000,
    alignItems: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 480,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.lg,
    gap: spacing.sm,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  label: {
    fontFamily: fonts.bold,
    fontSize: 13,
  },
  text: {
    fontFamily: fonts.bold,
    fontSize: 18,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  button: {
    minHeight: 48,
    paddingHorizontal: spacing.lg,
    borderRadius: 24,
    justifyContent: 'center',
  },
  buttonText: {
    color: '#FFFFFF',
    fontFamily: fonts.bold,
    fontSize: 15,
  },
});
