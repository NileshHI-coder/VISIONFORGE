import { createServerFn } from "@tanstack/react-start";
import { parseModelPayload, type JsonValue } from "./score.ts";

const DEFAULT_MODEL = "qwen/qwen3.8-27b";

export interface GroqQuestionInput {
  id: string;
  prompt: string;
  answerType: string;
}

export interface GroqEvalInput {
  taskId: string;
  imageDataUrl: string;
  questions: GroqQuestionInput[];
  model?: string;
}

export type GroqEvalResult =
  | {
      ok: true;
      model: string;
      latencyMs: number;
      usage: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } | null;
      raw: string;
      answers: { questionId: string; answer: JsonValue; explanation: string }[];
      parseError?: string;
    }
  | { ok: false; error: string; message: string; status?: number };

export const getGroqStatus = createServerFn({ method: "GET" }).handler(async () => {
  return {
    configured: Boolean(process.env.GROQ_API_KEY),
    model: process.env.GROQ_MODEL || DEFAULT_MODEL,
  };
});

function modelPrompt(questions: GroqQuestionInput[]): string {
  const lines = questions.map((q) => `- ${q.id} (${q.answerType}): ${q.prompt}`).join("\n");
  return [
    "You inspect a manufactured metal surface. Answer using only the image.",
    "Return one JSON object and nothing else:",
    '{"answers":[{"question_id":"q1","answer":<typed value>,"explanation":"one sentence"}]}',
    "Formats: integer; yes_no as yes or no; pass_fail as pass or fail;",
    "category_list as an array using scratch, dent, corrosion, crack, deformation, missing_component;",
    "defect_type as one of those names; quadrant as upper-left, upper-right, lower-left, or lower-right;",
    "above_below as above or below; bbox_percent as [left, top, right, bottom] from 0 to 100;",
    'compound as {"total": number, "dominant": defect name}.',
    "Questions:",
    lines,
  ].join("\n");
}

async function groqChat(
  key: string,
  model: string,
  imageDataUrl: string,
  prompt: string,
  jsonMode: boolean,
): Promise<Response> {
  const body: Record<string, unknown> = {
    model,
    temperature: 0,
    max_tokens: 1200,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: prompt },
          { type: "image_url", image_url: { url: imageDataUrl } },
        ],
      },
    ],
  };
  if (jsonMode) body.response_format = { type: "json_object" };
  return fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(40000),
  });
}

function errorFromStatus(status: number): { error: string; message: string } {
  if (status === 401 || status === 403) {
    return { error: "invalid_api_key", message: "Groq rejected the API key." };
  }
  if (status === 413) return { error: "oversized_image", message: "The image was too large for Groq." };
  if (status === 429) return { error: "rate_limit", message: "Groq rate limit or quota was reached." };
  if (status === 404) return { error: "model_unavailable", message: "That Groq model is not available." };
  if (status === 400) return { error: "bad_request", message: "Groq rejected the image or the request." };
  if (status >= 500) return { error: "server_error", message: "Groq had a server error." };
  return { error: "api_error", message: `Groq returned status ${status}.` };
}

export const runGroqEvaluation = createServerFn({ method: "POST" })
  .validator((input: GroqEvalInput) => {
    const questions = Array.isArray(input?.questions) ? input.questions.slice(0, 8) : [];
    return {
      taskId: String(input?.taskId ?? ""),
      imageDataUrl: String(input?.imageDataUrl ?? ""),
      model: input?.model ? String(input.model) : undefined,
      questions: questions.map((q) => ({
        id: String(q.id ?? ""),
        prompt: String(q.prompt ?? ""),
        answerType: String(q.answerType ?? ""),
      })),
    };
  })
  .handler(async ({ data }): Promise<GroqEvalResult> => {
    const key = process.env.GROQ_API_KEY;
    if (!key) {
      return {
        ok: false,
        error: "missing_api_key",
        message: "No Groq API key is configured. Generation and validation still work.",
      };
    }
    if (!data.imageDataUrl.startsWith("data:image/")) {
      return { ok: false, error: "unsupported_image", message: "The image must be a data URL." };
    }
    if (data.imageDataUrl.length > 1_800_000) {
      return { ok: false, error: "oversized_image", message: "The encoded image is too large." };
    }
    if (data.questions.length === 0 || data.questions.some((q) => !q.prompt)) {
      return { ok: false, error: "missing_question", message: "At least one question is required." };
    }

    const model = data.model || process.env.GROQ_MODEL || DEFAULT_MODEL;
    const prompt = modelPrompt(data.questions);
    const started = Date.now();
    let response: Response;
    try {
      response = await groqChat(key, model, data.imageDataUrl, prompt, true);
      if (response.status === 400) {
        response = await groqChat(key, model, data.imageDataUrl, prompt, false);
      } else if (response.status === 429 || response.status >= 500) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        response = await groqChat(key, model, data.imageDataUrl, prompt, true);
      }
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      return {
        ok: false,
        error: timedOut ? "timeout" : "network",
        message: timedOut ? "The Groq request timed out." : "The Groq request failed before a response.",
      };
    }

    const latencyMs = Date.now() - started;
    if (!response.ok) {
      const mapped = errorFromStatus(response.status);
      return { ok: false, ...mapped, status: response.status };
    }

    const payload = (await response.json()) as {
      choices?: { message?: { content?: string | null } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      model?: string;
    };
    const raw = payload.choices?.[0]?.message?.content ?? "";
    if (!raw.trim()) {
      return { ok: false, error: "empty_response", message: "Groq returned an empty response.", status: 200 };
    }
    const parsed = parseModelPayload(raw);
    return {
      ok: true,
      model: payload.model || model,
      latencyMs,
      usage: payload.usage ?? null,
      raw,
      answers: parsed.answers,
      parseError: parsed.error,
    };
  });
