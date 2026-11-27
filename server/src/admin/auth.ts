import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { config } from '../config.ts';

// Admin sessions live in memory: restarting the server signs everyone out, which is fine for a kiosk.
const sessions = new Map<string, number>(); // token → expiry
const SESSION_MS = 8 * 60 * 60_000;

export function pinMatches(pin: unknown): boolean {
  if (!config.adminPin || typeof pin !== 'string') return false;
  const a = Buffer.from(pin);
  const b = Buffer.from(config.adminPin);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createSession(): string {
  const token = randomBytes(24).toString('base64url');
  sessions.set(token, Date.now() + SESSION_MS);
  return token;
}

export function endSession(token: string | undefined) {
  if (token) sessions.delete(token);
}

export function tokenOf(header: string | undefined): string | undefined {
  return header?.startsWith('Bearer ') ? header.slice(7) : undefined;
}

export const requireAdmin: RequestHandler = (req, res, next) => {
  const token = tokenOf(req.headers.authorization);
  const expiry = token ? sessions.get(token) : undefined;
  if (!token || !expiry || expiry < Date.now()) {
    if (token) sessions.delete(token);
    res.status(401).json({ error: 'Please sign in with the admin PIN.' });
    return;
  }
  next();
};
