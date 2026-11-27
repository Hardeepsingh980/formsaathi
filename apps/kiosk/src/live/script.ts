import type { LanguageCode } from '../languages.ts';

/**
 * Which language the visitor is speaking, judged by the script of their transcribed words:
 * Gurmukhi → Punjabi, Devanagari → Hindi, Latin → English. Needs at least two words, because
 * single words (names, numbers, places) are often written the same way whatever the language.
 */
export function languageFromScript(text: string): LanguageCode | null {
  if (wordCount(text) < 2) return null;
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  const scores: [LanguageCode, number][] = [
    ['pa', count(/[਀-੿]/g)],
    ['hi', count(/[ऀ-ॿ]/g)],
    ['en', count(/[A-Za-z]/g)],
  ];
  scores.sort((a, b) => b[1] - a[1]);
  return scores[0]![1] > 0 ? scores[0]![0] : null;
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

// Grammar words that only one of the languages uses, in that language's script. "ਗਲੀ ਨੰਬਰ ਤਿੰਨ"
// (a Hindi answer written in Gurmukhi by speech recognition) has none, so it proves nothing.
const MARKERS: Record<LanguageCode, RegExp> = {
  pa: /(^|[\s,.?।])(ਦਾ|ਦੀ|ਦੇ|ਵਿੱਚ|ਨੂੰ|ਤੋਂ|ਨਾਲ|ਮੈਨੂੰ|ਤੁਸੀਂ|ਸਾਡਾ|ਤੁਹਾਡਾ|ਸਾਡੇ|ਕਿੱਥੇ|ਹੈਗਾ|ਗਿਆ|ਰਿਹਾ)(?=[\s,.?।]|$)/,
  // No "है": Punjabi has it too (ਹੈ), and Punjabi speech is sometimes written in Devanagari.
  hi: /(^|[\s,.?।])(का|की|के|में|मुझे|मेरा|मेरी|मेरे|नहीं|और|से|को|यह|क्या|आप|आपका|गया|रहा|चाहिए|बदलवाना)(?=[\s,.?।]|$)/,
  en: /\b(the|is|my|i|name|please|yes|no|and|want|to)\b/i,
};

function hasMarker(text: string, lang: LanguageCode): boolean {
  return MARKERS[lang].test(text);
}

/**
 * Sticky language detection. Speech recognition sometimes writes a short Hindi answer in
 * Gurmukhi (and the other way round), so one utterance must not flip the language. Switch only
 * after a long utterance (5+ words) or two utterances in a row in the new language.
 */
export class LanguageTracker {
  current: LanguageCode | null = null;
  private candidate: LanguageCode | null = null;

  /** Feed one finished visitor utterance. Returns the new language if it changed, else null. */
  observe(text: string): LanguageCode | null {
    const lang = languageFromScript(text);
    if (!lang || lang === this.current) {
      if (lang === this.current) this.candidate = null;
      return null;
    }
    // Every decision needs real evidence: a grammar word of that language, not just the script
    // (speech recognition sometimes writes one language in the other's script).
    if (!hasMarker(text, lang)) return null;
    const strong = wordCount(text) >= 5;
    if (this.current === null || strong || this.candidate === lang) {
      this.current = lang;
      this.candidate = null;
      return lang;
    }
    this.candidate = lang;
    return null;
  }
}
