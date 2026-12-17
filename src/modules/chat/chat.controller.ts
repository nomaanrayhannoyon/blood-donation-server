import type { Request, Response } from "express";

import { asyncHandler } from "../../utils/async-handler.js";
import { askAssistant } from "./chat.service.js";
import { chatSchema } from "./chat.validation.js";

export const chat = asyncHandler(async (req: Request, res: Response) => {
  const input = chatSchema.parse(req.body);
  res.status(200).json({ success: true, data: { message: await askAssistant(input) } });
});
