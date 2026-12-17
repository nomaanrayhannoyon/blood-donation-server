import { SignJWT, jwtVerify, type JWTPayload } from "jose";

import { USER_ROLES, USER_STATUSES } from "../../constants/user.js";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/api-error.js";

const secretKey = new TextEncoder().encode(env.JWT_SECRET);
const issuer = env.BETTER_AUTH_URL;
const audience = "vitaldrop-api";
const expiresInSeconds = 15 * 60;

export interface AccessTokenClaims extends JWTPayload {
  sub: string;
  email: string;
  role: string;
  status: string;
}

export interface AccessTokenSubject {
  id: string;
  email: string;
  role: string;
  status: string;
}

export async function signAccessToken(subject: AccessTokenSubject): Promise<string> {
  return new SignJWT({
    email: subject.email,
    role: subject.role,
    status: subject.status,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(subject.id)
    .setIssuedAt()
    .setIssuer(issuer)
    .setAudience(audience)
    .setExpirationTime(`${expiresInSeconds}s`)
    .sign(secretKey);
}

export async function verifyAccessToken(token: string): Promise<AccessTokenClaims> {
  try {
    const { payload } = await jwtVerify(token, secretKey, {
      algorithms: ["HS256"],
      issuer,
      audience,
    });

    const { sub, email, role, status } = payload;
    if (
      typeof sub !== "string" ||
      typeof email !== "string" ||
      typeof role !== "string" ||
      !USER_ROLES.includes(role as (typeof USER_ROLES)[number]) ||
      typeof status !== "string" ||
      !USER_STATUSES.includes(status as (typeof USER_STATUSES)[number])
    ) {
      throw new Error("Invalid token claims");
    }

    return payload as AccessTokenClaims;
  } catch {
    throw ApiError.unauthorized("Invalid or expired access token");
  }
}

export const accessTokenTtl = expiresInSeconds;
