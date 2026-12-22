import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import type { Surprise } from '@/src/api/types';
import { PARTY } from '@/src/birthdays/format';
import { Balloons, Cake, Confetti } from '@/src/components/PartyDecor';
import { Remi } from '@/src/components/Remi';
import { fmt, stringsFor, useStrings } from '@/src/i18n';
import type { Language } from '@/src/i18n';
import { fonts, spacing } from '@/src/theme';
import type { PlaybackState } from '@/src/voice/useRemiPlayback';

type Props = {
  surprise: Surprise;
  /** The friend's name. */
  name: string;
  /** Whether Remi is saying the wish now. */
  playback: PlaybackState;
  /** Play the wish, or stop it while it plays. */
  onToggle: () => void;
};

/**
 * The birthday card as the friend will see it: in the page's language, with the
 * style's party hat, confetti, cake and balloons, and Remi's voice.
 */
export function SurpriseCard({ surprise, name, playback, onToggle }: Props) {
  const s = useStrings();
  const page = stringsFor(surprise.language as Language).surprise;
  const festive = surprise.style !== 'simple';
  return (
    <View style={styles.card} testID="surprise-card">
      {festive ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Confetti />
        </View>
      ) : null}
      <Text style={[styles.title, styles.front]} accessibilityRole="header">
        {fmt(page.wishes.simple, { name })}
      </Text>
      <View style={[styles.stage, styles.front]}>
        {surprise.style === 'cake' ? <Balloons width={64} /> : null}
        <Remi pose="hello" size={112} partyHat={festive} accessibilityLabel={null} />
        {surprise.style === 'cake' ? <Cake width={74} /> : null}
      </View>
      <View style={[styles.wishBox, styles.front]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={playback === 'idle' ? s.surprise.hear : s.surprise.stop}
          accessibilityState={{ busy: playback === 'loading' }}
          onPress={onToggle}
          style={styles.play}
          testID="surprise-card-hear"
        >
          {playback === 'loading' ? (
            <ActivityIndicator color={PARTY.dark} testID="surprise-card-loading" />
          ) : (
            <Ionicons name={playback === 'playing' ? 'stop' : 'play'} size={22} color={PARTY.dark} />
          )}
        </Pressable>
        <Text style={styles.wish} testID="surprise-card-wish">
          “{surprise.wish}”
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: PARTY.dark,
    borderRadius: 24,
    padding: spacing.lg,
    gap: spacing.md,
    overflow: 'hidden',
  },
  // Above the confetti, which is drawn across the whole card.
  front: { position: 'relative', zIndex: 1 },
  title: { fontFamily: fonts.bold, fontSize: 24, lineHeight: 30, color: PARTY.cream, textAlign: 'center' },
  stage: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 4 },
  wishBox: {
    backgroundColor: PARTY.cream,
    borderRadius: 18,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  play: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: PARTY.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wish: { flex: 1, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: PARTY.dark },
});
