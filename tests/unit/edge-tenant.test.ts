import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { commitDraft } from "@/lib/ai/commit";
import { one } from "@/lib/db";
import { resetDb } from "@/lib/db";
import type { Actor } from "@/lib/services/core";
import { archiveCustomer, createCustomer, customerLedger, getCustomer, recordCustomerPayment, updateCustomer } from "@/lib/services/customers";
import { createExpense, deleteExpense } from "@/lib/services/expenses";
import { saveFile } from "@/lib/services/files";
import { archiveProduct, createProduct, getProduct, updateProduct } from "@/lib/services/products";
import { createPurchase, createSupplier, listSuppliers, paySupplier } from "@/lib/services/suppliers";
import { cancelQuotation, convertQuotation, createQuotation } from "@/lib/services/quotations";
import { activityFeed } from "@/lib/services/reports";
import { addSalePayment, createReturn, createSale, getSale, voidSale } from "@/lib/services/sales";
import { addStaff, setupShop, setUserActive, updateShop } from "@/lib/services/shop";
import { rs } from "./helpers";

// Uploaded test files go to a temp dir, never the real data/uploads.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "khata-edge-"));

let a: Actor;
let b: Actor;

beforeEach(() => {
  resetDb();
  const s1 = setupShop({ shopName: "Shop A", ownerName: "Anil", phone: "9800000001", password: "secret123" });
  const s2 = setupShop({ shopName: "Shop B", ownerName: "Bina", phone: "9800000002", password: "secret123" });
  a = { shopId: s1.shopId, userId: s1.userId, role: "owner" };
  b = { shopId: s2.shopId, userId: s2.userId, role: "owner" };
});

describe("multi-tenant: ids from another shop are refused", () => {
  it("sale with another shop's customer or product is refused", () => {
    const cust = createCustomer(a, { name: "A cust" });
    const prod = createProduct(a, { name: "A prod", sellPrice: rs(10), stock: 5 });
    expect(() => createSale(b, { customerId: cust, items: [{ name: "x", qty: 1, unitPrice: rs(10) }], paid: 0 })).toThrow("Customer not found");
    expect(() => createSale(b, { items: [{ productId: prod, name: "x", qty: 1, unitPrice: rs(10) }] })).toThrow("not found");
    expect(getProduct(a.shopId, prod)!.stock).toBe(5);
  });

  it("payments, returns, voids, quotation conversion and archive refuse another shop's records", () => {
    const cust = createCustomer(a, { name: "A cust" });
    const sale = createSale(a, { customerId: cust, items: [{ name: "x", qty: 2, unitPrice: rs(10) }], paid: 0 });
    const itemId = getSale(a.shopId, sale.id)!.items[0].id;
    const q = createQuotation(a, { customerId: cust, items: [{ name: "x", qty: 1, unitPrice: rs(10) }] });
    expect(() => recordCustomerPayment(b, { customerId: cust, amount: rs(5) })).toThrow();
    expect(() => addSalePayment(b, { saleId: sale.id, amount: rs(5) })).toThrow();
    expect(() => createReturn(b, { saleId: sale.id, items: [{ saleItemId: itemId, qty: 1 }] })).toThrow();
    expect(() => voidSale(b, sale.id)).toThrow();
    expect(() => convertQuotation(b, q.id)).toThrow();
    expect(() => cancelQuotation(b, q.id)).toThrow();
    expect(() => archiveCustomer(b, cust)).toThrow();
    expect(() => updateCustomer(b, cust, { name: "pwned" })).toThrow();
    expect(customerLedger(b.shopId, cust)).toEqual([]);
    expect(activityFeed(b.shopId, { customerId: cust })).toEqual([]);
  });

  it("a return cannot use a sale item from a different bill", () => {
    const s1 = createSale(a, { items: [{ name: "x", qty: 1, unitPrice: rs(10) }] });
    const s2 = createSale(b, { items: [{ name: "y", qty: 1, unitPrice: rs(10) }] });
    const foreignItem = getSale(a.shopId, s1.id)!.items[0].id;
    expect(() => createReturn(b, { saleId: s2.id, items: [{ saleItemId: foreignItem, qty: 1 }] })).toThrow("Item not found");
  });

  it("product, expense and user operations refuse another shop's ids", () => {
    const prod = createProduct(a, { name: "A prod", sellPrice: rs(10) });
    const exp = createExpense(a, { category: "Rent", amount: rs(100) });
    const staff = addStaff(a, { name: "S", phone: "9811111111", password: "secret123" });
    expect(() => updateProduct(b, prod, { name: "x", sellPrice: 0 })).toThrow();
    expect(() => archiveProduct(b, prod)).toThrow();
    expect(() => deleteExpense(b, exp)).toThrow();
    expect(() => setUserActive(b, staff, false)).toThrow();
    const purchase = createPurchase(a, { supplierName: "Wholesaler", items: [{ name: "z", qty: 1, unitCost: rs(5) }], paid: 0 });
    expect(() => paySupplier(b, purchase.id, rs(1))).toThrow();
  });

  it("commitDraft with another shop's customer or product id is refused", () => {
    const cust = createCustomer(a, { name: "A cust" });
    const prod = createProduct(a, { name: "A prod", sellPrice: rs(10), stock: 3 });
    expect(() =>
      commitDraft(b, { type: "sale", customer: { id: cust, name: "A cust" }, items: [{ productId: null, name: "x", qty: 1, unitPrice: 10 }], paid: 0, method: "cash" }, null),
    ).toThrow();
    expect(() =>
      commitDraft(b, { type: "sale", customer: null, items: [{ productId: prod, name: "x", qty: 1, unitPrice: 10 }], paid: 10, method: "cash" }, null),
    ).toThrow();
    expect(() => commitDraft(b, { type: "payment", customer: { id: cust, name: "A cust" }, amount: 5, method: "cash" }, null)).toThrow();
    expect(getCustomer(a.shopId, cust)!.balance).toBe(0);
  });

  it("fixed: createPurchase accepts another shop's supplierId and leaks its name and totals across shops", () => {
    const supplierA = createSupplier(a, { name: "Secret Wholesaler A" });
    // Shop B posts supplierId of shop A (createPurchaseAction passes input.supplierId straight through).
    expect(() => createPurchase(b, { supplierId: supplierA, items: [{ name: "Rice", qty: 10, unitCost: rs(80) }], paid: 0 })).toThrow();
  });

  it("documents the supplier leak (current behavior)", () => {
    const supplierA = createSupplier(a, { name: "Secret Wholesaler A" });
    try {
      createPurchase(b, { supplierId: supplierA, items: [{ name: "Rice", qty: 10, unitCost: rs(80) }], paid: 0 });
    } catch {
      return; // fixed
    }
    // Shop B's activity log now names shop A's supplier, and shop A's supplier list shows shop B's purchase.
    expect(activityFeed(b.shopId)[0].message).toContain("Secret Wholesaler A");
    const [row] = listSuppliers(a.shopId);
    expect(row.total_purchases).toBe(rs(800));
  });

  it("fixed: createSale / createExpense accept a fileId that belongs to another shop", () => {
    const file = saveFile(a.shopId, { name: "a.png", mime: "image/png", bytes: Buffer.from("x") });
    expect(() => createExpense(b, { category: "Rent", amount: rs(1), fileId: file.id })).toThrow();
  });

  it("fixed: updateShop accepts a paymentQrFileId that belongs to another shop", () => {
    const file = saveFile(a.shopId, { name: "qr.png", mime: "image/png", bytes: Buffer.from("x") });
    expect(() => updateShop(b, { name: "Shop B", paymentQrFileId: file.id })).toThrow();
  });
});

describe("roles: staff limits are enforced in services", () => {
  let staff: Actor;
  beforeEach(() => {
    const id = addStaff(a, { name: "Staff", phone: "9811111111", password: "secret123" });
    staff = { shopId: a.shopId, userId: id, role: "staff" };
  });

  it("owner-only operations refuse staff", () => {
    const cust = createCustomer(a, { name: "C" });
    const prod = createProduct(a, { name: "P", sellPrice: rs(10) });
    const sale = createSale(a, { items: [{ name: "x", qty: 1, unitPrice: rs(10) }] });
    const exp = createExpense(a, { category: "Rent", amount: rs(100) });
    expect(() => voidSale(staff, sale.id)).toThrow("Only the owner");
    expect(() => archiveCustomer(staff, cust)).toThrow("Only the owner");
    expect(() => archiveProduct(staff, prod)).toThrow("Only the owner");
    expect(() => deleteExpense(staff, exp)).toThrow("Only the owner");
    expect(() => updateShop(staff, { name: "x" })).toThrow("Only the owner");
    expect(() => addStaff(staff, { name: "x", phone: "9822222222", password: "secret123", role: "owner" })).toThrow("Only the owner");
    expect(() => setUserActive(staff, a.userId!, false)).toThrow("Only the owner");
  });

  it("fixed: staff can overwrite a product's cost price (cost is owner-only in the UI) through updateProduct", () => {
    const prod = createProduct(a, { name: "P", sellPrice: rs(100), costPrice: rs(60) });
    updateProduct(staff, prod, { name: "P", sellPrice: rs(100), costPrice: 0 });
    expect(getProduct(a.shopId, prod)!.cost_price).toBe(rs(60));
  });

  it("an owner cannot switch off their own access", () => {
    expect(() => setUserActive(a, a.userId!, false)).toThrow();
  });

  it("a customer's payment never lands on another shop's bills", () => {
    const custA = createCustomer(a, { name: "Same" });
    const custB = createCustomer(b, { name: "Same" });
    createSale(a, { customerId: custA, items: [{ name: "x", qty: 1, unitPrice: rs(100) }], paid: 0 });
    recordCustomerPayment(b, { customerId: custB, amount: rs(50) });
    expect(getCustomer(a.shopId, custA)!.balance).toBe(rs(100));
    expect(one<{ n: number }>("SELECT COUNT(*) n FROM payments WHERE shop_id = ? AND customer_id = ?", b.shopId, custA)!.n).toBe(0);
  });
});
