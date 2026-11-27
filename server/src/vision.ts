import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { config } from './config.ts';
import { MissingApiKeyError } from './liveToken.ts';
import { parseDate, verhoeffValid } from './validation.ts';

export interface ScanResult {
  /** Only fields that were read clearly and passed validation. */
  fields: { aadhaar_number?: string; full_name?: string; dob?: string; gender?: string };
  /** Why the scan could not be used, in plain English for the voice model. */
  problem?: string;
}

const PROMPT = `You are reading an Indian identity card for a form-filling kiosk.
Return JSON only. Read exactly what is printed; never guess or invent.
- is_aadhaar: true only if this is an Aadhaar card (front or back) or Aadhaar letter.
- aadhaar_number: the 12-digit number, digits only, no spaces. Empty if masked (XXXX) or unreadable.
- full_name: the name printed in English letters, in BLOCK CAPITALS. Empty if not visible.
- dob: date of birth as DD-MM-YYYY. If only the year of birth is printed, leave empty.
- gender: "female", "male" or "transgender" as printed. Empty if not visible.
- problem: empty if the card was readable, else a short reason (e.g. "blurry", "glare", "no card in image", "back side only").`;

const SCHEMA = {
  type: 'object',
  properties: {
    is_aadhaar: { type: 'boolean' },
    aadhaar_number: { type: 'string' },
    full_name: { type: 'string' },
    dob: { type: 'string' },
    gender: { type: 'string', enum: ['female', 'male', 'transgender', ''] },
    problem: { type: 'string' },
  },
  required: ['is_aadhaar', 'aadhaar_number', 'full_name', 'dob', 'gender', 'problem'],
};

let client: GoogleGenAI | null = null;

/** Reads an ID card image with Gemini vision. The image is never stored or logged. */
export async function scanIdCard(image: Buffer, mimeType: string): Promise<ScanResult> {
  if (!config.geminiApiKey) throw new MissingApiKeyError();
  client ??= new GoogleGenAI({ apiKey: config.geminiApiKey });

  const response = await client.models.generateContent({
    model: config.visionModel,
    contents: [
      {
        role: 'user',
        parts: [{ inlineData: { mimeType, data: image.toString('base64') } }, { text: PROMPT }],
      },
    ],
    // Low thinking: plain OCR doesn't need more, and the visitor is waiting at the scanner.
    config: { responseMimeType: 'application/json', responseJsonSchema: SCHEMA, temperature: 0, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
  });

  let raw: { is_aadhaar?: boolean; aadhaar_number?: string; full_name?: string; dob?: string; gender?: string; problem?: string };
  try {
    raw = JSON.parse(response.text ?? '{}');
  } catch {
    return { fields: {}, problem: 'The card could not be read.' };
  }
  if (!raw.is_aadhaar) return { fields: {}, problem: raw.problem || 'No Aadhaar card was found in the image.' };

  const fields: ScanResult['fields'] = {};
  const digits = (raw.aadhaar_number ?? '').replace(/\D/g, '');
  if (digits.length === 12 && /^[2-9]/.test(digits) && verhoeffValid(digits)) fields.aadhaar_number = digits;

  const name = (raw.full_name ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (/^[A-Z .'-]{2,40}$/.test(name)) fields.full_name = name;

  const dob = parseDate(raw.dob ?? '');
  if (dob) {
    const d = new Date(Date.UTC(dob.year, dob.month - 1, dob.day));
    if (d.getUTCDate() === dob.day && d.getTime() < Date.now() && dob.year >= 1900) {
      fields.dob = `${String(dob.day).padStart(2, '0')}-${String(dob.month).padStart(2, '0')}-${dob.year}`;
    }
  }

  if (raw.gender === 'female' || raw.gender === 'male' || raw.gender === 'transgender') fields.gender = raw.gender;

  const problem = Object.keys(fields).length === 0 ? raw.problem || 'Nothing on the card could be read clearly.' : undefined;
  return { fields, problem };
}
