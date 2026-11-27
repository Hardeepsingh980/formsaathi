// Turns an uploaded blank form into a draft template: pdfGeometry finds where values can go,
// Gemini decides what each field means, how the kiosk gets it, and how to ask for it.

import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { checkWhen, whenFields } from '../../../shared/when.ts';
import { config } from '../config.ts';
import { MissingApiKeyError } from '../liveToken.ts';
import type { Box, FieldSource, FieldType, FormTemplate, TemplateField } from '../templates.ts';
import type { Candidate, PageGeometry } from './pdfGeometry.ts';

export interface Flag {
  fieldId: string;
  reason: string;
}

const PROMPT = `You are setting up a voice kiosk that fills this blank Indian government/bank form for people who cannot fill forms themselves (elderly, low literacy). The kiosk talks to them in Punjabi, Hindi or English, can scan their Aadhaar card, asks the remaining questions, reads everything back and prints the filled form on this exact PDF.

The attached PDF is the blank form. Below is a list of CANDIDATE places where a value can be written, found from the PDF drawing (page {PAGE}). Each has an id, a kind, a position in PDF points (origin bottom-left), and the text printed next to it:
- checkbox: a tick box. "option:" is the text beside it.
- cells: a row of character boxes (digits like PIN, mobile, date DDMMYYYY, Aadhaar groups of 4).
- box: a drawn box (a text box, possibly with "cells", or a signature/photo area).
- value_area: free space after a "Label:" inside a table row.

Describe the form as a template. Rules:
1. Only use candidate ids for positions. A field may use several candidates in order (a name over two lines, Aadhaar as 3 groups of 4 cells). Each choice option uses exactly one checkbox candidate.
2. type: text | digits | date | choice | email | signature | photo. Dates are type "date".
3. source:
   - "choice" for tick-box questions (type choice). Set multi=true if more than one box may be ticked ("tick one or more").
   - "scan" only for details printed on the applicant's Aadhaar card: full_name, dob, gender, aadhaar_number (use exactly these ids).
   - "auto" for issue/application date (auto="today") and for post_office, district, state, sub_district (auto="pin"); these come from the PIN code.
   - "paper" for signatures, thumb impressions, photos, and anything filled by an officer, verifier, certifier or "for office use" (including a "Date and time" next to the verifier's signature).
   For "choice" fields, list every tick box in options (value, labels, candidate) and leave candidates empty. For other fields, options is []. Use "" or 0 for anything that does not apply.
   - "ask" for everything else the applicant must answer.
4. Use these ids when the field means this: full_name, dob, gender, aadhaar_number, care_of, house_no, street, landmark, area_locality, village_town_city, post_office, sub_district, district, state, pin_code, mobile, email. Other ids: short snake_case.
5. stage: "service" for choice questions that decide which kind of request this is (purpose, new vs update, resident vs NRI, what to update, basis of the application). "details" for every other choice (gender, relationship, verified/declared...). Non-choice fields: "details".
6. when: if a field only applies in some cases, a condition like "purpose=update", "purpose=enrolment OR update_items has address", "basis=hof". Use only choice field ids and their option values; "has" is for multi-select fields. Empty if always needed.
7. required: true if the form says mandatory or the field is essential; false for optional ones.
8. validate: digits fields get length (PIN 6, mobile 10, Aadhaar 12); Aadhaar also checksum "verhoeff"; mobile pattern "^[6-9][0-9]{9}$". Leave others empty/0.
9. readAs "letters" for person names. mask "last4" for Aadhaar numbers.
10. ask_en/ask_hi/ask_pa: how the kiosk asks, by meaning not label, short and simple ("Your father's or husband's name?" not "C/o"). Hindi in Devanagari, Punjabi in Gurmukhi.
11. sections: 2–6 groups in reading order (e.g. personal, contact, address, documents, head_of_family, update). Every field has a section.
12. confidence 0–1 for each field; below 0.7 means a human should check it, and say why in note.
13. paperSteps: what the visitor must still do on paper after printing (sign, paste photo, get a stamp, bring original documents, where to submit, fees), 2–5 steps, each title in en/hi/pa and a short English detail.
14. useWhen: one sentence telling the kiosk when this form is the right one. summary: "Topic · N minutes · printed on A4" style.
15. Skip candidates that are not places for the applicant's answers (headings, instructions).

CANDIDATES:
{CANDIDATES}`;

const S = { type: 'string' } as const;
const SCHEMA = {
  type: 'object',
  properties: {
    title: S,
    shortTitle: S,
    summary: S,
    useWhen: S,
    rules: { type: 'array', items: S },
    validityDays: { type: 'integer' },
    documents: { type: 'array', items: S },
    scanDocument: S,
    scanSkipWhen: S,
    sections: { type: 'array', items: { type: 'object', properties: { id: S, label: S }, required: ['id', 'label'] } },
    fields: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: S,
          label: S,
          meaning: S,
          type: { type: 'string', enum: ['text', 'digits', 'date', 'choice', 'email', 'signature', 'photo'] },
          source: { type: 'string', enum: ['scan', 'ask', 'choice', 'auto', 'paper'] },
          auto: { type: 'string', enum: ['', 'today', 'pin'] },
          required: { type: 'boolean' },
          multi: { type: 'boolean' },
          stage: { type: 'string', enum: ['service', 'details'] },
          when: S,
          section: S,
          readAs: { type: 'string', enum: ['', 'letters'] },
          mask: { type: 'string', enum: ['', 'last4'] },
          validateLength: { type: 'integer' },
          validatePattern: S,
          validateChecksum: { type: 'string', enum: ['', 'verhoeff'] },
          options: {
            type: 'array',
            items: {
              type: 'object',
              properties: { value: S, label_en: S, label_hi: S, label_pa: S, candidate: S },
              required: ['value', 'label_en', 'label_hi', 'label_pa', 'candidate'],
            },
          },
          ask_en: S,
          ask_hi: S,
          ask_pa: S,
          candidates: { type: 'array', items: S },
          confidence: { type: 'number' },
          note: S,
        },
        // Everything required: with optional properties the model silently left out options and questions.
        required: [
          'id', 'label', 'meaning', 'type', 'source', 'auto', 'required', 'multi', 'stage', 'when', 'section', 'readAs', 'mask',
          'validateLength', 'validatePattern', 'validateChecksum', 'options', 'ask_en', 'ask_hi', 'ask_pa', 'candidates', 'confidence', 'note',
        ],
      },
    },
    paperSteps: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: S, title_en: S, title_hi: S, title_pa: S, detail: S, highlight: { type: 'boolean' } },
        required: ['id', 'title_en', 'title_hi', 'title_pa', 'detail', 'highlight'],
      },
    },
  },
  required: ['title', 'shortTitle', 'summary', 'useWhen', 'rules', 'validityDays', 'documents', 'scanDocument', 'scanSkipWhen', 'sections', 'fields', 'paperSteps'],
};

type RawField = {
  id: string;
  label: string;
  meaning: string;
  type: FieldType;
  source: FieldSource;
  auto?: '' | 'today' | 'pin';
  required: boolean;
  multi?: boolean;
  stage?: 'service' | 'details';
  when?: string;
  section: string;
  readAs?: '' | 'letters';
  mask?: '' | 'last4';
  validateLength?: number;
  validatePattern?: string;
  validateChecksum?: '' | 'verhoeff';
  options?: { value: string; label_en: string; label_hi: string; label_pa: string; candidate: string }[];
  ask_en?: string;
  ask_hi?: string;
  ask_pa?: string;
  candidates: string[];
  confidence: number;
  note?: string;
};

type RawTemplate = {
  title: string;
  shortTitle: string;
  summary: string;
  useWhen: string;
  rules: string[];
  validityDays?: number;
  documents: string[];
  scanDocument?: string;
  scanSkipWhen?: string;
  sections: { id: string; label: string }[];
  fields: RawField[];
  paperSteps: { id: string; title_en: string; title_hi: string; title_pa: string; detail: string; highlight?: boolean }[];
};

const snake = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'field';

function toBox(c: Candidate): Box {
  return { x: c.x, y: c.y, w: c.w, h: c.h, ...(c.cells ? { cells: c.cells } : {}) };
}

/** Problems in a template that must be fixed before it can be published. */
export function checkTemplate(template: FormTemplate): Flag[] {
  const flags: Flag[] = [];
  const choiceIds = new Set(template.fields.filter((f) => f.type === 'choice').map((f) => f.id));
  const ids = new Set<string>();
  for (const f of template.fields) {
    if (ids.has(f.id)) flags.push({ fieldId: f.id, reason: 'Two fields have this id.' });
    ids.add(f.id);
    if (f.type === 'choice') {
      if (!f.options?.length) flags.push({ fieldId: f.id, reason: 'A choice question needs at least one option.' });
      for (const o of f.options ?? []) if (!o.box.w) flags.push({ fieldId: f.id, reason: `Option "${o.label.en}" has no tick box. Draw it on the preview.` });
    } else if (f.source !== 'paper' && !f.boxes?.length) {
      flags.push({ fieldId: f.id, reason: 'No place on the form for this field. Draw its box on the preview.' });
    }
    if (f.source === 'ask' && !f.askPrompt?.en) flags.push({ fieldId: f.id, reason: 'No question for the kiosk to ask.' });
    const whenError = checkWhen(f.when);
    if (whenError) flags.push({ fieldId: f.id, reason: whenError });
    for (const ref of whenFields(f.when)) {
      if (!choiceIds.has(ref)) flags.push({ fieldId: f.id, reason: `Its condition refers to "${ref}", which is not a choice question on this form.` });
    }
  }
  return flags;
}

/** Builds a template from the model's answer, using real candidate positions, and lists what needs review. */
export function buildDraft(raw: RawTemplate, geometry: PageGeometry, templateId: string): { template: FormTemplate; flags: Flag[] } {
  const byId = new Map(geometry.candidates.map((c) => [c.id, c]));
  const flags: Flag[] = [];
  const seen = new Set<string>();

  const fields: TemplateField[] = raw.fields.map((f) => {
    let id = snake(f.id);
    while (seen.has(id)) id = `${id}_2`;
    seen.add(id);

    const boxes = (f.candidates ?? []).map((cid) => byId.get(cid)).filter((c): c is Candidate => Boolean(c)).map(toBox);
    const options = (f.options ?? []).map((o) => {
      const c = byId.get(o.candidate);
      if (!c) flags.push({ fieldId: id, reason: `Option "${o.label_en}" has no tick box on the form.` });
      return {
        value: snake(o.value),
        label: { en: o.label_en, hi: o.label_hi, pa: o.label_pa },
        box: c ? toBox(c) : { x: 0, y: 0, w: 0, h: 0 },
      };
    });

    const field: TemplateField = {
      id,
      label: f.label,
      meaning: f.meaning,
      type: f.type,
      source: f.type === 'choice' ? 'choice' : f.source === 'choice' ? 'ask' : f.source,
      required: Boolean(f.required),
      page: geometry.page,
      section: f.section ? snake(f.section) : undefined,
      ...(f.auto ? { auto: f.auto } : {}),
      ...(f.type === 'choice' ? { stage: f.stage ?? 'service', multi: Boolean(f.multi), options } : {}),
      ...(f.when?.trim() ? { when: f.when.trim() } : {}),
      ...(f.readAs ? { readAs: f.readAs } : {}),
      ...(f.mask ? { mask: f.mask } : {}),
      ...(f.validateLength || f.validatePattern || f.validateChecksum
        ? {
            validate: {
              ...(f.validateLength ? { length: f.validateLength } : {}),
              ...(f.validatePattern ? { pattern: f.validatePattern } : {}),
              ...(f.validateChecksum ? { checksum: f.validateChecksum } : {}),
            },
          }
        : {}),
      ...(f.ask_en ? { askPrompt: { en: f.ask_en, hi: f.ask_hi || undefined, pa: f.ask_pa || undefined } } : {}),
      ...(boxes.length ? { boxes } : {}),
    };

    if (f.confidence < 0.7) flags.push({ fieldId: id, reason: f.note || 'Gemini was not sure about this field.' });
    if (field.type !== 'choice' && field.source !== 'paper' && boxes.length === 0) {
      flags.push({ fieldId: id, reason: 'No place on the form was found for this field. Draw its box on the preview.' });
    }
    if (field.source === 'ask' && !field.askPrompt) flags.push({ fieldId: id, reason: 'No question for the kiosk to ask.' });
    const whenError = checkWhen(field.when);
    if (whenError) flags.push({ fieldId: id, reason: whenError });
    return field;
  });

  // Conditions must point at real choice fields.
  const choiceIds = new Set(fields.filter((f) => f.type === 'choice').map((f) => f.id));
  for (const f of fields) {
    for (const ref of whenFields(f.when)) {
      if (!choiceIds.has(ref)) flags.push({ fieldId: f.id, reason: `Its condition refers to "${ref}", which is not a choice question on this form.` });
    }
  }

  const sectionIds = new Set(fields.map((f) => f.section).filter(Boolean));
  const template: FormTemplate = {
    id: templateId,
    title: raw.title,
    shortTitle: raw.shortTitle,
    summary: raw.summary,
    useWhen: raw.useWhen,
    pdfPath: `forms/${templateId}.pdf`,
    pdfPage: geometry.page,
    pageSize: { width: geometry.width, height: geometry.height },
    rules: raw.rules ?? [],
    validityDays: raw.validityDays ?? 0,
    documents: raw.documents ?? [],
    ...(raw.scanDocument && fields.some((f) => f.source === 'scan')
      ? { scan: { document: raw.scanDocument, ...(raw.scanSkipWhen?.trim() ? { skipWhen: raw.scanSkipWhen.trim() } : {}) } }
      : {}),
    sections: (raw.sections ?? []).map((s) => ({ id: snake(s.id), label: s.label })).filter((s) => sectionIds.has(s.id)),
    fields,
    paperSteps: (raw.paperSteps ?? []).map((p) => ({
      id: snake(p.id),
      title: { en: p.title_en, hi: p.title_hi, pa: p.title_pa },
      detail: p.detail,
      ...(p.highlight ? { highlight: true } : {}),
    })),
  };
  return { template, flags };
}

let client: GoogleGenAI | null = null;

/** Asks Gemini to describe the form. Takes 20–90 seconds for a full page. */
export async function extractTemplate(pdf: Uint8Array, geometry: PageGeometry, templateId: string) {
  if (!config.geminiApiKey) throw new MissingApiKeyError();
  client ??= new GoogleGenAI({ apiKey: config.geminiApiKey });
  const candidates = geometry.candidates.map((c) => ({
    id: c.id,
    kind: c.kind,
    x: c.x,
    y: c.y,
    w: c.w,
    h: c.h,
    ...(c.cells ? { cells: c.cells } : {}),
    near: c.near,
  }));
  const prompt = PROMPT.replace('{PAGE}', String(geometry.page + 1)).replace('{CANDIDATES}', JSON.stringify(candidates));

  const response = await client.models.generateContent({
    model: config.adminModel,
    contents: [
      {
        role: 'user',
        parts: [{ inlineData: { mimeType: 'application/pdf', data: Buffer.from(pdf).toString('base64') } }, { text: prompt }],
      },
    ],
    config: {
      responseMimeType: 'application/json',
      responseJsonSchema: SCHEMA,
      temperature: 0.2,
      thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
    },
  });
  const raw = JSON.parse(response.text ?? '{}') as RawTemplate;
  return { ...buildDraft(raw, geometry, templateId), model: config.adminModel };
}
