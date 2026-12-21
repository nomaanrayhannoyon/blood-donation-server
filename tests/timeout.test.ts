import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { Server as HttpServer } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.PORT = "6400";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BETTER_AUTH_URL = "http://localhost:6400";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";
process.env.OPENAI_API_KEY = "test-openai-key";

const baseUrl = "http://localhost:6400";

let mongo: MongoMemoryServer;
let server: HttpServer;
let hanging: Server;
let mongoose: typeof import("mongoose").default;
let token = "";

before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("timeout-test");
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);
  const { UserModel } = await import("../src/modules/user/user.model.js");
  const { signAccessToken } = await import("../src/modules/auth/jwt.js");
  const { createApp } = await import("../src/app.js");

  const app = createApp();
  server = await new Promise<HttpServer>((resolve) => {
    const listener = app.listen(6400, () => resolve(listener));
  });

  const user = await UserModel.create({ name: "Asker", email: "asker@test.com" });
  token = await signAccessToken({
    id: user._id.toHexString(), email: user.email, role: user.role, status: user.status,
  });

  hanging = await new Promise<Server>((resolve) => {
    const instance = createServer(() => { /* never responds */ });
    instance.listen(6401, "127.0.0.1", () => resolve(instance));
  });
});

after(async () => {
  if (hanging) await new Promise<void>((resolve) => hanging.close(() => resolve()));
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("fetchWithTimeout returns 504 for a stalled external service", async () => {
  const { fetchWithTimeout } = await import("../src/utils/external-request.js");
  const { ApiError } = await import("../src/utils/api-error.js");

  await assert.rejects(
    () => fetchWithTimeout("http://127.0.0.1:6401", {}, 50),
    (error: unknown) => error instanceof ApiError && error.statusCode === 504
  );
});

test("chat endpoint maps an upstream timeout to 504", async () => {
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    const error = new Error("timed out");
    error.name = "TimeoutError";
    throw error;
  }) as typeof fetch;

  try {
    const response = await nativeFetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: process.env.CLIENT_URL as string,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ message: "Am I eligible?" }),
    });
    assert.equal(response.status, 504);
    const body = (await response.json()) as { success: boolean; message: string };
    assert.equal(body.success, false);
    assert.match(body.message, /timed out/i);
  } finally {
    globalThis.fetch = nativeFetch;
  }
});
