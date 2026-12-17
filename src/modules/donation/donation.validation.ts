import { z } from "zod";

import {
  isValidDistrict,
  isValidUpazilaForDistrict,
} from "../../constants/locations.js";
import { DONATION_STATUSES } from "../../constants/donation.js";
import { BLOOD_GROUPS } from "../../constants/user.js";

const objectIdSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, "Invalid donation request id");

export const donationIdParamSchema = z.object({ id: objectIdSchema });

const isoDateSchema = z.coerce
  .date()
  .refine((date) => !Number.isNaN(date.getTime()), "Invalid date");

function startOfToday(): Date {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
}

/** Single source of truth for the field validators used by create and update. */
const donationFields = {
  recipientName: z.string().trim().min(2).max(100),
  district: z.string().trim().min(1),
  upazila: z.string().trim().min(1),
  bloodGroup: z.enum(BLOOD_GROUPS),
  donationDate: isoDateSchema.refine(
    (date) => date >= startOfToday(),
    "Donation date cannot be in the past"
  ),
  donationTime: z
    .string()
    .trim()
    .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm (24-hour) time format"),
  hospital: z.string().trim().min(2).max(150),
  address: z.string().trim().min(5).max(300),
  message: z.string().trim().max(1000).nullable().optional(),
};

function refineLocation(
  value: { district?: string | null; upazila?: string | null },
  ctx: z.RefinementCtx
): void {
  if (value.district && !isValidDistrict(value.district)) {
    ctx.addIssue({
      code: "custom",
      path: ["district"],
      message: "Unknown district",
    });
  }
  if (value.upazila && !value.district) {
    ctx.addIssue({
      code: "custom",
      path: ["upazila"],
      message: "District is required when upazila is provided",
    });
  } else if (
    value.district &&
    value.upazila &&
    !isValidUpazilaForDistrict(value.upazila, value.district)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["upazila"],
      message: "Upazila does not belong to the selected district",
    });
  }
}

/** Requester identity, requesterId and status are never accepted from input. */
export const createDonationRequestSchema = z
  .object(donationFields)
  .strict()
  .superRefine(refineLocation);

/**
 * A donor may only mark their own in-progress request as done or canceled.
 * Field edits remain available while the request is pending.
 */
export const updateDonationRequestSchema = z
  .object({
    recipientName: donationFields.recipientName.optional(),
    district: donationFields.district.optional(),
    upazila: donationFields.upazila.optional(),
    bloodGroup: donationFields.bloodGroup.optional(),
    donationDate: donationFields.donationDate.optional(),
    donationTime: donationFields.donationTime.optional(),
    hospital: donationFields.hospital.optional(),
    address: donationFields.address.optional(),
    message: donationFields.message,
    status: z.enum(["done", "canceled"]).optional(),
  })
  .strict()
  .superRefine(refineLocation);

/** Admin/volunteer status management for any request. */
export const manageDonationStatusSchema = z
  .object({ status: z.enum(DONATION_STATUSES) })
  .strict();

export const listDonationRequestsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  status: z.enum(DONATION_STATUSES).optional(),
  district: z.string().trim().min(1).optional(),
  bloodGroup: z.enum(BLOOD_GROUPS).optional(),
});

export type CreateDonationRequestInput = z.infer<
  typeof createDonationRequestSchema
>;
export type UpdateDonationRequestInput = z.infer<
  typeof updateDonationRequestSchema
>;
export type ManageDonationStatusInput = z.infer<
  typeof manageDonationStatusSchema
>;
export type ListDonationRequestsQuery = z.infer<
  typeof listDonationRequestsQuerySchema
>;
