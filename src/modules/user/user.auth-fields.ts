import { BLOOD_GROUPS, USER_ROLES, USER_STATUSES } from "../../constants/user.js";

/**
 * Contract for the Phase 4 Better Auth integration. Spread this into
 * `betterAuth({ user: { additionalFields: userAdditionalFields } })` so auth
 * and this Mongoose model share exactly the same user document shape.
 *
 * `role` and `status` are `input: false`: server-owned, never settable by a
 * sign-up/sign-in request. Better Auth handles user creation; no such
 * endpoints are registered in this phase.
 */
export const userAdditionalFields = {
  role: {
    type: [...USER_ROLES],
    required: false,
    defaultValue: "donor" as const,
    input: false,
  },
  status: {
    type: [...USER_STATUSES],
    required: false,
    defaultValue: "active" as const,
    input: false,
  },
  bloodGroup: { type: [...BLOOD_GROUPS], required: false },
  phone: { type: "string" as const, required: false },
  district: { type: "string" as const, required: false },
  upazila: { type: "string" as const, required: false },
  dateOfBirth: { type: "date" as const, required: false },
};
