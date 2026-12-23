import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.PORT = "5100";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BETTER_AUTH_URL = "http://localhost:5100";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";

const baseUrl = "http://localhost:5100";

type Mongoose = typeof import("mongoose").default;
type UserModelType = typeof import("../src/modules/user/user.model.js").UserModel;

let mongo: MongoMemoryServer;
let server: Server;
let mongoose: Mongoose;
let UserModel: UserModelType;

interface RequestOptions {
  method?: string;
  body?: Record<string, unknown>;
  cookie?: string;
  token?: string;
}

async function request(path: string, options: RequestOptions = {}) {
  const headers: Record<string, string> = {
    Origin: process.env.CLIENT_URL as string,
  };
  if (options.body) headers["content-type"] = "application/json";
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
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = undefined;
  }
  return { status: response.status, json, text, headers: response.headers };
}

function cookieFrom(response: Awaited<ReturnType<typeof request>>): string {
  return response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("blood-donation-test");

  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);
  UserModel = (await import("../src/modules/user/user.model.js")).UserModel;

  const { createApp } = await import("../src/app.js");
  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(5100, () => resolve(listener));
  });
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

const donor = { name: "Donor One", email: "donor@test.com", password: "password123" };
const volunteer = {
  name: "Volunteer One",
  email: "volunteer@test.com",
  password: "password123",
};

let donorCookie = "";
let donorToken = "";
let volunteerCookie = "";

test("Better Auth is reachable", async () => {
  const response = await request("/api/auth/ok");
  assert.equal(response.status, 200);
});

test("signup cannot set role or status; defaults are preserved", async () => {
  const response = await request("/api/auth/sign-up/email", {
    method: "POST",
    body: {
      ...donor,
      role: "admin",
      status: "blocked",
    } as Record<string, unknown>,
  });
  assert.ok(response.status < 400, response.text);
  // autoSignIn is disabled: a separate sign-in establishes the session.
  const signIn = await request("/api/auth/sign-in/email", {
    method: "POST",
    body: { email: donor.email, password: donor.password },
  });
  assert.equal(signIn.status, 200, signIn.text);
  donorCookie = cookieFrom(signIn);
  assert.ok(donorCookie.includes("vitaldrop.session_token"), donorCookie);

  const stored = await UserModel.findOne({ email: donor.email }).lean();
  assert.ok(stored, "user document was created");
  assert.equal(stored.role, "donor");
  assert.equal(stored.status, "active");
  assert.equal(String(stored._id).length, 24, "ObjectId mapping preserved");
});

test("email/password sign-in issues a session cookie", async () => {
  const response = await request("/api/auth/sign-in/email", {
    method: "POST",
    body: { email: donor.email, password: donor.password },
  });
  assert.equal(response.status, 200, response.text);
  donorCookie = cookieFrom(response);
  assert.ok(donorCookie.includes("vitaldrop.session_token"));
});

test("session cookie works on /api/auth/me", async () => {
  const response = await request("/api/auth/me", { cookie: donorCookie });
  assert.equal(response.status, 200, response.text);
  assert.equal((response.json?.data as { email: string }).email, donor.email);
});

test("token endpoint issues a JWT usable on protected routes", async () => {
  const issued = await request("/api/auth/token", {
    method: "POST",
    cookie: donorCookie,
  });
  assert.equal(issued.status, 200, issued.text);
  donorToken = issued.json?.token as string;
  assert.equal(issued.json?.tokenType, "Bearer");
  assert.ok(donorToken.split(".").length === 3, "JWT has three segments");

  const me = await request("/api/auth/me", { token: donorToken });
  assert.equal(me.status, 200, me.text);
  assert.equal((me.json?.data as { email: string }).email, donor.email);
});

test("missing and tampered tokens are rejected", async () => {
  const missing = await request("/api/auth/me");
  assert.equal(missing.status, 401);

  const tampered = await request("/api/auth/me", {
    token: `${donorToken.slice(0, -3)}xxx`,
  });
  assert.equal(tampered.status, 401);
});

test("role-based authorization rejects donors and allows admins", async () => {
  const signup = await request("/api/auth/sign-up/email", {
    method: "POST",
    body: volunteer,
  });
  assert.ok(signup.status < 400, signup.text);
  const volunteerSignIn = await request("/api/auth/sign-in/email", {
    method: "POST",
    body: { email: volunteer.email, password: volunteer.password },
  });
  assert.equal(volunteerSignIn.status, 200, volunteerSignIn.text);
  volunteerCookie = cookieFrom(volunteerSignIn);

  const issued = await request("/api/auth/token", {
    method: "POST",
    cookie: volunteerCookie,
  });
  const volunteerToken = issued.json?.token as string;
  assert.ok(volunteerToken);

  const denied = await request("/api/auth/admin-only", { token: volunteerToken });
  assert.equal(denied.status, 403);

  await UserModel.updateOne(
    { email: volunteer.email },
    { $set: { role: "admin" } }
  );
  const allowed = await request("/api/auth/admin-only", { token: volunteerToken });
  assert.equal(allowed.status, 200, allowed.text);
});

test("blocked users lose API access and cannot start a new session", async () => {
  await UserModel.updateOne(
    { email: donor.email },
    { $set: { status: "blocked" } }
  );

  const denied = await request("/api/auth/me", { token: donorToken });
  assert.equal(denied.status, 403);

  const signIn = await request("/api/auth/sign-in/email", {
    method: "POST",
    body: { email: donor.email, password: donor.password },
  });
  assert.ok(signIn.status >= 400, "blocked sign-in must fail");

  await UserModel.updateOne(
    { email: donor.email },
    { $set: { status: "active" } }
  );
});

test("sign-out invalidates the session cookie", async () => {
  const signOut = await request("/api/auth/sign-out", {
    method: "POST",
    cookie: donorCookie,
  });
  assert.equal(signOut.status, 200, signOut.text);

  // A browser applies the Set-Cookie deletion headers from the sign-out response.
  const clearedCookie = cookieFrom(signOut);
  assert.ok(clearedCookie, "sign-out must clear the session cookie");
  const afterSignOut = await request("/api/auth/me", { cookie: clearedCookie });
  assert.equal(afterSignOut.status, 401);
});
