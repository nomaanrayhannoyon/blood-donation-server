import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.PORT = "6200";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BETTER_AUTH_URL = "http://localhost:6200";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";
delete process.env.OPENAI_API_KEY;

const baseUrl = "http://localhost:6200";
type Mongoose = typeof import("mongoose").default;
type Sign = typeof import("../src/modules/auth/jwt.js").signAccessToken;

let mongo: MongoMemoryServer;
let server: Server;
let mongoose: Mongoose;
let sign: Sign;
let volunteerToken = "";
let adminToken = "";
let donorToken = "";

async function call(path: string, token?: string) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: {
      Origin: process.env.CLIENT_URL as string,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  return { status: response.status, json: (await response.json()) as Record<string, unknown> };
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("volunteer-test");
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);
  const { UserModel } = await import("../src/modules/user/user.model.js");
  const { FundingModel } = await import("../src/modules/funding/funding.model.js");
  const { DonationRequestModel } = await import("../src/modules/donation/donation.model.js");
  sign = (await import("../src/modules/auth/jwt.js")).signAccessToken;

  const { createApp } = await import("../src/app.js");
  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(6200, () => resolve(listener));
  });

  const volunteer = await UserModel.create({ name: "Vol", email: "vol@test.com", role: "volunteer" });
  const admin = await UserModel.create({ name: "Admin", email: "admin@test.com", role: "admin" });
  const donor = await UserModel.create({ name: "Donor", email: "donor@test.com", role: "donor", bloodGroup: "O+" });
  volunteerToken = await sign({ id: volunteer._id.toHexString(), email: volunteer.email, role: volunteer.role, status: volunteer.status });
  adminToken = await sign({ id: admin._id.toHexString(), email: admin.email, role: admin.role, status: admin.status });
  donorToken = await sign({ id: donor._id.toHexString(), email: donor.email, role: donor.role, status: donor.status });

  await FundingModel.create({
    userId: donor._id, donorName: donor.name, donorEmail: donor.email,
    amount: 75, currency: "BDT", method: "sslcommerz", status: "completed", transactionId: "tx-volunteer-1",
  });
  await DonationRequestModel.create({
    requester: { userId: donor._id, name: donor.name, email: donor.email, phone: null, bloodGroup: "O+" },
    recipientName: "Recipient", district: "Dhaka", upazila: "Dhamrai", bloodGroup: "O+",
    donationDate: new Date(Date.now() + 86400000), donationTime: "10:00", hospital: "Hospital",
    address: "Dhaka Bangladesh", message: null, status: "pending",
  });
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("volunteer stats require an admin or volunteer role", async () => {
  assert.equal((await call("/api/volunteer/stats")).status, 401);
  assert.equal((await call("/api/volunteer/stats", donorToken)).status, 403);
});

test("volunteer stats expose only donors, funding and request totals", async () => {
  for (const token of [volunteerToken, adminToken]) {
    const response = await call("/api/volunteer/stats", token);
    assert.equal(response.status, 200, JSON.stringify(response.json));
    assert.deepEqual(response.json.data, {
      donors: 1,
      funding: 75,
      requests: 1,
      currency: "BDT",
    });
  }
});
