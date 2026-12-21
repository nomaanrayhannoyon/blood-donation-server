import { env } from "../../config/env.js";
import { ApiError } from "../../utils/api-error.js";
import { fetchWithTimeout } from "../../utils/external-request.js";
import type { ChatInput } from "./chat.validation.js";

const SYSTEM_PROMPT = `You are VitalDrop's blood donation assistant. Answer only questions about blood donation using accurate, general guidance.
Cover: donor eligibility (age, weight, health, medications, travel), preparation (hydration, food, sleep, identification), the donation process (registration, screening, donation, rest), and aftercare (fluids, rest, site care, when to seek medical advice).
Always include this medical disclaimer in your reply: "This guidance is general information only and is not medical advice. Please consult a qualified healthcare professional or your local blood bank for advice specific to you."
Be concise, empathetic, and never diagnose or prescribe. If asked about anything unrelated to blood donation, politely redirect to the topic.`;

export async function askAssistant(input: ChatInput): Promise<string> {
  if (!env.OPENAI_API_KEY) {
    throw new ApiError(503, "AI assistant is not configured");
  }

  const response = await fetchWithTimeout(
    "https://api.openai.com/v1/chat/completions",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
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

  const body = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new ApiError(502, body.error?.message ?? "AI service request failed");
  }
  const answer = body.choices?.[0]?.message?.content;
  if (!answer) throw new ApiError(502, "AI service returned an empty response");
  return answer;
}
