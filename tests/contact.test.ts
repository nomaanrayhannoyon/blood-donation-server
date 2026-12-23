import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.PORT = "6300";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BETTER_AUTH_URL = "http://localhost:6300";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";

const baseUrl = "http://localhost:6300";

let mongo: MongoMemoryServer;
let server: Server;
let mongoose: typeof import("mongoose").default;
let ContactModel: typeof import("../src/modules/contact/contact.model.js").ContactModel;

async function post(body: unknown) {
  const response = await fetch(`${baseUrl}/api/contact`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: process.env.CLIENT_URL as string },
    body: JSON.stringify(body),
  });
  return { status: response.status, json: (await response.json()) as Record<string, unknown> };
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("contact-test");
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);
  ContactModel = (await import("../src/modules/contact/contact.model.js")).ContactModel;

  const { createApp } = await import("../src/app.js");
  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(6300, () => resolve(listener));
  });
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("contact form accepts a valid message and persists it", async () => {
  const response = await post({
    name: "Jane Doe",
    email: "JANE@Example.com",
    subject: "Donation question",
    message: "I would like to know how to become a donor.",
  });
  assert.equal(response.status, 201, JSON.stringify(response.json));
  const data = response.json.data as { id: string; message: string };
  assert.match(data.id, /^[0-9a-f]{24}$/);
  assert.ok(data.message.length > 0);

  const saved = await ContactModel.findById(data.id).lean();
  assert.ok(saved);
  assert.equal(saved.email, "jane@example.com");
  assert.equal(saved.subject, "Donation question");
});

test("contact form accepts an empty optional subject", async () => {
  const response = await post({
    name: "No Subject",
    email: "nosubject@example.com",
    subject: "",
    message: "This message deliberately omits the optional subject.",
  });
  assert.equal(response.status, 201, JSON.stringify(response.json));
  const saved = await ContactModel.findById(
    (response.json.data as { id: string }).id
  ).lean();
  assert.equal(saved?.subject, null);
});

test("contact form rejects invalid input and unknown fields", async () => {
  assert.equal((await post({ name: "J", email: "bad", message: "short" })).status, 400);
  assert.equal((await post({ name: "Jane", email: "jane@example.com", message: "Long enough message", role: "admin" })).status, 400);
  assert.equal((await post({ name: "Jane", email: "jane@example.com" })).status, 400);
});

test("contact endpoint is rate limited", async () => {
  let last = 0;
  let sawAllowed = false;
  for (let i = 0; i < 8; i += 1) {
    const response = await post({
      name: "Rate Tester",
      email: "rate@example.com",
      message: "This is a sufficiently long test message.",
    });
    last = response.status;
    if (response.status === 201) sawAllowed = true;
  }
  assert.ok(sawAllowed);
  assert.equal(last, 429);
});
