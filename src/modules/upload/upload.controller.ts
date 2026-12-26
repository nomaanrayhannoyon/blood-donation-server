import type { Request, Response } from "express";

import { asyncHandler } from "../../utils/async-handler.js";

import * as uploadService from "./upload.service.js";

export const uploadAvatar = asyncHandler(async (req: Request, res: Response) => {
  const { image } = req.body;
  // If no image provided, use null (will use default avatar)
  const parsedImage = image && typeof image === "string" ? image : null;
  res.status(200).json({ success: true, data: await uploadService.uploadAvatar(parsedImage) });
});
