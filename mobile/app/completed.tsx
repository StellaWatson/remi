import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { EmptyState } from '@/src/components/EmptyState';
import { Remi } from '@/src/components/Remi';
import { TaskRow } from '@/src/components/TaskRow';
import { Group, ListHeader } from '@/src/components/ui/Ant';
import { Screen } from '@/src/components/ui/Screen';
import { fonts, radius, spacing, useTheme } from '@/src/theme';
import { useTaskListActions } from '@/src/tasks/useTaskListActions';
import { useTasks } from '@/src/tasks/useTasks';

/** All completed tasks (opened from the Progress tab). Tap a circle to reopen one. */
export default function CompletedScreen() {
  const theme = useTheme();
  const { tasks, buckets, isLoading, isRefreshing, refetch, now, timezone } = useTasks();
  const { toggle, open } = useTaskListActions();
  const count = buckets.done.length;

  return (
    <Screen edges={['left', 'right', 'bottom']}>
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
        {isLoading && tasks.length === 0 ? (
          <ActivityIndicator color={theme.primaryText} style={styles.loader} />
        ) : count === 0 ? (
          <EmptyState
            title="Nothing completed yet"
            message="Completed reminders land here, so you can reopen one if you need it."
            pose="hello"
          />
        ) : (
          <>
            <View style={[styles.stats, { backgroundColor: theme.surface }]}>
              <View style={styles.statsRemi}>
                <Remi pose="empty" size={78} accessibilityLabel={null} />
              </View>
              <View style={styles.statsText}>
                <Text style={[styles.statsCaption, { color: theme.textMuted }]}>Completed</Text>
                <Text style={[styles.statsValue, { color: theme.text }]}>{count}</Text>
                <Text style={[styles.statsCaption, { color: theme.textMuted }]}>
                  Nice work. Tap a circle to reopen a task.
                </Text>
              </View>
            </View>
            <ListHeader>Recently completed</ListHeader>
            <Group>
              {buckets.done.map((task) => (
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
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingTop: spacing.md,
    paddingBottom: spacing.xxl,
  },
  loader: {
    marginTop: spacing.xxl,
  },
  stats: {
    marginHorizontal: spacing.md,
    height: 112,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingLeft: spacing.sm,
    paddingRight: spacing.lg,
    overflow: 'hidden',
  },
  statsRemi: {
    alignSelf: 'flex-end',
    marginBottom: -6,
  },
  statsText: {
    flex: 1,
    gap: 2,
  },
  statsCaption: {
    fontSize: 13,
    fontFamily: fonts.regular,
  },
  statsValue: {
    fontSize: 30,
    fontFamily: fonts.bold,
    lineHeight: 36,
  },
});
