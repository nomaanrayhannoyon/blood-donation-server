import type { Request, Response } from "express";

import { asyncHandler } from "../../utils/async-handler.js";
import * as volunteerService from "./volunteer.service.js";

export const stats = asyncHandler(async (_req: Request, res: Response) => {
  res.status(200).json({ success: true, data: await volunteerService.getStats() });
});
