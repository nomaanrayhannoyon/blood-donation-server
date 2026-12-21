import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";

import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.PORT = "5400";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.BETTER_AUTH_URL = "http://localhost:5400";
process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-chars";
process.env.JWT_SECRET = "test-jwt-secret-at-least-32-chars-long";

const baseUrl = "http://localhost:5400";
type Mongoose = typeof import("mongoose").default;
type UserModelType = typeof import("../src/modules/user/user.model.js").UserModel;
type Sign = typeof import("../src/modules/auth/jwt.js").signAccessToken;

let mongo: MongoMemoryServer;
let server: Server;
let mongoose: Mongoose;
let UserModel: UserModelType;
let sign: Sign;
let token = "";

async function get(path: string, withAuth = true) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: withAuth ? { Authorization: `Bearer ${token}`, Origin: process.env.CLIENT_URL as string } : {},
  });
  return { status: response.status, json: (await response.json()) as Record<string, unknown> };
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri("directory-test");
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(process.env.MONGODB_URI as string);
  UserModel = (await import("../src/modules/user/user.model.js")).UserModel;
  sign = (await import("../src/modules/auth/jwt.js")).signAccessToken;

  const { createApp } = await import("../src/app.js");
  const app = createApp();
  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(5400, () => resolve(listener));
  });

  const user = await UserModel.create({ name: "Searcher", email: "searcher@test.com", role: "volunteer" });
  token = await sign({ id: user._id.toHexString(), email: user.email, role: user.role, status: user.status });

  await UserModel.create([
    { name: "Donor Dhaka", email: "d1@test.com", role: "donor", status: "active", bloodGroup: "O+", district: "Dhaka", upazila: "Dhamrai", phone: "01711111111" },
    { name: "Donor Sylhet", email: "d2@test.com", role: "donor", status: "active", bloodGroup: "A+", district: "Sylhet", upazila: "Bishwanath" },
    { name: "Blocked Donor", email: "d3@test.com", role: "donor", status: "blocked", bloodGroup: "O+", district: "Dhaka", upazila: "Dhamrai" },
    { name: "Admin User", email: "a@test.com", role: "admin", status: "active", bloodGroup: "O+", district: "Dhaka", upazila: "Dhamrai" },
  ]);
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  if (mongoose) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("donor search is public", async () => {
  assert.equal((await get("/api/users/donors", false)).status, 200);
});

test("profile endpoints remain protected", async () => {
  assert.equal((await get("/api/users/me", false)).status, 401);
  assert.equal((await get("/api/users/me")).status, 200);
});

test("donor search filters by blood group, district and upazila", async () => {
  const all = await get("/api/users/donors", false);
  assert.equal(all.status, 200);
  assert.equal((all.json.data as { total: number }).total, 2, "only active donors are listed");

  const filtered = await get("/api/users/donors?bloodGroup=O%2B&district=Dhaka&upazila=Dhamrai", false);
  const data = filtered.json.data as { total: number; items: Record<string, unknown>[] };
  assert.equal(data.total, 1);
  assert.equal(data.items[0].name, "Donor Dhaka");
  assert.equal(data.items[0].phone, "01711111111");
  assert.equal(data.items[0].email, undefined, "email is not exposed");
});
