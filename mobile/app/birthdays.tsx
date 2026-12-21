import { Modal, Toast } from '@ant-design/react-native';
import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { Birthday } from '@/src/api/types';
import { birthdayDate, PARTY } from '@/src/birthdays/format';
import { daysInMonth, useAddBirthday, useBirthdays, useDeleteBirthday } from '@/src/birthdays/useBirthdays';
import { Remi } from '@/src/components/Remi';
import { Button } from '@/src/components/ui/Button';
import { Screen } from '@/src/components/ui/Screen';
import { fmt, plural, useLanguage, useStrings } from '@/src/i18n';
import { fonts, radius, sage, spacing, useTheme } from '@/src/theme';

const DOT_COLORS = ['#E0405F', '#9B8CFF', '#E0B23A', '#2D6FD1', '#E07A22'];

/** Friends' birthdays: the next one up top, the list, and a form to add one. */
export default function BirthdaysScreen() {
  const theme = useTheme();
  const router = useRouter();
  const s = useStrings();
  const b = s.birthdays;
  const language = useLanguage((state) => state.language);
  const birthdays = useBirthdays();
  const addBirthday = useAddBirthday();
  const deleteBirthday = useDeleteBirthday();

  const [name, setName] = useState('');
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [day, setDay] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const list = birthdays.data ?? [];
  const next = list.find((item) => item.days_until <= 1) ?? null;

  const badge = (item: Birthday) => {
    if (item.days_until === 0) return s.common.today;
    if (item.days_until === 1) return s.common.tomorrow;
    return plural(b.inDays, item.days_until, {}, language);
  };

  const save = () => {
    const trimmed = name.trim();
    const dayNumber = Number(day);
    if (!trimmed) return setFormError(b.nameNeeded);
    if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > daysInMonth(month)) {
      return setFormError(b.badDay);
    }
    setFormError(null);
    addBirthday.mutate(
      { name: trimmed, month, day: dayNumber },
      {
        onSuccess: () => {
          setName('');
          setDay('');
          Toast.success({ content: b.saved, duration: 1.5 });
        },
        onError: () => setFormError(b.saveError),
      },
    );
  };

  const confirmDelete = (item: Birthday) => {
    Modal.alert(fmt(b.deleteTitle, { name: item.name }), fmt(b.deleteBody, { name: item.name }), [
      { text: b.cancel, style: 'cancel' },
      { text: b.delete, style: { color: theme.danger }, onPress: () => deleteBirthday.mutate(item.id) },
    ]);
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: b.title }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {next ? (
          <View style={styles.banner} testID="birthday-banner">
            <View style={styles.bannerRemi}>
              <Remi pose="hello" size={92} partyHat accessibilityLabel={null} />
            </View>
            <View style={styles.bannerText}>
              <Text style={styles.eyebrow}>{next.days_until === 0 ? b.eyebrowToday : b.eyebrowTomorrow}</Text>
              <Text style={styles.bannerTitle}>{fmt(b.banner, { name: next.name })}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/birthday/[id]', params: { id: next.id } })}
                style={styles.bannerButton}
                testID="birthday-banner-surprise"
              >
                <Text style={styles.bannerButtonText}>{b.makeSurprise}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        <View style={[styles.card, { backgroundColor: theme.surfaceElevated }]}>
          <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>{b.comingUp}</Text>
          {birthdays.isError && !list.length ? (
            <Text style={[styles.empty, { color: theme.textMuted }]}>{b.loadError}</Text>
          ) : null}
          {!birthdays.isError && !birthdays.isLoading && !list.length ? (
            <Text style={[styles.empty, { color: theme.textMuted }]} testID="birthdays-empty">
              {b.empty}
            </Text>
          ) : null}
          {list.map((item, index) => {
            const soon = item.days_until <= 1;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={`${item.name}, ${birthdayDate(item.next_date)}, ${badge(item)}`}
                accessibilityHint={b.makeSurprise}
                onPress={() => router.push({ pathname: '/birthday/[id]', params: { id: item.id } })}
                onLongPress={() => confirmDelete(item)}
                style={[styles.row, { borderBottomColor: theme.border }]}
                testID={`birthday-${item.name}`}
              >
                <View style={[styles.dot, { backgroundColor: DOT_COLORS[index % DOT_COLORS.length] }]}>
                  <Text style={styles.dotText}>{item.name.slice(0, 1).toUpperCase()}</Text>
                </View>
                <View style={styles.rowText}>
                  <Text style={[styles.rowName, { color: theme.text }]}>{item.name}</Text>
                  <Text style={[styles.rowDate, { color: theme.textMuted }]}>{birthdayDate(item.next_date)}</Text>
                </View>
                <Text
                  style={[
                    styles.badge,
                    soon
                      ? { backgroundColor: PARTY.orange, color: '#1F2A14' }
                      : { backgroundColor: '#E8EED2', color: theme.textMuted },
                  ]}
                >
                  {badge(item)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.card, styles.form, { backgroundColor: theme.surfaceElevated }]}>
          <Text style={[styles.formTitle, { color: theme.text }]} accessibilityRole="header">
            {b.add}
          </Text>
          <Text style={[styles.hint, { color: theme.textMuted }]}>{b.addHint}</Text>

          <Text style={[styles.label, { color: theme.text }]}>{b.name}</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder={b.namePlaceholder}
            placeholderTextColor={theme.textMuted}
            maxLength={40}
            accessibilityLabel={b.name}
            style={[styles.input, { borderColor: theme.border, color: theme.text }]}
            testID="birthday-name"
          />

          <Text style={[styles.label, { color: theme.text }]}>{b.month}</Text>
          <View style={styles.months} accessibilityRole="radiogroup">
            {b.months.map((label, index) => {
              const selected = month === index + 1;
              return (
                <Pressable
                  key={label}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  onPress={() => setMonth(index + 1)}
                  style={[
                    styles.month,
                    selected ? { backgroundColor: sage.bar } : { backgroundColor: '#fff', borderColor: theme.border },
                  ]}
                  testID={`birthday-month-${index + 1}`}
                >
                  <Text style={[styles.monthText, { color: selected ? sage.bubble : theme.text }]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={[styles.label, { color: theme.text }]}>{b.day}</Text>
          <TextInput
            value={day}
            onChangeText={(value) => setDay(value.replace(/[^0-9]/g, '').slice(0, 2))}
            keyboardType="number-pad"
            placeholder="20"
            placeholderTextColor={theme.textMuted}
            accessibilityLabel={b.day}
            style={[styles.input, styles.dayInput, { borderColor: theme.border, color: theme.text }]}
            testID="birthday-day"
          />

          {formError ? (
            <Text style={[styles.error, { color: theme.danger }]} accessibilityLiveRegion="polite" testID="birthday-error">
              {formError}
            </Text>
          ) : null}
          <Button title={b.save} onPress={save} loading={addBirthday.isPending} testID="birthday-save" />
        </View>

        <Text style={[styles.footnote, { color: theme.text }]}>{b.reminder}</Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl * 2 },
  banner: {
    backgroundColor: PARTY.dark,
    borderRadius: 24,
    paddingTop: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    overflow: 'hidden',
  },
  bannerRemi: { height: 128, overflow: 'hidden' },
  bannerText: { flex: 1, paddingBottom: 14, gap: 6 },
  eyebrow: { fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.6, color: PARTY.yellow },
  bannerTitle: { fontFamily: fonts.bold, fontSize: 18, lineHeight: 23, color: PARTY.cream },
  bannerButton: {
    alignSelf: 'flex-start',
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: PARTY.orange,
    justifyContent: 'center',
  },
  bannerButtonText: { fontFamily: fonts.bold, fontSize: 15, color: '#1F2A14' },
  card: { borderRadius: 22, paddingHorizontal: 16, paddingVertical: 6 },
  sectionTitle: { fontFamily: fonts.bold, fontSize: 13, letterSpacing: 0.4, marginTop: 10, marginBottom: 2 },
  empty: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, paddingVertical: 12 },
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  dot: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  dotText: { fontFamily: fonts.bold, fontSize: 16, color: '#1F2A14' },
  rowText: { flex: 1 },
  rowName: { fontFamily: fonts.bold, fontSize: 16 },
  rowDate: { fontFamily: fonts.regular, fontSize: 13 },
  badge: {
    fontFamily: fonts.bold,
    fontSize: 12,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  form: { paddingVertical: 14, gap: 8 },
  formTitle: { fontFamily: fonts.bold, fontSize: 16 },
  hint: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  label: { fontFamily: fonts.bold, fontSize: 14, marginTop: 4 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontFamily: fonts.regular,
    fontSize: 16,
    backgroundColor: '#fff',
  },
  dayInput: { width: 96 },
  months: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  month: { minHeight: 44, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, justifyContent: 'center' },
  monthText: { fontFamily: fonts.bold, fontSize: 14 },
  error: { fontFamily: fonts.bold, fontSize: 14 },
  footnote: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, marginHorizontal: 4 },
});
