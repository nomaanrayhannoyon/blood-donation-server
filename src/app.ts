import cors from "cors";
import express from "express";
import { toNodeHandler } from "better-auth/node";
import mongoose from "mongoose";

import { getAuth } from "./config/auth.js";
import { isDatabaseConnected, lastConnectionError, connectDatabase } from "./config/database.js";
import { env } from "./config/env.js";
import authRoutes from "./modules/auth/auth.routes.js";
import { errorHandler } from "./middleware/error-handler.js";
import { notFound } from "./middleware/not-found.js";
import { rateLimits } from "./middleware/rate-limit.js";
import { requestLogger } from "./middleware/request-logger.js";
import { securityHeaders } from "./middleware/security-headers.js";
import routes from "./routes/index.js";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use(securityHeaders);
  app.use(
    cors({
      origin: env.CLIENT_ORIGINS,
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    })
  );

  // Attach request logging before Better Auth so sign-in/sign-up/session calls
  // appear in backend logs too (this middleware does not consume the body).
  app.use(requestLogger);

  // Own endpoints first: Better Auth's catch-all must not swallow /token or /me.
  app.use("/api/auth", rateLimits.auth);
  app.use("/api/auth", authRoutes);

  // Track database connection error for diagnostics (no credentials logged)
  const _dbConnectionError: Error | null = null; // used via database.ts lastConnectionError

  /**
   * Returns database status with optional error info for diagnostics.
   * Sanitized: no credentials, just the error name and message.
   */
  function getDatabaseStatus(): { connected: boolean; error?: string; readyState: number } {
    const connected = isDatabaseConnected();
    const readyState = mongoose.connection.readyState;
    if (!connected && lastConnectionError) {
      // Sanitize: no credentials, just error name and message
      const sanitizedMessage =
        lastConnectionError.message.replace(/[^\w\s\-_.,]/g, "");
      return {
        connected: false,
        error: `${lastConnectionError.name}: ${sanitizedMessage}`,
        readyState,
      };
    }
    if (!connected) {
      return { connected: false, error: undefined, readyState };
    }
    return { connected: true, error: undefined, readyState };
  }

  // Fail fast with a clear 503 when MongoDB is temporarily unreachable instead
  // of letting Better Auth surface a confusing 422 or the browser report a
  // generic "Network request failed" because the API process exited.
  app.use("/api", (req, res, next) => {
    const status = getDatabaseStatus();
    // If the request is for the health endpoint, always allow it through
    // so we can report the actual database status
    if (req.path === "/health") {
      next();
      return;
    }
    // If connected, proceed normally
    if (status.connected) {
      next();
      return;
    }
    // If not connected and we have an error info, include it in the 503
    const errorMessage = status.error
      ? `Database unavailable. Please retry shortly. (${status.error})`
      : "Database unavailable. Please retry shortly.";
    res.status(503).json({
      success: false,
      message: errorMessage,
    });
  });
  // Better Auth handles /sign-up/email, /sign-in/email, /sign-out and /get-session.
  // Express 5 requires a named wildcard; `/*splat` matches
  // nested sub-routes while `/*` throws a path-to-regexp error at startup.
  // Resolve the Better Auth handler lazily: the HTTP server can start before
  // MongoDB connects, and the DB guard above ensures getAuth() is only called
  // once a live connection exists.
  app.all("/api/auth/*splat", (req, res, next) => {
    void toNodeHandler(getAuth())(req, res).catch(next);
  });

  // Base64 avatar uploads (~6.7 MB for a 5 MB image) need a larger JSON limit;
  // the upload service enforces the actual 5 MB image size check.
  app.use(express.json({ limit: "8mb" }));
  app.use(express.urlencoded({ extended: true }));

  // Limit expensive or abuse-prone endpoints before they reach the routers.
  app.use("/api/chat", rateLimits.chat);
  app.use("/api/funding/checkout", rateLimits.checkout);
  app.use("/api/funding/verify", rateLimits.verify);
  app.use("/api/contact", rateLimits.contact);
  app.use("/api", routes);

  // Root health endpoint: deployed API URL should return status
  app.get("/api/health", async (_req, res) => {
    // Get current mongoose readyState (1=connected, 0=disconnected, etc.)
    const readyState = mongoose.connection.readyState;

    let database = "disconnected";
    let status = "degraded";
    let error: string | null = null;

    // If not connected, explicitly attempt to connect for diagnostics
    if (readyState !== 1) {
      try {
        await connectDatabase();
      } catch (err) {
        // Sanitize error: strip credentials, keep message only
        const sanitizedMessage =
          err instanceof Error ? err.message.replace(/[^\w\s\-_.,;:]/g, "") : String(err).replace(/[^\w\s\-_.,;:]/g, "");
        error = err instanceof Error ? `${err.name}: ${sanitizedMessage}` : String(err);
        database = "disconnected";
        status = "degraded";
        // Log to Vercel Logs for operator visibility
        console.error("MongoDB connection error in /api/health:", error);
      }
    }

    // Re-check status after attempted connection
    const connected = isDatabaseConnected();
    if (connected) {
      database = "connected";
      status = "ok";
    }

    // If still degraded/database disconnected, error must be included (string or null)
    // Sanitized: no credentials, just error name and message

    res.json({
      success: true,
      message: "VitalDrop API is running",
      apiBase: "/api",
      status,
      database,
      error, // always included: string when degraded/null when connected
      readyState, // number: 1=connected, 0=disconnected, etc.
    });
  });

  // Root API endpoint: return simple JSON status so the Vercel root URL
  // does not show "Not found". Clients should use /api/health for full status.
  app.get("/", (_req, res) => {
    res.json({
      success: true,
      message: "VitalDrop API is running",
      apiBase: "/api",
      health: "/api/health",
    });
  });

  // Secure fallback for unmatched routes in production
  app.use((req, res) => {
    if (req.path.startsWith("/api")) {
      res.status(404).json({ success: false, message: "API endpoint not found" });
    } else {
      res.status(404).send("Not found");
    }
  });

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
export default createApp();