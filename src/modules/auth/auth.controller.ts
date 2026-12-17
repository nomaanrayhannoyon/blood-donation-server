import { fromNodeHeaders } from "better-auth/node";
import type { Request, Response } from "express";

import { getAuth } from "../../config/auth.js";
import { ApiError } from "../../utils/api-error.js";
import { asyncHandler } from "../../utils/async-handler.js";
import { UserModel } from "../user/user.model.js";
import { accessTokenTtl, signAccessToken } from "./jwt.js";

/** Exchange an active Better Auth session cookie for a short-lived API JWT. */
export const issueToken = asyncHandler(async (req: Request, res: Response) => {
  const session = await getAuth().api.getSession({
    headers: fromNodeHeaders(req.headers),
  });
  if (!session?.user) throw ApiError.unauthorized("Authentication required");

  const user = await UserModel.findById(session.user.id);
  if (!user) throw ApiError.unauthorized("User not found");
  if (user.status === "blocked") {
    throw ApiError.forbidden("This account is blocked");
  }

  const token = await signAccessToken({
    id: user._id.toHexString(),
    email: user.email,
    role: user.role,
    status: user.status,
  });

  res.status(200).json({
    success: true,
    token,
    tokenType: "Bearer",
    expiresIn: accessTokenTtl,
  });
});

/** Authorization probe used to verify role middleware; no business data. */
export const adminOnly = asyncHandler(async (req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    message: "Admin access granted",
    userId: req.auth?.user._id.toHexString(),
  });
});
