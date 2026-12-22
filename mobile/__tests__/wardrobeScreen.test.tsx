import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import WardrobeScreen from '@/app/wardrobe';
import { resolveOutfit } from '@/src/wardrobe/catalog';
import { useLanguage } from '@/src/i18n';
import { useWardrobe } from '@/src/wardrobe/wardrobeStore';

let mockLevel = 3;
const mockProviders = jest.fn();
const mockCreateOrder = jest.fn();
const mockGetOrder = jest.fn();
const mockOpenBrowser = jest.fn();

jest.mock('@/src/api', () => ({
  apiClient: {
    getPaymentProviders: () => mockProviders(),
    createOrder: (input: unknown) => mockCreateOrder(input),
    getOrder: (id: string, language: string) => mockGetOrder(id, language),
  },
}));
jest.mock('@/src/auth/authStore', () => ({
  useAuthStore: (select: (state: { user: { id: string } }) => unknown) => select({ user: { id: 'u1' } }),
}));
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (url: string) => mockOpenBrowser(url),
  openAuthSessionAsync: (url: string, returnUrl: string) => mockOpenBrowser(url, returnUrl),
}));
jest.mock('expo-linking', () => ({ createURL: (path: string) => `voicetodo://${path}` }));
jest.mock('@/src/wardrobe/useRemiOutfit', () => {
  const { useWardrobe: useStore } = jest.requireActual('@/src/wardrobe/wardrobeStore');
  const catalog = jest.requireActual('@/src/wardrobe/catalog');
  const owned = new Set<string>();
  return {
    useRemiOutfit: () => {
      const saved = useStore((state: { outfit: unknown }) => state.outfit);
      return { level: mockLevel, outfit: catalog.resolveOutfit(saved, mockLevel, owned), owned };
    },
  };
});
jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('@ant-design/react-native', () => ({ Toast: { success: jest.fn() } }));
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

const ORDER = {
  id: 'o1',
  number: 482139070,
  kind: 'wardrobe_item',
  provider: 'payme',
  status: 'pending',
  amount_uzs: 5000,
  item_id: 'doppi',
  surprise: null,
  pay_url: 'https://test.paycom.uz/abc',
  expires_at: '2026-12-21T18:00:00Z',
  created_at: '2026-12-21T17:00:00Z',
};

function withQuery(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } },
  });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

describe('Wardrobe screen', () => {
  beforeEach(() => {
    mockLevel = 3;
    jest.clearAllMocks();
    mockProviders.mockResolvedValue({ providers: [], test_mode: false });
    useWardrobe.getState().reset();
    useLanguage.getState().setLanguage('en');
  });

  it('starts with the level look and shows prices and locks', async () => {
    await render(withQuery(<WardrobeScreen />));
    expect(screen.getByTestId('wardrobe-caption')).toHaveTextContent('Remi’s look: Green scarf');
    expect(screen.getByTestId('item-doppi')).toHaveTextContent(/5\s000\sso‘m/);
    expect(screen.getByTestId('item-red_bow')).toHaveTextContent(/3\s000\sso‘m/);
    expect(screen.getByTestId('item-winter_hat')).toHaveTextContent(/7\s000\sso‘m/);
    expect(screen.getByTestId('item-golden_crown')).toHaveTextContent(/Level 5/);
    expect(screen.getByTestId('item-sprout')).toHaveTextContent(/Earned/);
    expect(screen.queryByText('Wear this look')).toBeNull();
  });

  it('wears an unlocked item and keeps it', async () => {
    await render(withQuery(<WardrobeScreen />));
    await fireEvent.press(screen.getByTestId('item-sprout'));
    expect(screen.getByTestId('wardrobe-caption')).toHaveTextContent('Trying on: Sprout · Green scarf');
    await fireEvent.press(screen.getByText('Wear this look'));
    expect(useWardrobe.getState().outfit).toEqual({ head: 'sprout', neck: 'green_scarf' });
    expect(screen.getByTestId('wardrobe-caption')).toHaveTextContent('Remi’s look: Sprout · Green scarf');
    expect(screen.getByTestId('item-sprout')).toHaveTextContent(/Wearing/);
  });

  it('lets you try on locked items but not wear them', async () => {
    await render(withQuery(<WardrobeScreen />));
    await fireEvent.press(screen.getByTestId('item-doppi'));
    await fireEvent.press(screen.getByTestId('slot-face'));
    await fireEvent.press(screen.getByTestId('item-heart_glasses'));
    expect(screen.getByTestId('wardrobe-caption')).toHaveTextContent('Trying on: Doppi · Heart glasses · Green scarf');
    expect(screen.getByTestId('wardrobe-locked')).toHaveTextContent(
      /Doppi costs 5\s000\sso‘m\. Heart glasses costs 7\s000\sso‘m\. The shop opens soon\./,
    );
    expect(screen.queryByText('Wear this look')).toBeNull();
    expect(useWardrobe.getState().outfit).toBeNull();

    // Shop items can be bought from here; payments are not open yet.
    await fireEvent.press(screen.getByText('Buy Doppi'));
    expect(screen.getByTestId('buy-sheet')).toHaveTextContent(/Doppi/);
    expect(screen.getByTestId('buy-price')).toHaveTextContent(/5\s000\sso‘m/);
    expect(screen.getByRole('button', { name: /Pay 5\s000\sso‘m with Click/ })).toBeDisabled();
    await fireEvent.press(screen.getByTestId('pay-Payme'));
    expect(screen.getByRole('button', { name: /with Payme/ })).toBeDisabled();
    expect(await screen.findByTestId('buy-soon')).toHaveTextContent('Payments open soon');
    await fireEvent.press(screen.getByText('Keep trying things on'));
    expect(screen.queryByTestId('buy-sheet')).toBeNull();

    await fireEvent.press(screen.getByText('Undo'));
    expect(screen.getByTestId('wardrobe-caption')).toHaveTextContent('Remi’s look: Green scarf');
  });

  it('buys an item with Payme and wears it once the server says it is paid', async () => {
    mockProviders.mockResolvedValue({ providers: ['click', 'payme'], test_mode: true });
    mockCreateOrder.mockResolvedValue(ORDER);
    mockGetOrder.mockResolvedValue({ ...ORDER, status: 'paid', pay_url: null });
    await render(withQuery(<WardrobeScreen />));
    await fireEvent.press(screen.getByTestId('item-doppi'));
    await fireEvent.press(screen.getByText('Buy Doppi'));
    expect(await screen.findByTestId('pay-test-mode')).toHaveTextContent('Test mode: no real money is taken.');
    expect(screen.queryByTestId('buy-soon')).toBeNull();

    await fireEvent.press(screen.getByTestId('pay-Payme'));
    await fireEvent.press(screen.getByRole('button', { name: /Pay 5\s000\sso‘m with Payme/ }));
    // The price is never sent: only what to buy and how to pay.
    expect(mockCreateOrder).toHaveBeenCalledWith({ kind: 'wardrobe_item', item_id: 'doppi', provider: 'payme', ui_language: 'en' });
    // On the phone the checkout closes itself when the return page sends us back.
    expect(mockOpenBrowser).toHaveBeenCalledWith('https://test.paycom.uz/abc', 'voicetodo://payment-done');

    expect(await screen.findByTestId('pay-paid')).toHaveTextContent(/Doppi is yours!/);
    expect(mockGetOrder).toHaveBeenCalledWith('o1', 'en');
    await fireEvent.press(screen.getByText('Wear it now'));
    expect(useWardrobe.getState().outfit).toEqual({ head: 'doppi', neck: 'green_scarf' });
    expect(screen.queryByTestId('buy-sheet')).toBeNull();
  });

  it('waits for the payment and can reopen the checkout or cancel', async () => {
    mockProviders.mockResolvedValue({ providers: ['click'], test_mode: false });
    mockCreateOrder.mockResolvedValue({ ...ORDER, provider: 'click', pay_url: 'https://my.click.uz/x' });
    mockGetOrder.mockResolvedValue({ ...ORDER, provider: 'click', pay_url: 'https://my.click.uz/x' });
    await render(withQuery(<WardrobeScreen />));
    await fireEvent.press(screen.getByTestId('item-doppi'));
    await fireEvent.press(screen.getByText('Buy Doppi'));
    // Only the open provider is offered.
    await fireEvent.press(await screen.findByRole('button', { name: /with Click/ }));
    expect(screen.queryByTestId('pay-Payme')).toBeNull();

    expect(await screen.findByTestId('pay-waiting')).toHaveTextContent(/Finish paying in Click/);
    expect(screen.getByTestId('pay-order')).toHaveTextContent('Order 482139070');
    await fireEvent.press(screen.getByText('Open Click again'));
    expect(mockOpenBrowser).toHaveBeenCalledTimes(2);
    await fireEvent.press(screen.getByTestId('pay-cancel'));
    expect(screen.getByRole('button', { name: /Pay 5\s000\sso‘m with Click/ })).toBeEnabled();
  });

  it('says so when the payment cannot start', async () => {
    mockProviders.mockResolvedValue({ providers: ['payme'], test_mode: false });
    mockCreateOrder.mockRejectedValue(new Error('offline'));
    await render(withQuery(<WardrobeScreen />));
    await fireEvent.press(screen.getByTestId('item-doppi'));
    await fireEvent.press(screen.getByText('Buy Doppi'));
    await fireEvent.press(await screen.findByRole('button', { name: /with Payme/ }));
    expect(await screen.findByTestId('pay-failed')).toHaveTextContent(/Could not start the payment/);
    expect(mockOpenBrowser).not.toHaveBeenCalled();
  });

  it('earned items above the level cannot be bought or worn', async () => {
    await render(withQuery(<WardrobeScreen />));
    await fireEvent.press(screen.getByTestId('item-golden_crown'));
    expect(screen.getByTestId('wardrobe-locked')).toHaveTextContent(/Golden crown unlocks at level 5\./);
    expect(screen.getByRole('button', { name: 'Not unlocked yet' })).toBeDisabled();
    expect(screen.queryByText(/^Buy /)).toBeNull();
  });

  it('can take items off', async () => {
    await render(withQuery(<WardrobeScreen />));
    await fireEvent.press(screen.getByTestId('slot-neck'));
    await fireEvent.press(screen.getByTestId('item-none-neck'));
    await fireEvent.press(screen.getByText('Wear this look'));
    expect(useWardrobe.getState().outfit).toEqual({});
    expect(resolveOutfit(useWardrobe.getState().outfit, 3, new Set())).toEqual({});
  });

  it('follows the app language', async () => {
    useLanguage.getState().setLanguage('ru');
    await render(withQuery(<WardrobeScreen />));
    expect(screen.getByTestId('wardrobe-caption')).toHaveTextContent('Образ Реми: Зелёный шарф');
    expect(screen.getByTestId('item-doppi')).toHaveTextContent(/Тюбетейка/);
    expect(screen.getByTestId('item-doppi')).toHaveTextContent(/5\s000\sсум/);
    await fireEvent.press(screen.getByTestId('item-doppi'));
    expect(screen.getByTestId('wardrobe-locked')).toHaveTextContent(/Тюбетейка: 5\s000\sсум\. Магазин скоро откроется\./);

    useLanguage.getState().setLanguage('uz');
    await render(withQuery(<WardrobeScreen />));
    expect(screen.getByTestId('item-golden_crown')).toHaveTextContent(/5-daraja/);
    expect(screen.getByTestId('item-doppi')).toHaveTextContent(/Do‘ppi/);
  });
});
