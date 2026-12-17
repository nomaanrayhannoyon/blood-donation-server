import type { Request, Response } from "express";

import { ApiError } from "../../utils/api-error.js";
import { asyncHandler } from "../../utils/async-handler.js";
import * as fundingService from "./funding.service.js";
import {
  createFundingSchema,
  listFundingQuerySchema,
  verifyFundingSchema,
} from "./funding.validation.js";

export const listFunding = asyncHandler(async (req: Request, res: Response) => {
  const query = listFundingQuerySchema.parse(req.query);
  res.status(200).json({ success: true, data: await fundingService.listFunding(query) });
});

export const stats = asyncHandler(async (_req: Request, res: Response) => {
  res.status(200).json({ success: true, data: await fundingService.getFundingStats() });
});

export const checkout = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) throw ApiError.unauthorized("Authentication required");
  const input = createFundingSchema.parse(req.body);
  res.status(200).json({
    success: true,
    data: await fundingService.createCheckout(req.auth.user, input),
  });
});

export const verify = asyncHandler(async (req: Request, res: Response) => {
  const input = verifyFundingSchema.parse(req.body);
  res.status(200).json({
    success: true,
    data: await fundingService.verifyPayment(input),
  });
});

export const ipn = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as Record<string, string>;
  if (!body.tran_id || !body.val_id) throw ApiError.badRequest("Invalid IPN payload");
  const result = await fundingService.verifyPayment({
    method: "sslcommerz",
    reference: body.val_id,
    transactionId: body.tran_id,
  });
  res.status(200).json({ success: true, data: result });
});
