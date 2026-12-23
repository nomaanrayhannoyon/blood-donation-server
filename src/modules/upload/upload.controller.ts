import type { Request, Response } from "express";

import { asyncHandler } from "../../utils/async-handler.js";
import { z } from "zod";

import * as uploadService from "./upload.service.js";

const avatarSchema = z.object({ image: z.string().min(1) }).strict();

export const uploadAvatar = asyncHandler(async (req: Request, res: Response) => {
  const { image } = avatarSchema.parse(req.body);
  res.status(200).json({ success: true, data: await uploadService.uploadAvatar(image) });
});
