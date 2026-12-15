import {
  allTimezones,
  searchTimezones,
  timezoneCity,
  timezoneOffsetLabel,
  withPreferredFirst,
} from '@/src/utils/timezones';

describe('timezones', () => {
  it('lists real IANA zones including UTC and Asia/Tashkent', () => {
    const zones = allTimezones();
    expect(zones).toContain('UTC');
    expect(zones).toContain('Asia/Tashkent');
    expect(zones.length).toBeGreaterThan(50);
  });

  it('searches by city or region, with spaces matching underscores', () => {
    const zones = ['Asia/Tashkent', 'America/New_York', 'Europe/London'];
    expect(searchTimezones(zones, 'tash')).toEqual(['Asia/Tashkent']);
    expect(searchTimezones(zones, 'new york')).toEqual(['America/New_York']);
    expect(searchTimezones(zones, 'europe')).toEqual(['Europe/London']);
    expect(searchTimezones(zones, '  ')).toEqual(zones);
  });

  it('formats a readable city and offset', () => {
    expect(timezoneCity('America/Argentina/Buenos_Aires')).toBe('Buenos Aires');
    expect(timezoneOffsetLabel('Asia/Tashkent', new Date('2026-12-15T00:00:00Z'))).toBe('GMT+5');
    expect(timezoneOffsetLabel('Not/AZone')).toBe('');
  });

  it('puts the selected and detected zones first without duplicates', () => {
    const zones = ['A', 'B', 'C'];
    expect(withPreferredFirst(zones, ['C', 'C', 'B'])).toEqual(['C', 'B', 'A']);
  });
});
