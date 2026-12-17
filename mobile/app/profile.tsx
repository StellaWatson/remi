import { Toast } from '@ant-design/react-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { describeAuthError, useAuthStore } from '@/src/auth/authStore';
import { OfflineBanner } from '@/src/components/OfflineBanner';
import { SageBackground } from '@/src/components/SageBackground';
import { TimezonePicker } from '@/src/components/TimezonePicker';
import { Group, ListHeader, Notice, Row } from '@/src/components/ui/Ant';
import { Button } from '@/src/components/ui/Button';
import { TextField } from '@/src/components/ui/TextField';
import { useIsOnline } from '@/src/offline/network';
import { queryClient } from '@/src/query/client';
import { fonts, spacing, useTheme } from '@/src/theme';
import { taskKeys } from '@/src/tasks/keys';

const NAME_MAX = 80;

/** Edit name and timezone; the password is changed on its own screen. */
export default function ProfileScreen() {
  const theme = useTheme();
  const router = useRouter();
  const isOnline = useIsOnline();
  const user = useAuthStore((state) => state.user);
  const updateProfile = useAuthStore((state) => state.updateProfile);

  const [name, setName] = useState(user?.display_name ?? '');
  const [timezone, setTimezone] = useState(user?.timezone ?? 'UTC');
  const [saving, setSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  if (!user) {
    return null;
  }

  const trimmedName = name.trim();
  const profileChanged = trimmedName !== (user.display_name ?? '') || timezone !== user.timezone;

  const saveProfile = async () => {
    if (trimmedName.length > NAME_MAX) {
      setProfileError(`Keep the name under ${NAME_MAX} characters.`);
      return;
    }
    setSaving(true);
    setProfileError(null);
    try {
      const timezoneChanged = timezone !== user.timezone;
      await updateProfile({ display_name: trimmedName, timezone });
      if (timezoneChanged) {
        // "Today" and every due time are shown in this timezone, so reload them.
        await queryClient.invalidateQueries({ queryKey: taskKeys.all });
      }
      Toast.success({ content: 'Profile saved', duration: 1.5 });
    } catch (error) {
      setProfileError(describeAuthError(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SageBackground />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <OfflineBanner />

          <ListHeader>Profile</ListHeader>
          <Group>
            <TextField
              label="Name"
              value={name}
              onChangeText={(value) => {
                setName(value);
                setProfileError(null);
              }}
              placeholder="What should Remi call you?"
              autoCapitalize="words"
              autoComplete="name"
              textContentType="name"
              maxLength={NAME_MAX}
              testID="profile-name"
              style={styles.nameInput}
            />
            <Row label="Email" value={user.email} />
            <TimezonePicker value={timezone} onChange={setTimezone} />
          </Group>
          <Text style={[styles.footnote, { color: theme.textMuted }]}>
            Reminders and “today” follow this timezone. Changing your email isn’t available yet.
          </Text>

          {profileError ? (
            <View style={styles.notice}>
              <Notice icon="exclamation-circle" tone="danger">
                {profileError}
              </Notice>
            </View>
          ) : null}

          <View style={styles.action}>
            <Button
              title="Save profile"
              onPress={() => void saveProfile()}
              loading={saving}
              disabled={!profileChanged || !isOnline}
            />
          </View>

          <ListHeader>Security</ListHeader>
          <View style={styles.passwordButton}>
            <Button
              title="Change password"
              variant="secondary"
              onPress={() => router.push('/change-password')}
            />
          </View>

          <View style={styles.deleteButton}>
            <Button title="Delete account" variant="danger" onPress={() => router.push('/delete-account')} />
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
    paddingTop: spacing.sm,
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
  nameInput: {
    // Same side as the email and timezone values below it.
    textAlign: 'right',
  },
  passwordButton: {
    marginHorizontal: spacing.md,
  },
  deleteButton: {
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
  },
  action: {
    marginTop: spacing.lg,
    marginHorizontal: spacing.md,
  },
});
