import { Platform, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { fonts, spacing, useTheme } from '@/src/theme';

type Props = TextInputProps & {
  label: string;
  error?: string | null;
  hint?: string;
};

/**
 * Ant Design Mobile form row: label on the left, input on the right
 * (multiline puts the label on top). Place inside a `Group` to get the rounded card.
 */
export function TextField({ label, error, hint, style, multiline, ...rest }: Props) {
  const theme = useTheme();
  const input = (
    <TextInput
      accessibilityLabel={label}
      placeholderTextColor={theme.textSubtle}
      selectionColor={theme.primaryText}
      multiline={multiline}
      style={[
        styles.input,
        { color: theme.text },
        multiline && styles.multilineInput,
        style,
      ]}
      {...rest}
    />
  );

  return (
    <View style={styles.wrapper}>
      {multiline ? (
        <View style={styles.stacked}>
          <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
          {input}
        </View>
      ) : (
        <View style={styles.row}>
          <Text style={[styles.label, styles.inlineLabel, { color: theme.text }]}>{label}</Text>
          {input}
        </View>
      )}
      {error ? (
        <Text accessibilityLiveRegion="polite" style={[styles.helper, { color: theme.danger }]}>
          {error}
        </Text>
      ) : hint ? (
        <Text style={[styles.helper, { color: theme.textMuted }]}>{hint}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: spacing.lg,
  },
  row: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  stacked: {
    paddingTop: spacing.md,
    gap: 6,
  },
  label: {
    fontSize: 17,
    fontFamily: fonts.light,
  },
  inlineLabel: {
    width: 88,
  },
  input: {
    flex: 1,
    outlineWidth: 0,
    // Browsers draw their own focus ring on <input>; the row already shows focus.
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null),
    minHeight: 52,
    fontSize: 17,
    paddingVertical: 0,
  },
  multilineInput: {
    minHeight: 64,
    fontSize: 15,
    fontFamily: fonts.light,
    textAlignVertical: 'top',
    paddingBottom: spacing.md,
  },
  helper: {
    fontSize: 13,
    fontFamily: fonts.regular,
    paddingBottom: spacing.sm,
    marginTop: -4,
  },
});
