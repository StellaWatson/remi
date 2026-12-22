import { Toast } from '@ant-design/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Linking, Share } from 'react-native';

import BirthdaysScreen from '@/app/birthdays';
import SurpriseScreen from '@/app/birthday/[id]';
import type { Birthday } from '@/src/api/types';
import { daysInMonth, soonestBirthday } from '@/src/birthdays/useBirthdays';
import { BirthdayCard } from '@/src/components/BirthdayCard';
import { useLanguage } from '@/src/i18n';
import { useVoicePrefs } from '@/src/voice/voicePrefs';

const mockPush = jest.fn();
const mockList = jest.fn();
const mockAdd = jest.fn();
const mockCreateSurprise = jest.fn();
const mockSpeak = jest.fn();
const mockProviders = jest.fn();
const mockCreateOrder = jest.fn();
const mockGetOrder = jest.fn();
const mockOpenBrowser = jest.fn();

jest.mock('@/src/api', () => ({
  apiClient: {
    listBirthdays: () => mockList(),
    addBirthday: (input: unknown) => mockAdd(input),
    deleteBirthday: jest.fn(),
    createSurprise: (id: string, input: unknown) => mockCreateSurprise(id, input),
    getPaymentProviders: () => mockProviders(),
    createOrder: (input: unknown) => mockCreateOrder(input),
    getOrder: (id: string, language: string) => mockGetOrder(id, language),
  },
}));
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (url: string) => mockOpenBrowser(url),
  openAuthSessionAsync: (url: string, returnUrl: string) => mockOpenBrowser(url, returnUrl),
}));
jest.mock('expo-linking', () => ({ createURL: (path: string) => `voicetodo://${path}` }));
jest.mock('@/src/auth/authStore', () => ({
  useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({ user: { id: 'u1' } }),
}));
type SpeakCallbacks = { onStart?: () => void; onDone?: () => void };
let mockVoice: SpeakCallbacks = {};
const mockStopSpeaking = jest.fn();
jest.mock('@/src/voice/remiSpeaker', () => ({
  speakAsRemi: (text: string, callbacks: SpeakCallbacks, _style: unknown, options: unknown) => {
    mockVoice = callbacks;
    mockSpeak(text, options);
  },
  stopSpeaking: () => mockStopSpeaking(),
}));
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useRouter: () => ({ push: mockPush }),
  useLocalSearchParams: () => ({ id: 'b1' }),
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('@ant-design/react-native', () => ({
  Toast: { success: jest.fn(), info: jest.fn() },
  Modal: { alert: jest.fn() },
}));
jest.mock('@/src/components/ui/Button', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    Button: ({ title, onPress, disabled, testID }: { title: string; onPress: () => void; disabled?: boolean; testID?: string }) => (
      <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} testID={testID}>
        <Text>{title}</Text>
      </Pressable>
    ),
  };
});

function birthday(overrides: Partial<Birthday> = {}): Birthday {
  return {
    id: 'b1',
    name: 'Malika',
    month: 12,
    day: 21,
    next_date: '2026-12-21',
    days_until: 1,
    latest_surprise: null,
    ...overrides,
  };
}

function withQuery(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

describe('birthday helpers', () => {
  it('knows month lengths, with February 29 allowed', () => {
    expect(daysInMonth(2)).toBe(29);
    expect(daysInMonth(4)).toBe(30);
    expect(daysInMonth(12)).toBe(31);
  });

  it('shows only today’s or tomorrow’s birthday on Today', () => {
    expect(soonestBirthday([birthday({ days_until: 3 })])).toBeNull();
    expect(soonestBirthday([birthday({ days_until: 0, name: 'Aziz' })])?.name).toBe('Aziz');
    expect(soonestBirthday(undefined)).toBeNull();
  });
});

describe('Birthdays', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useLanguage.getState().setLanguage('en');
  });

  it('lists birthdays with the next one on top', async () => {
    mockList.mockResolvedValue([
      birthday(),
      birthday({ id: 'b2', name: 'Aziz', month: 1, day: 14, next_date: '2027-01-14', days_until: 25 }),
    ]);
    await render(withQuery(<BirthdaysScreen />));
    expect(await screen.findByTestId('birthday-banner')).toHaveTextContent(/TOMORROW.*It’s Malika’s birthday/);
    expect(screen.getByTestId('birthday-Malika')).toHaveTextContent(/Tomorrow/);
    expect(screen.getByTestId('birthday-Aziz')).toHaveTextContent(/In 25 days/);
    await fireEvent.press(screen.getByTestId('birthday-banner-surprise'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/birthday/[id]', params: { id: 'b1' } });
  });

  it('adds a birthday with day and month only', async () => {
    mockList.mockResolvedValue([]);
    mockAdd.mockResolvedValue(birthday());
    await render(withQuery(<BirthdaysScreen />));
    expect(await screen.findByTestId('birthdays-empty')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('birthday-save'));
    expect(screen.getByTestId('birthday-error')).toHaveTextContent('Write the name first.');

    await fireEvent.changeText(screen.getByTestId('birthday-name'), '  Malika ');
    await fireEvent.press(screen.getByTestId('birthday-month-2'));
    await fireEvent.changeText(screen.getByTestId('birthday-day'), '30');
    await fireEvent.press(screen.getByTestId('birthday-save'));
    expect(screen.getByTestId('birthday-error')).toHaveTextContent('Pick a real day of the month.');
    expect(mockAdd).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('birthday-day'), '29');
    await fireEvent.press(screen.getByTestId('birthday-save'));
    await waitFor(() => expect(mockAdd).toHaveBeenCalledWith({ name: 'Malika', month: 2, day: 29 }));
  });

  it('shows the Today card only when a birthday is close', async () => {
    mockList.mockResolvedValue([birthday({ days_until: 0 })]);
    await render(withQuery(<BirthdayCard />));
    expect(await screen.findByTestId('today-birthday')).toHaveTextContent(/TODAY.*It’s Malika’s birthday/);
  });

  it('follows the app language', async () => {
    useLanguage.getState().setLanguage('uz');
    mockList.mockResolvedValue([birthday()]);
    await render(withQuery(<BirthdaysScreen />));
    expect(await screen.findByTestId('birthday-banner')).toHaveTextContent(/ERTAGA.*Malikaning tug‘ilgan kuni/);
  });
});

describe('Surprise', () => {
  beforeEach(() => {
    useVoicePrefs.setState({ voiceStyle: 'woman_cheerful' });
    jest.clearAllMocks();
    useLanguage.getState().setLanguage('en');
    jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    mockProviders.mockResolvedValue({ providers: [], test_mode: false });
  });

  it('sends a free surprise, then shows the card to send in Telegram', async () => {
    const made = {
      id: 's1',
      url: 'https://remi.example/s/abc',
      wish: 'Tug‘ilgan kuning bilan, Malika!',
      style: 'simple',
      language: 'uz',
      play_count: 0,
      voice: 'woman_cheerful',
      thank_text: null,
      thanked_at: null,
      created_at: '2026-12-21T09:00:00Z',
    };
    mockList.mockResolvedValueOnce([birthday()]).mockResolvedValue([birthday({ latest_surprise: made })]);
    mockCreateSurprise.mockResolvedValue(made);
    await render(withQuery(<SurpriseScreen />));
    const wish = await screen.findByTestId('surprise-wish');
    // The free style says just "Happy birthday", and it cannot be changed.
    expect(wish.props.value).toBe('Happy birthday, Malika!');
    expect(wish.props.editable).toBe(false);
    expect(screen.getByTestId('surprise-hint')).toHaveTextContent(/says just “Happy birthday”/);

    await fireEvent.press(screen.getByTestId('surprise-hear'));
    expect(mockSpeak).toHaveBeenCalledWith('Happy birthday, Malika!', { occasion: 'birthday_simple', language: undefined });

    // The friend hears the wish in the Remi voice chosen on the Today page.
    useVoicePrefs.setState({ voiceStyle: 'man_normal' });
    await fireEvent.press(screen.getByTestId('surprise-lang-uz'));
    await fireEvent.press(screen.getByTestId('surprise-send'));
    await waitFor(() =>
      expect(mockCreateSurprise).toHaveBeenCalledWith('b1', {
        wish: 'Tug‘ilgan kuning bilan, Malika!',
        style: 'simple',
        language: 'uz',
        voice: 'man_normal',
      }),
    );
    // The card shows what Malika will see, in the page's language.
    const card = await screen.findByTestId('surprise-card');
    expect(card).toHaveTextContent(/Tug‘ilgan kuning bilan, Malika!/);
    expect(screen.queryByTestId('surprise-send')).toBeNull();
    const spoken = mockSpeak.mock.calls.length;
    await fireEvent.press(screen.getByTestId('surprise-card-hear'));
    expect(mockSpeak).toHaveBeenLastCalledWith('Tug‘ilgan kuning bilan, Malika!', {
      occasion: 'birthday_simple',
      language: 'uz-UZ',
    });
    // While Remi's voice loads there is a spinner; once he speaks, a tap stops him.
    expect(screen.getByTestId('surprise-card-loading')).toBeTruthy();
    await act(async () => mockVoice.onStart?.());
    expect(screen.getByLabelText('Stop')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('surprise-card-hear'));
    expect(mockStopSpeaking).toHaveBeenCalled();
    expect(screen.getByLabelText('Hear Remi say it')).toBeTruthy();
    // Stopping doesn't start him again.
    expect(mockSpeak).toHaveBeenCalledTimes(spoken + 1);

    await fireEvent.press(screen.getByTestId('surprise-telegram'));
    expect(Linking.openURL).toHaveBeenCalledWith(
      'https://t.me/share/url?url=https%3A%2F%2Fremi.example%2Fs%2Fabc&text=' +
        encodeURIComponent('Malika, senga tug‘ilgan kun syurprizi tayyorladim! Ochib, Remi’ni tinglab ko‘r.'),
    );
    await fireEvent.press(screen.getByTestId('surprise-share-again'));
    await waitFor(() =>
      expect(Share.share).toHaveBeenCalledWith({
        message: 'Malika, senga tug‘ilgan kun syurprizi tayyorladim: https://remi.example/s/abc',
      }),
    );
  });

  it('each style has its own wish, decorations and voice', async () => {
    mockList.mockResolvedValue([birthday()]);
    await render(withQuery(<SurpriseScreen />));
    await fireEvent.press(await screen.findByTestId('surprise-style-party'));
    const wish = screen.getByTestId('surprise-wish');
    expect(wish.props.value).toMatch(/^Happy birthday, Malika! Bright as candles, loud as confetti/);
    expect(wish.props.editable).toBe(true);
    expect(screen.getByTestId('surprise-confetti')).toBeTruthy();
    expect(screen.queryByTestId('surprise-cake')).toBeNull();
    await fireEvent.press(screen.getByTestId('surprise-hear'));
    expect(mockSpeak).toHaveBeenLastCalledWith(wish.props.value, { occasion: 'birthday_party', language: undefined });

    // Own words stay with their style.
    await fireEvent.changeText(screen.getByTestId('surprise-wish'), 'You are my sunshine, Malika!');
    await fireEvent.press(screen.getByTestId('surprise-style-cake'));
    expect(screen.getByTestId('surprise-wish').props.value).toMatch(/sweet as cake, light as balloons/);
    expect(screen.getByTestId('surprise-cake')).toBeTruthy();
    expect(screen.getByTestId('surprise-balloons')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('surprise-lang-ru'));
    await fireEvent.press(screen.getByTestId('surprise-hear'));
    expect(mockSpeak).toHaveBeenLastCalledWith(expect.stringMatching(/^С днём рождения, Malika! Пусть этот год/), {
      occasion: 'birthday_cake',
      language: 'ru-RU',
    });
    await fireEvent.press(screen.getByTestId('surprise-style-party'));
    expect(screen.getByTestId('surprise-wish').props.value).toBe('You are my sunshine, Malika!');
  });

  it('paid styles can be previewed but not sent before payments open', async () => {
    mockList.mockResolvedValue([birthday()]);
    await render(withQuery(<SurpriseScreen />));
    await fireEvent.press(await screen.findByTestId('surprise-style-party'));
    await waitFor(() => expect(mockProviders).toHaveBeenCalled());
    expect(screen.getByTestId('surprise-send')).toBeDisabled();
    expect(screen.getByTestId('surprise-note')).toHaveTextContent('Paid styles open soon. The simple one is free.');
    expect(screen.getByTestId('surprise-style-party')).toHaveTextContent(/3\s000\sso‘m/);
    expect(screen.getByTestId('surprise-style-party')).toHaveTextContent(/Soon/);
  });

  it('after paying, the birthday page shows the new card, ready for Telegram', async () => {
    const cakeSurprise = {
      id: 's2',
      url: 'https://remi.example/s/cake1',
      wish: 'Sweet wishes, Malika!',
      style: 'cake',
      language: 'en',
      play_count: 0,
      voice: 'woman_cheerful',
      thank_text: null,
      thanked_at: null,
      created_at: '2026-12-21T17:01:00Z',
    };
    // Once paid, the server's list has the new surprise.
    mockList.mockResolvedValueOnce([birthday()]).mockResolvedValue([birthday({ latest_surprise: cakeSurprise })]);
    mockProviders.mockResolvedValue({ providers: ['click', 'payme'], test_mode: false });
    const order = {
      id: 'o2',
      number: 123456789,
      kind: 'surprise',
      provider: 'click',
      status: 'pending',
      amount_uzs: 5000,
      item_id: null,
      surprise: null,
      pay_url: 'https://my.click.uz/services/pay/?x=1',
      expires_at: '2026-12-21T18:00:00Z',
      created_at: '2026-12-21T17:00:00Z',
    };
    mockCreateOrder.mockResolvedValue(order);
    mockGetOrder.mockResolvedValue({
      ...order,
      status: 'paid',
      pay_url: null,
      surprise: cakeSurprise,
    });
    await render(withQuery(<SurpriseScreen />));
    await fireEvent.press(await screen.findByTestId('surprise-style-cake'));
    await fireEvent.changeText(screen.getByTestId('surprise-wish'), 'Sweet wishes, Malika!');
    await waitFor(() => expect(screen.getByTestId('surprise-note')).toHaveTextContent(/Pay with Click or Payme/));
    expect(screen.getByTestId('surprise-style-cake')).not.toHaveTextContent(/Soon/);
    await fireEvent.press(screen.getByText('Pay 5 000 so‘m and send'));

    expect(screen.getByTestId('buy-sheet')).toHaveTextContent(/Cake and balloons for Malika/);
    await fireEvent.press(screen.getByRole('button', { name: /Pay 5\s000\sso‘m with Click/ }));
    expect(mockCreateOrder).toHaveBeenCalledWith({
      kind: 'surprise',
      birthday_id: 'b1',
      style: 'cake',
      wish: 'Sweet wishes, Malika!',
      language: 'en',
      provider: 'click',
      ui_language: 'en',
      voice: 'woman_cheerful',
    });
    expect(mockCreateSurprise).not.toHaveBeenCalled();
    expect(mockOpenBrowser).toHaveBeenCalledWith('https://my.click.uz/services/pay/?x=1', 'voicetodo://payment-done');

    // No extra step: the sheet closes and the card is on the birthday page.
    expect(await screen.findByTestId('surprise-card')).toBeTruthy();
    expect(screen.queryByTestId('buy-sheet')).toBeNull();
    expect(Toast.success).toHaveBeenCalledWith({ content: 'Paid! Your card is ready to send.', duration: 2 });
    // The paid card replaces the editor: no pay button any more.
    expect(await screen.findByTestId('surprise-card-wish')).toHaveTextContent('“Sweet wishes, Malika!”');
    expect(screen.getByTestId('surprise-card')).toHaveTextContent(/Happy birthday, Malika!/);
    expect(screen.queryByText(/Pay 5 000/)).toBeNull();
    await fireEvent.press(screen.getByTestId('surprise-card-hear'));
    expect(mockSpeak).toHaveBeenLastCalledWith('Sweet wishes, Malika!', { occasion: 'birthday_cake', language: undefined });
    await fireEvent.press(screen.getByTestId('surprise-telegram'));
    expect(Linking.openURL).toHaveBeenCalledWith(expect.stringContaining('url=https%3A%2F%2Fremi.example%2Fs%2Fcake1'));
  });

  it('shows the thank-you from the last surprise', async () => {
    mockList.mockResolvedValue([
      birthday({
        latest_surprise: {
          id: 's1',
          url: 'https://remi.example/s/abc',
          wish: 'Hi',
          style: 'simple',
          language: 'uz',
          play_count: 3,
      voice: 'woman_cheerful',
          thank_text: 'Rahmat, Aziz!',
          thanked_at: '2026-12-21T09:00:00Z',
          created_at: '2026-12-20T09:00:00Z',
        },
      }),
    ]);
    await render(withQuery(<SurpriseScreen />));
    expect(await screen.findByTestId('surprise-status')).toHaveTextContent(/Malika loved your surprise!.*Played 3 times/);
    expect(screen.getByTestId('surprise-thanks')).toHaveTextContent('“Rahmat, Aziz!”');

    // A new surprise opens the editor; the card is one tap away.
    await fireEvent.press(screen.getByText('Make a new surprise'));
    expect(screen.getByTestId('surprise-send')).toBeTruthy();
    expect(screen.queryByTestId('surprise-card')).toBeNull();
    await fireEvent.press(screen.getByTestId('surprise-back'));
    expect(screen.getByTestId('surprise-card')).toBeTruthy();
  });
});
