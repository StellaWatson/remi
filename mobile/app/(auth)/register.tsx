import { Icon } from '@ant-design/react-native';
import { Link, useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthError, useAuthStore } from '@/src/auth/authStore';
import { BirthDateFields, type BirthDateParts } from '@/src/components/BirthDateFields';
import { Remi } from '@/src/components/Remi';
import { TimezonePicker } from '@/src/components/TimezonePicker';
import { Group, ListHeader, NavBar, Notice } from '@/src/components/ui/Ant';
import { Button } from '@/src/components/ui/Button';
import { TextField } from '@/src/components/ui/TextField';
import { useStrings } from '@/src/i18n';
import { openPrivacyPolicy } from '@/src/legal';
import { fonts, spacing, useTheme } from '@/src/theme';
import { SageBackground } from '@/src/components/SageBackground';
import {
  deviceTimezone,
  parseBirthDate,
  validateEmail,
  validatePassword,
  validateTimezone,
} from '@/src/utils/validation';

export default function RegisterScreen() {
  const theme = useTheme();
  const router = useRouter();
  const signUp = useAuthStore((state) => state.signUp);
  const b = useStrings().birthDate;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [timezone, setTimezone] = useState(deviceTimezone());
  const [birth, setBirth] = useState<BirthDateParts>({ day: '', month: '', year: '' });
  const [errors, setErrors] = useState<{
    email?: string | null;
    password?: string | null;
    timezone?: string | null;
    birthDate?: string | null;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [emailTaken, setEmailTaken] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    const birthDate = parseBirthDate(birth.day, birth.month, birth.year);
    const nextErrors = {
      email: validateEmail(email),
      password: validatePassword(password),
      timezone: validateTimezone(timezone),
      birthDate: 'problem' in birthDate ? b[birthDate.problem] : null,
    };
    setErrors(nextErrors);
    setFormError(null);
    setEmailTaken(false);
    if (nextErrors.email || nextErrors.password || nextErrors.timezone || !('value' in birthDate)) {
      return;
    }

    setSubmitting(true);
    try {
      await signUp({
        email: email.trim(),
        password,
        timezone: timezone.trim(),
        birth_date: birthDate.value,
      });
    } catch (error) {
      if (error instanceof AuthError && error.status === 409) {
        setEmailTaken(true);
        return;
      }
      setFormError(error instanceof Error ? error.message : 'Could not create the account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <SageBackground />
      <NavBar
        title="Create account"
        left={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to sign in"
            onPress={() => router.replace('/login')}
            style={styles.back}
          >
            <Icon name="left" size={22} color={theme.text} />
          </Pressable>
        }
      />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <View style={styles.intro}>
            <Remi pose="listening" size={96} />
            <View style={styles.introText}>
              <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
                Make friends with Remi
              </Text>
              <Text style={[styles.subtitle, { color: theme.textMuted }]}>One account, reminders on every device.</Text>
            </View>
          </View>

          <ListHeader>Account</ListHeader>
          <Group>
            <TextField
              label="Email"
              value={email}
              onChangeText={(value) => {
                setEmail(value);
                setEmailTaken(false);
                if (errors.email) setErrors((prev) => ({ ...prev, email: null }));
              }}
              placeholder="you@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              textContentType="emailAddress"
              error={errors.email}
            />
            <TextField
              label="Password"
              value={password}
              onChangeText={(value) => {
                setPassword(value);
                if (errors.password) setErrors((prev) => ({ ...prev, password: null }));
              }}
              placeholder="8+ characters"
              secureTextEntry
              autoCapitalize="none"
              autoComplete="new-password"
              textContentType="newPassword"
              error={errors.password}
            />
          </Group>

          <ListHeader>{b.section}</ListHeader>
          <Group>
            <BirthDateFields
              value={birth}
              onChange={(value) => {
                setBirth(value);
                if (errors.birthDate) setErrors((prev) => ({ ...prev, birthDate: null }));
              }}
            />
          </Group>
          <Text
            style={[styles.footnote, { color: errors.birthDate ? theme.danger : theme.textMuted }]}
            testID="birth-date-note"
          >
            {errors.birthDate ?? b.hint}
          </Text>

          <ListHeader>Region</ListHeader>
          <Group>
            <TimezonePicker
              value={timezone}
              onChange={(value) => {
                setTimezone(value);
                if (errors.timezone) setErrors((prev) => ({ ...prev, timezone: null }));
              }}
              error={errors.timezone}
            />
          </Group>
          <Text style={[styles.footnote, { color: errors.timezone ? theme.danger : theme.textMuted }]}>
            {errors.timezone ?? 'Reminders are scheduled in this timezone.'}
          </Text>

          {emailTaken ? (
            <View style={styles.notice} testID="email-taken">
              <Notice icon="info-circle" tone="danger">
                {`${email.trim()} already has an account. Sign in instead, or use another email.`}
              </Notice>
              <View style={styles.noticeAction}>
                <Button
                  title="Sign in instead"
                  variant="secondary"
                  onPress={() => router.replace({ pathname: '/login', params: { email: email.trim() } })}
                />
              </View>
            </View>
          ) : formError ? (
            <View style={styles.notice}>
              <Notice icon="exclamation-circle" tone="danger">
                {formError}
              </Notice>
            </View>
          ) : null}

          <View style={styles.actions}>
            <Button title="Create account" onPress={() => void handleSubmit()} loading={submitting} />
            <Text style={[styles.muted, styles.legal, { color: theme.textMuted }]}>
              By creating an account you agree to the{' '}
              <Text style={{ color: theme.primaryText }} onPress={openPrivacyPolicy} accessibilityRole="link">
                Privacy Policy
              </Text>
              .
            </Text>
            <View style={styles.switchRow}>
              <Text style={[styles.muted, { color: theme.textMuted }]}>Already have one?</Text>
              <Link href="/login" replace>
                <Text style={[styles.muted, { color: theme.primaryText }]}>Sign in</Text>
              </Link>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  legal: {
    textAlign: 'center',
    fontSize: 13,
  },
  safe: { flex: 1 },
  flex: { flex: 1 },
  back: {
    width: 48,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingBottom: spacing.xxl,
  },
  intro: {
    marginTop: spacing.lg,
    marginHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.md,
  },
  introText: {
    flex: 1,
    paddingBottom: spacing.lg,
    gap: 4,
  },
  title: {
    fontSize: 20,
    fontFamily: fonts.bold,
  },
  subtitle: {
    fontSize: 14,
    fontFamily: fonts.regular,
    lineHeight: 20,
  },
  footnote: {
    fontSize: 13,
    fontFamily: fonts.regular,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  notice: {
    marginTop: spacing.lg,
    gap: spacing.md,
  },
  noticeAction: {
    marginHorizontal: spacing.md,
  },
  actions: {
    marginTop: spacing.xl,
    marginHorizontal: spacing.md,
    gap: spacing.xl,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  muted: {
    fontSize: 15,
    fontFamily: fonts.light,
  },
});
