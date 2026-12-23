import { Modal } from '@ant-design/react-native';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuthStore } from '@/src/auth/authStore';
import { TAB_BAR_HEIGHT } from '@/src/components/LiquidTabBar';
import { OfflineBanner } from '@/src/components/OfflineBanner';
import { RemindersCard } from '@/src/components/RemindersCard';
import { Group, ListHeader, NavBar, Row } from '@/src/components/ui/Ant';
import { Button } from '@/src/components/ui/Button';
import { Screen } from '@/src/components/ui/Screen';
import { useStrings } from '@/src/i18n';
import { useIsOnline } from '@/src/offline/network';
import { useSyncStore } from '@/src/offline/queueService';
import { queryClient } from '@/src/query/client';
import { fonts, spacing, useTheme } from '@/src/theme';
import { taskKeys } from '@/src/tasks/keys';
import { openPrivacyPolicy } from '@/src/legal';
import { formatClock, formatDay } from '@/src/utils/dates';

/** The installed app's version, e.g. "0.1.0 (build 3)"; just "0.1.0" on web. */
function appVersion(): string {
  const version = Constants.nativeAppVersion ?? Constants.expoConfig?.version ?? '0.0.0';
  const build = Constants.nativeBuildVersion;
  return build ? `${version} (build ${build})` : version;
}

export default function SettingsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const signOut = useAuthStore((state) => state.signOut);
  const isOnline = useIsOnline();
  const pending = useSyncStore((state) => state.pending);
  const syncing = useSyncStore((state) => state.syncing);
  const lastSyncedAt = useSyncStore((state) => state.lastSyncedAt);
  const lastError = useSyncStore((state) => state.lastError);
  const sync = useSyncStore((state) => state.sync);
  const refresh = useSyncStore((state) => state.refresh);
  const [signingOut, setSigningOut] = useState(false);
  const reminderStrings = useStrings().reminders;

  if (!user) {
    return null;
  }

  const lastSyncedLabel = lastSyncedAt
    ? `${formatDay(lastSyncedAt, user.timezone)} · ${formatClock(new Date(lastSyncedAt))}`
    : 'Not synced yet';

  // Sync now: send any changes made offline, then re-download tasks from the server.
  const handleSync = async () => {
    await sync();
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: taskKeys.all }),
      queryClient.invalidateQueries({ queryKey: taskKeys.queue }),
    ]);
    await refresh();
  };

  const confirmSignOut = () => {
    Modal.alert(
      'Sign out',
      'Your saved tasks stay on the server. Unsaved offline changes on this device will be removed.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign out',
          style: { color: theme.danger },
          onPress: () => {
            void (async () => {
              setSigningOut(true);
              try {
                await signOut();
              } finally {
                setSigningOut(false);
              }
            })();
          },
        },
      ],
    );
  };

  return (
    <Screen>
      <NavBar title="Settings" />
      <ScrollView contentContainerStyle={styles.content}>
        <OfflineBanner />

        <Group style={styles.profile}>
          <Row
            label={user.display_name || user.email}
            description={user.display_name ? `${user.email} · ${user.timezone}` : user.timezone}
            arrow
            onPress={() => router.push('/profile')}
            accessibilityHint="Edit your name, timezone and password"
            thumb={
              <View style={[styles.avatar, { backgroundColor: theme.primary }]}>
                <Text style={styles.avatarText}>
                  {(user.display_name || user.email).slice(0, 1).toUpperCase()}
                </Text>
              </View>
            }
          />
          <Row
            label="Delete account"
            tone="danger"
            arrow
            onPress={() => router.push('/delete-account')}
            accessibilityHint="Permanently delete your account and all tasks"
          />
        </Group>

        {Platform.OS === 'web' ? (
          <>
            <ListHeader>{reminderStrings.section}</ListHeader>
            <RemindersCard place="settings" />
          </>
        ) : null}

        <ListHeader>Sync</ListHeader>
        <Group>
          <Row label="Connection" value={isOnline ? 'Online' : 'Offline'} />
          <Row label="Pending changes" value={pending === 0 ? 'All synced' : `${pending} waiting`} />
          <Row label="Last synced" value={lastSyncedLabel} />
          {lastError ? <Row label="Sync issue" description={lastError} tone="danger" /> : null}
        </Group>
        <Text style={[styles.footnote, { color: theme.textMuted }]}>
          Reminders you add offline are kept on this phone and sent to your account when you’re back
          online. Sync now sends them right away and reloads your list.
        </Text>
        <View style={styles.action}>
          <Button
            title="Sync now"
            variant="secondary"
            onPress={() => void handleSync()}
            loading={syncing}
            disabled={!isOnline}
          />
        </View>

        <ListHeader>About</ListHeader>
        <Group>
          <Row label="Version" value={appVersion()} />
          <Row label="Privacy policy" arrow onPress={openPrivacyPolicy} />
        </Group>

        <View style={styles.action}>
          <Button title="Sign out" variant="danger" onPress={confirmSignOut} loading={signingOut} />
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingTop: spacing.md,
    paddingBottom: TAB_BAR_HEIGHT + 24,
  },
  profile: {
    marginTop: spacing.sm,
  },
  footnote: {
    fontSize: 13,
    fontFamily: fonts.regular,
    lineHeight: 18,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontFamily: fonts.bold,
  },
  action: {
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
  },
});
