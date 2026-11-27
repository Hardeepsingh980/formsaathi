import type { FormTemplate } from '../../kiosk/src/form/types.ts';

export type { Box, ChoiceOption, FormTemplate, TemplateField } from '../../kiosk/src/form/types.ts';

export type LanguageCode = 'pa' | 'hi' | 'en';

export interface KioskConfig {
  branchName: string;
  city: string;
  region: string;
  languages: LanguageCode[];
  defaultLanguage: LanguageCode;
  enabledForms: string[];
  hardwareMode: 'sim' | 'real';
}

export interface Flag {
  fieldId: string;
  reason: string;
}

export interface Candidate {
  id: string;
  kind: 'checkbox' | 'cells' | 'box' | 'value_area';
  x: number;
  y: number;
  w: number;
  h: number;
  cells?: number;
  near: string;
}

export interface Draft {
  id: string;
  status: 'extracting' | 'ready' | 'error';
  error?: string;
  fileName: string;
  pageCount: number;
  page: number;
  editing?: string;
  createdAt: string;
  updatedAt: string;
  model?: string;
  candidates: Candidate[];
  pageSize: { width: number; height: number };
  template?: FormTemplate & { pdfPath?: string; pdfPage?: number; pageSize?: { width: number; height: number } };
  flags: Flag[];
}

export interface Overview {
  config: KioskConfig;
  templates: { id: string; title: string; shortTitle: string; summary: string; fields: number; kioskFills: number; onPaper: number; enabled: boolean }[];
  drafts: { id: string; status: Draft['status']; error?: string; fileName: string; editing?: string; title?: string; flags: number; fields: number; createdAt: string; updatedAt: string }[];
  hardware: { mode: 'sim' | 'real'; scanner: string; printer: string; note: string };
  models: { live: string; vision: string; admin: string };
}

const TOKEN_KEY = 'formsaathi-admin-token';

export function getToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // private mode: stay signed in for this page only
  }
}

let onUnauthorized: () => void = () => undefined;
export function whenSignedOut(fn: () => void) {
  onUnauthorized = fn;
}

async function call<T>(path: string, init: RequestInit = {}, as: 'json' | 'blob' = 'json'): Promise<T> {
  const headers = new Headers(init.headers);
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(`/api/admin${path}`, { ...init, headers });
  if (res.status === 401 && path !== '/login') {
    setToken(null);
    onUnauthorized();
  }
  if (!res.ok) {
    let message = `Server returned ${res.status}`;
    try {
      message = ((await res.json()) as { error?: string }).error ?? message;
    } catch {
      // not JSON
    }
    throw new Error(message);
  }
  return (as === 'blob' ? res.blob() : res.json()) as Promise<T>;
}

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const api = {
  login: (pin: string) => call<{ token: string }>('/login', json('POST', { pin })),
  logout: () => call<{ ok: true }>('/logout', { method: 'POST' }),
  overview: () => call<Overview>('/overview'),
  saveConfig: (config: KioskConfig) => call<KioskConfig>('/config', json('PUT', config)),
  upload: (file: File, page: number) =>
    call<{ id: string; pageCount: number }>(`/forms/upload?name=${encodeURIComponent(file.name)}&page=${page}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/pdf' },
      body: file,
    }),
  draft: (id: string) => call<Draft>(`/drafts/${id}`),
  draftPdf: (id: string) => call<Blob>(`/drafts/${id}/pdf`, {}, 'blob'),
  saveDraft: (id: string, template: FormTemplate, dismiss: string[] = []) => call<Draft>(`/drafts/${id}`, json('PUT', { template, dismiss })),
  sample: (id: string, template: FormTemplate) => call<Blob>(`/drafts/${id}/sample`, json('POST', { template }), 'blob'),
  approve: (id: string) => call<{ ok: true; id: string }>(`/drafts/${id}/approve`, { method: 'POST' }),
  reextract: (id: string) => call<{ ok: true }>(`/drafts/${id}/reextract`, { method: 'POST' }),
  deleteDraft: (id: string) => call<{ ok: true }>(`/drafts/${id}`, { method: 'DELETE' }),
  editTemplate: (id: string) => call<{ id: string }>(`/templates/${id}/edit`, { method: 'POST' }),
  templatePdf: (id: string) => call<Blob>(`/templates/${id}/pdf`, {}, 'blob'),
};
