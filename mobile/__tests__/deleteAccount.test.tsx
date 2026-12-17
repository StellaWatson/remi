import { fireEvent, render, screen } from '@testing-library/react-native';

import DeleteAccountScreen from '@/app/delete-account';

const mockDeleteAccount = jest.fn();
const mockToast = jest.fn();

jest.mock('@ant-design/react-native', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    Icon: ({ name }: { name: string }) => <Text>{`icon-${name}`}</Text>,
    Toast: { info: (opts: unknown) => mockToast(opts) },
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
jest.mock('@/src/components/OfflineBanner', () => ({ OfflineBanner: () => null }));
jest.mock('@/src/offline/network', () => ({ useIsOnline: () => true }));
jest.mock('@/src/legal', () => ({ openPrivacyPolicy: jest.fn() }));
jest.mock('@/src/auth/authStore', () => ({
  describeAuthError: (error: Error) => error.message,
  useAuthStore: (select: (state: unknown) => unknown) =>
    select({
      user: { id: 'u1', email: 'pat@example.com', display_name: null, timezone: 'UTC', created_at: '' },
      deleteAccount: mockDeleteAccount,
    }),
}));

beforeEach(() => {
  jest.clearAllMocks();
});

test('explains what is deleted and asks for the password first', async () => {
  await render(<DeleteAccountScreen />);
  expect(screen.getByText(/permanently deletes pat@example.com/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
  expect(screen.getByText('Enter your password to confirm.')).toBeTruthy();
  expect(mockDeleteAccount).not.toHaveBeenCalled();
});

test('shows the server error when the password is wrong', async () => {
  mockDeleteAccount.mockRejectedValueOnce(new Error('Password is incorrect'));
  await render(<DeleteAccountScreen />);
  await fireEvent.changeText(screen.getByTestId('delete-password'), 'wrong');
  await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
  expect(mockDeleteAccount).toHaveBeenCalledWith('wrong');
  expect(screen.getByTestId('delete-error')).toHaveTextContent(/Password is incorrect/);
  expect(mockToast).not.toHaveBeenCalled();
});

test('deletes the account with the password', async () => {
  mockDeleteAccount.mockResolvedValueOnce(undefined);
  await render(<DeleteAccountScreen />);
  await fireEvent.changeText(screen.getByTestId('delete-password'), 'strong-password-123');
  await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
  expect(mockDeleteAccount).toHaveBeenCalledWith('strong-password-123');
  expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ content: 'Your account was deleted' }));
});
