import { useCallback, useEffect, useRef, useState } from 'react';

import { type SpeakOptions, speakAsRemi, stopSpeaking } from '@/src/voice/remiSpeaker';
import type { VoiceStyle } from '@/src/voice/remiVoice';

export type PlaybackState = 'idle' | 'loading' | 'playing';

/**
 * A play/stop control for one thing Remi says: tap to play, tap again to stop.
 * "loading" covers the moment Remi's natural voice is being fetched.
 */
export function useRemiPlayback() {
  const [state, setState] = useState<PlaybackState>('idle');
  // Each play gets a number so a stopped one can't reset a newer one.
  const run = useRef(0);

  const stop = useCallback(() => {
    run.current += 1;
    stopSpeaking();
    setState('idle');
  }, []);

  // `voice`: a surprise plays in the voice it was sent with; default is the chosen one.
  const play = useCallback((text: string, options?: SpeakOptions, voice?: VoiceStyle) => {
    const mine = ++run.current;
    setState('loading');
    speakAsRemi(
      text,
      {
        onStart: () => {
          if (run.current === mine) setState('playing');
        },
        onDone: () => {
          if (run.current === mine) setState('idle');
        },
      },
      voice,
      options,
    );
  }, []);

  const toggle = useCallback(
    (text: string, options?: SpeakOptions, voice?: VoiceStyle) =>
      state === 'idle' ? play(text, options, voice) : stop(),
    [state, play, stop],
  );

  // Leaving the screen stops Remi.
  useEffect(
    () => () => {
      if (run.current > 0) stopSpeaking();
    },
    [],
  );

  return { state, play, toggle, stop };
}
