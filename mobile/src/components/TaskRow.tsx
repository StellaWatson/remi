import { Icon } from '@ant-design/react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Tag } from '@/src/components/ui/Ant';
import { fmt, type Strings, useStrings } from '@/src/i18n';
import { fonts, spacing, useTheme } from '@/src/theme';
import type { LocalTask } from '@/src/tasks/localTasks';
import { formatDue, isTaskOverdue } from '@/src/utils/dates';

type Props = {
  task: LocalTask;
  timezone: string;
  now: Date;
  onToggle: () => void;
  onPress: () => void;
};

function repeatLabel(rule: string | null, s: Strings['task']): string | null {
  if (!rule) return null;
  if (rule.includes('FREQ=DAILY')) return rule.includes('BYDAY=MO,TU,WE,TH,FR') ? s.weekdays : s.daily;
  if (rule.includes('FREQ=WEEKLY')) return s.weekly;
  if (rule.includes('FREQ=MONTHLY')) return s.monthly;
  if (rule.includes('FREQ=YEARLY')) return s.yearly;
  return s.repeats;
}

/** Ant Design list item for a task: round checkbox, title, due time, status tag. Use inside `Group`. */
export function TaskRow({ task, timezone, now, onToggle, onPress }: Props) {
  const theme = useTheme();
  const s = useStrings();
  const done = task.status === 'done';
  const overdue = !done && isTaskOverdue(task, now);
  const meta = task.due_at_utc ? formatDue(task.due_at_utc, timezone, now) : s.common.noDate;
  const repeat = repeatLabel(task.repeat_rule, s.task);

  return (
    <View style={[styles.row, { backgroundColor: theme.surface }]}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={fmt(done ? s.task.markNotDone : s.task.markDone, { title: task.title })}
        onPress={onToggle}
        style={styles.checkTarget}
      >
        <View
          style={[
            styles.checkbox,
            {
              borderColor: done ? theme.primary : overdue ? theme.danger : theme.textSubtle,
              backgroundColor: done ? theme.primary : 'transparent',
            },
          ]}
        >
          {done ? <Icon name="check" size={12} color={theme.onPrimary} /> : null}
        </View>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={fmt(s.task.edit, { title: task.title, meta })}
        onPress={onPress}
        style={({ pressed }) => [styles.content, pressed && { opacity: 0.7 }]}
      >
        <View style={styles.text}>
          <Text
            numberOfLines={2}
            style={[
              styles.title,
              { color: done ? theme.textSubtle : theme.text },
              done && styles.doneTitle,
            ]}
          >
            {task.title}
          </Text>
          <Text style={[styles.meta, { color: overdue ? theme.danger : theme.textMuted }]}>{meta}</Text>
        </View>
        <View style={styles.tags}>
          {task.pendingSync ? <Tag tone="primary">{s.common.notSynced}</Tag> : null}
          {overdue ? <Tag tone="danger">{s.common.overdue}</Tag> : repeat ? <Tag tone="primary">{repeat}</Tag> : null}
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 6,
    paddingRight: spacing.lg,
  },
  checkTarget: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  text: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 17,
    fontFamily: fonts.bold,
    lineHeight: 23,
  },
  doneTitle: {
    textDecorationLine: 'line-through',
  },
  meta: {
    fontSize: 13,
    fontFamily: fonts.bold,
  },
  tags: {
    alignItems: 'flex-end',
    gap: 4,
  },
});
