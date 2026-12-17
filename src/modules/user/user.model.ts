import { model, Schema, type Model } from "mongoose";

import {
  BLOOD_GROUPS,
  DEFAULT_USER_ROLE,
  DEFAULT_USER_STATUS,
  USER_ROLES,
  USER_STATUSES,
} from "../../constants/user.js";
import type { IUser } from "./user.types.js";

/**
 * Better Auth stores users in the singular `user` collection and maps its
 * `id` to MongoDB `_id` (ObjectId). Keep core field names unchanged and use
 * explicit `collection: "user"` so both sides read the same documents.
 */
const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    emailVerified: { type: Boolean, default: false },
    image: { type: String, default: null },

    role: {
      type: String,
      enum: [...USER_ROLES],
      default: DEFAULT_USER_ROLE,
      index: true,
    },
    status: {
      type: String,
      enum: [...USER_STATUSES],
      default: DEFAULT_USER_STATUS,
      index: true,
    },
    bloodGroup: { type: String, enum: [...BLOOD_GROUPS], default: null },
    phone: { type: String, default: null },
    district: { type: String, default: null, index: true },
    upazila: { type: String, default: null, index: true },
    dateOfBirth: { type: Date, default: null },
  },
  {
    collection: "user",
    timestamps: true,
    versionKey: false,
    toJSON: {
      virtuals: true,
      versionKey: false,
      transform: (_doc, ret: Record<string, unknown>) => {
        const id = ret._id;
        if (id !== undefined) {
          ret.id = String(id);
        }
        delete ret._id;
        return ret;
      },
    },
  }
);

export const UserModel: Model<IUser> = model<IUser>("User", userSchema);
