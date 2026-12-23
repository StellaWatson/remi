import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { ReminderBanner } from '@/src/components/ReminderBanner';
import { RemindersCard } from '@/src/components/RemindersCard';
import { useLanguage } from '@/src/i18n';
import {
  cleanReminderText,
  deliverReminder,
  takeSpeakParam,
  useReminderInbox,
} from '@/src/notifications/reminderInbox';
import {
  disableReminders,
  enableReminders,
  keyToBytes,
  refreshReminders,
  reminderSupport,
} from '@/src/notifications/webPush';

const mockSpeak = jest.fn();
const mockStop = jest.fn();
const mockApi = {
  getPushConfig: jest.fn(),
  subscribePush: jest.fn(),
  unsubscribePush: jest.fn(),
  sendTestPush: jest.fn(),
};

jest.mock('@/src/voice/remiSpeaker', () => ({
  speakAsRemi: (text: string) => mockSpeak(text),
  stopSpeaking: () => mockStop(),
}));
jest.mock('@/src/api', () => ({
  get apiClient() {
    return mockApi;
  },
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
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

// A real VAPID public key shape: 65 bytes, base64url.
const PUBLIC_KEY = 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM';

type FakeSub = {
  endpoint: string;
  options: { applicationServerKey: ArrayBuffer | null };
  toJSON: () => { keys: { p256dh: string; auth: string } };
  unsubscribe: jest.Mock;
};

function fakeSubscription(key: Uint8Array | null = keyToBytes(PUBLIC_KEY)): FakeSub {
  return {
    endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
    options: { applicationServerKey: key ? key.slice().buffer : null },
    toJSON: () => ({ keys: { p256dh: 'p256dh-key', auth: 'auth-key' } }),
    unsubscribe: jest.fn().mockResolvedValue(true),
  };
}

/** Pretend to be a browser with push support. */
function fakeBrowser({
  permission = 'default' as NotificationPermission,
  answer = 'granted' as NotificationPermission,
  existing = null as FakeSub | null,
  userAgent = 'Mozilla/5.0 (Linux; Android 15) Chrome/140',
  standalone = false,
} = {}) {
  const created = fakeSubscription();
  const pushManager = {
    getSubscription: jest.fn().mockResolvedValue(existing),
    subscribe: jest.fn().mockResolvedValue(created),
  };
  const registration = { pushManager };
  const g = globalThis as Record<string, unknown>;
  const Notification = { permission, requestPermission: jest.fn().mockResolvedValue(answer) };
  g.Notification = Notification;
  g.PushManager = function PushManager() {};
  (g.window as Record<string, unknown>).Notification = Notification;
  (g.window as Record<string, unknown>).PushManager = g.PushManager;
  (g.window as Record<string, unknown>).matchMedia = () => ({ matches: standalone });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      userAgent,
      maxTouchPoints: 0,
      serviceWorker: {
        getRegistration: jest.fn().mockResolvedValue(registration),
        register: jest.fn().mockResolvedValue(registration),
        ready: Promise.resolve(registration),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      },
    },
  });
  return { pushManager, created, Notification };
}

const originalNavigator = globalThis.navigator;

beforeEach(() => {
  jest.clearAllMocks();
  jest.replaceProperty(Platform, 'OS', 'web');
  mockApi.getPushConfig.mockResolvedValue({ enabled: true, public_key: PUBLIC_KEY });
  mockApi.subscribePush.mockResolvedValue(undefined);
  mockApi.unsubscribePush.mockResolvedValue(undefined);
  mockApi.sendTestPush.mockResolvedValue({ sent: 1 });
  useReminderInbox.getState().clear();
  useLanguage.getState().setLanguage('en');
});

afterEach(() => {
  jest.restoreAllMocks();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: originalNavigator });
  const g = globalThis as Record<string, unknown>;
  delete g.Notification;
  delete g.PushManager;
  delete (g.window as Record<string, unknown>).Notification;
  delete (g.window as Record<string, unknown>).PushManager;
});

describe('keyToBytes', () => {
  it('decodes a base64url VAPID key into its 65 bytes', () => {
    const bytes = keyToBytes(PUBLIC_KEY);
    expect(bytes).toHaveLength(65);
    expect(bytes[0]).toBe(0x04); // uncompressed point
    const expected = Buffer.from(PUBLIC_KEY.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    expect(Array.from(bytes)).toEqual(Array.from(expected));
  });
});

describe('reminderSupport', () => {
  it('is unsupported in the phone app', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    expect(reminderSupport()).toBe('unsupported');
  });

  it('is supported in Chrome on Android', () => {
    fakeBrowser();
    expect(reminderSupport()).toBe('supported');
  });

  it('needs install in an iPhone Safari tab', () => {
    fakeBrowser({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari' });
    expect(reminderSupport()).toBe('needs-install');
  });

  it('is supported on iPhone once installed on the home screen', () => {
    fakeBrowser({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari', standalone: true });
    expect(reminderSupport()).toBe('supported');
  });
});

describe('enableReminders', () => {
  it('subscribes with the server key and sends the address in the app language', async () => {
    const { pushManager } = fakeBrowser();
    await expect(enableReminders('uz')).resolves.toBe('on');
    const options = pushManager.subscribe.mock.calls[0][0];
    expect(options.userVisibleOnly).toBe(true);
    expect(Array.from(options.applicationServerKey as Uint8Array)).toEqual(Array.from(keyToBytes(PUBLIC_KEY)));
    expect(mockApi.subscribePush).toHaveBeenCalledWith({
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
      language: 'uz',
    });
  });

  it('stops when the user says no', async () => {
    const { pushManager } = fakeBrowser({ answer: 'denied' });
    await expect(enableReminders('en')).resolves.toBe('denied');
    expect(pushManager.subscribe).not.toHaveBeenCalled();
    expect(mockApi.subscribePush).not.toHaveBeenCalled();
  });

  it('reports when the server has no keys', async () => {
    fakeBrowser();
    mockApi.getPushConfig.mockResolvedValue({ enabled: false, public_key: null });
    await expect(enableReminders('en')).resolves.toBe('server-off');
  });

  it('re-subscribes when the server key changed', async () => {
    const old = fakeSubscription(new Uint8Array(65).fill(7));
    const { pushManager } = fakeBrowser({ existing: old });
    await expect(enableReminders('en')).resolves.toBe('on');
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(pushManager.subscribe).toHaveBeenCalled();
  });

  it('reuses the current address when the key is the same', async () => {
    const { pushManager } = fakeBrowser({ existing: fakeSubscription() });
    await expect(enableReminders('en')).resolves.toBe('on');
    expect(pushManager.subscribe).not.toHaveBeenCalled();
    expect(mockApi.subscribePush).toHaveBeenCalled();
  });

  it('reports a failure when the server is unreachable', async () => {
    fakeBrowser();
    mockApi.subscribePush.mockRejectedValue(new Error('offline'));
    await expect(enableReminders('en')).resolves.toBe('failed');
  });
});

describe('disable and refresh', () => {
  it('removes the address from the server and the browser', async () => {
    const existing = fakeSubscription();
    fakeBrowser({ permission: 'granted', existing });
    await disableReminders();
    expect(mockApi.unsubscribePush).toHaveBeenCalledWith(existing.endpoint);
    expect(existing.unsubscribe).toHaveBeenCalled();
  });

  it('refresh re-sends an existing address without asking', async () => {
    const { Notification } = fakeBrowser({ permission: 'granted', existing: fakeSubscription() });
    await refreshReminders('ru');
    expect(Notification.requestPermission).not.toHaveBeenCalled();
    expect(mockApi.subscribePush).toHaveBeenCalledWith(expect.objectContaining({ language: 'ru' }));
  });

  it('refresh does nothing without permission', async () => {
    fakeBrowser({ permission: 'default', existing: fakeSubscription() });
    await refreshReminders('ru');
    expect(mockApi.subscribePush).not.toHaveBeenCalled();
  });
});

describe('reminder inbox', () => {
  it('cleans reminder text', () => {
    expect(cleanReminderText('  Call\n  mom  ')).toBe('Call mom');
    expect(cleanReminderText('')).toBeNull();
    expect(cleanReminderText(42)).toBeNull();
    expect(cleanReminderText('x'.repeat(500))).toHaveLength(300);
  });

  it('shows and says a delivered reminder', () => {
    deliverReminder("It's time: Call mom");
    expect(useReminderInbox.getState().text).toBe("It's time: Call mom");
    expect(mockSpeak).toHaveBeenCalledWith("It's time: Call mom");
  });

  it('ignores empty messages', () => {
    deliverReminder(undefined);
    expect(useReminderInbox.getState().text).toBeNull();
    expect(mockSpeak).not.toHaveBeenCalled();
  });

  it('reads ?speak= once and removes it from the address', () => {
    const replaceState = jest.fn();
    const g = globalThis as Record<string, unknown>;
    const win = g.window as Record<string, unknown>;
    const saved = { location: win.location, history: win.history };
    win.location = { href: 'https://remi.example/task/1?speak=It%27s+time%3A+Tea&x=1' };
    win.history = { state: null, replaceState };
    try {
      expect(takeSpeakParam()).toBe("It's time: Tea");
      expect(replaceState).toHaveBeenCalledWith(null, '', '/task/1?x=1');
    } finally {
      win.location = saved.location;
      win.history = saved.history;
    }
  });
});

describe('ReminderBanner', () => {
  it('shows the reminder and says it again on tap', async () => {
    useReminderInbox.getState().show("It's time: Call mom");
    await render(<ReminderBanner />);
    expect(screen.getByTestId('reminder-banner-text')).toHaveTextContent("It's time: Call mom");
    await fireEvent.press(screen.getByRole('button', { name: /Say it/ }));
    expect(mockSpeak).toHaveBeenCalledWith("It's time: Call mom");
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(mockStop).toHaveBeenCalled();
    expect(useReminderInbox.getState().text).toBeNull();
    await screen.unmount();
  });

  it('renders nothing without a reminder', async () => {
    await render(<ReminderBanner />);
    expect(screen.queryByTestId('reminder-banner-text')).toBeNull();
    await screen.unmount();
  });
});

describe('RemindersCard', () => {
  it('turns reminders on from Today and then hides', async () => {
    fakeBrowser();
    await render(<RemindersCard place="today" />);
    await fireEvent.press(await screen.findByTestId('reminders-turn-on'));
    await waitFor(() => expect(mockApi.subscribePush).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByTestId('reminders-card-today')).toBeNull());
    await screen.unmount();
  });

  it('explains when notifications are blocked', async () => {
    fakeBrowser({ answer: 'denied' });
    await render(<RemindersCard place="settings" />);
    await fireEvent.press(await screen.findByTestId('reminders-turn-on'));
    expect(await screen.findByTestId('reminders-note')).toHaveTextContent(/blocked/);
    await screen.unmount();
  });

  it('shows the iPhone install steps in a Safari tab', async () => {
    fakeBrowser({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari' });
    await render(<RemindersCard place="settings" />);
    expect(await screen.findByText(/Add to Home Screen/)).toBeTruthy();
    expect(screen.queryByTestId('reminders-turn-on')).toBeNull();
    await screen.unmount();
  });

  it('offers a test once reminders are on', async () => {
    fakeBrowser({ permission: 'granted', existing: fakeSubscription() });
    await render(<RemindersCard place="settings" />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Send a test' }));
    expect(mockApi.sendTestPush).toHaveBeenCalled();
    expect(await screen.findByTestId('reminders-note')).toHaveTextContent(/Sent/);
    await screen.unmount();
  });

  it('is hidden in the phone app', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await render(<RemindersCard place="settings" />);
    expect(screen.queryByTestId('reminders-card-settings')).toBeNull();
    await screen.unmount();
  });
});
