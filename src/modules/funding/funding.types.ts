import type { Types } from "mongoose";

export type FundingMethod = "sslcommerz";
export type FundingStatus = "pending" | "completed" | "failed" | "canceled";

export interface IFunding {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  donorName: string;
  donorEmail: string;
  amount: number;
  currency: "BDT";
  method: FundingMethod;
  status: FundingStatus;
  transactionId: string;
  gatewayReference: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicFunding {
  id: string;
  donorName: string;
  amount: number;
  currency: "BDT";
  method: FundingMethod;
  status: FundingStatus;
  createdAt: Date;
}

export interface FundingStats {
  totalAmount: number;
  totalDonations: number;
  completedDonations: number;
  currency: "BDT";
}
