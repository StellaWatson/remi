import { Icon } from '@ant-design/react-native';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DayPlanCard } from '@/src/components/DayPlanCard';
import { Remi, type RemiPose } from '@/src/components/Remi';
import { Button } from '@/src/components/ui/Button';
import { fmt, plural, useStrings, type Strings } from '@/src/i18n';
import { fonts, radius, spacing, useTheme } from '@/src/theme';
import { useAuthStore } from '@/src/auth/authStore';
import { deviceTimezone } from '@/src/utils/validation';
import { useVoiceAssistant, type VoicePhase } from '@/src/voice/useVoiceAssistant';
import { useVoicePrefs } from '@/src/voice/voicePrefs';
import { SageBackground } from '@/src/components/SageBackground';
import { useRemiOutfit } from '@/src/wardrobe/useRemiOutfit';

export { LISTENING_REPLY } from '@/src/voice/replies';

function poseFor(phase: VoicePhase, speaking: boolean): RemiPose {
  if (speaking) return 'speaking';
  switch (phase) {
    case 'greeting':
    case 'listening':
    case 'thinking':
      return 'listening';
    case 'error':
      return 'empty';
    default:
      return 'hello';
  }
}

function statusFor(phase: VoicePhase, answering: boolean, s: Strings): string {
  switch (phase) {
    case 'listening':
      return answering ? s.voice.statusAnswer : s.voice.statusListening;
    case 'greeting':
      return s.voice.statusStarting;
    case 'thinking':
      return s.voice.statusThinking;
    case 'saving':
      return s.voice.statusSaving;
    default:
      return s.voice.statusIdle;
  }
}

/**
 * Talk to Remi (push-to-talk). Opening the screen starts listening right away:
 * Remi says "Remi is listening", hears the request, answers out loud, and shows
 * a confirmation card before anything is saved.
 */
export default function ListeningScreen() {
  const theme = useTheme();
  const s = useStrings();
  const t = s.voice;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const voice = useVoiceAssistant();
  const { outfit } = useRemiOutfit();
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');
  const timeZone = useAuthStore((state) => state.user?.timezone) ?? deviceTimezone();
  const muted = useVoicePrefs((state) => state.planReadoutMuted);
  const setMuted = useVoicePrefs((state) => state.setPlanReadoutMuted);

  const close = () => {
    voice.cancel();
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  const onMicPress = () => {
    if (voice.phase === 'listening') {
      voice.stopListening();
    } else if (voice.phase === 'greeting') {
      voice.cancel();
    } else {
      void voice.listen();
    }
  };

  const sendTyped = () => {
    const text = typed.trim();
    if (!text) return;
    setTyped('');
    voice.submitText(text);
  };

  const edit = () => {
    // Edit opens the full form, so it is offered for a single task only.
    const proposal = voice.proposals.length === 1 ? voice.proposals[0] : null;
    if (!proposal) return;
    voice.cancel();
    router.replace({
      pathname: '/task/new',
      params: { title: proposal.title, due: proposal.input.due_at ?? '', notes: proposal.input.notes ?? '' },
    });
  };

  const savePlan = async () => {
    // Nothing is saved before this tap. Afterwards, show the updated list.
    if (await voice.savePlan()) {
      router.replace('/');
    }
  };

  const toggleMute = () => {
    if (!muted && voice.speaking) voice.togglePlanReadout(); // stop reading now
    setMuted(!muted);
  };

  const listening = voice.phase === 'listening';
  const busy = voice.phase === 'thinking' || voice.phase === 'saving';
  const proposals = voice.proposals;
  const many = proposals.length > 1;
  const showCard = proposals.length > 0 && (voice.phase === 'confirm' || voice.phase === 'saving');
  const showPlan = voice.plan !== null && (voice.phase === 'confirm' || voice.phase === 'saving');
  // Smaller Remi when the card or keyboard needs the room.
  const k = showPlan ? 0.45 : showCard || typing ? 0.6 : 1;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.screen, { backgroundColor: theme.background }]}
    >
      <SageBackground />
      <View style={[styles.topBar, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.close}
          onPress={close}
          hitSlop={8}
          style={styles.close}
          testID="close-listening"
        >
          <Icon name="close" size={24} color={theme.textMuted} />
        </Pressable>
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.stage}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.bubbleWrap}>
          <View
            accessibilityRole="text"
            accessibilityLiveRegion="polite"
            style={[styles.bubble, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }]}
            testID="remi-bubble"
          >
            {busy ? <ActivityIndicator size="small" color={theme.primaryText} /> : null}
            <Text style={[styles.bubbleText, { color: theme.text }]}>{voice.bubble}</Text>
          </View>
          <View style={[styles.tail, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }]} />
        </View>

        <View style={{ width: 290 * k, height: 290 * k, alignItems: 'center', justifyContent: 'flex-end' }}>
          <View
            style={[
              styles.ring,
              styles.ringOuter,
              { width: 280 * k, height: 280 * k, top: 10 * k },
              listening && styles.ringOuterActive,
            ]}
          />
          <View
            style={[
              styles.ring,
              styles.ringInner,
              { width: 214 * k, height: 214 * k, top: 43 * k },
              listening && styles.ringInnerActive,
            ]}
          />
          <Remi pose={poseFor(voice.phase, voice.speaking)} size={Math.round(190 * k)} outfit={outfit} />
        </View>

        {voice.transcript ? (
          <Text style={[styles.transcript, { color: theme.textMuted }]} testID="transcript">
            “{voice.transcript}”
          </Text>
        ) : null}

        {showPlan && voice.plan ? (
          <DayPlanCard
            plan={voice.plan}
            timeZone={timeZone}
            saving={voice.phase === 'saving'}
            speaking={voice.speaking}
            muted={muted}
            onAdjust={voice.adjustPlanItem}
            onMove={voice.movePlanItem}
            onToggle={voice.togglePlanItem}
            onReadout={voice.togglePlanReadout}
            onToggleMute={toggleMute}
            onCancel={voice.cancel}
            onSave={() => void savePlan()}
          />
        ) : null}

        {showCard ? (
          <View
            style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
            testID="confirm-card"
          >
            <Text style={[styles.cardLabel, { color: theme.textSubtle }]}>
              {many ? plural(t.newReminders, proposals.length) : t.newReminder}
            </Text>
            {proposals.map((proposal, index) => (
              <View
                key={`${index}-${proposal.title}`}
                style={[
                  styles.cardRow,
                  index > 0 && styles.cardRowDivider,
                  index > 0 && { borderTopColor: theme.border },
                ]}
                testID="confirm-row"
              >
                <View style={styles.flex}>
                  {proposal.category ? (
                    <Text
                      style={[styles.category, { color: theme.primaryText, borderColor: theme.border }]}
                      testID="proposal-category"
                    >
                      {proposal.category}
                    </Text>
                  ) : null}
                  <Text style={[styles.cardTitle, { color: theme.text }]}>{proposal.title}</Text>
                  <View style={styles.cardWhen}>
                    <Icon name="clock-circle" size={14} color={theme.textMuted} />
                    <Text style={[styles.cardWhenText, { color: theme.textMuted }]}>
                      {proposal.when ?? t.noTime}
                      {proposal.duration ? ` · ${proposal.duration}` : ''}
                    </Text>
                  </View>
                </View>
                {many ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={fmt(t.remove, { title: proposal.title })}
                    onPress={() => voice.removeProposal(index)}
                    disabled={busy}
                    hitSlop={8}
                    style={styles.removeRow}
                    testID="remove-proposal"
                  >
                    <Icon name="close" size={18} color={theme.textMuted} />
                  </Pressable>
                ) : null}
              </View>
            ))}
            <View style={styles.cardActions}>
              <View style={styles.cardButton}>
                {many ? (
                  <Button title={t.cancel} variant="secondary" onPress={voice.cancel} disabled={busy} />
                ) : (
                  <Button title={t.edit} variant="secondary" onPress={edit} disabled={busy} />
                )}
              </View>
              <View style={styles.cardButton}>
                <Button title={many ? t.saveAll : t.confirm} onPress={() => void voice.confirm()} loading={voice.phase === 'saving'} />
              </View>
            </View>
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 18) + spacing.md }]}>
        {typing ? (
          <View style={[styles.typeRow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <TextInput
              value={typed}
              onChangeText={setTyped}
              onSubmitEditing={sendTyped}
              placeholder={t.typePlaceholder}
              placeholderTextColor={theme.textSubtle}
              returnKeyType="send"
              autoFocus
              accessibilityLabel={t.typeLabel}
              style={[styles.typeInput, { color: theme.text }]}
              testID="type-input"
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t.send}
              onPress={sendTyped}
              style={styles.send}
              testID="type-send"
            >
              <Icon name="send" size={20} color={theme.primaryText} />
            </Pressable>
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={listening ? t.stopListening : t.talk}
          accessibilityState={{ busy }}
          onPress={onMicPress}
          disabled={busy}
          testID="mic-button"
          style={({ pressed }) => [
            styles.remiButton,
            listening && styles.remiButtonActive,
            { opacity: pressed || busy ? 0.7 : 1 },
          ]}
        >
          <View style={styles.remiClip}>
            <Remi pose="listening" size={46} accessibilityLabel={null} />
          </View>
        </Pressable>
        <Text style={[styles.status, { color: theme.textMuted }]}>{statusFor(voice.phase, voice.answering, s)}</Text>

        <Pressable
          accessibilityRole="button"
          onPress={() => setTyping((value) => !value)}
          hitSlop={8}
          style={styles.typeToggle}
          testID="type-toggle"
        >
          <Text style={[styles.typeToggleText, { color: theme.primaryText }]}>
            {typing ? t.hideKeyboard : t.typeInstead}
          </Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  topBar: {
    paddingHorizontal: spacing.sm,
    flexDirection: 'row',
  },
  close: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: {
    flex: 1,
  },
  stage: {
    flexGrow: 1,
    paddingVertical: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 20,
    paddingHorizontal: spacing.lg,
  },
  bubbleWrap: {
    alignItems: 'center',
    maxWidth: 340,
  },
  bubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#1E260E',
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  bubbleText: {
    flexShrink: 1,
    fontSize: 18,
    lineHeight: 25,
    fontFamily: fonts.bold,
    textAlign: 'center',
  },
  tail: {
    width: 14,
    height: 14,
    marginTop: -8,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    transform: [{ rotate: '45deg' }],
  },
  ring: {
    position: 'absolute',
    borderRadius: 999,
    borderWidth: 1,
  },
  ringOuter: {
    borderColor: 'rgba(47,58,28,0.18)',
  },
  ringOuterActive: {
    borderColor: 'rgba(94,118,32,0.55)',
    borderWidth: 2,
  },
  ringInner: {
    borderColor: 'rgba(47,58,28,0.28)',
  },
  ringInnerActive: {
    borderColor: 'rgba(94,118,32,0.9)',
    borderWidth: 2,
  },
  transcript: {
    fontSize: 16,
    fontFamily: fonts.light,
    lineHeight: 22,
    fontStyle: 'italic',
    textAlign: 'center',
    maxWidth: 340,
  },
  card: {
    alignSelf: 'stretch',
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.lg,
    gap: 6,
  },
  cardLabel: {
    fontSize: 12,
    fontFamily: fonts.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 6,
  },
  cardRowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  removeRow: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  category: {
    alignSelf: 'flex-start',
    fontSize: 12,
    fontFamily: fonts.bold,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginBottom: 4,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  cardTitle: {
    fontSize: 18,
    fontFamily: fonts.bold,
  },
  cardWhen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cardWhenText: {
    fontSize: 15,
    fontFamily: fonts.light,
  },
  cardActions: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  cardButton: {
    flex: 1,
  },
  bottom: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  typeRow: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingLeft: spacing.md,
    marginBottom: spacing.sm,
  },
  typeInput: {
    flex: 1,
    fontSize: 16,
    fontFamily: fonts.light,
    minHeight: 48,
    outlineWidth: 0,
  },
  send: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  remiButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#2F3A1C',
    borderWidth: 2,
    borderColor: 'rgba(236,239,208,0.7)',
    shadowColor: '#1E260E',
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 0 },
    elevation: 10,
  },
  remiButtonActive: {
    borderColor: '#ECEFD0',
    shadowColor: '#ECEFD0',
    shadowOpacity: 0.95,
    shadowRadius: 18,
  },
  remiClip: {
    flex: 1,
    borderRadius: 30,
    overflow: 'hidden',
    alignItems: 'center',
    paddingTop: 3,
  },
  status: {
    fontSize: 13,
    fontFamily: fonts.regular,
  },
  typeToggle: {
    minHeight: 32,
    justifyContent: 'center',
  },
  typeToggleText: {
    fontSize: 14,
    fontFamily: fonts.bold,
  },
});
