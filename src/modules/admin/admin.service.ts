import { DonationRequestModel } from "../donation/donation.model.js";
import { fundingService } from "../funding/index.js";
import { FundingModel } from "../funding/funding.model.js";
import { UserModel } from "../user/user.model.js";
import * as userService from "../user/user.service.js";
import type { UserRole, UserStatus } from "../user/user.types.js";
import type { ListUsersQuery } from "../user/user.validation.js";

export interface AdminStats {
  users: {
    total: number;
    donors: number;
    volunteers: number;
    admins: number;
    active: number;
    blocked: number;
  };
  requests: {
    total: number;
    pending: number;
    inprogress: number;
    done: number;
    canceled: number;
  };
  funding: {
    totalAmount: number;
    completedDonations: number;
    pendingDonations: number;
    currency: string;
  };
}

export async function getStats(): Promise<AdminStats> {
  const [roleStats, userStatusStats, requestStats, fundingStats, pendingFunding] =
    await Promise.all([
      UserModel.aggregate<{ _id: string; count: number }>([
        { $group: { _id: "$role", count: { $sum: 1 } } },
      ]),
      UserModel.aggregate<{ _id: string; count: number }>([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      DonationRequestModel.aggregate<{ _id: string; count: number }>([
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ]),
      fundingService.getFundingStats(),
      FundingModel.countDocuments({ status: "pending" }),
    ]);

  const roles = Object.fromEntries(roleStats.map((row) => [row._id, row.count]));
  const userStatuses = Object.fromEntries(
    userStatusStats.map((row) => [row._id, row.count])
  );
  const statuses = Object.fromEntries(requestStats.map((row) => [row._id, row.count]));

  return {
    users: {
      total: Object.values(roles).reduce((sum, count) => sum + count, 0),
      donors: roles.donor ?? 0,
      volunteers: roles.volunteer ?? 0,
      admins: roles.admin ?? 0,
      active: userStatuses.active ?? 0,
      blocked: userStatuses.blocked ?? 0,
    },
    requests: {
      total: Object.values(statuses).reduce((sum, count) => sum + count, 0),
      pending: statuses.pending ?? 0,
      inprogress: statuses.inprogress ?? 0,
      done: statuses.done ?? 0,
      canceled: statuses.canceled ?? 0,
    },
    funding: {
      totalAmount: fundingStats.totalAmount,
      completedDonations: fundingStats.completedDonations,
      pendingDonations: pendingFunding,
      currency: fundingStats.currency,
    },
  };
}

export function listUsers(query: ListUsersQuery) {
  return userService.listUsers(query);
}

export function setRole(id: string, role: UserRole) {
  return userService.updateRole(id, role);
}

export function setStatus(id: string, status: UserStatus) {
  return userService.updateStatus(id, status);
}
