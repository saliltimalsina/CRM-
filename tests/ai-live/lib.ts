import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";

export const DIR = path.resolve(__dirname);
export const FIX = path.join(DIR, "fixtures");
export const RESULTS_JSON = path.join(DIR, "results.json");
export const BASE = process.env.AI_LIVE_BASE ?? "http://localhost:3200";
export const OWNER = { shop: "Shrestha Kirana ra Kapada Pasal", name: "Bikash Shrestha", phone: "9851000001", password: "secret123" };

// Groq free tier is ~8K tokens/min per model and every call carries a ~2.5K-token system prompt,
// so calls are spaced well apart to keep gpt-oss-120b from 429-ing into the fallbacks.
export const SPACING_MS = Number(process.env.AI_LIVE_SPACING_MS ?? 20_000);

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function launch(): Promise<Browser> {
  return chromium.launch();
}

export async function loggedInContext(browser: Browser, base = BASE): Promise<BrowserContext> {
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  await login(page);
  await page.close();
  return context;
}

export async function login(page: Page) {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  if (page.url().includes("/setup")) {
    await page.getByLabel("Shop name").fill(OWNER.shop);
    await page.getByLabel("Your name").fill(OWNER.name);
    await page.getByLabel("Mobile number").fill(OWNER.phone);
    await page.getByLabel("Password").fill(OWNER.password);
    await page.getByRole("button", { name: "Start using Khata" }).click();
  } else if (page.url().includes("/login")) {
    await page.getByLabel("Mobile number").fill(OWNER.phone);
    await page.getByLabel("Password").fill(OWNER.password);
    await page.getByRole("button", { name: "Log in" }).click();
  }
  await page.getByRole("heading", { name: /Good (morning|afternoon|evening)/ }).waitFor({ timeout: 20_000 });
}

export type AiCallFile = { path: string; mime: string };

export type CallRecord = {
  id: string;
  category: string;
  input: string;
  files: string[];
  history?: { role: string; text: string }[];
  expected: string;
  base: string;
  status: number;
  latencyMs: number;
  retried429: boolean;
  result: unknown;
  at: string;
};

let lastCall = 0;

export async function aiCall(
  context: BrowserContext,
  opts: { text: string; files?: AiCallFile[]; history?: { role: string; text: string }[] },
): Promise<{ status: number; json: unknown; latencyMs: number; retried429: boolean }> {
  const wait = lastCall + SPACING_MS - Date.now();
  if (wait > 0) await sleep(wait);
  let retried429 = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    lastCall = Date.now();
    const multipart: Record<string, string | { name: string; mimeType: string; buffer: Buffer }> = {
      text: opts.text,
      history: JSON.stringify(opts.history ?? []),
    };
    // Playwright's multipart takes one value per key; send the first file under "files".
    const file = opts.files?.[0];
    if (file) multipart.files = { name: path.basename(file.path), mimeType: file.mime, buffer: fs.readFileSync(file.path) };
    const started = Date.now();
    const response = await context.request.post("/api/ai", { multipart, timeout: 180_000 });
    const latencyMs = Date.now() - started;
    const body = await response.text();
    let json: unknown;
    try {
      json = JSON.parse(body);
    } catch {
      json = { raw: body.slice(0, 500) };
    }
    const reply = JSON.stringify(json);
    if ((response.status() === 429 || /\b429\b/.test(reply)) && attempt === 0) {
      retried429 = true;
      await sleep(65_000);
      continue;
    }
    return { status: response.status(), json, latencyMs, retried429 };
  }
  throw new Error("unreachable");
}

export function loadResults(): CallRecord[] {
  try {
    return JSON.parse(fs.readFileSync(RESULTS_JSON, "utf8"));
  } catch {
    return [];
  }
}

export function saveRecord(record: CallRecord) {
  const all = loadResults().filter((r) => r.id !== record.id);
  all.push(record);
  fs.writeFileSync(RESULTS_JSON, JSON.stringify(all, null, 2));
}

export async function csv(context: BrowserContext, kind: "customers" | "products" | "sales" | "expenses") {
  const res = await context.request.get(`/api/export/${kind}`);
  const text = (await res.text()).replace(/^﻿/, "");
  const lines = text.trim().split(/\r?\n/);
  const parse = (line: string) => {
    const out: string[] = [];
    let cur = "";
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ",") {
        out.push(cur);
        cur = "";
      } else cur += ch;
    }
    out.push(cur);
    return out;
  };
  const [head, ...rows] = lines.map(parse);
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
