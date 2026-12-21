import * as adminService from "../admin/admin.service.js";

export interface VolunteerStats {
  donors: number;
  funding: number;
  requests: number;
  currency: string;
}

/** Narrow, role-safe subset of platform numbers for volunteers. */
export async function getStats(): Promise<VolunteerStats> {
  const stats = await adminService.getStats();
  return {
    donors: stats.users.donors,
    funding: stats.funding.totalAmount,
    requests: stats.requests.total,
    currency: stats.funding.currency,
  };
}
