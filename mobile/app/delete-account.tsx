import { Toast } from '@ant-design/react-native';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { describeAuthError, useAuthStore } from '@/src/auth/authStore';
import { OfflineBanner } from '@/src/components/OfflineBanner';
import { Remi } from '@/src/components/Remi';
import { SageBackground } from '@/src/components/SageBackground';
import { Group, Notice } from '@/src/components/ui/Ant';
import { Button } from '@/src/components/ui/Button';
import { TextField } from '@/src/components/ui/TextField';
import { useIsOnline } from '@/src/offline/network';
import { openPrivacyPolicy } from '@/src/legal';
import { fonts, radius, spacing, useTheme } from '@/src/theme';

/**
 * Permanently delete the account. The password must be typed again; after
 * deletion the app signs out and shows the sign-in screen.
 */
export default function DeleteAccountScreen() {
  const theme = useTheme();
  const isOnline = useIsOnline();
  const user = useAuthStore((state) => state.user);
  const deleteAccount = useAuthStore((state) => state.deleteAccount);
  const [password, setPassword] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const submit = async () => {
    setServerError(null);
    if (!password) {
      setFieldError('Enter your password to confirm.');
      return;
    }
    setFieldError(null);
    setDeleting(true);
    try {
      await deleteAccount(password);
      Toast.info({ content: 'Your account was deleted', duration: 2 });
    } catch (error) {
      setServerError(describeAuthError(error));
      setDeleting(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SageBackground />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <OfflineBanner />
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.dangerBorder }]}>
            <View style={styles.remi}>
              <Remi pose="empty" size={96} accessibilityLabel={null} />
            </View>
            <Text style={[styles.title, { color: theme.text }]}>Delete your account?</Text>
            <Text style={[styles.body, { color: theme.textMuted }]}>
              This permanently deletes {user?.email ?? 'your account'}, all your tasks and your progress,
              and signs you out on every phone. It can’t be undone.
            </Text>
          </View>

          <Group>
            <TextField
              label="Password"
              value={password}
              onChangeText={(value) => {
                setPassword(value);
                setFieldError(null);
              }}
              placeholder="Your password"
              secureTextEntry
              autoCapitalize="none"
              autoComplete="current-password"
              textContentType="password"
              error={fieldError}
              testID="delete-password"
            />
          </Group>

          {serverError ? (
            <View style={styles.notice} testID="delete-error">
              <Notice icon="exclamation-circle" tone="danger">
                {serverError}
              </Notice>
            </View>
          ) : null}

          <View style={styles.action}>
            <Button
              title="Delete my account"
              variant="danger"
              onPress={() => void submit()}
              loading={deleting}
              disabled={!isOnline}
            />
          </View>
          <Text style={[styles.footnote, { color: theme.textMuted }]} onPress={openPrivacyPolicy}>
            What happens to your data: see the <Text style={{ color: theme.primaryText }}>privacy policy</Text>.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  content: {
    paddingTop: spacing.md,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  card: {
    marginHorizontal: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.lg,
    alignItems: 'center',
    gap: spacing.sm,
  },
  remi: {
    height: 100,
    overflow: 'hidden',
  },
  title: {
    fontSize: 20,
    fontFamily: fonts.bold,
  },
  body: {
    fontSize: 15,
    lineHeight: 21,
    fontFamily: fonts.regular,
    textAlign: 'center',
  },
  notice: {
    marginTop: spacing.sm,
  },
  action: {
    marginHorizontal: spacing.md,
  },
  footnote: {
    fontSize: 13,
    fontFamily: fonts.regular,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
});
