// Mirrors server/src/templates.ts (the JSON in server/data/templates).

export type Localized = { en: string; hi?: string; pa?: string };

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  cells?: number;
}

export type FieldType = 'text' | 'digits' | 'date' | 'choice' | 'email' | 'signature' | 'photo';
export type FieldSource = 'scan' | 'ask' | 'choice' | 'auto' | 'paper';

export interface ChoiceOption {
  value: string;
  label: Localized;
  box: Box;
}

export interface TemplateField {
  id: string;
  label: string;
  meaning: string;
  type: FieldType;
  source: FieldSource;
  auto?: 'today' | 'pin';
  required: boolean;
  /** When the field applies, e.g. "purpose=enrolment OR update_items has address" (shared/when.ts). */
  when?: string;
  /** Choice fields: several boxes may be ticked; the value is "a,b,c". */
  multi?: boolean;
  /** Choice fields: asked while choosing the service (default) or with the other details. */
  stage?: 'service' | 'details';
  validate?: { length?: number; pattern?: string; checksum?: 'verhoeff' };
  mask?: 'last4';
  readAs?: 'letters';
  section?: string;
  options?: ChoiceOption[];
  askPrompt?: Localized;
  page: number;
  boxes?: Box[];
}

export interface PaperStep {
  id: string;
  title: Localized;
  detail: string;
  highlight?: boolean;
}

export interface FormTemplate {
  id: string;
  title: string;
  shortTitle: string;
  summary: string;
  useWhen: string;
  rules: string[];
  validityDays: number;
  documents: string[];
  scan?: { document: string; skipWhen?: string };
  sections: { id: string; label: string }[];
  fields: TemplateField[];
  paperSteps: PaperStep[];
}

export interface PinLookup {
  pin: string;
  district: string;
  state: string;
  subDistrict: string;
  postOffices: string[];
}

export type ValidationResult =
  | { ok: true; value: string; derived?: { pin: PinLookup | null } }
  | { ok: false; code: string; reason: string };

export interface ScanResult {
  fields: Partial<Record<'aadhaar_number' | 'full_name' | 'dob' | 'gender', string>>;
  problem?: string;
}
