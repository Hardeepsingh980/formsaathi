import { lookupPin, type PinLookup } from './pincode.ts';
import { fieldCapacity, type FormTemplate, type TemplateField } from './templates.ts';

export type ValidationResult =
  | { ok: true; value: string; derived?: { pin: PinLookup | null } }
  | { ok: false; code: string; reason: string };

// ---------- Verhoeff checksum (used by Aadhaar) ----------

const D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

export function verhoeffValid(digits: string): boolean {
  let c = 0;
  const rev = digits.split('').reverse();
  for (let i = 0; i < rev.length; i++) c = D[c]![P[i % 8]![Number(rev[i])]!]!;
  return c === 0;
}

// ---------- Normalisers ----------

/** Devanagari ०-९ and Gurmukhi ੦-੯ digits → ASCII. */
export function asciiDigits(text: string): string {
  return text.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966)).replace(/[੦-੯]/g, (d) => String(d.charCodeAt(0) - 0xa66));
}

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

const LATIN_TEXT = /^[A-Z0-9 .,/\-'&()#]+$/;

function checkText(field: TemplateField, raw: string): ValidationResult {
  const value = collapse(asciiDigits(raw)).toUpperCase();
  if (!LATIN_TEXT.test(value)) {
    return {
      ok: false,
      code: 'not_latin',
      reason: 'Write the value in English (Latin) BLOCK LETTERS, transliterating from Punjabi or Hindi. Example: "ਮਾਡਲ ਟਾਊਨ" → "MODEL TOWN".',
    };
  }
  const capacity = fieldCapacity(field);
  if (capacity && value.length > capacity) {
    return {
      ok: false,
      code: 'too_long',
      reason: `Too long for the form: at most ${capacity} characters including spaces (this is ${value.length}). Agree a shorter version with the visitor, e.g. ROAD → RD, NEAR → NR, STREET → ST.`,
    };
  }
  return { ok: true, value };
}

function checkDigits(field: TemplateField, raw: string): ValidationResult {
  const value = asciiDigits(raw).replace(/[\s\-.,]/g, '');
  const want = field.validate?.length;
  if (!/^\d+$/.test(value)) {
    return { ok: false, code: 'not_digits', reason: 'Only digits are allowed here. Ask for the number again.' };
  }
  if (want && value.length !== want) {
    return {
      ok: false,
      code: 'wrong_length',
      reason: `Heard ${value.length} digits but ${field.label} has exactly ${want}. Ask them to say it again, slowly, digit by digit.`,
    };
  }
  if (field.validate?.pattern && !new RegExp(field.validate.pattern).test(value)) {
    return { ok: false, code: 'pattern', reason: `That does not look like a valid ${field.label}. Ask again.` };
  }
  if (field.validate?.checksum === 'verhoeff') {
    if (/^[01]/.test(value) || !verhoeffValid(value)) {
      return {
        ok: false,
        code: 'checksum',
        reason: 'This is not a valid Aadhaar number (the check digit does not match), so one digit was probably misheard. Ask them to read it again from the card, slowly.',
      };
    }
  }
  return { ok: true, value };
}

/** Accepts DD-MM-YYYY, DD/MM/YYYY, DD.MM.YYYY, DD MM YYYY, DDMMYYYY or YYYY-MM-DD. Returns DD-MM-YYYY. */
export function parseDate(raw: string): { day: number; month: number; year: number } | null {
  const text = asciiDigits(raw).trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
  if (m) return { year: +m[1]!, month: +m[2]!, day: +m[3]! };
  m = /^(\d{1,2})[-/. ]+(\d{1,2})[-/. ]+(\d{4})$/.exec(text) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(text);
  if (m) return { day: +m[1]!, month: +m[2]!, year: +m[3]! };
  return null;
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, '0');
}

function checkDate(field: TemplateField, raw: string): ValidationResult {
  const d = parseDate(raw);
  const bad = (reason: string): ValidationResult => ({ ok: false, code: 'bad_date', reason });
  if (!d) return bad('Give the date as DD-MM-YYYY with digits, e.g. 12-03-1959. Ask for day, month and year.');
  const date = new Date(Date.UTC(d.year, d.month - 1, d.day));
  const real = date.getUTCFullYear() === d.year && date.getUTCMonth() === d.month - 1 && date.getUTCDate() === d.day;
  if (!real) return bad(`${pad(d.day)}-${pad(d.month)}-${d.year} is not a real date. Ask again.`);
  if (field.id === 'dob') {
    if (date.getTime() > Date.now()) return bad('A date of birth cannot be in the future. Ask again.');
    if (d.year < 1900) return bad('That year looks wrong for a date of birth. Ask again.');
  }
  return { ok: true, value: `${pad(d.day)}-${pad(d.month)}-${d.year}` };
}

function matchOption(field: TemplateField, raw: string) {
  const want = raw.trim().toLowerCase();
  return field.options?.find((o) => o.value === want || Object.values(o.label).some((l) => l?.toLowerCase() === want));
}

function checkChoice(field: TemplateField, raw: string): ValidationResult {
  const allowed = field.options?.map((o) => o.value).join(', ');
  const wanted = field.multi ? raw.split(',').filter((s) => s.trim()) : [raw];
  const values: string[] = [];
  for (const w of wanted) {
    const option = matchOption(field, w);
    if (!option) return { ok: false, code: 'bad_option', reason: `"${w.trim()}" is not an option. Use ${field.multi ? 'one or more of' : 'one of'}: ${allowed}.` };
    if (!values.includes(option.value)) values.push(option.value);
  }
  return { ok: true, value: values.join(',') };
}

function checkEmail(raw: string): ValidationResult {
  const value = raw.replace(/\s+/g, '').replace(/\(at\)|\[at\]| at /gi, '@').toUpperCase();
  if (!/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/.test(value)) {
    return { ok: false, code: 'bad_email', reason: 'That is not a complete email address (like NAME@GMAIL.COM). Ask them to spell it slowly, letter by letter.' };
  }
  return { ok: true, value };
}

export async function validateField(template: FormTemplate, fieldId: string, raw: unknown): Promise<ValidationResult> {
  const field = template.fields.find((f) => f.id === fieldId);
  if (!field || field.source === 'paper') {
    return { ok: false, code: 'unknown_field', reason: `There is no field "${fieldId}" the kiosk can fill on this form.` };
  }
  const text = typeof raw === 'string' ? raw : raw == null ? '' : String(raw);
  if (text.trim() === '') {
    return field.required
      ? { ok: false, code: 'required', reason: `${field.label} is required on this form. Ask again.` }
      : { ok: true, value: '' }; // optional field skipped
  }

  switch (field.type) {
    case 'choice':
      return checkChoice(field, text);
    case 'date':
      return checkDate(field, text);
    case 'email':
      return checkEmail(text);
    case 'digits': {
      const result = checkDigits(field, text);
      if (result.ok && field.id === 'pin_code') {
        return { ...result, derived: { pin: await lookupPin(result.value) } };
      }
      return result;
    }
    default:
      return checkText(field, text);
  }
}
