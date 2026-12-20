import { en } from '@/src/i18n/strings/en';
import { ru } from '@/src/i18n/strings/ru';
import { uz } from '@/src/i18n/strings/uz';
import {
  deviceLanguage,
  fmt,
  LANGUAGES,
  plural,
  pluralCategory,
  strings,
  useLanguage,
} from '@/src/i18n';
import { formatDue, formatHeaderDate } from '@/src/utils/dates';

type Tree = { [key: string]: string | Tree };

function keys(tree: Tree, prefix = ''): string[] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string' ? [`${prefix}${key}`] : keys(value, `${prefix}${key}.`),
  );
}

function placeholders(tree: Tree): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (node: Tree, prefix: string) => {
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string') {
        out.set(`${prefix}${key}`, (value.match(/\{\w+\}/g) ?? []).sort().join(','));
      } else {
        walk(value, `${prefix}${key}.`);
      }
    }
  };
  walk(tree, '');
  return out;
}

describe('translations', () => {
  afterEach(() => useLanguage.getState().setLanguage('en'));

  it('offers Uzbek, Russian and English, each named in itself', () => {
    expect(LANGUAGES.map((l) => [l.code, l.label])).toEqual([
      ['uz', 'O‘zbekcha'],
      ['ru', 'Русский'],
      ['en', 'English'],
    ]);
  });

  it('keeps the same placeholders in every language (plural forms aside)', () => {
    const base = placeholders(en as unknown as Tree);
    for (const other of [ru, uz]) {
      const theirs = placeholders(other as unknown as Tree);
      for (const [key, value] of base) {
        if (/\.(one|few|many|other)$/.test(key)) continue;
        expect([key, theirs.get(key)]).toEqual([key, value]);
      }
    }
    expect(keys(ru as unknown as Tree).length).toBeGreaterThanOrEqual(keys(en as unknown as Tree).length);
  });

  it('fills placeholders and leaves unknown ones alone', () => {
    expect(fmt('Hi {name}, {x}', { name: 'Aziz' })).toBe('Hi Aziz, {x}');
  });

  it('uses Russian plural forms', () => {
    expect([1, 2, 5, 11, 21, 22, 25, 112].map((n) => pluralCategory('ru', n))).toEqual([
      'one', 'few', 'many', 'many', 'one', 'few', 'many', 'many',
    ]);
    expect(plural(ru.today.thingsToday, 1, {}, 'ru')).toBe('1 дело на сегодня');
    expect(plural(ru.today.thingsToday, 3, {}, 'ru')).toBe('3 дела на сегодня');
    expect(plural(ru.today.thingsToday, 7, {}, 'ru')).toBe('7 дел на сегодня');
  });

  it('uses English and Uzbek plural forms', () => {
    expect(plural(en.today.thingsToday, 1, {}, 'en')).toBe('1 thing today');
    expect(plural(en.today.thingsToday, 4, {}, 'en')).toBe('4 things today');
    expect(plural(uz.today.thingsToday, 4, {}, 'uz')).toBe('Bugun 4 ta ish');
  });

  it('switches and remembers the language', () => {
    useLanguage.getState().setLanguage('uz');
    expect(strings().today.title).toBe('Bugun');
    expect(['en', 'ru', 'uz']).toContain(deviceLanguage());
  });

  it('translates "Today" and "Tomorrow" in due dates', () => {
    const now = new Date('2026-12-19T08:00:00Z');
    useLanguage.getState().setLanguage('ru');
    expect(formatDue('2026-12-19T12:00:00Z', 'UTC', now)).toMatch(/^Сегодня · /);
    expect(formatDue('2026-12-20T12:00:00Z', 'UTC', now)).toMatch(/^Завтра · /);
    useLanguage.getState().setLanguage('uz');
    expect(formatDue('2026-12-20T12:00:00Z', 'UTC', now)).toBe('Ertaga · 12:00');
  });

  it('writes Uzbek dates with Uzbek month and weekday names', () => {
    useLanguage.getState().setLanguage('uz');
    expect(formatHeaderDate(new Date('2026-12-19T08:00:00Z'), 'Asia/Tashkent')).toBe('shanba, 19-dekabr');
    expect(formatDue('2026-12-25T12:00:00Z', 'UTC', new Date('2026-12-19T08:00:00Z'))).toBe('Ju, 25-dekabr · 12:00');
  });
});
