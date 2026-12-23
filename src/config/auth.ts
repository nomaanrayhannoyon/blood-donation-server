import { mongodbAdapter } from "@better-auth/mongo-adapter";
import { betterAuth } from "better-auth";
import mongoose from "mongoose";

import {
  DEFAULT_USER_ROLE,
  DEFAULT_USER_STATUS,
} from "../constants/user.js";
import { userAdditionalFields } from "../modules/user/user.auth-fields.js";
import { UserModel } from "../modules/user/user.model.js";
import { logger } from "../utils/logger.js";
import { env, isProduction } from "./env.js";

type MongoDBDatabase = NonNullable<typeof mongoose.connection.db>;

function buildAuth(db: MongoDBDatabase) {
  return betterAuth({
    appName: "VitalDrop",
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    // Standalone MongoDB has no transactions: pass only `db`, not `client`.
    database: mongodbAdapter(db),
    trustedOrigins: env.CLIENT_ORIGINS,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: false,
    },
    user: {
      additionalFields: userAdditionalFields,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    advanced: {
      useSecureCookies: isProduction,
      cookiePrefix: "vitaldrop",
      // Vercel (client) and Render (API) are cross-site in production, so
      // SameSite=None + Secure is required for httpOnly session cookies to be
      // sent by fetch with credentials:"include".
      defaultCookieAttributes: {
        httpOnly: true,
        secure: isProduction,
        sameSite: isProduction ? "none" : "lax",
        path: "/",
      },
    },
    databaseHooks: {
      user: {
        create: {
          // role/status are server-owned: never trust them from sign-up input.
          before: async (user) => ({
            data: {
              ...user,
              role: DEFAULT_USER_ROLE,
              status: DEFAULT_USER_STATUS,
            },
          }),
        },
      },
      session: {
        create: {
          // Blocked users cannot create (or refresh into) a session.
          before: async (session) => {
            const userId = String(session.userId);
            if (!mongoose.isValidObjectId(userId)) return false;
            const existing = await UserModel.findById(userId).lean();
            if (!existing || existing.status === "blocked") {
              logger.warn(`Session creation denied for user ${userId}`);
              return false;
            }
            return true;
          },
        },
      },
    },
  });
}

type AuthInstance = ReturnType<typeof buildAuth>;

let instance: AuthInstance | null = null;

/**
 * Lazily created on first use so it can reuse Mongoose's live native MongoDB
 * connection. Better Auth maps its `id` to `_id` and writes to the singular
 * `user` collection — the same documents the Mongoose model reads.
 */
export function getAuth(): AuthInstance {
  if (instance) return instance;

  const db = mongoose.connection.db;
  if (!db) {
    throw new Error("Better Auth requires an active MongoDB connection");
  }

  instance = buildAuth(db);
  return instance;
}

/** Test helper: drop the cached instance so a fresh connection can be used. */
export function resetAuth(): void {
  instance = null;
}
