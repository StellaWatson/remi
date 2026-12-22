import { Icon, Switch } from '@ant-design/react-native';
import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { fonts, radius, spacing, useTheme } from '@/src/theme';

/** Ant Design Mobile style NavBar: centred title, optional left/right slots. */
export function NavBar({ title, left, right }: { title: string; left?: ReactNode; right?: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.navBar, { borderBottomColor: theme.border }]}>
      <View style={styles.navSide}>{left}</View>
      <Text accessibilityRole="header" style={[styles.navTitle, { color: theme.text }]} numberOfLines={1}>
        {title}
      </Text>
      <View style={[styles.navSide, styles.navRight]}>{right}</View>
    </View>
  );
}

/** Grey list header above a group ("Today · Tue, Dec 15"). */
export function ListHeader({ children, tone = 'default' }: { children: ReactNode; tone?: 'default' | 'danger' }) {
  const theme = useTheme();
  return (
    <Text
      accessibilityRole="header"
      style={[styles.listHeader, { color: tone === 'danger' ? theme.danger : theme.text }]}
    >
      {children}
    </Text>
  );
}

/** Rounded card that groups rows and draws hairline dividers between them. */
export function Group({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const theme = useTheme();
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <View style={[styles.group, { backgroundColor: theme.surface }, style]}>
      {items.map((child, index) => (
        <Fragment key={child.key ?? index}>
          {index > 0 ? <View style={[styles.divider, { backgroundColor: theme.border }]} /> : null}
          {child}
        </Fragment>
      ))}
    </View>
  );
}

type RowProps = {
  label: string;
  value?: string;
  description?: string;
  thumb?: ReactNode;
  extra?: ReactNode;
  arrow?: boolean;
  tone?: 'default' | 'danger' | 'primary';
  onPress?: () => void;
  accessibilityHint?: string;
};

/** List.Item equivalent: label, optional value/description, arrow or custom extra. */
export function Row({ label, value, description, thumb, extra, arrow, tone = 'default', onPress, accessibilityHint }: RowProps) {
  const theme = useTheme();
  const labelColor = tone === 'danger' ? theme.danger : tone === 'primary' ? theme.primaryText : theme.text;
  const content = (
    <>
      {thumb}
      <View style={styles.rowBody}>
        <Text style={[styles.rowLabel, { color: labelColor }]}>{label}</Text>
        {description ? <Text style={[styles.rowDescription, { color: theme.textMuted }]}>{description}</Text> : null}
      </View>
      {value ? (
        <Text style={[styles.rowValue, { color: theme.textMuted }]} numberOfLines={2}>
          {value}
        </Text>
      ) : null}
      {extra}
      {arrow ? <Icon name="right" size={16} color={theme.textSubtle} /> : null}
    </>
  );

  if (!onPress) {
    return <View style={styles.row}>{content}</View>;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.surfaceMuted }]}
    >
      {content}
    </Pressable>
  );
}

type SwitchRowProps = {
  label: string;
  description?: string;
  thumb?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
};

/** Row with an Ant Design Switch on the right. */
export function SwitchRow({ label, description, thumb, checked, disabled, onChange }: SwitchRowProps) {
  const theme = useTheme();
  return (
    <View
      style={styles.row}
      accessible
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ checked, disabled: !!disabled }}
      onAccessibilityTap={disabled ? undefined : () => onChange(!checked)}
    >
      {thumb}
      <View style={styles.rowBody}>
        <Text style={[styles.rowLabel, { color: theme.text }]}>{label}</Text>
        {description ? <Text style={[styles.rowDescription, { color: theme.textMuted }]}>{description}</Text> : null}
      </View>
      <Switch checked={checked} disabled={disabled} onChange={onChange} color={theme.primary} />
    </View>
  );
}

type TagTone = 'primary' | 'danger' | 'success' | 'event';

/** Small bordered Ant tag ("Weekly", "Overdue", "Event"). */
export function Tag({ children, tone = 'primary' }: { children: string; tone?: TagTone }) {
  const theme = useTheme();
  const palette = {
    primary: [theme.primaryText, theme.primarySoft, theme.primaryBorder],
    danger: [theme.danger, theme.dangerSoft, theme.dangerBorder],
    success: [theme.success, theme.successSoft, theme.successBorder],
    event: [theme.event, theme.eventSoft, theme.eventBorder],
  }[tone];
  return (
    <View style={[styles.tag, { backgroundColor: palette[1], borderColor: palette[2] }]}>
      <Text style={[styles.tagText, { color: palette[0] }]}>{children}</Text>
    </View>
  );
}

/** Blue notice bar ("Listening for Hey Remi…", sync state). */
export function Notice({ children, icon = 'sound', tone = 'info' }: { children: ReactNode; icon?: string; tone?: 'info' | 'danger' }) {
  const theme = useTheme();
  const fg = tone === 'danger' ? theme.danger : theme.primaryText;
  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.notice,
        {
          backgroundColor: tone === 'danger' ? theme.dangerSoft : theme.primarySoft,
          borderColor: tone === 'danger' ? theme.dangerBorder : theme.primaryBorder,
        },
      ]}
    >
      <Icon name={icon as never} size={16} color={fg} />
      <Text style={[styles.noticeText, { color: fg }]}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  navBar: {
    height: 45,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  // Both sides flex equally so the title stays centred and every button
  // stays inside its parent (touches outside a view's box are dropped on native).
  navSide: {
    flex: 1,
    minWidth: 72,
    flexDirection: 'row',
    alignItems: 'center',
  },
  navRight: {
    justifyContent: 'flex-end',
  },
  navTitle: {
    flexShrink: 1,
    textAlign: 'center',
    fontSize: 18,
    fontFamily: fonts.bold,
  },
  listHeader: {
    fontSize: 15,
    fontFamily: fonts.light,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  group: {
    marginHorizontal: spacing.md,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: spacing.lg,
  },
  row: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingLeft: spacing.lg,
    paddingRight: spacing.md,
    paddingVertical: spacing.sm,
  },
  rowBody: {
    flex: 1,
    flexShrink: 0,
    gap: 2,
  },
  rowLabel: {
    fontSize: 17,
    fontFamily: fonts.light,
  },
  rowDescription: {
    fontSize: 13,
    fontFamily: fonts.regular,
    lineHeight: 18,
  },
  rowValue: {
    fontSize: 15,
    fontFamily: fonts.light,
    // Long values (an email address) use most of the row and wrap instead of "…".
    maxWidth: '72%',
    flexShrink: 1,
    textAlign: 'right',
  },
  tag: {
    height: 22,
    paddingHorizontal: 7,
    borderRadius: 4,
    borderWidth: 1,
    justifyContent: 'center',
  },
  tagText: {
    fontSize: 12,
    fontFamily: fonts.regular,
  },
  notice: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginHorizontal: spacing.md,
  },
  noticeText: {
    flex: 1,
    fontSize: 14,
    fontFamily: fonts.regular,
  },
});
