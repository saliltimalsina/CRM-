import { beforeEach, describe, expect, it } from "vitest";
import { one, run } from "@/lib/db";
import { UserError, type Actor } from "@/lib/services/core";
import { createCustomer, customerLedger, getCustomer, listCustomers, recordCustomerPayment, archiveCustomer } from "@/lib/services/customers";
import { createExpense, listExpenses } from "@/lib/services/expenses";
import { createProduct, getProduct, listProducts } from "@/lib/services/products";
import { createPurchase } from "@/lib/services/suppliers";
import { convertQuotation, createQuotation, getQuotation } from "@/lib/services/quotations";
import { activityFeed, duesList, summary, topProducts } from "@/lib/services/reports";
import { addSalePayment, createReturn, createSale, getSale, listSales, voidSale } from "@/lib/services/sales";
import { addStaff, authenticate } from "@/lib/services/shop";
import { freshShop, rs } from "./helpers";

let actor: Actor;
let shirt: number;
let jeans: number;
let ram: number;

beforeEach(() => {
  actor = freshShop();
  shirt = createProduct(actor, { name: "Shirt", sellPrice: rs(2000), costPrice: rs(1200), stock: 10, lowStockAt: 3 });
  jeans = createProduct(actor, { name: "Jeans", sellPrice: rs(3500), costPrice: rs(2500), stock: 5 });
  ram = createCustomer(actor, { name: "Ram Sharma", phone: "9800000000" });
});

describe("sales and khata", () => {
  it("records a partial sale, reduces stock and puts the rest on udhaaro", () => {
    const sale = createSale(actor, { customerId: ram, items: [{ productId: shirt, name: "Shirt", qty: 2, unitPrice: rs(2000) }], paid: rs(1000), method: "esewa" });
    expect(sale.number).toBe("INV-0001");
    expect(sale.total).toBe(rs(4000));
    expect(sale.due).toBe(rs(3000));
    expect(getProduct(actor.shopId, shirt)!.stock).toBe(8);
    const customer = getCustomer(actor.shopId, ram)!;
    expect(customer.balance).toBe(rs(3000));
    expect(getSale(actor.shopId, sale.id)!.status).toBe("partial");
  });

  it("matches the example khata: Rs 25,000 bought, Rs 20,000 paid, Rs 5,000 remaining", () => {
    const jacket = createProduct(actor, { name: "Jacket", sellPrice: rs(7500), stock: 3 });
    const shoes = createProduct(actor, { name: "Shoes", sellPrice: rs(10000), stock: 3 });
    createSale(actor, { customerId: ram, date: "2026-11-05", items: [{ productId: shoes, name: "Shoes", qty: 1, unitPrice: rs(10000) }], paid: rs(10000) });
    createSale(actor, { customerId: ram, date: "2026-11-12", items: [{ productId: jacket, name: "Jacket", qty: 1, unitPrice: rs(7500) }], paid: rs(5000) });
    createSale(actor, { customerId: ram, date: "2026-11-20", items: [{ productId: jeans, name: "Jeans", qty: 1, unitPrice: rs(3500) }], paid: 0 });
    createSale(actor, { customerId: ram, date: "2026-11-28", items: [{ productId: shirt, name: "Shirt", qty: 2, unitPrice: rs(2000) }], paid: rs(4000) });
    recordCustomerPayment(actor, { customerId: ram, amount: rs(1000), date: "2026-11-29" });
    const c = getCustomer(actor.shopId, ram)!;
    expect(c.total_sales).toBe(rs(25000));
    expect(c.total_paid).toBe(rs(20000));
    expect(c.balance).toBe(rs(5000));
    const ledger = customerLedger(actor.shopId, ram);
    expect(ledger.at(-1)!.balance).toBe(rs(5000));
  });

  it("refuses udhaaro for walk-in customers", () => {
    expect(() => createSale(actor, { items: [{ productId: shirt, name: "Shirt", qty: 1, unitPrice: rs(2000) }], paid: rs(500) })).toThrow(UserError);
    const walkIn = createSale(actor, { items: [{ productId: shirt, name: "Shirt", qty: 1, unitPrice: rs(2000) }] });
    expect(walkIn.due).toBe(0);
  });

  it("rejects paying more than the bill and bad quantities", () => {
    expect(() => createSale(actor, { customerId: ram, items: [{ name: "Shirt", qty: 1, unitPrice: rs(100) }], paid: rs(200) })).toThrow(/more than the bill/);
    expect(() => createSale(actor, { customerId: ram, items: [{ name: "Shirt", qty: 0, unitPrice: rs(100) }] })).toThrow(/Quantity/);
    expect(() => createSale(actor, { customerId: ram, items: [] })).toThrow(/at least one item/);
  });

  it("applies item and bill discounts", () => {
    const sale = createSale(actor, {
      customerId: ram,
      items: [
        { productId: shirt, name: "Shirt", qty: 2, unitPrice: rs(2000), discount: rs(200) },
        { productId: jeans, name: "Jeans", qty: 1, unitPrice: rs(3500) },
      ],
      discount: rs(300),
    });
    expect(sale.total).toBe(rs(4000 - 200 + 3500 - 300));
  });

  it("spreads a khata payment over the oldest bills first and keeps extra as advance", () => {
    const a = createSale(actor, { customerId: ram, date: "2026-11-01", items: [{ name: "Shirt", productId: shirt, qty: 1, unitPrice: rs(2000) }], paid: 0 });
    const b = createSale(actor, { customerId: ram, date: "2026-11-02", items: [{ name: "Jeans", productId: jeans, qty: 1, unitPrice: rs(3500) }], paid: 0 });
    const result = recordCustomerPayment(actor, { customerId: ram, amount: rs(6000), method: "khalti" });
    expect(result.appliedTo).toEqual(["INV-0001", "INV-0002"]);
    expect(result.advance).toBe(rs(500));
    expect(getSale(actor.shopId, a.id)!.status).toBe("paid");
    expect(getSale(actor.shopId, b.id)!.status).toBe("paid");
    expect(getCustomer(actor.shopId, ram)!.balance).toBe(-rs(500));

    // The advance is used automatically on the next credit sale.
    const c = createSale(actor, { customerId: ram, items: [{ name: "Shirt", productId: shirt, qty: 1, unitPrice: rs(2000) }], paid: 0 });
    const saleC = getSale(actor.shopId, c.id)!;
    expect(saleC.paid).toBe(rs(500));
    expect(saleC.due).toBe(rs(1500));
    expect(getCustomer(actor.shopId, ram)!.balance).toBe(rs(1500));
    // Internal advance moves never show as money received twice.
    expect(summary(actor.shopId, "all").received).toBe(rs(6000));
  });

  it("clears the payment promise when the khata is settled", () => {
    createSale(actor, { customerId: ram, items: [{ name: "Shirt", productId: shirt, qty: 1, unitPrice: rs(2000) }], paid: 0 });
    const db = one<{ promise_date: string | null }>("SELECT promise_date FROM customers WHERE id = ?", ram);
    expect(db?.promise_date).toBeNull();
    // set a promise, then pay
    run("UPDATE customers SET promise_date = '2026-12-05' WHERE id = ?", ram);
    recordCustomerPayment(actor, { customerId: ram, amount: rs(2000) });
    expect(getCustomer(actor.shopId, ram)!.promise_date).toBeNull();
  });

  it("adds a payment to one bill but not more than its due", () => {
    const sale = createSale(actor, { customerId: ram, items: [{ name: "Shirt", productId: shirt, qty: 1, unitPrice: rs(2000) }], paid: 0 });
    expect(() => addSalePayment(actor, { saleId: sale.id, amount: rs(2500) })).toThrow(/left on this bill/);
    addSalePayment(actor, { saleId: sale.id, amount: rs(2000), method: "fonepay" });
    expect(getSale(actor.shopId, sale.id)!.status).toBe("paid");
  });

  it("returns items: restocks, lowers the balance, and refunds when asked", () => {
    const sale = createSale(actor, { customerId: ram, items: [{ name: "Shirt", productId: shirt, qty: 2, unitPrice: rs(2000) }], paid: rs(4000) });
    const item = getSale(actor.shopId, sale.id)!.items[0];
    const result = createReturn(actor, { saleId: sale.id, items: [{ saleItemId: item.id, qty: 1 }], reason: "size", refund: true });
    expect(result.amount).toBe(rs(2000));
    expect(result.refunded).toBe(rs(2000));
    expect(getProduct(actor.shopId, shirt)!.stock).toBe(9);
    const s = getSale(actor.shopId, sale.id)!;
    expect(s.due).toBe(0);
    expect(getCustomer(actor.shopId, ram)!.balance).toBe(0);
    expect(() => createReturn(actor, { saleId: sale.id, items: [{ saleItemId: item.id, qty: 2 }] })).toThrow(/can be returned/);
  });

  it("return on an unpaid bill reduces what is owed", () => {
    const sale = createSale(actor, { customerId: ram, items: [{ name: "Shirt", productId: shirt, qty: 2, unitPrice: rs(2000) }], paid: 0 });
    const item = getSale(actor.shopId, sale.id)!.items[0];
    createReturn(actor, { saleId: sale.id, items: [{ saleItemId: item.id, qty: 1 }] });
    expect(getCustomer(actor.shopId, ram)!.balance).toBe(rs(2000));
  });

  it("return shares the bill discount fairly", () => {
    const sale = createSale(actor, { customerId: ram, items: [{ name: "Shirt", productId: shirt, qty: 2, unitPrice: rs(2000) }], discount: rs(400), paid: 0 });
    const item = getSale(actor.shopId, sale.id)!.items[0];
    const r = createReturn(actor, { saleId: sale.id, items: [{ saleItemId: item.id, qty: 1 }] });
    expect(r.amount).toBe(rs(1800));
  });

  it("voiding a bill puts stock back and keeps money as advance", () => {
    const sale = createSale(actor, { customerId: ram, items: [{ name: "Shirt", productId: shirt, qty: 3, unitPrice: rs(2000) }], paid: rs(1000) });
    voidSale(actor, sale.id, "mistake");
    expect(getProduct(actor.shopId, shirt)!.stock).toBe(10);
    expect(getCustomer(actor.shopId, ram)!.balance).toBe(-rs(1000));
    expect(listSales(actor.shopId).length).toBe(0);
  });

  it("staff can't void or archive", () => {
    const staffId = addStaff(actor, { name: "Sita", phone: "9811111111", password: "pass1234" });
    const staff: Actor = { shopId: actor.shopId, userId: staffId, role: "staff" };
    const sale = createSale(staff, { customerId: ram, items: [{ name: "Shirt", productId: shirt, qty: 1, unitPrice: rs(2000) }] });
    expect(() => voidSale(staff, sale.id)).toThrow(/owner/);
    expect(() => archiveCustomer(staff, ram)).toThrow(/owner/);
    expect(authenticate("9811111111", "pass1234")?.role).toBe("staff");
    expect(authenticate("9811111111", "wrong")).toBeNull();
  });

  it("free-text items without a product still sell, and match existing products by name", () => {
    const sale = createSale(actor, { customerId: ram, items: [{ name: "shirt", qty: 1, unitPrice: rs(2000) }, { name: "Gift wrap", qty: 1, unitPrice: rs(50) }] });
    const s = getSale(actor.shopId, sale.id)!;
    expect(s.items[0].product_id).toBe(shirt);
    expect(s.items[1].product_id).toBeNull();
    expect(getProduct(actor.shopId, shirt)!.stock).toBe(9);
  });

  it("creates a new customer inline and flags low stock", () => {
    const sale = createSale(actor, { newCustomer: { name: "Hari" }, items: [{ name: "Jeans", productId: jeans, qty: 3, unitPrice: rs(3500) }], paid: 0 });
    expect(sale.lowStock[0]).toMatch(/Jeans \(2 left\)/);
    expect(listCustomers(actor.shopId).map((c) => c.name)).toContain("Hari");
  });
});

describe("quotations, purchases, expenses, reports", () => {
  it("converts a quotation into a sale once", () => {
    const q = createQuotation(actor, { customerId: ram, items: [{ productId: shirt, name: "Shirt", qty: 5, unitPrice: rs(1900) }] });
    expect(q.number).toBe("QT-0001");
    const sale = convertQuotation(actor, q.id, { paid: rs(5000) });
    expect(sale.total).toBe(rs(9500));
    expect(getQuotation(actor.shopId, q.id)!.status).toBe("converted");
    expect(() => convertQuotation(actor, q.id)).toThrow(/already a sale/);
    expect(getProduct(actor.shopId, shirt)!.stock).toBe(5);
  });

  it("quotation for an unknown customer name keeps the name and creates the customer on conversion", () => {
    const q = createQuotation(actor, { customerName: "Gita Traders", items: [{ name: "Jeans", productId: jeans, qty: 1, unitPrice: rs(3500) }] });
    expect(getQuotation(actor.shopId, q.id)!.customer_name).toBe("Gita Traders");
    convertQuotation(actor, q.id, { paid: 0 });
    expect(listCustomers(actor.shopId, { filter: "owing" }).map((c) => c.name)).toContain("Gita Traders");
  });

  it("purchases add stock, refresh cost, and create new products", () => {
    createPurchase(actor, {
      supplierName: "Kathmandu Wholesale",
      items: [
        { productId: shirt, name: "Shirt", qty: 20, unitCost: rs(1100) },
        { name: "Cap", qty: 10, unitCost: rs(200) },
      ],
      paid: rs(10000),
    });
    expect(getProduct(actor.shopId, shirt)!.stock).toBe(30);
    expect(getProduct(actor.shopId, shirt)!.cost_price).toBe(rs(1100));
    const cap = listProducts(actor.shopId).find((p) => p.name === "Cap")!;
    expect(cap.stock).toBe(10);
    expect(cap.sell_price).toBe(rs(250));
  });

  it("summarises the day with profit after expenses", () => {
    createSale(actor, { customerId: ram, items: [{ name: "Shirt", productId: shirt, qty: 2, unitPrice: rs(2000) }], paid: rs(1000) });
    createExpense(actor, { category: "electricity", amount: rs(300) });
    const s = summary(actor.shopId, "today");
    expect(s.salesTotal).toBe(rs(4000));
    expect(s.received).toBe(rs(1000));
    expect(s.newCredit).toBe(rs(3000));
    expect(s.expenses).toBe(rs(300));
    expect(s.grossProfit).toBe(rs(4000 - 2400));
    expect(s.profit).toBe(rs(4000 - 2400 - 300));
    expect(listExpenses(actor.shopId)[0].category).toBe("Electricity");
    expect(duesList(actor.shopId)[0].balance).toBe(rs(3000));
    expect(topProducts(actor.shopId, "today")[0].name).toBe("Shirt");
  });

  it("logs a readable activity trail", () => {
    createSale(actor, { customerId: ram, items: [{ name: "Shirt", productId: shirt, qty: 2, unitPrice: rs(2000) }], discount: rs(500), paid: rs(2000) });
    recordCustomerPayment(actor, { customerId: ram, amount: rs(1000) });
    const messages = activityFeed(actor.shopId, { customerId: ram }).map((a) => a.message);
    expect(messages[0]).toMatch(/Rs 1,000 received from Ram Sharma .* remaining Rs 500/);
    expect(messages[1]).toMatch(/Ram Sharma bought Shirt × 2 · Rs 3,500 \(INV-0001\) · discount Rs 500 · paid Rs 2,000 Cash · Rs 1,500 on udhaaro/);
  });
});
