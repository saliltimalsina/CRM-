// Direct provider probe: shows status, error body and rate-limit headers (never the key).
import fs from "node:fs";
import path from "node:path";
const env = Object.fromEntries(fs.readFileSync(path.resolve(__dirname, "../../.env.local"), "utf8").split("\n").filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "")]));
const img = "data:image/png;base64," + fs.readFileSync(path.join(__dirname, "fixtures/esewa.png")).toString("base64");
const messages = [{ role: "system", content: "Return JSON {\"amount\":number,\"from\":string}." }, { role: "user", content: [{ type: "text", text: "Read this and create the right record." }, { type: "image_url", image_url: { url: img } }] }];
async function probe(label: string, url: string, key: string, model: string, extra: Record<string, unknown>) {
  const t = Date.now();
  const r = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ model, messages, temperature: 0.1, max_tokens: 512, response_format: { type: "json_object" }, ...extra }) });
  const body = await r.text();
  const rl = [...r.headers.entries()].filter(([k]) => k.includes("ratelimit") || k === "retry-after").map(([k, v]) => `${k}=${v}`).join(" ");
  console.log(`${label} ${model} -> ${r.status} ${Date.now() - t}ms ${rl}\n  ${body.slice(0, 400).replace(/\n/g, " ")}`);
}
(async () => {
  const which = process.argv[2] ?? "all";
  if (which === "groq" || which === "all") {
    await probe("groq#1", "https://api.groq.com/openai/v1/chat/completions", env.GROQ_API_KEY, "qwen/qwen3.8-27b", { reasoning_effort: "none" });
    await probe("groq#2", "https://api.groq.com/openai/v1/chat/completions", env.GROQ_API_KEY, "qwen/qwen3.8-27b", { reasoning_effort: "none" });
  }
  if (which === "or" || which === "all") {
    await probe("openrouter", "https://openrouter.ai/api/v1/chat/completions", env.OPENROUTER_API_KEY, "google/gemma-4-31b-it:free", {});
  }
})();
