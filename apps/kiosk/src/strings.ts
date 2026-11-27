import type { LanguageCode } from './languages.ts';

// The few screen labels that follow the visitor's language. Everything else on screen is
// either the model's own captions (already in their language) or English for staff.
const STRINGS = {
  start: { pa: 'ਸ਼ੁਰੂ ਕਰੋ', hi: 'शुरू करें', en: 'Start' },
  noCard: { pa: 'ਕਾਰਡ ਨਹੀਂ ਹੈ', hi: 'कार्ड नहीं है', en: 'No card' },
  looksRight: { pa: 'ਠੀਕ ਹੈ', hi: 'सही है', en: 'Looks right' },
  listenOnce: { pa: 'ਇੱਕ ਵਾਰ ਸੁਣ ਲਓ', hi: 'एक बार सुन लीजिए', en: 'Please listen once' },
  yesPrint: { pa: 'ਹਾਂ, ਪ੍ਰਿੰਟ ਕਰੋ', hi: 'हाँ, प्रिंट करें', en: 'Yes, print' },
  changeSomething: { pa: 'ਕੁਝ ਬਦਲਣਾ ਹੈ', hi: 'कुछ बदलना है', en: 'Change something' },
  printing: { pa: 'ਫ਼ਾਰਮ ਪ੍ਰਿੰਟ ਹੋ ਰਿਹਾ ਹੈ', hi: 'फ़ॉर्म प्रिंट हो रहा है', en: 'Your form is printing' },
  printed: { pa: 'ਤੁਹਾਡਾ ਫ਼ਾਰਮ ਤਿਆਰ ਹੈ', hi: 'आपका फ़ॉर्म तैयार है', en: 'Your form is ready' },
  noisy: { pa: 'ਇੱਥੇ ਥੋੜ੍ਹਾ ਰੌਲ਼ਾ ਹੈ', hi: 'यहाँ थोड़ा शोर है', en: "It's a bit noisy here" },
  wearHeadset: { pa: 'ਹੈੱਡਫ਼ੋਨ ਪਾ ਲਓ', hi: 'हेडफ़ोन पहन लीजिए', en: 'Please wear the headset' },
  slowDigits: { pa: 'ਇੱਕ-ਇੱਕ ਅੰਕ ਹੌਲੀ ਬੋਲੋ', hi: 'एक-एक अंक धीरे बोलिए', en: 'Say one digit at a time' },
  placeCard: {
    pa: 'ਕਾਰਡ ਸਕੈਨਰ ਦੇ ਸ਼ੀਸ਼ੇ ਉੱਤੇ ਉਲਟਾ ਰੱਖੋ ਅਤੇ ਢੱਕਣ ਬੰਦ ਕਰੋ',
    hi: 'कार्ड को स्कैनर के शीशे पर उल्टा रखें और ढक्कन बंद करें',
    en: 'Place your card face down on the scanner glass and close the lid',
  },
  scanNow: { pa: 'ਸਕੈਨ ਕਰੋ', hi: 'स्कैन करें', en: 'Scan now' },
  scanningNow: { pa: 'ਸਕੈਨ ਹੋ ਰਿਹਾ ਹੈ… ਢੱਕਣ ਬੰਦ ਰੱਖੋ', hi: 'स्कैन हो रहा है… ढक्कन बंद रखें', en: 'Scanning… keep the lid closed' },
  staffComing: { pa: 'ਸਟਾਫ਼ ਆ ਰਿਹਾ ਹੈ', hi: 'स्टाफ़ आ रहा है', en: 'Staff is on the way' },
} as const;

export type StringKey = keyof typeof STRINGS;

export function t(key: StringKey, lang: LanguageCode | undefined): string {
  return STRINGS[key][lang ?? 'en'];
}

export function fontFor(lang: LanguageCode | undefined): string {
  if (lang === 'pa') return "'Noto Sans Gurmukhi', 'Plus Jakarta Sans', sans-serif";
  if (lang === 'hi') return "'Noto Sans Devanagari', 'Plus Jakarta Sans', sans-serif";
  return "'Plus Jakarta Sans', sans-serif";
}
