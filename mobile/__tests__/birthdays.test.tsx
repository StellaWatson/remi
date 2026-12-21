import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Share } from 'react-native';

import BirthdaysScreen from '@/app/birthdays';
import SurpriseScreen from '@/app/birthday/[id]';
import type { Birthday } from '@/src/api/types';
import { daysInMonth, soonestBirthday } from '@/src/birthdays/useBirthdays';
import { BirthdayCard } from '@/src/components/BirthdayCard';
import { useLanguage } from '@/src/i18n';

const mockPush = jest.fn();
const mockList = jest.fn();
const mockAdd = jest.fn();
const mockCreateSurprise = jest.fn();
const mockSpeak = jest.fn();

jest.mock('@/src/api', () => ({
  apiClient: {
    listBirthdays: () => mockList(),
    addBirthday: (input: unknown) => mockAdd(input),
    deleteBirthday: jest.fn(),
    createSurprise: (id: string, input: unknown) => mockCreateSurprise(id, input),
  },
}));
jest.mock('@/src/auth/authStore', () => ({
  useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({ user: { id: 'u1' } }),
}));
jest.mock('@/src/voice/remiSpeaker', () => ({
  speakAsRemi: (text: string, _callbacks: unknown, _style: unknown, options: unknown) => mockSpeak(text, options),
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
    jest.clearAllMocks();
    useLanguage.getState().setLanguage('en');
    jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
  });

  it('sends a free surprise and opens the share sheet', async () => {
    mockList.mockResolvedValue([birthday()]);
    mockCreateSurprise.mockResolvedValue({ url: 'https://remi.example/s/abc' });
    await render(withQuery(<SurpriseScreen />));
    const wish = await screen.findByTestId('surprise-wish');
    // The free style says just "Happy birthday", and it cannot be changed.
    expect(wish.props.value).toBe('Happy birthday, Malika!');
    expect(wish.props.editable).toBe(false);
    expect(screen.getByTestId('surprise-hint')).toHaveTextContent(/says just “Happy birthday”/);

    await fireEvent.press(screen.getByTestId('surprise-hear'));
    expect(mockSpeak).toHaveBeenCalledWith('Happy birthday, Malika!', { occasion: 'birthday_simple', language: undefined });

    await fireEvent.press(screen.getByTestId('surprise-lang-uz'));
    await fireEvent.press(screen.getByTestId('surprise-send'));
    await waitFor(() =>
      expect(mockCreateSurprise).toHaveBeenCalledWith('b1', {
        wish: 'Tug‘ilgan kuning bilan, Malika!',
        style: 'simple',
        language: 'uz',
      }),
    );
    await waitFor(() =>
      expect(Share.share).toHaveBeenCalledWith({
        message: 'Malika, I made you a birthday surprise: https://remi.example/s/abc',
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

  it('paid styles can be previewed but not sent yet', async () => {
    mockList.mockResolvedValue([birthday()]);
    await render(withQuery(<SurpriseScreen />));
    await fireEvent.press(await screen.findByTestId('surprise-style-party'));
    expect(screen.getByTestId('surprise-send')).toBeDisabled();
    expect(screen.getByTestId('surprise-note')).toHaveTextContent('Paid styles open soon. The simple one is free.');
    expect(screen.getByTestId('surprise-style-party')).toHaveTextContent(/3\s000\sso‘m/);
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
          thank_text: 'Rahmat, Aziz!',
          thanked_at: '2026-12-21T09:00:00Z',
          created_at: '2026-12-20T09:00:00Z',
        },
      }),
    ]);
    await render(withQuery(<SurpriseScreen />));
    expect(await screen.findByTestId('surprise-status')).toHaveTextContent(/Malika loved your surprise!.*Played 3 times/);
    expect(screen.getByTestId('surprise-thanks')).toHaveTextContent('“Rahmat, Aziz!”');
    expect(screen.getByText('Make a new surprise')).toBeTruthy();
  });
});
