// The form state machine. The voice model can only change the form through these methods
// (one per Live API tool), and every method returns a plain object that goes back to the
// model as the tool response, including what to do next.
//
// No React, no DOM: the Node voice test (scripts/voice-e2e.mjs) drives this same code.

import { validateField } from '../api.ts';
import { spokenDigits } from '../live/digits.ts';
import { evalWhen } from '../../../../shared/when.ts';
import type { FormTemplate, PinLookup, ScanResult, TemplateField } from './types.ts';

export type Phase = 'service' | 'scan' | 'details' | 'confirm' | 'print';
export type ValueSource = 'scan' | 'voice' | 'auto' | 'touch';
export type ScanStatus = 'idle' | 'waiting' | 'reading' | 'result' | 'accepted' | 'failed' | 'skipped';

export interface FieldValue {
  value: string;
  source: ValueSource;
  /** Checked with the visitor (scan check or read-back). */
  confirmed: boolean;
  /** Value before a correction made during read-back. */
  previous?: string;
}

export interface FormState {
  templates: FormTemplate[];
  template: FormTemplate | null;
  /** Choice answers and field values, by field id. */
  values: Record<string, FieldValue>;
  /** Optional fields the visitor chose to leave empty. */
  skipped: string[];
  /** Failed set_field attempts per field. */
  attempts: Record<string, number>;
  /** Field currently in digit-by-digit mode, after repeated failures. */
  digitMode: string | null;
  /** During read-back: the section being read aloud, or a single corrected field being re-read. */
  readingSection: string | null;
  readingFieldId: string | null;
  /** undefined: PIN not looked up yet. null: lookup failed, ask by voice. */
  pin: PinLookup | null | undefined;
  scan: { status: ScanStatus; attempts: number; problem?: string; found: string[]; resultAt?: number };
  finished: boolean;
  /** How many times the visitor has spoken. */
  visitorTurns: number;
  /** visitorTurns at the moment each field was handed to the model to ask. */
  askedAt: Record<string, number>;
  /** Language the visitor speaks, e.g. "Hindi", from the script of their transcribed words. */
  visitorLanguage?: string;
  /** The visitor's most recent transcribed words (used to catch digits the model made up). */
  lastUtterance: string;
  /** visitorTurns when each field was last saved by voice (used to catch one answer copied into two fields). */
  savedAt: Record<string, number>;
}

export type ToolResponse = Record<string, unknown>;

const SCAN_FAILS_BEFORE_VOICE = 2;
const FAILS_BEFORE_DIGIT_MODE = 2;
const FAILS_BEFORE_STAFF = 3;

/** Fields filled from the PIN code lookup. */
const PIN_FIELDS: Record<string, (p: PinLookup) => string | undefined> = {
  post_office: (p) => (p.postOffices.length === 1 ? p.postOffices[0] : undefined),
  district: (p) => p.district || undefined,
  state: (p) => p.state || undefined,
  sub_district: (p) => p.subDistrict || undefined,
};

export function initialFormState(templates: FormTemplate[]): FormState {
  return {
    templates,
    template: null,
    values: {},
    skipped: [],
    attempts: {},
    digitMode: null,
    readingSection: null,
    readingFieldId: null,
    pin: undefined,
    scan: { status: 'idle', attempts: 0, found: [] },
    finished: false,
    visitorTurns: 0,
    askedAt: {},
    lastUtterance: '',
    savedAt: {},
  };
}

// ---------- Derived state (pure) ----------

export function isApplicable(s: FormState, f: TemplateField): boolean {
  return evalWhen(f.when, s.values);
}

export function needsScan(s: FormState): boolean {
  const t = s.template;
  if (!t || !t.fields.some((f) => f.source === 'scan' && isApplicable(s, f))) return false;
  return !(t.scan?.skipWhen && evalWhen(t.scan.skipWhen, s.values));
}

/** Choice questions are asked while choosing the service unless marked for the details step. */
const isServiceChoice = (f: TemplateField) => f.type === 'choice' && f.stage !== 'details';

export function effectiveSource(s: FormState, f: TemplateField): TemplateField['source'] {
  if (f.source === 'scan') {
    if (!needsScan(s) || s.scan.status === 'skipped') return 'ask';
    if ((s.scan.status === 'result' || s.scan.status === 'accepted') && !s.scan.found.includes(f.id)) return 'ask';
    return 'scan';
  }
  if (f.auto === 'pin') {
    if (s.pin === null) return 'ask';
    if (s.pin && PIN_FIELDS[f.id] && !PIN_FIELDS[f.id]!(s.pin)) return 'ask';
    return 'auto';
  }
  return f.source;
}

/** Fields the kiosk fills on paper, in ask order (no service choices, paper parts or issue date). */
export function formFields(s: FormState): TemplateField[] {
  if (!s.template) return [];
  return s.template.fields.filter((f) => !isServiceChoice(f) && f.source !== 'paper' && f.auto !== 'today' && isApplicable(s, f));
}

/** The service questions that apply right now (e.g. "what to update" only for an update). */
export function choiceFields(s: FormState): TemplateField[] {
  return s.template?.fields.filter((f) => isServiceChoice(f) && isApplicable(s, f)) ?? [];
}

export function isDone(s: FormState, f: TemplateField): boolean {
  return Boolean(s.values[f.id]?.value) || s.skipped.includes(f.id);
}

export function nextAskField(s: FormState): TemplateField | undefined {
  return formFields(s).find((f) => (effectiveSource(s, f) === 'ask' || f.type === 'choice') && !isDone(s, f));
}

export function phaseOf(s: FormState): Phase {
  if (s.finished) return 'print';
  if (!s.template || choiceFields(s).some((f) => !s.values[f.id])) return 'service';
  if (needsScan(s) && s.scan.status !== 'accepted' && s.scan.status !== 'skipped') return 'scan';
  if (formFields(s).some((f) => !isDone(s, f))) return 'details';
  return 'confirm';
}

export function optionLabels(f: TemplateField, value: string): string {
  return value
    .split(',')
    .map((v) => f.options?.find((o) => o.value === v.trim())?.label.en ?? v)
    .join(', ');
}

/** How the model should say a value during read-back. */
export function spokenValue(f: TemplateField, value: string): string {
  if (f.type === 'choice') return optionLabels(f, value);
  if (f.mask === 'last4') return `only the last 4 digits: ${value.slice(-4).split('').join(' ')}`;
  if (f.type === 'digits') return value.split('').join(' ');
  if (f.type === 'date') return `${value} (day-month-year)`;
  if (f.readAs === 'letters') return value.split(' ').map((w) => w.split('').join('-')).join('  ');
  return value;
}

// English only; the model asks in the visitor's language. (Multilingual examples here pulled it off-language.)
function askOf(f: TemplateField) {
  return f.askPrompt ? { example_question_in_english: f.askPrompt.en } : {};
}

/** Read-back section for the service answers the model set by voice (it sometimes infers them). */
export const REQUEST_SECTION = '__request';

export function readbackList(s: FormState) {
  const request = choiceFields(s).filter((f) => s.values[f.id] && s.values[f.id]!.source !== 'touch');
  return [...request, ...formFields(s)]
    .filter((f) => s.values[f.id]?.value)
    .map((f) => ({
      field_id: f.id,
      label: f.label,
      section: isServiceChoice(f) ? REQUEST_SECTION : (f.section ?? ''),
      say: spokenValue(f, s.values[f.id]!.value),
      confirmed: s.values[f.id]!.confirmed,
    }));
}

/** Read-back in parts (one per form section), so the visitor can say "yes" after each. */
export function readbackParts(s: FormState) {
  const list = readbackList(s);
  const sections = [{ id: REQUEST_SECTION, label: 'Your request' }, ...(s.template?.sections ?? [])];
  const parts = sections
    .map((sec) => ({
      part: sec.label,
      fields: list.filter((r) => r.section === sec.id).map(({ field_id, label, say, confirmed }) => ({ field_id, label, say, confirmed })),
    }))
    .filter((p) => p.fields.length > 0);
  const loose = list.filter((r) => !sections.some((sec) => sec.id === r.section));
  if (loose.length) parts.push({ part: 'Other', fields: loose.map(({ field_id, label, say, confirmed }) => ({ field_id, label, say, confirmed })) });
  return parts;
}

/** What the model should do next, given the current state. */
export function nextStep(s: FormState): ToolResponse {
  const phase = phaseOf(s);
  if (phase === 'service') {
    if (!s.template) return { step: 'choose_form', instruction: 'Find out what they need, confirm it, then call select_form.' };
    const f = choiceFields(s).find((c) => !s.values[c.id])!;
    return {
      step: 'ask_choice',
      field_id: f.id,
      meaning: f.meaning,
      options: f.options?.map((o) => o.value),
      ...askOf(f),
      instruction: 'If their earlier words already answer this, call set_choice without asking. Otherwise ask.',
    };
  }
  if (phase === 'scan') {
    switch (s.scan.status) {
      case 'waiting':
      case 'reading':
        return { step: 'wait_for_scan', instruction: 'The scanner is on. Wait quietly for the [Kiosk event] with the result.' };
      case 'failed':
        return { step: 'scan_again', problem: s.scan.problem, instruction: 'Ask them to place the card face down again and close the lid.' };
      case 'result':
        return {
          step: 'check_scan',
          read: s.scan.found.map((id) => {
            const f = s.template!.fields.find((x) => x.id === id)!;
            return { field_id: id, say: spokenValue(f, s.values[id]?.value ?? '') };
          }),
          instruction: `Ask if this is right. If yes, call confirm_field for each of: ${s.scan.found.join(', ')}.`,
        };
      default:
        return {
          step: 'scan',
          instruction: `Call request_scan, then ask them to place their ${s.template?.scan?.document ?? 'ID card'} face down on the scanner and close the lid.`,
        };
    }
  }
  if (phase === 'details') {
    const f = nextAskField(s)!;
    const out: ToolResponse = { step: 'ask_field', field_id: f.id, meaning: f.meaning, optional: !f.required, ...askOf(f) };
    if (f.type === 'choice') {
      out.options = f.options?.map((o) => o.value);
      out.instruction = `Ask, then call set_choice${f.multi ? ' with every option that applies, comma-separated' : ''}.`;
    }
    if (f.id === 'post_office' && s.pin && s.pin.postOffices.length > 1) {
      out.options = s.pin.postOffices;
      out.instruction = 'Ask which of these post offices is theirs, then set_field with exactly that name.';
    }
    if (s.digitMode === f.id) {
      out.mode = 'digit_by_digit';
      out.instruction = 'Ask them to say it slowly, one digit at a time.';
    }
    return out;
  }
  if (phase === 'confirm') {
    const parts = readbackParts(s);
    const pending = parts.find((p) => p.fields.some((f) => !f.confirmed));
    return {
      step: 'read_back',
      instruction: pending
        ? `Read back part "${pending.part}" now: call confirm_field ONCE with its first field (${pending.fields[0]!.field_id}). The reply lists exactly what to read.`
        : 'Everything has been read back. Ask if everything is correct; if yes, call finish_form.',
      parts: parts.map((p) => ({ part: p.part, fields: p.fields.map(({ field_id, label, say }) => ({ field_id, label, say })) })),
    };
  }
  return { step: 'done' };
}

// ---------- The engine ----------

export class FormEngine {
  private s: FormState;
  private readonly listeners = new Set<(s: FormState) => void>();

  constructor(templates: FormTemplate[] = []) {
    this.s = initialFormState(templates);
  }

  get state(): FormState {
    return this.s;
  }

  get phase(): Phase {
    return phaseOf(this.s);
  }

  subscribe(fn: (s: FormState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(patch: Partial<FormState>) {
    this.s = { ...this.s, ...patch };
    for (const fn of this.listeners) fn(this.s);
  }

  reset(templates = this.s.templates) {
    this.s = initialFormState(templates);
    for (const fn of this.listeners) fn(this.s);
  }

  /** nextStep(), remembering when each question was handed to the model (see the skip guard in setField). */
  private next(): ToolResponse {
    const n = nextStep(this.s);
    const id = n.field_id as string | undefined;
    if (id && n.step === 'ask_field' && this.s.askedAt[id] === undefined) {
      this.s = { ...this.s, askedAt: { ...this.s.askedAt, [id]: this.s.visitorTurns } };
    }
    return n;
  }

  private markAsked(f: TemplateField | undefined) {
    if (f && this.s.askedAt[f.id] === undefined) this.s = { ...this.s, askedAt: { ...this.s.askedAt, [f.id]: this.s.visitorTurns } };
    return f;
  }

  /** Returns true if the language changed (the caller then tells the model once). */
  setVisitorLanguage(language: string): boolean {
    if (this.s.visitorLanguage === language) return false;
    this.set({ visitorLanguage: language });
    return true;
  }

  /** The visitor said something (speech detected, or transcribed when `text` is given). */
  noteVisitorSpoke(text?: string) {
    this.s = { ...this.s, visitorTurns: this.s.visitorTurns + 1, lastUtterance: text ?? this.s.lastUtterance };
  }

  private field(id: string): TemplateField | undefined {
    return this.s.template?.fields.find((f) => f.id === id);
  }

  // ----- Tools -----

  selectForm(templateId: string): ToolResponse {
    const t = this.s.templates.find((x) => x.id === templateId);
    if (!t) return { ok: false, problem: `No form "${templateId}" at this kiosk.` };
    if (this.s.template?.id !== t.id) this.s = { ...initialFormState(this.s.templates), template: t };
    this.set({});
    return { ok: true, form: t.title, next: this.next() };
  }

  setChoice(fieldId: string, option: string, source: ValueSource = 'voice'): ToolResponse {
    if (!this.s.template) return { ok: false, problem: 'No form is open yet. Call select_form first.' };
    const f = this.field(fieldId);
    if (!f || f.type !== 'choice') return { ok: false, problem: `"${fieldId}" is not a choice question on this form.` };
    const find = (raw: string) => {
      const want = raw.trim().toLowerCase();
      return f.options?.find((o) => o.value === want || Object.values(o.label).some((l) => l?.toLowerCase() === want));
    };
    const parts = f.multi ? String(option ?? '').split(',').filter((p) => p.trim()) : [String(option ?? '')];
    const chosen: string[] = [];
    for (const part of parts) {
      const opt = find(part);
      if (!opt) return { ok: false, problem: `"${part.trim()}" is not an option. Use ${f.multi ? 'one or more of' : 'one of'}: ${f.options?.map((o) => o.value).join(', ')}.` };
      if (!chosen.includes(opt.value)) chosen.push(opt.value);
    }
    if (chosen.length === 0) return { ok: false, problem: 'Choose at least one option.' };
    const value = chosen.join(',');
    // A tap is the visitor's own answer. Anything set by voice is read back at the end.
    const confirmed = source === 'touch';
    this.set({ values: { ...this.s.values, [fieldId]: { value, source, confirmed } } });
    return { ok: true, field_id: fieldId, saved: value, next: this.next() };
  }

  requestScan(): ToolResponse {
    if (!this.s.template) return { ok: false, problem: 'No form is open yet. Call select_form first.' };
    if (!needsScan(this.s)) return { ok: false, problem: 'No card scan is needed for this request.', next: nextStep(this.s) };
    if (this.s.scan.status !== 'waiting' && this.s.scan.status !== 'reading') {
      // A fresh scan replaces anything read from an earlier one.
      const values = { ...this.s.values };
      for (const id of this.s.scan.found) if (values[id]?.source === 'scan') delete values[id];
      this.set({ values, scan: { ...this.s.scan, status: 'waiting', problem: undefined, found: [] } });
    }
    return {
      ok: true,
      status: 'scanner_on',
      instruction: `Now say: "Please place your ${this.s.template.scan?.document ?? 'ID card'} face down on the scanner and close the lid." Then wait for the [Kiosk event] with the result. Do not ask anything else meanwhile.`,
    };
  }

  async setField(fieldId: string, raw: string): Promise<ToolResponse> {
    const t = this.s.template;
    if (!t) return { ok: false, problem: 'No form is open yet. Call select_form first.' };
    const f = this.field(fieldId);
    if (!f) return { ok: false, problem: `There is no field "${fieldId}" on this form.` };
    if (f.type === 'choice') return this.setChoice(fieldId, raw);
    if (f.source === 'paper') return { ok: false, problem: `${f.label} is done on paper, not by the kiosk.` };
    if (f.auto === 'today') return { ok: false, problem: `${f.label} is filled automatically.` };
    if (!isApplicable(this.s, f)) return { ok: false, problem: `${f.label} is not needed for this request.`, next: nextStep(this.s) };

    // Skip guard: the model must not leave a field empty before the visitor has answered it.
    // (Not counted as a failed attempt.)
    const askedAt = this.s.askedAt[fieldId];
    if (String(raw ?? '').trim() === '' && (askedAt === undefined || this.s.visitorTurns <= askedAt)) {
      this.markAsked(f);
      return { ok: false, field_id: fieldId, problem: 'The visitor has not answered this question yet. Ask it and wait for their answer.' };
    }

    // Padding guard: for numbers, the model must not add digits the visitor never said
    // (it padded a 5-digit PIN with a 0 to make it valid).
    if (f.type === 'digits') {
      const said = spokenDigits(this.s.lastUtterance);
      const given = String(raw ?? '').replace(/\D/g, '');
      if (said.length >= 3 && given.length > said.length && given.startsWith(said)) {
        return {
          ok: false,
          field_id: fieldId,
          problem: `The visitor only said ${said.length} digits (${said.split('').join(' ')}). Never add digits they did not say. Ask them to say the whole number again.`,
        };
      }
    }

    const result = await validateField(t.id, fieldId, String(raw ?? ''));
    if (this.s.template?.id !== t.id) return { ok: false, problem: 'The visit has ended.' };

    if (!result.ok) {
      const attempts = (this.s.attempts[fieldId] ?? 0) + 1;
      const digitCapable = f.type === 'digits' || f.type === 'date';
      const digitMode = attempts >= FAILS_BEFORE_DIGIT_MODE && digitCapable ? fieldId : this.s.digitMode;
      this.set({ attempts: { ...this.s.attempts, [fieldId]: attempts }, digitMode });
      const out: ToolResponse = { ok: false, field_id: fieldId, problem: result.reason, attempts };
      if (digitMode === fieldId) {
        out.mode = 'digit_by_digit';
        out.instruction = 'The screen now shows digit boxes. Ask them to say it slowly, one digit at a time.';
      }
      if (attempts >= FAILS_BEFORE_STAFF) {
        out.offer_staff = true;
        out.instruction = `${out.instruction ?? ''} If it still does not work, offer to call a staff member (call_staff).`.trim();
      }
      return out;
    }

    // Copy guard: one answer must not fill two fields (the model put the area into the city too).
    if (result.value) {
      const twin = Object.entries(this.s.values).find(
        ([id, v]) => id !== fieldId && v.source === 'voice' && v.value === result.value && this.s.savedAt[id] === this.s.visitorTurns,
      );
      if (twin) {
        this.markAsked(f);
        return {
          ok: false,
          field_id: fieldId,
          problem: `"${result.value}" was just saved as ${twin[0]}. Don't copy one answer into another field. Ask for ${f.label} separately.`,
        };
      }
    }

    const wasConfirm = phaseOf(this.s) === 'confirm';
    const prev = this.s.values[fieldId];
    const values = { ...this.s.values };
    let skipped = this.s.skipped.filter((id) => id !== fieldId);
    if (result.value === '') {
      delete values[fieldId];
      skipped = [...skipped, fieldId];
    } else {
      const changed = Boolean(prev && prev.value !== result.value);
      values[fieldId] = {
        value: result.value,
        source: 'voice',
        confirmed: false,
        previous: wasConfirm && changed ? prev!.value : prev?.previous,
      };
    }

    let pin = this.s.pin;
    if (fieldId === 'pin_code' && result.derived) {
      pin = result.derived.pin;
      for (const id of Object.keys(PIN_FIELDS)) {
        if (values[id]?.source === 'auto') {
          const old = values[id]!.value;
          delete values[id];
          if (wasConfirm && pin) {
            const fresh = PIN_FIELDS[id]!(pin);
            if (fresh && fresh !== old) values[id] = { value: fresh, source: 'auto', confirmed: false, previous: old };
          }
        }
      }
      if (pin) {
        for (const [id, pick] of Object.entries(PIN_FIELDS)) {
          if (!t.fields.some((f) => f.id === id)) continue;
          const v = pick(pin);
          if (v && !values[id]) values[id] = { value: v, source: 'auto', confirmed: false };
        }
      }
    }

    const attempts = { ...this.s.attempts };
    delete attempts[fieldId];
    const scan = this.s.scan.status === 'result' ? { ...this.s.scan, status: 'accepted' as const } : this.s.scan;
    const savedAt = { ...this.s.savedAt, [fieldId]: this.s.visitorTurns };
    this.set({ values, skipped, pin, scan, attempts, savedAt, digitMode: this.s.digitMode === fieldId ? null : this.s.digitMode });

    const out: ToolResponse = { ok: true, field_id: fieldId, saved: result.value || '(left empty)' };
    if (fieldId === 'pin_code') {
      out.filled_from_pin = pin
        ? { district: pin.district, state: pin.state, post_office: values.post_office?.value ?? `ask: one of ${pin.postOffices.join(', ')}` }
        : 'This PIN is not in the postal directory. Ask for post office, district and state.';
    }
    if (wasConfirm && phaseOf(this.s) === 'confirm') {
      out.next = {
        step: 'reread_corrected',
        field_id: fieldId,
        say: spokenValue(f, result.value),
        instruction: 'Read only the corrected detail back, call confirm_field for it, then ask if everything is correct now.',
      };
    } else {
      out.next = this.next();
    }
    return out;
  }

  confirmField(fieldId: string): ToolResponse {
    const v = this.s.values[fieldId];
    if (!v) return { ok: false, problem: `${fieldId} has no value yet.` };
    if (phaseOf(this.s) === 'confirm') return this.confirmPart(fieldId);
    // Scan check: only the visitor can confirm what was read from their card.
    const { scan } = this.s;
    if (scan.status === 'result' && scan.found.includes(fieldId) && this.s.visitorTurns <= (scan.resultAt ?? -1)) {
      return { ok: false, problem: 'Tell the visitor what was read from the card and wait for them to say it is right before confirming.' };
    }
    const values = { ...this.s.values, [fieldId]: { ...v, confirmed: true } };
    let nextScan = scan;
    if (scan.status === 'result' && scan.found.every((id) => values[id]?.confirmed)) nextScan = { ...scan, status: 'accepted' };
    this.set({ values, scan: nextScan });
    if (nextScan !== scan) this.markAsked(nextAskField(this.s));
    return { ok: true };
  }

  /**
   * Read-back: one call marks a whole part (form section) and replies with exactly what to read.
   * Per-field calls with a bare "ok" reply sent the model into a loop of 170 confirm calls.
   */
  private confirmPart(fieldId: string): ToolResponse {
    const f0 = this.field(fieldId);
    const section = f0 && isServiceChoice(f0) ? REQUEST_SECTION : (f0?.section ?? '');
    const part = readbackList(this.s).filter((r) => r.section === section);
    const self = part.find((r) => r.field_id === fieldId);
    const others = part.filter((r) => r.field_id !== fieldId);

    if (self?.confirmed && others.every((r) => r.confirmed)) {
      return { ok: true, already_confirmed: true, instruction: 'Already marked. Do not call confirm_field again for this part; read it aloud now, or ask if everything is correct.' };
    }

    // A single corrected field in a part that was already read: re-read just that one.
    const reread = Boolean(self && !self.confirmed && others.length > 0 && others.every((r) => r.confirmed));
    const toRead = reread ? [self!] : part;
    const values = { ...this.s.values };
    for (const r of toRead) values[r.field_id] = { ...values[r.field_id]!, confirmed: true };
    this.set({ values, readingSection: reread ? null : section, readingFieldId: reread ? fieldId : null });

    const next = readbackParts(this.s).find((p) => p.fields.some((f) => !f.confirmed));
    return {
      ok: true,
      read_now: toRead.map(({ label, say }) => ({ label, say })),
      instruction: `Read ${toRead.length > 1 ? 'these' : 'this'} aloud now, one after another, in the visitor's language. Then ask if ${toRead.length > 1 ? 'they are' : 'it is'} correct and wait for the answer.${
        next ? ` When they agree, do the next part ("${next.part}"): call confirm_field once with ${next.fields[0]!.field_id}.` : ' When they agree everything is correct, call finish_form.'
      }`,
    };
  }

  finishForm(): ToolResponse {
    if (phaseOf(this.s) !== 'confirm') return { ok: false, problem: 'The form is not complete yet.', next: nextStep(this.s) };
    const unconfirmed = readbackList(this.s).filter((r) => !r.confirmed);
    if (unconfirmed.length > 0) {
      return {
        ok: false,
        problem: 'These details have not been read back yet. Read each one aloud, calling confirm_field just before it, then ask again.',
        fields: unconfirmed.map(({ field_id, label, say }) => ({ field_id, label, say })),
      };
    }
    this.set({ finished: true, readingSection: null, readingFieldId: null, digitMode: null });
    return {
      ok: true,
      printing: true,
      paper_steps: this.s.template!.paperSteps.map((p) => `${p.title.en}: ${p.detail}`),
      instruction:
        'The form is printing now. Tell them to take it from the tray below the screen, explain these steps in a few short sentences, then thank them and say goodbye.',
    };
  }

  // ----- Scanner events (the controller turns the returned text into a [Kiosk event]) -----

  scanStarted() {
    if (this.s.scan.status === 'waiting') this.set({ scan: { ...this.s.scan, status: 'reading' } });
  }

  scanSucceeded(result: ScanResult): string {
    const t = this.s.template;
    if (!t) return '';
    // Card details fill scan fields, and matching tick boxes too (gender is printed on the card).
    const found = Object.entries(result.fields)
      .filter(
        ([id, v]) =>
          v &&
          t.fields.some(
            (f) => f.id === id && isApplicable(this.s, f) && (f.source === 'scan' || (f.type === 'choice' && f.options?.some((o) => o.value === v))),
          ),
      )
      .map(([id]) => id);
    if (found.length === 0) return this.scanFailed(result.problem ?? 'nothing could be read');

    const values = { ...this.s.values };
    for (const id of found) values[id] = { value: result.fields[id as keyof ScanResult['fields']]!, source: 'scan', confirmed: false };
    this.set({ values, scan: { status: 'result', attempts: this.s.scan.attempts, found, resultAt: this.s.visitorTurns } });

    const read = found.map((id) => `${id} = ${spokenValue(this.field(id)!, values[id]!.value)}`).join('; ');
    const missing = t.fields.filter((f) => f.source === 'scan' && isApplicable(this.s, f) && !found.includes(f.id)).map((f) => f.id);
    const after = nextAskField({ ...this.s, scan: { ...this.s.scan, status: 'accepted' } });
    return [
      `[Kiosk event] Scan finished. Read from the card: ${read}.`,
      missing.length ? `Could not read: ${missing.join(', ')} (ask by voice later).` : '',
      'Tell them what was read (say only the last 4 Aadhaar digits) and ask if it is right.',
      `If yes, call confirm_field for each of: ${found.join(', ')}, then ask the next question${after ? `: ${after.id} (${after.meaning})` : ''}.`,
      'If something is wrong, call set_field with the correct value.',
    ]
      .filter(Boolean)
      .join(' ');
  }

  scanFailed(problem: string): string {
    const attempts = this.s.scan.attempts + 1;
    if (attempts >= SCAN_FAILS_BEFORE_VOICE) {
      this.set({ scan: { status: 'skipped', attempts, problem, found: [] } });
      const next = this.markAsked(nextAskField(this.s));
      return `[Kiosk event] The card could not be read again (${problem}). Do not scan again: collect the card details by voice instead. Next, ask: ${next?.id} (${next?.meaning}).`;
    }
    this.set({ scan: { status: 'failed', attempts, problem, found: [] } });
    return `[Kiosk event] The scan did not work (${problem}). Ask them to place the card face down again, flat on the glass, and close the lid. The scanner will try again by itself.`;
  }

  /** Scanner re-armed after a failed attempt. */
  rearmScan() {
    if (this.s.scan.status === 'failed') this.set({ scan: { ...this.s.scan, status: 'waiting' } });
  }

  skipScan(): string {
    this.set({ scan: { ...this.s.scan, status: 'skipped', found: [] } });
    const next = this.markAsked(nextAskField(this.s));
    return `[Kiosk event] The visitor tapped "No card". Collect the card details by voice instead. Next, ask: ${next?.id} (${next?.meaning}).`;
  }

  acceptScan(): string {
    const values = { ...this.s.values };
    for (const id of this.s.scan.found) if (values[id]) values[id] = { ...values[id]!, confirmed: true };
    this.set({ values, scan: { ...this.s.scan, status: 'accepted' } });
    const next = this.markAsked(nextAskField(this.s));
    return `[Kiosk event] The visitor tapped "Looks right" for the scanned details. Continue with the next question${next ? `: ${next.id} (${next.meaning})` : ''}.`;
  }

  /** Leave digit-by-digit mode (visitor tapped "Back to questions"). */
  exitDigitMode() {
    this.set({ digitMode: null });
  }

  // ----- For printing and reconnecting -----

  pdfValues(): Record<string, string> {
    return Object.fromEntries(Object.entries(this.s.values).map(([id, v]) => [id, v.value]));
  }

  /** Context for a brand-new Live session if the old one could not be resumed. */
  summaryForModel(): string {
    const s = this.s;
    if (!s.template) return '[Kiosk event] The connection dropped and was restored. Continue helping the visitor from where you were; ask what they need if unsure.';
    const saved = Object.entries(s.values)
      .map(([id, v]) => {
        const f = this.field(id);
        return `${id} = ${f?.mask === 'last4' ? `ending ${v.value.slice(-4)}` : v.value}`;
      })
      .join('; ');
    return `[Kiosk event] The connection dropped and was restored. Do not start over and do not greet again. Form open: ${s.template.id}. Saved so far: ${saved || 'nothing'}. Next step: ${JSON.stringify(nextStep(s))}. Briefly tell the visitor you are back, then continue in their language.`;
  }
}
