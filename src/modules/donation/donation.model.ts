import { model, Schema, type Model } from "mongoose";

import { BLOOD_GROUPS } from "../../constants/user.js";
import { DONATION_STATUSES, DEFAULT_DONATION_STATUS } from "../../constants/donation.js";
import type { IDonationRequest } from "./donation.types.js";

const donationRequestSchema = new Schema<IDonationRequest>(
  {
    requester: {
      userId: {
        type: Schema.Types.ObjectId,
        ref: "User",
        required: true,
        index: true,
      },
      name: { type: String, required: true },
      email: { type: String, required: true },
      phone: { type: String, default: null },
      bloodGroup: {
        type: String,
        enum: [...BLOOD_GROUPS],
        default: null,
      },
    },
    recipientName: { type: String, required: true, trim: true },
    district: { type: String, required: true, index: true },
    upazila: { type: String, required: true },
    bloodGroup: {
      type: String,
      enum: [...BLOOD_GROUPS],
      required: true,
      index: true,
    },
    donationDate: { type: Date, required: true, index: true },
    donationTime: { type: String, required: true },
    hospital: { type: String, required: true, trim: true },
    address: { type: String, required: true, trim: true },
    message: { type: String, default: null },
    status: {
      type: String,
      enum: [...DONATION_STATUSES],
      default: DEFAULT_DONATION_STATUS,
      index: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

export const DonationRequestModel: Model<IDonationRequest> = model<IDonationRequest>(
  "DonationRequest",
  donationRequestSchema
);
