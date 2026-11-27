import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { repoRoot } from './config.ts';

export type Localized = { en: string; hi?: string; pa?: string };

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Number of per-character cells printed in the box, if any. */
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
  /** When the field applies, e.g. "purpose=enrolment OR update_items has address" (see shared/when.ts). */
  when?: string;
  /** Choice fields: several boxes may be ticked; the value is "a,b,c". */
  multi?: boolean;
  /** Choice fields: asked while choosing the service (default) or with the other details. */
  stage?: 'service' | 'details';
  validate?: { length?: number; pattern?: string; checksum?: 'verhoeff' };
  mask?: 'last4';
  /** Read-back style: "letters" spells it out (names). */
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
  pdfPath: string;
  pdfPage: number;
  pageSize: { width: number; height: number };
  rules: string[];
  validityDays: number;
  documents: string[];
  /** Which ID card fills the `scan` fields, and when scanning is skipped (e.g. a new enrolment has no card yet). */
  scan?: { document: string; skipWhen?: string };
  sections: { id: string; label: string }[];
  fields: TemplateField[];
  paperSteps: PaperStep[];
}

const templatesDir = path.join(repoRoot, 'server/data/templates');

// Read from disk on each call: templates are small and the admin app will edit them (step 6).
export function listTemplates(): FormTemplate[] {
  return readdirSync(templatesDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(path.join(templatesDir, f), 'utf8')) as FormTemplate);
}

export function getTemplate(id: string): FormTemplate | undefined {
  return listTemplates().find((t) => t.id === id);
}

export function saveTemplate(template: FormTemplate) {
  writeFileSync(path.join(templatesDir, `${template.id}.json`), JSON.stringify(template, null, 2) + '\n');
}

export function enabledTemplates(enabledIds: string[] | undefined): FormTemplate[] {
  const all = listTemplates();
  return enabledIds && enabledIds.length > 0 ? all.filter((t) => enabledIds.includes(t.id)) : all;
}

export function templatePdfPath(template: FormTemplate): string {
  return path.join(repoRoot, 'server/data', template.pdfPath);
}

/** Total characters a field can hold on paper (sum of its cells). */
export function fieldCapacity(field: TemplateField): number | undefined {
  if (!field.boxes || field.type === 'date' || field.boxes.some((b) => !b.cells)) return undefined;
  const cells = field.boxes.reduce((n, b) => n + (b.cells ?? 0), 0);
  return cells > 0 ? cells : undefined;
}
