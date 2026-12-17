import { fireEvent, render, screen } from '@testing-library/react-native';

import ChangePasswordScreen from '@/app/change-password';

const mockChangePassword = jest.fn();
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
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('@/src/components/OfflineBanner', () => ({ OfflineBanner: () => null }));
jest.mock('@/src/offline/network', () => ({ useIsOnline: () => true }));
jest.mock('@/src/auth/authStore', () => ({
  describeAuthError: (error: Error) => error.message,
  useAuthStore: (select: (state: unknown) => unknown) =>
    select({
      user: { id: 'u1', email: 'pat@example.com', display_name: null, timezone: 'Asia/Tashkent', created_at: '' },
      changePassword: mockChangePassword,
    }),
}));

beforeEach(() => {
  jest.clearAllMocks();
});

async function fill(current: string, next: string, confirm: string) {
  await fireEvent.changeText(screen.getByTestId('password-current'), current);
  await fireEvent.changeText(screen.getByTestId('password-new'), next);
  await fireEvent.changeText(screen.getByTestId('password-confirm'), confirm);
  await fireEvent.press(screen.getByRole('button', { name: 'Save new password' }));
}

test('checks the new password before calling the server', async () => {
  await render(<ChangePasswordScreen />);
  await fill('old-password', 'new-password-1', 'different-1');
  expect(screen.getByText('Passwords don’t match.')).toBeTruthy();
  expect(mockChangePassword).not.toHaveBeenCalled();
});

test('shows a server error and stays on the screen when the current password is wrong', async () => {
  mockChangePassword.mockRejectedValueOnce(new Error('Current password is incorrect'));
  await render(<ChangePasswordScreen />);
  await fill('wrong-password', 'new-password-1', 'new-password-1');
  expect(mockChangePassword).toHaveBeenCalledWith({
    current_password: 'wrong-password',
    new_password: 'new-password-1',
  });
  expect(screen.getByTestId('password-error')).toHaveTextContent(/Current password is incorrect/);
  expect(mockRouter.back).not.toHaveBeenCalled();
});

test('after a successful change it goes back to the profile', async () => {
  mockChangePassword.mockResolvedValueOnce(undefined);
  await render(<ChangePasswordScreen />);
  await fill('old-password', 'new-password-1', 'new-password-1');
  expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ content: 'Password changed' }));
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
});

test('opens the profile when there is no screen to go back to', async () => {
  mockRouter.canGoBack.mockReturnValueOnce(false);
  mockChangePassword.mockResolvedValueOnce(undefined);
  await render(<ChangePasswordScreen />);
  await fill('old-password', 'new-password-1', 'new-password-1');
  expect(mockRouter.replace).toHaveBeenCalledWith('/profile');
});
