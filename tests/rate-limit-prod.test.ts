import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "production";
process.env.PORT = "7300";
process.env.CLIENT_URL = "https://vitaldrop.vercel.app";
process.env.BETTER_AUTH_URL = "http://localhost:7300";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";

let mongo: MongoMemoryServer;
const servers: Server[] = [];
let mongoose: typeof import("mongoose").default;

before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("rate-limit-prod-test");
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);
  const { createApp } = await import("../src/app.js");
  // Simulate two production instances sharing the same MongoDB.
  for (let i = 0; i < 2; i += 1) {
    const app = createApp();
    servers.push(
      await new Promise<Server>((resolve) => {
        const listener = app.listen(0, () => resolve(listener));
      })
    );
  }
});

after(async () => {
  for (const server of servers) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("production rate limits are shared across app instances via MongoDB", async () => {
  assert.equal(servers.length, 2);
  const statuses: number[] = [];
  for (let i = 0; i < 21; i += 1) {
    const server = servers[i % 2];
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const response = await fetch(`http://127.0.0.1:${addr.port}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://vitaldrop.vercel.app" },
      body: JSON.stringify({ message: "hello" }),
    });
    statuses.push(response.status);
  }
  assert.equal(statuses.filter((s) => s === 401).length, 20, statuses.join(","));
  assert.equal(statuses.filter((s) => s === 429).length, 1, statuses.join(","));
  const docs = await mongoose.connection.db
    .collection("ratelimits")
    .find({ key: /^chat:/ })
    .toArray();
  assert.equal(docs.length, 1);
});
