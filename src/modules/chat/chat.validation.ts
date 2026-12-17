import { z } from "zod";

export const chatSchema = z
  .object({
    message: z.string().trim().min(1).max(2000),
  })
  .strict();

export type ChatInput = z.infer<typeof chatSchema>;
