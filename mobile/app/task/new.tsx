import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { OfflineBanner } from '@/src/components/OfflineBanner';
import { TaskForm, type TaskFormValues } from '@/src/components/TaskForm';
import { useIsOnline } from '@/src/offline/network';
import { spacing, useTheme } from '@/src/theme';
import { createTask } from '@/src/tasks/actions';
import { SageBackground } from '@/src/components/SageBackground';

export default function NewTaskScreen() {
  const theme = useTheme();
  const router = useRouter();
  const isOnline = useIsOnline();
  // Prefilled when coming from Remi's confirmation card ("Edit").
  const params = useLocalSearchParams<{ title?: string; due?: string; notes?: string }>();
  const fromVoice = Boolean(params.title);

  const handleSubmit = async (values: TaskFormValues) => {
    await createTask({ ...values, source: fromVoice ? 'voice' : 'text' });
    router.back();
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SageBackground />
      <View style={styles.banner}>
        <OfflineBanner />
      </View>
      <TaskForm
        initial={
          fromVoice
            ? { title: params.title, notes: params.notes || null, dueAtUtc: params.due || null }
            : undefined
        }
        submitLabel="Add task"
        onSubmit={handleSubmit}
        footerNote={
          isOnline
            ? undefined
            : 'Saved offline on this device — it will sync when you’re back online.'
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
});
