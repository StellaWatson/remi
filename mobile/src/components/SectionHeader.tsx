import { StyleSheet, View } from 'react-native';

import { AppText } from '@/src/components/ui/AppText';
import { spacing } from '@/src/theme';

type Props = {
  title: string;
  count?: number;
  tone?: 'default' | 'danger';
};

export function SectionHeader({ title, count, tone = 'default' }: Props) {
  return (
    <View style={styles.row}>
      <AppText variant="label" tone={tone === 'danger' ? 'danger' : 'muted'}>
        {title}
      </AppText>
      {typeof count === 'number' ? (
        <AppText variant="caption" tone="muted">
          {count}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
});
