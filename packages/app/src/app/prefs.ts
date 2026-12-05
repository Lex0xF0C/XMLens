import type { IndentStyle, LocaleCode } from '@xmlens/core';
import { ENCODING_OVERRIDE_OPTIONS, type EncodingOverride } from '../decodeXml';
import { STORAGE_LANG_KEY, STORAGE_THEME_KEY } from './constants';

export type ThemeMode = 'light' | 'dark' | 'high-contrast';

export function detectInitialLocale(): LocaleCode {
  const params = new URLSearchParams(window.location.search);
  const queryLang = params.get('lang');
  if (queryLang === 'en' || queryLang === 'ja') {
    return queryLang;
  }

  try {
    const saved = window.localStorage.getItem(STORAGE_LANG_KEY);
    if (saved === 'en' || saved === 'ja') {
      return saved;
    }
  } catch {
    // Ignore storage access restrictions.
  }

  return navigator.language.toLowerCase().startsWith('ja') ? 'ja' : 'en';
}

export function detectInitialTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'high-contrast') {
      return saved;
    }
  } catch {
    // Ignore storage access restrictions.
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function isEncodingOverride(value: string): value is EncodingOverride {
  return (ENCODING_OVERRIDE_OPTIONS as readonly string[]).includes(value);
}

export function isIndentStyle(value: string): value is IndentStyle {
  return value === 'spaces-2' || value === 'spaces-4' || value === 'tab';
}
