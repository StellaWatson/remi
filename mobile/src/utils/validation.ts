export const MAX_TITLE_LENGTH = 200;
export const MIN_PASSWORD_LENGTH = 8;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(value: string): string | null {
  const email = value.trim();
  if (!email) {
    return 'Enter your email address.';
  }
  if (!EMAIL_PATTERN.test(email)) {
    return 'Enter a valid email address.';
  }
  return null;
}

export function validatePassword(value: string): string | null {
  if (value.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  return null;
}

export function validateTitle(value: string): string | null {
  const title = value.trim();
  if (!title) {
    return 'Give the task a title.';
  }
  if (title.length > MAX_TITLE_LENGTH) {
    return `Keep the title under ${MAX_TITLE_LENGTH} characters.`;
  }
  return null;
}

export function validateTimezone(value: string): string | null {
  const timezone = value.trim();
  if (!timezone) {
    return 'Enter an IANA timezone, for example Asia/Tashkent.';
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return null;
  } catch {
    return 'That timezone is not recognized.';
  }
}

export function deviceTimezone(): string {
  try {
    const timezone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    return timezone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Ages Remi accepts (the server checks the same range). */
export const MIN_AGE_YEARS = 5;
export const MAX_AGE_YEARS = 120;

export type BirthDateProblem = 'missing' | 'invalid' | 'future' | 'age';

/**
 * Checks a birth date typed as day, month and year. Returns the date as
 * YYYY-MM-DD, or which problem it has (the screen picks the words).
 */
export function parseBirthDate(
  day: string,
  month: string,
  year: string,
  today: Date = new Date(),
): { value: string } | { problem: BirthDateProblem } {
  const [d, m, y] = [day, month, year].map((part) => part.trim());
  if (!d || !m || !y) return { problem: 'missing' };
  if (![d, m, y].every((part) => /^\d+$/.test(part)) || y.length !== 4) return { problem: 'invalid' };
  const [dn, mn, yn] = [Number(d), Number(m), Number(y)];
  const date = new Date(Date.UTC(yn, mn - 1, dn));
  if (mn < 1 || mn > 12 || date.getUTCDate() !== dn || date.getUTCMonth() !== mn - 1) {
    return { problem: 'invalid' };
  }
  const [ty, tm, td] = [today.getFullYear(), today.getMonth() + 1, today.getDate()];
  if (yn > ty || (yn === ty && (mn > tm || (mn === tm && dn > td)))) return { problem: 'future' };
  const age = ty - yn - (tm < mn || (tm === mn && td < dn) ? 1 : 0);
  if (age < MIN_AGE_YEARS || age > MAX_AGE_YEARS) return { problem: 'age' };
  return { value: `${y}-${String(mn).padStart(2, '0')}-${String(dn).padStart(2, '0')}` };
}

/**
 * Is it the user's birthday today? `today` is the user's local date (YYYY-MM-DD).
 * 29 February birthdays are celebrated on 28 February in other years.
 */
export function isBirthdayToday(birthDate: string | null | undefined, today: string): boolean {
  if (!birthDate) return false;
  const [, bm, bd] = birthDate.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  const leap = (ty % 4 === 0 && ty % 100 !== 0) || ty % 400 === 0;
  if (bm === 2 && bd === 29 && !leap) return tm === 2 && td === 28;
  return bm === tm && bd === td;
}
