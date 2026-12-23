import mongoose from "mongoose";
import type { NextFunction, Request, Response } from "express";

import { isProduction } from "../config/env.js";
import { ApiError } from "../utils/api-error.js";
import { asyncHandler } from "../utils/async-handler.js";

interface RateBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateBucket>();
const RATE_LIMIT_COLLECTION = "ratelimits";
let indexReady = false;

function prune(now: number): void {
  for (const [key, bucket] of buckets) {
    if (now >= bucket.resetAt) buckets.delete(key);
  }
}

function consumeMemory(
  key: string,
  max: number,
  windowMs: number
): { allowed: boolean; retryAfter: number } {
  const now = Date.now();
  if (buckets.size > 2000) prune(now);

  const bucket = buckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfter: 0 };
  }

  if (bucket.count >= max) {
    return {
      allowed: false,
      retryAfter: Math.ceil((bucket.resetAt - now) / 1000),
    };
  }

  bucket.count += 1;
  return { allowed: true, retryAfter: 0 };
}

/**
 * Production runs on Render, potentially with multiple instances. A MongoDB
 * TTL-collection counter shares rate-limit state across processes; in-memory
 * buckets remain the fallback if MongoDB is temporarily unavailable.
 */
async function consumeShared(
  key: string,
  max: number,
  windowMs: number
): Promise<{ allowed: boolean; retryAfter: number }> {
  const db = mongoose.connection.db;
  if (!db) return consumeMemory(key, max, windowMs);

  const collection = db.collection(RATE_LIMIT_COLLECTION);
  if (!indexReady) {
    await collection.createIndex({ resetAt: 1 }, { expireAfterSeconds: 0 });
    indexReady = true;
  }

  const now = new Date();
  const resetAt = new Date(now.getTime() + windowMs);
  const doc = await collection.findOneAndUpdate(
    { key, resetAt: { $gt: now } },
    { $inc: { count: 1 }, $setOnInsert: { resetAt } },
    { returnDocument: "after", upsert: true }
  );
  if (!doc) return { allowed: true, retryAfter: 0 };
  return {
    allowed: doc.count <= max,
    retryAfter: Math.max(1, Math.ceil((doc.resetAt.getTime() - now.getTime()) / 1000)),
  };
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  label: string;
}

export function rateLimit(options: RateLimitOptions) {
  return asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
    const key = `${options.label}:${ip}`;

    let result: { allowed: boolean; retryAfter: number };
    if (isProduction && mongoose.connection.readyState === 1) {
      try {
        result = await consumeShared(key, options.max, options.windowMs);
      } catch {
        result = consumeMemory(key, options.max, options.windowMs);
      }
    } else {
      result = consumeMemory(key, options.max, options.windowMs);
    }

    if (!result.allowed) {
      res.setHeader("Retry-After", String(result.retryAfter));
      throw ApiError.tooManyRequests("Too many requests. Please try again later.");
    }
    next();
  });
}

export const rateLimits = {
  auth: rateLimit({ windowMs: 15 * 60 * 1000, max: 100, label: "auth" }),
  chat: rateLimit({ windowMs: 60 * 1000, max: 20, label: "chat" }),
  checkout: rateLimit({ windowMs: 60 * 1000, max: 30, label: "checkout" }),
  verify: rateLimit({ windowMs: 60 * 1000, max: 20, label: "verify" }),
  contact: rateLimit({ windowMs: 60 * 60 * 1000, max: 10, label: "contact" }),
  upload: rateLimit({ windowMs: 60 * 1000, max: 20, label: "upload" }),
  // Registration avatar upload happens before login; keep anonymous quota tight.
  publicUpload: rateLimit({ windowMs: 60 * 1000, max: 3, label: "public-upload" }),
};
