import { beforeEach, describe, expect, it } from "vitest";
import { commitDraft } from "@/lib/ai/commit";
import { buildDraft } from "@/lib/ai/pipeline";
import { parseAiOutput } from "@/lib/ai/schema";
import type { SaleDraft } from "@/lib/ai/types";
import type { Actor } from "@/lib/services/core";
import { createCustomer, listCustomers } from "@/lib/services/customers";
import { createProduct, listProducts } from "@/lib/services/products";
import { freshShop, rs } from "./helpers";

let actor: Actor;
beforeEach(() => {
  actor = freshShop();
  createCustomer(actor, { name: "Ram Sharma" });
  createCustomer(actor, { name: "Ram Thapa" });
  createCustomer(actor, { name: "Sita Gurung" });
  createProduct(actor, { name: "Jacket", sellPrice: rs(7500), stock: 5 });
});

const context = (userText: string) => ({ customers: listCustomers(actor.shopId), products: listProducts(actor.shopId), userText });

describe("live-AI findings", () => {
  it("keeps 'Ram' ambiguous even when the model picks Ram Sharma on its own", () => {
    const output = parseAiOutput({ intent: "sale", customer: { name: "Ram Sharma" }, items: [{ name: "Jacket", qty: 1 }] });
    const { draft } = buildDraft(output, context("Ram lai 1 jacket"));
    const sale = draft as SaleDraft;
    expect(sale.customer?.status).toBe("ambiguous");
    expect(sale.customer?.id).toBeNull();
    expect(sale.customer?.candidates.map((c) => c.name).sort()).toEqual(["Ram Sharma", "Ram Thapa"]);
  });

  it("uses name_as_written when the model provides it", () => {
    const output = parseAiOutput({ intent: "sale", customer: { name: "Ram Sharma", as_written: "Ram dai" }, items: [{ name: "Jacket", qty: 1 }] });
    expect((buildDraft(output, context("")).draft as SaleDraft).customer?.status).toBe("ambiguous");
  });

  it("still matches when the owner wrote the full name, or the first name is unique", () => {
    const full = buildDraft(parseAiOutput({ intent: "sale", customer: { name: "Ram Sharma" }, items: [{ name: "Jacket", qty: 1 }] }), context("Ram Sharma lai 1 jacket"));
    expect((full.draft as SaleDraft).customer?.status).toBe("matched");
    const sita = buildDraft(parseAiOutput({ intent: "sale", customer: { name: "Sita Gurung" }, items: [{ name: "Jacket", qty: 1 }] }), context("Sita lai 1 jacket"));
    expect((sita.draft as SaleDraft).customer?.status).toBe("matched");
  });

  it("refuses to save an ambiguous customer instead of creating a duplicate", () => {
    const { draft } = buildDraft(parseAiOutput({ intent: "sale", customer: { name: "Ram" }, items: [{ name: "Jacket", qty: 1 }] }), context("Ram lai 1 jacket"));
    expect(() => commitDraft(actor, draft, null)).toThrow(/Choose which customer/);
    expect(listCustomers(actor.shopId).filter((c) => c.name === "Ram")).toHaveLength(0);
  });

  it("converts a printed BS date in code (2083/08/14 → 2026-11-30)", () => {
    const { draft } = buildDraft(parseAiOutput({ intent: "expense", amount: 100, date_bs: "2083/08/14" }), context(""));
    expect((draft as { date: string }).date).toBe("2026-11-30");
    const deva = buildDraft(parseAiOutput({ intent: "expense", amount: 100, date_bs: "२०८३-०८-१४" }), context(""));
    expect((deva.draft as { date: string }).date).toBe("2026-11-30");
  });

  it("treats a BS-looking year in the AD field as BS", () => {
    const { draft } = buildDraft(parseAiOutput({ intent: "expense", amount: 100, date: "2083-08-14" }), context(""));
    expect((draft as { date: string }).date).toBe("2026-11-30");
  });
});
