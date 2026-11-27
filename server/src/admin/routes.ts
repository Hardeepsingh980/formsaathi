// Admin API: sign in with the PIN, change kiosk settings, upload a blank form for Gemini to
// read, review and correct the draft, test-print it with sample values, and publish it.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import express, { Router, type Response } from 'express';
import { config, isLanguageCode, loadKioskConfig, repoRoot, saveKioskConfig, type KioskConfig } from '../config.ts';
import { MissingApiKeyError } from '../liveToken.ts';
import { fillPdf, todayIST } from '../pdfFill.ts';
import { rateLimit } from '../rateLimit.ts';
import { getTemplate, listTemplates, saveTemplate, templatePdfPath, type FormTemplate, type TemplateField } from '../templates.ts';
import { createSession, endSession, pinMatches, requireAdmin, tokenOf } from './auth.ts';
import { deleteDraft, getDraft, listDrafts, newDraftId, readDraftPdf, saveDraft, saveDraftPdf, type Draft } from './drafts.ts';
import { checkTemplate, extractTemplate } from './extract.ts';
import { pageCount, pageGeometry } from './pdfGeometry.ts';

export const adminRouter = Router();

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/\.pdf$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'form';

function fail(res: Response, status: number, error: string) {
  res.status(status).json({ error });
}

// ---------- Sign in ----------

adminRouter.post('/login', rateLimit({ limit: 10, windowMs: 60_000 }), express.json(), (req, res) => {
  if (!config.adminPin) return fail(res, 503, 'ADMIN_PIN is not set on the server.');
  if (!pinMatches(req.body?.pin)) return fail(res, 401, 'Wrong PIN.');
  res.json({ token: createSession() });
});

adminRouter.post('/logout', (req, res) => {
  endSession(tokenOf(req.headers.authorization));
  res.json({ ok: true });
});

adminRouter.use(requireAdmin);

// ---------- Overview and settings ----------

async function hardwareStatus(mode: 'sim' | 'real') {
  if (mode === 'sim') return { mode, scanner: 'ready', printer: 'ready', note: 'Simulated: webcam or upload scanner, PDF preview printer' };
  try {
    const r = await fetch('http://127.0.0.1:7400/status', { signal: AbortSignal.timeout(1500) });
    const s = (await r.json()) as { scanner?: string; printer?: string };
    return { mode, scanner: s.scanner ?? 'unknown', printer: s.printer ?? 'unknown', note: 'Hardware helper on this PC' };
  } catch {
    return { mode, scanner: 'offline', printer: 'offline', note: 'Hardware helper not running on this PC (http://127.0.0.1:7400)' };
  }
}

function summarize(t: FormTemplate) {
  const fill = t.fields.filter((f) => f.source !== 'paper').length;
  return { id: t.id, title: t.title, shortTitle: t.shortTitle, summary: t.summary, fields: t.fields.length, kioskFills: fill, onPaper: t.fields.length - fill };
}

adminRouter.get('/overview', async (_req, res) => {
  const kiosk = loadKioskConfig();
  res.json({
    config: kiosk,
    templates: listTemplates().map((t) => ({ ...summarize(t), enabled: kiosk.enabledForms.length === 0 || kiosk.enabledForms.includes(t.id) })),
    drafts: listDrafts().map((d) => ({
      id: d.id,
      status: d.status,
      error: d.error,
      fileName: d.fileName,
      editing: d.editing,
      title: d.template?.title,
      flags: d.flags.length,
      fields: d.template?.fields.length ?? 0,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
    })),
    hardware: await hardwareStatus(kiosk.hardwareMode),
    models: { live: config.liveModel, vision: config.visionModel, admin: config.adminModel },
  });
});

adminRouter.put('/config', express.json(), (req, res) => {
  const body = req.body as Partial<KioskConfig>;
  const current = loadKioskConfig();
  const languages = Array.isArray(body.languages) ? body.languages.filter(isLanguageCode) : current.languages;
  if (languages.length === 0) return fail(res, 400, 'Turn on at least one language.');
  const known = new Set(listTemplates().map((t) => t.id));
  const next: KioskConfig = {
    branchName: typeof body.branchName === 'string' ? body.branchName.trim().slice(0, 80) : current.branchName,
    city: typeof body.city === 'string' ? body.city.trim().slice(0, 60) : current.city,
    region: typeof body.region === 'string' ? body.region.trim().slice(0, 60) : current.region,
    languages,
    defaultLanguage: isLanguageCode(body.defaultLanguage) && languages.includes(body.defaultLanguage) ? body.defaultLanguage : languages[0]!,
    enabledForms: Array.isArray(body.enabledForms) ? body.enabledForms.filter((id) => typeof id === 'string' && known.has(id)) : current.enabledForms,
    hardwareMode: body.hardwareMode === 'real' ? 'real' : body.hardwareMode === 'sim' ? 'sim' : current.hardwareMode,
  };
  saveKioskConfig(next);
  res.json(next);
});

// ---------- Upload → Gemini → draft ----------

async function runExtraction(draft: Draft) {
  const pdf = readDraftPdf(draft.id);
  try {
    const geometry = await pageGeometry(pdf, draft.page);
    const id = draft.template?.id ?? slug(draft.fileName);
    const out = await extractTemplate(pdf, geometry, id);
    saveDraft({ ...draft, status: 'ready', error: undefined, candidates: geometry.candidates, pageSize: { width: geometry.width, height: geometry.height }, template: out.template, flags: out.flags, model: out.model });
  } catch (err) {
    const message = err instanceof MissingApiKeyError ? err.message : err instanceof Error ? err.message : String(err);
    console.error('[admin] form extraction failed:', message);
    saveDraft({ ...draft, status: 'error', error: message });
  }
}

adminRouter.post(
  '/forms/upload',
  rateLimit({ limit: 10, windowMs: 60_000 }),
  express.raw({ type: 'application/pdf', limit: '15mb' }),
  async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.subarray(0, 5).toString() !== '%PDF-') return fail(res, 400, 'Upload a PDF file.');
    const pdf = new Uint8Array(req.body);
    let pages: number;
    try {
      pages = await pageCount(pdf);
    } catch {
      return fail(res, 400, 'That PDF could not be opened.');
    }
    const page = Math.min(Math.max(1, Number(req.query.page) || 1), pages) - 1;
    const fileName = String(req.query.name ?? 'form.pdf').slice(0, 120);
    const now = new Date().toISOString();
    const draft: Draft = { id: newDraftId(), status: 'extracting', fileName, pageCount: pages, page, createdAt: now, updatedAt: now, candidates: [], pageSize: { width: 0, height: 0 }, flags: [] };
    saveDraftPdf(draft.id, pdf);
    saveDraft(draft);
    void runExtraction(draft);
    res.status(202).json({ id: draft.id, pageCount: pages });
  },
);

adminRouter.get('/drafts/:id', (req, res) => {
  const draft = getDraft(req.params.id);
  if (!draft) return fail(res, 404, 'No such draft.');
  res.json(draft);
});

adminRouter.get('/drafts/:id/pdf', (req, res) => {
  const draft = getDraft(req.params.id);
  if (!draft) return fail(res, 404, 'No such draft.');
  res.setHeader('Content-Type', 'application/pdf');
  res.send(Buffer.from(readDraftPdf(draft.id)));
});

adminRouter.post('/drafts/:id/reextract', (req, res) => {
  const draft = getDraft(req.params.id);
  if (!draft) return fail(res, 404, 'No such draft.');
  const next: Draft = { ...draft, status: 'extracting', error: undefined };
  saveDraft(next);
  void runExtraction(next);
  res.status(202).json({ ok: true });
});

/** Save the admin's edits. Body: { template, dismiss?: fieldIds whose review flags were checked }. */
adminRouter.put('/drafts/:id', express.json({ limit: '1mb' }), (req, res) => {
  const draft = getDraft(req.params.id);
  if (!draft) return fail(res, 404, 'No such draft.');
  const template = req.body?.template as FormTemplate | undefined;
  if (!template || !Array.isArray(template.fields)) return fail(res, 400, 'Missing template.');
  const dismiss = new Set<string>(Array.isArray(req.body?.dismiss) ? req.body.dismiss : []);
  const structural = checkTemplate(template);
  const structuralKeys = new Set(structural.map((f) => `${f.fieldId}|${f.reason}`));
  const known = new Set(template.fields.map((f) => f.id));
  // Keep Gemini's "please check" flags until the admin marks them checked; structural ones are recomputed.
  const review = draft.flags.filter((f) => known.has(f.fieldId) && !dismiss.has(f.fieldId) && !structuralKeys.has(`${f.fieldId}|${f.reason}`) && !/^No place|^No question|condition|tick box|Two fields|at least one option/.test(f.reason));
  const next: Draft = { ...draft, template, flags: [...review, ...structural] };
  saveDraft(next);
  res.json(next);
});

adminRouter.delete('/drafts/:id', (req, res) => {
  deleteDraft(req.params.id);
  res.json({ ok: true });
});

// ---------- Test print with sample values ----------

function sampleValue(f: TemplateField): string | undefined {
  if (f.source === 'paper') return undefined;
  if (f.type === 'choice') return f.multi ? f.options?.slice(0, 2).map((o) => o.value).join(',') : f.options?.[0]?.value;
  if (f.type === 'date') return f.auto === 'today' ? todayIST() : '12-03-1959';
  if (f.type === 'email') return 'KAMLA.DEVI@GMAIL.COM';
  const capacity = f.boxes?.reduce((n, b) => n + (b.cells ?? 0), 0) || 24;
  if (f.type === 'digits') {
    if (f.id.includes('aadhaar')) return '499118665246';
    if (f.id.includes('mobile')) return '9876543210';
    if (f.id.includes('pin')) return '141002';
    return '1234567890123456'.slice(0, f.validate?.length ?? capacity);
  }
  return f.label.toUpperCase().replace(/[^A-Z0-9 ./-]/g, '').replace(/\s+/g, ' ').trim().slice(0, capacity);
}

/** Every applicable field filled with a sample, so the admin can check positions on paper. */
async function samplePdf(template: FormTemplate, pdf: Uint8Array) {
  const values: Record<string, string> = {};
  for (const f of template.fields) {
    const v = sampleValue(f);
    if (v) values[f.id] = v;
  }
  return fillPdf({ ...template, fields: template.fields.map((f) => ({ ...f, when: undefined })) }, values, pdf);
}

adminRouter.post('/drafts/:id/sample', express.json({ limit: '1mb' }), async (req, res) => {
  const draft = getDraft(req.params.id);
  const template = (req.body?.template as FormTemplate | undefined) ?? draft?.template;
  if (!draft || !template) return fail(res, 404, 'No such draft.');
  res.setHeader('Content-Type', 'application/pdf');
  res.send(Buffer.from(await samplePdf(template, readDraftPdf(draft.id))));
});

// ---------- Publish, and edit published forms ----------

adminRouter.post('/drafts/:id/approve', express.json(), (req, res) => {
  const draft = getDraft(req.params.id);
  if (!draft?.template) return fail(res, 404, 'No such draft.');
  if (draft.flags.length > 0) return fail(res, 409, `${draft.flags.length} field(s) still need review.`);
  const id = slug(draft.template.id);
  const template: FormTemplate = { ...draft.template, id, pdfPath: `forms/${id}.pdf` };
  writeFileSync(path.join(repoRoot, 'server/data', template.pdfPath), readDraftPdf(draft.id));
  saveTemplate(template);
  const kiosk = loadKioskConfig();
  if (kiosk.enabledForms.length > 0 && !kiosk.enabledForms.includes(id)) saveKioskConfig({ ...kiosk, enabledForms: [...kiosk.enabledForms, id] });
  deleteDraft(draft.id);
  console.log(`[admin] published form "${template.title}" (${id})`);
  res.json({ ok: true, id });
});

adminRouter.post('/templates/:id/edit', async (req, res) => {
  const template = getTemplate(req.params.id);
  if (!template) return fail(res, 404, 'No such form.');
  const pdfPath = templatePdfPath(template);
  if (!existsSync(pdfPath)) return fail(res, 404, 'The blank PDF for this form is missing.');
  const id = newDraftId();
  const pdf = new Uint8Array(readFileSync(pdfPath));
  saveDraftPdf(id, pdf);
  const geometry = await pageGeometry(pdf, template.pdfPage);
  const now = new Date().toISOString();
  const draft: Draft = {
    id,
    status: 'ready',
    fileName: path.basename(template.pdfPath),
    pageCount: await pageCount(pdf),
    page: template.pdfPage,
    editing: template.id,
    createdAt: now,
    updatedAt: now,
    candidates: geometry.candidates,
    pageSize: { width: geometry.width, height: geometry.height },
    template,
    flags: checkTemplate(template),
  };
  saveDraft(draft);
  res.json({ id });
});

adminRouter.get('/templates/:id/pdf', (req, res) => {
  const template = getTemplate(req.params.id);
  if (!template || !existsSync(templatePdfPath(template))) return fail(res, 404, 'No such form.');
  res.setHeader('Content-Type', 'application/pdf');
  res.sendFile(templatePdfPath(template));
});
