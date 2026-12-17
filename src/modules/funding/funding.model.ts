import { model, Schema, type Model } from "mongoose";

import type { IFunding } from "./funding.types.js";

const fundingSchema = new Schema<IFunding>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    donorName: { type: String, required: true },
    donorEmail: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 },
    currency: { type: String, required: true, default: "USD" },
    method: {
      type: String,
      enum: ["stripe", "sslcommerz"],
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ["pending", "completed", "failed"],
      default: "pending",
      index: true,
    },
    transactionId: { type: String, required: true, unique: true },
    gatewayReference: { type: String, default: null },
  },
  { timestamps: true, versionKey: false }
);

export const FundingModel: Model<IFunding> = model<IFunding>(
  "Funding",
  fundingSchema
);
