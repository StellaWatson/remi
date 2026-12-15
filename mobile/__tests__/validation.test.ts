import {
  deviceTimezone,
  validateEmail,
  validatePassword,
  validateTimezone,
  validateTitle,
} from '@/src/utils/validation';

describe('validation', () => {
  it('validates email addresses', () => {
    expect(validateEmail('')).toBeTruthy();
    expect(validateEmail('nope')).toBeTruthy();
    expect(validateEmail('person@example.com')).toBeNull();
  });

  it('validates passwords', () => {
    expect(validatePassword('short')).toBeTruthy();
    expect(validatePassword('long-enough')).toBeNull();
  });

  it('validates task titles', () => {
    expect(validateTitle('   ')).toBeTruthy();
    expect(validateTitle('a'.repeat(201))).toBeTruthy();
    expect(validateTitle('Call mom')).toBeNull();
  });

  it('validates IANA timezones', () => {
    expect(validateTimezone('')).toBeTruthy();
    expect(validateTimezone('Mars/Olympus')).toBeTruthy();
    expect(validateTimezone('Asia/Tashkent')).toBeNull();
    expect(validateTimezone('UTC')).toBeNull();
  });

  it('falls back to a device timezone string', () => {
    const tz = deviceTimezone();
    expect(typeof tz).toBe('string');
    expect(tz.length).toBeGreaterThan(0);
  });
});
