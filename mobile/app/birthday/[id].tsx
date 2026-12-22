import { Toast } from '@ant-design/react-native';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';

import type { Birthday, Order, Surprise, SurpriseInput } from '@/src/api/types';
import { birthdayDate } from '@/src/birthdays/format';
import { birthdayKeys, useBirthdays, useCreateSurprise } from '@/src/birthdays/useBirthdays';
import { Balloons, Cake, Confetti } from '@/src/components/PartyDecor';
import { PaySheet } from '@/src/components/PaySheet';
import { Remi } from '@/src/components/Remi';
import { SurpriseCard } from '@/src/components/SurpriseCard';
import { Button } from '@/src/components/ui/Button';
import { Screen } from '@/src/components/ui/Screen';
import { fmt, type Language, LANGUAGES, plural, stringsFor, useLanguage, useStrings } from '@/src/i18n';
import { usePaymentProviders } from '@/src/payments/usePayment';
import { fonts, radius, sage, spacing, useTheme } from '@/src/theme';
import { formatUzs } from '@/src/wardrobe/catalog';
import { type Occasion, type SpeakOptions } from '@/src/voice/remiSpeaker';
import { DEFAULT_VOICE_STYLE, VOICE_STYLES, type VoiceStyle } from '@/src/voice/remiVoice';
import { useRemiPlayback } from '@/src/voice/useRemiPlayback';
import { useVoicePrefs } from '@/src/voice/voicePrefs';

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

/** Open Telegram's "share to a chat" screen with the link and a note in the page's language. */
function sendInTelegram(surprise: Surprise, name: string): void {
  const text = fmt(stringsFor(surprise.language as Language).surprise.telegramText, { name });
  const query = `url=${encodeURIComponent(surprise.url)}&text=${encodeURIComponent(text)}`;
  void Linking.openURL(`https://t.me/share/url?${query}`);
}

/** The style's voice, in the page's language. */
function voiceFor(style: Style, language: SurpriseInput['language']): SpeakOptions {
  return { occasion: OCCASION[style], language: language === 'en' ? undefined : DEVICE_LANGUAGE[language] };
}

/** The Remi voice the surprise was sent with (older ones: the default). */
function sentVoice(surprise: Surprise): VoiceStyle {
  const known = VOICE_STYLES.find((option) => option.style === surprise.voice);
  return known ? known.style : DEFAULT_VOICE_STYLE;
}

function surpriseVoice(surprise: Surprise): SpeakOptions {
  const style = (surprise.style in OCCASION ? surprise.style : 'simple') as Style;
  return voiceFor(style, surprise.language as SurpriseInput['language']);
}

/**
 * A friend's birthday surprise. Once one is made (and paid for, for the paid
 * styles) the screen shows the card to send; the editor opens for a new one.
 */
export default function SurpriseScreen() {
  const theme = useTheme();
  const s = useStrings();
  const t = s.surprise;
  const appLanguage = useLanguage((state) => state.language);
  const { id } = useLocalSearchParams<{ id: string }>();
  const birthdays = useBirthdays();
  const birthday = birthdays.data?.find((item) => item.id === id);
  const createSurprise = useCreateSurprise(id ?? '');
  const queryClient = useQueryClient();

  // The user's own wording for the paid styles; the free style is just "Happy birthday".
  const [edits, setEdits] = useState<Partial<Record<Style, string>>>({});
  const [style, setStyle] = useState<Style>('simple');
  const [pageLanguage, setPageLanguage] = useState<SurpriseInput['language']>(appLanguage);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  // Editing a new surprise; otherwise the latest one is shown as a card.
  const [editing, setEditing] = useState(false);
  const playback = useRemiPlayback();
  // Remi's voice from the Today page: the friend hears the wish in it.
  const voiceStyle = useVoicePrefs((state) => state.voiceStyle);
  // Remi goes quiet when the page switches between the editor and the card.
  const showingCard = Boolean(birthday?.latest_surprise) && !editing && !paying;
  const shownBefore = useRef(showingCard);
  const { stop } = playback;
  useEffect(() => {
    if (shownBefore.current !== showingCard) stop();
    shownBefore.current = showingCard;
  }, [showingCard, stop]);
  const providers = usePaymentProviders();
  const paymentsOpen = (providers.data?.providers.length ?? 0) > 0;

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
  const priceText = formatUzs(STYLE_PRICES[style], s.common.currency);

  // Paid: close the sheet and show the new card on this page, ready to send.
  const showPaidCard = (order: Order) => {
    const made = order.surprise;
    if (made) {
      queryClient.setQueryData<Birthday[]>(birthdayKeys.all, (list) =>
        list?.map((item) => (item.id === birthday.id ? { ...item, latest_surprise: made } : item)),
      );
    }
    setPaying(false);
    setEditing(false);
    Toast.success({ content: t.paidReady, duration: 2 });
  };

  const send = () => {
    setError(null);
    if (paid) {
      setPaying(true);
      return;
    }
    createSurprise.mutate(
      { wish: text.trim(), style, language: pageLanguage, voice: voiceStyle },
      {
        onSuccess: () => setEditing(false),
        onError: () => setError(t.sendError),
      },
    );
  };

  // While paying, the sheet stays up until the user taps "See the card".
  if (latest && !editing && !paying) {
    const message = fmt(stringsFor(latest.language as Language).surprise.shareMessage, { name, url: latest.url });
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title: fmt(t.title, { name }) }} />
        <ScrollView contentContainerStyle={styles.content}>
          <SurpriseCard
            surprise={latest}
            name={name}
            playback={playback.state}
            onToggle={() => playback.toggle(latest.wish, surpriseVoice(latest), sentVoice(latest))}
          />
          <View style={[styles.cardStatus, { backgroundColor: theme.surfaceElevated }]} testID="surprise-status">
            <Text style={[styles.cardEyebrow, { color: theme.textMuted }]}>{t.status}</Text>
            <Text style={[styles.cardStatusTitle, { color: theme.text }]}>
              {latest.thank_text ? fmt(t.loved, { name }) : fmt(t.waiting, { name })}
            </Text>
            <Text style={[styles.cardStatusSub, { color: theme.textMuted }]}>
              {birthdayDate(birthday.next_date)} · {plural(t.played, latest.play_count, {}, appLanguage)}
            </Text>
            {latest.thank_text ? (
              <View style={styles.thanks}>
                <Text style={[styles.cardEyebrow, { color: theme.textMuted }]}>
                  {fmt(t.thanks, { name: name.toUpperCase() })}
                </Text>
                <Text style={[styles.thanksText, { color: theme.text }]} testID="surprise-thanks">
                  “{latest.thank_text}”
                </Text>
              </View>
            ) : null}
          </View>
        </ScrollView>
        <View style={[styles.footer, { backgroundColor: theme.surfaceElevated, borderTopColor: theme.border }]}>
          <Button title={t.telegram} onPress={() => sendInTelegram(latest, name)} testID="surprise-telegram" />
          <Button
            title={t.shareOther}
            variant="secondary"
            onPress={() => void shareLink(message, latest.url, t.copied)}
            testID="surprise-share-again"
          />
          <Text style={[styles.note, { color: theme.textMuted }]}>{fmt(t.cardNote, { name })}</Text>
          <Button title={t.makeNew} variant="ghost" onPress={() => setEditing(true)} testID="surprise-new" />
        </View>
      </Screen>
    );
  }

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: fmt(t.title, { name }) }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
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
              accessibilityState={{ busy: playback.state === 'loading' }}
              onPress={() => playback.toggle(text, voiceFor(style, pageLanguage))}
              style={[styles.hear, { borderColor: theme.border }]}
              testID="surprise-hear"
            >
              {playback.state === 'loading' ? (
                <ActivityIndicator size="small" color={theme.primaryText} />
              ) : (
                <Ionicons name={playback.state === 'playing' ? 'stop' : 'play'} size={16} color={theme.primaryText} />
              )}
              <Text style={[styles.hearText, { color: theme.primaryText }]}>
                {playback.state === 'idle' ? t.hear : t.stop}
              </Text>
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
                onPress={() => {
                  playback.stop();
                  setStyle(option);
                }}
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
                  {price && !paymentsOpen ? (
                    <Text style={[styles.soon, { color: theme.textMuted }]}>{t.soon}</Text>
                  ) : null}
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
          title={paid ? fmt(t.payAndSend, { price: priceText }) : t.send}
          onPress={send}
          disabled={(paid && !paymentsOpen) || !text.trim()}
          loading={createSurprise.isPending}
          testID="surprise-send"
        />
        <Text style={[styles.note, { color: theme.textMuted }]} testID="surprise-note">
          {paid ? (paymentsOpen ? t.paidNote : t.paidSoon) : fmt(t.sendNote, { name })}
        </Text>
        {latest ? (
          <Button title={t.backToCard} variant="ghost" onPress={() => setEditing(false)} testID="surprise-back" />
        ) : null}
      </View>
      {paying && style !== 'simple' ? (
        <PaySheet
          input={{
            kind: 'surprise',
            birthday_id: birthday.id,
            style,
            wish: text.trim(),
            language: pageLanguage,
            voice: voiceStyle,
          }}
          price={priceText}
          closeTitle={s.common.close}
          paidTitle={t.ready}
          onPaid={showPaidCard}
          onClose={() => setPaying(false)}
          header={
            <View style={styles.payHeader}>
              <Remi pose="hello" size={72} partyHat accessibilityLabel={null} />
              <View style={styles.payInfo}>
                <Text style={[styles.payTitle, { color: theme.text }]} accessibilityRole="header">
                  {fmt(t.payTitle, { style: t.styles[style].title, name })}
                </Text>
                <Text style={[styles.price, { color: theme.danger, fontSize: 20 }]} testID="buy-price">
                  {priceText}
                </Text>
              </View>
            </View>
          }
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl },
  missing: { padding: spacing.lg, fontFamily: fonts.regular, fontSize: 16 },
  thanks: { gap: 4, paddingTop: 4 },
  cardStatus: { borderRadius: 20, padding: 14, gap: 6 },
  cardEyebrow: { fontFamily: fonts.bold, fontSize: 12, letterSpacing: 0.6 },
  cardStatusTitle: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 22 },
  cardStatusSub: { fontFamily: fonts.regular, fontSize: 13 },
  thanksText: { fontFamily: fonts.bold, fontSize: 16 },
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
  payHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  payInfo: { flex: 1, gap: 4 },
  payTitle: { fontFamily: fonts.bold, fontSize: 20, lineHeight: 26 },
  price: { fontFamily: fonts.bold, fontSize: 14 },
  soon: { fontFamily: fonts.regular, fontSize: 12 },
  languages: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  language: { minHeight: 44, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, justifyContent: 'center' },
  languageText: { fontFamily: fonts.bold, fontSize: 14 },
  footer: { padding: spacing.lg, paddingTop: spacing.md, gap: 6, borderTopWidth: StyleSheet.hairlineWidth },
  error: { fontFamily: fonts.bold, fontSize: 14, textAlign: 'center' },
  note: { fontFamily: fonts.regular, fontSize: 12, textAlign: 'center' },
});
