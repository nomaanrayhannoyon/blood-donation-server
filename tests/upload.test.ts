import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.PORT = "5800";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BETTER_AUTH_URL = "http://localhost:5800";
process.env.BETTER_AUTH_SECRET = "test-jwt-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";
process.env.IMGBB_API_KEY = "test-imgbb-key";
process.env.IMGBB_API_URL = "http://127.0.0.1:5801/upload";

const baseUrl = "http://localhost:5800";
const tinyPng =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/j4kAAAAASUVORK5CYII=";

type Mongoose = typeof import("mongoose").default;
type Sign = typeof import("../src/modules/auth/jwt.js").signAccessToken;

let mongo: MongoMemoryServer;
let server: Server;
let imagebb: Server;
let mongoose: Mongoose;
let sign: Sign;
let token = "";
let receivedKey = "";
let receivedImage = "";

async function call(path: string, options: { method?: string; token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { Origin: process.env.CLIENT_URL as string };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body) headers["Content-Type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let json: Record<string, unknown>;
  try { json = JSON.parse(text) as Record<string, unknown>; } catch { json = undefined; }
  return { status: response.status, json, text };
}

before(async () => {
  imagebb = await new Promise<Server>((resolve) => {
    const instance = createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk) => { raw += String(chunk); });
      req.on("end", () => {
        const params = new URLSearchParams(raw);
        receivedKey = params.get("key") ?? "";
        receivedImage = params.get("image") ?? "";
        res.setHeader("content-type", "application/json");
        if (receivedKey !== "test-imgbb-key") {
          res.end(JSON.stringify({ success: false, error: { message: "Invalid API key" } }));
          return;
        }
        res.end(JSON.stringify({ success: true, data: { url: "https://i.ibb.co/test.png" } }));
      });
    });
    instance.listen(5801, "127.0.0.1", () => resolve(instance));
  });

  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("upload-test");
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);
  const UserModel = (await import("../src/modules/user/user.model.js")).UserModel;
  sign = (await import("../src/modules/auth/jwt.js")).signAccessToken;

  const { createApp } = await import("../src/app.js");
  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(5800, () => resolve(listener));
  });

  const user = await UserModel.create({ name: "Uploader", email: "uploader@test.com" });
  token = await sign({ id: user._id.toHexString(), email: user.email, role: user.role, status: user.status });
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (imagebb) await new Promise<void>((resolve) => imagebb.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("avatar upload accepts registration uploads and validates image data", async () => {
  assert.equal((await call("/api/upload/avatar", { method: "POST", body: { image: tinyPng } })).status, 200);
  assert.equal((await call("/api/upload/avatar", { method: "POST", token, body: { image: "not-an-image" } })).status, 400);
  assert.equal((await call("/api/upload/avatar", { method: "POST", token, body: { image: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" } })).status, 400);
  assert.equal((await call("/api/upload/avatar", { method: "POST", token, body: { image: "data:image/png;base64,!!!bad!!!" } })).status, 400);
  const oversized = await call("/api/upload/avatar", {
    method: "POST",
    token,
    body: { image: `data:image/png;base64,${"A".repeat(7 * 1024 * 1024)}` },
  });
  assert.equal(oversized.status, 400, oversized.text);
  assert.match(String(oversized.json?.message), /5 MB/);
});

test("avatar upload sends the configured key to ImageBB and returns the public URL", async () => {
  const response = await call("/api/upload/avatar", { method: "POST", token, body: { image: tinyPng } });
  assert.equal(response.status, 200, response.text);
  assert.equal((response.json?.data as { url: string }).url, "https://i.ibb.co/test.png");
  assert.equal(receivedKey, "test-imgbb-key");
  assert.ok(receivedImage.startsWith("iVBORw0KGgo"));
});

test("avatar upload returns 502 when upstream returns non-JSON", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo, init?: RequestInit) => {
    if (typeof input === "string" && input.includes("127.0.0.1:5801")) {
      return new Response("Upload service error", { status: 200, headers: { "content-type": "text/plain" } });
    }
    return origFetch(input, init ?? {});
  }) as typeof fetch;

  try {
    const response = await call("/api/upload/avatar", { method: "POST", token, body: { image: tinyPng } });
    assert.equal(response.status, 502, response.text);
    assert.match(response.text, /Image upload failed/);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("anonymous registration uploads are tightly rate limited", async () => {
  let last = 0;
  for (let i = 0; i < 4; i += 1) {
    last = (await call("/api/upload/avatar", { method: "POST", body: { image: tinyPng } })).status;
  }
  assert.equal(last, 429);
});