import type { Types } from "mongoose";

import type { DONATION_STATUSES } from "../../constants/donation.js";
import type { BloodGroup } from "../user/user.types.js";

export type DonationStatus = (typeof DONATION_STATUSES)[number];

/** Identity snapshot taken from the authenticated user at creation time. */
export interface RequesterSnapshot {
  userId: Types.ObjectId;
  name: string;
  email: string;
  phone: string | null;
  bloodGroup: BloodGroup | null;
}

export interface IDonationRequest {
  _id: Types.ObjectId;
  requester: RequesterSnapshot;
  recipientName: string;
  district: string;
  upazila: string;
  bloodGroup: BloodGroup;
  donationDate: Date;
  donationTime: string;
  hospital: string;
  address: string;
  message: string | null;
  status: DonationStatus;
  createdAt: Date;
  updatedAt: Date;
}

/** Public listing payload: contact basics only, no email or internal fields. */
export interface PublicDonationRequest {
  id: string;
  requester: {
    name: string;
    phone: string | null;
    bloodGroup: BloodGroup | null;
  };
  recipientName: string;
  district: string;
  upazila: string;
  bloodGroup: BloodGroup;
  donationDate: Date;
  donationTime: string;
  hospital: string;
  address: string;
  message: string | null;
  status: DonationStatus;
  createdAt: Date;
}

/** Full detail payload for authenticated callers and the request owner. */
export interface DonationRequestDetail extends PublicDonationRequest {
  requester: PublicDonationRequest["requester"] & { email: string };
  updatedAt: Date;
}

export interface DonationListResult {
  items: PublicDonationRequest[];
  total: number;
  page: number;
  limit: number;
}
