import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { commitDraft } from "@/lib/ai/commit";
import { bestMatch, nameScore } from "@/lib/ai/match";
import { answerQuery, buildDraft, runAi } from "@/lib/ai/pipeline";
import { chat, extractJson, setFetchForTests } from "@/lib/ai/providers";
import { parseAiOutput, parseLooseNumber, QUERY_TYPES } from "@/lib/ai/schema";
import type { SaleDraft } from "@/lib/ai/types";
import type { Actor } from "@/lib/services/core";
import { createCustomer, listCustomers } from "@/lib/services/customers";
import { createProduct, listProducts } from "@/lib/services/products";
import { getSale } from "@/lib/services/sales";
import { addStaff } from "@/lib/services/shop";
import { freshShop, rs } from "./helpers";

let actor: Actor;
beforeEach(() => {
  actor = freshShop();
});

const ctx = () => ({ customers: listCustomers(actor.shopId), products: listProducts(actor.shopId) });

describe("parseAiOutput with odd model output", () => {
  it("accepts loose numbers, extra keys and missing intent", () => {
    const out = parseAiOutput({ extra: 1, amount: "Rs. 4,000", paid_amount: "1.5 lakh", bill_discount: "४००", items: [{ name: "Shirt", qty: "2" }] });
    expect(out.intent).toBeUndefined();
    expect(out.amount).toBe(4000);
    expect(out.paid_amount).toBe(150000);
    expect(out.bill_discount).toBe(400);
    expect(out.items![0].qty).toBe(2);
    expect(parseAiOutput(null)).toEqual({});
    expect(parseLooseNumber("4k")).toBe(4000);
    expect(parseLooseNumber("abc")).toBeNull();
  });

  it("fixed: a customer given as a plain string makes the whole parse throw", () => {
    expect(() => parseAiOutput({ intent: "sale", customer: "Ram", items: [{ name: "Shirt", qty: 1 }] })).not.toThrow();
  });

  it("fixed: items given as one object (not an array) makes the whole parse throw", () => {
    expect(() => parseAiOutput({ intent: "sale", items: { name: "Shirt", qty: 1 } })).not.toThrow();
  });

  it("fixed: a JSON array / string reply makes parse throw instead of falling back to chat", () => {
    expect(() => parseAiOutput([{ intent: "sale" }])).not.toThrow();
    expect(() => parseAiOutput("hello")).not.toThrow();
  });

  it("fixed: query given as a string (\"dues\") makes the whole parse throw", () => {
    expect(() => parseAiOutput({ intent: "query", query: "dues" })).not.toThrow();
  });

  it("fixed: runAi shows zod's raw JSON error to the shop owner when the model returns customer as a string", async () => {
    process.env.GROQ_API_KEY = "test";
    setFetchForTests(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ intent: "sale", customer: "Ram", items: [{ name: "Shirt", qty: 1, unit_price: 100 }] }) } }] }), { status: 200 }),
    );
    try {
      const result = await runAi({ shopId: actor.shopId, role: "owner", text: "Ram lai shirt 100", files: [], history: [] });
      expect(result.kind).toBe("draft");
    } finally {
      setFetchForTests(null);
      process.env.GROQ_API_KEY = "";
    }
  });
});

describe("extractJson", () => {
  it("handles fences, prose before the JSON and braces inside strings", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here you go:\n```json\n{"a":"{x}"}\n```')).toEqual({ a: "{x}" });
    expect(extractJson('{"a":{"b":"}"}}')).toEqual({ a: { b: "}" } });
  });

  it("fixed: prose after the JSON that contains '}' breaks extraction", () => {
    expect(extractJson('{"intent":"chat"} Hope this helps :}')).toEqual({ intent: "chat" });
  });

  it("fixed: a '{' in prose before the JSON breaks extraction", () => {
    expect(extractJson('Sure {here}: {"intent":"chat"}')).toEqual({ intent: "chat" });
  });
});

describe("name matching", () => {
  it("a lone short first name does not match a different longer name", () => {
    const people = [{ name: "Ramesh Thapa" }];
    expect(bestMatch("Ram", people, (p) => [p.name]).match).toBeNull();
    expect(nameScore("Ram", "Ramesh")).toBeLessThan(0.75);
  });

  it("two customers with the same first name are ambiguous, not auto-picked", () => {
    const people = [{ name: "Ram Sharma" }, { name: "Ram Thapa" }];
    expect(bestMatch("Ram", people, (p) => [p.name]).match).toBeNull();
  });

  it("fixed: Devanagari vowel signs are stripped, so कमला (Kamala) is an exact match for कमल (Kamal)", () => {
    expect(nameScore("कमला", "कमल")).toBeLessThan(0.75);
  });

  it("fixed: Devanagari मीना (Meena) is an exact match for मोना (Mona)", () => {
    expect(bestMatch("मीना", [{ name: "मोना" }], (p) => [p.name]).match).toBeNull();
  });
});

describe("buildDraft edge cases", () => {
  it("qty null or negative becomes 1; lineTotal with qty 0 becomes the unit price", () => {
    const { draft } = buildDraft(parseAiOutput({ intent: "sale", items: [{ name: "A", qty: null, unit_price: 10 }, { name: "B", qty: -2, unit_price: 5 }, { name: "C", qty: 0, line_total: 30 }] }), ctx());
    const items = (draft as SaleDraft).items;
    expect(items.map((i) => i.qty)).toEqual([1, 1, 1]);
    expect(items[2].unitPrice).toBe(30);
  });

  it("fixed: '3 pens 100' (a line total) is saved as Rs 99.99, not Rs 100", () => {
    const ram = createCustomer(actor, { name: "Ram" });
    const { draft } = buildDraft(parseAiOutput({ intent: "sale", customer: { name: "Ram" }, items: [{ name: "Pen", qty: 3, line_total: 100 }] }), ctx());
    const result = commitDraft(actor, draft, null);
    const sale = getSale(actor.shopId, Number(result.href.split("/").pop()))!;
    expect(sale.customer_id).toBe(ram);
    expect(sale.total).toBe(rs(100));
  });

  it("fixed: an AI walk-in sale of 0.5 kg at Rs 128.17 (fully paid) cannot be saved", () => {
    const { draft } = buildDraft(parseAiOutput({ intent: "sale", items: [{ name: "Rice", qty: 0.5, unit_price: 128.17 }] }), ctx());
    expect(() => commitDraft(actor, draft, null)).not.toThrow();
  });
});

describe("answerQuery on an empty shop", () => {
  it("answers every query type without throwing", () => {
    for (const type of [...QUERY_TYPES, "unknown_type"]) {
      for (const period of [null, "today", "all", "garbage"]) {
        const result = answerQuery(actor.shopId, "owner", parseAiOutput({ intent: "query", query: { type, period, name: "Nobody" } }));
        expect(result.kind).toBe("answer");
        expect(result.reply.length).toBeGreaterThan(0);
      }
    }
  });

  it("hides profit from staff", () => {
    const result = answerQuery(actor.shopId, "staff", parseAiOutput({ intent: "query", query: { type: "profit" } }));
    expect(result.reply).toBe("Only the owner can see profit.");
  });

  it("fixed: staff learn a product's cost price through an AI product draft", async () => {
    createProduct(actor, { name: "Shirt", sellPrice: rs(2000), costPrice: rs(1200), stock: 5 });
    const staffId = addStaff(actor, { name: "S", phone: "9811111111", password: "secret123" });
    expect(staffId).toBeGreaterThan(0);
    process.env.GROQ_API_KEY = "test";
    setFetchForTests(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ intent: "product", product: { name: "Shirt", sell_price: 2100 } }) } }] }), { status: 200 }),
    );
    try {
      const result = await runAi({ shopId: actor.shopId, role: "staff", text: "shirt ko price 2100", files: [], history: [] });
      expect(result.kind).toBe("draft");
      if (result.kind === "draft" && result.draft.type === "product") expect(result.draft.costPrice).not.toBe(1200);
    } finally {
      setFetchForTests(null);
      process.env.GROQ_API_KEY = "";
    }
  });
});

describe("chat() providers", () => {
  type Call = { url: string; body: Record<string, unknown> };
  let calls: Call[];
  const env = { ...process.env };

  beforeEach(() => {
    calls = [];
  });
  afterEach(() => {
    setFetchForTests(null);
    for (const key of ["GROQ_API_KEY", "OPENROUTER_API_KEY", "GROQ_TEXT_MODELS", "OPENROUTER_TEXT_MODELS", "AI_ALLOW_PAID_MODELS"]) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  });

  function mock(handler: (call: Call, n: number) => Response) {
    setFetchForTests(async (url, init) => {
      const call = { url: String(url), body: JSON.parse(String(init?.body)) };
      calls.push(call);
      return handler(call, calls.length);
    });
  }
  const ok = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });

  it("falls back in order: groq models, then free openrouter models", async () => {
    process.env.GROQ_API_KEY = "g";
    process.env.OPENROUTER_API_KEY = "o";
    process.env.GROQ_TEXT_MODELS = "g1,g2";
    process.env.OPENROUTER_TEXT_MODELS = "x/paid-model,y/free-one:free";
    mock((_c, n) => (n < 3 ? new Response("busy", { status: 503 }) : ok('{"intent":"chat"}')));
    const result = await chat([{ role: "user", content: "hi" }], { kind: "text" });
    expect(calls.map((c) => c.body.model)).toEqual(["g1", "g2", "y/free-one:free"]);
    expect(result.model).toBe("y/free-one:free");
  });

  it("never calls a paid OpenRouter model unless AI_ALLOW_PAID_MODELS=1", async () => {
    process.env.GROQ_API_KEY = "";
    process.env.OPENROUTER_API_KEY = "o";
    process.env.OPENROUTER_TEXT_MODELS = "anthropic/claude-x,openai/gpt-x,openrouter/auto";
    mock(() => ok("{}"));
    await expect(chat([{ role: "user", content: "hi" }], { kind: "text" })).rejects.toThrow();
    expect(calls).toHaveLength(0);
    process.env.AI_ALLOW_PAID_MODELS = "1";
    await chat([{ role: "user", content: "hi" }], { kind: "text" });
    expect(calls[0].body.model).toBe("anthropic/claude-x");
  });

  it("retries once without response_format/reasoning_effort on a 400 about JSON mode", async () => {
    process.env.GROQ_API_KEY = "g";
    process.env.GROQ_TEXT_MODELS = "openai/gpt-oss-20b";
    process.env.OPENROUTER_API_KEY = "";
    mock((_c, n) => (n === 1 ? new Response("response_format json_object not supported", { status: 400 }) : ok('{"intent":"chat"}')));
    await chat([{ role: "user", content: "hi" }], { kind: "text", json: true });
    expect(calls).toHaveLength(2);
    expect(calls[0].body.response_format).toBeDefined();
    expect(calls[0].body.reasoning_effort).toBe("low");
    expect(calls[1].body.response_format).toBeUndefined();
    expect(calls[1].body.reasoning_effort).toBeUndefined();
  });

  it("moves to the next model when the reply fails validation", async () => {
    process.env.GROQ_API_KEY = "g";
    process.env.GROQ_TEXT_MODELS = "a,b";
    process.env.OPENROUTER_API_KEY = "";
    mock((c) => ok(c.body.model === "a" ? "not json" : '{"ok":1}'));
    const result = await chat([{ role: "user", content: "hi" }], { kind: "text", validate: (s) => s.startsWith("{") });
    expect(result.model).toBe("b");
  });
});
