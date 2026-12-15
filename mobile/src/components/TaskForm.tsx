import DateTimePicker, {
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Modal } from '@ant-design/react-native';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ApiError } from '@/src/api/client';
import { Group, ListHeader, Row, SwitchRow } from '@/src/components/ui/Ant';
import { Button } from '@/src/components/ui/Button';
import { TextField } from '@/src/components/ui/TextField';
import { fonts, radius, spacing, useTheme } from '@/src/theme';
import {
  combineDateAndTime,
  defaultDueTime,
  formatClock,
  formatDay,
} from '@/src/utils/dates';
import { deviceTimezone, validateTitle } from '@/src/utils/validation';

export type TaskFormValues = {
  title: string;
  notes: string | null;
  due_at: string | null;
};

type Props = {
  initial?: {
    title?: string;
    notes?: string | null;
    dueAtUtc?: string | null;
  };
  submitLabel: string;
  onSubmit: (values: TaskFormValues) => Promise<void>;
  onDelete?: () => Promise<void>;
  footerNote?: string;
};

function initialDue(initial?: Props['initial']): { enabled: boolean; date: Date; time: Date } {
  if (initial?.dueAtUtc) {
    const parsed = new Date(initial.dueAtUtc);
    if (!Number.isNaN(parsed.getTime())) {
      return { enabled: true, date: parsed, time: parsed };
    }
  }
  const fallback = defaultDueTime();
  return { enabled: false, date: fallback, time: fallback };
}

function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    return error.detail;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Could not save the task. Try again.';
}

export function TaskForm({ initial, submitLabel, onSubmit, onDelete, footerNote }: Props) {
  const theme = useTheme();
  const timezone = deviceTimezone();
  const due = initialDue(initial);

  const [title, setTitle] = useState(initial?.title ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [titleError, setTitleError] = useState<string | null>(null);
  const [dueEnabled, setDueEnabled] = useState(due.enabled);
  const [dueDate, setDueDate] = useState(due.date);
  const [dueTime, setDueTime] = useState(due.time);
  const [picker, setPicker] = useState<'date' | 'time' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePickerChange = (event: DateTimePickerEvent, value?: Date) => {
    if (Platform.OS === 'android') {
      setPicker(null);
    }
    if (event.type !== 'set' || !value) {
      return;
    }
    if (picker === 'date') {
      setDueDate(value);
    } else {
      setDueTime(value);
    }
  };

  const handleSubmit = async () => {
    const validationError = validateTitle(title);
    setTitleError(validationError);
    if (validationError) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        title: title.trim(),
        notes: notes.trim() ? notes.trim() : null,
        due_at: dueEnabled ? combineDateAndTime(dueDate, dueTime).toISOString() : null,
      });
    } catch (submitError) {
      setError(describeError(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDelete = () => {
    if (!onDelete) {
      return;
    }
    Modal.alert('Delete task', 'This task will be removed. You can’t undo this.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: { color: theme.danger },
        onPress: () => {
          void (async () => {
            setSubmitting(true);
            try {
              await onDelete();
            } catch (deleteError) {
              setError(describeError(deleteError));
              setSubmitting(false);
            }
          })();
        },
      },
    ]);
  };

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}
      style={{ backgroundColor: 'transparent' }}
    >
      <ListHeader>Details</ListHeader>
      <Group>
        <TextField
          label="Title"
          value={title}
          onChangeText={(value) => {
            setTitle(value);
            if (titleError) {
              setTitleError(null);
            }
          }}
          placeholder="Call mom"
          error={titleError}
          autoFocus={!initial}
          returnKeyType="next"
          maxLength={200}
        />
        <TextField
          label="Notes"
          value={notes}
          onChangeText={setNotes}
          placeholder="Anything Remi should mention?"
          multiline
        />
      </Group>

      <ListHeader>When</ListHeader>
      <Group>
        <SwitchRow
          label="Due date"
          description={`Shown in ${timezone}`}
          checked={dueEnabled}
          onChange={setDueEnabled}
        />
        {dueEnabled ? (
          <Row
            label="Date"
            value={formatDay(dueDate, timezone)}
            arrow
            onPress={() => setPicker(picker === 'date' ? null : 'date')}
          />
        ) : null}
        {dueEnabled ? (
          <Row
            label="Time"
            value={formatClock(dueTime)}
            arrow
            onPress={() => setPicker(picker === 'time' ? null : 'time')}
          />
        ) : null}
      </Group>

      {picker ? (
        <View style={[styles.pickerCard, { backgroundColor: theme.surface }]}>
          <DateTimePicker
            value={picker === 'date' ? dueDate : dueTime}
            mode={picker}
            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            onChange={handlePickerChange}
            themeVariant="dark"
          />
          {Platform.OS === 'ios' ? (
            <Button title="Done" variant="secondary" onPress={() => setPicker(null)} />
          ) : null}
        </View>
      ) : null}

      {error ? <Text style={[styles.error, { color: theme.danger }]}>{error}</Text> : null}

      <View style={styles.actions}>
        <Button
          title={submitLabel}
          onPress={() => void handleSubmit()}
          loading={submitting}
          accessibilityHint="Saves this task"
        />

        {footerNote ? (
          <Text style={[styles.footer, { color: theme.textMuted }]}>{footerNote}</Text>
        ) : null}

        {onDelete ? (
          <Button title="Delete task" variant="danger" onPress={confirmDelete} disabled={submitting} />
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingBottom: spacing.xxl,
  },
  pickerCard: {
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.md,
  },
  error: {
    fontSize: 14,
    fontFamily: fonts.regular,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
  },
  actions: {
    marginTop: spacing.xl,
    marginHorizontal: spacing.md,
    gap: spacing.md,
  },
  footer: {
    fontSize: 13,
    fontFamily: fonts.regular,
    textAlign: 'center',
  },
});
