# Admin & Volunteer Account Setup (Server-Side Only)

VitalDrop has **no default admin credentials** and **no public "become admin" endpoint**.
Registration always assigns `role: "donor"` in the Better Auth `databaseHooks` before
the user document is created. Admin and volunteer permissions are granted only by
an explicit, server-side role change on an existing active account.

## 1. Register your own account

1. Open the client (`http://localhost:3000/register` locally, or your Vercel URL).
2. Register with **your own email and password** (minimum 8 characters).
3. You are automatically assigned the `donor` role.

## 2. Inspect existing roles (optional, read-only)

Using the same `MONGODB_URI` that the API uses:

```js
db.user.aggregate([
  { $group: { _id: { role: "$role", status: "$status" }, count: { $sum: 1 } } }
])
```

Passwords are stored as Better Auth hashes and are never printed or modified by this workflow.

## 3. Promote your account to Admin (one-time, non-public)

Run the CLI **only on a trusted machine** with the private `MONGODB_URI` of the
database used by the API (local MongoDB for local dev, or the same MongoDB Atlas
cluster/database configured on Render). The script reads `.env` automatically and
never writes or prints connection strings or passwords.

**PowerShell (Windows):**

```powershell
$env:ADMIN_EMAIL = "you@example.com"
$env:CONFIRM_PROMOTE = "YES"
npm run promote:role -- --role admin
```

**Bash (macOS / Linux):**

```bash
ADMIN_EMAIL=you@example.com CONFIRM_PROMOTE=YES npm run promote:role -- --role admin
```

If you are targeting a different database than `server/.env`, set `MONGODB_URI`
in the shell session first. The script:

- requires `ADMIN_EMAIL` of an **already registered, active** user;
- requires `CONFIRM_PROMOTE=YES` to prevent accidental changes;
- accepts `--role admin|volunteer|donor` (default `admin`);
- updates only `role` and `updatedAt`, then prints a sanitized JSON summary.

Example output:

```json
{
  "email": "you@example.com",
  "name": "Your Name",
  "status": "active",
  "previousRole": "donor",
  "role": "admin",
  "updatedAt": "2026-12-23T10:00:00.000Z"
}
```

## 4. Sign in and verify

1. Open `/login` and enter the **same email and password** you registered with.
2. Role is read from the authenticated database user on the server, so you are
   redirected automatically to `/dashboard/admin`.
3. Verify `/dashboard/admin`, `/dashboard/admin/users`, and `/dashboard/admin/requests`.

## 5. Promote Volunteers and manage roles

- **From the Admin UI:** `/dashboard/admin/users` → promote a donor to
  `volunteer` or `admin`, demote back to `donor`, or block/unblock accounts.
- **From the CLI:** use `npm run promote:role -- --role volunteer` (or `--role donor`
  to revoke elevated access). Volunteers sign in through the same `/login` form and
  land on `/dashboard/volunteer`; they can view all requests and update statuses only.

All protected API routes reload the user's role and `status` from MongoDB on every
request, so role changes and blocks take effect immediately — even for existing
sessions or previously issued JWTs.

## Security notes

- Keep `MONGODB_URI`, `BETTER_AUTH_SECRET`, and `JWT_SECRET` in private `.env` or
  Render environment variables. Never put them in `NEXT_PUBLIC_*` or Git.
- Do not expose `scripts/promote-role.ts` as an HTTP route or schedule it publicly.
- Never share or hardcode passwords. Each user signs in with credentials they chose.
