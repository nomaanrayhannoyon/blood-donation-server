import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.PORT = "5300";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BETTER_AUTH_URL = "http://localhost:5300";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";

const baseUrl = "http://localhost:5300";
const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000)
  .toISOString()
  .slice(0, 10);

type Mongoose = typeof import("mongoose").default;
type UserModelType = typeof import("../src/modules/user/user.model.js").UserModel;
type SignAccessToken =
  typeof import("../src/modules/auth/jwt.js").signAccessToken;

let mongo: MongoMemoryServer;
let server: Server;
let mongoose: Mongoose;
let UserModel: UserModelType;
let signAccessToken: SignAccessToken;

let donorToken = "";
let otherDonorToken = "";
let volunteerToken = "";
let adminToken = "";
let donorName = "";
let donorEmail = "";
let donorPhone = "";
const ids: string[] = [];

const validBody = {
  recipientName: "Rahim Ahmed",
  district: "Dhaka",
  upazila: "Dhamrai",
  bloodGroup: "O+",
  donationDate: tomorrow,
  donationTime: "10:30",
  hospital: "Dhaka Medical College",
  address: "Secretariat Road, Dhaka",
  message: "Urgent need for a patient",
};

async function request(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: Record<string, unknown>;
  } = {}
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

async function createAs(token: string, body: Record<string, unknown> = validBody) {
  const response = await request("/api/donations", {
    method: "POST",
    token,
    body,
  });
  assert.equal(response.status, 201, response.text);
  return (response.json?.data as { id: string }).id;
}

async function tokenFor(
  email: string,
  name: string,
  role: "donor" | "volunteer" | "admin"
) {
  const user = await UserModel.create({
    name,
    email,
    role,
    phone: role === "donor" && email === "donor1@test.com" ? "01711111111" : null,
    bloodGroup: "A+",
  });
  return {
    user,
    token: await signAccessToken({
      id: user._id.toHexString(),
      email: user.email,
      role: user.role,
      status: user.status,
    }),
  };
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("donation-test");

  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);

  UserModel = (await import("../src/modules/user/user.model.js")).UserModel;
  signAccessToken = (await import("../src/modules/auth/jwt.js")).signAccessToken;

  const { createApp } = await import("../src/app.js");
  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(5300, () => resolve(listener));
  });

  const donor = await tokenFor("donor1@test.com", "Donor One", "donor");
  donorName = donor.user.name;
  donorEmail = donor.user.email;
  donorPhone = donor.user.phone ?? "";
  donorToken = donor.token;

  otherDonorToken = (await tokenFor("donor2@test.com", "Donor Two", "donor")).token;
  volunteerToken = (
    await tokenFor("volunteer@test.com", "Volunteer One", "volunteer")
  ).token;
  adminToken = (await tokenFor("admin@test.com", "Admin One", "admin")).token;
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("only donors create; identity is derived and status cannot be supplied", async () => {
  const anonymous = await request("/api/donations", {
    method: "POST",
    body: validBody,
  });
  assert.equal(anonymous.status, 401);

  const volunteer = await request("/api/donations", {
    method: "POST",
    token: volunteerToken,
    body: validBody,
  });
  assert.equal(volunteer.status, 403);

  const spoof = await request("/api/donations", {
    method: "POST",
    token: donorToken,
    body: { ...validBody, requester: { name: "Impostor" }, status: "done" },
  });
  assert.equal(spoof.status, 400, spoof.text);

  const created = await request("/api/donations", {
    method: "POST",
    token: donorToken,
    body: validBody,
  });
  assert.equal(created.status, 201, created.text);
  const data = created.json?.data as Record<string, unknown>;
  const requester = data.requester as Record<string, unknown>;
  assert.equal(requester.name, donorName);
  assert.equal(requester.email, donorEmail);
  assert.equal(requester.phone, donorPhone);
  assert.equal(data.status, "pending");
  ids.push(data.id as string);
});

test("invalid request data is rejected", async () => {
  const invalidBodies = [
    { ...validBody, bloodGroup: "Z+" },
    { ...validBody, district: "Dhaka", upazila: "Amtali" },
    { ...validBody, district: "Atlantis" },
    { ...validBody, donationDate: "2000-01-01" },
    { ...validBody, donationTime: "25:99" },
    { ...validBody, recipientName: "A" },
    { ...validBody, address: "Tiny" },
  ];
  for (const body of invalidBodies) {
    const response = await request("/api/donations", {
      method: "POST",
      token: donorToken,
      body,
    });
    assert.equal(response.status, 400, JSON.stringify(body));
  }
});

test("donating a pending request moves it to inprogress", async () => {
  ids.push(await createAs(donorToken));

  const donated = await request(`/api/donations/${ids[1]}/donate`, {
    method: "POST",
    token: otherDonorToken,
  });
  assert.equal(donated.status, 200, donated.text);
  assert.equal((donated.json?.data as { status: string }).status, "inprogress");

  const repeat = await request(`/api/donations/${ids[1]}/donate`, {
    method: "POST",
    token: otherDonorToken,
  });
  assert.equal(repeat.status, 409);
});

test("public list shows pending requests only with limited requester data", async () => {
  const response = await request("/api/donations");
  assert.equal(response.status, 200, response.text);
  const data = response.json?.data as {
    items: Record<string, unknown>[];
    total: number;
  };
  assert.equal(data.total, 1);
  assert.equal(data.items[0].id, ids[0]);
  assert.equal(data.items[0].status, "pending");
  const requester = data.items[0].requester as Record<string, unknown>;
  assert.equal(requester.name, donorName);
  assert.equal(requester.phone, donorPhone);
  assert.ok(requester.bloodGroup);
  assert.equal(requester.email, undefined);
});

test("authenticated users can view request details", async () => {
  const response = await request(`/api/donations/${ids[0]}`, {
    token: otherDonorToken,
  });
  assert.equal(response.status, 200, response.text);
  const data = response.json?.data as Record<string, unknown>;
  assert.equal(data.id, ids[0]);
  const requester = data.requester as Record<string, unknown>;
  assert.equal(requester.email, donorEmail);
});

test("own requests are paginated and filterable by status", async () => {
  ids.push(await createAs(donorToken));

  const firstPage = await request("/api/donations/mine?page=1&limit=2", {
    token: donorToken,
  });
  const first = firstPage.json?.data as {
    items: unknown[];
    total: number;
    page: number;
    limit: number;
  };
  assert.equal(firstPage.status, 200, firstPage.text);
  assert.equal(first.total, 3);
  assert.equal(first.items.length, 2);
  assert.equal(first.page, 1);
  assert.equal(first.limit, 2);

  const secondPage = await request("/api/donations/mine?page=2&limit=2", {
    token: donorToken,
  });
  assert.equal(
    (secondPage.json?.data as { items: unknown[] }).items.length,
    1
  );

  const inprogress = await request(
    "/api/donations/mine?status=inprogress",
    { token: donorToken }
  );
  assert.equal(
    (inprogress.json?.data as { total: number }).total,
    1
  );

  const other = await request("/api/donations/mine", {
    token: otherDonorToken,
  });
  assert.equal((other.json?.data as { total: number }).total, 0);
});

test("donors edit only their own pending requests", async () => {
  const foreign = await request(`/api/donations/mine/${ids[0]}`, {
    method: "PATCH",
    token: otherDonorToken,
    body: { recipientName: "Hacked" },
  });
  assert.equal(foreign.status, 403);

  const own = await request(`/api/donations/mine/${ids[0]}`, {
    method: "PATCH",
    token: donorToken,
    body: { recipientName: "Updated Recipient", donationTime: "14:00" },
  });
  assert.equal(own.status, 200, own.text);
  assert.equal(
    (own.json?.data as { recipientName: string }).recipientName,
    "Updated Recipient"
  );

  const inprogressEdit = await request(`/api/donations/mine/${ids[1]}`, {
    method: "PATCH",
    token: donorToken,
    body: { message: "Cannot edit in-progress" },
  });
  assert.equal(inprogressEdit.status, 409);

  const earlyDone = await request(`/api/donations/mine/${ids[0]}`, {
    method: "PATCH",
    token: donorToken,
    body: { status: "done" },
  });
  assert.equal(earlyDone.status, 409);
});

test("donors mark their own inprogress requests done or canceled", async () => {
  const done = await request(`/api/donations/mine/${ids[1]}`, {
    method: "PATCH",
    token: donorToken,
    body: { status: "done" },
  });
  assert.equal(done.status, 200, done.text);
  assert.equal((done.json?.data as { status: string }).status, "done");

  const terminalEdit = await request(`/api/donations/mine/${ids[1]}`, {
    method: "PATCH",
    token: donorToken,
    body: { message: "Cannot edit done" },
  });
  assert.equal(terminalEdit.status, 409);

  ids.push(await createAs(donorToken));
  const donated = await request(`/api/donations/${ids[3]}/donate`, {
    method: "POST",
    token: otherDonorToken,
  });
  assert.equal(donated.status, 200);

  const canceled = await request(`/api/donations/mine/${ids[3]}`, {
    method: "PATCH",
    token: donorToken,
    body: { status: "canceled" },
  });
  assert.equal(canceled.status, 200, canceled.text);
  assert.equal((canceled.json?.data as { status: string }).status, "canceled");
});

test("only admin/volunteer manage other users' request statuses", async () => {
  const donorAttempt = await request(`/api/donations/${ids[0]}/status`, {
    method: "PATCH",
    token: otherDonorToken,
    body: { status: "inprogress" },
  });
  assert.equal(donorAttempt.status, 403);

  const skipped = await request(`/api/donations/${ids[0]}/status`, {
    method: "PATCH",
    token: volunteerToken,
    body: { status: "done" },
  });
  assert.equal(skipped.status, 409);

  const claimed = await request(`/api/donations/${ids[0]}/status`, {
    method: "PATCH",
    token: volunteerToken,
    body: { status: "inprogress" },
  });
  assert.equal(claimed.status, 200, claimed.text);

  const completed = await request(`/api/donations/${ids[0]}/status`, {
    method: "PATCH",
    token: adminToken,
    body: { status: "done" },
  });
  assert.equal(completed.status, 200, completed.text);

  const afterTerminal = await request(`/api/donations/${ids[0]}/status`, {
    method: "PATCH",
    token: adminToken,
    body: { status: "canceled" },
  });
  assert.equal(afterTerminal.status, 409);
});

test("terminal requests cannot be deleted; foreign requests cannot be deleted", async () => {
  const terminal = await request(`/api/donations/mine/${ids[1]}`, {
    method: "DELETE",
    token: donorToken,
  });
  assert.equal(terminal.status, 409);

  const foreign = await request(`/api/donations/mine/${ids[2]}`, {
    method: "DELETE",
    token: otherDonorToken,
  });
  assert.equal(foreign.status, 403);

  const own = await request(`/api/donations/mine/${ids[2]}`, {
    method: "DELETE",
    token: donorToken,
  });
  assert.equal(own.status, 200, own.text);

  const detail = await request(`/api/donations/${ids[2]}`, {
    token: donorToken,
  });
  assert.equal(detail.status, 404);
});
