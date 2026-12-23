import { Icon } from '@ant-design/react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { EmptyState } from '@/src/components/EmptyState';
import { BirthdayCard } from '@/src/components/BirthdayCard';
import { LanguageMenu } from '@/src/components/LanguageMenu';
import { MyBirthdayCard } from '@/src/components/MyBirthdayCard';
import { RemindersCard } from '@/src/components/RemindersCard';
import { TAB_BAR_HEIGHT } from '@/src/components/LiquidTabBar';
import { OfflineBanner } from '@/src/components/OfflineBanner';
import { Remi } from '@/src/components/Remi';
import { TaskRow } from '@/src/components/TaskRow';
import { VoicePickerSheet } from '@/src/components/VoicePickerSheet';
import { Group, ListHeader, NavBar } from '@/src/components/ui/Ant';
import { Button } from '@/src/components/ui/Button';
import { Screen } from '@/src/components/ui/Screen';
import { fonts, radius, spacing, useTheme } from '@/src/theme';
import { useTaskListActions } from '@/src/tasks/useTaskListActions';
import { useTasks } from '@/src/tasks/useTasks';
import { formatHeaderDate, formatTime } from '@/src/utils/dates';
import { fmt, plural, useLanguage, useStrings } from '@/src/i18n';
import { listeningReply } from '@/src/voice/replies';
import { preloadSpeech } from '@/src/voice/remiSpeaker';
import { useVoicePrefs } from '@/src/voice/voicePrefs';
import { useRemiOutfit } from '@/src/wardrobe/useRemiOutfit';

export default function TodayScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { tasks, buckets, isLoading, isRefreshing, error, refetch, now, timezone } = useTasks();
  const { toggle, open, actionError } = useTaskListActions();
  const { outfit } = useRemiOutfit();
  const s = useStrings();
  const language = useLanguage((state) => state.language);

  const dueToday = buckets.overdue.length + buckets.today.length + buckets.anytime.length;
  const isEmpty = dueToday === 0 && buckets.upcoming.length === 0;
  const firstUp = buckets.today.find((task) => task.due_at_utc);

  const sections = [
    { key: 'overdue', title: fmt(s.today.overdueHeader, { count: buckets.overdue.length }), tasks: buckets.overdue, tone: 'danger' as const },
    { key: 'today', title: fmt(s.today.todayHeader, { date: formatHeaderDate(now, timezone) }), tasks: buckets.today, tone: 'default' as const },
    { key: 'anytime', title: s.today.anytime, tasks: buckets.anytime, tone: 'default' as const },
    { key: 'upcoming', title: s.today.nextUp, tasks: buckets.upcoming.slice(0, 3), tone: 'default' as const },
  ];

  const [voicePicker, setVoicePicker] = useState(false);
  const voiceStyle = useVoicePrefs((state) => state.voiceStyle);
  const naturalVoice = useVoicePrefs((state) => state.naturalVoice);

  useEffect(() => {
    // Remi says this the moment you tap it, so fetch the natural recording early.
    preloadSpeech([listeningReply()]);
  }, [voiceStyle, naturalVoice, language]);

  return (
    <Screen>
      <VoicePickerSheet visible={voicePicker} onClose={() => setVoicePicker(false)} />
      <NavBar
        title={s.today.title}
        left={
          <View style={styles.navLeft}>
            <LanguageMenu />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={s.birthdays.open}
              onPress={() => router.push('/birthdays')}
              hitSlop={8}
              style={styles.iconButton}
              testID="birthdays-button"
            >
              <Ionicons name="gift-outline" size={22} color={theme.text} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={s.today.wardrobe}
              accessibilityHint={s.today.wardrobeHint}
              onPress={() => router.push('/wardrobe')}
              hitSlop={8}
              style={styles.iconButton}
              testID="wardrobe-button"
            >
              <Ionicons name="shirt-outline" size={22} color={theme.text} />
            </Pressable>
          </View>
        }
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={s.today.voiceButton}
            onPress={() => setVoicePicker(true)}
            hitSlop={8}
            style={styles.iconButton}
            testID="voice-picker-button"
          >
            <Icon name="sound" size={22} color={theme.text} />
          </Pressable>
        }
      />

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void refetch()}
            tintColor={theme.primaryText}
            colors={[theme.primary]}
          />
        }
      >
        <View style={styles.banner}>
          <OfflineBanner />
        </View>

        {actionError ? <Text style={[styles.error, { color: theme.danger }]}>{actionError}</Text> : null}

        <MyBirthdayCard />
        <RemindersCard place="today" />
        <BirthdayCard />

        {isLoading && tasks.length === 0 ? (
          <ActivityIndicator color={theme.primaryText} style={styles.loader} />
        ) : error && tasks.length === 0 ? (
          <EmptyState
            title={s.today.loadError}
            message={error.message}
            pose="sleeping"
            action={<Button title={s.common.tryAgain} variant="secondary" size="small" fullWidth={false} onPress={() => void refetch()} />}
          />
        ) : isEmpty ? (
          <EmptyState
            title={s.today.allClearTitle}
            message={s.today.allClearBody}
          />
        ) : (
          <>
            <View style={[styles.greeting, { backgroundColor: theme.surface }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={s.today.wardrobe}
                accessibilityHint={s.today.wardrobeHint}
                hitSlop={8}
                onPress={() => router.push('/wardrobe')}
                style={({ pressed }) => [styles.greetingRemi, { opacity: pressed ? 0.8 : 1 }]}
                testID="today-remi-wardrobe"
              >
                <Remi pose="hello" size={72} outfit={outfit} accessibilityLabel={null} />
                <View style={[styles.wardrobeBadge, { backgroundColor: theme.surfaceElevated, borderColor: theme.primaryBorder }]}>
                  <Ionicons name="shirt-outline" size={13} color={theme.primaryText} />
                </View>
              </Pressable>
              <View style={styles.greetingText}>
                <Text style={[styles.greetingTitle, { color: theme.text }]}>
                  {dueToday === 0 ? s.today.nothingDue : plural(s.today.thingsToday, dueToday, {}, language)}
                </Text>
                <Text style={[styles.greetingBody, { color: theme.textMuted }]}>
                  {firstUp?.due_at_utc
                    ? fmt(s.today.firstUp, { title: firstUp.title, time: formatTime(firstUp.due_at_utc, timezone) })
                    : s.today.tapRemi}
                </Text>
              </View>
            </View>

            {sections.map((section) =>
              section.tasks.length === 0 ? null : (
                <View key={section.key}>
                  <ListHeader tone={section.tone}>{section.title}</ListHeader>
                  <Group>
                    {section.tasks.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        timezone={timezone}
                        now={now}
                        onToggle={() => void toggle(task)}
                        onPress={() => open(task)}
                      />
                    ))}
                  </Group>
                </View>
              ),
            )}
          </>
        )}
      </ScrollView>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={s.today.addByTyping}
        onPress={() => router.push('/task/new')}
        style={({ pressed }) => [styles.fab, { backgroundColor: theme.primary, opacity: pressed ? 0.85 : 1 }]}
        testID="add-task"
      >
        <Icon name="plus" size={22} color={theme.onPrimary} />
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingTop: spacing.md,
    paddingBottom: TAB_BAR_HEIGHT + 40,
  },
  banner: {
    marginBottom: spacing.sm,
  },
  navLeft: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  iconButton: {
    width: 48,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  error: {
    fontSize: 13,
    fontFamily: fonts.regular,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  loader: {
    marginTop: spacing.xxl,
  },
  greeting: {
    marginHorizontal: spacing.md,
    height: 104,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingRight: spacing.lg,
    paddingLeft: spacing.sm,
    overflow: 'hidden',
  },
  greetingRemi: {
    alignSelf: 'flex-end',
    marginBottom: -8,
  },
  wardrobeBadge: {
    position: 'absolute',
    right: -4,
    bottom: 14,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  greetingText: {
    flex: 1,
    gap: 4,
  },
  greetingTitle: {
    fontSize: 17,
    fontFamily: fonts.bold,
  },
  greetingBody: {
    fontSize: 13,
    fontFamily: fonts.regular,
    lineHeight: 19,
  },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: TAB_BAR_HEIGHT + 12,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#1E260E',
    shadowOpacity: 0.5,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
});
