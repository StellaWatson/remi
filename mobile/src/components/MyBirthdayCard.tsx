import { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuthStore } from '@/src/auth/authStore';
import { PARTY } from '@/src/birthdays/format';
import { Remi } from '@/src/components/Remi';
import { useLanguage, useStrings } from '@/src/i18n';
import { syncCacheStorage } from '@/src/offline/storage';
import { fonts, spacing } from '@/src/theme';
import { dayKey } from '@/src/utils/dates';
import { isBirthdayToday } from '@/src/utils/validation';
import { SPEECH_LANGUAGE } from '@/src/voice/speechLanguage';
import { useRemiPlayback } from '@/src/voice/useRemiPlayback';

const GREETED_KEY = 'voicetodo.birthday.greeted';
// Used when storage is unavailable, so Remi still greets once per app run.
let greetedInMemory: string | null = null;

/** True the first time it's called for this user and day; remembers the answer. */
function firstGreeting(mark: string): boolean {
  try {
    if (syncCacheStorage.getItem(GREETED_KEY) === mark) return false;
    syncCacheStorage.setItem(GREETED_KEY, mark);
    return true;
  } catch {
    if (greetedInMemory === mark) return false;
    greetedInMemory = mark;
    return true;
  }
}

/**
 * On Today, on the user's own birthday (in their timezone): Remi in a party hat
 * says happy birthday. On phones Remi says it aloud once that day; the button
 * plays it again (and is the only way on the web, where sound needs a tap).
 */
export function MyBirthdayCard() {
  const user = useAuthStore((state) => state.user);
  const s = useStrings().birthDate;
  const language = useLanguage((state) => state.language);
  const playback = useRemiPlayback();
  const today = user ? dayKey(new Date(), user.timezone) : '';
  const birthday = Boolean(user) && isBirthdayToday(user?.birth_date, today);
  // The same words for everyone, so the server keeps the recording (no quota after the first).
  const options = { fixed: true, ...(language === 'en' ? {} : { language: SPEECH_LANGUAGE[language] }) };

  useEffect(() => {
    if (!birthday || !user || Platform.OS === 'web') return;
    if (firstGreeting(`${user.id}|${today}`)) playback.play(s.greetingSpoken, options);
    // Only when the day or the user changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [birthday, user?.id, today]);

  if (!birthday) return null;
  const playing = playback.state !== 'idle';
  return (
    <View style={styles.card} testID="my-birthday">
      <View style={styles.remi}>
        <Remi pose="hello" size={64} partyHat accessibilityLabel={null} />
      </View>
      <View style={styles.text}>
        <Text style={styles.title} accessibilityRole="header">
          {s.greetingTitle}
        </Text>
        <Text style={styles.body}>{s.greetingBody}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={playing ? s.greetingStop : s.greetingPlay}
          onPress={() => playback.toggle(s.greetingSpoken, options)}
          style={styles.button}
          testID="my-birthday-play"
        >
          <Text style={styles.buttonText}>{playing ? s.greetingStop : s.greetingPlay}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: PARTY.dark,
    borderRadius: 22,
    paddingTop: 10,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    overflow: 'hidden',
    marginHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  remi: { height: 90, overflow: 'hidden' },
  text: { flex: 1, paddingBottom: 12, gap: 4 },
  title: { fontFamily: fonts.bold, fontSize: 18, lineHeight: 23, color: PARTY.yellow },
  body: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: PARTY.cream },
  button: {
    alignSelf: 'flex-start',
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: PARTY.orange,
    justifyContent: 'center',
  },
  buttonText: { fontFamily: fonts.bold, fontSize: 14, color: '#1F2A14' },
});
