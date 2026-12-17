import { create } from 'zustand';

import { syncCacheStorage } from '@/src/offline/storage';
import { DEFAULT_VOICE_STYLE, VOICE_STYLES, type VoiceStyle } from '@/src/voice/remiVoice';

/**
 * Small voice preferences that survive restarts. Not secret, so plain
 * key-value storage (SQLite on device, localStorage on web) is fine.
 */
const MUTE_KEY = 'voicetodo.voice.planReadoutMuted';
const STYLE_KEY = 'voicetodo.voice.style';
const NATURAL_KEY = 'voicetodo.voice.natural';

function readStyle(): VoiceStyle {
  try {
    const value = syncCacheStorage.getItem(STYLE_KEY);
    return VOICE_STYLES.some((option) => option.style === value) ? (value as VoiceStyle) : DEFAULT_VOICE_STYLE;
  } catch {
    return DEFAULT_VOICE_STYLE;
  }
}

function readNatural(): boolean {
  try {
    return syncCacheStorage.getItem(NATURAL_KEY) !== '0'; // on unless turned off
  } catch {
    return true;
  }
}

function readMuted(): boolean {
  try {
    return syncCacheStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

type VoicePrefs = {
  /** When true, Remi does not read day plans aloud on its own. */
  planReadoutMuted: boolean;
  setPlanReadoutMuted: (muted: boolean) => void;
  /** Which of Remi's voices speaks (woman/man, cheerful/normal). */
  voiceStyle: VoiceStyle;
  setVoiceStyle: (style: VoiceStyle) => void;
  /** Natural (AI) voice from the server; off = the phone's built-in voice only. */
  naturalVoice: boolean;
  setNaturalVoice: (on: boolean) => void;
};

export const useVoicePrefs = create<VoicePrefs>((set) => ({
  planReadoutMuted: readMuted(),
  setPlanReadoutMuted: (muted) => {
    try {
      syncCacheStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      // Keep the in-memory value if storage is unavailable.
    }
    set({ planReadoutMuted: muted });
  },
  voiceStyle: readStyle(),
  setVoiceStyle: (style) => {
    try {
      syncCacheStorage.setItem(STYLE_KEY, style);
    } catch {
      // Keep the in-memory value if storage is unavailable.
    }
    set({ voiceStyle: style });
  },
  naturalVoice: readNatural(),
  setNaturalVoice: (on) => {
    try {
      syncCacheStorage.setItem(NATURAL_KEY, on ? '1' : '0');
    } catch {
      // Keep the in-memory value if storage is unavailable.
    }
    set({ naturalVoice: on });
  },
}));
