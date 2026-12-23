import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.PORT = "5600";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BETTER_AUTH_URL = "http://localhost:5600";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";
process.env.SSLCOMMERZ_STORE_ID = "teststore";
process.env.SSLCOMMERZ_STORE_PASSWORD = "testpassword";
process.env.SSLCOMMERZ_API_URL = "http://127.0.0.1:5601";
delete process.env.OPENAI_API_KEY;

const STORE_ID = "teststore";
const STORE_PASS = "testpassword";
const baseUrl = "http://localhost:5600";

type Mongoose = typeof import("mongoose").default;
type Sign = typeof import("../src/modules/auth/jwt.js").signAccessToken;
type FundingModelType = typeof import("../src/modules/funding/funding.model.js").FundingModel;

let mongo: MongoMemoryServer;
let server: Server;
let gateway: Server;
let mongoose: Mongoose;
let sign: Sign;
let FundingModel: FundingModelType;
let token = "";
let otherToken = "";
const transactions = new Map<string, { amount: number; userId: string }>();

function verifyKey(fields: {
  val_id: string;
  tran_id: string;
  total_amount: string;
  currency: string;
  status: string;
}): string {
  const payload = [
    fields.val_id,
    STORE_ID,
    fields.tran_id,
    fields.total_amount,
    fields.currency,
    fields.status,
  ].join("") + STORE_PASS;
  return createHash("sha512").update(payload).digest("hex");
}

async function startGateway(): Promise<void> {
  gateway = await new Promise<Server>((resolve) => {
    const instance = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      res.setHeader("content-type", "application/json");

      if (url.pathname === "/gwprocess/v4/api.php") {
        let raw = "";
        req.on("data", (chunk) => { raw += String(chunk); });
        req.on("end", () => {
          const params = new URLSearchParams(raw);
          const tranId = params.get("tran_id") ?? "";
          const amount = Number(params.get("total_amount") ?? 0);
          transactions.set(tranId, { amount, userId: params.get("value_a") ?? "" });
          if (amount === 999) {
            res.end(JSON.stringify({ status: "FAILED", failedreason: "simulated gateway failure" }));
            return;
          }
          res.end(JSON.stringify({
            status: "SUCCESS",
            GatewayPageURL: "http://127.0.0.1:5601/pay",
            sessionkey: `SK-${tranId}`,
          }));
        });
        return;
      }

      if (url.pathname === "/validator/api/validationserverAPI.php") {
        const valId = url.searchParams.get("val_id") ?? "";
        const tranId = url.searchParams.get("tran_id") ?? "";
        const record = transactions.get(tranId);
        if (!record || !valId.startsWith("VAL-")) {
          res.end(JSON.stringify({ status: "FAILED" }));
          return;
        }
        const total = record.amount.toFixed(2);
        res.end(JSON.stringify({
          status: "VALID",
          store_id: STORE_ID,
          val_id: valId,
          tran_id: tranId,
          total_amount: total,
          currency: "BDT",
          verify_key: verifyKey({ val_id: valId, tran_id: tranId, total_amount: total, currency: "BDT", status: "VALID" }),
        }));
        return;
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ status: "FAILED" }));
    });
    instance.listen(5601, "127.0.0.1", () => resolve(instance));
  });
}

interface CallOptions {
  method?: string;
  token?: string;
  body?: unknown;
  redirect?: RequestRedirect;
}

async function call(path: string, options: CallOptions = {}) {
  const headers: Record<string, string> = { Origin: process.env.CLIENT_URL as string };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body) headers["Content-Type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    redirect: options.redirect ?? "follow",
  });
  const text = await response.text();
  let json: Record<string, unknown> | undefined;
  try { json = JSON.parse(text) as Record<string, unknown>; } catch { json = undefined; }
  return { status: response.status, json, text, location: response.headers.get("location") };
}

async function checkout(amount: number, authToken = token): Promise<string> {
  const response = await call("/api/funding/checkout", {
    method: "POST",
    token: authToken,
    body: { amount, method: "sslcommerz" },
  });
  assert.equal(response.status, 200, response.text);
  const data = response.json?.data as { transactionId: string; url: string };
  assert.ok(data.url);
  return data.transactionId;
}

before(async () => {
  await startGateway();
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("funding-test");
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);
  const { UserModel } = await import("../src/modules/user/user.model.js");
  FundingModel = (await import("../src/modules/funding/funding.model.js")).FundingModel;
  await FundingModel.init();
  sign = (await import("../src/modules/auth/jwt.js")).signAccessToken;

  const { createApp } = await import("../src/app.js");
  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(5600, () => resolve(listener));
  });

  const user = await UserModel.create({ name: "Funder", email: "funder@test.com" });
  const other = await UserModel.create({ name: "Other", email: "other@test.com" });
  token = await sign({ id: user._id.toHexString(), email: user.email, role: user.role, status: user.status });
  otherToken = await sign({ id: other._id.toHexString(), email: other.email, role: other.role, status: other.status });

  await FundingModel.create([
    { userId: user._id, donorName: "Funder", donorEmail: user.email, amount: 25, currency: "BDT", method: "sslcommerz", status: "completed", transactionId: "tx-funding-1", gatewayReference: "VAL-initial" },
    { userId: user._id, donorName: "Funder", donorEmail: user.email, amount: 10, currency: "BDT", method: "sslcommerz", status: "pending", transactionId: "tx-funding-2" },
  ]);
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (gateway) await new Promise<void>((resolve) => gateway.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("funding history and stats are public and reflect completed donations", async () => {
  const history = await call("/api/funding");
  assert.equal(history.status, 200);
  const data = history.json?.data as { total: number; items: Record<string, unknown>[] };
  assert.equal(data.total, 1);
  assert.equal(Number(data.items[0].amount), 25);

  const stats = await call("/api/funding/stats");
  assert.equal(stats.status, 200);
  const value = stats.json?.data as { totalAmount: number; completedDonations: number };
  assert.equal(value.totalAmount, 25);
  assert.equal(value.completedDonations, 1);
});

test("checkout requires authentication and rejects invalid input", async () => {
  assert.equal((await call("/api/funding/checkout", { method: "POST", body: { amount: 10, method: "sslcommerz" } })).status, 401);
  assert.equal((await call("/api/funding/checkout", { method: "POST", token, body: { amount: -5, method: "sslcommerz" } })).status, 400);
  assert.equal((await call("/api/funding/checkout", { method: "POST", token, body: { amount: 10, method: "sslcommerz", status: "completed" } })).status, 400);
  assert.equal((await call("/api/funding/checkout", { method: "POST", token, body: { amount: 10, method: "stripe" } })).status, 400);
});

test("gateway failures mark the funding record failed", async () => {
  const response = await call("/api/funding/checkout", {
    method: "POST",
    token,
    body: { amount: 999, method: "sslcommerz" },
  });
  assert.equal(response.status, 502, response.text);
  assert.equal(await FundingModel.countDocuments({ amount: 999, status: "failed" }), 1);
});

test("two pending checkouts can be created with the null gateway index in place", async () => {
  const first = await checkout(15);
  const second = await checkout(20);
  assert.notEqual(first, second);
  assert.equal(await FundingModel.countDocuments({ transactionId: first, status: "pending" }), 1);
  assert.equal(await FundingModel.countDocuments({ transactionId: second, status: "pending" }), 1);
});

test("client verification validates with the gateway and enforces ownership", async () => {
  const tranId = await checkout(35);
  const valId = `VAL-${tranId}`;
  const total = "35.00";
  const key = verifyKey({ val_id: valId, tran_id: tranId, total_amount: total, currency: "BDT", status: "VALID" });
  const body = { val_id: valId, tran_id: tranId, amount: 35, currency: "BDT", status: "VALID", verify_key: key };

  assert.equal((await call("/api/funding/verify", { method: "POST", token: otherToken, body })).status, 403);
  assert.equal((await call("/api/funding/verify", { method: "POST", token, body: { ...body, verify_key: "bad" } })).status, 400);
  assert.equal((await call("/api/funding/verify", { method: "POST", token, body: { ...body, val_id: "FAKE" } })).status, 400);

  const verified = await call("/api/funding/verify", { method: "POST", token, body });
  assert.equal(verified.status, 200, verified.text);
  assert.equal((verified.json?.data as { status: string }).status, "completed");

  const repeated = await call("/api/funding/verify", { method: "POST", token, body });
  assert.equal(repeated.status, 200, repeated.text);

  const differentVal = `VAL-${tranId}-again`;
  const conflict = await call("/api/funding/verify", {
    method: "POST",
    token,
    body: { ...body, val_id: differentVal, verify_key: verifyKey({ val_id: differentVal, tran_id: tranId, total_amount: total, currency: "BDT", status: "VALID" }) },
  });
  assert.equal(conflict.status, 409, conflict.text);
});

test("IPN verifies the signature and completes a payment", async () => {
  const tranId = await checkout(40);
  const valId = `VAL-${tranId}`;
  const key = verifyKey({ val_id: valId, tran_id: tranId, total_amount: "40.00", currency: "BDT", status: "VALID" });
  const ipn = { tran_id: tranId, val_id: valId, amount: 40, currency: "BDT", status: "VALID", verify_key: key, extra_gateway_field: "ignored" };

  assert.equal((await call("/api/funding/ipn", { method: "POST", body: { ...ipn, verify_key: "bad" } })).status, 400);
  const response = await call("/api/funding/ipn", { method: "POST", body: ipn });
  assert.equal(response.status, 200, response.text);
  assert.equal((response.json?.data as { status: string }).status, "completed");
});

test("success, fail and cancel callbacks are registered and signature-checked", async () => {
  const successTran = await checkout(45);
  const successVal = `VAL-${successTran}`;
  const successKey = verifyKey({ val_id: successVal, tran_id: successTran, total_amount: "45.00", currency: "BDT", status: "VALID" });
  const successResponse = await call("/api/funding/success", {
    method: "POST",
    redirect: "manual",
    body: { val_id: successVal, tran_id: successTran, amount: 45, currency: "BDT", status: "VALID", verify_key: successKey, extra_gateway_field: "ignored" },
  });
  assert.equal(successResponse.status, 302);
  assert.match(successResponse.location ?? "", /status=success/);
  assert.match(successResponse.location ?? "", new RegExp(`tran_id=${successTran}`));
  assert.match(successResponse.location ?? "", new RegExp(`val_id=${successVal}`));

  const failTran = await checkout(50);
  const failVal = `VAL-${failTran}`;
  const failKey = verifyKey({ val_id: failVal, tran_id: failTran, total_amount: "50.00", currency: "BDT", status: "FAILED" });
  const failResponse = await call("/api/funding/fail", {
    method: "POST",
    redirect: "manual",
    body: { tran_id: failTran, val_id: failVal, amount: 50, currency: "BDT", status: "FAILED", verify_key: failKey, extra_gateway_field: "ignored" },
  });
  assert.equal(failResponse.status, 302);
  assert.match(failResponse.location ?? "", /status=failed/);
  assert.equal((await FundingModel.findOne({ transactionId: failTran }))?.status, "failed");

  const unsignedTran = await checkout(55);
  const unsigned = await call("/api/funding/fail", {
    method: "POST",
    redirect: "manual",
    body: { tran_id: unsignedTran, amount: 55, currency: "BDT", status: "FAILED", verify_key: "bad" },
  });
  assert.equal(unsigned.status, 302);
  assert.match(unsigned.location ?? "", /status=error/);
  assert.equal((await FundingModel.findOne({ transactionId: unsignedTran }))?.status, "pending");

  const cancelTran = await checkout(60);
  const cancelVal = `VAL-${cancelTran}`;
  const cancelKey = verifyKey({ val_id: cancelVal, tran_id: cancelTran, total_amount: "60.00", currency: "BDT", status: "CANCELLED" });
  const cancelResponse = await call("/api/funding/cancel", {
    method: "POST",
    redirect: "manual",
    body: { tran_id: cancelTran, val_id: cancelVal, amount: 60, currency: "BDT", status: "CANCELLED", verify_key: cancelKey, extra_gateway_field: "ignored" },
  });
  assert.equal(cancelResponse.status, 302);
  assert.match(cancelResponse.location ?? "", /status=cancelled/);
  assert.equal((await FundingModel.findOne({ transactionId: cancelTran }))?.status, "canceled");
});

test("SSLCommerz non-JSON responses return 502", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo, init?: RequestInit) => {
    if (typeof input === "string" && input.includes("127.0.0.1:5601")) {
      return new Response("HTML error page", { status: 200, headers: { "content-type": "text/html" } });
    }
    return origFetch(input, init ?? {});
  }) as typeof fetch;

  try {
    const result = await call("/api/funding/checkout", { method: "POST", token, body: { amount: 12, method: "sslcommerz" } });
    assert.equal(result.status, 502);
    assert.match(result.text, /SSLCommerz checkout failed/);
  } finally {
    globalThis.fetch = origFetch;
  }
});
