import type { Request, Response } from "express";

import { asyncHandler } from "../../utils/async-handler.js";
import * as contactService from "./contact.service.js";
import { createContactSchema } from "./contact.validation.js";

export const submit = asyncHandler(async (req: Request, res: Response) => {
  const input = createContactSchema.parse(req.body);
  res.status(201).json({ success: true, data: await contactService.createMessage(input) });
});
