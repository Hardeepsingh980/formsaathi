import type { LiveConnectConfig } from '@google/genai';
import type { FormTemplate, ScanResult, ValidationResult } from './form/types.ts';
import type { LanguageCode } from './languages.ts';

export interface KioskConfig {
  branchName: string;
  city: string;
  region: string;
  languages: LanguageCode[];
  defaultLanguage: LanguageCode;
  enabledForms: string[];
  hardwareMode: 'sim' | 'real';
  /** False when the server has no GEMINI_API_KEY: voice, scan and form reading are off. */
  voiceReady?: boolean;
}

export const fallbackKioskConfig: KioskConfig = {
  branchName: 'Model Town Branch',
  city: 'Ludhiana',
  region: 'Punjab',
  languages: ['pa', 'hi', 'en'],
  defaultLanguage: 'pa',
  enabledForms: [],
  hardwareMode: 'sim',
};

export interface LiveTokenResponse {
  token: string;
  expireTime: string;
  model: string;
  apiVersion: string;
  config: LiveConnectConfig;
  openingPrompt: string;
}

/** Base URL for the API. Empty in the browser (same origin / Vite proxy); set by Node test scripts. */
let apiBase = '';
export function setApiBase(base: string) {
  apiBase = base.replace(/\/$/, '');
}

async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    if (body.error) return body.error;
  } catch {
    // not JSON
  }
  return `Server returned ${res.status}`;
}

async function getJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiBase + path, init);
  if (!res.ok) throw new Error(await readError(res));
  return (await res.json()) as T;
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const fetchKioskConfig = () => getJson<KioskConfig>('/api/kiosk-config');
export const fetchTemplates = () => getJson<FormTemplate[]>('/api/templates');
export const fetchLiveToken = () => getJson<LiveTokenResponse>('/api/live-token', json({}));

export const validateField = (templateId: string, fieldId: string, value: string) =>
  getJson<ValidationResult>('/api/fields/validate', json({ templateId, fieldId, value }));

export async function scanCard(image: Blob): Promise<ScanResult> {
  return getJson<ScanResult>('/api/scan', {
    method: 'POST',
    headers: { 'Content-Type': image.type || 'image/jpeg' },
    body: image,
  });
}

export async function fetchFilledPdf(templateId: string, values: Record<string, string>): Promise<Blob> {
  const res = await fetch(`${apiBase}/api/forms/${encodeURIComponent(templateId)}/pdf`, json({ values }));
  if (!res.ok) throw new Error(await readError(res));
  return res.blob();
}

export async function notifyStaff(): Promise<void> {
  await fetch(`${apiBase}/api/staff-call`, { method: 'POST' });
}
