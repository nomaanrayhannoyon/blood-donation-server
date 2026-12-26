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

const baseProfileSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  image: z.string().trim().url("Invalid avatar URL").nullable().optional(),
  avatar: z.string().trim().url("Invalid avatar URL").nullable().optional(),
  phone: z
    .string()
    .trim()
    .regex(/^(?::8801|01)[3-9]\d{8}$/, "Invalid Bangladeshi phone number")
    .nullable()
    .optional(),
  bloodGroup: z.enum(BLOOD_GROUPS).nullable().optional(),
  district: z.string().trim().min(1).nullable().optional(),
  upazila: z.string().trim().min(1).nullable().optional(),
  dateOfBirth: isoDateSchema.nullable().optional(),
});

export const updateProfileSchema = baseProfileSchema
  .strict()
  .transform(
    // $ExpectedState: { name?: string; image?: string | null; avatar?: string | null; phone?: string | null; bloodGroup?: string | null; district?: string | null; upazila?: string | null; dateOfBirth?: Date | null }
    (input) => {
      if (typeof input !== "object" || input === null || Array.isArray(input)) {
        return input;
      }
      const record = input as Record<string, unknown>;
      // `avatar` is the public alias for Better Auth's `image` field.
      if ("avatar" in record && "image" in record) return input;
      if ("avatar" in record) {
        const { avatar, ...rest } = record;
        // If avatar is a valid string, map it to image; otherwise set image to null
        if (typeof avatar === "string" && avatar.trim().length > 0) {
          return { ...rest, image: avatar };
        }
        return { ...rest, image: null };
      }
      // No avatar field provided; keep input as-is (image may be null/undefined)
      // Validate district
      if (record.district != null && !isValidDistrict(record.district as string)) {
        throw new z.ZodError([
          {
            path: ["district"],
            code: "custom",
            message: "Unknown district",
          },
        ]);
      }
      // Validate upazila: requires district, and must belong to that district
      if (record.upazila) {
        if (!record.district) {
          throw new z.ZodError([
            {
              path: ["upazila"],
              code: "custom",
              message: "District is required when upazila is provided",
            },
          ]);
        }
        if (!isValidUpazilaForDistrict(record.upazila as string, record.district as string)) {
          throw new z.ZodError([
            {
              path: ["upazila"],
              code: "custom",
              message: "Upazila does not belong to the selected district",
            },
          ]);
        }
      }
      // Validate date of birth is not in the future
      if (record.dateOfBirth) {
        const dob = new Date(record.dateOfBirth as string);
        if (Number.isNaN(dob.getTime())) {
          throw new z.ZodError([
            {
              path: ["dateOfBirth"],
              code: "custom",
              message: "Invalid date of birth",
            },
          ]);
        }
        if (dob.getTime() > Date.now()) {
          throw new z.ZodError([
            {
              path: ["dateOfBirth"],
              code: "custom",
              message: "Date of birth cannot be in the future",
            },
          ]);
        }
      }
      return input;
    }
  );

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