import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.PORT = "5600";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BETTER_AUTH_URL = "http://localhost:5600";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";
delete process.env.STRIPE_SECRET_KEY;
delete process.env.SSLCOMMERZ_STORE_ID;
delete process.env.SSLCOMMERZ_STORE_PASSWORD;
delete process.env.OPENAI_API_KEY;

const baseUrl = "http://localhost:5600";
type Mongoose = typeof import("mongoose").default;
type Sign = typeof import("../src/modules/auth/jwt.js").signAccessToken;

let mongo: MongoMemoryServer;
let server: Server;
let mongoose: Mongoose;
let sign: Sign;
let token = "";

async function call(path: string, options: { method?: string; token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { Origin: process.env.CLIENT_URL as string };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body) headers["Content-Type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  return { status: response.status, json: (await response.json()) as Record<string, unknown> };
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("funding-test");
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);
  const UserModel = (await import("../src/modules/user/user.model.js")).UserModel;
  const { FundingModel } = await import("../src/modules/funding/funding.model.js");
  sign = (await import("../src/modules/auth/jwt.js")).signAccessToken;

  const { createApp } = await import("../src/app.js");
  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(5600, () => resolve(listener));
  });

  const user = await UserModel.create({ name: "Funder", email: "funder@test.com" });
  token = await sign({ id: user._id.toHexString(), email: user.email, role: user.role, status: user.status });
  await FundingModel.create([
    { userId: user._id, donorName: "Funder", donorEmail: user.email, amount: 25, currency: "USD", method: "stripe", status: "completed", transactionId: "tx-funding-1" },
    { userId: user._id, donorName: "Funder", donorEmail: user.email, amount: 10, currency: "USD", method: "stripe", status: "pending", transactionId: "tx-funding-2" },
  ]);
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("funding history and stats are public and reflect completed donations", async () => {
  const history = await call("/api/funding");
  assert.equal(history.status, 200);
  const data = history.json.data as { total: number; items: Record<string, unknown>[] };
  assert.equal(data.total, 1);
  assert.equal(Number(data.items[0].amount), 25);

  const stats = await call("/api/funding/stats");
  assert.equal(stats.status, 200);
  const value = stats.json.data as { totalAmount: number; completedDonations: number };
  assert.equal(value.totalAmount, 25);
  assert.equal(value.completedDonations, 1);
});

test("checkout requires authentication and valid input", async () => {
  assert.equal((await call("/api/funding/checkout", { method: "POST", body: { amount: 10, method: "stripe" } })).status, 401);
  assert.equal((await call("/api/funding/checkout", { method: "POST", token, body: { amount: -5, method: "stripe" } })).status, 400);
  assert.equal((await call("/api/funding/checkout", { method: "POST", token, body: { amount: 10, method: "stripe", status: "completed" } })).status, 400);
});

test("checkout returns 503 when the gateway is not configured", async () => {
  const response = await call("/api/funding/checkout", { method: "POST", token, body: { amount: 10, method: "stripe" } });
  assert.equal(response.status, 503);
});

test("chat requires authentication, valid input and a configured provider", async () => {
  assert.equal((await call("/api/chat", { method: "POST", body: { message: "hello" } })).status, 401);
  assert.equal((await call("/api/chat", { method: "POST", token, body: {} })).status, 400);
  assert.equal((await call("/api/chat", { method: "POST", token, body: { message: "Am I eligible?" } })).status, 503);
});
