import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.PORT = "5200";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BETTER_AUTH_URL = "http://localhost:5200";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";

const baseUrl = "http://localhost:5200";

type Mongoose = typeof import("mongoose").default;
type UserModelType = typeof import("../src/modules/user/user.model.js").UserModel;
type SignAccessToken = typeof import("../src/modules/auth/jwt.js").signAccessToken;

let mongo: MongoMemoryServer;
let server: Server;
let mongoose: Mongoose;
let UserModel: UserModelType;
let signAccessToken: SignAccessToken;
let token: string;
let userId: string;

const original = {
  name: "Original Name",
  email: "profile@test.com",
  image: null as string | null,
  role: "donor",
  status: "active",
};

async function request(
  path: string,
  options: { method?: string; body?: Record<string, unknown>; token?: string } = {}
) {
  const headers: Record<string, string> = {
    Origin: process.env.CLIENT_URL as string,
  };
  if (options.body) headers["content-type"] = "application/json";
  if (options.token) headers.authorization = `Bearer ${options.token}`;

  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    redirect: "manual",
  });
  const text = await response.text();
  let json: Record<string, unknown> | undefined;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = undefined;
  }
  return { status: response.status, json, text };
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("profile-test");

  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);

  UserModel = (await import("../src/modules/user/user.model.js")).UserModel;
  signAccessToken = (await import("../src/modules/auth/jwt.js")).signAccessToken;

  const { createApp } = await import("../src/app.js");
  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(5200, () => resolve(listener));
  });

  const user = await UserModel.create({
    name: original.name,
    email: original.email,
  });
  userId = user._id.toHexString();
  token = await signAccessToken({
    id: userId,
    email: user.email,
    role: user.role,
    status: user.status,
  });
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("GET /api/users/me returns the authenticated profile", async () => {
  const response = await request("/api/users/me", { token });
  assert.equal(response.status, 200, response.text);
  const data = response.json?.data as Record<string, unknown>;
  assert.equal(data.id, userId);
  assert.equal(data.email, original.email);
  assert.equal(data.role, "donor");
  assert.equal(data.status, "active");
});

test("PATCH /api/users/me updates all allowed profile fields", async () => {
  const response = await request("/api/users/me", {
    method: "PATCH",
    token,
    body: {
      name: "Updated Donor",
      avatar: "https://example.com/avatar.png",
      phone: "01712345678",
      bloodGroup: "O+",
      district: "Dhaka",
      upazila: "Dhamrai",
      dateOfBirth: "1995-06-15",
    },
  });
  assert.equal(response.status, 200, response.text);
  const data = response.json?.data as Record<string, unknown>;
  assert.equal(data.name, "Updated Donor");
  assert.equal(data.image, "https://example.com/avatar.png");
  assert.equal(data.phone, "01712345678");
  assert.equal(data.bloodGroup, "O+");
  assert.equal(data.district, "Dhaka");
  assert.equal(data.upazila, "Dhamrai");
  assert.ok(String(data.dateOfBirth).startsWith("1995-06-15"));

  const stored = await UserModel.findById(userId).lean();
  assert.equal(stored?.name, "Updated Donor");
  assert.equal(stored?.image, "https://example.com/avatar.png");
  assert.equal(stored?.email, original.email);
  assert.equal(stored?.role, "donor");
  assert.equal(stored?.status, "active");
});

test("PATCH rejects invalid field values", async () => {
  const invalidBodies = [
    { name: "A" },
    { phone: "123" },
    { bloodGroup: "Z+" },
    { image: "not-a-url" },
    { district: "Nowhere" },
    { district: "Dhaka", upazila: "Amtali" },
    { upazila: "Dhamrai" },
    { dateOfBirth: "2999-01-01" },
  ];

  for (const body of invalidBodies) {
    const response = await request("/api/users/me", {
      method: "PATCH",
      token,
      body,
    });
    assert.equal(response.status, 400, `${JSON.stringify(body)} -> ${response.text}`);
  }
});

test("PATCH rejects attempts to modify protected fields", async () => {
  const response = await request("/api/users/me", {
    method: "PATCH",
    token,
    body: {
      name: "Should Not Apply",
      email: "hacked@test.com",
      role: "admin",
      status: "blocked",
    },
  });
  assert.equal(response.status, 400, response.text);

  const stored = await UserModel.findById(userId).lean();
  assert.equal(stored?.name, "Updated Donor");
  assert.equal(stored?.email, original.email);
  assert.equal(stored?.role, "donor");
  assert.equal(stored?.status, "active");
});

test("PATCH accepts null to clear optional fields", async () => {
  const response = await request("/api/users/me", {
    method: "PATCH",
    token,
    body: {
      phone: null,
      bloodGroup: null,
      image: null,
      district: null,
      upazila: null,
      dateOfBirth: null,
    },
  });
  assert.equal(response.status, 200, response.text);
  const data = response.json?.data as Record<string, unknown>;
  assert.equal(data.phone, null);
  assert.equal(data.bloodGroup, null);
  assert.equal(data.image, null);
});

test("profile routes require valid authentication", async () => {
  const missing = await request("/api/users/me");
  assert.equal(missing.status, 401);

  const tampered = await request("/api/users/me", {
    token: `${token.slice(0, -3)}xxx`,
  });
  assert.equal(tampered.status, 401);

  const patchMissing = await request("/api/users/me", {
    method: "PATCH",
    body: { name: "Anonymous" },
  });
  assert.equal(patchMissing.status, 401);
});
