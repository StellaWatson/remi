import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SwitchRow } from '@/src/components/ui/Ant';
import { Button } from '@/src/components/ui/Button';
import { fonts, radius, sage, spacing, useTheme } from '@/src/theme';
import { speakAsRemi, stopSpeaking } from '@/src/voice/remiSpeaker';
import {
  loadVoices,
  NATURAL_VOICE_NAMES,
  VOICE_SAMPLE,
  VOICE_STYLES,
  type SpeechVoice,
  type VoiceStyle,
} from '@/src/voice/remiVoice';
import { useVoicePrefs } from '@/src/voice/voicePrefs';

type Props = {
  visible: boolean;
  onClose: () => void;
};

/**
 * Bottom sheet to choose Remi's voice. Tapping a voice selects it and plays a
 * short sample, so the user hears the difference right away.
 */
export function VoicePickerSheet({ visible, onClose }: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const selected = useVoicePrefs((state) => state.voiceStyle);
  const setVoiceStyle = useVoicePrefs((state) => state.setVoiceStyle);
  const natural = useVoicePrefs((state) => state.naturalVoice);
  const setNatural = useVoicePrefs((state) => state.setNaturalVoice);
  const [voices, setVoices] = useState<Record<VoiceStyle, SpeechVoice> | null>(null);
  const [playing, setPlaying] = useState<VoiceStyle | null>(null);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    void loadVoices().then((result) => {
      if (active) setVoices(result);
    });
    return () => {
      active = false;
    };
  }, [visible]);

  const close = () => {
    stopSpeaking();
    setPlaying(null);
    onClose();
  };

  const choose = (style: VoiceStyle, mood: 'Cheerful' | 'Normal') => {
    setVoiceStyle(style);
    setPlaying(style);
    const done = () => setPlaying((current) => (current === style ? null : current));
    // Samples are the same for everyone, so the server keeps them.
    speakAsRemi(VOICE_SAMPLE[mood], { onDone: done }, style, { fixed: true });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <Pressable
        style={[styles.backdrop, { backgroundColor: theme.overlay }]}
        onPress={close}
        accessibilityLabel="Close voice picker"
        testID="voice-backdrop"
      />
      <View
        style={[
          styles.sheet,
          { backgroundColor: theme.surfaceElevated, paddingBottom: Math.max(insets.bottom, spacing.lg) },
        ]}
        testID="voice-picker"
      >
        <View style={[styles.handle, { backgroundColor: theme.borderStrong }]} />
        <Text style={[styles.title, { color: theme.text }]}>Remi’s voice</Text>
        <Text style={[styles.subtitle, { color: theme.textMuted }]}>
          Tap a voice to hear it. Remi uses it for every reply and reminder.
        </Text>

        <View style={[styles.naturalRow, { borderColor: theme.border }]}>
          <SwitchRow
            label="Natural voice"
            description={
              natural
                ? 'Human-like AI voice made by Google Gemini. Needs internet; the first time a sentence is said it takes a few seconds.'
                : 'Using your phone’s built-in voice: instant and offline, but more robotic.'
            }
            checked={natural}
            onChange={setNatural}
          />
        </View>

        <View style={styles.grid}>
          {VOICE_STYLES.map(({ style, gender, mood }) => {
            const active = style === selected;
            const info = voices?.[style];
            const detail = natural
              ? `${NATURAL_VOICE_NAMES[style]} · natural`
              : !voices
              ? 'Loading voices…'
              : info?.approximate
                ? `No ${gender === 'man' ? 'male' : 'female'} voice here, pitch changed`
                : (info?.voiceName ?? '');
            const fg = active ? sage.bubble : theme.text;
            return (
              <Pressable
                key={style}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                accessibilityLabel={`${gender === 'man' ? 'Man' : 'Woman'}, ${mood.toLowerCase()} voice`}
                onPress={() => choose(style, mood)}
                style={({ pressed }) => [
                  styles.option,
                  {
                    backgroundColor: active ? sage.bar : theme.surface,
                    borderColor: active ? sage.bar : theme.border,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
                testID={`voice-${style}`}
              >
                <View style={styles.optionTop}>
                  <Ionicons name={gender === 'man' ? 'man-outline' : 'woman-outline'} size={26} color={fg} />
                  {playing === style ? (
                    <Ionicons name="volume-high" size={18} color={fg} />
                  ) : active ? (
                    <Ionicons name="checkmark-circle" size={20} color={fg} />
                  ) : null}
                </View>
                <Text style={[styles.optionTitle, { color: fg }]}>{gender === 'man' ? 'Man' : 'Woman'}</Text>
                <Text style={[styles.optionMood, { color: active ? sage.bubble : theme.primaryText }]}>
                  {mood === 'Cheerful' ? 'Cheerful' : 'Normal'}
                </Text>
                <Text
                  style={[styles.optionDetail, { color: active ? sage.barIcon : theme.textSubtle }]}
                  numberOfLines={2}
                  testID={`voice-detail-${style}`}
                >
                  {detail}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Button title="Done" onPress={close} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: radius.lg + 8,
    borderTopRightRadius: radius.lg + 8,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.md,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  title: {
    fontSize: 22,
    fontFamily: fonts.bold,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: fonts.regular,
    marginTop: -spacing.sm,
  },
  naturalRow: {
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  option: {
    flexBasis: '47%',
    flexGrow: 1,
    minHeight: 120,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    gap: 2,
  },
  optionTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  optionTitle: {
    fontSize: 17,
    fontFamily: fonts.bold,
  },
  optionMood: {
    fontSize: 14,
    fontFamily: fonts.bold,
  },
  optionDetail: {
    fontSize: 12,
    fontFamily: fonts.regular,
    marginTop: 2,
  },
});
