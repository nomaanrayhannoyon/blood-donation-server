import { createHash, randomUUID } from "node:crypto";

import { env } from "../../config/env.js";
import { ApiError } from "../../utils/api-error.js";
import type { IUser } from "../user/user.types.js";
import { FundingModel } from "./funding.model.js";
import type { FundingStats, IFunding, PublicFunding } from "./funding.types.js";
import type {
  CreateFundingInput,
  ListFundingQuery,
  VerifyFundingInput,
} from "./funding.validation.js";

interface CheckoutResult {
  url: string;
  transactionId: string;
}

function toPublic(funding: IFunding): PublicFunding {
  return {
    id: funding._id.toHexString(),
    donorName: funding.donorName,
    amount: funding.amount,
    currency: funding.currency,
    method: funding.method,
    status: funding.status,
    createdAt: funding.createdAt,
  };
}

async function stripeRequest(
  path: string,
  params?: URLSearchParams,
  method: "GET" | "POST" = "POST"
): Promise<Record<string, unknown>> {
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: method === "POST" ? params?.toString() : undefined,
  });
  const body = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    throw new ApiError(502, `Stripe request failed: ${String(body.error ?? response.statusText)}`);
  }
  return body;
}

function sslBaseUrl(): string {
  return env.SSLCOMMERZ_IS_LIVE === "true"
    ? "https://shop.com/api/v1"
    : "https://sandbox.shop.com/api/v1";
}

function sslHash(fields: Record<string, string>): string {
  const keys = [
    "val_id",
    "store_id",
    "tran_id",
    "total_amount",
    "currency",
    "status",
  ];
  const value = keys
    .filter((key) => fields[key] !== undefined)
    .map((key) => fields[key])
    .join("") + (env.SSLCOMMERZ_STORE_PASSWORD ?? "");
  return createHash("sha512").update(value).digest("hex");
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
    currency: "USD",
  };
}

export async function createCheckout(
  user: IUser,
  input: CreateFundingInput
): Promise<CheckoutResult> {
  const transactionId = randomUUID();
  const currency = input.method === "stripe" ? "USD" : "BDT";
  const funding = await FundingModel.create({
    userId: user._id,
    donorName: user.name,
    donorEmail: user.email,
    amount: input.amount,
    currency,
    method: input.method,
    status: "pending",
    transactionId,
  });

  const successUrl = `${env.CLIENT_URL}/dashboard/funding?status=success&transaction_id=${transactionId}`;
  const cancelUrl = `${env.CLIENT_URL}/dashboard/funding?status=cancelled`;

  if (input.method === "stripe") {
    if (!env.STRIPE_SECRET_KEY) throw new ApiError(503, "Stripe is not configured");
    const params = new URLSearchParams({
      mode: "payment",
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][product_data][name]": "VitalDrop Donation",
      "line_items[0][price_data][unit_amount]": String(Math.round(input.amount * 100)),
      "line_items[0][quantity]": "1",
      success_url: `${env.CLIENT_URL}/dashboard/funding?status=success&transaction_id=${transactionId}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: cancelUrl,
      "metadata[transactionId]": transactionId,
    });
    const session = await stripeRequest("checkout/sessions", params);
    if (typeof session.url !== "string" || typeof session.id !== "string") {
      throw new ApiError(502, "Stripe did not return a checkout URL");
    }
    funding.gatewayReference = session.id;
    await funding.save();
    return { url: session.url, transactionId };
  }

  if (!env.SSLCOMMERZ_STORE_ID || !env.SSLCOMMERZ_STORE_PASSWORD) {
    throw new ApiError(503, "SSLCommerz is not configured");
  }
  const params = new URLSearchParams({
    store_id: env.SSLCOMMERZ_STORE_ID,
    store_passwd: env.SSLCOMMERZ_STORE_PASSWORD,
    total_amount: input.amount.toFixed(2),
    currency: "BDT",
    tran_id: transactionId,
    success_url: successUrl,
    fail_url: `${env.CLIENT_URL}/dashboard/funding?status=failed`,
    cancel_url: cancelUrl,
    ipn_url: `${env.BETTER_AUTH_URL}/api/funding/ipn`,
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
  });
  const response = await fetch(`${sslBaseUrl()}/gateway/payment/create`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });
  const body = (await response.json()) as Record<string, unknown>;
  if (body.status !== "SUCCESS" || typeof body.GatewayPageURL !== "string") {
    throw new ApiError(502, `SSLCommerz checkout failed: ${String(body.failedreason ?? "unknown error")}`);
  }
  await funding.save();
  return { url: body.GatewayPageURL, transactionId };
}

export async function verifyPayment(input: VerifyFundingInput) {
  const transactionId = input.transactionId;
  if (!transactionId) throw ApiError.badRequest("transactionId is required");
  const funding = await FundingModel.findOne({ transactionId });
  if (!funding) throw ApiError.notFound("Funding record not found");

  if (input.method === "stripe") {
    if (!env.STRIPE_SECRET_KEY) throw new ApiError(503, "Stripe is not configured");
    const session = await stripeRequest(`checkout/sessions/${input.reference}`, undefined, "GET");
    if (session.payment_status !== "paid") {
      throw ApiError.badRequest("Payment has not completed");
    }
    const paidAmount = Number(session.amount_total) / 100;
    if (Math.abs(paidAmount - funding.amount) > 0.01) {
      throw ApiError.badRequest("Paid amount does not match the funding record");
    }
    funding.status = "completed";
    funding.gatewayReference = input.reference;
    await funding.save();
    return toPublic(funding);
  }

  if (!env.SSLCOMMERZ_STORE_ID || !env.SSLCOMMERZ_STORE_PASSWORD) {
    throw new ApiError(503, "SSLCommerz is not configured");
  }
  const params = new URLSearchParams({
    val_id: input.reference,
    tran_id: transactionId,
    store_id: env.SSLCOMMERZ_STORE_ID,
    store_passwd: env.SSLCOMMERZ_STORE_PASSWORD,
    format: "json",
  });
  const response = await fetch(`${sslBaseUrl()}/gateway/payment/validate?${params.toString()}`);
  const body = (await response.json()) as Record<string, string>;
  if (body.status !== "VALID") throw ApiError.badRequest("SSLCommerz validation failed");
  if (Number(body.total_amount) !== funding.amount) {
    throw ApiError.badRequest("Paid amount does not match the funding record");
  }
  const expectedHash = sslHash(body);
  if (body.verify_key && body.verify_key !== expectedHash) {
    throw ApiError.badRequest("Payment signature verification failed");
  }
  funding.status = "completed";
  funding.gatewayReference = input.reference;
  await funding.save();
  return toPublic(funding);
}
