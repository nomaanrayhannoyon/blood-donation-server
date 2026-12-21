import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.PORT = "5500";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BETTER_AUTH_URL = "http://localhost:5500";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";

const baseUrl = "http://localhost:5500";
type Mongoose = typeof import("mongoose").default;
type UserModelType = typeof import("../src/modules/user/user.model.js").UserModel;
type DonationRequestModelType = typeof import("../src/modules/donation/donation.model.js").DonationRequestModel;
type Sign = typeof import("../src/modules/auth/jwt.js").signAccessToken;

let mongo: MongoMemoryServer;
let server: Server;
let mongoose: Mongoose;
let UserModel: UserModelType;
let DonationRequestModel: DonationRequestModelType;
let sign: Sign;
let adminToken = "";
let volunteerToken = "";
let donorToken = "";
let donorId = "";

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
  process.env.MONGODB_URI = mongo.getUri("admin-test");
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);
  UserModel = (await import("../src/modules/user/user.model.js")).UserModel;
  sign = (await import("../src/modules/auth/jwt.js")).signAccessToken;
  DonationRequestModel = (await import("../src/modules/donation/donation.model.js")).DonationRequestModel;
  const { FundingModel } = await import("../src/modules/funding/funding.model.js");

  const { createApp } = await import("../src/app.js");
  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(5500, () => resolve(listener));
  });

  const makeUser = async (email: string, role: "admin" | "volunteer" | "donor") => {
    const user = await UserModel.create({ name: email.split("@")[0], email, role, bloodGroup: "O+" });
    return { user, token: await sign({ id: user._id.toHexString(), email: user.email, role: user.role, status: user.status }) };
  };
  const admin = await makeUser("admin@test.com", "admin");
  const volunteer = await makeUser("volunteer@test.com", "volunteer");
  const donor = await makeUser("donor@test.com", "donor");
  adminToken = admin.token;
  volunteerToken = volunteer.token;
  donorToken = donor.token;
  donorId = donor.user._id.toHexString();

  await DonationRequestModel.create({
    requester: { userId: donor.user._id, name: donor.user.name, email: donor.user.email, phone: null, bloodGroup: "O+" },
    recipientName: "Recipient", district: "Dhaka", upazila: "Dhamrai", bloodGroup: "O+",
    donationDate: new Date(Date.now() + 86400000), donationTime: "10:00", hospital: "Hospital",
    address: "Dhaka Bangladesh", message: null, status: "pending",
  });
  await FundingModel.create({
    userId: donor.user._id, donorName: donor.user.name, donorEmail: donor.user.email,
    amount: 50, currency: "BDT", method: "sslcommerz", status: "completed", transactionId: "tx-admin-1",
  });
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("admin endpoints require admin role", async () => {
  assert.equal((await call("/api/admin/stats")).status, 401);
  assert.equal((await call("/api/admin/stats", { token: volunteerToken })).status, 403);
  assert.equal((await call("/api/admin/stats", { token: donorToken })).status, 403);
});

test("admin stats reflect users, requests and funding", async () => {
  const response = await call("/api/admin/stats", { token: adminToken });
  assert.equal(response.status, 200, JSON.stringify(response.json));
  const data = response.json.data as {
    users: { total: number; donors: number };
    requests: { total: number; pending: number };
    funding: { totalAmount: number; completedDonations: number };
  };
  assert.equal(data.users.total, 3);
  assert.equal(data.users.donors, 1);
  assert.equal(data.requests.pending, 1);
  assert.equal(data.funding.totalAmount, 50);
  assert.equal(data.funding.completedDonations, 1);
});

test("admin can promote and block users; donor cannot", async () => {
  const denied = await call(`/api/admin/users/${donorId}/role`, { method: "PATCH", token: donorToken, body: { role: "admin" } });
  assert.equal(denied.status, 403);

  const promoted = await call(`/api/admin/users/${donorId}/role`, { method: "PATCH", token: adminToken, body: { role: "volunteer" } });
  assert.equal(promoted.status, 200);
  assert.equal(((promoted.json.data as { role: string }).role), "volunteer");

  const blocked = await call(`/api/admin/users/${donorId}/status`, { method: "PATCH", token: adminToken, body: { status: "blocked" } });
  assert.equal(blocked.status, 200);
  assert.equal((blocked.json.data as { status: string }).status, "blocked");
});

test("admin and volunteer can list all requests, donors cannot", async () => {
  assert.equal((await call("/api/donations/all", { token: donorToken })).status, 403);
  for (const token of [adminToken, volunteerToken]) {
    const response = await call("/api/donations/all?status=pending", { token });
    assert.equal(response.status, 200);
    assert.equal(((response.json.data as { total: number }).total), 1);
  }
});

test("donation charts aggregate real request creation dates", async () => {
  const donor = await UserModel.findById(donorId);
  assert.ok(donor);
  const makeRequest = async (date: Date, suffix: string) => {
    const request = await DonationRequestModel.create({
      requester: { userId: donor._id, name: donor.name, email: donor.email, phone: null, bloodGroup: "O+" },
      recipientName: `Trend ${suffix}`, district: "Dhaka", upazila: "Dhamrai", bloodGroup: "O+",
      donationDate: new Date(Date.now() + 86400000), donationTime: "10:00", hospital: "Hospital",
      address: "Dhaka Bangladesh", message: null, status: "pending",
    });
    await DonationRequestModel.collection.updateOne(
      { _id: request._id },
      { $set: { createdAt: date } }
    );
  };

  await makeRequest(new Date("2025-01-15T10:00:00.000Z"), "jan");
  await makeRequest(new Date("2025-02-20T10:00:00.000Z"), "feb");

  const daily = await call("/api/admin/charts?period=daily", { token: adminToken });
  assert.equal(daily.status, 200, daily.text);
  const dailyPoints = (daily.json?.data as { points: { label: string; count: number }[] }).points;
  assert.deepEqual(
    dailyPoints.filter((point) => ["2025-01-15", "2025-02-20"].includes(point.label)),
    [{ label: "2025-01-15", count: 1 }, { label: "2025-02-20", count: 1 }]
  );

  const monthly = await call("/api/admin/charts?period=monthly", { token: adminToken });
  assert.equal(monthly.status, 200);
  const monthlyPoints = (monthly.json?.data as { points: { label: string; count: number }[] }).points;
  assert.deepEqual(
    monthlyPoints.filter((point) => ["2025-01", "2025-02"].includes(point.label)),
    [{ label: "2025-01", count: 1 }, { label: "2025-02", count: 1 }]
  );

  assert.equal((await call("/api/admin/charts?period=yearly", { token: adminToken })).status, 400);
  assert.equal((await call("/api/admin/charts", { token: donorToken })).status, 403);
});
