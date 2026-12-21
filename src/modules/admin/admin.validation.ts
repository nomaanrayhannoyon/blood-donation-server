import { z } from "zod";

export const chartPeriodSchema = z.object({
  period: z.enum(["daily", "weekly", "monthly"]).default("daily"),
});

export type ChartPeriod = z.infer<typeof chartPeriodSchema>["period"];
