import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';

import ListeningScreen, { LISTENING_REPLY } from '@/app/listening';
import { apiClient } from '@/src/api';
import { Remi, type RemiPose } from '@/src/components/Remi';
import { createTask } from '@/src/tasks/actions';
import { NO_SPEECH_MS, SILENCE_MS } from '@/src/voice/useVoiceAssistant';
import { useVoicePrefs } from '@/src/voice/voicePrefs';
import * as Speech from 'expo-speech';
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { useLanguage } from '@/src/i18n';

const mockRouter = { canGoBack: jest.fn(() => true), back: jest.fn(), replace: jest.fn() };
// Latest handler per speech-recognition event, registered by the hook.
const mockHandlers: Record<string, (event: unknown) => void> = {};

jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@ant-design/react-native', () => {
  const { Text } = jest.requireActual('react-native');
  return { Icon: ({ name }: { name: string }) => <Text>{`icon-${name}`}</Text> };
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
jest.mock('expo-speech', () => ({
  speak: jest.fn((_text: string, options?: { onDone?: () => void }) => options?.onDone?.()),
  stop: jest.fn(),
}));
jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    isRecognitionAvailable: jest.fn(() => true),
    requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
    start: jest.fn(),
    stop: jest.fn(),
    abort: jest.fn(),
  },
  useSpeechRecognitionEvent: (name: string, handler: (event: unknown) => void) => {
    mockHandlers[name] = handler;
  },
}));
jest.mock('@/src/api', () => ({ apiClient: { interpret: jest.fn() } }));
jest.mock('@/src/wardrobe/useRemiOutfit', () => ({
  useRemiOutfit: () => ({ level: 1, outfit: {}, owned: new Set() }),
}));
jest.mock('@/src/tasks/actions', () => ({ createTask: jest.fn(async () => undefined) }));
jest.mock('@/src/auth/authStore', () => ({
  useAuthStore: (select: (state: unknown) => unknown) =>
    select({ user: { id: 'u1', email: 'a@b.c', timezone: 'UTC', created_at: '' } }),
}));

const speak = Speech.speak as jest.Mock;
const recognition = ExpoSpeechRecognitionModule as unknown as Record<string, jest.Mock>;
const interpret = apiClient.interpret as jest.Mock;

/** The recogniser reports one finished segment (Android/web style). */
async function hear(transcript: string, isFinal = true) {
  await act(async () => {
    mockHandlers.result({ isFinal, results: [{ transcript }] });
  });
}

async function wait(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

/** Say something, then go quiet long enough for Remi to decide you are done. */
async function say(transcript: string) {
  await hear(transcript);
  await wait(SILENCE_MS);
}

describe('Remi mascot', () => {
  const poses: RemiPose[] = ['hello', 'listening', 'speaking', 'empty', 'sleeping'];

  it.each(poses)('renders the %s pose', async (pose) => {
    await render(<Remi pose={pose} size={120} />);
    expect(screen.getByTestId(`remi-${pose}`)).toBeTruthy();
  });
});

describe('Talking to Remi', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    recognition.isRecognitionAvailable.mockReturnValue(true);
    recognition.requestPermissionsAsync.mockResolvedValue({ granted: true });
  });

  it('says "Remi is listening" out loud, then turns on the microphone', async () => {
    await render(<ListeningScreen />);
    expect(LISTENING_REPLY).toBe('Remi is listening');
    await waitFor(() => expect(recognition.start).toHaveBeenCalledTimes(1));
    expect(speak).toHaveBeenCalledWith(LISTENING_REPLY, expect.any(Object));
    // Remi finished speaking before the microphone started.
    expect(speak.mock.invocationCallOrder[0]).toBeLessThan(recognition.start.mock.invocationCallOrder[0]);
    expect(screen.getByText(LISTENING_REPLY)).toBeTruthy();
  });

  it('answers a bare "Hey Remi" and keeps listening', async () => {
    await render(<ListeningScreen />);
    await waitFor(() => expect(recognition.start).toHaveBeenCalledTimes(1));
    await say('Hey Remi');
    await waitFor(() => expect(recognition.start).toHaveBeenCalledTimes(2));
    expect(speak).toHaveBeenLastCalledWith(LISTENING_REPLY, expect.any(Object));
    expect(interpret).not.toHaveBeenCalled();
  });

  it('understands a request, replies, and saves only after Confirm', async () => {
    interpret.mockResolvedValue({
      intent: 'create_task',
      confidence: 0.9,
      parser_source: 'rules',
      task: { title: 'call mom', due_at: '2030-01-02T17:00:00Z', repeat_rule: null, notes: null },
      event: null,
      agenda_query: null,
      task_action: null,
      clarifying_question: null,
    });
    await render(<ListeningScreen />);
    await waitFor(() => expect(recognition.start).toHaveBeenCalled());

    await say('Hey Remi, remind me to call mom on January 2nd at 5 pm');

    await waitFor(() => expect(screen.getByTestId('confirm-card')).toBeTruthy());
    expect(interpret).toHaveBeenCalledWith('remind me to call mom on January 2nd at 5 pm', 'UTC', expect.any(Date), null, 'en');
    expect(screen.getByText('Call mom')).toBeTruthy();
    expect(speak).toHaveBeenLastCalledWith(expect.stringContaining('Should I save it?'), expect.any(Object));
    expect(createTask).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText('Confirm'));
    await waitFor(() => expect(createTask).toHaveBeenCalledTimes(1));
    expect(createTask).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Call mom', due_at: '2030-01-02T17:00:00Z', source: 'voice' }),
    );
    await waitFor(() => expect(screen.getByText('Saved! I’ll remind you.')).toBeTruthy());
  });

  it('listens for the answer to its question and sends it with the first sentence', async () => {
    interpret
      .mockResolvedValueOnce({
        intent: 'unknown',
        confidence: 0.55,
        parser_source: 'rules',
        task: null,
        event: null,
        agenda_query: null,
        task_action: null,
        clarifying_question: 'What should I remind you about?',
      })
      .mockResolvedValueOnce({
        intent: 'create_task',
        confidence: 0.9,
        parser_source: 'rules',
        task: { title: 'call mom', due_at: '2030-01-02T17:00:00Z', repeat_rule: null, notes: null },
        event: null,
        agenda_query: null,
        task_action: null,
        clarifying_question: null,
      });
    await render(<ListeningScreen />);
    await waitFor(() => expect(recognition.start).toHaveBeenCalledTimes(1));

    await say('remind me tomorrow at 5 pm');
    // Remi asks, then opens the mic again by itself (no tap, no "Remi is listening").
    await waitFor(() => expect(recognition.start).toHaveBeenCalledTimes(2));
    expect(speak).toHaveBeenLastCalledWith('What should I remind you about?', expect.any(Object));
    expect(screen.getByText('What should I remind you about?')).toBeTruthy();
    expect(screen.getByText('Answer Remi. Tap Remi when you’re done')).toBeTruthy();

    await say('call mom');
    await waitFor(() => expect(interpret).toHaveBeenCalledTimes(2));
    expect(interpret).toHaveBeenLastCalledWith(
      'call mom',
      'UTC',
      expect.any(Date),
      'remind me tomorrow at 5 pm',
      'en',
    );
    await waitFor(() => expect(screen.getByTestId('confirm-card')).toBeTruthy());
    await fireEvent.press(screen.getByText('Confirm'));
    await waitFor(() =>
      expect(createTask).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Call mom',
          original_utterance: 'remind me tomorrow at 5 pm call mom',
        }),
      ),
    );
  });

  it('shows several tasks from one sentence and saves them all', async () => {
    interpret.mockResolvedValue({
      intent: 'create_tasks',
      confidence: 0.85,
      parser_source: 'rules',
      organized: true,
      task: null,
      tasks: [
        {
          title: 'math task',
          due_at: '2030-01-02T09:00:00Z',
          repeat_rule: null,
          notes: null,
          duration_minutes: 60,
          category: 'Math',
        },
        { title: 'checking my email', due_at: '2030-01-02T13:00:00Z', repeat_rule: null, notes: null },
        { title: 'go shopping', due_at: '2030-01-02T15:00:00Z', repeat_rule: null, notes: null },
      ],
      event: null,
      agenda_query: null,
      task_action: null,
      clarifying_question: null,
    });
    await render(<ListeningScreen />);
    await waitFor(() => expect(recognition.start).toHaveBeenCalled());
    await say('i have a math task, i have to check email and go shopping, organize it');

    await waitFor(() => expect(screen.getAllByTestId('confirm-row')).toHaveLength(3));
    expect(screen.getByText('3 new reminders')).toBeTruthy();
    expect(screen.getAllByTestId('proposal-category').map((node) => node.props.children)).toEqual(['Math']);
    // Nothing is said again after the plan: the mic stays off until Save all / Cancel.
    expect(recognition.start).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getAllByTestId('remove-proposal')[1]); // drop the email
    expect(screen.getAllByTestId('confirm-row')).toHaveLength(2);

    await fireEvent.press(screen.getByText('Save all'));
    await waitFor(() => expect(createTask).toHaveBeenCalledTimes(2));
    expect((createTask as jest.Mock).mock.calls.map(([input]) => input.title)).toEqual([
      'Math task',
      'Go shopping',
    ]);
    await waitFor(() => expect(screen.getByText('Saved all 2! I’ll remind you.')).toBeTruthy());
  });

  const planBlock = (
    title: string,
    start: string,
    end: string,
    minutes: number,
    extra: Record<string, unknown> = {},
  ) => ({
    task_index: 0,
    title,
    start_at: start,
    end_at: end,
    phase_label: 'Peak focus',
    cognitive_load: 'high',
    estimated_minutes: minutes,
    is_duration_estimated: false,
    reason: 'Hard focus work, so it’s in your morning peak.',
    category: null,
    ...extra,
  });
  const DAY_PLAN_REPLY = {
    intent: 'create_tasks',
    confidence: 0.85,
    parser_source: 'rules',
    task: null,
    tasks: [],
    day_plan: {
      blocks: [
        planBlock('finish my ML project', '2030-01-02T09:00:00Z', '2030-01-02T10:00:00Z', 60, {
          task_index: 1,
          is_duration_estimated: true,
          category: 'Projects',
        }),
        planBlock('do my math hw', '2030-01-02T10:00:00Z', '2030-01-02T11:00:00Z', 60, {
          task_index: 2,
          category: 'Math',
        }),
        planBlock('read my book', '2030-01-02T19:00:00Z', '2030-01-02T19:30:00Z', 30, {
          task_index: 0,
          phase_label: 'Wind down',
          cognitive_load: 'low',
          is_duration_estimated: true,
          reason: 'Easy reading to wind down in the evening.',
        }),
      ],
      assumptions: ['I guessed how long 2 tasks take. Adjust them if needed.'],
      summary_spoken: 'I planned 3 tasks from 9:00 AM to 7:30 PM. Should I save the plan?',
    },
    event: null,
    agenda_query: null,
    task_action: null,
    clarifying_question: null,
  };

  describe('day plan preview', () => {
    beforeEach(() => {
      useVoicePrefs.setState({ planReadoutMuted: false });
      interpret.mockResolvedValue(DAY_PLAN_REPLY);
    });

    async function openPlan() {
      await render(<ListeningScreen />);
      await waitFor(() => expect(recognition.start).toHaveBeenCalled());
      await say('i have to read my book, finish my ML project and do my math hw');
      await waitFor(() => expect(screen.getByTestId('day-plan-card')).toBeTruthy());
    }

    const starts = () => screen.getAllByTestId('plan-start').map((node) => node.props.children);

    it('shows the plan grouped by phase, reads the summary, and saves nothing yet', async () => {
      await openPlan();
      expect(screen.getAllByTestId('plan-title').map((node) => node.props.children)).toEqual([
        'Finish my ML project',
        'Do my math hw',
        'Read my book',
      ]);
      expect(starts()).toEqual(['9:00 AM', '10:00 AM', '7:00 PM']);
      expect(screen.getAllByTestId('plan-phase').map((node) => node.props.children)).toEqual([
        'Peak focus',
        'Wind down',
      ]);
      expect(screen.getAllByTestId('plan-estimated')).toHaveLength(2);
      expect(screen.getByText('I guessed how long 2 tasks take. Adjust them if needed.')).toBeTruthy();
      expect(speak).toHaveBeenLastCalledWith(DAY_PLAN_REPLY.day_plan.summary_spoken, expect.any(Object));
      expect(createTask).not.toHaveBeenCalled();
      // The mic stays off while the user reviews the plan.
      expect(recognition.start).toHaveBeenCalledTimes(1);
    });

    it('lets the user tweak durations, order and items, then saves the edited plan', async () => {
      await openPlan();
      await fireEvent.press(screen.getAllByTestId('plan-longer')[0]); // ML project 60 -> 75 min
      expect(starts()).toEqual(['9:00 AM', '10:15 AM', '7:00 PM']);
      expect(screen.getAllByTestId('plan-estimated')).toHaveLength(1);

      await fireEvent.press(screen.getAllByTestId('plan-up')[2]); // book before math
      expect(screen.getAllByTestId('plan-title').map((node) => node.props.children)).toEqual([
        'Finish my ML project',
        'Read my book',
        'Do my math hw',
      ]);

      await fireEvent.press(screen.getAllByTestId('plan-skip')[0]); // drop the ML project
      expect(screen.getByTestId('plan-summary').props.children).toContain('2 tasks');
      expect(createTask).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByText('Save plan (2)'));
      await waitFor(() => expect(createTask).toHaveBeenCalledTimes(2));
      const saved = (createTask as jest.Mock).mock.calls.map(([input]) => [input.title, input.due_at]);
      expect(saved).toEqual([
        ['Read my book', '2030-01-02T10:00:00.000Z'],
        ['Do my math hw', '2030-01-02T19:00:00.000Z'],
      ]);
      await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
    });

    it('stays quiet when plan readout is muted, but can still read on demand', async () => {
      useVoicePrefs.setState({ planReadoutMuted: true });
      await openPlan();
      const summary = DAY_PLAN_REPLY.day_plan.summary_spoken;
      expect(speak).not.toHaveBeenCalledWith(summary, expect.any(Object));
      await fireEvent.press(screen.getByTestId('plan-readout'));
      expect(speak).toHaveBeenLastCalledWith(summary, expect.any(Object));
      await fireEvent.press(screen.getByTestId('plan-mute'));
      expect(useVoicePrefs.getState().planReadoutMuted).toBe(false);
    });

    it('keeps unsaved blocks on the card when a save fails', async () => {
      (createTask as jest.Mock)
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('boom'));
      await openPlan();
      await fireEvent.press(screen.getByText('Save plan (3)'));
      await waitFor(() => expect(screen.getByText('I couldn’t save the plan. Try again.')).toBeTruthy());
      expect(screen.getAllByTestId('plan-block')).toHaveLength(2);
      expect(mockRouter.replace).not.toHaveBeenCalled();
    });

    it('Cancel throws the plan away without saving', async () => {
      await openPlan();
      await fireEvent.press(screen.getByText('Cancel'));
      expect(screen.queryByTestId('day-plan-card')).toBeNull();
      expect(createTask).not.toHaveBeenCalled();
    });
  });

  it('waits through a short pause instead of cutting you off (Android/web segments)', async () => {
    const original = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    interpret.mockResolvedValue({
      intent: 'unknown',
      confidence: 0.1,
      parser_source: 'rules',
      task: null,
      event: null,
      agenda_query: null,
      task_action: null,
      clarifying_question: 'Which day?',
    });
    await render(<ListeningScreen />);
    await waitFor(() => expect(recognition.start).toHaveBeenCalled());
    expect(recognition.start).toHaveBeenCalledWith(expect.objectContaining({ continuous: true }));

    await hear('remind me to');
    await wait(SILENCE_MS - 500); // a thinking pause, shorter than the limit
    expect(interpret).not.toHaveBeenCalled();
    expect(screen.getByTestId('transcript')).toHaveTextContent('“remind me to”');

    await hear('call mom', false); // still talking (interim words)
    await wait(SILENCE_MS - 500);
    expect(interpret).not.toHaveBeenCalled();

    await hear('call mom at five');
    await wait(SILENCE_MS);
    await waitFor(() => expect(interpret).toHaveBeenCalledTimes(1));
    expect(interpret).toHaveBeenCalledWith('remind me to call mom at five', 'UTC', expect.any(Date), null, 'en');
    Object.defineProperty(Platform, 'OS', { value: original, configurable: true });
  });

  it('keeps the whole sentence on iOS, where each result repeats it', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    interpret.mockResolvedValue({
      intent: 'unknown',
      confidence: 0.1,
      parser_source: 'rules',
      task: null,
      event: null,
      agenda_query: null,
      task_action: null,
      clarifying_question: 'Which day?',
    });
    await render(<ListeningScreen />);
    await waitFor(() => expect(recognition.start).toHaveBeenCalled());
    await hear('remind me to', false);
    await wait(SILENCE_MS - 500);
    await hear('remind me to call mom', false);
    await wait(SILENCE_MS);
    await waitFor(() => expect(interpret).toHaveBeenCalledWith('remind me to call mom', 'UTC', expect.any(Date), null, 'en'));
  });

  it('finishes right away when you tap Remi', async () => {
    interpret.mockResolvedValue({
      intent: 'unknown',
      confidence: 0.1,
      parser_source: 'rules',
      task: null,
      event: null,
      agenda_query: null,
      task_action: null,
      clarifying_question: 'Which day?',
    });
    await render(<ListeningScreen />);
    await waitFor(() => expect(recognition.start).toHaveBeenCalled());
    await hear('buy milk', false);
    await fireEvent.press(screen.getByTestId('mic-button'));
    await waitFor(() => expect(interpret).toHaveBeenCalledWith('buy milk', 'UTC', expect.any(Date), null, 'en'));
  });

  it('gives up politely when nothing is said', async () => {
    await render(<ListeningScreen />);
    await waitFor(() => expect(recognition.start).toHaveBeenCalled());
    await wait(NO_SPEECH_MS);
    await waitFor(() => expect(screen.getByText(/didn’t hear anything/)).toBeTruthy());
    expect(interpret).not.toHaveBeenCalled();
  });

  it('explains when microphone access is denied', async () => {
    recognition.requestPermissionsAsync.mockResolvedValue({ granted: false });
    await render(<ListeningScreen />);
    await waitFor(() => expect(screen.getByText(/microphone access/)).toBeTruthy());
    expect(recognition.start).not.toHaveBeenCalled();
  });

  it('accepts a typed request', async () => {
    interpret.mockResolvedValue({
      intent: 'unknown',
      confidence: 0.1,
      parser_source: 'rules',
      task: null,
      event: null,
      agenda_query: null,
      task_action: null,
      clarifying_question: 'What should I remind you about?',
    });
    await render(<ListeningScreen />);
    await fireEvent.press(screen.getByTestId('type-toggle'));
    await fireEvent.changeText(screen.getByTestId('type-input'), 'hmm');
    await fireEvent.press(screen.getByTestId('type-send'));
    await waitFor(() => expect(screen.getByText('What should I remind you about?')).toBeTruthy());
  });

  it('stops everything and closes', async () => {
    await render(<ListeningScreen />);
    await fireEvent.press(screen.getByTestId('close-listening'));
    expect(recognition.abort).toHaveBeenCalled();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  describe('in Russian and Uzbek', () => {
    afterEach(async () => {
      await act(async () => useLanguage.getState().setLanguage('en'));
    });

    it('listens in Russian, sends the language, and answers in Russian', async () => {
      await act(async () => useLanguage.getState().setLanguage('ru'));
      interpret.mockResolvedValue({
        intent: 'create_task',
        confidence: 0.9,
        parser_source: 'rules',
        task: { title: 'позвонить маме', due_at: '2030-01-02T17:00:00Z', repeat_rule: null, notes: null },
        event: null,
        agenda_query: null,
        task_action: null,
        clarifying_question: null,
      });
      await render(<ListeningScreen />);
      await waitFor(() => expect(recognition.start).toHaveBeenCalled());
      expect(recognition.start).toHaveBeenCalledWith(expect.objectContaining({ lang: 'ru-RU' }));
      // "Remi is listening", in Russian and with a Russian voice.
      expect(speak).toHaveBeenCalledWith('Remi слушает', expect.objectContaining({ language: 'ru-RU' }));

      await say('напомни 2 января в 5 вечера позвонить маме');
      expect(interpret).toHaveBeenCalledWith(
        'напомни 2 января в 5 вечера позвонить маме',
        'UTC',
        expect.any(Date),
        null,
        'ru',
      );
      await waitFor(() => expect(screen.getByTestId('confirm-card')).toBeTruthy());
      const reply = speak.mock.calls[speak.mock.calls.length - 1];
      expect(reply[0]).toMatch(/^Понял\. Позвонить маме, .+\. Сохранить\?$/);
      expect(reply[1]).toEqual(expect.objectContaining({ language: 'ru-RU' }));
      expect(screen.getByText('Новое напоминание')).toBeTruthy();
      expect(screen.getByText('Подтвердить')).toBeTruthy();
    });

    it('listens in Uzbek and asks its question back in Uzbek', async () => {
      await act(async () => useLanguage.getState().setLanguage('uz'));
      interpret.mockResolvedValue({
        intent: 'unknown',
        confidence: 0.55,
        parser_source: 'rules',
        task: null,
        event: null,
        agenda_query: null,
        task_action: null,
        // The server writes its questions in the user's language.
        clarifying_question: 'Nimani eslatay?',
      });
      await render(<ListeningScreen />);
      await waitFor(() => expect(recognition.start).toHaveBeenCalled());
      expect(recognition.start).toHaveBeenCalledWith(expect.objectContaining({ lang: 'uz-UZ' }));
      expect(screen.getByText('Shoshilmang. Tugatgach, Remi’ni bosing')).toBeTruthy();

      await say('ertaga soat 5 da eslat');
      expect(interpret).toHaveBeenCalledWith('ertaga soat 5 da eslat', 'UTC', expect.any(Date), null, 'uz');
      await waitFor(() =>
        expect(speak).toHaveBeenLastCalledWith('Nimani eslatay?', expect.objectContaining({ language: 'uz-UZ' })),
      );
      // Remi listens for the answer, still in Uzbek.
      await waitFor(() => expect(recognition.start).toHaveBeenCalledTimes(2));
      expect(recognition.start).toHaveBeenLastCalledWith(expect.objectContaining({ lang: 'uz-UZ' }));
    });
  });
});
