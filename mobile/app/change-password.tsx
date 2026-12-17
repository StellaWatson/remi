import { Toast } from '@ant-design/react-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { describeAuthError, useAuthStore } from '@/src/auth/authStore';
import { OfflineBanner } from '@/src/components/OfflineBanner';
import { SageBackground } from '@/src/components/SageBackground';
import { Group, Notice } from '@/src/components/ui/Ant';
import { Button } from '@/src/components/ui/Button';
import { TextField } from '@/src/components/ui/TextField';
import { useIsOnline } from '@/src/offline/network';
import { fonts, spacing, useTheme } from '@/src/theme';
import { validatePassword } from '@/src/utils/validation';

/** Change the password, then go back to the profile. */
export default function ChangePasswordScreen() {
  const theme = useTheme();
  const router = useRouter();
  const isOnline = useIsOnline();
  const changePassword = useAuthStore((state) => state.changePassword);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<{ current?: string; next?: string; confirm?: string }>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);

  const backToProfile = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/profile');
    }
  };

  const submit = async () => {
    const found = {
      current: currentPassword ? undefined : 'Enter your current password.',
      next: validatePassword(newPassword) ?? undefined,
      confirm: confirmPassword === newPassword ? undefined : 'Passwords don’t match.',
    };
    setErrors(found);
    setServerError(null);
    if (found.current || found.next || found.confirm) {
      return;
    }
    setChanging(true);
    try {
      await changePassword({ current_password: currentPassword, new_password: newPassword });
      Toast.success({ content: 'Password changed', duration: 1.5 });
      backToProfile();
    } catch (error) {
      setServerError(describeAuthError(error));
    } finally {
      setChanging(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SageBackground />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <OfflineBanner />
          <Group>
            <TextField
              label="Current"
              value={currentPassword}
              onChangeText={setCurrentPassword}
              placeholder="Current password"
              secureTextEntry
              autoCapitalize="none"
              autoComplete="current-password"
              textContentType="password"
              error={errors.current}
              testID="password-current"
            />
            <TextField
              label="New"
              value={newPassword}
              onChangeText={setNewPassword}
              placeholder="8+ characters"
              secureTextEntry
              autoCapitalize="none"
              autoComplete="new-password"
              textContentType="newPassword"
              error={errors.next}
              testID="password-new"
            />
            <TextField
              label="Confirm"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              placeholder="New password again"
              secureTextEntry
              autoCapitalize="none"
              autoComplete="new-password"
              textContentType="newPassword"
              error={errors.confirm}
              testID="password-confirm"
            />
          </Group>
          <Text style={[styles.footnote, { color: theme.textMuted }]}>
            Other phones signed in to this account will be signed out.
          </Text>

          {serverError ? (
            <View style={styles.notice} testID="password-error">
              <Notice icon="exclamation-circle" tone="danger">
                {serverError}
              </Notice>
            </View>
          ) : null}

          <View style={styles.action}>
            <Button
              title="Save new password"
              onPress={() => void submit()}
              loading={changing}
              disabled={!isOnline}
            />
          </View>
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
  },
  footnote: {
    fontSize: 13,
    fontFamily: fonts.regular,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  notice: {
    marginTop: spacing.lg,
  },
  action: {
    marginTop: spacing.lg,
    marginHorizontal: spacing.md,
  },
});
