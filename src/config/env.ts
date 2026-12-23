import "dotenv/config";

import { z } from "zod";

/**
 * Accepts one frontend origin or a comma-separated list of origins.
 * Trailing slashes are stripped and duplicates removed; the first origin is
 * used as the primary CLIENT_URL for callback redirects and Referer headers.
 */
const clientOrigins = z.preprocess(
  (input) => {
    if (typeof input !== "string") return input;
    return input
      .split(",")
      .map((part) => part.trim().replace(/\/+$/, ""))
      .filter(Boolean);
  },
  z.array(z.string().url()).min(1, "CLIENT_URL must contain at least one valid URL")
);

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  PORT: z.coerce.number().int().positive().max(65535).default(5000),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  CLIENT_URL: clientOrigins.default(["http://localhost:3000"]),
  BETTER_AUTH_URL: z.string().url().default("http://localhost:5000"),
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
  JWT_SECRET: z
    .string()
    .min(32, "JWT_SECRET must be at least 32 characters"),
  SSLCOMMERZ_STORE_ID: z.string().optional(),
  SSLCOMMERZ_STORE_PASSWORD: z.string().optional(),
  SSLCOMMERZ_IS_LIVE: z.enum(["true", "false"]).default("false"),
  // Optional override for tests/staging; production uses the official hosts.
  SSLCOMMERZ_API_URL: z.string().url().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default("gpt-4o-mini"),
  // Optional OpenAI-compatible endpoint override (e.g. OpenRouter).
  OPENAI_API_URL: z.string().url().optional(),
  IMGBB_API_KEY: z.string().optional(),
  // Optional override for tests/staging; production uses the official ImageBB host.
  IMGBB_API_URL: z.string().url().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((issue) => `  - ${issue.path.join(".") || "environment"}: ${issue.message}`)
    .join("\n");
  console.error(`Invalid environment configuration:\n${issues}`);
  process.exit(1);
}

const configuredOrigins = [...new Set(parsed.data.CLIENT_URL)];

// Next.js silently falls back to :3001 when :3000 is occupied, and browsers
// treat localhost and 127.0.0.1 as distinct origins. Allow those loopback
// variants in development only; production stays locked to CLIENT_URL.
const devLoopbackOrigins =
  parsed.data.NODE_ENV === "development"
    ? [
        "http://localhost:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:3001",
      ]
    : [];

const origins = [...new Set([...configuredOrigins, ...devLoopbackOrigins])];

export const env = {
  ...parsed.data,
  /** Primary frontend origin (first entry) for redirects and Referer headers. */
  CLIENT_URL: origins[0] as string,
  /** All allowed frontend origins for CORS and Better Auth trustedOrigins. */
  CLIENT_ORIGINS: origins,
};
export const isProduction = env.NODE_ENV === "production";
