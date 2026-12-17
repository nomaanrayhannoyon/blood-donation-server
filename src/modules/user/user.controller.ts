import type { Request, Response } from "express";

import { ApiError } from "../../utils/api-error.js";
import { asyncHandler } from "../../utils/async-handler.js";
import * as userService from "./user.service.js";
import {
  listDonorsQuerySchema,
  listUsersQuerySchema,
  setRoleSchema,
  setStatusSchema,
  updateProfileSchema,
  userIdParamSchema,
} from "./user.validation.js";

/** Handlers for the authenticated donor profile endpoints. */
export const getMe = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) throw ApiError.unauthorized("Authentication required");
  res.status(200).json({ success: true, data: userService.toPublicUser(req.auth.user) });
});

export const updateMe = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) throw ApiError.unauthorized("Authentication required");
  const input = updateProfileSchema.parse(req.body);
  const data = await userService.updateProfile(
    req.auth.user._id.toHexString(),
    input
  );
  res.status(200).json({ success: true, data });
});

export const listDonors = asyncHandler(async (req: Request, res: Response) => {
  const query = listDonorsQuerySchema.parse(req.query);
  res.status(200).json({ success: true, data: await userService.listDonors(query) });
});

export const getUser = asyncHandler(async (req: Request, res: Response) => {
  const { id } = userIdParamSchema.parse(req.params);
  const user = await userService.findById(id);
  if (!user) throw ApiError.notFound("User not found");
  res.status(200).json({ success: true, data: userService.toPublicUser(user) });
});

export const listUsers = asyncHandler(async (req: Request, res: Response) => {
  const query = listUsersQuerySchema.parse(req.query);
  res.status(200).json({ success: true, data: await userService.listUsers(query) });
});

export const updateProfile = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = userIdParamSchema.parse(req.params);
    const input = updateProfileSchema.parse(req.body);
    res
      .status(200)
      .json({ success: true, data: await userService.updateProfile(id, input) });
  }
);

export const setRole = asyncHandler(async (req: Request, res: Response) => {
  const { id } = userIdParamSchema.parse(req.params);
  const { role } = setRoleSchema.parse(req.body);
  res
    .status(200)
    .json({ success: true, data: await userService.updateRole(id, role) });
});

export const setStatus = asyncHandler(async (req: Request, res: Response) => {
  const { id } = userIdParamSchema.parse(req.params);
  const { status } = setStatusSchema.parse(req.body);
  res
    .status(200)
    .json({ success: true, data: await userService.updateStatus(id, status) });
});
