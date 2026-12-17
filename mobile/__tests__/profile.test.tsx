import { fireEvent, render, screen } from '@testing-library/react-native';

import ProfileScreen from '@/app/profile';

const mockUpdateProfile = jest.fn();
const mockChangePassword = jest.fn();
const mockInvalidate = jest.fn(async () => undefined);
const mockToast = jest.fn();
const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) };

jest.mock('@ant-design/react-native', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    Icon: ({ name }: { name: string }) => <Text>{`icon-${name}`}</Text>,
    Toast: { success: (opts: unknown) => mockToast(opts) },
  };
});
jest.mock('@/src/components/ui/Button', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    Button: ({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) => (
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} onPress={disabled ? undefined : onPress}>
        <Text>{title}</Text>
      </Pressable>
    ),
  };
});
jest.mock('@/src/components/TimezonePicker', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    TimezonePicker: ({ value, onChange }: { value: string; onChange: (zone: string) => void }) => (
      <Pressable testID="tz" onPress={() => onChange('Europe/London')}>
        <Text>{value}</Text>
      </Pressable>
    ),
  };
});
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('@/src/components/OfflineBanner', () => ({ OfflineBanner: () => null }));
jest.mock('@/src/offline/network', () => ({ useIsOnline: () => true }));
jest.mock('@/src/query/client', () => ({ queryClient: { invalidateQueries: () => mockInvalidate() } }));
jest.mock('@/src/auth/authStore', () => ({
  describeAuthError: (error: Error) => error.message,
  useAuthStore: (select: (state: unknown) => unknown) =>
    select({
      user: { id: 'u1', email: 'pat@example.com', display_name: null, timezone: 'Asia/Tashkent', created_at: '' },
      updateProfile: mockUpdateProfile,
      changePassword: mockChangePassword,
    }),
}));

beforeEach(() => {
  jest.clearAllMocks();
});

test('shows the current profile with save disabled until something changes', async () => {
  await render(<ProfileScreen />);
  expect(screen.getByText('pat@example.com')).toBeTruthy();
  expect(screen.getByText('Asia/Tashkent')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Save profile' })).toBeDisabled();
});

test('saves name and timezone and reloads tasks when the timezone changes', async () => {
  mockUpdateProfile.mockResolvedValue({});
  await render(<ProfileScreen />);

  await fireEvent.changeText(screen.getByTestId('profile-name'), '  Pat  ');
  await fireEvent.press(screen.getByTestId('tz'));
  await fireEvent.press(screen.getByText('Save profile'));

  expect(mockUpdateProfile).toHaveBeenCalledWith({ display_name: 'Pat', timezone: 'Europe/London' });
  expect(mockInvalidate).toHaveBeenCalled();
  expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ content: 'Profile saved' }));
});

test('Change password opens its own screen', async () => {
  await render(<ProfileScreen />);
  expect(screen.queryByTestId('password-current')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Change password' }));
  expect(mockRouter.push).toHaveBeenCalledWith('/change-password');
});

test('Delete account opens the confirmation screen', async () => {
  await render(<ProfileScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));
  expect(mockRouter.push).toHaveBeenCalledWith('/delete-account');
});
