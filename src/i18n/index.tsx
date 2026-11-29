import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { kk } from '@/i18n/kk';
import { ru } from '@/i18n/ru';

/**
 * Site translations: English (the source text), Russian, Kazakh.
 *
 * How it works: the English text itself is the key, e.g. t('Choose your tickets').
 * ru.ts / kk.ts map that English text to the translation. A missing translation falls back
 * to English, so the site never shows an empty label.
 * Placeholders: t('{n} seats left', { n: 5 }). Plurals: tp(5, '{n} seat', '{n} seats').
 */
export type Lang = 'en' | 'ru' | 'kk';
export type Dictionary = Record<string, string | string[]>;

export const LANGS: { code: Lang; short: string; name: string; locale: string }[] = [
  { code: 'kk', short: 'ҚАЗ', name: 'Қазақша', locale: 'kk-KZ' },
  { code: 'ru', short: 'РУС', name: 'Русский', locale: 'ru-RU' },
  { code: 'en', short: 'ENG', name: 'English', locale: 'en-GB' },
];
const DICTS: Record<Lang, Dictionary> = { en: {}, ru, kk };
const STORAGE_KEY = 'kesh-lang';

type Vars = Record<string, string | number | null | undefined>;

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'ru' || saved === 'kk') return saved;
  } catch {
    // storage can be blocked; fall through to the browser language
  }
  const nav = (typeof navigator !== 'undefined' ? navigator.language : 'en').toLowerCase();
  if (nav.startsWith('kk')) return 'kk';
  if (nav.startsWith('ru')) return 'ru';
  return 'en';
}

// The current language also lives outside React, so plain helpers (date formatting,
// status labels) can translate. Components re-render through the context below.
let current: Lang = initialLang();

export const getLang = () => current;
export const intlLocale = (lang: Lang = current) => LANGS.find((l) => l.code === lang)?.locale ?? 'en-GB';

const fill = (text: string, vars?: Vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k]))) : text;

/** Translate an English text into the current language. */
export function t(text: string, vars?: Vars): string {
  const found = current === 'en' ? undefined : DICTS[current][text];
  const value = Array.isArray(found) ? found[found.length - 1] : found;
  return fill(value ?? text, vars);
}

/**
 * Plural form: tp(n, '{n} seat', '{n} seats'). The dictionary entry for the "other" English form
 * is either one string (Kazakh: the noun does not change after a number) or
 * [one, few, many] for Russian.
 */
export function tp(n: number, one: string, other: string, vars?: Vars): string {
  const all = { n, ...vars };
  if (current === 'en') return fill(n === 1 ? one : other, all);
  const found = DICTS[current][other] ?? DICTS[current][one];
  if (!found) return fill(n === 1 ? one : other, all);
  if (!Array.isArray(found)) return fill(found, all);
  const rule = new Intl.PluralRules(intlLocale()).select(n);
  const index = rule === 'one' ? 0 : rule === 'few' ? 1 : 2;
  return fill(found[Math.min(index, found.length - 1)], all);
}

interface I18n {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: typeof t;
  tp: typeof tp;
  locale: string;
}

const I18nContext = createContext<I18n>({ lang: current, setLang: () => undefined, t, tp, locale: intlLocale() });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(current);

  const setLang = useCallback((next: Lang) => {
    current = next;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // not saved, still switched for this visit
    }
    setLangState(next);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // A new object on every language change makes every component that uses the hook re-render.
  const value = useMemo<I18n>(() => ({ lang, setLang, t, tp, locale: intlLocale(lang) }), [lang, setLang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** Use in every component that shows text: const { t } = useI18n(); */
export const useI18n = () => useContext(I18nContext);

// Server messages with numbers inside: the English pattern and the key to translate.
const ERROR_PATTERNS: [RegExp, string][] = [
  [/^Only (\d+) seat\(s\) left for this (session|option)\.$/, 'Only {n} seat(s) left.'],
  [/^Only (\d+) ticket\(s\) left for this option\.$/, 'Only {n} seat(s) left.'],
  [/^Choose one ticket type for every seat \((\d+) seats, (\d+) tickets\)\.$/, 'Choose one ticket type for every seat.'],
  [/^Backend request failed \((\d+)\)$/, 'Server error ({n}). Please try again.'],
];

/** Translate a message that came from the server: exact text first, then the patterns above. */
export function translateError(message: string): string {
  if (current === 'en') return message;
  if (DICTS[current][message]) return t(message);
  for (const [re, key] of ERROR_PATTERNS) {
    const m = re.exec(message);
    if (m) return t(key, { n: m[1] });
  }
  return message;
}
