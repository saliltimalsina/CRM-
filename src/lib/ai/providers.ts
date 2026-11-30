export type ChatContent =
  | string
  | ({ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } })[];

export type ChatMessage = { role: "system" | "user" | "assistant"; content: ChatContent };

export type ProviderResult = { content: string; provider: string; model: string };

type Endpoint = { provider: "groq" | "openrouter"; url: string; key: string; model: string };

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

function list(value: string | undefined, fallback: string[]) {
  const items = value?.split(",").map((s) => s.trim()).filter(Boolean);
  return items?.length ? items : fallback;
}

export function aiConfig() {
  return {
    groqKey: process.env.GROQ_API_KEY?.trim() || "",
    openrouterKey: process.env.OPENROUTER_API_KEY?.trim() || "",
    groqText: list(process.env.GROQ_TEXT_MODELS, ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]),
    groqVision: list(process.env.GROQ_VISION_MODELS, ["qwen/qwen3.8-27b"]),
    groqSpeech: process.env.GROQ_SPEECH_MODEL?.trim() || "whisper-large-v3-turbo",
    openrouterText: list(process.env.OPENROUTER_TEXT_MODELS, ["openrouter/free", "nvidia/nemotron-3-ultra-550b-a55b:free"]),
    openrouterVision: list(process.env.OPENROUTER_VISION_MODELS, [
      "nvidia/nemotron-3.5-super-vl:free",
      "google/gemma-4-31b-it:free",
      "google/gemma-4-26b-a4b-it:free",
    ]),
    allowPaid: process.env.AI_ALLOW_PAID_MODELS === "1",
    mock: process.env.AI_PROVIDER === "mock",
  };
}

// The OpenRouter key can spend real money; only free models are used unless explicitly allowed.
export function isFreeOpenRouterModel(model: string) {
  return model.endsWith(":free") || model === "openrouter/free";
}

export function endpointsFor(kind: "text" | "vision"): Endpoint[] {
  const config = aiConfig();
  const endpoints: Endpoint[] = [];
  if (config.groqKey) {
    for (const model of kind === "vision" ? config.groqVision : config.groqText) {
      endpoints.push({ provider: "groq", url: GROQ_URL, key: config.groqKey, model });
    }
  }
  if (config.openrouterKey) {
    for (const model of kind === "vision" ? config.openrouterVision : config.openrouterText) {
      if (!config.allowPaid && !isFreeOpenRouterModel(model)) continue;
      endpoints.push({ provider: "openrouter", url: OPENROUTER_URL, key: config.openrouterKey, model });
    }
  }
  return endpoints;
}

export function aiAvailable() {
  const config = aiConfig();
  return config.mock || !!config.groqKey || !!config.openrouterKey;
}

export class AiUnavailableError extends Error {}

type FetchLike = typeof fetch;
let fetchImpl: FetchLike = (...args) => fetch(...args);
export function setFetchForTests(impl: FetchLike | null) {
  fetchImpl = impl ?? ((...args) => fetch(...args));
}

async function callEndpoint(endpoint: Endpoint, messages: ChatMessage[], json: boolean, timeoutMs: number) {
  const body: Record<string, unknown> = {
    model: endpoint.model,
    messages,
    temperature: 0.1,
    // The JSON reply is small; a big reservation eats Groq's per-minute token budget and causes 429s.
    max_tokens: 1500,
  };
  if (json) body.response_format = { type: "json_object" };
  if (endpoint.provider === "groq" && endpoint.model.startsWith("openai/gpt-oss")) body.reasoning_effort = "low";
  if (endpoint.provider === "groq" && endpoint.model.startsWith("qwen/")) body.reasoning_effort = "none";
  const headers: Record<string, string> = {
    Authorization: `Bearer ${endpoint.key}`,
    "Content-Type": "application/json",
  };
  if (endpoint.provider === "openrouter") {
    headers["X-Title"] = "Khata AI";
  }
  let response = await fetchImpl(endpoint.url, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  // Some models reject JSON mode or reasoning flags; retry once without the optional extras.
  if (response.status === 400) {
    const text = await response.text();
    if (/response_format|json|reasoning/i.test(text)) {
      delete body.response_format;
      delete body.reasoning_effort;
      response = await fetchImpl(endpoint.url, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    } else {
      throw new Error(`${endpoint.provider}/${endpoint.model} 400: ${text.slice(0, 300)}`);
    }
  }
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`${endpoint.provider}/${endpoint.model} ${response.status}: ${text.slice(0, 300)}`);
  }
  const data = (await response.json()) as { choices?: { message?: { content?: string | null } }[]; error?: { message?: string } };
  if (data.error) throw new Error(`${endpoint.provider}/${endpoint.model}: ${data.error.message}`);
  const content = data.choices?.[0]?.message?.content;
  if (!content?.trim()) throw new Error(`${endpoint.provider}/${endpoint.model}: empty reply`);
  return content;
}

export async function chat(
  messages: ChatMessage[],
  options: { kind: "text" | "vision"; json?: boolean; timeoutMs?: number; validate?: (content: string) => boolean },
): Promise<ProviderResult> {
  const endpoints = endpointsFor(options.kind);
  if (endpoints.length === 0) {
    throw new AiUnavailableError(
      options.kind === "vision"
        ? "No AI key that can read images is set. Add GROQ_API_KEY or OPENROUTER_API_KEY in .env.local."
        : "No AI key is set. Add GROQ_API_KEY or OPENROUTER_API_KEY in .env.local.",
    );
  }
  const errors: string[] = [];
  // Overall budget so a chain of slow fallbacks can't keep the shop owner waiting for minutes.
  const deadline = Date.now() + (options.timeoutMs ?? 75_000);
  for (const endpoint of endpoints) {
    const remaining = deadline - Date.now();
    if (remaining < 3_000) break;
    try {
      const content = await callEndpoint(endpoint, messages, options.json ?? true, Math.min(remaining, options.kind === "vision" ? 45_000 : 30_000));
      if (options.validate && !options.validate(content)) {
        errors.push(`${endpoint.provider}/${endpoint.model}: reply was not usable`);
        continue;
      }
      if (errors.length) console.warn("[ai] fell back after errors:", errors);
      return { content, provider: endpoint.provider, model: endpoint.model };
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  console.error("[ai] all providers failed", errors);
  throw new Error(`AI is busy or unreachable right now. Please try again in a minute. (${errors[errors.length - 1] ?? "unknown error"})`);
}

export async function transcribe(audio: Buffer, mime: string, filename = "voice.webm", vocabulary: string[] = []) {
  const config = aiConfig();
  if (!config.groqKey) throw new AiUnavailableError("Voice notes need GROQ_API_KEY in .env.local.");
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)], { type: mime }), filename);
  form.append("model", config.groqSpeech);
  form.append("response_format", "json");
  form.append("temperature", "0");
  // A Nepali/English shop vocabulary hint improves spelling of common words.
  const names = vocabulary.join(", ").slice(0, 600);
  form.append("prompt", `Shop talk in Nepali and English: udhaaro, baaki, diyo, tiryo, rupaiya, hajar, lakh, eSewa, Khalti, bill, kharcha.${names ? " Names: " + names + "." : ""}`);
  const response = await fetchImpl("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.groqKey}` },
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Could not understand the voice note (${response.status}). ${text.slice(0, 200)}`);
  }
  const data = (await response.json()) as { text?: string };
  return (data.text ?? "").trim();
}

export function extractJson(content: string): unknown {
  const trimmed = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // Models sometimes wrap the JSON in prose that itself contains braces; try each balanced object in turn.
    for (let start = trimmed.indexOf("{"); start >= 0; start = trimmed.indexOf("{", start + 1)) {
      const end = balancedEnd(trimmed, start);
      if (end < 0) continue;
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {}
    }
    throw new Error("AI reply was not JSON");
  }
}

function balancedEnd(text: string, start: number) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) return i;
  }
  return -1;
}
