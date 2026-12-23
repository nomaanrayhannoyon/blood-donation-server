# VitalDrop API

Express + TypeScript backend for the VitalDrop blood donation application. Uses MongoDB (Mongoose), Better Auth for sessions, and HS256 JWTs for protected APIs.

## Setup

```bash
npm install
cp .env.example .env    # fill in real values
npm run dev             # http://localhost:5000/api/health
```

Required environment variables: `NODE_ENV`, `PORT`, `MONGODB_URI`, `CLIENT_URL`, `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET` (≥32 chars), `JWT_SECRET` (≥32 chars). Optional integrations: `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_IS_LIVE`, `SSLCOMMERZ_API_URL` (staging/tests only), `OPENAI_API_KEY`, `OPENAI_MODEL`, `IMGBB_API_KEY`, `IMGBB_API_URL` (staging/tests only).

The MongoDB adapter reuses the Mongoose connection. Standalone MongoDB runs without transactions; use a replica set and pass the native client to `mongodbAdapter(db, { client })` if you need transactional writes.

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Development server with `tsx watch` |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run compiled server |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript check |
| `npm test` | Integration tests using in-memory MongoDB |

## API

Public: `/api/health`, Better Auth `/api/auth/sign-up/email`, `/sign-in/email`, `/sign-out`, `/get-session`, `/ok`; `GET /api/donations`, `GET /api/users/donors`, `GET /api/funding`, `/api/funding/stats`, `POST /api/contact` (rate limited), `POST /api/upload/avatar` (registration uploads, 5/min).

Authenticated: `POST /api/auth/token`, `GET /api/auth/me`, `GET/PATCH /api/users/me`, donation `POST /`, `GET /mine`, `PATCH/DELETE /mine/:id`, `POST /:id/donate`, `GET /:id`, `POST /api/funding/checkout`, `POST /api/funding/verify`, `POST /api/chat`, `POST /api/upload/avatar` (20/min). Gateway callbacks (signature-verified): `POST /api/funding/success`, `/fail`, `/cancel`, `/ipn`.

Admin: `/api/admin/stats`, `/api/admin/users`, `PATCH /api/admin/users/:id/role`, `/status`.
Admin/Volunteer: `GET /api/donations/all`, `PATCH /api/donations/:id/status`, `GET /api/volunteer/stats`.

All responses use `{ success: true, data }`; errors use `{ success: false, message, details? }`.

## Deployment

Build with `npm run build`, then `npm start` behind a reverse proxy that terminates TLS. Set `NODE_ENV=production` for secure cookies and HSTS. Configure `CLIENT_URL` and `BETTER_AUTH_URL` to the deployed origins and add them to `trustedOrigins`. External services (SSLCommerz, OpenAI) are optional at startup but their endpoints return 503 if unconfigured. Rate limits apply to `/api/auth`, `/api/chat`, `/api/contact`, `/api/funding/checkout`, `/api/funding/verify` and `/api/upload/avatar`. Outbound SSLCommerz, OpenAI/OpenRouter and ImageBB calls have an 8-second timeout and return 504 on timeout (502 on other network failures). `OPENAI_API_KEY` values beginning with `sk-or-` are automatically routed to OpenRouter's OpenAI-compatible endpoint; `OPENAI_API_URL` can override the endpoint explicitly.
