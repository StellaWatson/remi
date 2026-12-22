import { Icon } from '@ant-design/react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/src/components/ui/Button';
import { fonts, radius, sage, spacing, useTheme } from '@/src/theme';
import { dayKey, formatTime } from '@/src/utils/dates';
import {
  activeItems,
  canMove,
  DURATION_STEP,
  MAX_MINUTES,
  MIN_MINUTES,
  planDayLabel,
  totalMinutes,
  type DayPlanDraft,
  type PlanItem,
} from '@/src/voice/dayPlan';
import { fmt, plural, useStrings, type Strings } from '@/src/i18n';
import { formatDuration } from '@/src/voice/formatDuration';

function categoryLabel(category: string, s: Strings): string {
  return s.categories[category as keyof Strings['categories']] ?? category;
}

type Props = {
  plan: DayPlanDraft;
  timeZone: string;
  saving: boolean;
  speaking: boolean;
  muted: boolean;
  onAdjust: (key: string, delta: number) => void;
  onMove: (key: string, direction: -1 | 1) => void;
  onToggle: (key: string) => void;
  onReadout: () => void;
  onToggleMute: () => void;
  onCancel: () => void;
  onSave: () => void;
};

/**
 * Remi's proposed day plan, reviewed before anything is saved: blocks grouped
 * by energy phase, with quick duration, order and skip controls.
 */
export function DayPlanCard({
  plan,
  timeZone,
  saving,
  speaking,
  muted,
  onAdjust,
  onMove,
  onToggle,
  onReadout,
  onToggleMute,
  onCancel,
  onSave,
}: Props) {
  const theme = useTheme();
  const s = useStrings();
  const t = s.plan;
  const active = activeItems(plan);
  const first = active[0] ?? plan.items[0];
  const last = active.reduce<PlanItem | null>((a, b) => (!a || b.endAt > a.endAt ? b : a), null);
  const firstDay = first ? dayKey(first.startAt, timeZone) : '';
  const dayLabel = first ? planDayLabel(first.startAt, timeZone) : '';
  // Non-breaking spaces keep "9:00 AM" together when the line wraps.
  const time = (iso: string) => formatTime(iso, timeZone).replace(/\s/g, '\u00A0');
  const range = first && last ? `${time(first.startAt)} – ${time(last.endAt)}` : '';
  const count = plural(t.tasks, active.length);
  const total = formatDuration(totalMinutes(plan));

  return (
    <View
      style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
      testID="day-plan-card"
    >
      <View style={styles.header}>
        <View style={styles.flex}>
          <Text style={[styles.label, { color: theme.textSubtle }]}>{t.proposed}</Text>
          <Text style={[styles.heading, { color: theme.text }]} testID="plan-day">
            {dayLabel}
          </Text>
          <Text style={[styles.meta, { color: theme.textMuted }]} testID="plan-summary">
            {[count, total, range].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <View style={styles.speechControls}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={speaking ? t.stopReading : t.readAloud}
            onPress={onReadout}
            disabled={saving}
            style={[styles.readButton, { backgroundColor: sage.bar }]}
            testID="plan-readout"
          >
            <Icon name={speaking ? 'pause-circle' : 'sound'} size={16} color={sage.bubble} />
            <Text style={styles.readText}>{speaking ? t.stop : t.read}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel={t.autoRead}
            accessibilityState={{ checked: !muted }}
            onPress={onToggleMute}
            hitSlop={4}
            style={[styles.iconButton, { borderColor: theme.border }]}
            testID="plan-mute"
          >
            <Icon name={muted ? 'audio-muted' : 'audio'} size={18} color={theme.textMuted} />
          </Pressable>
        </View>
      </View>

      {plan.assumptions.length > 0 ? (
        <View style={[styles.assumptions, { backgroundColor: theme.surfaceMuted }]} testID="plan-assumptions">
          {plan.assumptions.map((text) => (
            <View key={text} style={styles.assumptionRow}>
              <Icon name="bulb" size={14} color={theme.primaryText} />
              <Text style={[styles.assumptionText, { color: theme.textMuted }]}>{text}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {plan.items.map((item, index) => {
        const previous = plan.items[index - 1];
        const showPhase = !item.skipped && (!previous || previous.skipped || previous.phaseLabel !== item.phaseLabel);
        const otherDay = !item.skipped && dayKey(item.startAt, timeZone) !== firstDay;
        return (
          <View key={item.key}>
            {showPhase ? (
              <Text style={[styles.phase, { color: theme.primaryText }]} testID="plan-phase">
                {item.phaseLabel}
              </Text>
            ) : null}
            <PlanRow
              item={item}
              timeZone={timeZone}
              dayPrefix={otherDay ? planDayLabel(item.startAt, timeZone) : null}
              disabled={saving}
              canMoveUp={canMove(plan, item.key, -1)}
              canMoveDown={canMove(plan, item.key, 1)}
              onAdjust={onAdjust}
              onMove={onMove}
              onToggle={onToggle}
            />
          </View>
        );
      })}

      <View style={styles.actions}>
        <View style={styles.flex}>
          <Button title={t.cancel} variant="secondary" onPress={onCancel} disabled={saving} />
        </View>
        <View style={styles.flex}>
          <Button
            title={active.length > 1 ? fmt(t.saveCount, { count: active.length }) : t.save}
            onPress={onSave}
            loading={saving}
            disabled={active.length === 0}
          />
        </View>
      </View>
    </View>
  );
}

type RowProps = {
  item: PlanItem;
  timeZone: string;
  dayPrefix: string | null;
  disabled: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onAdjust: (key: string, delta: number) => void;
  onMove: (key: string, direction: -1 | 1) => void;
  onToggle: (key: string) => void;
};

function PlanRow({
  item,
  timeZone,
  dayPrefix,
  disabled,
  canMoveUp,
  canMoveDown,
  onAdjust,
  onMove,
  onToggle,
}: RowProps) {
  const theme = useTheme();
  const s = useStrings();
  const t = s.plan;
  const duration = formatDuration(item.minutes) ?? '';
  const loadStyle =
    item.load === 'high'
      ? { backgroundColor: sage.bar, color: sage.bubble }
      : item.load === 'medium'
        ? { backgroundColor: theme.primarySoft, color: theme.primaryText }
        : { backgroundColor: theme.surfaceMuted, color: theme.textMuted };

  return (
    <View
      style={[styles.row, { borderTopColor: theme.border }, item.skipped && styles.rowSkipped]}
      testID="plan-block"
    >
      <View style={styles.rowTop}>
        <View style={styles.timeCol}>
          {item.skipped ? (
            <Text style={[styles.time, { color: theme.textSubtle }]}>{t.skipped}</Text>
          ) : (
            <>
              {dayPrefix ? <Text style={[styles.timeDay, { color: theme.textSubtle }]}>{dayPrefix}</Text> : null}
              <Text style={[styles.time, { color: theme.text }]} testID="plan-start">
                {formatTime(item.startAt, timeZone)}
              </Text>
              <Text style={[styles.timeEnd, { color: theme.textSubtle }]}>{formatTime(item.endAt, timeZone)}</Text>
            </>
          )}
        </View>
        <View style={styles.flex}>
          <Text
            style={[styles.title, { color: theme.text }, item.skipped && styles.titleSkipped]}
            numberOfLines={2}
            testID="plan-title"
          >
            {item.title}
          </Text>
          <View style={styles.badges}>
            <Text style={[styles.badge, loadStyle]}>{t[item.load]}</Text>
            {item.category ? (
              <Text style={[styles.badge, styles.badgeOutline, { color: theme.primaryText, borderColor: theme.border }]}>
                {categoryLabel(item.category, s)}
              </Text>
            ) : null}
            {item.fixed ? (
              <Text style={[styles.badge, styles.badgeOutline, { color: theme.textMuted, borderColor: theme.border }]}>
                {t.yourTime}
              </Text>
            ) : null}
          </View>
          <Text style={[styles.duration, { color: theme.textMuted }]} testID="plan-duration">
            {duration}
            {item.estimated ? (
              <Text style={{ color: theme.event }} testID="plan-estimated">
                {`  · ${t.estimated}`}
              </Text>
            ) : null}
          </Text>
          {!item.skipped ? (
            <Text style={[styles.reason, { color: theme.textSubtle }]}>{item.reason}</Text>
          ) : null}
        </View>
      </View>

      <View style={styles.controls}>
        {item.skipped ? (
          <ControlButton
            icon="undo"
            label={fmt(t.addBackLabel, { title: item.title })}
            text={t.addBack}
            onPress={() => onToggle(item.key)}
            disabled={disabled}
            testID="plan-restore"
          />
        ) : (
          <>
            <ControlButton
              icon="minus"
              label={fmt(t.shorten, { title: item.title, minutes: DURATION_STEP })}
              onPress={() => onAdjust(item.key, -DURATION_STEP)}
              disabled={disabled || item.minutes <= MIN_MINUTES}
              testID="plan-shorter"
            />
            <ControlButton
              icon="plus"
              label={fmt(t.lengthen, { title: item.title, minutes: DURATION_STEP })}
              onPress={() => onAdjust(item.key, DURATION_STEP)}
              disabled={disabled || item.minutes >= MAX_MINUTES}
              testID="plan-longer"
            />
            <View style={styles.flex} />
            <ControlButton
              icon="up"
              label={fmt(t.earlier, { title: item.title })}
              onPress={() => onMove(item.key, -1)}
              disabled={disabled || !canMoveUp}
              testID="plan-up"
            />
            <ControlButton
              icon="down"
              label={fmt(t.later, { title: item.title })}
              onPress={() => onMove(item.key, 1)}
              disabled={disabled || !canMoveDown}
              testID="plan-down"
            />
            <ControlButton
              icon="delete"
              label={fmt(t.removeLabel, { title: item.title })}
              onPress={() => onToggle(item.key)}
              disabled={disabled}
              testID="plan-skip"
            />
          </>
        )}
      </View>
    </View>
  );
}

function ControlButton({
  icon,
  label,
  text,
  onPress,
  disabled,
  testID,
}: {
  icon: 'minus' | 'plus' | 'up' | 'down' | 'delete' | 'undo';
  label: string;
  text?: string;
  onPress: () => void;
  disabled: boolean;
  testID: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      style={({ pressed }) => [
        styles.control,
        text ? styles.controlWide : null,
        { borderColor: theme.border, backgroundColor: theme.surfaceElevated, opacity: disabled ? 0.35 : pressed ? 0.6 : 1 },
      ]}
      testID={testID}
    >
      <Icon name={icon} size={16} color={theme.textMuted} />
      {text ? <Text style={[styles.controlText, { color: theme.textMuted }]}>{text}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: 'stretch',
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  label: {
    fontSize: 12,
    fontFamily: fonts.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  heading: {
    fontSize: 22,
    fontFamily: fonts.bold,
    marginTop: 2,
  },
  meta: {
    fontSize: 13,
    fontFamily: fonts.regular,
    marginTop: 2,
  },
  speechControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  readButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 999,
  },
  readText: {
    color: sage.bubble,
    fontSize: 13,
    fontFamily: fonts.bold,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assumptions: {
    borderRadius: radius.md,
    padding: spacing.sm,
    gap: 4,
  },
  assumptionRow: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'flex-start',
  },
  assumptionText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: fonts.regular,
  },
  phase: {
    fontSize: 12,
    fontFamily: fonts.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: spacing.sm,
  },
  row: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
    paddingBottom: 4,
    gap: 6,
  },
  rowSkipped: {
    opacity: 0.55,
  },
  rowTop: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  timeCol: {
    width: 70,
  },
  timeDay: {
    fontSize: 11,
    fontFamily: fonts.bold,
  },
  time: {
    fontSize: 15,
    fontFamily: fonts.bold,
  },
  timeEnd: {
    fontSize: 12,
    fontFamily: fonts.regular,
  },
  title: {
    fontSize: 16,
    fontFamily: fonts.bold,
  },
  titleSkipped: {
    textDecorationLine: 'line-through',
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 4,
  },
  badge: {
    fontSize: 11,
    fontFamily: fonts.bold,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: 'hidden',
  },
  badgeOutline: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  duration: {
    fontSize: 13,
    fontFamily: fonts.bold,
    marginTop: 4,
  },
  reason: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: fonts.light,
    marginTop: 2,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  control: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlWide: {
    width: undefined,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 14,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  controlText: {
    fontSize: 13,
    fontFamily: fonts.bold,
  },
});
