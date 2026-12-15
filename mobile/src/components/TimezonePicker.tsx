import { Icon } from '@ant-design/react-native';
import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Row } from '@/src/components/ui/Ant';
import { fonts, radius, spacing, useTheme } from '@/src/theme';
import {
  allTimezones,
  searchTimezones,
  timezoneCity,
  timezoneOffsetLabel,
  withPreferredFirst,
} from '@/src/utils/timezones';
import { deviceTimezone } from '@/src/utils/validation';

type Props = {
  value: string;
  onChange: (timezone: string) => void;
  label?: string;
  error?: string | null;
};

/** A form row that opens a searchable list of IANA timezones. */
export function TimezonePicker({ value, onChange, label = 'Timezone', error }: Props) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const detected = deviceTimezone();

  const zones = useMemo(
    () => withPreferredFirst(allTimezones(), [value, detected]),
    [value, detected],
  );
  const results = useMemo(() => searchTimezones(zones, query), [zones, query]);

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  const choose = (zone: string) => {
    onChange(zone);
    close();
  };

  const offset = timezoneOffsetLabel(value);

  return (
    <>
      <Row
        label={label}
        value={offset ? `${timezoneCity(value)} (${offset})` : timezoneCity(value)}
        arrow
        tone={error ? 'danger' : undefined}
        onPress={() => setOpen(true)}
        accessibilityHint="Opens a list of timezones"
      />
      <Modal visible={open} animationType="slide" transparent onRequestClose={close}>
        <View style={[styles.backdrop, { backgroundColor: theme.overlay }]}>
          <SafeAreaView
            edges={['bottom']}
            style={[styles.sheet, { backgroundColor: theme.surface, borderColor: theme.border }]}
          >
            <View style={[styles.header, { borderBottomColor: theme.border }]}>
              <Text accessibilityRole="header" style={[styles.headerTitle, { color: theme.text }]}>
                Choose timezone
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={close}
                hitSlop={12}
                style={styles.headerButton}
                testID="timezone-close"
              >
                <Icon name="close" size={22} color={theme.textMuted} />
              </Pressable>
            </View>

            <View
              style={[styles.search, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
            >
              <Icon name="search" size={18} color={theme.textSubtle} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search city or region"
                placeholderTextColor={theme.textSubtle}
                autoCapitalize="none"
                autoCorrect={false}
                accessibilityLabel="Search timezones"
                style={[styles.searchInput, { color: theme.text }]}
                testID="timezone-search"
              />
            </View>

            <FlatList
              data={results}
              keyExtractor={(zone) => zone}
              keyboardShouldPersistTaps="handled"
              initialNumToRender={20}
              style={styles.list}
              ItemSeparatorComponent={() => (
                <View style={[styles.separator, { backgroundColor: theme.border }]} />
              )}
              ListEmptyComponent={
                <Text style={[styles.empty, { color: theme.textMuted }]}>No timezone matches “{query}”.</Text>
              }
              renderItem={({ item }) => {
                const selected = item === value;
                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`${item}${item === detected ? ', detected on this device' : ''}`}
                    onPress={() => choose(item)}
                    style={({ pressed }) => [styles.item, pressed && { backgroundColor: theme.surfaceElevated }]}
                    testID={`timezone-option-${item}`}
                  >
                    <View style={styles.itemBody}>
                      <Text style={[styles.itemTitle, { color: selected ? theme.primaryText : theme.text }]}>
                        {timezoneCity(item)}
                      </Text>
                      <Text style={[styles.itemSub, { color: theme.textMuted }]}>
                        {item}
                        {item === detected ? ' · Detected' : ''}
                      </Text>
                    </View>
                    <Text style={[styles.itemOffset, { color: theme.textMuted }]}>{timezoneOffsetLabel(item)}</Text>
                    <View style={styles.check}>
                      {selected ? <Icon name="check" size={18} color={theme.primaryText} /> : null}
                    </View>
                  </Pressable>
                );
              }}
            />
          </SafeAreaView>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '85%',
    minHeight: '60%',
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 54,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: {
    fontSize: 17,
    fontFamily: fonts.bold,
  },
  headerButton: {
    position: 'absolute',
    right: spacing.md,
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    margin: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 44,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    fontFamily: fonts.light,
    minHeight: 44,
    outlineWidth: 0,
  },
  list: {
    flexGrow: 0,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: spacing.lg,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  itemBody: {
    flex: 1,
  },
  itemTitle: {
    fontSize: 16,
    fontFamily: fonts.light,
  },
  itemSub: {
    fontSize: 12,
    fontFamily: fonts.regular,
    marginTop: 2,
  },
  itemOffset: {
    fontSize: 13,
    fontFamily: fonts.regular,
  },
  check: {
    width: 24,
    alignItems: 'flex-end',
  },
  empty: {
    textAlign: 'center',
    padding: spacing.xl,
    fontSize: 15,
    fontFamily: fonts.light,
  },
});
