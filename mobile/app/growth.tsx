import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Remi } from '@/src/components/Remi';
import { Screen } from '@/src/components/ui/Screen';
import {
  buildGarden,
  GOOD_DAY_CARROTS,
  GOOD_DAYS_FOR_BONUS,
  LEVELS,
  MAX_DAILY_CARROTS,
  WEEKLY_BONUS,
} from '@/src/progress/progress';
import { fonts, radius, sage, spacing, useTheme } from '@/src/theme';
import { useTasks } from '@/src/tasks/useTasks';
import { outfitForLevel } from '@/src/wardrobe/catalog';

const RULES = [
  { amount: '+1', text: 'Finish at least one task you planned for today' },
  { amount: '+1', text: 'Finish half of today’s plan' },
  { amount: '+1', text: 'Finish everything you planned for today' },
  {
    amount: `+${WEEKLY_BONUS}`,
    text: `Golden carrot each week with ${GOOD_DAYS_FOR_BONUS} good days (${GOOD_DAY_CARROTS}+ carrots)`,
  },
];

/** Explains the carrot rules and the five levels, with the user's place marked. */
export default function GrowthScreen() {
  const theme = useTheme();
  const { tasks, now, timezone } = useTasks();
  const garden = useMemo(() => buildGarden(tasks, timezone, now), [tasks, timezone, now]);
  const currentLevel = garden.level.current.level;

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.intro, { color: theme.text }]}>
          Remi grows with steady days, not busy ones. A week with 40 tasks feeds Remi the same as a
          week with 10, as long as you keep your plan. You have {garden.total}{' '}
          {garden.total === 1 ? 'carrot' : 'carrots'}.
        </Text>

        <View style={[styles.card, { backgroundColor: theme.surfaceElevated }]}>
          <View style={styles.cardHeader}>
            <Text accessibilityRole="header" style={[styles.cardTitle, { color: theme.text }]}>
              Earning carrots
            </Text>
            <Text style={[styles.cap, { color: theme.textMuted }]}>up to {MAX_DAILY_CARROTS} a day</Text>
          </View>
          {RULES.map((rule) => (
            <View key={rule.text} style={styles.rule}>
              <Text style={styles.amount}>{rule.amount}</Text>
              <Text style={[styles.ruleText, { color: theme.text }]}>{rule.text}</Text>
            </View>
          ))}
          <Text style={[styles.footnote, { color: theme.textMuted, borderTopColor: '#DDE6BE' }]}>
            Tasks added and ticked off within 10 minutes don’t count, so tiny tasks can’t rush Remi.
          </Text>
        </View>

        {LEVELS.map((level) => {
          const current = level.level === currentLevel;
          const reached = level.level <= currentLevel;
          return (
            <View
              key={level.level}
              accessible
              accessibilityLabel={`Level ${level.level}, ${level.name}, ${level.carrots} carrots${current ? ', your level' : ''}`}
              style={[
                styles.stage,
                {
                  backgroundColor: reached ? theme.surfaceElevated : 'rgba(247,249,234,0.55)',
                  borderColor: current ? sage.bar : 'transparent',
                },
              ]}
            >
              <View style={styles.stageRemi}>
                <Remi
                  pose={level.level === 1 ? 'hello' : 'empty'}
                  outfit={outfitForLevel(level.level)}
                  size={48 + level.level * 4}
                  accessibilityLabel={null}
                />
              </View>
              <View style={styles.flex}>
                <Text style={[styles.stageEyebrow, { color: theme.textMuted }]}>
                  LEVEL {level.level} · {level.carrots} CARROTS · {level.typical.toUpperCase()}
                </Text>
                <Text style={[styles.stageName, { color: theme.text }]}>{level.name}</Text>
                <Text style={[styles.stageUnlock, { color: theme.textMuted }]}>{level.unlock}</Text>
              </View>
              {current ? <Text style={styles.you}>You</Text> : null}
            </View>
          );
        })}

        <View style={[styles.mood, { backgroundColor: sage.bar }]}>
          <Text style={[styles.moodTitle, { color: sage.bubble }]}>Remi’s mood follows your streak</Text>
          <Text style={[styles.moodText, { color: sage.bubble }]}>
            Keep a streak and Remi hops and cheers. Miss a day and Remi takes a nap. Come back and Remi
            wakes up happy. Carrots are never taken away.
          </Text>
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.xl,
    paddingBottom: spacing.xxl * 2,
    gap: spacing.md,
  },
  flex: {
    flex: 1,
  },
  intro: {
    fontSize: 16,
    lineHeight: 23,
    fontFamily: fonts.regular,
  },
  card: {
    borderRadius: 24,
    padding: 18,
    gap: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  cardTitle: {
    fontSize: 18,
    fontFamily: fonts.bold,
  },
  cap: {
    fontSize: 13,
    fontFamily: fonts.bold,
  },
  rule: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 30,
  },
  amount: {
    minWidth: 44,
    textAlign: 'center',
    fontSize: 15,
    fontFamily: fonts.bold,
    color: '#1F2A14',
    backgroundColor: '#FCE3CC',
    borderColor: '#EBB386',
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingVertical: 3,
    overflow: 'hidden',
  },
  ruleText: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    fontFamily: fonts.regular,
  },
  footnote: {
    marginTop: 2,
    paddingTop: 10,
    borderTopWidth: 1,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: fonts.regular,
  },
  stage: {
    borderRadius: 22,
    borderWidth: 2,
    padding: 10,
    paddingRight: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  stageRemi: {
    width: 78,
    height: 100,
    borderRadius: 16,
    backgroundColor: '#DDE6BE',
    alignItems: 'center',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  stageEyebrow: {
    fontSize: 11,
    lineHeight: 15,
    fontFamily: fonts.bold,
    letterSpacing: 0.3,
  },
  stageName: {
    fontSize: 18,
    fontFamily: fonts.bold,
  },
  stageUnlock: {
    fontSize: 14,
    lineHeight: 19,
    fontFamily: fonts.regular,
  },
  you: {
    fontSize: 12,
    fontFamily: fonts.bold,
    color: sage.bubble,
    backgroundColor: sage.bar,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  mood: {
    borderRadius: 24,
    padding: 18,
    gap: 6,
  },
  moodTitle: {
    fontSize: 17,
    fontFamily: fonts.bold,
  },
  moodText: {
    fontSize: 15,
    lineHeight: 21,
    fontFamily: fonts.regular,
  },
});
