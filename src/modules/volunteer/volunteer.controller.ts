import type { Request, Response } from "express";

import { asyncHandler } from "../../utils/async-handler.js";
import * as adminService from "../admin/admin.service.js";
import { chartPeriodSchema } from "../admin/admin.validation.js";
import * as volunteerService from "./volunteer.service.js";

export const stats = asyncHandler(async (_req: Request, res: Response) => {
  res.status(200).json({ success: true, data: await volunteerService.getStats() });
});

export const charts = asyncHandler(async (req: Request, res: Response) => {
  const { period } = chartPeriodSchema.parse(req.query);
  res.status(200).json({ success: true, data: await adminService.getDonationChart(period) });
});
