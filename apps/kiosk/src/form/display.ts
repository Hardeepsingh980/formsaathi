import type { LanguageCode } from '../languages.ts';
import type { Localized, TemplateField } from './types.ts';

export function localized(text: Localized | undefined, lang: LanguageCode | undefined): string {
  if (!text) return '';
  return (lang && text[lang]) || text.en;
}

export function maskAadhaar(value: string): string {
  return `•••• •••• ${value.slice(-4)}`;
}

function choiceText(f: TemplateField, value: string): string {
  return value
    .split(',')
    .map((v) => (f.options?.find((o) => o.value === v.trim())?.label.en ?? v).toUpperCase())
    .join(', ');
}

/** How a value looks in the live form preview. */
export function previewValue(f: TemplateField, value: string): string {
  if (f.type === 'choice') return choiceText(f, value);
  if (f.mask === 'last4') return maskAadhaar(value);
  if (f.type === 'date') return value.replace(/-/g, ' ');
  return value;
}

/** How a value looks on the read-back screen (spelled names, spaced digits). */
export function readbackValue(f: TemplateField, value: string): string {
  if (f.type === 'choice') return choiceText(f, value);
  if (f.mask === 'last4') return maskAadhaar(value);
  if (f.type === 'date') return value.replace(/-/g, ' · ');
  if (f.type === 'digits') return value.split('').join('-');
  if (f.readAs === 'letters') return value.split(' ').map((w) => w.split('').join('-')).join(' ');
  return value;
}
