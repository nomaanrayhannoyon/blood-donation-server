import type { Types } from "mongoose";

import type {
  BLOOD_GROUPS,
  USER_ROLES,
  USER_STATUSES,
} from "../../constants/user.js";

export type UserRole = (typeof USER_ROLES)[number];
export type UserStatus = (typeof USER_STATUSES)[number];
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

/** Shape stored in the `user` collection (Better Auth core fields + additions). */
export interface IUser {
  _id: Types.ObjectId;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  role: UserRole;
  status: UserStatus;
  bloodGroup: BloodGroup | null;
  phone: string | null;
  district: string | null;
  upazila: string | null;
  dateOfBirth: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** User shape safe to return from application endpoints. */
export interface PublicUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  role: UserRole;
  status: UserStatus;
  bloodGroup: BloodGroup | null;
  phone: string | null;
  district: string | null;
  upazila: string | null;
  dateOfBirth: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Contact-safe donor used by the public-facing donor search. */
export interface PublicDonor {
  id: string;
  name: string;
  image: string | null;
  bloodGroup: BloodGroup | null;
  district: string | null;
  upazila: string | null;
  phone: string | null;
}

export interface ListUsersResult {
  items: PublicUser[];
  total: number;
  page: number;
  limit: number;
}
