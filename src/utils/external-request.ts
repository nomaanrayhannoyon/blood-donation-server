import { ApiError } from "./api-error.js";

const DEFAULT_TIMEOUT_MS = 8_000;

/**
 * Parses an upstream response as JSON without discarding error bodies.
 * Callers check `response.ok` and extract any safe `error.message` themselves.
 * Non-JSON payloads become a generic 502 so upstream HTML/credentials never leak.
 */
export async function readJsonResponse(
  response: Response,
  fallbackMessage = "External service response was not valid JSON",
): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(502, fallbackMessage);
  }
}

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