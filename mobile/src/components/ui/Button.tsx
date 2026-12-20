import { Button as AntButton } from '@ant-design/react-native';
import { StyleSheet, Text } from 'react-native';

import { fonts, radius, useTheme } from '@/src/theme';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

type Props = {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  size?: 'large' | 'small';
  accessibilityHint?: string;
  testID?: string;
};

/** Ant Design button with the app's variants (primary, default/secondary, ghost, danger). */
export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  fullWidth = true,
  size = 'large',
  accessibilityHint,
  testID,
}: Props) {
  const theme = useTheme();
  const type = variant === 'primary' ? 'primary' : variant === 'danger' ? 'warning' : variant === 'ghost' ? 'ghost' : undefined;
  const labelColor =
    variant === 'primary' || variant === 'danger'
      ? theme.onPrimary
      : theme.primaryText;

  return (
    <AntButton
      type={type}
      size={size}
      loading={loading}
      disabled={disabled || loading}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      testID={testID}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      style={{
        ...styles.base,
        ...(size === 'small' ? styles.small : null),
        alignSelf: fullWidth ? 'stretch' : 'flex-start',
        ...(variant === 'secondary'
          ? // Filled like the cards so it reads on the sage background, not see-through.
            { backgroundColor: theme.surfaceElevated, borderColor: theme.primaryBorder, borderWidth: 1.5 }
          : null),
      }}
    >
      <Text style={[styles.label, size === 'small' && styles.smallLabel, { color: labelColor }]}>{title}</Text>
    </AntButton>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.md,
    minHeight: 50,
  },
  small: {
    minHeight: 40,
    paddingHorizontal: 16,
  },
  label: {
    fontSize: 17,
    fontFamily: fonts.bold,
  },
  smallLabel: {
    fontSize: 15,
    fontFamily: fonts.bold,
  },
});
