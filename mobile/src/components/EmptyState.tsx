import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Remi, type RemiPose } from '@/src/components/Remi';
import { fonts, spacing, useTheme } from '@/src/theme';

type Props = {
  title: string;
  message: string;
  pose?: RemiPose;
  action?: ReactNode;
};

/** Ant "Result"-style empty state with Remi. */
export function EmptyState({ title, message, pose = 'empty', action }: Props) {
  const theme = useTheme();

  return (
    <View style={styles.container}>
      <View style={styles.stage}>
        <Remi pose={pose} size={180} />
      </View>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
        {title}
      </Text>
      <Text style={[styles.message, { color: theme.textMuted }]}>{message}</Text>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.xxl,
  },
  stage: {
    width: 240,
    height: 230,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  title: {
    marginTop: spacing.md,
    fontSize: 20,
    fontFamily: fonts.bold,
  },
  message: {
    fontSize: 15,
    fontFamily: fonts.light,
    lineHeight: 22,
    textAlign: 'center',
    maxWidth: 300,
    marginBottom: spacing.sm,
  },
});
