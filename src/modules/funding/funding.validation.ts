import { z } from "zod";

export const createFundingSchema = z
  .object({
    amount: z.number().positive().max(1_000_000),
    method: z.enum(["stripe", "sslcommerz"]),
  })
  .strict();

export const verifyFundingSchema = z
  .object({
    method: z.enum(["stripe", "sslcommerz"]),
    reference: z.string().trim().min(1),
    transactionId: z.string().trim().min(1).optional(),
  })
  .strict();

export const listFundingQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
});

export type CreateFundingInput = z.infer<typeof createFundingSchema>;
export type VerifyFundingInput = z.infer<typeof verifyFundingSchema>;
export type ListFundingQuery = z.infer<typeof listFundingQuerySchema>;
