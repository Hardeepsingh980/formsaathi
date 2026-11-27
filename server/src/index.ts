import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type Response } from 'express';
import { adminRouter } from './admin/routes.ts';
import { config, loadKioskConfig, repoRoot } from './config.ts';
import { buildLiveSession } from './liveConfig.ts';
import { MissingApiKeyError, mintLiveToken } from './liveToken.ts';
import { fillPdf } from './pdfFill.ts';
import { rateLimit } from './rateLimit.ts';
import { enabledTemplates, getTemplate } from './templates.ts';
import { validateField } from './validation.ts';
import { scanIdCard } from './vision.ts';

const app = express();
app.disable('x-powered-by');
// On Cloud Run one Google proxy sits in front, so req.ip (used by the rate limits) is the caller.
if (process.env.K_SERVICE) app.set('trust proxy', 1);
// Small bodies for kiosk routes; admin routes parse their own (templates can be large).
const kioskJson = express.json({ limit: '64kb' });
app.use((req, res, next) => (req.path.startsWith('/api/admin') ? next() : kioskJson(req, res, next)));

// Visitor data passes through these routes. Never log request bodies or values.
function noStore(res: Response) {
  res.setHeader('Cache-Control', 'no-store');
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, liveModel: config.liveModel, visionModel: config.visionModel, hasApiKey: Boolean(config.geminiApiKey) });
});

app.get('/api/kiosk-config', (_req, res) => {
  // voiceReady: false makes the welcome screen say the key is missing and offer the sample tour.
  res.json({ ...loadKioskConfig(), voiceReady: Boolean(config.geminiApiKey) });
});

/** Enabled form templates, full detail (the kiosk renders previews and read-back from them). */
app.get('/api/templates', (_req, res) => {
  res.json(enabledTemplates(loadKioskConfig().enabledForms));
});

/**
 * Returns everything the browser needs to open a Live session directly with Gemini.
 * GEMINI_API_KEY never leaves this server.
 */
// Per caller, plus a cap across everyone so a public link can't run up the Gemini bill.
const liveTokenLimits = [
  rateLimit({ limit: 30, windowMs: 60_000 }),
  rateLimit({ limit: 300, windowMs: 3_600_000, key: () => 'everyone' }),
];

app.post('/api/live-token', ...liveTokenLimits, async (_req, res) => {
  const kiosk = loadKioskConfig();
  try {
    const session = buildLiveSession(kiosk, enabledTemplates(kiosk.enabledForms));
    const { token, expireTime } = await mintLiveToken(session.config);
    noStore(res);
    res.json({
      token,
      expireTime,
      model: config.liveModel,
      apiVersion: config.liveApiVersion,
      config: session.config,
      openingPrompt: session.openingPrompt,
    });
  } catch (err) {
    if (err instanceof MissingApiKeyError) {
      res.status(503).json({ error: err.message });
      return;
    }
    console.error('[live-token] failed to mint token:', err instanceof Error ? err.message : err);
    res.status(502).json({ error: 'Could not start a voice session with Gemini. Check the server log.' });
  }
});

/** Body: { templateId, fieldId, value }. Returns { ok, value } or { ok: false, code, reason }. */
app.post('/api/fields/validate', rateLimit({ limit: 300, windowMs: 60_000 }), async (req, res) => {
  const { templateId, fieldId, value } = req.body ?? {};
  const template = typeof templateId === 'string' ? getTemplate(templateId) : undefined;
  noStore(res);
  if (!template || typeof fieldId !== 'string') {
    res.status(400).json({ ok: false, code: 'bad_request', reason: 'Unknown form or field.' });
    return;
  }
  res.json(await validateField(template, fieldId, value));
});

/** Raw image body (image/jpeg or image/png). The image is read once by Gemini and never stored. */
app.post(
  '/api/scan',
  rateLimit({ limit: 20, windowMs: 60_000 }),
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '8mb' }),
  async (req, res) => {
    noStore(res);
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ error: 'Send the card image as the request body (image/jpeg or image/png).' });
      return;
    }
    try {
      res.json(await scanIdCard(req.body, req.headers['content-type'] ?? 'image/jpeg'));
    } catch (err) {
      if (err instanceof MissingApiKeyError) {
        res.status(503).json({ error: err.message });
        return;
      }
      console.error('[scan] vision request failed:', err instanceof Error ? err.message : err);
      res.status(502).json({ error: 'The card could not be read right now.' });
    }
  },
);

/** Body: { values: { fieldId: value } }. Returns the filled form as application/pdf. */
app.post('/api/forms/:id/pdf', rateLimit({ limit: 30, windowMs: 60_000 }), async (req, res) => {
  const template = getTemplate(String(req.params.id));
  const values = req.body?.values;
  if (!template || !values || typeof values !== 'object') {
    res.status(400).json({ error: 'Unknown form or missing values.' });
    return;
  }
  try {
    const pdf = await fillPdf(template, values as Record<string, string>);
    noStore(res);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${template.id}.pdf"`);
    res.send(Buffer.from(pdf));
  } catch (err) {
    console.error('[pdf] fill failed:', err instanceof Error ? err.message : err);
    res.status(500).json({ error: 'Could not prepare the form for printing.' });
  }
});

/** Staff alert. Simulated for now: logs a line (no visitor details) for whoever watches the server. */
app.post('/api/staff-call', rateLimit({ limit: 10, windowMs: 60_000 }), (_req, res) => {
  const kiosk = loadKioskConfig();
  console.log(`[staff] Help requested at the kiosk, ${kiosk.branchName} (${new Date().toLocaleTimeString('en-IN')})`);
  res.json({ ok: true });
});

app.use('/api/admin', adminRouter);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Production: serve the built apps (`npm run build`). In dev, Vite serves them on :5173 and :5174.
const adminDist = path.join(repoRoot, 'apps/admin/dist');
if (existsSync(adminDist)) {
  app.use('/admin', express.static(adminDist));
  app.get('/admin/{*path}', (_req, res) => {
    res.sendFile(path.join(adminDist, 'index.html'));
  });
}
const kioskDist = path.join(repoRoot, 'apps/kiosk/dist');
if (existsSync(kioskDist)) {
  app.use(express.static(kioskDist));
  app.get('/{*path}', (_req, res) => {
    res.sendFile(path.join(kioskDist, 'index.html'));
  });
}

app.listen(config.port, () => {
  console.log(`FormSaathi server on http://localhost:${config.port}`);
  console.log(`Live model: ${config.liveModel} (API ${config.liveApiVersion}) · Vision model: ${config.visionModel}`);
  if (!config.geminiApiKey) console.warn('GEMINI_API_KEY is not set. Voice and scanning will return 503.');
});
