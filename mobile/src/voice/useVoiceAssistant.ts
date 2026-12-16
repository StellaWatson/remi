import * as Speech from 'expo-speech';
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
  type ExpoSpeechRecognitionErrorCode,
} from 'expo-speech-recognition';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { apiClient } from '@/src/api';
import { ApiError, NetworkError } from '@/src/api/client';
import type { Task } from '@/src/api/types';
import { useAuthStore } from '@/src/auth/authStore';
import { queryClient } from '@/src/query/client';
import { createTask } from '@/src/tasks/actions';
import { taskKeys } from '@/src/tasks/keys';
import { deviceTimezone } from '@/src/utils/validation';
import {
  buildReply,
  isWakeOnly,
  LISTENING_REPLY,
  stripWakePhrase,
  type ProposedTask,
} from '@/src/voice/replies';

/**
 * Push-to-talk voice flow for the listening screen:
 *
 *   speak "Remi is listening" -> listen -> interpret -> speak reply
 *     -> (confirm card) -> save
 *
 * Only one thing uses audio at a time: recognition starts after Remi finishes
 * speaking, and Remi stops speaking before recognition starts again.
 * Nothing is saved until the user confirms.
 */

export type VoicePhase =
  | 'idle' // waiting for a tap
  | 'greeting' // Remi is saying "Remi is listening"
  | 'listening' // microphone on
  | 'thinking' // waiting for /assistant/interpret
  | 'replying' // Remi is speaking its answer
  | 'confirm' // proposal shown, waiting for Confirm / Edit
  | 'saving'
  | 'saved'
  | 'error';

export type VoiceErrorKind = 'unavailable' | 'denied' | 'failed';

export type VoiceState = {
  phase: VoicePhase;
  /** Live transcript of what the user is saying. */
  transcript: string;
  /** What Remi says/shows in the bubble. */
  bubble: string;
  speaking: boolean;
  /** Tasks waiting for Confirm (one, or several from one sentence). */
  proposals: ProposedTask[];
  errorKind: VoiceErrorKind | null;
  /** True while Remi is listening for the answer to its own question. */
  answering: boolean;
};

/** The server accepts up to 500 characters of previous context. */
const MAX_CONTEXT = 500;

const LANGUAGE = 'en-US';

/** How long a pause may last before Remi decides you have finished talking. */
export const SILENCE_MS = 3000;
/** How long Remi waits for the first word before giving up. */
export const NO_SPEECH_MS = 8000;
/** Hard cap on one listening session. */
export const MAX_LISTEN_MS = 30000;
/** iOS repeats the whole utterance in each result; Android and web send segments. */
function resultsAreCumulative(): boolean {
  return Platform.OS === 'ios';
}

function joinTranscript(...parts: string[]): string {
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ');
}

function speechErrorMessage(code: ExpoSpeechRecognitionErrorCode, message: string): string {
  switch (code) {
    case 'no-speech':
    case 'speech-timeout':
      return 'I didn’t hear anything. Tap me and try again.';
    case 'audio-capture':
      return 'I can’t reach the microphone. Is another app using it?';
    case 'network':
      return 'Speech recognition needs a connection right now. Try again, or type instead.';
    case 'language-not-supported':
      return 'This device can’t recognise English speech yet.';
    case 'busy':
      return 'The microphone is busy. Try again in a moment.';
    default:
      return message ? `Something went wrong: ${message}` : 'Something went wrong. Try again.';
  }
}

export function useVoiceAssistant({ autoStart = true }: { autoStart?: boolean } = {}) {
  const user = useAuthStore((state) => state.user);
  const timeZone = user?.timezone ?? deviceTimezone();

  const [state, setState] = useState<VoiceState>({
    phase: 'idle',
    transcript: '',
    bubble: LISTENING_REPLY,
    speaking: false,
    proposals: [],
    errorKind: null,
    answering: false,
  });
  const phaseRef = useRef<VoicePhase>('idle');
  const mounted = useRef(true);
  // One listening session: finished segments + the words still being spoken.
  const handled = useRef(false);
  const finalText = useRef('');
  const interimText = useRef('');
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const maxTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // What the user said before Remi asked a question; sent with the answer.
  const followUp = useRef<string | null>(null);
  // Set after handleUtterance is defined (the timers need it).
  const finishRef = useRef<() => void>(() => {});

  const update = useCallback((patch: Partial<VoiceState>) => {
    if (!mounted.current) return;
    if (patch.phase) phaseRef.current = patch.phase;
    setState((previous) => ({ ...previous, ...patch }));
  }, []);

  /** Speaks and resolves when finished (or after a safety timeout). */
  const say = useCallback(
    (text: string) =>
      new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          update({ speaking: false });
          resolve();
        };
        // Some engines never fire onDone (for example, no voices installed).
        const timer = setTimeout(finish, Math.max(2500, text.length * 90));
        update({ speaking: true });
        Speech.stop();
        Speech.speak(text, {
          language: LANGUAGE,
          onDone: finish,
          onStopped: finish,
          onError: finish,
        });
      }),
    [update],
  );

  const clearTimers = useCallback(() => {
    if (silenceTimer.current) clearTimeout(silenceTimer.current);
    if (maxTimer.current) clearTimeout(maxTimer.current);
    silenceTimer.current = null;
    maxTimer.current = null;
  }, []);

  /** (Re)arms the "user has stopped talking" timer. */
  const armSilenceTimer = useCallback(
    (ms: number) => {
      if (silenceTimer.current) clearTimeout(silenceTimer.current);
      silenceTimer.current = setTimeout(() => finishRef.current(), ms);
    },
    [],
  );

  /** Opens the mic. `question` keeps Remi's question on screen while answering. */
  const startRecognition = useCallback((question?: string) => {
    handled.current = false;
    finalText.current = '';
    interimText.current = '';
    clearTimers();
    update({
      phase: 'listening',
      transcript: '',
      bubble: question ?? LISTENING_REPLY,
      answering: Boolean(question),
    });
    // continuous: the recogniser keeps going through pauses; we decide when the
    // user is done (SILENCE_MS without new words, or a tap on Remi).
    ExpoSpeechRecognitionModule.start({
      lang: LANGUAGE,
      interimResults: true,
      continuous: true,
    });
    armSilenceTimer(NO_SPEECH_MS);
    maxTimer.current = setTimeout(() => finishRef.current(), MAX_LISTEN_MS);
  }, [armSilenceTimer, clearTimers, update]);

  const listen = useCallback(async () => {
    Speech.stop();
    ExpoSpeechRecognitionModule.abort();
    // A pending question (followUp) survives: tapping Remi is a way to answer it.
    update({ proposals: [], errorKind: null, transcript: '' });

    if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
      const bubble = 'Speech recognition isn’t available here. Try Chrome, or type instead.';
      update({ phase: 'error', errorKind: 'unavailable', bubble });
      return;
    }
    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!permission.granted) {
      update({
        phase: 'error',
        errorKind: 'denied',
        bubble: 'I need microphone access to hear you. Turn it on in settings, or type instead.',
      });
      return;
    }

    update({ phase: 'greeting', bubble: LISTENING_REPLY });
    await say(LISTENING_REPLY);
    if (phaseRef.current === 'greeting') {
      startRecognition();
    }
  }, [say, startRecognition, update]);

  /** Handles one finished utterance (spoken or typed). */
  const handleUtterance = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text) {
        update({ phase: 'idle', bubble: 'I didn’t hear anything. Tap me and try again.' });
        return;
      }

      // "Hey Remi" on its own: answer and keep listening.
      if (isWakeOnly(text)) {
        update({ phase: 'greeting', bubble: LISTENING_REPLY, transcript: text });
        await say(LISTENING_REPLY);
        if (phaseRef.current === 'greeting') startRecognition();
        return;
      }

      const request = stripWakePhrase(text);
      const previous = followUp.current;
      update({ phase: 'thinking', transcript: text, bubble: 'Let me think…', answering: false });
      try {
        const interpretation = await apiClient.interpret(request, timeZone, new Date(), previous);
        const tasks = queryClient.getQueryData<Task[]>(taskKeys.all) ?? [];
        // The saved utterance is the whole exchange ("remind me at 5" + "call mom").
        const utterance = previous ? `${previous} ${request}` : request;
        const reply = buildReply(interpretation, utterance, { tasks, timeZone });
        followUp.current = reply.expectsAnswer ? utterance.slice(-MAX_CONTEXT) : null;
        update({
          phase: reply.proposals.length > 0 ? 'confirm' : 'replying',
          bubble: reply.say,
          proposals: reply.proposals,
        });
        await say(reply.say);
        if (phaseRef.current === 'replying') {
          if (reply.expectsAnswer) {
            // Remi asked something: listen for the answer without another tap.
            startRecognition(reply.say);
          } else {
            update({ phase: 'idle' });
          }
        }
      } catch (error) {
        const bubble =
          error instanceof NetworkError
            ? 'I can’t reach the server right now. Try again in a moment.'
            : error instanceof ApiError
              ? `I couldn’t understand that: ${error.detail}`
              : 'Something went wrong. Try again.';
        update({ phase: 'error', errorKind: 'failed', bubble });
        await say(bubble);
      }
    },
    [say, startRecognition, timeZone, update],
  );

  const heardSoFar = () => joinTranscript(finalText.current, interimText.current);

  /** Ends the listening session once and hands what was heard to the assistant. */
  const finishListening = useCallback(() => {
    if (handled.current || phaseRef.current !== 'listening') return;
    handled.current = true;
    clearTimers();
    ExpoSpeechRecognitionModule.abort();
    void handleUtterance(joinTranscript(finalText.current, interimText.current));
  }, [clearTimers, handleUtterance]);
  useEffect(() => {
    finishRef.current = finishListening;
  }, [finishListening]);

  useSpeechRecognitionEvent('result', (event) => {
    if (handled.current) return;
    const transcript = event.results[0]?.transcript ?? '';
    if (resultsAreCumulative()) {
      // iOS reports the whole utterance so far in every result.
      interimText.current = transcript;
    } else if (event.isFinal) {
      // Android and web report one finished segment at a time.
      finalText.current = joinTranscript(finalText.current, transcript);
      interimText.current = '';
    } else {
      interimText.current = transcript;
    }
    update({ transcript: heardSoFar() });
    armSilenceTimer(SILENCE_MS);
  });

  useSpeechRecognitionEvent('error', (event) => {
    if (event.error === 'aborted' || handled.current) return;
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      handled.current = true;
      clearTimers();
      update({
        phase: 'error',
        errorKind: 'denied',
        bubble: 'I need microphone access to hear you. Turn it on in settings, or type instead.',
      });
      return;
    }
    if ((event.error === 'no-speech' || event.error === 'speech-timeout') && heardSoFar()) {
      finishListening();
      return;
    }
    handled.current = true;
    clearTimers();
    update({ phase: 'error', errorKind: 'failed', bubble: speechErrorMessage(event.error, event.message) });
  });

  useSpeechRecognitionEvent('end', () => {
    // The recogniser stopped by itself (some engines end even in continuous mode).
    finishListening();
  });

  /** "I'm done": stop listening now and use whatever was heard. */
  const stopListening = useCallback(() => {
    finishListening();
  }, [finishListening]);

  /** Stops everything (leaving the screen, or Cancel). */
  const cancel = useCallback(() => {
    handled.current = true;
    followUp.current = null;
    clearTimers();
    Speech.stop();
    ExpoSpeechRecognitionModule.abort();
    update({ phase: 'idle', proposals: [], speaking: false, answering: false });
  }, [clearTimers, update]);

  const submitText = useCallback(
    (text: string) => {
      Speech.stop();
      handled.current = true;
      clearTimers();
      ExpoSpeechRecognitionModule.abort();
      void handleUtterance(text);
    },
    [clearTimers, handleUtterance],
  );

  const confirm = useCallback(async () => {
    const pending = state.proposals;
    if (pending.length === 0) return;
    update({ phase: 'saving' });
    // Save one by one; if one fails, keep it (and the rest) on the card to retry.
    for (let index = 0; index < pending.length; index += 1) {
      try {
        await createTask(pending[index].input);
      } catch (error) {
        const bubble = error instanceof ApiError ? error.detail : 'I couldn’t save that. Try again.';
        update({ phase: 'confirm', bubble, proposals: pending.slice(index) });
        return;
      }
    }
    followUp.current = null;
    const done = pending.length === 1 ? 'Saved! I’ll remind you.' : `Saved all ${pending.length}! I’ll remind you.`;
    update({ phase: 'saved', proposals: [], bubble: done });
    await say(done);
  }, [say, state.proposals, update]);

  /** Drops one task from a multi-task card before confirming. */
  const removeProposal = useCallback(
    (index: number) => {
      const rest = state.proposals.filter((_, i) => i !== index);
      if (rest.length === 0) {
        update({ phase: 'idle', proposals: [], bubble: 'Okay, nothing to save.' });
      } else {
        update({ proposals: rest });
      }
    },
    [state.proposals, update],
  );

  useEffect(() => {
    mounted.current = true;
    if (autoStart) {
      void listen();
    }
    return () => {
      mounted.current = false;
      if (silenceTimer.current) clearTimeout(silenceTimer.current);
      if (maxTimer.current) clearTimeout(maxTimer.current);
      Speech.stop();
      ExpoSpeechRecognitionModule.abort();
    };
    // Start once when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { ...state, listen, stopListening, cancel, confirm, removeProposal, submitText };
}
