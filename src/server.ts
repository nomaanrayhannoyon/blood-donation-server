import { createApp } from "./app.js";
import { connectDatabase, disconnectDatabase } from "./config/database.js";
import { createServer } from "node:http";
import { env } from "./config/env.js";
import { logger } from "./utils/logger.js";

// Build the Express app once (cold start optimization).
// Vercel serverless: export the app as handler; traditional Node: listen on port.
const app = createApp();

// Connect to MongoDB and wait for it to complete.
// In Vercel serverless, this ensures the DB connection is established
// before the app starts serving requests. In traditional Node, it also
// ensures we don't start serving before MongoDB is ready.
let dbConnectionPromise: Promise<void> | null = null;

async function initializeDatabase(): Promise<void> {
  if (dbConnectionPromise) return dbConnectionPromise;

  try {
    await connectDatabase();
    dbConnectionPromise = Promise.resolve();
  } catch (error) {
    logger.error("Database connection failed at startup", error);
    // Still set the promise so subsequent calls don't retry endlessly
    dbConnectionPromise = Promise.resolve();
    throw error;
  }
}

// Initialize DB connection before anything else
initializeDatabase().catch((error) => {
  logger.error("Unexpected database startup error", error);
});

// In development mode, start a traditional local server.
// In production (including Vercel serverless), the Express app is exported
// as the handler; Vercel manages the runtime and routing.
if (env.NODE_ENV !== "production") {
  const server = createServer(app);
  server.listen(env.PORT, () => {
    logger.info(
      `Server listening on http://localhost:${env.PORT} (${env.NODE_ENV})`
    );
    logger.info(`Health check: http://localhost:${env.PORT}/api/health`);
  });

  const shutdown = (signal: string): void => {
    logger.info(`${signal} received, shutting down}`);
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

// Export the Express app as the default for Vercel serverless functions.
// In traditional Node environments, this can be used with createServer as needed.
export default app;