// Draft templates: an uploaded blank form while Gemini reads it and the admin reviews it.
// Stored as JSON + the uploaded PDF under server/data/drafts (blank forms only, no visitor data).

import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../config.ts';
import type { FormTemplate } from '../templates.ts';
import type { Flag } from './extract.ts';
import type { Candidate } from './pdfGeometry.ts';

export type DraftStatus = 'extracting' | 'ready' | 'error';

export interface Draft {
  id: string;
  status: DraftStatus;
  error?: string;
  fileName: string;
  pageCount: number;
  page: number;
  /** Published template this draft edits, if any. */
  editing?: string;
  createdAt: string;
  updatedAt: string;
  model?: string;
  candidates: Candidate[];
  pageSize: { width: number; height: number };
  template?: FormTemplate;
  flags: Flag[];
}

const dir = path.join(repoRoot, 'server/data/drafts');

function ensureDir() {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

export const draftPdfPath = (id: string) => path.join(dir, `${id}.pdf`);
const draftJsonPath = (id: string) => path.join(dir, `${id}.json`);

export function newDraftId(): string {
  return randomUUID().slice(0, 8);
}

export function saveDraft(draft: Draft) {
  ensureDir();
  writeFileSync(draftJsonPath(draft.id), JSON.stringify({ ...draft, updatedAt: new Date().toISOString() }, null, 2));
}

export function saveDraftPdf(id: string, pdf: Uint8Array) {
  ensureDir();
  writeFileSync(draftPdfPath(id), pdf);
}

export function getDraft(id: string): Draft | undefined {
  if (!/^[a-z0-9-]+$/i.test(id) || !existsSync(draftJsonPath(id))) return undefined;
  return JSON.parse(readFileSync(draftJsonPath(id), 'utf8')) as Draft;
}

export function readDraftPdf(id: string): Uint8Array {
  return new Uint8Array(readFileSync(draftPdfPath(id)));
}

export function listDrafts(): Draft[] {
  ensureDir();
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as Draft)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function deleteDraft(id: string) {
  for (const p of [draftJsonPath(id), draftPdfPath(id)]) if (existsSync(p)) rmSync(p);
}
