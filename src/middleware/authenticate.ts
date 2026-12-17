import type { NextFunction, Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import mongoose from "mongoose";

import { getAuth } from "../config/auth.js";
import { verifyAccessToken } from "../modules/auth/jwt.js";
import { UserModel } from "../modules/user/user.model.js";
import type { UserRole } from "../modules/user/user.types.js";
import { ApiError } from "../utils/api-error.js";
import { asyncHandler } from "../utils/async-handler.js";

/**
 * Accepts either a Bearer access token or a Better Auth session cookie.
 * The current user is reloaded from the database so role changes and blocks
 * take effect immediately, even if a JWT was issued earlier.
 */
export const authenticate = asyncHandler(
  async (req: Request, _res: Response, next: NextFunction) => {
    let userId: string | null = null;
    let via: "jwt" | "session" = "jwt";

    const authorization = req.headers.authorization;
    if (authorization?.startsWith("Bearer ")) {
      const claims = await verifyAccessToken(authorization.slice(7).trim());
      userId = claims.sub;
    } else {
      const session = await getAuth().api.getSession({
        headers: fromNodeHeaders(req.headers),
      });
      if (session?.user) {
        userId = session.user.id;
        via = "session";
      }
    }

    if (!userId || !mongoose.isValidObjectId(userId)) {
      throw ApiError.unauthorized("Authentication required");
    }

    const user = await UserModel.findById(userId);
    if (!user) throw ApiError.unauthorized("User not found");
    if (user.status === "blocked") {
      throw ApiError.forbidden("This account is blocked");
    }

    req.auth = { user, via };
    next();
  }
);

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(ApiError.unauthorized("Authentication required"));
      return;
    }
    if (!roles.includes(req.auth.user.role)) {
      next(ApiError.forbidden("Insufficient permissions for this role"));
      return;
    }
    next();
  };
}
