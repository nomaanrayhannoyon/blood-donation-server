import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.PORT = "6700";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BETTER_AUTH_URL = "http://localhost:6700";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";
// Explicit empty strings prevent dotenv from reloading real .env credentials.
process.env.SSLCOMMERZ_STORE_ID = "";
process.env.SSLCOMMERZ_STORE_PASSWORD = "";
process.env.OPENAI_API_KEY = "";

const baseUrl = "http://localhost:6700";

let mongo: MongoMemoryServer;
let server: Server;
let mongoose: typeof import("mongoose").default;
let UserModel: typeof import("../src/modules/user/user.model.js").UserModel;
let adminToken = "";
let donorACookie = "";
let donorBCookie = "";
let donorBId = "";

interface Options {
  method?: string;
  body?: unknown;
  cookie?: string;
  token?: string;
}

async function call(path: string, options: Options = {}) {
  const headers: Record<string, string> = { Origin: process.env.CLIENT_URL as string };
  if (options.body) headers["Content-Type"] = "application/json";
  if (options.cookie) headers.cookie = options.cookie;
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    redirect: "manual",
  });
  const text = await response.text();
  let json: Record<string, unknown> | undefined;
  try { json = JSON.parse(text) as Record<string, unknown>; } catch { json = undefined; }
  return { status: response.status, json, text, headers: response.headers };
}

function cookieFrom(response: Awaited<ReturnType<typeof call>>): string {
  return response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("user-flows-test");
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);
  UserModel = (await import("../src/modules/user/user.model.js")).UserModel;
  const { signAccessToken } = await import("../src/modules/auth/jwt.js");

  const { createApp } = await import("../src/app.js");
  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(6700, () => resolve(listener));
  });

  const admin = await UserModel.create({ name: "Admin", email: "admin@test.com", role: "admin" });
  adminToken = await signAccessToken({
    id: admin._id.toHexString(), email: admin.email, role: admin.role, status: admin.status,
  });
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("registration, request workflow, public search, contact and blocking work together", async () => {
  const donorA = await call("/api/auth/sign-up/email", {
    method: "POST",
    body: {
      name: "Donor A", email: "a@test.com", password: "password123",
      bloodGroup: "O+", district: "Dhaka", upazila: "Dhamrai",
    },
  });
  assert.ok(donorA.status < 400, donorA.text);
  const signInA = await call("/api/auth/sign-in/email", {
    method: "POST",
    body: { email: "a@test.com", password: "password123" },
  });
  assert.equal(signInA.status, 200, signInA.text);
  donorACookie = cookieFrom(signInA);

  const donorB = await call("/api/auth/sign-up/email", {
    method: "POST",
    body: { name: "Donor B", email: "b@test.com", password: "password123", bloodGroup: "A+" },
  });
  assert.ok(donorB.status < 400, donorB.text);
  const signInB = await call("/api/auth/sign-in/email", {
    method: "POST",
    body: { email: "b@test.com", password: "password123" },
  });
  assert.equal(signInB.status, 200, signInB.text);
  donorBCookie = cookieFrom(signInB);
  const storedB = await UserModel.findOne({ email: "b@test.com" }).lean();
  assert.ok(storedB);
  donorBId = storedB._id.toHexString();

  const me = await call("/api/auth/me", { cookie: donorACookie });
  assert.equal(me.status, 200, me.text);
  assert.equal((me.json?.data as { role: string }).role, "donor");

  const created = await call("/api/donations", {
    method: "POST",
    cookie: donorACookie,
    body: {
      recipientName: "Patient One", district: "Dhaka", upazila: "Dhamrai", bloodGroup: "O+",
      donationDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      donationTime: "10:00", hospital: "City Hospital", address: "Dhaka Bangladesh",
    },
  });
  assert.equal(created.status, 201, created.text);
  const requestId = (created.json?.data as { id: string }).id;

  const publicList = await call("/api/donations");
  assert.equal(publicList.status, 200);
  assert.equal((publicList.json?.data as { total: number }).total, 1);

  const donated = await call(`/api/donations/${requestId}/donate`, {
    method: "POST",
    cookie: donorBCookie,
  });
  assert.equal(donated.status, 200, donated.text);
  assert.equal((donated.json?.data as { status: string }).status, "inprogress");

  const completed = await call(`/api/donations/${requestId}/status`, {
    method: "PATCH",
    token: adminToken,
    body: { status: "done" },
  });
  assert.equal(completed.status, 200, completed.text);
  assert.equal((completed.json?.data as { status: string }).status, "done");

  const donors = await call("/api/users/donors?bloodGroup=O%2B&district=Dhaka");
  assert.equal(donors.status, 200);
  assert.equal((donors.json?.data as { total: number }).total, 1);

  const contact = await call("/api/contact", {
    method: "POST",
    body: { name: "Visitor", email: "visitor@test.com", message: "I would like to help." },
  });
  assert.equal(contact.status, 201, contact.text);

  const checkout = await call("/api/funding/checkout", {
    method: "POST",
    cookie: donorACookie,
    body: { amount: 10, method: "sslcommerz" },
  });
  assert.equal(checkout.status, 503, checkout.text);

  await UserModel.updateOne({ _id: donorBId }, { $set: { status: "blocked" } });
  const blocked = await call("/api/auth/me", { cookie: donorBCookie });
  assert.equal(blocked.status, 403);
});
