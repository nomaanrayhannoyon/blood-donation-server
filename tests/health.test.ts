import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.PORT = "5700";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BETTER_AUTH_URL = "http://localhost:5700";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";

let mongo: MongoMemoryServer;
let server: Server;
type Mongoose = typeof import("mongoose").default;
let mongoose: Mongoose;

before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("health-test");
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);
  const { createApp } = await import("../src/app.js");
  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(5700, () => resolve(listener));
  });
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("health endpoint reports a connected database", async () => {
  const response = await fetch("http://localhost:5700/api/health");
  assert.equal(response.status, 200);
  const body = (await response.json()) as { status: string; database: string };
  assert.equal(body.status, "ok");
  assert.equal(body.database, "connected");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
});

test("API returns 503 during a database outage instead of terminating", async () => {
  await mongoose.disconnect();
  try {
    const health = await fetch("http://localhost:5700/api/health");
    assert.equal(health.status, 200);
    const healthBody = (await health.json()) as { status: string; database: string };
    assert.equal(healthBody.status, "degraded");
    assert.equal(healthBody.database, "disconnected");

    const donors = await fetch("http://localhost:5700/api/users/donors");
    assert.equal(donors.status, 503);
    const body = (await donors.json()) as { success: boolean; message: string };
    assert.equal(body.success, false);
    assert.match(body.message, /Database unavailable/i);
  } finally {
    await mongoose.connect(process.env.MONGODB_URI as string);
  }
});
