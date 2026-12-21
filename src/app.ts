import cors from "cors";
import express from "express";
import { toNodeHandler } from "better-auth/node";

import { getAuth } from "./config/auth.js";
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
      origin: env.CLIENT_URL,
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    })
  );

  // Own endpoints first: Better Auth's catch-all must not swallow /token or /me.
  app.use("/api/auth", rateLimits.auth);
  app.use("/api/auth", authRoutes);
  // Better Auth handles /sign-up/email, /sign-in/email, /sign-out, /get-session,
  // and /google/callback. Express 5 requires a named wildcard; `/*splat` matches
  // nested sub-routes while `/*` throws a path-to-regexp error at startup.
  app.all("/api/auth/*", toNodeHandler(getAuth()));

  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true }));
  app.use(requestLogger);

  // Limit expensive or abuse-prone endpoints before they reach the routers.
  app.use("/api/chat", rateLimits.chat);
  app.use("/api/funding/checkout", rateLimits.checkout);
  app.use("/api/funding/verify", rateLimits.verify);
  app.use("/api/contact", rateLimits.contact);
  app.use("/api", routes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
