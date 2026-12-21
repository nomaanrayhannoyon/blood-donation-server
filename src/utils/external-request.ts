import { ApiError } from "./api-error.js";

const DEFAULT_TIMEOUT_MS = 8_000;

/**
 * Outbound HTTP calls must never hang a request indefinitely. Timeouts become
 * 504; other network failures become 502 so the client can distinguish them.
 */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError")
    ) {
      throw ApiError.gatewayTimeout("External service timed out");
    }
    throw new ApiError(502, "External service request failed");
  }
}
