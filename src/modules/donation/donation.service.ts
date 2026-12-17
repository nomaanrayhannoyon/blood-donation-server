import type { QueryFilter } from "mongoose";

import {
  DEFAULT_DONATION_STATUS,
  DONATION_STATUS_TRANSITIONS,
  PUBLIC_DONATION_STATUS,
  TERMINAL_DONATION_STATUSES,
} from "../../constants/donation.js";
import { ApiError } from "../../utils/api-error.js";
import type { IUser } from "../user/user.types.js";
import { DonationRequestModel } from "./donation.model.js";
import type {
  DonationListResult,
  DonationRequestDetail,
  DonationStatus,
  IDonationRequest,
  PublicDonationRequest,
} from "./donation.types.js";
import type {
  CreateDonationRequestInput,
  ListDonationRequestsQuery,
  ManageDonationStatusInput,
  UpdateDonationRequestInput,
} from "./donation.validation.js";

export function toPublicRequest(
  request: IDonationRequest
): PublicDonationRequest {
  return {
    id: request._id.toHexString(),
    requester: {
      name: request.requester.name,
      phone: request.requester.phone,
      bloodGroup: request.requester.bloodGroup,
    },
    recipientName: request.recipientName,
    district: request.district,
    upazila: request.upazila,
    bloodGroup: request.bloodGroup,
    donationDate: request.donationDate,
    donationTime: request.donationTime,
    hospital: request.hospital,
    address: request.address,
    message: request.message,
    status: request.status,
    createdAt: request.createdAt,
  };
}

export function toRequestDetail(
  request: IDonationRequest
): DonationRequestDetail {
  return {
    ...toPublicRequest(request),
    requester: {
      name: request.requester.name,
      email: request.requester.email,
      phone: request.requester.phone,
      bloodGroup: request.requester.bloodGroup,
    },
    updatedAt: request.updatedAt,
  };
}

export async function createRequest(
  requester: IUser,
  input: CreateDonationRequestInput
): Promise<DonationRequestDetail> {
  // Identity is always derived from the authenticated user, never from input.
  const request = await DonationRequestModel.create({
    requester: {
      userId: requester._id,
      name: requester.name,
      email: requester.email,
      phone: requester.phone,
      bloodGroup: requester.bloodGroup,
    },
    ...input,
    status: DEFAULT_DONATION_STATUS,
  });
  return toRequestDetail(request);
}

export async function listPublicRequests(
  query: ListDonationRequestsQuery
): Promise<DonationListResult> {
  const filter: QueryFilter<IDonationRequest> = {
    status: PUBLIC_DONATION_STATUS,
  };
  if (query.district) filter.district = query.district;
  if (query.bloodGroup) filter.bloodGroup = query.bloodGroup;

  const [requests, total] = await Promise.all([
    DonationRequestModel.find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    DonationRequestModel.countDocuments(filter),
  ]);

  return {
    items: requests.map(toPublicRequest),
    total,
    page: query.page,
    limit: query.limit,
  };
}

export async function listAllRequests(
  query: ListDonationRequestsQuery
): Promise<DonationListResult> {
  const filter: QueryFilter<IDonationRequest> = {};
  if (query.status) filter.status = query.status;
  if (query.district) filter.district = query.district;
  if (query.bloodGroup) filter.bloodGroup = query.bloodGroup;

  const [requests, total] = await Promise.all([
    DonationRequestModel.find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    DonationRequestModel.countDocuments(filter),
  ]);

  return {
    items: requests.map(toPublicRequest),
    total,
    page: query.page,
    limit: query.limit,
  };
}

export async function findRequestById(
  id: string
): Promise<IDonationRequest | null> {
  return DonationRequestModel.findById(id);
}

export async function listOwnRequests(
  userId: string,
  query: ListDonationRequestsQuery
): Promise<DonationListResult> {
  const filter: QueryFilter<IDonationRequest> = {
    "requester.userId": userId,
  };
  if (query.status) filter.status = query.status;
  if (query.district) filter.district = query.district;
  if (query.bloodGroup) filter.bloodGroup = query.bloodGroup;

  const [requests, total] = await Promise.all([
    DonationRequestModel.find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    DonationRequestModel.countDocuments(filter),
  ]);

  return {
    items: requests.map(toPublicRequest),
    total,
    page: query.page,
    limit: query.limit,
  };
}

function assertTransition(
  current: DonationStatus,
  next: DonationStatus
): void {
  if (!DONATION_STATUS_TRANSITIONS[current].includes(next)) {
    throw ApiError.conflict(`Cannot change status from ${current} to ${next}`);
  }
}

async function findOwnedRequest(id: string, userId: string) {
  const request = await DonationRequestModel.findOne({
    _id: id,
    "requester.userId": userId,
  });
  if (request) return request;

  const exists = await DonationRequestModel.exists({ _id: id });
  if (exists) {
    throw ApiError.forbidden(
      "You can only modify your own donation requests"
    );
  }
  throw ApiError.notFound("Donation request not found");
}

export async function updateOwnRequest(
  id: string,
  userId: string,
  input: UpdateDonationRequestInput
): Promise<DonationRequestDetail> {
  const request = await findOwnedRequest(id, userId);
  const { status, ...fields } = input;

  if (status) {
    if (request.status !== "inprogress") {
      throw ApiError.conflict(
        `Only in-progress requests can be marked ${status}`
      );
    }
    assertTransition(request.status, status);
    request.status = status;
  }

  if (Object.keys(fields).length > 0) {
    if (request.status !== "pending") {
      throw ApiError.conflict(`A ${request.status} request cannot be edited`);
    }
    Object.assign(request, fields);
  }

  await request.save();
  return toRequestDetail(request);
}

/** A donor claims a pending request, moving it to inprogress. */
export async function donateToRequest(
  id: string
): Promise<DonationRequestDetail> {
  const request = await DonationRequestModel.findById(id);
  if (!request) throw ApiError.notFound("Donation request not found");
  assertTransition(request.status, "inprogress");
  request.status = "inprogress";
  await request.save();
  return toRequestDetail(request);
}

/** Admin/volunteer transition on any request, including another user's. */
export async function manageRequestStatus(
  id: string,
  input: ManageDonationStatusInput
): Promise<DonationRequestDetail> {
  const request = await DonationRequestModel.findById(id);
  if (!request) throw ApiError.notFound("Donation request not found");
  assertTransition(request.status, input.status);
  request.status = input.status;
  await request.save();
  return toRequestDetail(request);
}

export async function deleteOwnRequest(
  id: string,
  userId: string
): Promise<void> {
  const request = await findOwnedRequest(id, userId);
  if (TERMINAL_DONATION_STATUSES.some((status) => status === request.status)) {
    throw ApiError.conflict(`A ${request.status} request cannot be deleted`);
  }
  await request.deleteOne();
}
