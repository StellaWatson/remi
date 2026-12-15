import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { EmptyState } from '@/src/components/EmptyState';
import { TAB_BAR_HEIGHT } from '@/src/components/LiquidTabBar';
import { OfflineBanner } from '@/src/components/OfflineBanner';
import { TaskRow } from '@/src/components/TaskRow';
import { Group, ListHeader, NavBar } from '@/src/components/ui/Ant';
import { Screen } from '@/src/components/ui/Screen';
import { spacing, useTheme } from '@/src/theme';
import { useTaskListActions } from '@/src/tasks/useTaskListActions';
import { useTasks } from '@/src/tasks/useTasks';

export default function UpcomingScreen() {
  const theme = useTheme();
  const { tasks, buckets, upcomingGroups, isLoading, isRefreshing, refetch, now, timezone } = useTasks();
  const { toggle, open } = useTaskListActions();

  return (
    <Screen>
      <NavBar title="Upcoming" />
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

        {isLoading && tasks.length === 0 ? (
          <ActivityIndicator color={theme.primaryText} style={styles.loader} />
        ) : upcomingGroups.length === 0 ? (
          <EmptyState
            title="Nothing scheduled"
            message="Reminders with a future date show up here, grouped by day."
            pose="hello"
          />
        ) : (
          <>
            <ListHeader>{`${buckets.upcoming.length} scheduled`}</ListHeader>
            {upcomingGroups.map((group) => (
              <View key={group.key}>
                <ListHeader>{group.label}</ListHeader>
                <Group>
                  {group.tasks.map((task) => (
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
            ))}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingTop: spacing.sm,
    paddingBottom: TAB_BAR_HEIGHT + 24,
  },
  banner: {
    marginTop: spacing.xs,
  },
  loader: {
    marginTop: spacing.xxl,
  },
});
