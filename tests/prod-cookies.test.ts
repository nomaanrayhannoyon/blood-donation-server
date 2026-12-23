import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "production";
process.env.PORT = "7200";
process.env.CLIENT_URL = "https://vitaldrop.vercel.app";
process.env.BETTER_AUTH_URL = "https://vitaldrop-api.onrender.com";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";

let mongo: MongoMemoryServer;
let server: Server;
let mongoose: typeof import("mongoose").default;

before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("prod-cookies-test");
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);
  const { createApp } = await import("../src/app.js");
  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(7200, () => resolve(listener));
  });
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("production uses cross-site secure cookies and exact trusted origins", async () => {
  const { env } = await import("../src/config/env.js");
  assert.deepEqual(env.CLIENT_ORIGINS, ["https://vitaldrop.vercel.app"]);

  const { getAuth } = await import("../src/config/auth.js");
  const options = (getAuth() as unknown as {
    options?: {
      advanced?: { defaultCookieAttributes?: { sameSite?: string; secure?: boolean; httpOnly?: boolean } };
      trustedOrigins?: string[];
    };
  }).options;
  assert.equal(options?.advanced?.defaultCookieAttributes?.sameSite, "none");
  assert.equal(options?.advanced?.defaultCookieAttributes?.secure, true);
  assert.equal(options?.advanced?.defaultCookieAttributes?.httpOnly, true);
  assert.deepEqual(options?.trustedOrigins, ["https://vitaldrop.vercel.app"]);
});
