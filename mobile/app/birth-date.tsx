import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuthStore } from '@/src/auth/authStore';
import { BirthDateFields, type BirthDateParts } from '@/src/components/BirthDateFields';
import { Remi } from '@/src/components/Remi';
import { SageBackground } from '@/src/components/SageBackground';
import { Group } from '@/src/components/ui/Ant';
import { Button } from '@/src/components/ui/Button';
import { useStrings } from '@/src/i18n';
import { fonts, spacing, useTheme } from '@/src/theme';
import { parseBirthDate } from '@/src/utils/validation';

/**
 * Shown once to accounts made before sign-up asked for a birth date. Saving it
 * opens the app (the navigator switches as soon as the profile has a date).
 */
export default function BirthDateScreen() {
  const theme = useTheme();
  const s = useStrings().birthDate;
  const updateProfile = useAuthStore((state) => state.updateProfile);
  const signOut = useAuthStore((state) => state.signOut);
  const [birth, setBirth] = useState<BirthDateParts>({ day: '', month: '', year: '' });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const parsed = parseBirthDate(birth.day, birth.month, birth.year);
    if ('problem' in parsed) {
      setError(s[parsed.problem]);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await updateProfile({ birth_date: parsed.value });
    } catch {
      setError(s.saveError);
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <SageBackground />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.safe}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <View style={styles.intro}>
            <Remi pose="hello" size={140} />
            <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
              {s.askTitle}
            </Text>
            <Text style={[styles.body, { color: theme.textMuted }]}>{s.askBody}</Text>
          </View>

          <Group>
            <BirthDateFields
              value={birth}
              onChange={(value) => {
                setBirth(value);
                setError(null);
              }}
            />
          </Group>
          {error ? (
            <Text style={[styles.error, { color: theme.danger }]} accessibilityRole="alert" testID="birth-date-error">
              {error}
            </Text>
          ) : null}

          <View style={styles.actions}>
            <Button title={s.save} onPress={() => void save()} loading={saving} testID="birth-date-save" />
            <Button title={s.signOut} variant="secondary" onPress={() => void signOut()} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { paddingBottom: spacing.xxl },
  intro: {
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xl,
    marginBottom: spacing.lg,
    marginHorizontal: spacing.lg,
  },
  title: { fontSize: 22, fontFamily: fonts.bold, textAlign: 'center' },
  body: { fontSize: 15, fontFamily: fonts.regular, lineHeight: 21, textAlign: 'center' },
  error: { fontSize: 13, fontFamily: fonts.regular, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  actions: { marginTop: spacing.xl, marginHorizontal: spacing.md, gap: spacing.md },
});
