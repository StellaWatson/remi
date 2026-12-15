import type { PropsWithChildren } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { spacing, useTheme } from '@/src/theme';
import { SageBackground } from '@/src/components/SageBackground';

type Props = PropsWithChildren<{
  edges?: readonly Edge[];
  padded?: boolean;
  style?: ViewStyle;
}>;

/** Black safe-area screen. Ant layouts are full-bleed, so padding is opt-in. */
export function Screen({ children, edges = ['top', 'left', 'right'], padded = false, style }: Props) {
  const theme = useTheme();

  return (
    <SafeAreaView edges={edges} style={[styles.safe, { backgroundColor: theme.background }]}>
      <SageBackground />
      <View style={[styles.body, padded && styles.padded, style]}>{children}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  body: {
    flex: 1,
  },
  padded: {
    paddingHorizontal: spacing.xl,
  },
});
