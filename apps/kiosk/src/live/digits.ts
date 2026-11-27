// Turns what the visitor said into digits for the digit-by-digit boxes:
// script digits (१४१, ੧੪੧) and spoken number words in Hindi, Punjabi and English.

const WORDS: Record<string, string> = {
  // Hindi
  'शून्य': '0', 'ज़ीरो': '0', 'जीरो': '0', 'एक': '1', 'दो': '2', 'तीन': '3', 'चार': '4',
  'पांच': '5', 'पाँच': '5', 'छह': '6', 'छः': '6', 'छे': '6', 'सात': '7', 'आठ': '8', 'नौ': '9',
  // Punjabi
  'ਸਿਫ਼ਰ': '0', 'ਸਿਫਰ': '0', 'ਜ਼ੀਰੋ': '0', 'ਜੀਰੋ': '0', 'ਇੱਕ': '1', 'ਇਕ': '1', 'ਦੋ': '2', 'ਤਿੰਨ': '3',
  'ਚਾਰ': '4', 'ਪੰਜ': '5', 'ਛੇ': '6', 'ਸੱਤ': '7', 'ਸਤ': '7', 'ਅੱਠ': '8', 'ਅਠ': '8', 'ਨੌਂ': '9', 'ਨੌ': '9',
  // English
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
};

export function asciiDigits(text: string): string {
  return text.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966)).replace(/[੦-੯]/g, (d) => String(d.charCodeAt(0) - 0xa66));
}

/** "एक चार एक, 0 0 2" → "141002". Words that aren't digits are ignored. */
export function spokenDigits(text: string): string {
  return asciiDigits(text)
    .toLowerCase()
    .split(/[\s,.\-।|]+/)
    .map((token) => (/^\d+$/.test(token) ? token : (WORDS[token] ?? '')))
    .join('');
}
