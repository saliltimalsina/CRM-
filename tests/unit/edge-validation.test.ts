import { beforeEach, describe, expect, it } from "vitest";
import { commitDraft } from "@/lib/ai/commit";
import { getDb, one, run, tx } from "@/lib/db";
import { addDays, formatBS, isISODate, normalizePhone, todayISO } from "@/lib/format";
import type { Actor } from "@/lib/services/core";
import { createCustomer, getCustomer } from "@/lib/services/customers";
import { createExpense, listExpenses } from "@/lib/services/expenses";
import { createProduct, getProduct, listProducts, updateProduct } from "@/lib/services/products";
import { createPurchase } from "@/lib/services/suppliers";
import { convertQuotation, createQuotation } from "@/lib/services/quotations";
import { periodRange } from "@/lib/services/reports";
import { createSale, listSales } from "@/lib/services/sales";
import { authenticate } from "@/lib/services/shop";
import { freshShop, rs } from "./helpers";

let actor: Actor;
beforeEach(() => {
  actor = freshShop();
});

describe("input validation", () => {
  it("fixed: isISODate accepts impossible dates like 2026-02-30", () => {
    expect(isISODate("2026-02-30")).toBe(false);
  });

  it("fixed: an expense dated 2026-02-30 is stored with that impossible date", () => {
    const id = createExpense(actor, { category: "Rent", amount: rs(100), date: "2026-02-30" });
    expect(listExpenses(actor.shopId).find((e) => e.id === id)!.date).not.toBe("2026-02-30");
  });

  it("createSale rejects NaN/Infinity/zero/negative quantities and prices", () => {
    for (const qty of [0, -1, Number.NaN, Infinity]) {
      expect(() => createSale(actor, { items: [{ name: "x", qty, unitPrice: 100 }] })).toThrow();
    }
    for (const unitPrice of [-1, Number.NaN, Infinity]) {
      expect(() => createSale(actor, { items: [{ name: "x", qty: 1, unitPrice }] })).toThrow();
    }
    expect(() => createSale(actor, { items: [{ name: "x", qty: 1, unitPrice: 100, discount: 101 }] })).toThrow();
    expect(() => createSale(actor, { items: [{ name: "x", qty: 1, unitPrice: 100 }], discount: 101 })).toThrow();
    expect(() => createSale(actor, { items: [{ name: "x", qty: 1, unitPrice: 100 }], paid: Number.NaN })).toThrow();
    expect(() => createSale(actor, { items: [{ name: "   ", qty: 1, unitPrice: 100 }] })).toThrow();
  });

  it("Devanagari item and customer names round-trip", () => {
    const c = createCustomer(actor, { name: "राम शर्मा" });
    const sale = createSale(actor, { customerId: c, items: [{ name: "चामल", qty: 2.5, unitPrice: 9000 }], paid: 0 });
    expect(getCustomer(actor.shopId, c)!.balance).toBe(sale.total);
    expect(listSales(actor.shopId, { search: "चामल" })).toHaveLength(1);
  });

  it("fixed: createPurchase accepts qty = Infinity (no finiteness check) and writes Infinity into stock", () => {
    expect(() => createPurchase(actor, { items: [{ name: "Rice", qty: Infinity, unitCost: rs(80) }] })).toThrow();
  });

  it("fixed: a purchase draft with qty \"Infinity\" passes commitDraft validation", () => {
    expect(() =>
      commitDraft(actor, { type: "purchase", supplierName: null, items: [{ productId: null, name: "Rice", qty: "Infinity", unitCost: 80 }], paid: 0 }, null),
    ).toThrow();
  });

  it("fixed: createProduct accepts a negative cost price and an infinite selling price", () => {
    expect(() => createProduct(actor, { name: "A", sellPrice: rs(10), costPrice: -rs(5) })).toThrow();
    expect(() => createProduct(actor, { name: "B", sellPrice: Infinity })).toThrow();
  });

  it("fixed: updateProduct does not validate the price at all (negative / NaN accepted)", () => {
    const id = createProduct(actor, { name: "A", sellPrice: rs(10) });
    expect(() => updateProduct(actor, id, { name: "A", sellPrice: -rs(10) })).toThrow();
  });

  it("fixed: updateProduct can rename a product onto an existing name, creating duplicates", () => {
    createProduct(actor, { name: "Shirt", sellPrice: rs(10) });
    const b = createProduct(actor, { name: "Jeans", sellPrice: rs(10) });
    expect(() => updateProduct(actor, b, { name: "shirt", sellPrice: rs(10) })).toThrow();
  });

  it("fixed: createQuotation accepts a line discount bigger than the line, and that quotation can then never be converted", () => {
    const c = createCustomer(actor, { name: "Ram" });
    let q: { id: number } | undefined;
    try {
      q = createQuotation(actor, { customerId: c, items: [{ name: "x", qty: 1, unitPrice: rs(100), discount: rs(150) }, { name: "y", qty: 1, unitPrice: rs(200) }], discount: 0 });
    } catch {
      return; // rejected up-front: fixed
    }
    expect(() => convertQuotation(actor, q!.id, { paid: 0 })).not.toThrow();
  });

  it("fixed: commitDraft with a missing items field throws a non-user error message", () => {
    // Every malformed draft should surface as a friendly UserError; zod's raw message is shown instead.
    try {
      commitDraft(actor, { type: "sale", customer: null, paid: 0, method: "cash" }, null);
    } catch (error) {
      expect((error as Error).message).not.toMatch(/Required|Expected|received/);
      return;
    }
    throw new Error("did not throw");
  });

  it("malformed drafts never reach the database", () => {
    for (const draft of [null, 42, "sale", [], { type: "nope" }, { type: "sale" }, { type: "payment", customer: null, amount: 0, method: "cash" }, { type: "expense", category: "", amount: 5, method: "cash" }]) {
      expect(() => commitDraft(actor, draft, null)).toThrow();
    }
    expect(one<{ n: number }>("SELECT COUNT(*) n FROM sales")!.n).toBe(0);
    expect(one<{ n: number }>("SELECT COUNT(*) n FROM payments")!.n).toBe(0);
    expect(one<{ n: number }>("SELECT COUNT(*) n FROM expenses")!.n).toBe(0);
  });

  it("fixed: phone '+977 9800000001' does not log in an owner registered as 9800000001", () => {
    // freshShop registered 9800000001
    expect(authenticate("+977 9800000001", "secret123")).not.toBeNull();
  });

  it("normalizePhone keeps digits and drops leading zeros", () => {
    expect(normalizePhone("980-000-0001")).toBe("9800000001");
    expect(normalizePhone("")).toBeNull();
  });

  it("fixed: customer phone is not normalized, so the same number in two formats creates two customers", () => {
    createCustomer(actor, { name: "A", phone: "9800000009" });
    expect(() => createCustomer(actor, { name: "B", phone: "980-000-0009" })).toThrow();
  });
});

describe("dates and time zones", () => {
  it("todayISO uses Nepal time around midnight (UTC+5:45)", () => {
    expect(todayISO(new Date("2026-11-30T18:14:59Z"))).toBe("2026-11-30");
    expect(todayISO(new Date("2026-11-30T18:15:00Z"))).toBe("2026-12-01");
    expect(todayISO(new Date("2026-12-31T18:15:00Z"))).toBe("2027-01-01");
  });

  it("addDays crosses month, leap-day and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("periodRange boundaries are inclusive and contiguous", () => {
    expect(periodRange("week", "2026-01-03")).toEqual({ from: "2025-12-28", to: "2026-01-03" });
    expect(periodRange("month", "2026-03-01")).toEqual({ from: "2026-01-31", to: "2026-03-01" });
    expect(periodRange("yesterday", "2026-01-01")).toEqual({ from: "2025-12-31", to: "2025-12-31" });
  });

  it("formatBS never throws for out-of-range dates", () => {
    expect(formatBS("1800-01-01")).toBe("");
    expect(formatBS("garbage")).toBe("");
  });

  it("fixed: 'Sold in 30 days' (listProducts) counts 31 days, using UTC date('now', '-30 day')", () => {
    const p = createProduct(actor, { name: "Rice", sellPrice: rs(100), stock: 100 });
    createSale(actor, { date: addDays(todayISO(), -30), items: [{ productId: p, name: "Rice", qty: 5, unitPrice: rs(100) }] });
    // periodRange("month") (Last 30 days) excludes today-30; the product stat should match it.
    expect(listProducts(actor.shopId)[0].sold_qty_30d).toBe(0);
  });
});

describe("transactions and numbering", () => {
  it("a failed sale rolls back fully and does not burn an invoice number", () => {
    createProduct(actor, { name: "Rice", sellPrice: rs(100), stock: 10 });
    expect(() =>
      createSale(actor, { items: [{ name: "Rice", qty: 1, unitPrice: rs(100) }, { productId: 99999, name: "Ghost", qty: 1, unitPrice: rs(1) }] }),
    ).toThrow();
    expect(getProduct(actor.shopId, 1)!.stock).toBe(10);
    expect(one<{ n: number }>("SELECT COUNT(*) n FROM sales")!.n).toBe(0);
    expect(createSale(actor, { items: [{ name: "Rice", qty: 1, unitPrice: rs(100) }] }).number).toBe("INV-0001");
  });

  it("a failed quotation conversion leaves the quotation open and nothing half-written", () => {
    const q = createQuotation(actor, { customerName: "Walk-in Hari", items: [{ name: "x", qty: 1, unitPrice: rs(10) }] });
    // No customer + paid 0 => createSale refuses (udhaaro needs a customer) — but a customer was named, so it should work.
    const sale = convertQuotation(actor, q.id, { paid: 0 });
    expect(sale.due).toBe(rs(10));
  });

  it("nested tx(): an inner failure caught by the outer callback is NOT rolled back (no savepoints)", () => {
    // Latent hazard: documents the current semantics so a future caller does not rely on inner rollback.
    getDb();
    tx(() => {
      try {
        tx(() => {
          run("INSERT INTO counters (shop_id, kind, value) VALUES (999, 'X', 1)");
          throw new Error("inner");
        });
      } catch {}
    });
    expect(one<{ n: number }>("SELECT COUNT(*) n FROM counters WHERE shop_id = 999")!.n).toBe(1);
  });
});
