import { useCallback, useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/src/components/ui/Button';
import { useLanguage, useStrings } from '@/src/i18n';
import { syncCacheStorage } from '@/src/offline/storage';
import {
  canOfferInstall,
  disableReminders,
  enableReminders,
  isStandalone,
  notificationPermission,
  offerInstall,
  onInstallOfferChange,
  reminderSupport,
  remindersOn,
  sendTestReminder,
  type EnableResult,
} from '@/src/notifications/webPush';
import { fonts, spacing, useTheme } from '@/src/theme';

const HIDDEN_KEY = 'voicetodo.reminders.cardHidden';

type Note = EnableResult | 'testSent' | 'testNone' | null;

function hiddenOnToday(): boolean {
  try {
    return syncCacheStorage.getItem(HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Install Remi and turn reminders on (web app only).
 *
 * `place="today"`: a card on Today until reminders are on (or "Later" is tapped).
 * `place="settings"`: always shown, with test and turn-off buttons.
 */
export function RemindersCard({ place }: { place: 'today' | 'settings' }) {
  const theme = useTheme();
  const s = useStrings().reminders;
  const language = useLanguage((state) => state.language);
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [installable, setInstallable] = useState(canOfferInstall());
  const [hidden, setHidden] = useState(() => place === 'today' && hiddenOnToday());

  const support = reminderSupport();

  useEffect(() => onInstallOfferChange(() => setInstallable(canOfferInstall())), []);

  useEffect(() => {
    let alive = true;
    void remindersOn().then((value) => {
      if (alive) setOn(value);
    });
    return () => {
      alive = false;
    };
  }, []);

  const turnOn = useCallback(async () => {
    setBusy(true);
    setNote(null);
    const result = await enableReminders(language);
    setBusy(false);
    setOn(result === 'on');
    setNote(result);
  }, [language]);

  const turnOff = useCallback(async () => {
    setBusy(true);
    await disableReminders();
    setBusy(false);
    setOn(false);
    setNote(null);
  }, []);

  const test = useCallback(async () => {
    setBusy(true);
    try {
      const { sent } = await sendTestReminder();
      setNote(sent > 0 ? 'testSent' : 'testNone');
    } catch {
      setNote('testNone');
    } finally {
      setBusy(false);
    }
  }, []);

  const hide = () => {
    try {
      syncCacheStorage.setItem(HIDDEN_KEY, '1');
    } catch {
      // Hidden for this visit only.
    }
    setHidden(true);
  };

  if (Platform.OS !== 'web') return null;
  if (place === 'today' && (hidden || on !== false)) return null;

  const blocked = notificationPermission() === 'denied';
  const message =
    note === 'on'
      ? s.on
      : note === 'denied' || (blocked && !on)
        ? s.denied
        : note === 'server-off'
          ? s.serverOff
          : note === 'failed'
            ? s.failed
            : note === 'unsupported'
              ? s.unsupported
              : note === 'testSent'
                ? s.testSent
                : note === 'testNone'
                  ? s.testNone
                  : null;

  return (
    <View style={[styles.card, { backgroundColor: theme.surface }]} testID={`reminders-card-${place}`}>
      <Text style={[styles.title, { color: theme.text }]}>
        {support === 'needs-install' ? s.installTitle : `🔔 ${s.title}`}
      </Text>

      {support === 'needs-install' ? (
        <Text style={[styles.body, { color: theme.textMuted }]}>{s.iosSteps}</Text>
      ) : support === 'unsupported' ? (
        <Text style={[styles.body, { color: theme.textMuted }]}>{s.unsupported}</Text>
      ) : (
        <>
          <Text style={[styles.body, { color: theme.textMuted }]}>{on ? s.on : s.body}</Text>
          {message && message !== s.on ? (
            <Text style={[styles.note, { color: note === 'testSent' ? theme.text : theme.danger }]} testID="reminders-note">
              {message}
            </Text>
          ) : null}
          <View style={styles.actions}>
            {on ? (
              <>
                <Button title={s.test} size="small" onPress={() => void test()} loading={busy} />
                <Button title={s.turnOff} size="small" variant="secondary" onPress={() => void turnOff()} disabled={busy} />
              </>
            ) : (
              <Button title={s.turnOn} size="small" onPress={() => void turnOn()} loading={busy} testID="reminders-turn-on" />
            )}
          </View>
        </>
      )}

      {installable && !isStandalone() ? (
        <View style={styles.install}>
          <Text style={[styles.body, { color: theme.textMuted }]}>{s.installBody}</Text>
          <View style={styles.actions}>
            <Button title={s.install} size="small" variant="secondary" onPress={() => void offerInstall()} />
          </View>
        </View>
      ) : null}

      {place === 'settings' && support === 'supported' ? (
        <Text style={[styles.foot, { color: theme.textMuted }]}>{s.soundNote}</Text>
      ) : null}

      {place === 'today' ? (
        <View style={styles.later}>
          <Button title={s.later} size="small" variant="ghost" onPress={hide} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: 20,
    gap: spacing.sm,
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 17,
  },
  body: {
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
  },
  note: {
    fontFamily: fonts.regular,
    fontSize: 13,
    lineHeight: 18,
  },
  foot: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 17,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  install: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  later: {
    alignItems: 'flex-end',
  },
});
