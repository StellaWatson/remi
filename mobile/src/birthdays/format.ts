import { formatDay } from '@/src/utils/dates';

/** Party colours from the birthday design. */
export const PARTY = { orange: '#E07A22', yellow: '#F6C343', dark: '#2F3A1C', cream: '#F7F9EA' } as const;

/** "Sun, Dec 20" style date for a YYYY-MM-DD birthday, in the app language. */
export function birthdayDate(nextDate: string): string {
  return formatDay(`${nextDate}T12:00:00Z`, 'UTC');
}
