import { Link, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { API_BASE_URL } from '@/src/api/baseUrl';
import { useAuthStore } from '@/src/auth/authStore';
import { Remi } from '@/src/components/Remi';
import { Group, Notice } from '@/src/components/ui/Ant';
import { Button } from '@/src/components/ui/Button';
import { TextField } from '@/src/components/ui/TextField';
import { fonts, spacing, useTheme } from '@/src/theme';
import { validateEmail } from '@/src/utils/validation';
import { SageBackground } from '@/src/components/SageBackground';

export default function LoginScreen() {
  const theme = useTheme();
  const signIn = useAuthStore((state) => state.signIn);

  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(typeof params.email === 'string' ? params.email : '');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    const nextEmailError = validateEmail(email);
    const nextPasswordError = password ? null : 'Enter your password.';
    setEmailError(nextEmailError);
    setPasswordError(nextPasswordError);
    setFormError(null);
    if (nextEmailError || nextPasswordError) {
      return;
    }

    setSubmitting(true);
    try {
      await signIn({ email: email.trim(), password });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.background }]}>
      <SageBackground />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <View style={styles.hero}>
            <Remi pose="hello" size={184} />
          </View>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
            Welcome back
          </Text>
          <Text style={[styles.subtitle, { color: theme.textMuted }]}>Sign in to see your reminders</Text>

          <Group style={styles.form}>
            <TextField
              label="Email"
              value={email}
              onChangeText={(value) => {
                setEmail(value);
                if (emailError) setEmailError(null);
              }}
              placeholder="you@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              textContentType="emailAddress"
              error={emailError}
            />
            <TextField
              label="Password"
              value={password}
              onChangeText={(value) => {
                setPassword(value);
                if (passwordError) setPasswordError(null);
              }}
              placeholder="Your password"
              secureTextEntry
              autoCapitalize="none"
              autoComplete="current-password"
              textContentType="password"
              onSubmitEditing={() => void handleSubmit()}
              returnKeyType="go"
              error={passwordError}
            />
          </Group>

          {formError ? (
            <View style={styles.formError} testID="login-error">
              <Notice icon="exclamation-circle" tone="danger">
                {formError}
              </Notice>
            </View>
          ) : null}

          <View style={styles.actions}>
            <Button title="Sign in" onPress={() => void handleSubmit()} loading={submitting} />
            <View style={styles.switchRow}>
              <Text style={[styles.muted, { color: theme.textMuted }]}>New here?</Text>
              <Link href="/register" replace>
                <Text style={[styles.muted, { color: theme.primaryText }]}>Create an account</Text>
              </Link>
            </View>
          </View>

          {__DEV__ ? <Text style={[styles.dev, { color: theme.textSubtle }]}>API: {API_BASE_URL}</Text> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: spacing.xl,
  },
  hero: {
    height: 220,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  title: {
    marginTop: spacing.lg,
    textAlign: 'center',
    fontSize: 24,
    fontFamily: fonts.bold,
  },
  subtitle: {
    marginTop: 6,
    textAlign: 'center',
    fontSize: 15,
    fontFamily: fonts.light,
  },
  form: {
    marginTop: spacing.xxl,
  },
  formError: {
    marginTop: spacing.lg,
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
  dev: {
    marginTop: spacing.lg,
    textAlign: 'center',
    fontSize: 12,
    fontFamily: fonts.regular,
  },
});
