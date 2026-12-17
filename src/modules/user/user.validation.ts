import { z } from "zod";

import {
  isValidDistrict,
  isValidUpazilaForDistrict,
} from "../../constants/locations.js";
import { BLOOD_GROUPS, USER_ROLES, USER_STATUSES } from "../../constants/user.js";

const objectIdSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, "Invalid user id");

export const userIdParamSchema = z.object({ id: objectIdSchema });

export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  role: z.enum(USER_ROLES).optional(),
  status: z.enum(USER_STATUSES).optional(),
  district: z.string().trim().min(1).optional(),
  search: z.string().trim().min(1).max(100).optional(),
});

const isoDateSchema = z.coerce
  .date()
  .refine((date) => !Number.isNaN(date.getTime()), "Invalid date");

export const updateProfileSchema = z.preprocess((input) => {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return input;
  }
  const record = input as Record<string, unknown>;
  // `avatar` is the public alias for Better Auth's `image` field.
  if ("avatar" in record && "image" in record) return input;
  if ("avatar" in record) {
    const { avatar, ...rest } = record;
    return { ...rest, image: avatar };
  }
  return input;
}, z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    image: z.string().trim().url("Invalid avatar URL").nullable().optional(),
    phone: z
      .string()
      .trim()
      .regex(/^(?:\+8801|01)[3-9]\d{8}$/, "Invalid Bangladeshi phone number")
      .nullable()
      .optional(),
    bloodGroup: z.enum(BLOOD_GROUPS).nullable().optional(),
    district: z.string().trim().min(1).nullable().optional(),
    upazila: z.string().trim().min(1).nullable().optional(),
    dateOfBirth: isoDateSchema.nullable().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.district && !isValidDistrict(value.district)) {
      ctx.addIssue({
        code: "custom",
        path: ["district"],
        message: "Unknown district",
      });
    }

    if (value.upazila) {
      if (!value.district) {
        ctx.addIssue({
          code: "custom",
          path: ["upazila"],
          message: "District is required when upazila is provided",
        });
      } else if (!isValidUpazilaForDistrict(value.upazila, value.district)) {
        ctx.addIssue({
          code: "custom",
          path: ["upazila"],
          message: "Upazila does not belong to the selected district",
        });
      }
    }

    if (value.dateOfBirth && value.dateOfBirth.getTime() > Date.now()) {
      ctx.addIssue({
        code: "custom",
        path: ["dateOfBirth"],
        message: "Date of birth cannot be in the future",
      });
    }
  }));

export const listDonorsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  bloodGroup: z.enum(BLOOD_GROUPS).optional(),
  district: z.string().trim().min(1).optional(),
  upazila: z.string().trim().min(1).optional(),
});

export const setRoleSchema = z.object({ role: z.enum(USER_ROLES) });
export const setStatusSchema = z.object({ status: z.enum(USER_STATUSES) });

export type ListDonorsQuery = z.infer<typeof listDonorsQuerySchema>;
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type SetRoleInput = z.infer<typeof setRoleSchema>;
export type SetStatusInput = z.infer<typeof setStatusSchema>;
