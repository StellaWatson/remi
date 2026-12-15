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
