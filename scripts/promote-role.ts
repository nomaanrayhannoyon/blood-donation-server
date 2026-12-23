/**
 * One-time, server-side role promotion utility.
 *
 * Never expose this as an HTTP endpoint. It connects using your private
 * MONGODB_URI, requires the target email and an explicit confirmation flag,
 * and only changes the `role` field of an existing active user. It never
 * creates users, sets passwords, prints secrets, or grants default access.
 *
 * Example:
 *   ADMIN_EMAIL=you@example.com CONFIRM_PROMOTE=YES npm run promote:role -- --role admin
 */
import "dotenv/config";
import mongoose from "mongoose";

const ALLOWED_ROLES = ["admin", "volunteer", "donor"] as const;
type Role = (typeof ALLOWED_ROLES)[number];

const usage = [
  "Usage: ADMIN_EMAIL=<registered-email> CONFIRM_PROMOTE=YES npm run promote:role -- --role <admin|volunteer|donor>",
  "  MONGODB_URI is read from the process environment or server/.env (never hardcoded).",
  "  The target account must already be registered and active.",
].join("\n");

function fail(message: string): never {
  console.error(`ERROR: ${message}\n\n${usage}`);
  process.exit(1);
}

function parseRole(): Role {
  const flag = process.argv.find((arg) => arg.startsWith("--role="))?.slice("--role=".length);
  const raw = (flag ?? process.env.TARGET_ROLE ?? "admin").trim().toLowerCase();
  if (!ALLOWED_ROLES.includes(raw as Role)) {
    fail(`Invalid role "${raw}". Allowed roles: ${ALLOWED_ROLES.join(", ")}`);
  }
  return raw as Role;
}

async function main(): Promise<void> {
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    console.log(usage);
    return;
  }

  const email = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail("ADMIN_EMAIL must be a valid registered email address");
  }
  if (process.env.CONFIRM_PROMOTE !== "YES") {
    fail("Set CONFIRM_PROMOTE=YES to confirm this role change");
  }

  const uri = process.env.MONGODB_URI;
  if (!uri) fail("MONGODB_URI is not configured in the environment or server/.env");

  const role = parseRole();
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    const users = mongoose.connection.db.collection("user");
    const existing = await users.findOne(
      { email },
      { projection: { email: 1, name: 1, role: 1, status: 1 } }
    );
    if (!existing) fail(`No registered account found for ${email}`);
    if (existing.status === "blocked") fail(`Account ${email} is blocked; unblock it first`);

    const updatedAt = new Date();
    const result = await users.findOneAndUpdate(
      { _id: existing._id, status: { $ne: "blocked" } },
      { $set: { role, updatedAt } },
      { returnDocument: "after", projection: { email: 1, name: 1, role: 1, status: 1 } }
    );
    if (!result) fail(`Account ${email} could not be updated`);

    console.log(
      JSON.stringify(
        {
          email: result.email,
          name: result.name,
          status: result.status,
          previousRole: existing.role,
          role: result.role,
          updatedAt: updatedAt.toISOString(),
        },
        null,
        2
      )
    );
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("Promotion failed:", error instanceof Error ? error.message : "Unknown error");
  process.exit(1);
});
