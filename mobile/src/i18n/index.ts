import { create } from 'zustand';

import { syncCacheStorage } from '@/src/offline/storage';
import { en } from '@/src/i18n/strings/en';
import { ru } from '@/src/i18n/strings/ru';
import { uz } from '@/src/i18n/strings/uz';
import type { Language, Plural, Strings } from '@/src/i18n/types';

export type { Language, Plural, Strings } from '@/src/i18n/types';

/** Languages in the order the picker shows them, each named in itself. */
export const LANGUAGES: { code: Language; label: string; short: string }[] = [
  { code: 'uz', label: 'O‘zbekcha', short: 'UZ' },
  { code: 'ru', label: 'Русский', short: 'RU' },
  { code: 'en', label: 'English', short: 'EN' },
];

const STRINGS: Record<Language, Strings> = { en, ru, uz };

/** BCP 47 tags for Intl date and number formatting. */
const LOCALES: Record<Language, string> = { en: 'en-US', ru: 'ru-RU', uz: 'uz-Latn-UZ' };

const LANGUAGE_KEY = 'voicetodo.language';

function isLanguage(value: unknown): value is Language {
  return value === 'en' || value === 'ru' || value === 'uz';
}

/** The phone's language if we support it, else English. No native module needed. */
export function deviceLanguage(): Language {
  try {
    const tag = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase();
    const base = tag.split('-')[0];
    return isLanguage(base) ? base : 'en';
  } catch {
    return 'en';
  }
}

function readLanguage(): Language {
  try {
    const saved = syncCacheStorage.getItem(LANGUAGE_KEY);
    return isLanguage(saved) ? saved : deviceLanguage();
  } catch {
    return deviceLanguage();
  }
}

type LanguageState = {
  language: Language;
  setLanguage: (language: Language) => void;
};

/** The app's language. A device preference, so it survives sign-out. */
export const useLanguage = create<LanguageState>((set) => ({
  language: readLanguage(),
  setLanguage: (language) => {
    try {
      syncCacheStorage.setItem(LANGUAGE_KEY, language);
    } catch {
      // Keep the in-memory value if storage is unavailable.
    }
    set({ language });
  },
}));

/** Strings for the current language; re-renders when the language changes. */
export function useStrings(): Strings {
  return STRINGS[useLanguage((state) => state.language)];
}

/** Strings outside React (date helpers, stores). Does not subscribe. */
export function strings(): Strings {
  return STRINGS[useLanguage.getState().language];
}

export function stringsFor(language: Language): Strings {
  return STRINGS[language];
}

export function currentLocale(): string {
  return LOCALES[useLanguage.getState().language];
}

/** Fill {name} placeholders. Unknown placeholders are left as they are. */
export function fmt(template: string, params: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in params ? String(params[key]) : match,
  );
}

/**
 * Plural category for a count. Written out by hand because Intl.PluralRules is
 * not reliably available in Hermes. Uzbek nouns don't change after numbers.
 */
export function pluralCategory(language: Language, count: number): keyof Plural {
  const n = Math.abs(Math.trunc(count));
  if (language === 'en') return n === 1 ? 'one' : 'other';
  if (language === 'ru') {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return 'one';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'few';
    return 'many';
  }
  return 'other';
}

/** Pick the plural form for count and fill {count} and any other params. */
export function plural(
  forms: Plural,
  count: number,
  params: Record<string, string | number> = {},
  language: Language = useLanguage.getState().language,
): string {
  const template = forms[pluralCategory(language, count)] ?? forms.other;
  return fmt(template, { count, ...params });
}
