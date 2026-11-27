import { GoogleGenAI, type LiveConnectConfig } from '@google/genai';
import { config } from './config.ts';

export class MissingApiKeyError extends Error {
  constructor() {
    super('GEMINI_API_KEY is not set. Add it to .env at the repo root (or the container environment) and restart.');
  }
}

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (!config.geminiApiKey) throw new MissingApiKeyError();
  client ??= new GoogleGenAI({
    apiKey: config.geminiApiKey,
    httpOptions: { apiVersion: config.liveApiVersion },
  });
  return client;
}

export interface LiveToken {
  token: string;
  expireTime: string;
}

/**
 * Mints a single-use ephemeral token for one kiosk conversation.
 * The token is locked to our model and session config, so a leaked token
 * cannot be used for anything except this kiosk's voice session.
 */
export async function mintLiveToken(liveConfig: LiveConnectConfig): Promise<LiveToken> {
  const now = Date.now();
  const expireTime = new Date(now + 30 * 60_000).toISOString(); // messages rejected after this
  const newSessionExpireTime = new Date(now + 60_000).toISOString(); // must connect within 1 min

  const token = await getClient().authTokens.create({
    config: {
      uses: 1,
      expireTime,
      newSessionExpireTime,
      liveConnectConstraints: { model: config.liveModel, config: liveConfig },
      // Lock exactly the fields we set (prompt, tools, captions...). Fields we don't set, such as
      // sessionResumption, stay open so the kiosk can pass a resumption handle when it reconnects.
      lockAdditionalFields: [],
      httpOptions: { apiVersion: config.liveApiVersion },
    },
  });
  if (!token.name) throw new Error('Gemini returned an auth token without a name.');
  return { token: token.name, expireTime };
}
