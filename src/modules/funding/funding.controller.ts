import type { Request, Response } from "express";

import { env } from "../../config/env.js";
import { ApiError } from "../../utils/api-error.js";
import { asyncHandler } from "../../utils/async-handler.js";
import * as fundingService from "./funding.service.js";
import {
  createFundingSchema,
  failureCallbackSchema,
  ipnSchema,
  listFundingQuerySchema,
  successCallbackSchema,
  verifyFundingSchema,
} from "./funding.validation.js";

interface CallbackFields {
  tran_id?: string;
  val_id?: string;
  verify_key?: string;
}

function redirect(res: Response, status: string, fields: CallbackFields = {}): void {
  const base = env.CLIENT_URL.replace(/\/+$/, "");
  const query = new URLSearchParams({ status });
  if (fields.tran_id) query.set("tran_id", fields.tran_id);
  if (fields.val_id) query.set("val_id", fields.val_id);
  if (fields.verify_key) query.set("verify_key", fields.verify_key);
  res.redirect(`${base}/dashboard/funding?${query.toString()}`);
}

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

/** JSON verification endpoint used by the client. Ownership is enforced here. */
export const verify = asyncHandler(async (req: Request, res: Response) => {
  if (!req.auth) throw ApiError.unauthorized("Authentication required");
  const input = verifyFundingSchema.parse(req.body);
  res.status(200).json({
    success: true,
    data: await fundingService.verifyPayment(
      input,
      req.auth.user._id.toHexString()
    ),
  });
});

/** SSLCommerz success callback: validate server-to-server, then redirect. */
export const success = asyncHandler(async (req: Request, res: Response) => {
  const input = successCallbackSchema.parse(req.body);
  try {
    await fundingService.verifyPayment(input);
    redirect(res, "success", input);
  } catch {
    redirect(res, "error", { tran_id: input.tran_id });
  }
});

export const fail = asyncHandler(async (req: Request, res: Response) => {
  const input = failureCallbackSchema.parse(req.body);
  try {
    await fundingService.markFailed(input);
    redirect(res, "failed", input);
  } catch {
    redirect(res, "error", { tran_id: input.tran_id });
  }
});

export const cancel = asyncHandler(async (req: Request, res: Response) => {
  const input = failureCallbackSchema.parse(req.body);
  try {
    await fundingService.markCanceled(input);
    redirect(res, "cancelled", input);
  } catch {
    redirect(res, "error", { tran_id: input.tran_id });
  }
});

/** IPN is machine-to-machine: JSON response, no redirect. */
export const ipn = asyncHandler(async (req: Request, res: Response) => {
  const input = ipnSchema.parse(req.body);
  res.status(200).json({ success: true, data: await fundingService.handleIpn(input) });
});
