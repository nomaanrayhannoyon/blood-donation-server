import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, before, test } from "node:test";

import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

let mongo: MongoMemoryServer;
let uri: string;

function runScript(env: Record<string, string>): { status: number; stdout: string; stderr: string } {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) clean[key] = value;
  }
  delete clean.ADMIN_EMAIL;
  delete clean.CONFIRM_PROMOTE;
  delete clean.MONGODB_URI;
  delete clean.TARGET_ROLE;
  Object.assign(clean, env);

  try {
    const stdout = execFileSync(
      process.execPath,
      ["--import", "tsx", "scripts/promote-role.ts", ...(env.__args ?? "").split(" ").filter(Boolean)],
      { cwd: process.cwd(), env: clean, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
    );
    return { status: 0, stdout, stderr: "" };
  } catch (error) {
    const failure = error as { status?: number; stdout?: string; stderr?: string };
    return {
      status: failure.status ?? 1,
      stdout: String(failure.stdout ?? ""),
      stderr: String(failure.stderr ?? ""),
    };
  }
}

before(async () => {
  mongo = await MongoMemoryServer.create();
  uri = mongo.getUri("promote-role-test");
  await mongoose.connect(uri);
  await mongoose.connection.db.collection("user").insertMany([
    { email: "owner@test.com", name: "Owner", role: "donor", status: "active" },
    { email: "blocked@test.com", name: "Blocked", role: "donor", status: "blocked" },
  ]);
});

after(async () => {
  if (mongoose.connection.readyState === 1) await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test("promotion requires explicit confirmation and an active registered user", () => {
  const missingConfirm = runScript({ MONGODB_URI: uri, ADMIN_EMAIL: "owner@test.com" });
  assert.equal(missingConfirm.status, 1);
  assert.match(missingConfirm.stderr, /CONFIRM_PROMOTE=YES/);

  const unknown = runScript({
    MONGODB_URI: uri,
    ADMIN_EMAIL: "nobody@test.com",
    CONFIRM_PROMOTE: "YES",
  });
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /No registered account found/);

  const blocked = runScript({
    MONGODB_URI: uri,
    ADMIN_EMAIL: "blocked@test.com",
    CONFIRM_PROMOTE: "YES",
  });
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /is blocked/);
});

test("promotes an active account to admin and volunteer without touching credentials", async () => {
  const toAdmin = runScript({
    MONGODB_URI: uri,
    ADMIN_EMAIL: "owner@test.com",
    CONFIRM_PROMOTE: "YES",
  });
  assert.equal(toAdmin.status, 0, toAdmin.stderr);
  const result = JSON.parse(toAdmin.stdout) as { email: string; previousRole: string; role: string };
  assert.equal(result.email, "owner@test.com");
  assert.equal(result.previousRole, "donor");
  assert.equal(result.role, "admin");

  const toVolunteer = runScript({
    MONGODB_URI: uri,
    ADMIN_EMAIL: "owner@test.com",
    CONFIRM_PROMOTE: "YES",
    __args: "--role=volunteer",
  });
  assert.equal(toVolunteer.status, 0, toVolunteer.stderr);
  assert.equal(JSON.parse(toVolunteer.stdout).role, "volunteer");

  const stored = await mongoose.connection.db.collection("user").findOne({ email: "owner@test.com" });
  assert.equal(stored?.role, "volunteer");
  assert.equal(stored?.status, "active");
  assert.equal(stored?.password, undefined, "script must not create or alter passwords");
});
