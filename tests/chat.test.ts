import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.PORT = "6500";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BETTER_AUTH_URL = "http://localhost:6500";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";
process.env.OPENAI_API_KEY = "sk-or-test-key";
process.env.OPENAI_API_URL = "http://127.0.0.1:6501/chat/completions";

const baseUrl = "http://localhost:6500";
const disclaimer =
  "This guidance is general information only and is not medical advice. Please consult a qualified healthcare professional or your local blood bank for advice specific to you.";

let mongo: MongoMemoryServer;
let server: Server;
let provider: Server;
let mongoose: typeof import("mongoose").default;
let token = "";
let lastAuth = "";
let lastTitle = "";
let sawDisclaimerInSystemPrompt = false;
let failUpstream = false;
let omitDisclaimer = false;

before(async () => {
  provider = await new Promise<Server>((resolve) => {
    const instance = createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk) => { raw += String(chunk); });
      req.on("end", () => {
        lastAuth = String(req.headers.authorization ?? "");
        lastTitle = String(req.headers["x-title"] ?? "");
        const body = JSON.parse(raw) as { messages?: { role: string; content: string }[] };
        sawDisclaimerInSystemPrompt = String(body.messages?.[0]?.content ?? "").includes(disclaimer);
        res.setHeader("content-type", "application/json");
        if (failUpstream) {
          res.statusCode = 401;
          res.end(JSON.stringify({ error: { message: "Incorrect API key provided: sk-or-test-key" } }));
          return;
        }
        const answer = omitDisclaimer ? "Stay hydrated and rest." : `Stay hydrated and rest. ${disclaimer}`;
        res.end(JSON.stringify({ choices: [{ message: { content: answer } }] }));
      });
    });
    instance.listen(6501, "127.0.0.1", () => resolve(instance));
  });

  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("chat-test");
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);
  const { UserModel } = await import("../src/modules/user/user.model.js");
  const { signAccessToken } = await import("../src/modules/auth/jwt.js");
  const { createApp } = await import("../src/app.js");

  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(6500, () => resolve(listener));
  });

  const user = await UserModel.create({ name: "Asker", email: "asker@chat.test" });
  token = await signAccessToken({
    id: user._id.toHexString(), email: user.email, role: user.role, status: user.status,
  });
});

after(async () => {
  if (provider) await new Promise<void>((resolve) => provider.close(() => resolve()));
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

async function ask(message: string) {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: process.env.CLIENT_URL as string,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ message }),
  });
  const json = (await response.json()) as { success?: boolean; data?: { message: string }; message?: string };
  return { status: response.status, json };
}

test("chat returns real provider response with medical disclaimer and correct headers", async () => {
  const response = await ask("How should I prepare before donating blood?");
  assert.equal(response.status, 200);
  assert.equal(response.json.data?.message, `Stay hydrated and rest. ${disclaimer}`);
  assert.equal(lastAuth, "Bearer sk-or-test-key");
  assert.equal(lastTitle, "VitalDrop");
  assert.equal(sawDisclaimerInSystemPrompt, true);
});

test("server appends the medical disclaimer when the provider omits it", async () => {
  omitDisclaimer = true;
  try {
    const response = await ask("How should I prepare before donating blood?");
    assert.equal(response.status, 200);
    assert.equal(response.json.data?.message, `Stay hydrated and rest.\n\n${disclaimer}`);
  } finally {
    omitDisclaimer = false;
  }
});

test("upstream provider errors are mapped to 502", async () => {
  failUpstream = true;
  try {
    const response = await ask("Am I eligible?");
    assert.equal(response.status, 502);
  } finally {
    failUpstream = false;
  }
});

test("AI provider returns 502 when upstream returns non-JSON", async () => {
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo, init?: RequestInit) => {
    if (typeof input === "string" && input.includes("127.0.0.1:6501")) {
      return new Response("Upstream error page", {
        status: 200,
        headers: { "content-type": "text/plain" },
      });
    }
    return nativeFetch(input, init ?? {}) as Promise<Response>;
  }) as typeof fetch;

  try {
    const response = await ask("test message");
    assert.equal(response.status, 502);
  } finally {
    globalThis.fetch = nativeFetch;
  }
});

test("chat endpoint maps an upstream timeout to 504", async () => {
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo, init?: RequestInit) => {
    if (typeof input === "string" && input.includes("127.0.0.1:6501")) {
      const error = new Error("timed out");
      error.name = "TimeoutError";
      throw error;
    }
    return nativeFetch(input, init ?? {}) as Promise<Response>;
  }) as typeof fetch;

  try {
    const response = await ask("Am I eligible?");
    assert.equal(response.status, 504);
    const body = response.json as { success?: boolean; message?: string };
    assert.equal(body.success, false);
    assert.match(String(body.message), /timed out/i);
  } finally {
    globalThis.fetch = nativeFetch;
  }
});