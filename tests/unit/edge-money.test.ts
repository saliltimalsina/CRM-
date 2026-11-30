import { beforeEach, describe, expect, it } from "vitest";
import { all, one } from "@/lib/db";
import { addDays, toPaisa, todayISO } from "@/lib/format";
import type { Actor } from "@/lib/services/core";
import { createCustomer, customerLedger, getCustomer, recordCustomerPayment } from "@/lib/services/customers";
import { createProduct, getProduct } from "@/lib/services/products";
import { summary, topProducts } from "@/lib/services/reports";
import { addSalePayment, createReturn, createSale, getSale, voidSale } from "@/lib/services/sales";
import { freshShop, rs } from "./helpers";

let actor: Actor;
let ram: number;

beforeEach(() => {
  actor = freshShop();
  ram = createCustomer(actor, { name: "Ram Sharma", phone: "9800000000" });
});

// Mirrors what BillForm + createSaleAction send for a "fully paid" bill: the client adds up rupees as floats
// and the action converts each number with toPaisa().
function formSale(items: { qty: number; rupees: number }[], customerId: number | null) {
  const clientTotal = items.reduce((s, i) => s + i.qty * i.rupees, 0);
  return createSale(actor, {
    customerId,
    items: items.map((i, n) => ({ productId: null, name: `Item ${n}`, qty: i.qty, unitPrice: toPaisa(i.rupees), discount: 0 })),
    discount: 0,
    paid: toPaisa(clientTotal),
  });
}

describe("money: fractional quantities and rounding", () => {
  it("stores qty 0.5 kg at Rs 333.33 as Rs 166.67 (half-up on the line)", () => {
    const sale = createSale(actor, { items: [{ name: "Rice", qty: 0.5, unitPrice: 33333 }] });
    expect(sale.total).toBe(16667);
    expect(sale.due).toBe(0);
  });

  it("fixed: a fully-paid walk-in sale of 0.5 kg at Rs 128.17 is rejected as udhaaro (client/server rounding differ)", () => {
    // clientTotal = 64.085 -> toPaisa = 6408, server line = round(0.5 * 12817) = 6409
    expect(() => formSale([{ qty: 0.5, rupees: 128.17 }], null)).not.toThrow();
  });

  it("fixed: a fully-paid customer sale of 1.5 kg at Rs 100.05 leaves 1 paisa of udhaaro", () => {
    const sale = formSale([{ qty: 1.5, rupees: 100.05 }], ram);
    expect(sale.due).toBe(0);
    expect(getCustomer(actor.shopId, ram)!.balance).toBe(0);
  });

  it("fixed: returning 3 pieces one at a time from an unpaid Rs 10 line leaves 1 paisa owing", () => {
    const sale = createSale(actor, { customerId: ram, items: [{ name: "Pen", qty: 3, unitPrice: 333.3333 }], paid: 0 });
    const s = getSale(actor.shopId, sale.id)!;
    expect(s.total).toBe(1000);
    const itemId = s.items[0].id;
    createReturn(actor, { saleId: sale.id, items: [{ saleItemId: itemId, qty: 1 }] });
    createReturn(actor, { saleId: sale.id, items: [{ saleItemId: itemId, qty: 1 }] });
    createReturn(actor, { saleId: sale.id, items: [{ saleItemId: itemId, qty: 1 }] });
    const after = getSale(actor.shopId, sale.id)!;
    expect(after.returned).toBe(1000);
    expect(after.due).toBe(0);
    expect(getCustomer(actor.shopId, ram)!.balance).toBe(0);
  });

  it("fixed: returning everything from a bill with a bill discount does not exactly cancel the bill", () => {
    // subtotal 3 x 999 = 2997, bill discount 1 => total 2996; three single returns each round separately
    const sale = createSale(actor, { customerId: ram, items: [{ name: "Cup", qty: 3, unitPrice: 999 }], discount: 1, paid: 0 });
    const itemId = getSale(actor.shopId, sale.id)!.items[0].id;
    for (let i = 0; i < 3; i++) createReturn(actor, { saleId: sale.id, items: [{ saleItemId: itemId, qty: 1 }] });
    expect(getSale(actor.shopId, sale.id)!.due).toBe(0);
  });
});

describe("money: returns", () => {
  it("fixed: the same sale item listed twice in one return is returned twice (over-return, stock and money inflated)", () => {
    const shirt = createProduct(actor, { name: "Shirt", sellPrice: rs(1000), stock: 5 });
    const sale = createSale(actor, { customerId: ram, items: [{ productId: shirt, name: "Shirt", qty: 1, unitPrice: rs(1000) }] });
    const itemId = getSale(actor.shopId, sale.id)!.items[0].id;
    expect(() =>
      createReturn(actor, { saleId: sale.id, items: [{ saleItemId: itemId, qty: 1 }, { saleItemId: itemId, qty: 1 }], refund: true }),
    ).toThrow();
    // What actually happens today:
    // returned_qty = 2 of 1, stock = 6 (was 5), refund Rs 2,000 on a Rs 1,000 bill.
  });

  it("documents the over-return damage (current behavior)", () => {
    const shirt = createProduct(actor, { name: "Shirt", sellPrice: rs(1000), stock: 5 });
    const sale = createSale(actor, { customerId: ram, items: [{ productId: shirt, name: "Shirt", qty: 1, unitPrice: rs(1000) }] });
    const itemId = getSale(actor.shopId, sale.id)!.items[0].id;
    try {
      createReturn(actor, { saleId: sale.id, items: [{ saleItemId: itemId, qty: 1 }, { saleItemId: itemId, qty: 1 }], refund: true });
    } catch {
      return; // fixed
    }
    const s = getSale(actor.shopId, sale.id)!;
    expect(s.items[0].returned_qty).toBe(2);
    expect(getProduct(actor.shopId, shirt)!.stock).toBe(6); // 5 - 1 sold + 2 "returned"
    expect(s.returned).toBe(rs(2000));
  });

  it("fixed: credit left on a bill by a return ('kept as advance') is never applied to the customer's next udhaaro bill", () => {
    const s1 = createSale(actor, { customerId: ram, items: [{ name: "Shirt", qty: 2, unitPrice: rs(500) }] }); // paid 1000
    const itemId = getSale(actor.shopId, s1.id)!.items[0].id;
    createReturn(actor, { saleId: s1.id, items: [{ saleItemId: itemId, qty: 1 }], refund: false }); // Rs 500 kept as advance
    expect(getCustomer(actor.shopId, ram)!.balance).toBe(-rs(500));
    const s2 = createSale(actor, { customerId: ram, items: [{ name: "Cap", qty: 1, unitPrice: rs(800) }], paid: 0 });
    // Customer balance is Rs 300 but the new bill says Rs 800 due and is "unpaid".
    expect(getCustomer(actor.shopId, ram)!.balance).toBe(rs(300));
    expect(s2.due).toBe(rs(300));
    expect(getSale(actor.shopId, s2.id)!.status).toBe("partial");
  });

  it("fixed: a walk-in return without refund says 'kept as advance' but there is no khata to keep it on", () => {
    const sale = createSale(actor, { items: [{ name: "Soap", qty: 2, unitPrice: rs(100) }] });
    const itemId = getSale(actor.shopId, sale.id)!.items[0].id;
    const result = createReturn(actor, { saleId: sale.id, items: [{ saleItemId: itemId, qty: 1 }], refund: false });
    // Either refund must be forced for walk-ins, or the return must be refused. Today Rs 100 vanishes.
    expect(result.refunded).toBe(rs(100));
  });

  it("refunds after a partial payment only what was overpaid", () => {
    const sale = createSale(actor, { customerId: ram, items: [{ name: "Shoe", qty: 2, unitPrice: rs(1000) }], paid: rs(1500) });
    const itemId = getSale(actor.shopId, sale.id)!.items[0].id;
    const r = createReturn(actor, { saleId: sale.id, items: [{ saleItemId: itemId, qty: 1 }], refund: true });
    expect(r.amount).toBe(rs(1000));
    expect(r.refunded).toBe(rs(500));
    expect(getSale(actor.shopId, sale.id)!.due).toBe(0);
    expect(getCustomer(actor.shopId, ram)!.balance).toBe(0);
  });
});

describe("money: advances and voids", () => {
  it("voiding a sale that consumed an advance gives the advance back", () => {
    recordCustomerPayment(actor, { customerId: ram, amount: rs(500) });
    const sale = createSale(actor, { customerId: ram, items: [{ name: "Bag", qty: 1, unitPrice: rs(1000) }], paid: 0 });
    expect(sale.due).toBe(rs(500));
    voidSale(actor, sale.id);
    expect(getCustomer(actor.shopId, ram)!.balance).toBe(-rs(500));
    const ledger = customerLedger(actor.shopId, ram);
    expect(ledger.at(-1)!.balance).toBe(-rs(500));
  });

  it("voiding a bill after one khata payment covered several bills moves that money to the other bills", () => {
    const a = createSale(actor, { customerId: ram, date: "2026-11-01", items: [{ name: "A", qty: 1, unitPrice: rs(1000) }], paid: 0 });
    const b = createSale(actor, { customerId: ram, date: "2026-11-02", items: [{ name: "B", qty: 1, unitPrice: rs(1000) }], paid: 0 });
    recordCustomerPayment(actor, { customerId: ram, amount: rs(1500) });
    voidSale(actor, a.id);
    expect(getSale(actor.shopId, b.id)!.due).toBe(0);
    expect(getCustomer(actor.shopId, ram)!.balance).toBe(-rs(500));
    expect(customerLedger(actor.shopId, ram).at(-1)!.balance).toBe(-rs(500));
  });

  it("addSalePayment rejects more than the due", () => {
    const sale = createSale(actor, { customerId: ram, items: [{ name: "A", qty: 1, unitPrice: rs(1000) }], paid: 0 });
    expect(() => addSalePayment(actor, { saleId: sale.id, amount: rs(1001) })).toThrow();
  });
});

describe("reports", () => {
  it("fixed: summary.newCredit counts a fully refunded same-day return as new udhaaro", () => {
    const sale = createSale(actor, { customerId: ram, items: [{ name: "Shirt", qty: 1, unitPrice: rs(1000) }] });
    const itemId = getSale(actor.shopId, sale.id)!.items[0].id;
    createReturn(actor, { saleId: sale.id, items: [{ saleItemId: itemId, qty: 1 }], refund: true });
    expect(getCustomer(actor.shopId, ram)!.balance).toBe(0);
    expect(summary(actor.shopId, "today").newCredit).toBe(0); // actual: Rs 1,000
  });

  it("fixed: summary.newCredit ignores an advance applied to a back-dated sale (advance rows are dated today)", () => {
    recordCustomerPayment(actor, { customerId: ram, amount: rs(400), date: addDays(todayISO(), -3) });
    createSale(actor, { customerId: ram, date: addDays(todayISO(), -2), items: [{ name: "A", qty: 1, unitPrice: rs(1000) }], paid: 0 });
    expect(getCustomer(actor.shopId, ram)!.balance).toBe(rs(600));
    expect(summary(actor.shopId, "week").newCredit).toBe(rs(600)); // actual: Rs 1,000
  });

  it("summary does not count advance moves as money received", () => {
    recordCustomerPayment(actor, { customerId: ram, amount: rs(400) });
    createSale(actor, { customerId: ram, items: [{ name: "A", qty: 1, unitPrice: rs(1000) }], paid: 0 });
    expect(summary(actor.shopId, "today").received).toBe(rs(400));
  });

  it("cancelled bills are excluded from summary totals and cost", () => {
    const p = createProduct(actor, { name: "Shirt", sellPrice: rs(1000), costPrice: rs(600), stock: 5 });
    const sale = createSale(actor, { items: [{ productId: p, name: "Shirt", qty: 1, unitPrice: rs(1000) }] });
    voidSale(actor, sale.id);
    const s = summary(actor.shopId, "today");
    expect(s.salesTotal).toBe(0);
    expect(s.grossProfit).toBe(0);
    expect(s.received).toBe(0);
  });

  it("fixed: topProducts amount/profit ignore the bill discount, so they disagree with summary", () => {
    const p = createProduct(actor, { name: "Shirt", sellPrice: rs(1000), costPrice: rs(600), stock: 5 });
    createSale(actor, { items: [{ productId: p, name: "Shirt", qty: 2, unitPrice: rs(1000) }], discount: rs(500) });
    const s = summary(actor.shopId, "today");
    const [top] = topProducts(actor.shopId, "today");
    expect(top.amount).toBe(s.netSales); // 1500 vs 2000
    expect(Math.round(top.profit)).toBe(s.grossProfit); // 300 vs 800
  });

  it("topProducts amounts are reduced by returns", () => {
    const p = createProduct(actor, { name: "Shirt", sellPrice: rs(1000), costPrice: rs(600), stock: 5 });
    const sale = createSale(actor, { items: [{ productId: p, name: "Shirt", qty: 2, unitPrice: rs(1000) }] });
    const itemId = getSale(actor.shopId, sale.id)!.items[0].id;
    createReturn(actor, { saleId: sale.id, items: [{ saleItemId: itemId, qty: 1 }], refund: true });
    const [top] = topProducts(actor.shopId, "today");
    expect(top.qty).toBe(1);
    expect(top.amount).toBe(rs(1000));
    expect(summary(actor.shopId, "today").grossProfit).toBe(rs(400));
  });
});

// ---------- randomized property test ----------

function prng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

describe("property: random sales, payments, returns and voids keep the books consistent", () => {
  for (const seed of [1, 2, 3, 7, 42, 99, 123, 2026]) {
    it(`seed ${seed}`, () => {
      const rand = prng(seed);
      const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
      const customers = [ram, createCustomer(actor, { name: "Sita" }), createCustomer(actor, { name: "Hari" })];
      const products = [
        createProduct(actor, { name: "Rice", unit: "kg", sellPrice: 12817, costPrice: 9000, stock: 1000 }),
        createProduct(actor, { name: "Shirt", sellPrice: rs(1500), costPrice: rs(900), stock: 1000 }),
        createProduct(actor, { name: "Oil", sellPrice: 33333, costPrice: 25000, stock: 1000 }),
      ];
      const sales: number[] = [];
      for (let step = 0; step < 120; step++) {
        const op = rand();
        try {
          if (op < 0.4) {
            const items = Array.from({ length: 1 + Math.floor(rand() * 3) }, () => {
              const p = pick(products);
              const prod = getProduct(actor.shopId, p)!;
              const qty = pick([1, 2, 3, 0.5, 1.5, 0.25]);
              const gross = Math.round(qty * prod.sell_price);
              return { productId: p, name: prod.name, qty, unitPrice: prod.sell_price, discount: rand() < 0.3 ? Math.floor(gross * 0.1) : 0 };
            });
            const customerId = rand() < 0.8 ? pick(customers) : null;
            const sub = items.reduce((s, i) => s + Math.round(i.qty * i.unitPrice) - i.discount, 0);
            const discount = rand() < 0.3 ? Math.floor(sub * 0.05) : 0;
            const total = sub - discount;
            const paid = customerId ? pick([0, total, Math.floor(total / 3)]) : total;
            sales.push(createSale(actor, { customerId, items, discount, paid }).id);
          } else if (op < 0.6) {
            recordCustomerPayment(actor, { customerId: pick(customers), amount: Math.ceil(rand() * rs(2000)) });
          } else if (op < 0.75 && sales.length) {
            const s = getSale(actor.shopId, pick(sales))!;
            if (s.voided || s.due <= 0) continue;
            addSalePayment(actor, { saleId: s.id, amount: Math.max(1, Math.floor(s.due / 2)) });
          } else if (op < 0.9 && sales.length) {
            const s = getSale(actor.shopId, pick(sales))!;
            if (s.voided) continue;
            const item = pick(s.items);
            const left = item.qty - item.returned_qty;
            if (left <= 0) continue;
            createReturn(actor, { saleId: s.id, items: [{ saleItemId: item.id, qty: Math.min(left, pick([1, 0.5, left])) }], refund: rand() < 0.5 || !s.customer_id });
          } else if (sales.length) {
            const s = getSale(actor.shopId, pick(sales))!;
            if (s.voided || s.returns.length) continue;
            voidSale(actor, s.id);
          }
        } catch (error) {
          if (!(error instanceof Error) || error.constructor.name !== "UserError") throw error;
        }

        // Invariant 1: each customer's balance equals the ledger's final running balance
        for (const c of customers) {
          const ledger = customerLedger(actor.shopId, c);
          expect(getCustomer(actor.shopId, c)!.balance).toBe(ledger.at(-1)?.balance ?? 0);
        }
      }

      // Invariant 2: no live sale has negative paid unless it had a refund; advance pairs net to zero
      for (const id of sales) {
        const s = getSale(actor.shopId, id)!;
        const refunds = s.payments.filter((p) => p.amount < 0).length;
        if (!s.voided && !refunds) expect(s.paid).toBeGreaterThanOrEqual(0);
      }
      const advanceNet = one<{ v: number }>("SELECT COALESCE(SUM(amount),0) v FROM payments WHERE method = 'advance'")!.v;
      expect(advanceNet).toBe(0);

      // Invariant 3: stock = initial - sold + returned (+ voided-back, since voided bills are excluded from sold)
      for (const p of products) {
        const sold = one<{ v: number }>(
          "SELECT COALESCE(SUM(si.qty - si.returned_qty),0) v FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE si.product_id = ? AND s.voided = 0",
          p,
        )!.v;
        expect(getProduct(actor.shopId, p)!.stock).toBeCloseTo(1000 - sold, 6);
      }

      // Invariant 4: summary reconciles with the raw tables
      const s = summary(actor.shopId, "all");
      const live = all<{ total: number }>("SELECT total FROM sales WHERE voided = 0");
      expect(s.salesTotal).toBe(live.reduce((a, r) => a + r.total, 0));
      const custBalances = customers.reduce((a, c) => a + getCustomer(actor.shopId, c)!.balance, 0);
      const walkInDue = one<{ v: number }>(
        `SELECT COALESCE(SUM(s.total - COALESCE((SELECT SUM(amount) FROM payments WHERE sale_id = s.id),0) - COALESCE((SELECT SUM(amount) FROM returns WHERE sale_id = s.id),0)),0) v
         FROM sales s WHERE s.customer_id IS NULL AND s.voided = 0`,
      )!.v;
      // Everything sold, minus returns, minus money received, is what customers (and walk-ins) still owe.
      expect(s.netSales - s.received).toBe(custBalances + walkInDue);
    });
  }
});
