import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "development";
process.env.PORT = "7100";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BETTER_AUTH_URL = "http://localhost:7100";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";

const baseUrl = "http://localhost:7100";
const devOrigins = [
  "http://localhost:3000",
  "http://localhost:3001",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:3001",
];

let mongo: MongoMemoryServer;
let server: Server;
let mongoose: typeof import("mongoose").default;

before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("dev-origins-test");
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);

  const { createApp } = await import("../src/app.js");
  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(7100, () => resolve(listener));
  });
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("development allows loopback origin variants for CORS and Better Auth", async () => {
  const { env } = await import("../src/config/env.js");
  assert.deepEqual(env.CLIENT_ORIGINS, devOrigins);
  assert.equal(env.CLIENT_URL, "http://localhost:3000");

  const { getAuth } = await import("../src/config/auth.js");
  const options = (getAuth() as unknown as { options?: { trustedOrigins?: string[] } }).options;
  assert.deepEqual(options?.trustedOrigins, devOrigins);

  for (const origin of devOrigins) {
    const preflight = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Content-Type",
      },
    });
    assert.equal(preflight.status, 204, `preflight for ${origin}`);
    assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
    assert.equal(preflight.headers.get("access-control-allow-credentials"), "true");
  }

  const rejected = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: "https://evil.example.com" },
  });
  assert.equal(rejected.headers.get("access-control-allow-origin"), null);
});
