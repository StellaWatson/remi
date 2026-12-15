import { useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { EmptyState } from '@/src/components/EmptyState';
import { OfflineBanner } from '@/src/components/OfflineBanner';
import { TaskForm, type TaskFormValues } from '@/src/components/TaskForm';
import { AppText } from '@/src/components/ui/AppText';
import { spacing, useTheme } from '@/src/theme';
import { deleteTask, updateTask } from '@/src/tasks/actions';
import { useTasks } from '@/src/tasks/useTasks';
import { SageBackground } from '@/src/components/SageBackground';

export default function EditTaskScreen() {
  const theme = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const taskId = Array.isArray(params.id) ? params.id[0] : params.id;
  const { tasks, isLoading } = useTasks();
  const task = taskId ? tasks.find((item) => item.id === taskId) : undefined;

  if (!task) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <SageBackground />
        {isLoading ? (
          <ActivityIndicator color={theme.primary} style={styles.loader} />
        ) : (
          <View style={styles.notFound}>
            <EmptyState
              title="Task not found"
              message="It may have been deleted on another device. Pull to refresh the list."
            />
            <AppText variant="caption" tone="muted" onPress={() => router.back()}>
              Go back
            </AppText>
          </View>
        )}
      </View>
    );
  }

  const handleSubmit = async (values: TaskFormValues) => {
    await updateTask(task, values);
    router.back();
  };

  const handleDelete = async () => {
    await deleteTask(task);
    router.back();
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SageBackground />
      <View style={styles.banner}>
        <OfflineBanner />
      </View>
      <TaskForm
        initial={{
          title: task.title,
          notes: task.notes,
          dueAtUtc: task.due_at_utc,
        }}
        submitLabel="Save changes"
        onSubmit={handleSubmit}
        onDelete={handleDelete}
        footerNote={
          task.pendingSync
            ? 'This task exists only on this device until it syncs.'
            : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  banner: {
    paddingTop: spacing.md,
  },
  loader: {
    marginTop: spacing.xxl,
  },
  notFound: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
});
