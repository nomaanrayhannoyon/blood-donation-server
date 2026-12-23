import { createServer } from "node:http";

import { createApp } from "./app.js";
import { connectDatabase, disconnectDatabase } from "./config/database.js";
import { env } from "./config/env.js";
import { logger } from "./utils/logger.js";

async function bootstrap(): Promise<void> {
  const app = createApp();
  const server = createServer(app);

  server.listen(env.PORT, () => {
    logger.info(
      `Server listening on http://localhost:${env.PORT} (${env.NODE_ENV})`
    );
    logger.info(`Health check: http://localhost:${env.PORT}/api/health`);
  });

  // Connect in the background so a transient MongoDB outage does not prevent
  // the API from starting; /api/health and DB-aware routes report 503 until
  // Mongoose connects (or reconnects automatically).
  void connectDatabase().catch((error) => {
    logger.error("Unexpected database startup error", error);
  });

  const shutdown = (signal: string): void => {
    logger.info(`${signal} received, shutting down`);
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

void bootstrap();
