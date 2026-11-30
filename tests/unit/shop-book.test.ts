import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { commitDraft } from "@/lib/ai/commit";
import { buildDraft } from "@/lib/ai/pipeline";
import { parseAiOutput } from "@/lib/ai/schema";
import { daySummaryText, reminderText } from "@/lib/bills";
import { getDb, one, resetDb, run } from "@/lib/db";
import { addDays, bsMonthRange, fiscalYearRange, smsLink, todayISO, viberLink } from "@/lib/format";
import { cashDay, closeCashDay } from "@/lib/services/cash";
import type { Actor } from "@/lib/services/core";
import { createCustomer, customerLedger, customerShareToken, getCustomer, getCustomerByToken, listCustomers, resetCustomerShareToken } from "@/lib/services/customers";
import { createExpense } from "@/lib/services/expenses";
import { addFestival, listFestivals, upcomingFestival } from "@/lib/services/festivals";
import { createProduct, getProduct, listProducts, updateProduct } from "@/lib/services/products";
import { addRecurring, billRecurring, dueRecurring, pendingFor, listRecurring } from "@/lib/services/recurring";
import { periodRange, summary, topProducts } from "@/lib/services/reports";
import { createOpeningBalance, createReturn, createSale, getSale, voidSale } from "@/lib/services/sales";
import { addStaff, setLanguage, getUser } from "@/lib/services/shop";
import {
  addSupplierOpeningDue,
  archiveSupplier,
  createPurchase,
  createSupplier,
  getSupplier,
  listPurchases,
  paySupplier,
  recordSupplierPayment,
  supplierLedger,
  totalPayable,
} from "@/lib/services/suppliers";
import { freshShop, rs } from "./helpers";

let actor: Actor;

beforeEach(() => {
  actor = freshShop();
});

describe("supplier khata", () => {
  it("tracks what the shop owes and settles the oldest purchase first", () => {
    const hari = createSupplier(actor, { name: "Hari Traders" });
    const p1 = createPurchase(actor, { supplierId: hari, date: addDays(todayISO(), -5), items: [{ name: "Rice", qty: 10, unitCost: rs(80) }], paid: rs(300) });
    const p2 = createPurchase(actor, { supplierId: hari, items: [{ name: "Dal", qty: 5, unitCost: rs(120) }], paid: 0 });
    expect(getSupplier(actor.shopId, hari)!.balance).toBe(rs(500 + 600));
    expect(totalPayable(actor.shopId)).toEqual({ total: rs(1100), count: 1 });

    const result = recordSupplierPayment(actor, { supplierId: hari, amount: rs(700), method: "esewa" });
    expect(result.appliedTo).toEqual([p1.number, p2.number]);
    const purchases = listPurchases(actor.shopId, { supplierId: hari });
    expect(purchases.find((p) => p.id === p1.id)!.due).toBe(0);
    expect(purchases.find((p) => p.id === p2.id)!.due).toBe(rs(400));
    expect(getSupplier(actor.shopId, hari)!.balance).toBe(rs(400));

    const ledger = supplierLedger(actor.shopId, hari);
    // One payment over two bills is one khata line.
    expect(ledger.filter((e) => e.kind === "payment")).toHaveLength(2);
    expect(ledger.at(-1)!.balance).toBe(rs(400));
  });

  it("refuses to pay more than is owed, and credit purchases need a supplier", () => {
    const hari = createSupplier(actor, { name: "Hari Traders" });
    createPurchase(actor, { supplierId: hari, items: [{ name: "Rice", qty: 1, unitCost: rs(100) }], paid: 0 });
    expect(() => recordSupplierPayment(actor, { supplierId: hari, amount: rs(101) })).toThrow(/only/);
    expect(() => createPurchase(actor, { items: [{ name: "Rice", qty: 1, unitCost: rs(100) }], paid: 0 })).toThrow(/supplier/);
  });

  it("old dues add to the balance without touching stock, and a supplier with dues can't be removed", () => {
    const sita = createSupplier(actor, { name: "Sita Wholesale", openingDue: rs(2500) });
    expect(getSupplier(actor.shopId, sita)!.balance).toBe(rs(2500));
    expect(listProducts(actor.shopId)).toHaveLength(0);
    expect(() => archiveSupplier(actor, sita)).toThrow(/Settle/);
    addSupplierOpeningDue(actor, sita, rs(500));
    recordSupplierPayment(actor, { supplierId: sita, amount: rs(3000) });
    archiveSupplier(actor, sita);
  });

  it("paying one purchase records a dated row with a method", () => {
    const hari = createSupplier(actor, { name: "Hari" });
    const p = createPurchase(actor, { supplierId: hari, items: [{ name: "Oil", qty: 2, unitCost: rs(250) }], paid: 0 });
    paySupplier(actor, p.id, rs(200), { method: "bank" });
    expect(() => paySupplier(actor, p.id, rs(301))).toThrow(/left to pay/);
    const row = one<{ method: string; amount: number }>("SELECT method, amount FROM supplier_payments WHERE purchase_id = ?", p.id)!;
    expect(row).toEqual({ method: "bank", amount: rs(200) });
  });

  it("another shop can't use or pay this shop's supplier", () => {
    const hari = createSupplier(actor, { name: "Hari" });
    createPurchase(actor, { supplierId: hari, items: [{ name: "Oil", qty: 1, unitCost: rs(250) }], paid: 0 });
    const other: Actor = { ...actor, shopId: 999 };
    run("INSERT INTO shops (id, name) VALUES (999, 'Other')");
    expect(() => recordSupplierPayment(other, { supplierId: hari, amount: rs(1) })).toThrow();
    expect(getSupplier(999, hari)).toBeUndefined();
  });
});

describe("migration of old purchases", () => {
  let dir: string;
  afterEach(() => {
    resetDb();
    process.env.DATABASE_PATH = ":memory:";
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("moves the stored paid amount into supplier payment rows once", () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "khata-"));
    process.env.DATABASE_PATH = path.join(dir, "old.db");
    resetDb();
    const db = getDb();
    db.exec("INSERT INTO shops (id, name) VALUES (1, 'Old shop'); INSERT INTO suppliers (id, shop_id, name) VALUES (1, 1, 'Hari');");
    db.exec("INSERT INTO purchases (shop_id, number, supplier_id, date, total, paid) VALUES (1, 'PUR-0001', 1, '2026-11-01', 100000, 40000)");
    db.exec("PRAGMA user_version = 0");
    resetDb();
    getDb();
    resetDb();
    getDb(); // running twice must not double the payment
    expect(getSupplier(1, 1)!.balance).toBe(60000);
    expect(one<{ n: number }>("SELECT COUNT(*) n FROM supplier_payments")!.n).toBe(1);
  });
});

describe("old udhaaro (opening balance)", () => {
  it("counts on the khata but not as a sale", () => {
    const ram = createCustomer(actor, { name: "Ram" });
    createOpeningBalance(actor, { customerId: ram, amount: rs(5000) });
    expect(getCustomer(actor.shopId, ram)!.balance).toBe(rs(5000));
    const s = summary(actor.shopId, "today");
    expect(s.salesTotal).toBe(0);
    expect(s.newCredit).toBe(0);
    expect(topProducts(actor.shopId, "today")).toHaveLength(0);
    expect(customerLedger(actor.shopId, ram)[0].debit).toBe(rs(5000));
  });

  it("uses an advance the customer already has, and can't be returned", () => {
    const ram = createCustomer(actor, { name: "Ram" });
    createSale(actor, { customerId: ram, items: [{ name: "x", qty: 1, unitPrice: rs(100) }], paid: rs(100) });
    run("INSERT INTO payments (shop_id, customer_id, sale_id, amount, method, date) VALUES (?, ?, NULL, ?, 'cash', ?)", actor.shopId, ram, rs(300), todayISO());
    const ob = createOpeningBalance(actor, { customerId: ram, amount: rs(1000) });
    expect(getSale(actor.shopId, ob.id)!.due).toBe(rs(700));
    const item = getSale(actor.shopId, ob.id)!.items[0];
    expect(() => createReturn(actor, { saleId: ob.id, items: [{ saleItemId: item.id, qty: 1 }] })).toThrow(/no items/);
  });

  it("rejects zero, negative and future-dated amounts sensibly", () => {
    const ram = createCustomer(actor, { name: "Ram" });
    expect(() => createOpeningBalance(actor, { customerId: ram, amount: 0 })).toThrow();
    expect(() => createOpeningBalance(actor, { customerId: ram, amount: -5 })).toThrow();
    const ob = createOpeningBalance(actor, { customerId: ram, amount: rs(10), date: addDays(todayISO(), 10) });
    expect(getSale(actor.shopId, ob.id)!.date).toBe(todayISO());
  });
});

describe("packs (carton = 12 pcs)", () => {
  it("sells, returns and cancels in packs while stock stays in pieces", () => {
    const noodles = createProduct(actor, { name: "Noodles", sellPrice: rs(25), costPrice: rs(20), stock: 48, packUnit: "carton", packSize: 12 });
    const sale = createSale(actor, { items: [{ productId: noodles, name: "Noodles", qty: 2, unitPrice: rs(280), byPack: true }, { productId: noodles, name: "Noodles", qty: 3, unitPrice: rs(25) }] });
    expect(getProduct(actor.shopId, noodles)!.stock).toBe(48 - 24 - 3);
    const full = getSale(actor.shopId, sale.id)!;
    expect(full.items[0].cost_price).toBe(rs(240));
    expect(full.total).toBe(rs(560 + 75));
    createReturn(actor, { saleId: sale.id, items: [{ saleItemId: full.items[0].id, qty: 1 }] });
    expect(getProduct(actor.shopId, noodles)!.stock).toBe(21 + 12);
    expect(topProducts(actor.shopId, "today")[0].qty).toBe(12 + 3);
  });

  it("cancelling a pack bill puts all the pieces back", () => {
    const noodles = createProduct(actor, { name: "Noodles", sellPrice: rs(25), stock: 24, packUnit: "carton", packSize: 12 });
    const sale = createSale(actor, { items: [{ productId: noodles, name: "Noodles", qty: 1, unitPrice: rs(280), byPack: true }] });
    voidSale(actor, sale.id);
    expect(getProduct(actor.shopId, noodles)!.stock).toBe(24);
  });

  it("buying by the pack adds pieces and sets the per-piece cost", () => {
    const noodles = createProduct(actor, { name: "Noodles", sellPrice: rs(25), packUnit: "carton", packSize: 12 });
    createPurchase(actor, { items: [{ productId: noodles, name: "Noodles", qty: 2, unitCost: rs(240), byPack: true }] });
    const product = getProduct(actor.shopId, noodles)!;
    expect(product.stock).toBe(24);
    expect(product.cost_price).toBe(rs(20));
  });

  it("needs a pack size above 1, and clearing the pack unit clears the size", () => {
    expect(() => createProduct(actor, { name: "Soap", sellPrice: rs(50), packUnit: "box", packSize: 1 })).toThrow(/more than 1/);
    const soap = createProduct(actor, { name: "Soap", sellPrice: rs(50), packUnit: "box", packSize: 6 });
    updateProduct(actor, soap, { name: "Soap", sellPrice: rs(50), packUnit: "", packSize: 6 });
    expect(getProduct(actor.shopId, soap)!.pack_size).toBeNull();
    // Leaving pack fields out keeps them.
    updateProduct(actor, soap, { name: "Soap", sellPrice: rs(50), packUnit: "box", packSize: 6 });
    updateProduct(actor, soap, { name: "Soap", sellPrice: rs(55) });
    expect(getProduct(actor.shopId, soap)!.pack_unit).toBe("box");
  });
});

describe("galla (cash closing)", () => {
  it("expects opening + cash in − cash out, and carries the count to the next day", () => {
    const yesterday = addDays(todayISO(), -1);
    const ram = createCustomer(actor, { name: "Ram" });
    const hari = createSupplier(actor, { name: "Hari" });
    closeCashDay(actor, { date: yesterday, counted: rs(5000), takenOut: rs(1000), opening: rs(4000) });

    createSale(actor, { items: [{ name: "Rice", qty: 1, unitPrice: rs(1000) }], method: "cash" });
    createSale(actor, { items: [{ name: "Oil", qty: 1, unitPrice: rs(500) }], method: "esewa" });
    createSale(actor, { customerId: ram, items: [{ name: "Dal", qty: 1, unitPrice: rs(800) }], paid: rs(300), method: "cash" });
    createExpense(actor, { category: "Tea & snacks", amount: rs(100), method: "cash" });
    createExpense(actor, { category: "Internet & phone", amount: rs(999), method: "bank" });
    createPurchase(actor, { supplierId: hari, items: [{ name: "Salt", qty: 10, unitCost: rs(20) }], paid: rs(200), method: "cash" });

    const day = cashDay(actor.shopId);
    expect(day.opening).toBe(rs(4000));
    expect(day.cashIn).toBe(rs(1300));
    expect(day.digitalIn).toBe(rs(500));
    expect(day.udhaaroGiven).toBe(rs(500));
    expect(day.expected).toBe(rs(4000 + 1300 - 100 - 200));

    const result = closeCashDay(actor, { counted: rs(4950) });
    expect(result.difference).toBe(-rs(50));
    // Closing again replaces the count instead of failing.
    expect(closeCashDay(actor, { counted: rs(5000) }).difference).toBe(0);
    expect(cashDay(actor.shopId).closing!.counted).toBe(rs(5000));
  });

  it("refuses bad counts and future days", () => {
    expect(() => closeCashDay(actor, { counted: -1 })).toThrow();
    expect(() => closeCashDay(actor, { counted: rs(10), takenOut: rs(11) })).toThrow();
    expect(() => closeCashDay(actor, { date: addDays(todayISO(), 1), counted: 0 })).toThrow(/hasn't happened/);
  });

  it("counts a cash refund as money going out", () => {
    const sale = createSale(actor, { items: [{ name: "Rice", qty: 2, unitPrice: rs(100) }], method: "cash" });
    const item = getSale(actor.shopId, sale.id)!.items[0];
    createReturn(actor, { saleId: sale.id, items: [{ saleItemId: item.id, qty: 1 }], refund: true, method: "cash" });
    expect(cashDay(actor.shopId).cashIn).toBe(rs(100));
  });
});

describe("regular customers", () => {
  it("bills every unbilled day for daily items, then starts counting again", () => {
    const ram = createCustomer(actor, { name: "Ram" });
    const today = todayISO();
    const id = addRecurring(actor, { customerId: ram, name: "Milk", qty: 2, unitPrice: rs(60), frequency: "daily", startDate: addDays(today, -9) });
    const due = dueRecurring(actor.shopId);
    expect(due).toHaveLength(1);
    expect(due[0].units).toBe(10);
    expect(due[0].amount).toBe(rs(2 * 10 * 60));
    const sale = billRecurring(actor, id);
    expect(getSale(actor.shopId, sale.id)!.due).toBe(rs(1200));
    expect(dueRecurring(actor.shopId)).toHaveLength(0);
    expect(() => billRecurring(actor, id)).toThrow(/Nothing to bill/);
    const tomorrow = pendingFor(listRecurring(actor.shopId)[0], addDays(today, 1))!;
    expect(tomorrow.units).toBe(1);
  });

  it("bills monthly items once per BS month", () => {
    const ram = createCustomer(actor, { name: "Ram" });
    const thisMonth = bsMonthRange(todayISO());
    const lastMonth = bsMonthRange(todayISO(), -1);
    const id = addRecurring(actor, { customerId: ram, name: "Kantipur", qty: 1, unitPrice: rs(600), frequency: "monthly", startDate: lastMonth.from });
    const [due] = dueRecurring(actor.shopId);
    expect(due.units).toBe(2);
    expect(due.to).toBe(thisMonth.to);
    billRecurring(actor, id);
    expect(dueRecurring(actor.shopId)).toHaveLength(0);
    expect(pendingFor(listRecurring(actor.shopId)[0], addDays(thisMonth.to, 1))!.units).toBe(1);
  });

  it("refuses another shop's customer", () => {
    run("INSERT INTO shops (id, name) VALUES (999, 'Other')");
    const ram = createCustomer(actor, { name: "Ram" });
    expect(() => addRecurring({ ...actor, shopId: 999 }, { customerId: ram, name: "Milk", qty: 1, unitPrice: rs(60), frequency: "daily" })).toThrow();
  });
});

describe("BS dates", () => {
  it("finds BS month and fiscal year ranges", () => {
    expect(bsMonthRange("2026-12-01")).toEqual({ from: "2026-11-17", to: "2026-12-15", label: "Mangsir 2083" });
    expect(fiscalYearRange("2026-12-01").from).toBe("2026-07-17");
    expect(fiscalYearRange("2026-12-01").label).toBe("FY 2083/84");
    expect(fiscalYearRange("2026-07-01").from).toBe(fiscalYearRange("2025-12-01").from);
    expect(periodRange("bs_last_month", "2026-12-01")).toEqual({ from: bsMonthRange("2026-12-01", -1).from, to: "2026-11-16" });
  });
});

describe("festivals", () => {
  it("shows a festival within three weeks, and owners can add their own", () => {
    expect(upcomingFestival(actor.shopId, "2027-10-01")!.name).toMatch(/Dashain/);
    expect(upcomingFestival(actor.shopId, "2027-01-10")).toBeNull();
    addFestival(actor, { name: "Chhath", date: "2027-01-20" });
    expect(upcomingFestival(actor.shopId, "2027-01-10")).toMatchObject({ name: "Chhath", daysLeft: 10 });
    expect(listFestivals(actor.shopId, "2027-01-10").some((f) => f.name === "Nepali New Year")).toBe(true);
    const staff = addStaff(actor, { name: "S", phone: "9811111111", password: "secret123" });
    expect(() => addFestival({ ...actor, userId: staff, role: "staff" }, { name: "X", date: "2027-02-01" })).toThrow(/owner/);
  });
});

describe("customer khata link and reminders", () => {
  it("makes a link on first use and a reset kills the old one", () => {
    const ram = createCustomer(actor, { name: "Ram" });
    const token = customerShareToken(actor.shopId, ram);
    expect(customerShareToken(actor.shopId, ram)).toBe(token);
    expect(getCustomerByToken(token)!.id).toBe(ram);
    resetCustomerShareToken(actor, ram);
    expect(getCustomerByToken(token)).toBeUndefined();
  });

  it("writes reminder links for WhatsApp, Viber and SMS", () => {
    const text = reminderText("Test Pasal", "Ram", rs(1500), "https://x.test/k/abc", "Dashain");
    expect(text).toContain("Dashain aaudai cha");
    expect(text).toContain("https://x.test/k/abc");
    expect(smsLink("9800000000", "hi")).toBe("sms:+9779800000000?body=hi");
    expect(viberLink("a b")).toBe("viber://forward?text=a%20b");
  });

  it("writes the daily summary in both scripts", () => {
    const input = { shopName: "Pasal", dateBS: "15 Mangsir 2083", salesTotal: rs(18400), salesCount: 12, cashIn: rs(10000), digitalIn: rs(5000), bankIn: 0, udhaaroGiven: rs(3200), expenses: rs(500), expectedCash: rs(9500), totalUdhaaro: rs(50000), payable: 0, lowStock: [{ name: "Chamal", stock: "5 bori" }] };
    expect(daySummaryText(input)).toContain("Aaja ko bikri: Rs 18,400 (12 bill)");
    expect(daySummaryText(input)).not.toContain("Supplier");
    expect(daySummaryText(input, "devanagari")).toContain("आजको बिक्री");
  });
});

describe("language", () => {
  it("saves English or Nepali per person", () => {
    setLanguage(actor, "ne");
    expect(getUser(actor.userId!)!.language).toBe("ne");
    expect(() => setLanguage(actor, "fr")).toThrow();
  });
});

describe("AI drafts for the new records", () => {
  const context = () => ({ customers: listCustomers(actor.shopId), products: listProducts(actor.shopId), suppliers: [] as never[] });

  it("reads an old khata page into one line per person and blocks two Rams", () => {
    createCustomer(actor, { name: "Ram Sharma" });
    createCustomer(actor, { name: "Ram Thapa" });
    const output = parseAiOutput({ intent: "khata_import", entries: [{ name: "Ram", amount: "1,200" }, { name: "Sita Devi", amount: 800 }, { name: "Nobody", amount: 0 }] });
    const { draft, warnings } = buildDraft(output, context());
    expect(draft?.type).toBe("opening_balances");
    if (draft?.type !== "opening_balances") return;
    expect(draft.entries.map((e) => [e.customer.status, e.amount])).toEqual([["ambiguous", 1200], ["new", 800]]);
    expect(warnings.join(" ")).toMatch(/more than one/);
    expect(() => commitDraft(actor, draft, null)).toThrow(/Choose which Ram/);
    expect(listCustomers(actor.shopId)).toHaveLength(2);

    const ramThapa = listCustomers(actor.shopId).find((c) => c.name === "Ram Thapa")!;
    draft.entries[0].customer = { ...draft.entries[0].customer, id: ramThapa.id, name: ramThapa.name, status: "matched" };
    commitDraft(actor, draft, null);
    expect(getCustomer(actor.shopId, ramThapa.id)!.balance).toBe(rs(1200));
    expect(listCustomers(actor.shopId).find((c) => c.name === "Sita Devi")!.balance).toBe(rs(800));
    expect(summary(actor.shopId, "today").salesTotal).toBe(0);
  });

  it("pays a known supplier and refuses an unknown one", () => {
    const hari = createSupplier(actor, { name: "Hari Traders", openingDue: rs(5000) });
    const suppliers = (() => {
      const all = getSupplier(actor.shopId, hari)!;
      return [all];
    })();
    const { draft } = buildDraft(parseAiOutput({ intent: "supplier_payment", supplier: { name: "hari traders" }, amount: "2k", payment_method: "khalti" }), { ...context(), suppliers });
    expect(draft).toMatchObject({ type: "supplier_payment", amount: 2000, method: "khalti", supplier: { id: hari, status: "matched" } });
    commitDraft(actor, draft, null);
    expect(getSupplier(actor.shopId, hari)!.balance).toBe(rs(3000));

    const unknown = buildDraft(parseAiOutput({ intent: "supplier_payment", supplier: { name: "Shyam Suppliers" }, amount: 100 }), { ...context(), suppliers });
    expect(unknown.warnings.join(" ")).toMatch(/not in your suppliers/);
    expect(() => commitDraft(actor, unknown.draft, null)).toThrow(/not in your suppliers/);
  });

  it("understands '2 carton' for a product sold by the carton", () => {
    createProduct(actor, { name: "Wai Wai", sellPrice: rs(25), stock: 100, packUnit: "carton", packSize: 30 });
    const { draft } = buildDraft(parseAiOutput({ intent: "sale", items: [{ name: "wai wai", qty: 2, unit: "cartons" }] }), context());
    if (draft?.type !== "sale") throw new Error("expected sale");
    expect(draft.items[0]).toMatchObject({ byPack: true, packUnit: "carton", unitPrice: 750 });
    commitDraft(actor, draft, null);
    expect(listProducts(actor.shopId)[0].stock).toBe(40);
  });
});
