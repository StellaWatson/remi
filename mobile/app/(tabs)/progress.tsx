import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { TAB_BAR_HEIGHT } from '@/src/components/LiquidTabBar';
import { Remi, type RemiPose } from '@/src/components/Remi';
import { Screen } from '@/src/components/ui/Screen';
import {
  buildGarden,
  buildPeriodStats,
  MAX_DAILY_CARROTS,
  periodWord,
  type Period,
  type Range,
} from '@/src/progress/progress';
import { fonts, radius, sage, spacing, useTheme } from '@/src/theme';
import { useTasks } from '@/src/tasks/useTasks';
import { useRemiOutfit } from '@/src/wardrobe/useRemiOutfit';

const PERIODS: { id: Period; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
];

// Category bar colours: distinct in lightness, not only hue.
const CATEGORY_COLORS = ['#2F3A1C', '#5E7620', '#2F7C78', '#B07A12', '#B4532F'];
const CARROT = '#E07A22';
const CHART_HEIGHT = 118;
const CHART_TITLES: Record<Period, string> = {
  day: 'Finished by hour',
  week: 'Finished vs planned',
  month: 'Finished by week',
  year: 'Finished by month',
};

function keyToDate(key: string): Date {
  return new Date(`${key}T12:00:00Z`);
}

function formatRange(period: Period, range: Range): string {
  const fmt = (key: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options }).format(keyToDate(key));
  switch (period) {
    case 'day':
      return fmt(range.start, { weekday: 'short', month: 'short', day: 'numeric' });
    case 'week': {
      const sameMonth = range.start.slice(0, 7) === range.end.slice(0, 7);
      const end = sameMonth ? fmt(range.end, { day: 'numeric' }) : fmt(range.end, { month: 'short', day: 'numeric' });
      return `${fmt(range.start, { month: 'short', day: 'numeric' })} – ${end}`;
    }
    case 'month':
      return fmt(range.start, { month: 'long' });
    case 'year':
      return range.start.slice(0, 4);
  }
}

/**
 * Progress tab: Remi's garden. Finished tasks earn carrots (max 3 a day) that
 * grow Remi through five levels, plus Day / Week / Month / Year stats.
 * Everything is computed from the cached task list, so it works offline.
 */
export default function ProgressScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { tasks, isRefreshing, refetch, now, timezone } = useTasks();
  const [period, setPeriod] = useState<Period>('week');

  const garden = useMemo(() => buildGarden(tasks, timezone, now), [tasks, timezone, now]);
  const stats = useMemo(
    () => buildPeriodStats(tasks, period, timezone, now, garden),
    [tasks, period, timezone, now, garden],
  );

  const { current, next, fraction, total } = garden.level;
  const { outfit } = useRemiOutfit();
  const pose: RemiPose = garden.sleepy ? 'sleeping' : current.level === 1 ? 'hello' : 'empty';
  const maxBar = Math.max(1, ...stats.bars.map((bar) => Math.max(bar.planned, bar.done)));
  const maxCategory = Math.max(1, ...stats.categories.map((category) => category.count));
  const word = periodWord(period);

  const tiles = [
    {
      label: 'Done',
      value: String(stats.completed),
      sub: stats.planned ? `${stats.plannedDone} of ${stats.planned} planned` : 'nothing planned',
    },
    {
      label: 'On time',
      value: stats.onTimeRate === null ? '—' : `${Math.round(stats.onTimeRate * 100)}%`,
      sub: stats.timedDone ? `${stats.onTime} of ${stats.timedDone}` : 'no due times yet',
    },
    {
      label: 'Streak',
      value: `${garden.streak} ${garden.streak === 1 ? 'day' : 'days'}`,
      sub: `best ${garden.bestStreak}`,
    },
    { label: 'Carrots', value: `+${stats.carrots}`, sub: `max ${MAX_DAILY_CARROTS} a day` },
  ];

  return (
    <Screen>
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
        <View style={styles.header}>
          <View>
            <Text style={[styles.eyebrow, { color: sage.bar }]}>REMI’S GARDEN</Text>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
              Progress
            </Text>
          </View>
          <Text style={[styles.range, { color: sage.bar }]} testID="progress-range">
            {formatRange(period, stats.range)}
          </Text>
        </View>

        <View accessibilityRole="tablist" style={styles.segments}>
          {PERIODS.map((item) => {
            const selected = item.id === period;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => setPeriod(item.id)}
                style={[styles.segment, selected && { backgroundColor: sage.bar }]}
                testID={`period-${item.id}`}
              >
                <Text style={[styles.segmentText, { color: selected ? sage.bubble : theme.text }]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remi is level ${current.level}, ${current.name}. ${total} carrots. Shows how Remi grows.`}
          onPress={() => router.push('/growth')}
          style={({ pressed }) => [styles.levelCard, { backgroundColor: theme.surfaceElevated, opacity: pressed ? 0.85 : 1 }]}
          testID="level-card"
        >
          <View style={styles.ground} />
          <View style={styles.levelRemi}>
            <Remi pose={pose} outfit={outfit} size={104} accessibilityLabel={null} />
          </View>
          <View style={styles.levelText}>
            <Text style={[styles.levelEyebrow, { color: theme.textMuted }]}>
              LEVEL {current.level} OF 5
            </Text>
            <Text style={[styles.levelName, { color: theme.text }]}>{current.name}</Text>
            <View
              accessibilityRole="progressbar"
              accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100) }}
              style={[styles.track, { backgroundColor: theme.primaryBorder }]}
            >
              <View style={[styles.fill, { width: `${Math.round(fraction * 100)}%` }]} />
            </View>
            <Text style={[styles.levelSub, { color: theme.textMuted }]}>
              {next ? (
                <>
                  <Text style={styles.strong}>
                    {total} / {next.carrots}
                  </Text>{' '}
                  carrots to <Text style={styles.strong}>{next.name}</Text>
                </>
              ) : (
                `Top level: ${total} carrots`
              )}
            </Text>
            {garden.sleepy ? (
              <Text style={[styles.levelSub, { color: theme.textMuted }]}>
                Remi is napping. Finish a planned task to wake Remi up.
              </Text>
            ) : null}
            <Text style={[styles.pill, { color: sage.bar, borderColor: theme.primaryBorder }]}>
              +{stats.carrots} {stats.carrots === 1 ? 'carrot' : 'carrots'} {word}
            </Text>
          </View>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Remi’s wardrobe. Try on outfits for Remi."
          onPress={() => router.push('/wardrobe')}
          style={({ pressed }) => [styles.wardrobeRow, { backgroundColor: theme.surface, opacity: pressed ? 0.85 : 1 }]}
          testID="wardrobe-link"
        >
          <Ionicons name="shirt-outline" size={22} color={sage.bar} />
          <View style={styles.flex}>
            <Text style={[styles.wardrobeTitle, { color: theme.text }]}>Remi’s wardrobe</Text>
            <Text style={[styles.levelSub, { color: theme.textMuted }]}>Try on hats, glasses and scarves</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={theme.textMuted} />
        </Pressable>

        <View style={styles.tiles}>
          {tiles.map((tile) => (
            <View key={tile.label} style={[styles.tile, { backgroundColor: theme.surface }]}>
              <Text style={[styles.tileLabel, { color: theme.textMuted }]}>{tile.label}</Text>
              <Text style={[styles.tileValue, { color: theme.text }]} testID={`tile-${tile.label}`}>
                {tile.value}
              </Text>
              <Text style={[styles.tileSub, { color: theme.textMuted }]}>{tile.sub}</Text>
            </View>
          ))}
        </View>

        <View style={[styles.card, { backgroundColor: theme.surfaceElevated }]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: theme.text }]} testID="chart-title">
              {CHART_TITLES[period]}
            </Text>
            <View style={styles.legend}>
              <View style={[styles.swatch, { backgroundColor: theme.primary }]} />
              <Text style={[styles.legendText, { color: theme.textMuted }]}>Done</Text>
              <View style={[styles.swatch, styles.swatchPlanned]} />
              <Text style={[styles.legendText, { color: theme.textMuted }]}>Planned</Text>
            </View>
          </View>
          <View
            accessible
            accessibilityLabel={stats.bars.map((bar) => `${bar.label}: ${bar.done} done of ${bar.planned} planned`).join('. ')}
            style={[styles.chart, { borderBottomColor: theme.primaryBorder }]}
          >
            {stats.bars.map((bar, index) => {
              // One bar per slot: the light track is the plan, the dark fill is
              // what got done. Unplanned extras can make done exceed the plan.
              const top = Math.max(bar.planned, bar.done);
              const trackHeight = top ? Math.max(6, (top / maxBar) * CHART_HEIGHT) : 6;
              const fullPlan = bar.planned > 0 && bar.done >= bar.planned;
              return (
                <View key={`${bar.label}-${index}`} style={styles.barColumn} testID="chart-bar">
                  <Text style={[styles.barValue, { color: theme.textMuted }]}>{bar.done || ''}</Text>
                  <View style={[styles.barTrack, { height: trackHeight }]}>
                    {bar.done ? (
                      <View
                        style={[
                          styles.barFill,
                          {
                            height: `${Math.round((bar.done / top) * 100)}%`,
                            backgroundColor: fullPlan ? sage.bar : theme.primary,
                          },
                        ]}
                      />
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
          <View style={styles.barLabels}>
            {stats.bars.map((bar, index) => (
              <Text key={`${bar.label}-${index}`} style={[styles.barLabel, { color: theme.textMuted }]}>
                {bar.label}
              </Text>
            ))}
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: theme.surfaceElevated }]}>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: theme.text }]}>By category</Text>
            <Text style={[styles.legendText, { color: theme.textMuted }]}>tasks done</Text>
          </View>
          {stats.categories.length === 0 ? (
            <Text style={[styles.empty, { color: theme.textMuted }]}>
              Finish a task {word === 'today' ? 'today' : word} to see where your time goes.
            </Text>
          ) : (
            stats.categories.map((category, index) => (
              <View key={category.name} style={styles.category} testID="category-row">
                <View style={styles.categoryRow}>
                  <Text style={[styles.categoryName, { color: theme.text }]}>{category.name}</Text>
                  <Text style={[styles.categoryName, { color: theme.text }]}>{category.count}</Text>
                </View>
                <View style={[styles.categoryTrack, { backgroundColor: theme.surfaceMuted }]}>
                  <View
                    style={[
                      styles.categoryFill,
                      {
                        width: `${Math.round((category.count / maxCategory) * 100)}%`,
                        backgroundColor: CATEGORY_COLORS[index % CATEGORY_COLORS.length],
                      },
                    ]}
                  />
                </View>
              </View>
            ))
          )}
        </View>

        <View style={[styles.tip, { backgroundColor: sage.bar }]} accessibilityLiveRegion="polite">
          <Ionicons name="bulb-outline" size={24} color={sage.bubble} style={styles.tipIcon} />
          <View style={styles.flex}>
            <Text style={[styles.tipEyebrow, { color: sage.bubble }]}>REMI NOTICED</Text>
            <Text style={[styles.tipText, { color: sage.bubble }]} testID="progress-tip">
              {stats.tip}
            </Text>
          </View>
        </View>

        <Pressable
          accessibilityRole="link"
          onPress={() => router.push('/completed')}
          style={styles.allDone}
          testID="see-all-done"
        >
          <Text style={[styles.allDoneText, { color: theme.text }]}>See all done tasks</Text>
          <Ionicons name="chevron-forward" size={18} color={theme.text} />
        </Pressable>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: TAB_BAR_HEIGHT + 24,
    gap: spacing.lg,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  eyebrow: {
    fontSize: 13,
    fontFamily: fonts.bold,
    letterSpacing: 0.4,
  },
  title: {
    fontSize: 32,
    lineHeight: 38,
    fontFamily: fonts.bold,
  },
  range: {
    fontSize: 14,
    fontFamily: fonts.bold,
    paddingBottom: 6,
  },
  segments: {
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(47,58,28,0.16)',
  },
  segment: {
    flex: 1,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentText: {
    fontSize: 15,
    fontFamily: fonts.bold,
  },
  levelCard: {
    borderRadius: 24,
    padding: spacing.lg,
    paddingBottom: spacing.md,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.md,
    overflow: 'hidden',
  },
  wardrobeRow: {
    minHeight: 64,
    borderRadius: 20,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  wardrobeTitle: {
    fontSize: 16,
    fontFamily: fonts.bold,
  },
  ground: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 42,
    backgroundColor: '#DDE6BE',
  },
  levelRemi: {
    width: 108,
    alignItems: 'center',
  },
  levelText: {
    flex: 1,
    gap: 6,
    paddingBottom: 4,
  },
  levelEyebrow: {
    fontSize: 12,
    fontFamily: fonts.bold,
    letterSpacing: 0.4,
  },
  levelName: {
    fontSize: 21,
    lineHeight: 26,
    fontFamily: fonts.bold,
  },
  track: {
    height: 12,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: radius.pill,
    backgroundColor: CARROT,
  },
  levelSub: {
    fontSize: 14,
    lineHeight: 19,
    fontFamily: fonts.regular,
  },
  strong: {
    fontFamily: fonts.bold,
  },
  pill: {
    alignSelf: 'flex-start',
    marginTop: 2,
    fontSize: 13,
    fontFamily: fonts.bold,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
    backgroundColor: '#F7F9EA',
    overflow: 'hidden',
  },
  tiles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  tile: {
    width: '48%',
    flexGrow: 1,
    borderRadius: 18,
    padding: 14,
    gap: 2,
  },
  tileLabel: {
    fontSize: 13,
    fontFamily: fonts.bold,
  },
  tileValue: {
    fontSize: 26,
    lineHeight: 32,
    fontFamily: fonts.bold,
  },
  tileSub: {
    fontSize: 13,
    fontFamily: fonts.regular,
  },
  card: {
    borderRadius: 24,
    padding: 18,
    gap: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardTitle: {
    fontSize: 18,
    fontFamily: fonts.bold,
  },
  legend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendText: {
    fontSize: 12,
    fontFamily: fonts.bold,
    marginRight: 6,
  },
  swatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
  swatchPlanned: {
    backgroundColor: '#DDE6BE',
    borderWidth: 1,
    borderColor: '#A9B57E',
  },
  chart: {
    height: CHART_HEIGHT + 22,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    borderBottomWidth: 1,
  },
  barColumn: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
  },
  barValue: {
    fontSize: 12,
    fontFamily: fonts.bold,
  },
  barTrack: {
    width: '100%',
    maxWidth: 30,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    backgroundColor: '#DDE6BE',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  barFill: {
    width: '100%',
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  barLabels: {
    flexDirection: 'row',
    gap: 6,
    marginTop: -6,
  },
  barLabel: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    fontFamily: fonts.bold,
  },
  empty: {
    fontSize: 15,
    fontFamily: fonts.regular,
  },
  category: {
    gap: 5,
  },
  categoryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  categoryName: {
    fontSize: 15,
    fontFamily: fonts.bold,
  },
  categoryTrack: {
    height: 10,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  categoryFill: {
    height: '100%',
    borderRadius: radius.pill,
  },
  tip: {
    borderRadius: 24,
    padding: spacing.lg,
    paddingHorizontal: 18,
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'flex-start',
  },
  tipIcon: {
    marginTop: 2,
  },
  tipEyebrow: {
    fontSize: 13,
    fontFamily: fonts.bold,
    letterSpacing: 0.4,
  },
  tipText: {
    fontSize: 16,
    lineHeight: 23,
    fontFamily: fonts.regular,
  },
  allDone: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 48,
  },
  allDoneText: {
    fontSize: 15,
    fontFamily: fonts.bold,
  },
});
