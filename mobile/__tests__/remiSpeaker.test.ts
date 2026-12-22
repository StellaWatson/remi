import * as Audio from 'expo-audio';
import * as Speech from 'expo-speech';

import { apiClient } from '@/src/api';
import { ApiError } from '@/src/api/client';
import {
  NATURAL_TIMEOUT_MS,
  preloadSpeech,
  resetSpeakerForTests,
  speakAsRemi,
  stopSpeaking,
} from '@/src/voice/remiSpeaker';
import { useVoicePrefs } from '@/src/voice/voicePrefs';

jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn(), getAvailableVoicesAsync: jest.fn(async () => []) }));
jest.mock('@/src/api', () => ({ apiClient: { speech: jest.fn() } }));

// The Jest mock (see __mocks__/expo-audio.ts) records created players.
const { players } = Audio as unknown as {
  players: { uri: string; play: jest.Mock; pause: jest.Mock; remove: jest.Mock; finish: () => void }[];
};
const speech = apiClient.speech as jest.Mock;
const deviceSpeak = Speech.speak as jest.Mock;

const flush = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  jest.clearAllMocks();
  players.length = 0;
  resetSpeakerForTests();
  useVoicePrefs.setState({ voiceStyle: 'woman_cheerful', naturalVoice: true });
  speech.mockResolvedValue(new ArrayBuffer(16));
});

describe('Remi speaker', () => {
  it('plays the natural voice and reports start and end', async () => {
    const onStart = jest.fn();
    const onDone = jest.fn();
    speakAsRemi('Saved! I’ll remind you.', { onStart, onDone });
    await flush();
    expect(speech).toHaveBeenCalledWith('Saved! I’ll remind you.', 'woman_cheerful');
    expect(players).toHaveLength(1);
    expect(players[0].uri).toMatch(/^file:\/\/\/cache\/remi-voice-.+\.wav$/);
    expect(players[0].play).toHaveBeenCalled();
    expect(onStart).toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    players[0].finish();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(players[0].remove).toHaveBeenCalled();
    expect(deviceSpeak).not.toHaveBeenCalled();
  });

  it('downloads a phrase once, then plays it from the cache', async () => {
    preloadSpeech(['Remi is listening']);
    await flush();
    speakAsRemi('Remi is listening');
    await flush();
    speakAsRemi('Remi is listening');
    await flush();
    expect(speech).toHaveBeenCalledTimes(1);
    expect(players).toHaveLength(2);
  });

  it('uses the chosen voice, and a preview voice when given', async () => {
    useVoicePrefs.setState({ voiceStyle: 'man_normal' });
    speakAsRemi('Hello');
    await flush();
    speakAsRemi('Hi there', {}, 'woman_normal');
    await flush();
    expect(speech.mock.calls).toEqual([
      ['Hello', 'man_normal'],
      ['Hi there', 'woman_normal'],
    ]);
  });

  it('falls back to the phone voice when the server says the natural voice is off', async () => {
    speech.mockRejectedValueOnce(new ApiError(503, 'off'));
    speakAsRemi('Hello');
    await flush();
    expect(deviceSpeak).toHaveBeenCalledWith('Hello', expect.objectContaining({ language: 'en-US' }));
    // It stops asking the server for a while.
    speakAsRemi('Again');
    await flush();
    expect(speech).toHaveBeenCalledTimes(1);
    expect(deviceSpeak).toHaveBeenCalledTimes(2);
  });

  it('after the daily limit, saved phrases stay natural and the rest is spoken at once', async () => {
    preloadSpeech(['Remi is listening']);
    await flush();
    // Gemini's daily limit: the server says how long to wait (until the reset).
    speech.mockRejectedValueOnce(new ApiError(503, 'quota', 6 * 3600));
    speakAsRemi('Got it. Call mom tomorrow at 5.');
    await flush();
    expect(deviceSpeak).toHaveBeenCalledTimes(1);

    // A personal reply no longer waits for the server.
    speakAsRemi('Done. Buy bread is saved.');
    expect(deviceSpeak).toHaveBeenCalledTimes(2);
    // A phrase already on the phone still plays in the natural voice.
    speakAsRemi('Remi is listening');
    expect(players).toHaveLength(1);
    // A fixed phrase may be saved on the server, so it is still asked for.
    speakAsRemi('Saved!', {}, undefined, { fixed: true });
    await flush();
    expect(speech).toHaveBeenLastCalledWith('Saved!', 'woman_cheerful', undefined, true);
    expect(players).toHaveLength(2);
  });

  it('falls back to the phone voice when the natural voice is too slow', async () => {
    jest.useFakeTimers();
    try {
      speech.mockReturnValueOnce(new Promise(() => undefined)); // never answers
      speakAsRemi('Hello');
      jest.advanceTimersByTime(NATURAL_TIMEOUT_MS + 1);
      await Promise.resolve();
      await Promise.resolve();
      expect(deviceSpeak).toHaveBeenCalledWith('Hello', expect.any(Object));
    } finally {
      jest.useRealTimers();
    }
  });

  it('uses only the phone voice when the natural voice is switched off', () => {
    useVoicePrefs.setState({ naturalVoice: false });
    speakAsRemi('Hello');
    expect(speech).not.toHaveBeenCalled();
    expect(deviceSpeak).toHaveBeenCalledWith('Hello', expect.any(Object));
  });

  it('stop cancels a download in flight and ends the current utterance', async () => {
    let answer: (value: ArrayBuffer) => void = () => undefined;
    speech.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const onDone = jest.fn();
    speakAsRemi('Long reply', { onDone });
    stopSpeaking();
    expect(onDone).toHaveBeenCalledTimes(1);
    answer(new ArrayBuffer(16));
    await flush();
    expect(players).toHaveLength(0); // nothing plays after Stop
    expect(deviceSpeak).not.toHaveBeenCalled();
  });

  it('a new utterance replaces the one playing', async () => {
    const first = jest.fn();
    speakAsRemi('One', { onDone: first });
    await flush();
    speakAsRemi('Two');
    expect(first).toHaveBeenCalledTimes(1);
    expect(players[0].pause).toHaveBeenCalled();
  });
});
