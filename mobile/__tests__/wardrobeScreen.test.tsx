import { fireEvent, render, screen } from '@testing-library/react-native';

import WardrobeScreen from '@/app/wardrobe';
import { resolveOutfit } from '@/src/wardrobe/catalog';
import { useLanguage } from '@/src/i18n';
import { useWardrobe } from '@/src/wardrobe/wardrobeStore';

let mockLevel = 3;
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
    Button: ({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) => (
      <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}>
        <Text>{title}</Text>
      </Pressable>
    ),
  };
});

describe('Wardrobe screen', () => {
  beforeEach(() => {
    mockLevel = 3;
    useWardrobe.getState().reset();
    useLanguage.getState().setLanguage('en');
  });

  it('starts with the level look and shows prices and locks', async () => {
    await render(<WardrobeScreen />);
    expect(screen.getByTestId('wardrobe-caption')).toHaveTextContent('Remi’s look: Green scarf');
    expect(screen.getByTestId('item-doppi')).toHaveTextContent(/5\s000\sso‘m/);
    expect(screen.getByTestId('item-red_bow')).toHaveTextContent(/3\s000\sso‘m/);
    expect(screen.getByTestId('item-winter_hat')).toHaveTextContent(/7\s000\sso‘m/);
    expect(screen.getByTestId('item-golden_crown')).toHaveTextContent(/Level 5/);
    expect(screen.getByTestId('item-sprout')).toHaveTextContent(/Earned/);
    expect(screen.queryByText('Wear this look')).toBeNull();
  });

  it('wears an unlocked item and keeps it', async () => {
    await render(<WardrobeScreen />);
    await fireEvent.press(screen.getByTestId('item-sprout'));
    expect(screen.getByTestId('wardrobe-caption')).toHaveTextContent('Trying on: Sprout · Green scarf');
    await fireEvent.press(screen.getByText('Wear this look'));
    expect(useWardrobe.getState().outfit).toEqual({ head: 'sprout', neck: 'green_scarf' });
    expect(screen.getByTestId('wardrobe-caption')).toHaveTextContent('Remi’s look: Sprout · Green scarf');
    expect(screen.getByTestId('item-sprout')).toHaveTextContent(/Wearing/);
  });

  it('lets you try on locked items but not wear them', async () => {
    await render(<WardrobeScreen />);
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
    expect(screen.getByTestId('buy-soon')).toHaveTextContent('Payments open soon');
    await fireEvent.press(screen.getByText('Keep trying things on'));
    expect(screen.queryByTestId('buy-sheet')).toBeNull();

    await fireEvent.press(screen.getByText('Undo'));
    expect(screen.getByTestId('wardrobe-caption')).toHaveTextContent('Remi’s look: Green scarf');
  });

  it('earned items above the level cannot be bought or worn', async () => {
    await render(<WardrobeScreen />);
    await fireEvent.press(screen.getByTestId('item-golden_crown'));
    expect(screen.getByTestId('wardrobe-locked')).toHaveTextContent(/Golden crown unlocks at level 5\./);
    expect(screen.getByRole('button', { name: 'Not unlocked yet' })).toBeDisabled();
    expect(screen.queryByText(/^Buy /)).toBeNull();
  });

  it('can take items off', async () => {
    await render(<WardrobeScreen />);
    await fireEvent.press(screen.getByTestId('slot-neck'));
    await fireEvent.press(screen.getByTestId('item-none-neck'));
    await fireEvent.press(screen.getByText('Wear this look'));
    expect(useWardrobe.getState().outfit).toEqual({});
    expect(resolveOutfit(useWardrobe.getState().outfit, 3, new Set())).toEqual({});
  });

  it('follows the app language', async () => {
    useLanguage.getState().setLanguage('ru');
    await render(<WardrobeScreen />);
    expect(screen.getByTestId('wardrobe-caption')).toHaveTextContent('Образ Реми: Зелёный шарф');
    expect(screen.getByTestId('item-doppi')).toHaveTextContent(/Тюбетейка/);
    expect(screen.getByTestId('item-doppi')).toHaveTextContent(/5\s000\sсум/);
    await fireEvent.press(screen.getByTestId('item-doppi'));
    expect(screen.getByTestId('wardrobe-locked')).toHaveTextContent(/Тюбетейка: 5\s000\sсум\. Магазин скоро откроется\./);

    useLanguage.getState().setLanguage('uz');
    await render(<WardrobeScreen />);
    expect(screen.getByTestId('item-golden_crown')).toHaveTextContent(/5-daraja/);
    expect(screen.getByTestId('item-doppi')).toHaveTextContent(/Do‘ppi/);
  });
});
