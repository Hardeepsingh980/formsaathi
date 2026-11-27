import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const repoRoot = path.resolve(import.meta.dirname, '../..');

// Local dev reads the repo-root .env. On Cloud Run the variables come from the service config.
const envFile = path.join(repoRoot, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

export const config = {
  port: Number(process.env.PORT) || 8080,
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() ?? '',
  liveModel: process.env.GEMINI_LIVE_MODEL?.trim() || 'gemini-3.8-live',
  liveApiVersion: process.env.GEMINI_LIVE_API_VERSION?.trim() || 'v1beta',
  /** Prebuilt Gemini voice; Sulafat is a warm female voice to match the persona. */
  liveVoice: process.env.GEMINI_LIVE_VOICE?.trim() || 'Sulafat',
  visionModel: process.env.GEMINI_VISION_MODEL?.trim() || 'gemini-3.8-flash',
  /** Reads uploaded blank forms in the admin app (one-off, so it can think longer). */
  adminModel: process.env.GEMINI_ADMIN_MODEL?.trim() || process.env.GEMINI_VISION_MODEL?.trim() || 'gemini-3.8-flash',
  adminPin: process.env.ADMIN_PIN?.trim() || '',
  hardwareMode: process.env.HARDWARE_MODE === 'real' ? 'real' : 'sim',
} as const;

export type LanguageCode = 'pa' | 'hi' | 'en';

export const LANGUAGES: Record<LanguageCode, { english: string; native: string }> = {
  pa: { english: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  hi: { english: 'Hindi', native: 'हिन्दी' },
  en: { english: 'English', native: 'English' },
};

export function isLanguageCode(value: unknown): value is LanguageCode {
  return typeof value === 'string' && value in LANGUAGES;
}

export interface KioskConfig {
  branchName: string;
  city: string;
  region: string;
  languages: LanguageCode[];
  defaultLanguage: LanguageCode;
  /** Template ids shown at this kiosk. Empty = all templates. */
  enabledForms: string[];
  /** Set by admin; falls back to HARDWARE_MODE from the environment. */
  hardwareMode: 'sim' | 'real';
}

const kioskConfigFile = () => path.join(repoRoot, 'server/data/kiosk-config.json');

export function saveKioskConfig(next: KioskConfig) {
  writeFileSync(kioskConfigFile(), JSON.stringify(next, null, 2) + '\n');
}

// Set by admin later (step 6). Read on each call so edits apply without a restart.
export function loadKioskConfig(): KioskConfig {
  const raw = JSON.parse(readFileSync(kioskConfigFile(), 'utf8')) as Partial<KioskConfig>;
  const languages = (raw.languages ?? []).filter(isLanguageCode);
  const enabled = languages.length > 0 ? languages : (['hi', 'en'] as LanguageCode[]);
  const defaultLanguage =
    raw.defaultLanguage && enabled.includes(raw.defaultLanguage) ? raw.defaultLanguage : enabled[0]!;
  return {
    branchName: raw.branchName ?? 'Branch',
    city: raw.city ?? '',
    region: raw.region ?? '',
    languages: enabled,
    defaultLanguage,
    enabledForms: Array.isArray(raw.enabledForms) ? raw.enabledForms.filter((f) => typeof f === 'string') : [],
    hardwareMode: raw.hardwareMode === 'real' || raw.hardwareMode === 'sim' ? raw.hardwareMode : config.hardwareMode,
  };
}
