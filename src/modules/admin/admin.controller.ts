import type { Request, Response } from "express";

import { asyncHandler } from "../../utils/async-handler.js";
import * as adminService from "./admin.service.js";
import {
  listUsersQuerySchema,
  setRoleSchema,
  setStatusSchema,
  userIdParamSchema,
} from "../user/user.validation.js";
import { chartPeriodSchema } from "./admin.validation.js";

export const stats = asyncHandler(async (_req: Request, res: Response) => {
  res.status(200).json({ success: true, data: await adminService.getStats() });
});

export const charts = asyncHandler(async (req: Request, res: Response) => {
  const { period } = chartPeriodSchema.parse(req.query);
  res.status(200).json({ success: true, data: await adminService.getDonationChart(period) });
});

export const listUsers = asyncHandler(async (req: Request, res: Response) => {
  const query = listUsersQuerySchema.parse(req.query);
  res.status(200).json({ success: true, data: await adminService.listUsers(query) });
});

export const updateRole = asyncHandler(async (req: Request, res: Response) => {
  const { id } = userIdParamSchema.parse(req.params);
  const { role } = setRoleSchema.parse(req.body);
  res.status(200).json({ success: true, data: await adminService.setRole(id, role) });
});

export const updateStatus = asyncHandler(async (req: Request, res: Response) => {
  const { id } = userIdParamSchema.parse(req.params);
  const { status } = setStatusSchema.parse(req.body);
  res.status(200).json({ success: true, data: await adminService.setStatus(id, status) });
});
