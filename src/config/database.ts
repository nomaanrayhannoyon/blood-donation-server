import mongoose from "mongoose";

import { logger } from "../utils/logger.js";
import { env } from "./env.js";

const MAX_ATTEMPTS = 5;
const RETRY_DELAY_MS = 2_000;

// Cache the mongoose connection across Vercel serverless invocations.
// Vercel cold starts create fresh processes, so we use a global to persist
// the connection object and avoid reconnecting on every function invocation.
let mongoPromise: Promise<mongoose.Mongoose> | null = null;
export let lastConnectionError: Error | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Connects to MongoDB with bounded retries and caches the connection
 * across Vercel serverless invocations using a global promise.
 * Only attempts to connect if not already connected.
 */
export async function connectDatabase(): Promise<void> {
  // Return cached connection if it exists and is still valid
  if (mongoPromise) {
    try {
      // Validate the connection is still alive by checking readyState.
      // If readyState is 1, the connection is valid.
      if (mongoose.connection.readyState === 1) {
        logger.info("Using cached MongoDB connection");
        return;
      } else {
        // Connection is stale; clear it and create a new one
        logger.warn("Cached MongoDB connection is stale, reconnecting...");
        mongoPromise = null;
      }
    } catch {
      // Connection is stale; fall through to create a new one below
      logger.warn("Cached MongoDB connection check failed, reconnecting...");
      mongoPromise = null;
    }
  }

  mongoose.set("strictQuery", true);

  // Capture error for diagnostics (no credentials) outside the async scope
  // (error is caught and stored in lastConnectionError directly in the catch block below)
  let caughtError: unknown = null;

  mongoPromise = (async function attemptConnect(): Promise<mongoose.Mongoose> {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      try {
        const connection = await mongoose.connect(env.MONGODB_URI, {
          serverSelectionTimeoutMS: 10_000,
          connectTimeoutMS: 10_000,
          socketTimeoutMS: 30_000,
          retryWrites: true,
          maxPoolSize: 10,
        });
        logger.info("MongoDB connection established");
        return connection;
      } catch (error) {
        logger.error(`MongoDB connection attempt ${attempt}/${MAX_ATTEMPTS} failed`, error);
        caughtError = error;
        if (attempt < MAX_ATTEMPTS) await sleep(RETRY_DELAY_MS);
        // If this is the last attempt, re-throw to allow graceful degradation
        if (attempt === MAX_ATTEMPTS) {
          throw new Error("MongoDB unavailable after retries");
        }
      }
    }
    throw new Error("MongoDB unavailable after retries");
  })();

  try {
    await mongoPromise;
  } catch (error) {
    // Capture sanitized error for diagnostics (no credentials)
    // Store the raw error for lastConnectionError; app.ts will sanitize it
    lastConnectionError = caughtError instanceof Error ? caughtError : new Error(String(caughtError));
    logger.error("MongoDB connection failed", lastConnectionError);
    // Clear the promise so future calls can retry
    mongoPromise = null;
    throw error;
  }
}

/**
 * Disconnects from MongoDB and clears the cached promise.
 * Useful for test teardown or explicit shutdown.
 */
export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 0) {
    logger.info("MongoDB already disconnected");
    mongoPromise = null;
    return;
  }

  await mongoose.disconnect();
  mongoPromise = null;
  logger.info("MongoDB connection closed");
}

/**
 * Checks if MongoDB is currently connected.
 * Returns true if the readyState is 1 (connected), false otherwise.
 */
export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}