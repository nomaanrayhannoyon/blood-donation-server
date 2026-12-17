import type { Request, Response } from "express";

import { ApiError } from "../../utils/api-error.js";
import { asyncHandler } from "../../utils/async-handler.js";
import * as donationService from "./donation.service.js";
import {
  createDonationRequestSchema,
  donationIdParamSchema,
  listDonationRequestsQuerySchema,
  manageDonationStatusSchema,
  updateDonationRequestSchema,
} from "./donation.validation.js";

function authenticatedUser(req: Request) {
  if (!req.auth) throw ApiError.unauthorized("Authentication required");
  return req.auth.user;
}

export const listPublic = asyncHandler(async (req: Request, res: Response) => {
  const query = listDonationRequestsQuerySchema.parse(req.query);
  res.status(200).json({
    success: true,
    data: await donationService.listPublicRequests(query),
  });
});

export const createRequest = asyncHandler(
  async (req: Request, res: Response) => {
    const user = authenticatedUser(req);
    const input = createDonationRequestSchema.parse(req.body);
    res.status(201).json({
      success: true,
      data: await donationService.createRequest(user, input),
    });
  }
);

export const listAll = asyncHandler(async (req: Request, res: Response) => {
  const query = listDonationRequestsQuerySchema.parse(req.query);
  res.status(200).json({
    success: true,
    data: await donationService.listAllRequests(query),
  });
});

export const getRequest = asyncHandler(async (req: Request, res: Response) => {
  const { id } = donationIdParamSchema.parse(req.params);
  const request = await donationService.findRequestById(id);
  if (!request) throw ApiError.notFound("Donation request not found");
  res.status(200).json({
    success: true,
    data: donationService.toRequestDetail(request),
  });
});

export const listMine = asyncHandler(async (req: Request, res: Response) => {
  const user = authenticatedUser(req);
  const query = listDonationRequestsQuerySchema.parse(req.query);
  res.status(200).json({
    success: true,
    data: await donationService.listOwnRequests(user._id.toHexString(), query),
  });
});

export const updateMine = asyncHandler(async (req: Request, res: Response) => {
  const user = authenticatedUser(req);
  const { id } = donationIdParamSchema.parse(req.params);
  const input = updateDonationRequestSchema.parse(req.body);
  res.status(200).json({
    success: true,
    data: await donationService.updateOwnRequest(
      id,
      user._id.toHexString(),
      input
    ),
  });
});

export const deleteMine = asyncHandler(async (req: Request, res: Response) => {
  const user = authenticatedUser(req);
  const { id } = donationIdParamSchema.parse(req.params);
  await donationService.deleteOwnRequest(id, user._id.toHexString());
  res.status(200).json({ success: true, data: { id } });
});

/** Donor claims a pending request: pending -> inprogress. */
export const donate = asyncHandler(async (req: Request, res: Response) => {
  authenticatedUser(req);
  const { id } = donationIdParamSchema.parse(req.params);
  res.status(200).json({
    success: true,
    data: await donationService.donateToRequest(id),
  });
});

/** Admin/volunteer status transition on any request. */
export const manageStatus = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = donationIdParamSchema.parse(req.params);
    const input = manageDonationStatusSchema.parse(req.body);
    res.status(200).json({
      success: true,
      data: await donationService.manageRequestStatus(id, input),
    });
  }
);
