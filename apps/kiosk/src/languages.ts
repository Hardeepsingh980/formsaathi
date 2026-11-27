export type LanguageCode = 'pa' | 'hi' | 'en';

export interface LanguageInfo {
  code: LanguageCode;
  english: string;
  native: string;
  greeting: string;
  /** CSS font stack for this script. */
  font: string;
}

export const LANGUAGES: Record<LanguageCode, LanguageInfo> = {
  pa: {
    code: 'pa',
    english: 'Punjabi',
    native: 'ਪੰਜਾਬੀ',
    greeting: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ',
    font: "'Noto Sans Gurmukhi', 'Plus Jakarta Sans', sans-serif",
  },
  hi: {
    code: 'hi',
    english: 'Hindi',
    native: 'हिन्दी',
    greeting: 'नमस्ते',
    font: "'Noto Sans Devanagari', 'Plus Jakarta Sans', sans-serif",
  },
  en: {
    code: 'en',
    english: 'English',
    native: 'English',
    greeting: 'Hello',
    font: "'Plus Jakarta Sans', sans-serif",
  },
};

export function languageInfo(code: string | undefined): LanguageInfo | undefined {
  if (!code) return undefined;
  return LANGUAGES[code as LanguageCode];
}
