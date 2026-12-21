import { DonationRequestModel } from "../donation/donation.model.js";
import { fundingService } from "../funding/index.js";
import { UserModel } from "../user/user.model.js";

export interface PublicStats {
  donors: number;
  pendingRequests: number;
  totalRequests: number;
  totalFunding: number;
  currency: string;
}

/** Aggregate-only homepage numbers; no personal data is returned. */
export async function getPublicStats(): Promise<PublicStats> {
  const [donors, pendingRequests, totalRequests, funding] = await Promise.all([
    UserModel.countDocuments({ role: "donor", status: "active" }),
    DonationRequestModel.countDocuments({ status: "pending" }),
    DonationRequestModel.countDocuments({}),
    fundingService.getFundingStats(),
  ]);

  return {
    donors,
    pendingRequests,
    totalRequests,
    totalFunding: funding.totalAmount,
    currency: funding.currency,
  };
}
