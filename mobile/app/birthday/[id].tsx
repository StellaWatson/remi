import { Toast } from '@ant-design/react-native';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';

import type { Surprise, SurpriseInput } from '@/src/api/types';
import { birthdayDate, PARTY } from '@/src/birthdays/format';
import { useBirthdays, useCreateSurprise } from '@/src/birthdays/useBirthdays';
import { Balloons, Cake, Confetti } from '@/src/components/PartyDecor';
import { Remi } from '@/src/components/Remi';
import { Button } from '@/src/components/ui/Button';
import { Screen } from '@/src/components/ui/Screen';
import { fmt, LANGUAGES, plural, stringsFor, useLanguage, useStrings } from '@/src/i18n';
import { fonts, radius, sage, spacing, useTheme } from '@/src/theme';
import { formatUzs } from '@/src/wardrobe/catalog';
import { type Occasion, speakAsRemi } from '@/src/voice/remiSpeaker';

type Style = SurpriseInput['style'];
const STYLE_PRICES: Record<Style, number> = { simple: 0, party: 3_000, cake: 5_000 };
const MAX_WISH = 200;
const OCCASION: Record<Style, Occasion> = {
  simple: 'birthday_simple',
  party: 'birthday_party',
  cake: 'birthday_cake',
};
const DEVICE_LANGUAGE: Record<SurpriseInput['language'], string> = { uz: 'uz-UZ', ru: 'ru-RU', en: 'en-US' };

/** Share the link with the phone's share sheet; on the web, show it instead. */
async function shareLink(message: string, url: string, copiedText: string): Promise<void> {
  try {
    if (Platform.OS === 'web' && !(typeof navigator !== 'undefined' && 'share' in navigator)) {
      throw new Error('No share sheet');
    }
    await Share.share({ message });
  } catch {
    Toast.info({ content: fmt(copiedText, { url }), duration: 6 });
  }
}

/** Make a birthday surprise for one friend and see how the last one went. */
export default function SurpriseScreen() {
  const theme = useTheme();
  const s = useStrings();
  const t = s.surprise;
  const appLanguage = useLanguage((state) => state.language);
  const { id } = useLocalSearchParams<{ id: string }>();
  const birthdays = useBirthdays();
  const birthday = birthdays.data?.find((item) => item.id === id);
  const createSurprise = useCreateSurprise(id ?? '');

  // The user's own wording for the paid styles; the free style is just "Happy birthday".
  const [edits, setEdits] = useState<Partial<Record<Style, string>>>({});
  const [style, setStyle] = useState<Style>('simple');
  const [pageLanguage, setPageLanguage] = useState<SurpriseInput['language']>(appLanguage);
  const [error, setError] = useState<string | null>(null);

  if (!birthday) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title: s.birthdays.title }} />
        <Text style={[styles.missing, { color: theme.text }]}>
          {birthdays.isLoading ? '' : s.birthdays.loadError}
        </Text>
      </Screen>
    );
  }

  const name = birthday.name;
  // Until the user writes their own, suggest the style's wish in the page's language.
  const suggested = fmt(stringsFor(pageLanguage).surprise.wishes[style], { name });
  const editable = style !== 'simple';
  const text = (editable ? edits[style] : undefined) ?? suggested;
  const paid = STYLE_PRICES[style] > 0;
  const latest = birthday.latest_surprise;

  const send = () => {
    setError(null);
    createSurprise.mutate(
      { wish: text.trim(), style, language: pageLanguage },
      {
        onSuccess: (surprise: Surprise) =>
          void shareLink(fmt(t.shareMessage, { name, url: surprise.url }), surprise.url, t.copied),
        onError: () => setError(t.sendError),
      },
    );
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: fmt(t.title, { name }) }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {latest ? (
          <View style={styles.status} testID="surprise-status">
            <Text style={styles.statusEyebrow}>{t.status}</Text>
            <Text style={styles.statusTitle}>
              {latest.thank_text ? fmt(t.loved, { name }) : fmt(t.waiting, { name })}
            </Text>
            <Text style={styles.statusSub}>
              {birthdayDate(birthday.next_date)} · {plural(t.played, latest.play_count, {}, appLanguage)}
            </Text>
            {latest.thank_text ? (
              <View style={styles.thanks}>
                <Text style={styles.statusEyebrow}>{fmt(t.thanks, { name: name.toUpperCase() })}</Text>
                <Text style={styles.thanksText} testID="surprise-thanks">
                  “{latest.thank_text}”
                </Text>
              </View>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                void shareLink(fmt(t.shareMessage, { name, url: latest.url }), latest.url, t.copied)
              }
              style={styles.shareAgain}
              testID="surprise-share-again"
            >
              <Ionicons name="share-outline" size={18} color={PARTY.cream} />
              <Text style={styles.shareAgainText}>{t.shareAgain}</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={[styles.stage, { backgroundColor: theme.surfaceElevated }]}>
          <View style={styles.ground} />
          {style !== 'simple' ? (
            <View style={StyleSheet.absoluteFill} pointerEvents="none" testID="surprise-confetti">
              <Confetti />
            </View>
          ) : null}
          {style === 'cake' ? (
            <>
              <View style={styles.balloons} pointerEvents="none" testID="surprise-balloons">
                <Balloons width={84} />
              </View>
              <View style={styles.cake} pointerEvents="none" testID="surprise-cake">
                <Cake width={92} />
              </View>
            </>
          ) : null}
          <View style={styles.stageRemi}>
            <Remi pose="hello" size={118} partyHat={style !== 'simple'} accessibilityLabel={null} />
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: theme.surfaceElevated }]}>
          <Text style={[styles.label, { color: theme.text }]}>{t.wishLabel}</Text>
          <TextInput
            value={text}
            onChangeText={(value) => setEdits((current) => ({ ...current, [style]: value }))}
            editable={editable}
            multiline
            maxLength={MAX_WISH}
            accessibilityLabel={t.wishLabel}
            style={[
              styles.wish,
              { borderColor: theme.border, color: theme.text },
              !editable && { backgroundColor: theme.surface },
            ]}
            testID="surprise-wish"
          />
          <View style={styles.wishFooter}>
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                speakAsRemi(text, {}, undefined, {
                  occasion: OCCASION[style],
                  language: pageLanguage === 'en' ? undefined : DEVICE_LANGUAGE[pageLanguage],
                })
              }
              style={[styles.hear, { borderColor: theme.border }]}
              testID="surprise-hear"
            >
              <Ionicons name="play" size={16} color={theme.primaryText} />
              <Text style={[styles.hearText, { color: theme.primaryText }]}>{t.hear}</Text>
            </Pressable>
            {editable ? (
              <Text style={[styles.counter, { color: theme.textMuted }]}>
                {text.length}/{MAX_WISH}
              </Text>
            ) : null}
          </View>
          <Text style={[styles.hint, { color: theme.textMuted }]} testID="surprise-hint">
            {editable ? t.voiceNote : t.simpleNote}
          </Text>
        </View>

        <Text style={[styles.legend, { color: theme.text }]}>{t.style}</Text>
        <View accessibilityRole="radiogroup" style={styles.styles}>
          {(Object.keys(STYLE_PRICES) as Style[]).map((option) => {
            const selected = option === style;
            const price = STYLE_PRICES[option];
            return (
              <Pressable
                key={option}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                onPress={() => setStyle(option)}
                style={[
                  styles.style,
                  { backgroundColor: theme.surfaceElevated, borderColor: selected ? sage.bar : 'transparent' },
                ]}
                testID={`surprise-style-${option}`}
              >
                <View style={[styles.radio, { borderColor: sage.bar }]}>
                  {selected ? <View style={[styles.radioDot, { backgroundColor: sage.bar }]} /> : null}
                </View>
                <View style={styles.styleText}>
                  <Text style={[styles.styleTitle, { color: theme.text }]}>{t.styles[option].title}</Text>
                  <Text style={[styles.styleSub, { color: theme.textMuted }]}>{t.styles[option].sub}</Text>
                </View>
                <View style={styles.priceBox}>
                  <Text style={[styles.price, { color: price ? theme.danger : theme.success }]}>
                    {price ? formatUzs(price, s.common.currency) : t.free}
                  </Text>
                  {price ? <Text style={[styles.soon, { color: theme.textMuted }]}>{t.soon}</Text> : null}
                </View>
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.legend, { color: theme.text }]}>{t.pageLanguage}</Text>
        <View style={styles.languages} accessibilityRole="radiogroup">
          {LANGUAGES.map((option) => {
            const selected = option.code === pageLanguage;
            return (
              <Pressable
                key={option.code}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                onPress={() => setPageLanguage(option.code)}
                style={[
                  styles.language,
                  selected ? { backgroundColor: sage.bar } : { backgroundColor: '#fff', borderColor: theme.border },
                ]}
                testID={`surprise-lang-${option.code}`}
              >
                <Text style={[styles.languageText, { color: selected ? sage.bubble : theme.text }]}>{option.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      <View style={[styles.footer, { backgroundColor: theme.surfaceElevated, borderTopColor: theme.border }]}>
        {error ? (
          <Text style={[styles.error, { color: theme.danger }]} accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}
        <Button
          title={latest ? t.makeNew : t.send}
          onPress={send}
          disabled={paid || !text.trim()}
          loading={createSurprise.isPending}
          testID="surprise-send"
        />
        <Text style={[styles.note, { color: theme.textMuted }]} testID="surprise-note">
          {paid ? t.paidSoon : fmt(t.sendNote, { name })}
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl },
  missing: { padding: spacing.lg, fontFamily: fonts.regular, fontSize: 16 },
  status: { backgroundColor: PARTY.dark, borderRadius: 20, padding: 14, gap: 8 },
  statusEyebrow: { fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.6, color: PARTY.yellow },
  statusTitle: { fontFamily: fonts.bold, fontSize: 18, lineHeight: 23, color: PARTY.cream },
  statusSub: { fontFamily: fonts.regular, fontSize: 13, color: '#DDE6BE' },
  thanks: { gap: 4, paddingTop: 4 },
  thanksText: { fontFamily: fonts.bold, fontSize: 16, color: PARTY.cream },
  shareAgain: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  shareAgainText: { fontFamily: fonts.bold, fontSize: 15, color: PARTY.cream },
  stage: { height: 176, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'flex-end' },
  ground: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 44, backgroundColor: '#DDE6BE' },
  stageRemi: { height: 166, overflow: 'hidden' },
  balloons: { position: 'absolute', left: 22, top: 8 },
  cake: { position: 'absolute', right: 22, bottom: 10 },
  hint: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  card: { borderRadius: 20, padding: 14, gap: 8 },
  label: { fontFamily: fonts.bold, fontSize: 14 },
  wish: {
    minHeight: 136,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fonts.regular,
    fontSize: 16,
    lineHeight: 22,
    textAlignVertical: 'top',
    backgroundColor: '#fff',
  },
  wishFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  hear: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  hearText: { fontFamily: fonts.bold, fontSize: 14 },
  counter: { fontFamily: fonts.regular, fontSize: 12 },
  legend: { fontFamily: fonts.bold, fontSize: 14, marginTop: 4 },
  styles: { gap: 8 },
  style: {
    minHeight: 56,
    borderRadius: 16,
    borderWidth: 2,
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  styleText: { flex: 1 },
  styleTitle: { fontFamily: fonts.bold, fontSize: 15 },
  styleSub: { fontFamily: fonts.regular, fontSize: 13 },
  priceBox: { alignItems: 'flex-end' },
  price: { fontFamily: fonts.bold, fontSize: 14 },
  soon: { fontFamily: fonts.regular, fontSize: 12 },
  languages: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  language: { minHeight: 44, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, justifyContent: 'center' },
  languageText: { fontFamily: fonts.bold, fontSize: 14 },
  footer: { padding: spacing.lg, paddingTop: spacing.md, gap: 6, borderTopWidth: StyleSheet.hairlineWidth },
  error: { fontFamily: fonts.bold, fontSize: 14, textAlign: 'center' },
  note: { fontFamily: fonts.regular, fontSize: 12, textAlign: 'center' },
});
