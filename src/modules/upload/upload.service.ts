import { env } from "../../config/env.js";
import { ApiError } from "../../utils/api-error.js";
import { fetchWithTimeout, readJsonResponse } from "../../utils/external-request.js";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

function imageBBUrl(): string {
  return env.IMGBB_API_URL ?? "https://api.imgbb.com/1/upload";
}

/** Uploads a validated base64 data URL to ImageBB using the server-side key. */
export async function uploadAvatar(dataUrl: string | null): Promise<{ url: string | null }> {
  if (dataUrl === null || dataUrl === undefined) {
    return { url: null };
  }
  if (!env.IMGBB_API_KEY) {
    throw new ApiError(503, "Image upload is not configured");
  }

  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!match) {
    throw ApiError.badRequest("Expected a base64 image data URL");
  }
  const mime = match[1].toLowerCase();
  if (!ALLOWED_TYPES.has(mime)) {
    throw ApiError.badRequest("Unsupported image format. Use PNG, JPEG, WebP or GIF");
  }
  const base64 = match[2].replace(/\s+/g, "");
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) {
    throw ApiError.badRequest("Image must be smaller than 5 MB");
  }
  // Reject trailing garbage that Buffer.from would otherwise silently ignore.
  if (bytes.toString("base64").replace(/=+$/, "") !== base64.replace(/=+$/, "")) {
    throw ApiError.badRequest("Invalid base64 image data");
  }

  const params = new URLSearchParams({
    key: env.IMGBB_API_KEY,
    image: base64,
  });
  const response = await fetchWithTimeout(imageBBUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });
  const body = (await readJsonResponse(response, "Image upload failed")) as {
    data?: { url?: string };
    error?: { message?: string };
  };
  if (!response.ok || !body.data?.url) {
    throw new ApiError(
      502,
      body.error?.message ?? "Image upload failed"
    );
  }
  return { url: body.data.url };
}
