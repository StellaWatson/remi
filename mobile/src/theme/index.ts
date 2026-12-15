/**
 * VoiceTodo theme: "sage" palette, sampled from the sunlit-leaves reference.
 *
 * Screens sit on <SageBackground /> (olive-sage gradient with a cream sunbeam);
 * `background` is its solid mid-tone, used behind it and where a flat colour is needed.
 * Cards are frosted cream so text stays readable over the gradient.
 * `useTheme` stays a hook so other palettes can be added without touching call sites.
 */
export type ThemeColors = {
  background: string;
  surface: string;
  surfaceElevated: string;
  surfaceMuted: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  primary: string;
  primaryText: string;
  primarySoft: string;
  primaryBorder: string;
  onPrimary: string;
  border: string;
  borderStrong: string;
  danger: string;
  dangerSoft: string;
  dangerBorder: string;
  success: string;
  successSoft: string;
  successBorder: string;
  event: string;
  eventSoft: string;
  eventBorder: string;
  overlay: string;
};

export const colors: ThemeColors = {
  background: '#A5B27D',
  surface: 'rgba(247,249,234,0.84)',
  surfaceElevated: '#F7F9EA',
  surfaceMuted: '#E6ECD3',
  text: '#1F2A14',
  textMuted: '#3A4625',
  textSubtle: '#6B7752',
  primary: '#5E7620',
  primaryText: '#4A5E17',
  primarySoft: '#E8EED2',
  primaryBorder: '#C9D3A5',
  onPrimary: '#FFFFFF',
  border: 'rgba(76,90,51,0.18)',
  borderStrong: '#C7CFAE',
  danger: '#B4532F',
  dangerSoft: '#F6E2D8',
  dangerBorder: '#E2B8A6',
  success: '#4F7F35',
  successSoft: '#E3ECCB',
  successBorder: '#C5D6A6',
  event: '#2F7C78',
  eventSoft: '#DCEBE4',
  eventBorder: '#B7D6CF',
  overlay: 'rgba(31,42,20,0.45)',
};

/** Sampled reference colours for the background and the liquid tab bar. */
export const sage = {
  wallTop: '#ADB886',
  wallBottom: '#A0AD77',
  bar: '#2F3A1C',
  barIcon: 'rgba(236,239,208,0.9)',
  bubble: '#ECEFD0',
  bubbleIcon: '#2F3A1C',
} as const;

/** Overrides for @ant-design/react-native's Provider (its theme keys are snake_case). */
export const antTheme = {
  color_text_base: colors.text,
  color_text_base_inverse: '#FFFFFF',
  color_text_placeholder: colors.textSubtle,
  color_text_disabled: '#9AA38A',
  color_text_caption: colors.textMuted,
  color_text_paragraph: colors.textMuted,
  color_link: colors.primaryText,
  color_icon_base: colors.textSubtle,
  fill_body: colors.background,
  fill_base: colors.surface,
  fill_tap: colors.surfaceMuted,
  fill_disabled: '#DDE3C8',
  fill_mask: colors.overlay,
  fill_grey: colors.surfaceElevated,
  fill_divider: colors.border,
  brand_primary: colors.primary,
  brand_primary_tap: '#4A5E17',
  brand_success: colors.success,
  brand_warning: '#B07A12',
  brand_error: colors.danger,
  border_color_base: colors.border,
  border_color_thin: colors.border,
  primary_button_fill: colors.primary,
  primary_button_fill_tap: '#4A5E17',
  ghost_button_color: colors.primaryText,
  ghost_button_fill_tap: 'rgba(94,118,32,0.15)',
  warning_button_fill: colors.danger,
  warning_button_fill_tap: '#963F22',
  notice_bar_fill: colors.primarySoft,
  checkbox_border: colors.textSubtle,
  switch_unchecked: colors.borderStrong,
  radius_md: 12,
  radius_lg: 16,
  button_height: 50,
  button_font_size: 17,
  list_item_height: 54,
  font_size_heading: 17,
};

/**
 * Nunito, loaded in app/_layout.tsx. Bold for headings, buttons and labels, Light for
 * body text, and Regular for small text (14px and under), where Light gets too faint. Custom fonts pick their weight by family name, so styles set
 * fontFamily and never fontWeight (Android ignores fontWeight for custom fonts).
 */
export const fonts = {
  light: 'Nunito_300Light',
  regular: 'Nunito_400Regular',
  bold: 'Nunito_700Bold',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;

export function useTheme(): ThemeColors {
  return colors;
}
