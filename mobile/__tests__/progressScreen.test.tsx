import { fireEvent, render, screen } from '@testing-library/react-native';

import ProgressScreen from '@/app/(tabs)/progress';
import type { Task } from '@/src/api/types';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/src/components/LiquidTabBar', () => ({ TAB_BAR_HEIGHT: 112 }));
jest.mock('@/src/wardrobe/useRemiOutfit', () => ({
  useRemiOutfit: () => ({ level: 1, outfit: { head: 'sprout' }, owned: new Set() }),
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View };
});

const mockNow = new Date('2026-12-16T20:00:00Z'); // Wednesday

function task(id: string, patch: Partial<Task>): Task {
  return {
    id,
    user_id: 'u',
    title: id,
    notes: null,
    due_at_utc: null,
    repeat_rule: null,
    status: 'pending',
    source: 'text',
    original_utterance: null,
    parse_confidence: null,
    category: null,
    completed_at_utc: null,
    created_at: '2026-12-01T08:00:00Z',
    updated_at: '2026-12-01T08:00:00Z',
    ...patch,
  };
}

const done = (at: string) => ({ status: 'done' as const, completed_at_utc: at, updated_at: at });

const mockTasks: Task[] = [
  task('math', { category: 'Math', due_at_utc: '2026-12-16T10:00:00Z', ...done('2026-12-16T09:30:00Z') }),
  task('french', { category: 'Languages', due_at_utc: '2026-12-16T12:00:00Z', ...done('2026-12-16T11:00:00Z') }),
  task('book', { category: 'Reading', due_at_utc: '2026-12-16T21:00:00Z' }),
  task('old', { category: 'Math', ...done('2026-11-03T09:00:00Z') }),
];

jest.mock('@/src/tasks/useTasks', () => ({
  useTasks: () => ({
    tasks: mockTasks,
    isRefreshing: false,
    refetch: jest.fn(),
    now: mockNow,
    timezone: 'UTC',
  }),
}));

describe('Progress tab', () => {
  beforeEach(() => mockPush.mockClear());

  it('shows Remi’s level, this week’s numbers and a tip', async () => {
    await render(<ProgressScreen />);
    expect(screen.getByText('Seedling')).toBeTruthy();
    expect(screen.getByTestId('progress-range')).toHaveTextContent('Dec 14 – 20');
    expect(screen.getByTestId('tile-Done')).toHaveTextContent('2');
    expect(screen.getByText('2 of 3 planned')).toBeTruthy();
    expect(screen.getByTestId('tile-On time')).toHaveTextContent('100%');
    // Today: 2 of 3 planned done -> 2 carrots; Nov 3 earned 1 (not this week).
    expect(screen.getByTestId('tile-Carrots')).toHaveTextContent('+2');
    expect(screen.getAllByTestId('category-row')).toHaveLength(2);
    // Math and Languages are tied 1-1, so Remi names no "biggest focus".
    expect(screen.getByTestId('progress-tip')).toHaveTextContent(/closer to the next level/);
  });

  it('switches between day, month and year', async () => {
    await render(<ProgressScreen />);
    expect(screen.getByTestId('chart-title')).toHaveTextContent('Finished vs planned');
    expect(screen.getAllByTestId('chart-bar')).toHaveLength(7); // one bar per weekday
    await fireEvent.press(screen.getByTestId('period-day'));
    expect(screen.getByTestId('chart-title')).toHaveTextContent('Finished by hour');
    expect(screen.getByTestId('progress-range')).toHaveTextContent('Wed, Dec 16');
    expect(screen.getByTestId('progress-tip')).toHaveTextContent(/^1 planned task is still open today/);
    await fireEvent.press(screen.getByTestId('period-month'));
    expect(screen.getByTestId('progress-range')).toHaveTextContent('December');
    expect(screen.getByTestId('chart-title')).toHaveTextContent('Finished by week');
    await fireEvent.press(screen.getByTestId('period-year'));
    expect(screen.getAllByTestId('chart-bar')).toHaveLength(12);
    expect(screen.getByTestId('progress-range')).toHaveTextContent('2026');
    expect(screen.getByTestId('tile-Done')).toHaveTextContent('3');
  });

  it('opens how Remi grows and the full done list', async () => {
    await render(<ProgressScreen />);
    await fireEvent.press(screen.getByTestId('level-card'));
    expect(mockPush).toHaveBeenCalledWith('/growth');
    await fireEvent.press(screen.getByTestId('see-all-done'));
    expect(mockPush).toHaveBeenCalledWith('/completed');
  });
});
