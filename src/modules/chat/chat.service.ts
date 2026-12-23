import { env } from "../../config/env.js";
import { ApiError } from "../../utils/api-error.js";
import { fetchWithTimeout, readJsonResponse } from "../../utils/external-request.js";
import type { ChatInput } from "./chat.validation.js";

const MEDICAL_DISCLAIMER =
  "This guidance is general information only and is not medical advice. Please consult a qualified healthcare professional or your local blood bank for advice specific to you.";

const SYSTEM_PROMPT = `You are VitalDrop's blood donation assistant. Answer only questions about blood donation using accurate, general guidance.
Cover: donor eligibility (age, weight, health, medications, travel), preparation (hydration, food, sleep, identification), the donation process (registration, screening, donation, rest), and aftercare (fluids, rest, site care, when to seek medical advice).
Always include this exact medical disclaimer in your reply: "${MEDICAL_DISCLAIMER}"
Be concise, empathetic, and never diagnose or prescribe. If asked about anything unrelated to blood donation, politely redirect to the topic.`;

/** Never return an AI response without the mandatory medical disclaimer. */
function ensureDisclaimer(answer: string): string {
  const trimmed = answer.trim();
  if (trimmed.includes(MEDICAL_DISCLAIMER)) return trimmed;
  return `${trimmed}\n\n${MEDICAL_DISCLAIMER}`;
}

function chatCompletionsUrl(): string {
  if (env.OPENAI_API_URL) return env.OPENAI_API_URL.replace(/\/+$/, "");
  // `sk-or-` keys are OpenRouter keys, which use an OpenAI-compatible API.
  return env.OPENAI_API_KEY?.startsWith("sk-or-")
    ? "https://openrouter.ai/api/v1/chat/completions"
    : "https://api.openai.com/v1/chat/completions";
}

export async function askAssistant(input: ChatInput): Promise<string> {
  if (!env.OPENAI_API_KEY) {
    throw new ApiError(503, "AI assistant is not configured");
  }

  const isOpenRouter =
    env.OPENAI_API_KEY.startsWith("sk-or-") ||
    chatCompletionsUrl().includes("openrouter.ai");
  const response = await fetchWithTimeout(
    chatCompletionsUrl(),
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
        ...(isOpenRouter
          ? { "HTTP-Referer": env.CLIENT_URL, "X-Title": "VitalDrop" }
          : {}),
      },
      body: JSON.stringify({
        model: env.OPENAI_MODEL,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: input.message },
        ],
        temperature: 0.4,
        max_tokens: 500,
      }),
    }
  );

  const body = (await readJsonResponse(response, "AI service request failed")) as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new ApiError(502, body.error?.message ?? "AI service request failed");
  }
  const answer = body.choices?.[0]?.message?.content;
  if (!answer) throw new ApiError(502, "AI service returned an empty response");
  return ensureDisclaimer(answer);
}
