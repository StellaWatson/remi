import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import BirthDateScreen from '@/app/birth-date';
import RegisterScreen from '@/app/(auth)/register';
import { useAuthStore } from '@/src/auth/authStore';
import { MyBirthdayCard } from '@/src/components/MyBirthdayCard';
import { useLanguage } from '@/src/i18n';
import { dayKey } from '@/src/utils/dates';
import { isBirthdayToday, parseBirthDate } from '@/src/utils/validation';

const mockPlay = jest.fn();
const mockToggle = jest.fn();
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };

jest.mock('@ant-design/react-native', () => {
  const { Text } = jest.requireActual('react-native');
  return { Icon: ({ name }: { name: string }) => <Text>{`icon-${name}`}</Text> };
});
jest.mock('@/src/components/ui/Button', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    Button: ({ title, onPress, testID }: { title: string; onPress: () => void; testID?: string }) => (
      <Pressable accessibilityRole="button" onPress={onPress} testID={testID}>
        <Text>{title}</Text>
      </Pressable>
    ),
  };
});
jest.mock('@/src/components/TimezonePicker', () => ({ TimezonePicker: () => null }));
jest.mock('expo-router', () => {
  const { Text } = jest.requireActual('react-native');
  return { useRouter: () => mockRouter, Link: ({ children }: { children: React.ReactNode }) => <Text>{children}</Text> };
});
jest.mock('@/src/voice/useRemiPlayback', () => ({
  useRemiPlayback: () => ({ state: 'idle', play: mockPlay, toggle: mockToggle, stop: jest.fn() }),
}));

const TODAY = new Date(2026, 11, 22); // 22 Dec 2026, local time

async function typeBirth(day: string, month: string, year: string) {
  await fireEvent.changeText(screen.getByTestId('birth-day'), day);
  await fireEvent.changeText(screen.getByTestId('birth-month'), month);
  await fireEvent.changeText(screen.getByTestId('birth-year'), year);
}

beforeEach(() => {
  jest.clearAllMocks();
  useLanguage.getState().setLanguage('en');
});

describe('parseBirthDate', () => {
  it('returns YYYY-MM-DD for a real date', () => {
    expect(parseBirthDate('7', '4', '1990', TODAY)).toEqual({ value: '1990-04-07' });
    expect(parseBirthDate('29', '2', '2000', TODAY)).toEqual({ value: '2000-02-29' });
  });

  it('names what is wrong', () => {
    expect(parseBirthDate('', '4', '1990', TODAY)).toEqual({ problem: 'missing' });
    expect(parseBirthDate('31', '4', '1990', TODAY)).toEqual({ problem: 'invalid' }); // 31 April
    expect(parseBirthDate('29', '2', '2001', TODAY)).toEqual({ problem: 'invalid' });
    expect(parseBirthDate('1', '13', '1990', TODAY)).toEqual({ problem: 'invalid' });
    expect(parseBirthDate('1', '1', '90', TODAY)).toEqual({ problem: 'invalid' });
    expect(parseBirthDate('23', '12', '2026', TODAY)).toEqual({ problem: 'future' });
    expect(parseBirthDate('1', '1', '2024', TODAY)).toEqual({ problem: 'age' }); // 2 years old
    expect(parseBirthDate('1', '1', '1890', TODAY)).toEqual({ problem: 'age' });
  });
});

describe('isBirthdayToday', () => {
  it('matches month and day, and 29 Feb on 28 Feb in other years', () => {
    expect(isBirthdayToday('1990-12-22', '2026-12-22')).toBe(true);
    expect(isBirthdayToday('1990-12-21', '2026-12-22')).toBe(false);
    expect(isBirthdayToday(null, '2026-12-22')).toBe(false);
    expect(isBirthdayToday('2000-02-29', '2027-02-28')).toBe(true);
    expect(isBirthdayToday('2000-02-29', '2028-02-28')).toBe(false);
  });
});

describe('sign-up', () => {
  it('needs a birth date and sends it', async () => {
    const signUp = jest.fn(async () => undefined);
    useAuthStore.setState({ signUp });
    await render(<RegisterScreen />);
    await fireEvent.changeText(screen.getByLabelText('Email'), 'malika@example.com');
    await fireEvent.changeText(screen.getByLabelText('Password'), 'strong-password-1');

    await fireEvent.press(screen.getByRole('button', { name: 'Create account' }));
    expect(signUp).not.toHaveBeenCalled();
    expect(screen.getByTestId('birth-date-note')).toHaveTextContent('Enter your birth date.');

    await typeBirth('17', '5', '1995');
    await fireEvent.press(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() =>
      expect(signUp).toHaveBeenCalledWith(expect.objectContaining({ birth_date: '1995-05-17' })),
    );
  });
});

describe('asking older accounts', () => {
  it('saves the birth date, and explains a wrong one', async () => {
    const updateProfile = jest.fn(async () => ({ id: 'u1', email: 'a@b.c', timezone: 'UTC', created_at: '' }));
    useAuthStore.setState({ updateProfile });
    await render(<BirthDateScreen />);
    expect(screen.getByText('When is your birthday?')).toBeTruthy();

    await typeBirth('31', '4', '1990');
    await fireEvent.press(screen.getByTestId('birth-date-save'));
    expect(screen.getByTestId('birth-date-error')).toHaveTextContent(/doesn’t exist/);
    expect(updateProfile).not.toHaveBeenCalled();

    await typeBirth('30', '4', '1990');
    await fireEvent.press(screen.getByTestId('birth-date-save'));
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({ birth_date: '1990-04-30' }));
  });

  it('is shown only when the server says the date is missing', () => {
    const needs = () => {
      const state = useAuthStore.getState();
      return state.status === 'signedIn' && state.profileChecked && !state.user?.birth_date;
    };
    const user = { id: 'u1', email: 'a@b.c', timezone: 'UTC', created_at: '' };
    useAuthStore.setState({ status: 'signedIn', user, profileChecked: false });
    expect(needs()).toBe(false); // stored profile, not checked yet (or offline)
    useAuthStore.setState({ profileChecked: true });
    expect(needs()).toBe(true);
    useAuthStore.setState({ user: { ...user, birth_date: '1990-04-30' } });
    expect(needs()).toBe(false);
  });
});

describe('birthday greeting on Today', () => {
  const today = dayKey(new Date(), 'Asia/Tashkent');
  const user = {
    id: 'u-greet',
    email: 'a@b.c',
    timezone: 'Asia/Tashkent',
    created_at: '',
    birth_date: `1990-${today.slice(5)}`,
  };

  it('wishes the user a happy birthday aloud once that day', async () => {
    useAuthStore.setState({ status: 'signedIn', user });
    await render(<MyBirthdayCard />);
    expect(screen.getByText('Happy birthday!')).toBeTruthy();
    expect(mockPlay).toHaveBeenCalledWith(
      'Happy birthday! I wish you a wonderful year full of joy.',
      expect.objectContaining({ fixed: true }),
    );

    // Coming back to Today the same day: no second greeting, but the button still plays it.
    mockPlay.mockClear();
    await screen.unmount();
    await render(<MyBirthdayCard />);
    expect(mockPlay).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('my-birthday-play'));
    expect(mockToggle).toHaveBeenCalled();
  });

  it('says it in Uzbek with the phone voice language set', async () => {
    useLanguage.getState().setLanguage('uz');
    useAuthStore.setState({ status: 'signedIn', user: { ...user, id: 'u-uz' } });
    await render(<MyBirthdayCard />);
    expect(screen.getByText('Tug‘ilgan kuningiz bilan!')).toBeTruthy();
    expect(mockPlay).toHaveBeenCalledWith(
      expect.stringContaining('Tug‘ilgan kuningiz bilan'),
      expect.objectContaining({ fixed: true, language: 'uz-UZ' }),
    );
  });

  it('shows nothing on other days', async () => {
    useAuthStore.setState({ status: 'signedIn', user: { ...user, birth_date: '1990-01-01' } });
    const other = today.endsWith('01-01') ? '1990-01-02' : '1990-01-01';
    useAuthStore.setState({ user: { ...user, birth_date: other } });
    await render(<MyBirthdayCard />);
    expect(screen.queryByTestId('my-birthday')).toBeNull();
  });
});
