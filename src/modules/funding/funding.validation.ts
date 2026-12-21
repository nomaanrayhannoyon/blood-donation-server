import { z } from "zod";

/** The only supported gateway. Amount is always BDT. */
export const createFundingSchema = z
  .object({
    amount: z.number().positive().max(1_000_000),
    method: z.literal("sslcommerz"),
  })
  .strict();

/** Client JSON verification: strict, so unexpected keys cannot be smuggled in. */
export const verifyFundingSchema = z
  .object({
    val_id: z.string().trim().min(1),
    tran_id: z.string().trim().min(1),
    amount: z.coerce.number().positive().optional(),
    currency: z.string().trim().optional(),
    status: z.string().trim().optional(),
    verify_key: z.string().trim().optional(),
  })
  .strict();

/**
 * Gateway callbacks include many extra fields (customer, product, etc.). These
 * schemas strip unknown keys instead of rejecting them; required security
 * fields are still validated.
 */
export const successCallbackSchema = z.object({
  val_id: z.string().trim().min(1),
  tran_id: z.string().trim().min(1),
  amount: z.coerce.number().positive().optional(),
  currency: z.string().trim().optional(),
  status: z.string().trim().optional(),
  verify_key: z.string().trim().optional(),
});

export const failureCallbackSchema = z.object({
  tran_id: z.string().trim().min(1),
  val_id: z.string().trim().optional(),
  amount: z.coerce.number().positive().optional(),
  currency: z.string().trim().optional(),
  status: z.string().trim().min(1),
  verify_key: z.string().trim().min(1),
});

export const ipnSchema = z.object({
  tran_id: z.string().trim().min(1),
  val_id: z.string().trim().min(1),
  amount: z.coerce.number().positive(),
  currency: z.string().trim(),
  status: z.string().trim().min(1),
  verify_key: z.string().trim().min(1),
});

export const listFundingQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
});

export type CreateFundingInput = z.infer<typeof createFundingSchema>;
export type VerifyFundingInput = z.infer<typeof verifyFundingSchema>;
export type SuccessCallbackInput = z.infer<typeof successCallbackSchema>;
export type FailureCallbackInput = z.infer<typeof failureCallbackSchema>;
export type IpnInput = z.infer<typeof ipnSchema>;
export type ListFundingQuery = z.infer<typeof listFundingQuerySchema>;
