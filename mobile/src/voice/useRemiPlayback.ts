import { useCallback, useEffect, useRef, useState } from 'react';

import { type SpeakOptions, speakAsRemi, stopSpeaking } from '@/src/voice/remiSpeaker';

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

  const play = useCallback((text: string, options?: SpeakOptions) => {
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
      undefined,
      options,
    );
  }, []);

  const toggle = useCallback(
    (text: string, options?: SpeakOptions) => (state === 'idle' ? play(text, options) : stop()),
    [state, play, stop],
  );

  // Leaving the screen stops Remi.
  useEffect(
    () => () => {
      if (run.current > 0) stopSpeaking();
    },
    [],
  );

  return { state, toggle, stop };
}
