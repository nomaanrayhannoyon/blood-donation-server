import type { Request, Response } from "express";

import { asyncHandler } from "../../utils/async-handler.js";
import * as statsService from "./stats.service.js";

export const publicStats = asyncHandler(async (_req: Request, res: Response) => {
  res.status(200).json({ success: true, data: await statsService.getPublicStats() });
});
