import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.PORT = "6100";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BETTER_AUTH_URL = "http://localhost:6100";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";
delete process.env.OPENAI_API_KEY;

const baseUrl = "http://localhost:6100";

let mongo: MongoMemoryServer;
let server: Server;
let mongoose: typeof import("mongoose").default;

before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("rate-limit-test");
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);

  const { createApp } = await import("../src/app.js");
  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(6100, () => resolve(listener));
  });
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("chat endpoint is rate limited with a 429 JSON response", async () => {
  let firstStatus = 0;
  let limitedStatus = 0;
  let retryAfter: string | null = null;

  for (let i = 0; i < 21; i += 1) {
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: process.env.CLIENT_URL as string },
      body: JSON.stringify({ message: "hello" }),
    });
    if (i === 0) firstStatus = response.status;
    if (i === 20) {
      limitedStatus = response.status;
      retryAfter = response.headers.get("retry-after");
    }
  }

  // The limiter runs before authentication, so early requests are 401 and the
  // overflow is 429 with a Retry-After hint.
  assert.equal(firstStatus, 401);
  assert.equal(limitedStatus, 429);
  assert.ok(retryAfter && Number(retryAfter) > 0);
});

test("public funding endpoints are not limited by the chat limiter", async () => {
  const response = await fetch(`${baseUrl}/api/funding`, {
    headers: { Origin: process.env.CLIENT_URL as string },
  });
  assert.equal(response.status, 200);
});
