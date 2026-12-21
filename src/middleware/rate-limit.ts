import type { NextFunction, Request, Response } from "express";

import { ApiError } from "../utils/api-error.js";

interface RateBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateBucket>();

/** Keep the in-memory store from growing without bound on high-cardinality IPs. */
function prune(now: number): void {
  if (buckets.size < 2000) return;
  for (const [key, bucket] of buckets) {
    if (now >= bucket.resetAt) buckets.delete(key);
  }
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  label: string;
}

/** Simple fixed-window limiter; no new dependency and no persistence required. */
export function rateLimit(options: RateLimitOptions) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
    const key = `${options.label}:${ip}`;

    const bucket = buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      prune(now);
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (bucket.count >= options.max) {
      res.setHeader("Retry-After", String(Math.ceil((bucket.resetAt - now) / 1000)));
      next(ApiError.tooManyRequests("Too many requests. Please try again later."));
      return;
    }

    bucket.count += 1;
    next();
  };
}

export const rateLimits = {
  auth: rateLimit({ windowMs: 15 * 60 * 1000, max: 100, label: "auth" }),
  chat: rateLimit({ windowMs: 60 * 1000, max: 20, label: "chat" }),
  checkout: rateLimit({ windowMs: 60 * 1000, max: 30, label: "checkout" }),
  verify: rateLimit({ windowMs: 60 * 1000, max: 20, label: "verify" }),
  contact: rateLimit({ windowMs: 60 * 60 * 1000, max: 10, label: "contact" }),
};
