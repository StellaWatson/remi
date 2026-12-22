/**
 * Plays everything Remi says.
 *
 * 1. Natural voice (default): the backend turns the text into speech with
 *    Gemini; the WAV is cached (memory + a file on device) so repeated phrases
 *    play instantly, and played with expo-audio.
 * 2. Fallback: the phone's own text-to-speech (expo-speech), used when the
 *    natural voice is off, offline, slow (> NATURAL_TIMEOUT_MS) or failing.
 *
 * Only one utterance plays at a time; `stopSpeaking` stops both kinds and
 * cancels any download still in flight.
 */
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Speech from 'expo-speech';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { apiClient } from '@/src/api';
import { ApiError } from '@/src/api/client';
import { speechOptionsFor, type VoiceStyle } from '@/src/voice/remiVoice';
import { useVoicePrefs } from '@/src/voice/voicePrefs';

const LANGUAGE = 'en-US';
/** Waiting longer than this for the natural voice feels broken; use the phone's. */
export const NATURAL_TIMEOUT_MS = 8000;
/** After the server says the natural voice is off/failing, don't ask again for a while. */
const BACKOFF_MS = 5 * 60_000;
/** A slow or unreachable server (a free host waking up): skip it briefly so replies stay quick. */
const SLOW_BACKOFF_MS = 60_000;
/** The server's own wait (daily quota) is honoured up to a day. */
const MAX_BACKOFF_MS = 24 * 60 * 60_000;
/** During a pause, a fixed phrase may still be saved on the server: wait this long at most. */
const SAVED_PHRASE_TIMEOUT_MS = 2500;

export type SpeakCallbacks = {
  /** Audio actually started (after any download). */
  onStart?: () => void;
  /** Finished, stopped or failed: always called exactly once. */
  onDone?: () => void;
};

type Playing = { player: AudioPlayer | null; finish: () => void };

let sequence = 0;
let playing: Playing | null = null;
let naturalPausedUntil = 0;
let audioModeSet = false;
const memoryCache = new Map<string, string>();

/** Birthday surprises: each style has its own voice (see backend OCCASION_VOICES). */
export type Occasion = 'birthday_simple' | 'birthday_party' | 'birthday_cake';

/** Extra options for one utterance. */
export type SpeakOptions = {
  occasion?: Occasion;
  /** Device-voice language when the text is not English, e.g. 'ru-RU'. */
  language?: string;
  /**
   * One of Remi's fixed phrases ("Remi is listening"), not a personal reply:
   * the server keeps it for everyone, so it is made only once.
   */
  fixed?: boolean;
};

// How the phone's own voice changes for each birthday style (fallback only).
const OCCASION_DEVICE: Record<Occasion, { pitch: number; rate: number }> = {
  birthday_simple: { pitch: 1.0, rate: 0.95 },
  birthday_party: { pitch: 1.25, rate: 1.05 },
  birthday_cake: { pitch: 1.15, rate: 0.85 },
};

function cacheKey(text: string, style: VoiceStyle, occasion?: Occasion): string {
  return occasion ? `${style}|${occasion}|${text}` : `${style}|${text}`;
}

/** Short stable file name for a phrase (djb2 hash + length). */
function fileNameFor(key: string): string {
  let hash = 5381;
  for (let i = 0; i < key.length; i += 1) {
    hash = ((hash << 5) + hash + key.charCodeAt(i)) | 0;
  }
  return `remi-voice-${(hash >>> 0).toString(16)}-${key.length}.wav`;
}

/** A recording of this phrase already on the phone (no network needed), if any. */
function localRecording(text: string, style: VoiceStyle, occasion?: Occasion): string | null {
  const key = cacheKey(text, style, occasion);
  const cached = memoryCache.get(key);
  if (cached) return cached;
  if (Platform.OS === 'web') return null;
  try {
    const file = new File(Paths.cache, fileNameFor(key));
    if (!file.exists) return null;
    memoryCache.set(key, file.uri);
    return file.uri;
  } catch {
    return null;
  }
}

/** How long to use the phone's voice without asking the server, after `error`. */
function backoffFor(error: unknown): number {
  if (error instanceof ApiError && error.status === 503) {
    const wait = error.retryAfterSeconds;
    return wait ? Math.min(wait * 1000, MAX_BACKOFF_MS) : BACKOFF_MS;
  }
  // Timeout or no connection.
  return error instanceof ApiError ? 0 : SLOW_BACKOFF_MS;
}

async function audioUriFor(text: string, style: VoiceStyle, occasion?: Occasion, fixed = false): Promise<string> {
  const key = cacheKey(text, style, occasion);
  const cached = memoryCache.get(key);
  if (cached) return cached;
  const download = () =>
    fixed ? apiClient.speech(text, style, occasion, true) : occasion ? apiClient.speech(text, style, occasion) : apiClient.speech(text, style);

  if (Platform.OS === 'web') {
    const bytes = await download();
    const uri = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
    memoryCache.set(key, uri);
    return uri;
  }

  // Native: keep the recording in the cache directory across app launches.
  const file = new File(Paths.cache, fileNameFor(key));
  if (!file.exists) {
    const bytes = await download();
    file.write(new Uint8Array(bytes));
  }
  memoryCache.set(key, file.uri);
  return file.uri;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function speakWithDevice(
  text: string,
  style: VoiceStyle,
  finish: () => void,
  onStart?: () => void,
  options: SpeakOptions = {},
) {
  playing = { player: null, finish };
  onStart?.();
  const voiceOptions = speechOptionsFor(style);
  Speech.speak(text, {
    language: options.language ?? LANGUAGE,
    // A chosen English voice would mispronounce other languages.
    ...(options.language ? { pitch: voiceOptions.pitch, rate: voiceOptions.rate } : voiceOptions),
    ...(options.occasion ? OCCASION_DEVICE[options.occasion] : {}),
    onDone: finish,
    onStopped: finish,
    onError: finish,
  });
}

function playFile(uri: string, finish: () => void, onStart?: () => void) {
  const player = createAudioPlayer(uri);
  playing = { player, finish };
  player.addListener('playbackStatusUpdate', (status) => {
    if (status.didJustFinish) finish();
  });
  onStart?.();
  player.play();
}

/**
 * Browsers (Safari above all) only let a page speak from inside a tap. Remi first
 * asks the server for his natural voice, so the phone-voice fallback would come
 * too late and be refused ("not-allowed"). A silent utterance started right in
 * the tap unlocks speech for the rest of the page's life.
 */
let webSpeechUnlocked = false;
function unlockWebSpeech(): void {
  if (webSpeechUnlocked || Platform.OS !== 'web') return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  webSpeechUnlocked = true;
  const silent = new SpeechSynthesisUtterance(' ');
  silent.volume = 0;
  window.speechSynthesis.speak(silent);
}

/** Stops whatever Remi is saying (and cancels a pending download). */
export function stopSpeaking(): void {
  sequence += 1;
  const current = playing;
  playing = null;
  Speech.stop();
  if (current) {
    try {
      current.player?.pause();
    } catch {
      // Already released.
    }
    current.finish();
  }
}

/** Says `text` in Remi's chosen voice (or `style`, for previews; `options` for birthdays). */
export function speakAsRemi(
  text: string,
  callbacks: SpeakCallbacks = {},
  style?: VoiceStyle,
  options: SpeakOptions = {},
): void {
  stopSpeaking();
  unlockWebSpeech();
  const id = sequence;
  const prefs = useVoicePrefs.getState();
  const voice = style ?? prefs.voiceStyle;

  let done = false;
  let player: AudioPlayer | null = null;
  const finish = () => {
    if (done) return;
    done = true;
    if (playing?.finish === finish) playing = null;
    try {
      player?.remove();
    } catch {
      // Already released.
    }
    callbacks.onDone?.();
  };

  const canAsk = prefs.naturalVoice && typeof apiClient.speech === 'function';
  // Already on the phone: the natural voice plays at once, even with no quota left.
  const local = canAsk ? localRecording(text, voice, options.occasion) : null;
  if (local) {
    playFile(local, finish, callbacks.onStart);
    player = playing?.player ?? null;
    return;
  }
  const paused = Date.now() < naturalPausedUntil;
  // While paused only fixed phrases go to the server (it may have them saved);
  // everything else is spoken by the phone right away.
  if (!canAsk || (paused && !options.fixed)) {
    speakWithDevice(text, voice, finish, callbacks.onStart, options);
    return;
  }

  // Until the audio arrives, Stop must still be able to cancel this utterance.
  playing = { player: null, finish };
  if (!audioModeSet && Platform.OS !== 'web') {
    audioModeSet = true;
    void setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined);
  }
  const timeout = paused ? SAVED_PHRASE_TIMEOUT_MS : NATURAL_TIMEOUT_MS;
  void withTimeout(audioUriFor(text, voice, options.occasion, options.fixed), timeout)
    .then((uri) => {
      if (id !== sequence || done) return; // stopped or replaced meanwhile
      playFile(uri, finish, callbacks.onStart);
      player = playing?.player ?? null;
    })
    .catch((error: unknown) => {
      if (id !== sequence || done) return;
      if (!paused) {
        const wait = backoffFor(error);
        if (wait > 0) naturalPausedUntil = Date.now() + wait;
      }
      speakWithDevice(text, voice, finish, callbacks.onStart, options);
    });
}

/** Fetches Remi's fixed phrases ahead of time so they play instantly (e.g. "Remi is listening"). */
export function preloadSpeech(texts: string[]): void {
  const prefs = useVoicePrefs.getState();
  if (!prefs.naturalVoice || Date.now() < naturalPausedUntil || typeof apiClient.speech !== 'function') return;
  for (const text of texts) {
    void audioUriFor(text, prefs.voiceStyle, undefined, true).catch(() => undefined);
  }
}

/** For tests: forget cached recordings and back-off state. */
export function resetSpeakerForTests(): void {
  memoryCache.clear();
  naturalPausedUntil = 0;
  playing = null;
  sequence = 0;
  webSpeechUnlocked = false;
}
