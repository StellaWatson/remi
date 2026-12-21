import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PARTY } from '@/src/birthdays/format';
import { soonestBirthday, useBirthdays } from '@/src/birthdays/useBirthdays';
import { Remi } from '@/src/components/Remi';
import { fmt, useStrings } from '@/src/i18n';
import { fonts, spacing } from '@/src/theme';

/** On Today: "Tomorrow · It's Malika's birthday · Make a surprise", or nothing. */
export function BirthdayCard() {
  const router = useRouter();
  const b = useStrings().birthdays;
  const { data } = useBirthdays();
  const next = soonestBirthday(data);
  if (!next) return null;

  return (
    <View style={styles.card} testID="today-birthday">
      <View style={styles.remi}>
        <Remi pose="hello" size={64} partyHat accessibilityLabel={null} />
      </View>
      <View style={styles.text}>
        <Text style={styles.eyebrow}>{next.days_until === 0 ? b.eyebrowToday : b.eyebrowTomorrow}</Text>
        <Text style={styles.title}>{fmt(b.banner, { name: next.name })}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/birthday/[id]', params: { id: next.id } })}
          style={styles.button}
          testID="today-birthday-surprise"
        >
          <Text style={styles.buttonText}>{b.makeSurprise}</Text>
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
  eyebrow: { fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.6, color: PARTY.yellow },
  title: { fontFamily: fonts.bold, fontSize: 16, lineHeight: 21, color: PARTY.cream },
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
