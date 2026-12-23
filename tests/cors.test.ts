import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.PORT = "6900";
process.env.CLIENT_URL = "http://localhost:3000, https://vitaldrop.vercel.app/";
process.env.BETTER_AUTH_URL = "http://localhost:6900";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";

const firstOrigin = "http://localhost:3000";
const secondOrigin = "https://vitaldrop.vercel.app";
const rejectedOrigin = "https://evil.example.com";

let mongo: MongoMemoryServer;
let server: Server;
let mongoose: typeof import("mongoose").default;

before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("cors-test");
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);

  const { createApp } = await import("../src/app.js");
  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(6900, () => resolve(listener));
  });
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("CLIENT_URL parses comma-separated origins and preserves a single primary URL", async () => {
  const { env } = await import("../src/config/env.js");
  assert.equal(env.CLIENT_URL, firstOrigin);
  assert.deepEqual(env.CLIENT_ORIGINS, [firstOrigin, secondOrigin]);
  assert.equal(env.BETTER_AUTH_URL, "http://localhost:6900");
});

test("Better Auth trustedOrigins includes every configured frontend origin", async () => {
  const { getAuth } = await import("../src/config/auth.js");
  const options = (
    getAuth() as unknown as { options?: { trustedOrigins?: string[] } }
  ).options;
  assert.deepEqual(options?.trustedOrigins, [firstOrigin, secondOrigin]);
});

test("CORS allows each configured origin and rejects unlisted origins", async () => {
  for (const origin of [firstOrigin, secondOrigin]) {
    const response = await fetch("http://localhost:6900/api/health", {
      headers: { Origin: origin },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
    assert.equal(response.headers.get("access-control-allow-credentials"), "true");
    assert.match(response.headers.get("vary") ?? "", /Origin/i);
  }

  const rejected = await fetch("http://localhost:6900/api/health", {
    headers: { Origin: rejectedOrigin },
  });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.headers.get("access-control-allow-origin"), null);
});

test("CORS preflight allows configured origins", async () => {
  const preflight = await fetch("http://localhost:6900/api/funding/checkout", {
    method: "OPTIONS",
    headers: {
      Origin: secondOrigin,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "Content-Type, Authorization",
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), secondOrigin);
  assert.equal(preflight.headers.get("access-control-allow-credentials"), "true");
  assert.match(preflight.headers.get("access-control-allow-methods") ?? "", /POST/);

  const rejected = await fetch("http://localhost:6900/api/funding/checkout", {
    method: "OPTIONS",
    headers: {
      Origin: rejectedOrigin,
      "Access-Control-Request-Method": "POST",
    },
  });
  assert.equal(rejected.headers.get("access-control-allow-origin"), null);
});
