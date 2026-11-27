import type { Request, RequestHandler } from 'express';

/**
 * Small fixed-window limiter so a public URL can't burn through the Gemini quota.
 * Keyed by req.ip by default (index.ts sets `trust proxy` on Cloud Run so that is the caller).
 */
export function rateLimit({
  limit,
  windowMs,
  key: keyOf = (req) => req.ip ?? 'unknown',
}: {
  limit: number;
  windowMs: number;
  key?: (req: Request) => string;
}): RequestHandler {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return (req, res, next) => {
    const now = Date.now();
    const key = keyOf(req);
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (hits.size > 10_000) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    }
    if (entry.count > limit) {
      res.setHeader('Retry-After', Math.ceil((entry.resetAt - now) / 1000));
      res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
      return;
    }
    next();
  };
}
