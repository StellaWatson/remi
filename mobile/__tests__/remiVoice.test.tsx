import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Speech from 'expo-speech';
import * as Audio from 'expo-audio';

import { apiClient } from '@/src/api';
import { resetSpeakerForTests } from '@/src/voice/remiSpeaker';

import { VoicePickerSheet } from '@/src/components/VoicePickerSheet';
import {
  loadVoices,
  resolveVoices,
  speechOptionsFor,
  voiceGender,
  VOICE_SAMPLE,
  type VoiceInfo,
} from '@/src/voice/remiVoice';
import { useVoicePrefs } from '@/src/voice/voicePrefs';

// The Jest mock (see __mocks__/expo-audio.ts) records created players.
const { players } = Audio as unknown as { players: { play: jest.Mock }[] };

jest.mock('expo-speech', () => ({
  speak: jest.fn(),
  stop: jest.fn(),
  getAvailableVoicesAsync: jest.fn(async () => []),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@expo/vector-icons', () => {
  const { Text } = jest.requireActual('react-native');
  return { Ionicons: ({ name }: { name: string }) => <Text>{`icon-${name}`}</Text> };
});
jest.mock('@/src/api', () => ({ apiClient: { speech: jest.fn(async () => new ArrayBuffer(8)) } }));
jest.mock('@/src/components/ui/Ant', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    SwitchRow: ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => (
      <Pressable accessibilityRole="switch" accessibilityState={{ checked }} onPress={() => onChange(!checked)}>
        <Text>{label}</Text>
      </Pressable>
    ),
  };
});
jest.mock('@/src/components/ui/Button', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    Button: ({ title, onPress }: { title: string; onPress: () => void }) => (
      <Pressable accessibilityRole="button" onPress={onPress}>
        <Text>{title}</Text>
      </Pressable>
    ),
  };
});

const v = (name: string, language = 'en-US', quality = 'Default', identifier = name): VoiceInfo => ({
  name,
  identifier,
  language,
  quality,
});

const IOS = [
  v('Samantha', 'en-US', 'Enhanced', 'com.apple.voice.enhanced.en-US.Samantha'),
  v('Karen', 'en-AU', 'Default', 'com.apple.voice.compact.en-AU.Karen'),
  v('Daniel', 'en-GB', 'Default', 'com.apple.voice.compact.en-GB.Daniel'),
  v('Alex', 'en-US', 'Enhanced', 'com.apple.speech.voice.Alex'),
  v('Zarvox', 'en-US'),
  v('Bubbles', 'en-US'),
  v('Thomas', 'fr-FR'),
];

const ANDROID = [
  v('en-us-x-sfg-local'),
  v('en-us-x-tpf-network'),
  v('en-us-x-iom-local'),
  v('en-us-x-tpd-network'),
  v('en-gb-x-gbb-local', 'en-GB'),
];

describe('voice classification', () => {
  it.each([
    ['Samantha', 'woman'],
    ['Google UK English Female', 'woman'],
    ['Google UK English Male', 'man'],
    ['Microsoft David - English (United States)', 'man'],
    ['en-us-x-sfg-local', 'woman'],
    ['en-us-x-iom-network', 'man'],
    ['Zarvox', null],
    ['Generic voice', null],
  ])('%s -> %s', (name, gender) => {
    expect(voiceGender(v(name))).toBe(gender);
  });

  it('gives the four styles four different iOS voices, best first', () => {
    const voices = resolveVoices(IOS);
    expect(voices.woman_cheerful.voiceName).toBe('Samantha');
    expect(voices.woman_normal.voiceName).toBe('Karen');
    expect(voices.man_cheerful.voiceName).toBe('Alex');
    expect(voices.man_normal.voiceName).toBe('Daniel');
    const ids = Object.values(voices).map((voice) => voice.voice);
    expect(new Set(ids).size).toBe(4);
  });

  it('uses Android engine voices by code', () => {
    const voices = resolveVoices(ANDROID);
    expect(voices.woman_cheerful.voice).toBe('en-us-x-sfg-local');
    expect(voices.woman_normal.voice).toBe('en-us-x-tpf-network');
    expect(voices.man_cheerful.voice).toBe('en-us-x-iom-local');
    expect(voices.man_normal.voice).toBe('en-us-x-tpd-network');
  });

  it('cheerful sounds brighter and quicker than normal', () => {
    const voices = resolveVoices(IOS);
    expect(voices.woman_cheerful.pitch).toBeGreaterThan(voices.woman_normal.pitch);
    expect(voices.man_cheerful.rate).toBeGreaterThan(voices.man_normal.rate);
  });

  it('falls back to a lower pitch when the device has no male voice', () => {
    const voices = resolveVoices([v('Samantha'), v('Karen', 'en-AU')]);
    expect(voices.man_normal.voice).toBeUndefined();
    expect(voices.man_normal).toEqual(expect.objectContaining({ voiceName: null, approximate: true }));
    expect(voices.man_normal.pitch).toBeLessThan(1);
    expect(voices.woman_cheerful.approximate).toBe(false);
  });

  it('returns speech options for the loaded voices', async () => {
    (Speech.getAvailableVoicesAsync as jest.Mock).mockResolvedValueOnce(IOS);
    await loadVoices();
    expect(speechOptionsFor('man_normal')).toEqual({
      voice: 'com.apple.voice.compact.en-GB.Daniel',
      pitch: 0.95,
      rate: 0.97,
    });
  });
});

describe('voice picker', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useVoicePrefs.setState({ voiceStyle: 'woman_cheerful', naturalVoice: false });
    resetSpeakerForTests();
    players.length = 0;
  });

  it('shows the natural voice names and plays the sample in the natural voice', async () => {
    useVoicePrefs.setState({ naturalVoice: true });
    await render(<VoicePickerSheet visible onClose={jest.fn()} />);
    expect(screen.getByTestId('voice-detail-woman_cheerful').props.children).toBe('Zephyr · natural');
    expect(screen.getByTestId('voice-detail-man_normal').props.children).toBe('Achird · natural');
    await fireEvent.press(screen.getByTestId('voice-man_cheerful'));
    await waitFor(() => expect(apiClient.speech).toHaveBeenCalledWith(VOICE_SAMPLE.Cheerful, 'man_cheerful', undefined, true));
    await waitFor(() => expect(players).toHaveLength(1));
    expect(players[0].play).toHaveBeenCalled();
    expect(Speech.speak).not.toHaveBeenCalled();
  });

  it('can switch the natural voice off', async () => {
    useVoicePrefs.setState({ naturalVoice: true });
    await render(<VoicePickerSheet visible onClose={jest.fn()} />);
    await fireEvent.press(screen.getByText('Natural voice'));
    expect(useVoicePrefs.getState().naturalVoice).toBe(false);
  });

  it('shows four phone voices and plays a sample when one is chosen', async () => {
    const onClose = jest.fn();
    await render(<VoicePickerSheet visible onClose={onClose} />);
    await waitFor(() => expect(screen.getByTestId('voice-detail-man_normal').props.children).toBe('Daniel'));
    expect(screen.getByTestId('voice-woman_cheerful').props.accessibilityState).toEqual({ checked: true });

    await fireEvent.press(screen.getByTestId('voice-man_normal'));
    expect(useVoicePrefs.getState().voiceStyle).toBe('man_normal');
    expect(Speech.speak).toHaveBeenCalledWith(
      VOICE_SAMPLE.Normal,
      expect.objectContaining({ voice: 'com.apple.voice.compact.en-GB.Daniel', pitch: 0.95 }),
    );
    expect(screen.getByTestId('voice-man_normal').props.accessibilityState).toEqual({ checked: true });

    await fireEvent.press(screen.getByText('Done'));
    expect(Speech.stop).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });
});
