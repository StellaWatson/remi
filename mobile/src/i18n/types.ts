import type { en } from '@/src/i18n/strings/en';

/** A plural string: one/few/many as the language needs, other always. */
export type Plural = { one?: string; few?: string; many?: string; other: string };

type Widen<T> = T extends string
  ? string
  : T extends { other: string }
    ? Plural
    : { [K in keyof T]: Widen<T[K]> };

/** The shape every language file must match (taken from en.ts). */
export type Strings = Widen<typeof en>;

export type Language = 'en' | 'ru' | 'uz';
