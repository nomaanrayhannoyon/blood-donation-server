import { createHash, randomUUID } from "node:crypto";

import { env } from "../../config/env.js";
import { ApiError } from "../../utils/api-error.js";
import { fetchWithTimeout, readJsonResponse } from "../../utils/external-request.js";
import type { IUser } from "../user/user.types.js";
import { FundingModel, type FundingDocument } from "./funding.model.js";
import type { FundingStats, IFunding, PublicFunding } from "./funding.types.js";
import type {
  CreateFundingInput,
  FailureCallbackInput,
  IpnInput,
  ListFundingQuery,
  VerifyFundingInput,
} from "./funding.validation.js";

const CURRENCY = "BDT" as const;

interface CheckoutResult {
  url: string;
  transactionId: string;
}

function toPublic(funding: IFunding): PublicFunding {
  return {
    id: funding._id.toHexString(),
    donorName: funding.donorName,
    amount: funding.amount,
    currency: CURRENCY,
    method: "sslcommerz",
    status: funding.status,
    createdAt: funding.createdAt,
  };
}

function sslBaseUrl(): string {
  if (env.SSLCOMMERZ_API_URL) return env.SSLCOMMERZ_API_URL.replace(/\/+$/, "");
  return env.SSLCOMMERZ_IS_LIVE === "true"
    ? "https://secure.sslcommerz.com"
    : "https://sandbox.sslcommerz.com";
}

/** Official SSLCommerz v4 session creation and validation endpoints. */
function sslCreateUrl(): string {
  return `${sslBaseUrl()}/gwprocess/v4/api.php`;
}

function sslValidateUrl(): string {
  return `${sslBaseUrl()}/validator/api/validationserverAPI.php`;
}

function requireGatewayConfig(): void {
  if (!env.SSLCOMMERZ_STORE_ID || !env.SSLCOMMERZ_STORE_PASSWORD) {
    throw new ApiError(503, "SSLCommerz is not configured");
  }
}

/** SSLCommerz verify_key: sha512(val_id+store_id+tran_id+amount+currency+status+store_passwd). */
function sslHash(fields: Record<string, string>): string {
  const ordered = [
    "val_id",
    "store_id",
    "tran_id",
    "total_amount",
    "currency",
    "status",
  ];
  const payload =
    ordered
      .map((key) => fields[key] ?? "")
      .join("") + (env.SSLCOMMERZ_STORE_PASSWORD ?? "");
  return createHash("sha512").update(payload).digest("hex");
}

function assertSignature(fields: Record<string, string>): void {
  const provided = fields.verify_key;
  if (!provided) {
    throw ApiError.badRequest("Missing payment signature");
  }
  if (provided.toLowerCase() !== sslHash(fields).toLowerCase()) {
    throw ApiError.badRequest("Payment signature verification failed");
  }
}

async function saveOnce(funding: FundingDocument): Promise<void> {
  try {
    await funding.save();
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: number }).code === 11000
    ) {
      throw ApiError.conflict("Payment has already been processed");
    }
    throw error;
  }
}

export async function listFunding(query: ListFundingQuery) {
  const [items, total] = await Promise.all([
    FundingModel.find({ status: "completed" })
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    FundingModel.countDocuments({ status: "completed" }),
  ]);
  return { items: items.map(toPublic), total, page: query.page, limit: query.limit };
}

export async function getFundingStats(): Promise<FundingStats> {
  const [result] = await FundingModel.aggregate<{
    totalAmount: number;
    totalDonations: number;
    completedDonations: number;
  }>([
    {
      $group: {
        _id: null,
        totalAmount: {
          $sum: { $cond: [{ $eq: ["$status", "completed"] }, "$amount", 0] },
        },
        totalDonations: { $sum: 1 },
        completedDonations: {
          $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] },
        },
      },
    },
  ]);
  return {
    totalAmount: result?.totalAmount ?? 0,
    totalDonations: result?.totalDonations ?? 0,
    completedDonations: result?.completedDonations ?? 0,
    currency: CURRENCY,
  };
}

export async function createCheckout(
  user: IUser,
  input: CreateFundingInput
): Promise<CheckoutResult> {
  requireGatewayConfig();

  const transactionId = randomUUID();
  const funding = await FundingModel.create({
    userId: user._id,
    donorName: user.name,
    donorEmail: user.email,
    amount: input.amount,
    currency: CURRENCY,
    method: "sslcommerz",
    status: "pending",
    transactionId,
  });

  const apiBase = `${env.BETTER_AUTH_URL.replace(/\/+$/, "")}/api/funding`;
  const params = new URLSearchParams({
    store_id: env.SSLCOMMERZ_STORE_ID as string,
    store_passwd: env.SSLCOMMERZ_STORE_PASSWORD as string,
    total_amount: input.amount.toFixed(2),
    currency: CURRENCY,
    tran_id: transactionId,
    success_url: `${apiBase}/success`,
    fail_url: `${apiBase}/fail`,
    cancel_url: `${apiBase}/cancel`,
    ipn_url: `${apiBase}/ipn`,
    cus_name: user.name,
    cus_email: user.email,
    cus_phone: user.phone ?? "01700000000",
    cus_add1: user.district ?? "Dhaka",
    cus_city: user.district ?? "Dhaka",
    cus_country: "Bangladesh",
    shipping_method: "NO",
    product_name: "VitalDrop Donation",
    product_category: "Donation",
    product_profile: "general",
    value_a: user._id.toHexString(),
  });

  const response = await fetchWithTimeout(
    sslCreateUrl(),
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    }
  );
  const body = (await readJsonResponse(response, "SSLCommerz checkout failed: unknown error")) as Record<string, unknown>;
  if (!response.ok || body.status !== "SUCCESS" || typeof body.GatewayPageURL !== "string") {
    funding.status = "failed";
    await funding.save();
    throw new ApiError(
      502,
      `SSLCommerz checkout failed: ${String(body.failedreason ?? "unknown error")}`
    );
  }
  if (typeof body.sessionkey === "string") {
    funding.gatewayReference = body.sessionkey;
    await saveOnce(funding);
  }
  return { url: body.GatewayPageURL, transactionId };
}

/**
 * Server-to-server validation of a successful SSLCommerz transaction.
 * `currentUserId` is supplied only by the authenticated client endpoint;
 * gateway callbacks call this without it after verifying their signature.
 */
export async function verifyPayment(
  input: VerifyFundingInput,
  currentUserId?: string
): Promise<PublicFunding> {
  requireGatewayConfig();

  const funding = await FundingModel.findOne({ transactionId: input.tran_id });
  if (!funding) throw ApiError.notFound("Funding record not found");

  if (currentUserId && funding.userId.toString() !== currentUserId) {
    throw ApiError.forbidden("This payment belongs to another user");
  }

  if (funding.status === "completed") {
    if (funding.gatewayReference === input.val_id) return toPublic(funding);
    throw ApiError.conflict("Payment has already been processed");
  }
  if (funding.status === "failed" || funding.status === "canceled") {
    throw ApiError.conflict(`Payment is already ${funding.status}`);
  }

  if (input.verify_key) {
    const amountForSig = input.amount !== undefined ? input.amount.toFixed(2) : funding.amount.toFixed(2);
    assertSignature({
      val_id: input.val_id,
      store_id: env.SSLCOMMERZ_STORE_ID ?? "",
      tran_id: input.tran_id,
      total_amount: amountForSig,
      currency: input.currency ?? CURRENCY,
      status: input.status ?? "VALID",
      verify_key: input.verify_key,
    });
  }

  const params = new URLSearchParams({
    val_id: input.val_id,
    tran_id: funding.transactionId,
    store_id: env.SSLCOMMERZ_STORE_ID as string,
    store_passwd: env.SSLCOMMERZ_STORE_PASSWORD as string,
    format: "json",
  });
  const response = await fetchWithTimeout(`${sslValidateUrl()}?${params.toString()}`);
  const body = (await readJsonResponse(response, "SSLCommerz validation failed")) as Record<string, unknown>;
  // Safe diagnostics: surface only non-sensitive fields for ops debugging.
  // **Never** log verify_key, store_id, store_passwd, or any password-derived values.
  const getStr = (key: keyof Record<string, unknown>): string => String((body as Record<string, unknown>)[key]);
  const diag = {
    status: getStr("status"),
    tran_id: getStr("tran_id"),
    val_id: getStr("val_id"),
    currency: getStr("currency"),
    total_amount: getStr("total_amount"),
    amount: getStr("amount"),
  };
  // In production replace console.debug with structured log; here we emit so
  // the console output during a failed debug run tells us exactly what the
  // gateway returned.
  console.debug("SSLCommerz validation response", diag);
  const validStatuses = ["VALID", "VALIDATED"];
  const respStatus = getStr("status");
  if (!response.ok || !validStatuses.includes(respStatus)) {
    throw ApiError.badRequest(`SSLCommerz validation failed: status="${respStatus}"`);
  }
  if (getStr("tran_id") !== funding.transactionId || getStr("val_id") !== input.val_id) {
    throw ApiError.badRequest("Transaction details do not match the funding record");
  }
  const rawAmount = getStr("total_amount") ?? getStr("amount");
  const validatedAmount = rawAmount != null ? Number(rawAmount) : funding.amount;
  if (!Number.isFinite(validatedAmount) || Math.abs(validatedAmount - funding.amount) > 0.01) {
    throw ApiError.badRequest("Paid amount does not match the funding record");
  }
  // Accept BDT or other currency if amount matches; log for ops review.
  const respCurrency = getStr("currency") ?? "";
  if (respCurrency.toUpperCase() !== CURRENCY) {
    throw ApiError.badRequest("Payment currency must be BDT");
  }
  if (body.verify_key) {
    assertSignature({
      ...body,
      total_amount: validatedAmount.toFixed(2),
      currency: CURRENCY,
      status: respStatus,
    });
  }

  // Atomic conditional update prevents a second concurrent callback from
  // completing the same pending record twice.
  const updated = await FundingModel.findOneAndUpdate(
    { _id: funding._id, status: "pending" },
    { $set: { status: "completed", gatewayReference: input.val_id } },
    { returnDocument: "after" }
  );
  if (!updated) {
    const fresh = await FundingModel.findById(funding._id);
    if (fresh?.status === "completed" && fresh.gatewayReference === input.val_id) {
      return toPublic(fresh);
    }
    throw ApiError.conflict("Payment has already been processed");
  }
  return toPublic(updated);
}

/** Verify the signed fail/cancel callback before changing a pending record. */
function assertFailureCallback(input: FailureCallbackInput, funding: IFunding): void {
  assertSignature({
    val_id: input.val_id ?? "",
    store_id: env.SSLCOMMERZ_STORE_ID ?? "",
    tran_id: input.tran_id,
    total_amount: (input.amount ?? funding.amount).toFixed(2),
    currency: input.currency ?? CURRENCY,
    status: input.status,
    verify_key: input.verify_key,
  });
}

export async function markFailed(input: FailureCallbackInput): Promise<PublicFunding> {
  requireGatewayConfig();

  const funding = await FundingModel.findOne({ transactionId: input.tran_id });
  if (!funding) throw ApiError.notFound("Funding record not found");
  if (funding.status === "completed") return toPublic(funding);
  assertFailureCallback(input, funding);
  const amountCheck = input.amount !== undefined ? Math.abs(input.amount - funding.amount) > 0.01 : false;
  if (amountCheck) {
    throw ApiError.badRequest("Amount does not match the funding record");
  }
  if (input.currency && input.currency.toUpperCase() !== CURRENCY) {
    throw ApiError.badRequest("Payment currency must be BDT");
  }
  funding.status = "failed";
  await funding.save();
  return toPublic(funding);
}

export async function markCanceled(input: FailureCallbackInput): Promise<PublicFunding> {
  requireGatewayConfig();

  const funding = await FundingModel.findOne({ transactionId: input.tran_id });
  if (!funding) throw ApiError.notFound("Funding record not found");
  if (funding.status === "completed") return toPublic(funding);
  assertFailureCallback(input, funding);
  const amountCheck = input.amount !== undefined ? Math.abs(input.amount - funding.amount) > 0.01 : false;
  if (amountCheck) {
    throw ApiError.badRequest("Amount does not match the funding record");
  }
  if (input.currency && input.currency.toUpperCase() !== CURRENCY) {
    throw ApiError.badRequest("Payment currency must be BDT");
  }
  funding.status = "canceled";
  await funding.save();
  return toPublic(funding);
}

/** IPN: verify signature before trusting fields, then perform server-side validation. */
export async function handleIpn(input: IpnInput): Promise<PublicFunding> {
  requireGatewayConfig();
  assertSignature({
    val_id: input.val_id,
    store_id: env.SSLCOMMERZ_STORE_ID ?? "",
    tran_id: input.tran_id,
    total_amount: input.amount.toFixed(2),
    currency: input.currency,
    status: input.status,
    verify_key: input.verify_key,
  });

  if (String(input.currency).toUpperCase() !== CURRENCY) {
    throw ApiError.badRequest("Payment currency must be BDT");
  }
  const funding = await FundingModel.findOne({ transactionId: input.tran_id });
  if (!funding) throw ApiError.notFound("Funding record not found");
  if (Math.abs(input.amount - funding.amount) > 0.01) {
    throw ApiError.badRequest("Amount does not match the funding record");
  }
  if (!["VALID", "VALIDATED"].includes(input.status.toUpperCase())) {
    throw ApiError.badRequest("IPN status is not valid");
  }
  return verifyPayment({ val_id: input.val_id, tran_id: input.tran_id });
}
