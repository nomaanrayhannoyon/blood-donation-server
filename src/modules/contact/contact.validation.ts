import { z } from "zod";

export const createContactSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254),
    subject: z.union([z.string().trim().min(2).max(200), z.literal("")]).optional(),
    message: z.string().trim().min(10).max(2000),
  })
  .strict();

export type CreateContactInput = z.infer<typeof createContactSchema>;
