import { Text, type TextProps } from 'react-native';

import { fonts, useTheme } from '@/src/theme';

export type TextVariant =
  | 'title'
  | 'heading'
  | 'subheading'
  | 'body'
  | 'muted'
  | 'label'
  | 'caption';

export type AppTextProps = TextProps & {
  variant?: TextVariant;
  tone?: 'default' | 'muted' | 'danger' | 'success' | 'primary';
};

export function AppText({
  variant = 'body',
  tone = 'default',
  style,
  ...rest
}: AppTextProps) {
  const theme = useTheme();

  const toneColor = {
    default: theme.text,
    muted: theme.textMuted,
    danger: theme.danger,
    success: theme.success,
    primary: theme.primary,
  }[tone];

  const variantStyle = {
    title: { fontSize: 30, fontFamily: fonts.bold, letterSpacing: -0.5 },
    heading: { fontSize: 20, fontFamily: fonts.bold },
    subheading: { fontSize: 16, fontFamily: fonts.bold },
    body: { fontSize: 15, fontFamily: fonts.light, lineHeight: 21 },
    muted: { fontSize: 14, fontFamily: fonts.regular, lineHeight: 20 },
    label: {
      fontSize: 12,
      fontFamily: fonts.bold,
      letterSpacing: 0.8,
      textTransform: 'uppercase' as const,
    },
    caption: { fontSize: 12, fontFamily: fonts.regular, lineHeight: 16 },
  }[variant];

  return (
    <Text
      style={[{ color: toneColor, includeFontPadding: false }, variantStyle, style]}
      {...rest}
    />
  );
}
