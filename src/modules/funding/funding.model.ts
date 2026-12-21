import { model, Schema, type HydratedDocument, type Model } from "mongoose";

import type { IFunding } from "./funding.types.js";

const fundingSchema = new Schema<IFunding>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    donorName: { type: String, required: true },
    donorEmail: { type: String, required: true },
    amount: { type: Number, required: true, min: 1 },
    currency: { type: String, required: true, default: "BDT" },
    method: {
      type: String,
      enum: ["sslcommerz"],
      required: true,
      default: "sslcommerz",
      index: true,
    },
    status: {
      type: String,
      enum: ["pending", "completed", "failed", "canceled"],
      default: "pending",
      index: true,
    },
    transactionId: { type: String, required: true, unique: true },
    gatewayReference: { type: String, default: null },
  },
  { timestamps: true, versionKey: false }
);

// Uniqueness applies only when a gateway reference actually exists. A partial
// filter keeps `null` (pending/failed records) out of the index so multiple
// checkouts can be created; it does not weaken validation of real references.
fundingSchema.index(
  { gatewayReference: 1 },
  {
    unique: true,
    partialFilterExpression: { gatewayReference: { $type: "string" } },
  }
);

export type FundingDocument = HydratedDocument<IFunding>;

export const FundingModel: Model<IFunding> = model<IFunding>(
  "Funding",
  fundingSchema
);
