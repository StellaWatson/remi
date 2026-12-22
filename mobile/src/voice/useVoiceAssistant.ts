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
import { fmt, stringsFor, useLanguage, type Language, type Strings } from '@/src/i18n';
import { queryClient } from '@/src/query/client';
import { createTask } from '@/src/tasks/actions';
import { taskKeys } from '@/src/tasks/keys';
import { deviceTimezone } from '@/src/utils/validation';
import {
  adjustMinutes,
  moveItem,
  planToTaskInputs,
  spokenPlanSummary,
  toggleSkip,
  type DayPlanDraft,
} from '@/src/voice/dayPlan';
import {
  buildReply,
  isWakeOnly,
  stripWakePhrase,
  type ProposedTask,
} from '@/src/voice/replies';
import { speakAsRemi, stopSpeaking } from '@/src/voice/remiSpeaker';
import { useVoicePrefs } from '@/src/voice/voicePrefs';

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
  | 'confirm' // proposal or day plan shown, waiting for Confirm / Save plan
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
  /** Remi's proposed day plan while the user reviews and tweaks it. */
  plan: DayPlanDraft | null;
  errorKind: VoiceErrorKind | null;
  /** True while Remi is listening for the answer to its own question. */
  answering: boolean;
};

/** The server accepts up to 500 characters of previous context. */
const MAX_CONTEXT = 500;

/** What the phone listens for and speaks: Remi uses the app's language. */
export const SPEECH_LANGUAGE: Record<Language, string> = { en: 'en-US', ru: 'ru-RU', uz: 'uz-UZ' };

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

function speechErrorMessage(code: ExpoSpeechRecognitionErrorCode, message: string, s: Strings): string {
  switch (code) {
    case 'no-speech':
    case 'speech-timeout':
      return s.voice.heardNothing;
    case 'audio-capture':
      return s.voice.noMic;
    case 'network':
      return s.voice.needConnection;
    case 'language-not-supported':
      return s.voice.languageMissing;
    case 'busy':
      return s.voice.micBusy;
    default:
      return message ? fmt(s.voice.somethingWrongDetail, { message }) : s.voice.somethingWrong;
  }
}

export function useVoiceAssistant({ autoStart = true }: { autoStart?: boolean } = {}) {
  const user = useAuthStore((state) => state.user);
  const timeZone = user?.timezone ?? deviceTimezone();
  // Remi listens, understands and answers in the app's language.
  const language = useLanguage((state) => state.language);
  const s = stringsFor(language);
  const speechLanguage = SPEECH_LANGUAGE[language];

  const [state, setState] = useState<VoiceState>({
    phase: 'idle',
    transcript: '',
    bubble: s.voice.listening,
    speaking: false,
    proposals: [],
    plan: null,
    errorKind: null,
    answering: false,
  });
  // What the plan was made from, kept for the saved tasks.
  const planSource = useRef<{ utterance: string; confidence: number } | null>(null);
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

  /**
   * Speaks and resolves when finished (or after a safety timeout).
   * `fixed`: a stock phrase with nothing personal in it ("I'm listening", "Saved"),
   * which the server keeps in Remi's voice so it costs speech quota only once.
   */
  const say = useCallback(
    (text: string, fixed = false) =>
      new Promise<void>((resolve) => {
        let done = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const finish = () => {
          if (done) return;
          done = true;
          if (timer) clearTimeout(timer);
          update({ speaking: false });
          resolve();
        };
        update({ speaking: true });
        speakAsRemi(
          text,
          {
            // Some engines never report the end (for example, no voices installed),
            // so cap the wait once audio has started; downloads have their own timeout.
            onStart: () => {
              timer = setTimeout(finish, Math.max(4000, text.length * 110));
            },
            onDone: finish,
          },
          undefined,
          // The phone's voice must read Russian and Uzbek in that language.
          { ...(language === 'en' ? {} : { language: speechLanguage }), ...(fixed ? { fixed } : {}) },
        );
      }),
    [language, speechLanguage, update],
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
      bubble: question ?? s.voice.listening,
      answering: Boolean(question),
    });
    // continuous: the recogniser keeps going through pauses; we decide when the
    // user is done (SILENCE_MS without new words, or a tap on Remi).
    ExpoSpeechRecognitionModule.start({
      lang: speechLanguage,
      interimResults: true,
      continuous: true,
    });
    armSilenceTimer(NO_SPEECH_MS);
    maxTimer.current = setTimeout(() => finishRef.current(), MAX_LISTEN_MS);
  }, [armSilenceTimer, clearTimers, s, speechLanguage, update]);

  const listen = useCallback(async () => {
    stopSpeaking();
    ExpoSpeechRecognitionModule.abort();
    // A pending question (followUp) survives: tapping Remi is a way to answer it.
    update({ proposals: [], plan: null, errorKind: null, transcript: '' });

    if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
      update({ phase: 'error', errorKind: 'unavailable', bubble: s.voice.unavailable });
      return;
    }
    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!permission.granted) {
      update({ phase: 'error', errorKind: 'denied', bubble: s.voice.needMic });
      return;
    }

    update({ phase: 'greeting', bubble: s.voice.listening });
    await say(s.voice.listening, true);
    if (phaseRef.current === 'greeting') {
      startRecognition();
    }
  }, [s, say, startRecognition, update]);

  /** Handles one finished utterance (spoken or typed). */
  const handleUtterance = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text) {
        update({ phase: 'idle', bubble: s.voice.heardNothing });
        return;
      }

      // "Hey Remi" on its own: answer and keep listening.
      if (isWakeOnly(text)) {
        update({ phase: 'greeting', bubble: s.voice.listening, transcript: text });
        await say(s.voice.listening, true);
        if (phaseRef.current === 'greeting') startRecognition();
        return;
      }

      const request = stripWakePhrase(text);
      const previous = followUp.current;
      update({ phase: 'thinking', transcript: text, bubble: s.voice.thinking, answering: false });
      try {
        const interpretation = await apiClient.interpret(request, timeZone, new Date(), previous, language);
        const tasks = queryClient.getQueryData<Task[]>(taskKeys.all) ?? [];
        // The saved utterance is the whole exchange ("remind me at 5" + "call mom").
        const utterance = previous ? `${previous} ${request}` : request;
        const reply = buildReply(interpretation, utterance, { tasks, timeZone, strings: s });
        followUp.current = reply.expectsAnswer ? utterance.slice(-MAX_CONTEXT) : null;
        if (reply.plan) {
          planSource.current = { utterance, confidence: interpretation.confidence };
          update({
            phase: 'confirm',
            bubble: s.voice.planReady,
            proposals: [],
            plan: reply.plan,
          });
          // The card stays usable while Remi reads; muted users only see it.
          if (!useVoicePrefs.getState().planReadoutMuted) await say(reply.say);
          return;
        }
        update({
          phase: reply.proposals.length > 0 ? 'confirm' : 'replying',
          bubble: reply.say,
          proposals: reply.proposals,
          plan: null,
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
            ? s.voice.noServer
            : error instanceof ApiError
              ? fmt(s.voice.couldNotUnderstand, { detail: error.detail })
              : s.voice.somethingWrong;
        update({ phase: 'error', errorKind: 'failed', bubble });
        await say(bubble, !(error instanceof ApiError));
      }
    },
    [language, s, say, startRecognition, timeZone, update],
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
      update({ phase: 'error', errorKind: 'denied', bubble: s.voice.needMic });
      return;
    }
    if ((event.error === 'no-speech' || event.error === 'speech-timeout') && heardSoFar()) {
      finishListening();
      return;
    }
    handled.current = true;
    clearTimers();
    update({ phase: 'error', errorKind: 'failed', bubble: speechErrorMessage(event.error, event.message, s) });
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
    stopSpeaking();
    ExpoSpeechRecognitionModule.abort();
    planSource.current = null;
    update({ phase: 'idle', proposals: [], plan: null, speaking: false, answering: false });
  }, [clearTimers, update]);

  const submitText = useCallback(
    (text: string) => {
      stopSpeaking();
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
        const bubble = error instanceof ApiError ? error.detail : s.voice.couldNotSave;
        update({ phase: 'confirm', bubble, proposals: pending.slice(index) });
        return;
      }
    }
    followUp.current = null;
    const done = pending.length === 1 ? s.voice.saved : fmt(s.voice.savedAll, { count: pending.length });
    update({ phase: 'saved', proposals: [], bubble: done });
    await say(done, true);
  }, [s, say, state.proposals, update]);

  /** Drops one task from a multi-task card before confirming. */
  const removeProposal = useCallback(
    (index: number) => {
      const rest = state.proposals.filter((_, i) => i !== index);
      if (rest.length === 0) {
        update({ phase: 'idle', proposals: [], bubble: s.voice.nothingToSave });
      } else {
        update({ proposals: rest });
      }
    },
    [s, state.proposals, update],
  );

  /** Applies one edit to the plan; Remi stops reading the now-outdated summary. */
  const editPlan = useCallback(
    (change: (plan: DayPlanDraft) => DayPlanDraft) => {
      if (!state.plan || phaseRef.current !== 'confirm') return;
      stopSpeaking();
      update({ plan: change(state.plan) });
    },
    [state.plan, update],
  );

  const adjustPlanItem = useCallback(
    (key: string, delta: number) => editPlan((plan) => adjustMinutes(plan, key, delta)),
    [editPlan],
  );
  const movePlanItem = useCallback(
    (key: string, direction: -1 | 1) => editPlan((plan) => moveItem(plan, key, direction)),
    [editPlan],
  );
  const togglePlanItem = useCallback(
    (key: string) => editPlan((plan) => toggleSkip(plan, key)),
    [editPlan],
  );

  /** Read the plan aloud, or stop reading if Remi is speaking. */
  const togglePlanReadout = useCallback(() => {
    if (state.speaking) {
      stopSpeaking();
      update({ speaking: false });
      return;
    }
    if (state.plan) void say(spokenPlanSummary(state.plan, timeZone));
  }, [say, state.plan, state.speaking, timeZone, update]);

  /**
   * Saves every included block as a task (online via the API, offline into
   * the sync queue). Returns true when everything was saved.
   */
  const savePlan = useCallback(async (): Promise<boolean> => {
    const plan = state.plan;
    if (!plan || phaseRef.current !== 'confirm') return false;
    const source = planSource.current ?? { utterance: '', confidence: 1 };
    const inputs = planToTaskInputs(plan, source.utterance, source.confidence);
    if (inputs.length === 0) {
      update({ bubble: s.voice.planEmpty });
      return false;
    }
    stopSpeaking();
    update({ phase: 'saving' });
    const included = plan.items.filter((item) => !item.skipped);
    for (let index = 0; index < inputs.length; index += 1) {
      try {
        await createTask(inputs[index]);
      } catch (error) {
        // Keep what wasn't saved on the card so the user can retry.
        const saved = new Set(included.slice(0, index).map((item) => item.key));
        const bubble = error instanceof ApiError ? error.detail : s.voice.couldNotSavePlan;
        update({
          phase: 'confirm',
          bubble,
          plan: { ...plan, items: plan.items.filter((item) => !saved.has(item.key)) },
        });
        return false;
      }
    }
    followUp.current = null;
    planSource.current = null;
    const done = inputs.length === 1 ? s.voice.saved : fmt(s.voice.savedPlan, { count: inputs.length });
    update({ phase: 'saved', plan: null, bubble: done });
    if (!useVoicePrefs.getState().planReadoutMuted) await say(done, true);
    return true;
  }, [s, say, state.plan, update]);

  useEffect(() => {
    mounted.current = true;
    if (autoStart) {
      void listen();
    }
    return () => {
      mounted.current = false;
      if (silenceTimer.current) clearTimeout(silenceTimer.current);
      if (maxTimer.current) clearTimeout(maxTimer.current);
      stopSpeaking();
      ExpoSpeechRecognitionModule.abort();
    };
    // Start once when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    ...state,
    listen,
    stopListening,
    cancel,
    confirm,
    removeProposal,
    submitText,
    adjustPlanItem,
    movePlanItem,
    togglePlanItem,
    togglePlanReadout,
    savePlan,
  };
}
