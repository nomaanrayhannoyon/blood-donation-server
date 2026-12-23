import mongoose from "mongoose";

import { logger } from "../utils/logger.js";
import { env } from "./env.js";

const MAX_ATTEMPTS = 5;
const RETRY_DELAY_MS = 2_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Connects with bounded retries and NEVER terminates the process. The HTTP
 * server must stay up so clients receive a clear 503 (instead of a generic
 * "Network request failed") while MongoDB is temporarily unreachable.
 */
export async function connectDatabase(): Promise<void> {
  mongoose.set("strictQuery", true);

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      await mongoose.connect(env.MONGODB_URI, {
        serverSelectionTimeoutMS: 10_000,
        connectTimeoutMS: 10_000,
        socketTimeoutMS: 30_000,
        retryWrites: true,
        maxPoolSize: 10,
      });
      logger.info("MongoDB connection established");
      return;
    } catch (error) {
      logger.error(`MongoDB connection attempt ${attempt}/${MAX_ATTEMPTS} failed`, error);
      if (attempt < MAX_ATTEMPTS) await sleep(RETRY_DELAY_MS);
    }
  }

  logger.error(
    "MongoDB unavailable after retries; API will keep serving 503 until the database recovers"
  );
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
  logger.info("MongoDB connection closed");
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}
