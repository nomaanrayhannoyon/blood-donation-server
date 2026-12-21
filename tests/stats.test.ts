import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.PORT = "6600";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BETTER_AUTH_URL = "http://localhost:6600";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";

const baseUrl = "http://localhost:6600";

let mongo: MongoMemoryServer;
let server: Server;
let mongoose: typeof import("mongoose").default;

before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("stats-test");
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);
  const { UserModel } = await import("../src/modules/user/user.model.js");
  const { DonationRequestModel } = await import("../src/modules/donation/donation.model.js");
  const { FundingModel } = await import("../src/modules/funding/funding.model.js");

  const { createApp } = await import("../src/app.js");
  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(6600, () => resolve(listener));
  });

  const donor = await UserModel.create({ name: "D", email: "d@test.com", role: "donor", bloodGroup: "O+" });
  await UserModel.create({ name: "Blocked", email: "b@test.com", role: "donor", status: "blocked" });
  await UserModel.create({ name: "Vol", email: "v@test.com", role: "volunteer" });

  const requestData = {
    requester: { userId: donor._id, name: donor.name, email: donor.email, phone: null, bloodGroup: "O+" },
    recipientName: "R", district: "Dhaka", upazila: "Dhamrai", bloodGroup: "O+",
    donationDate: new Date(Date.now() + 86400000), donationTime: "10:00", hospital: "H",
    address: "Dhaka Bangladesh", message: null,
  };
  await DonationRequestModel.create([
    { ...requestData, status: "pending" },
    { ...requestData, status: "done" },
  ]);
  await FundingModel.create({
    userId: donor._id, donorName: donor.name, donorEmail: donor.email,
    amount: 30, currency: "BDT", method: "sslcommerz", status: "completed", transactionId: "tx-stats-1",
  });
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("public stats expose real aggregate counts without authentication", async () => {
  const response = await fetch(`${baseUrl}/api/stats`, {
    headers: { Origin: process.env.CLIENT_URL as string },
  });
  assert.equal(response.status, 200);
  const data = (await response.json()).data as Record<string, unknown>;
  assert.deepEqual(data, {
    donors: 1,
    pendingRequests: 1,
    totalRequests: 2,
    totalFunding: 30,
    currency: "BDT",
  });
});
