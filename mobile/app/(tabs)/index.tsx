import { Icon } from '@ant-design/react-native';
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
import { LISTENING_REPLY } from '@/src/voice/replies';
import { preloadSpeech } from '@/src/voice/remiSpeaker';
import { useVoicePrefs } from '@/src/voice/voicePrefs';

export default function TodayScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { tasks, buckets, isLoading, isRefreshing, error, refetch, now, timezone } = useTasks();
  const { toggle, open, actionError } = useTaskListActions();

  const dueToday = buckets.overdue.length + buckets.today.length + buckets.anytime.length;
  const isEmpty = dueToday === 0 && buckets.upcoming.length === 0;
  const firstUp = buckets.today.find((task) => task.due_at_utc);

  const sections = [
    { key: 'overdue', title: `Overdue · ${buckets.overdue.length}`, tasks: buckets.overdue, tone: 'danger' as const },
    { key: 'today', title: `Today · ${formatHeaderDate(now, timezone)}`, tasks: buckets.today, tone: 'default' as const },
    { key: 'anytime', title: 'Anytime', tasks: buckets.anytime, tone: 'default' as const },
    { key: 'upcoming', title: 'Next up', tasks: buckets.upcoming.slice(0, 3), tone: 'default' as const },
  ];

  const [voicePicker, setVoicePicker] = useState(false);
  const voiceStyle = useVoicePrefs((state) => state.voiceStyle);
  const naturalVoice = useVoicePrefs((state) => state.naturalVoice);

  useEffect(() => {
    // Remi says this the moment you tap it, so fetch the natural recording early.
    preloadSpeech([LISTENING_REPLY]);
  }, [voiceStyle, naturalVoice]);

  return (
    <Screen>
      <VoicePickerSheet visible={voicePicker} onClose={() => setVoicePicker(false)} />
      <NavBar
        title="Today"
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose Remi’s voice"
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

        {isLoading && tasks.length === 0 ? (
          <ActivityIndicator color={theme.primaryText} style={styles.loader} />
        ) : error && tasks.length === 0 ? (
          <EmptyState
            title="Couldn’t load your tasks"
            message={error.message}
            pose="sleeping"
            action={<Button title="Try again" variant="secondary" size="small" fullWidth={false} onPress={() => void refetch()} />}
          />
        ) : isEmpty ? (
          <EmptyState
            title="All clear"
            message="Nothing due today. Tap Remi below, or the + button to type one."
          />
        ) : (
          <>
            <View style={[styles.greeting, { backgroundColor: theme.surface }]}>
              <View style={styles.greetingRemi}>
                <Remi pose="hello" size={72} accessibilityLabel={null} />
              </View>
              <View style={styles.greetingText}>
                <Text style={[styles.greetingTitle, { color: theme.text }]}>
                  {dueToday === 0 ? 'Nothing due today' : `${dueToday} thing${dueToday === 1 ? '' : 's'} today`}
                </Text>
                <Text style={[styles.greetingBody, { color: theme.textMuted }]}>
                  {firstUp?.due_at_utc
                    ? `First up: ${firstUp.title} at ${formatTime(firstUp.due_at_utc, timezone)}.`
                    : 'Tap Remi below to add a reminder by voice.'}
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
        accessibilityLabel="Add reminder by typing"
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
