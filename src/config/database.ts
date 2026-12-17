import mongoose from "mongoose";

import { logger } from "../utils/logger.js";
import { env } from "./env.js";

export async function connectDatabase(): Promise<void> {
  mongoose.set("strictQuery", true);

  try {
    await mongoose.connect(env.MONGODB_URI, {
      serverSelectionTimeoutMS: 10_000,
    });
    logger.info("MongoDB connection established");
  } catch (error) {
    logger.error("MongoDB connection failed", error);
    process.exit(1);
  }
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
  logger.info("MongoDB connection closed");
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}
