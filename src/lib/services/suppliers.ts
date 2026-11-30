import { all, nextNumber, one, run, tx } from "../db";
import { formatMoney, formatQty, isISODate, normalizePhone, todayISO } from "../format";
import { asPaymentMethod, assert, logActivity, PAYMENT_METHOD_LABELS, type Actor, type PaymentMethod } from "./core";
import { assertOwnFile } from "./files";
import { changeStock, createProduct, getProduct, type Product } from "./products";

export type Supplier = {
  id: number;
  shop_id: number;
  name: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  archived: number;
  created_at: string;
};

export type SupplierWithTotals = Supplier & {
  total_purchases: number;
  total_paid: number;
  balance: number;
  purchase_count: number;
  last_purchase: string | null;
};

// Balance = what the shop still owes this supplier. Derived from purchases and payment rows, never stored.
const TOTALS_SQL = `
  SELECT su.*,
    COALESCE(p.total_purchases, 0) AS total_purchases,
    COALESCE(sp.total_paid, 0) AS total_paid,
    COALESCE(p.total_purchases, 0) - COALESCE(sp.total_paid, 0) AS balance,
    COALESCE(p.purchase_count, 0) AS purchase_count,
    p.last_purchase
  FROM suppliers su
  LEFT JOIN (SELECT supplier_id, SUM(total) total_purchases, COUNT(*) purchase_count, MAX(date) last_purchase
             FROM purchases GROUP BY supplier_id) p ON p.supplier_id = su.id
  LEFT JOIN (SELECT supplier_id, SUM(amount) total_paid FROM supplier_payments GROUP BY supplier_id) sp ON sp.supplier_id = su.id
`;

export function listSuppliers(shopId: number, options: { filter?: "all" | "owing"; search?: string } = {}) {
  const where = ["su.shop_id = ?", "su.archived = 0"];
  const params: (string | number)[] = [shopId];
  if (options.search?.trim()) {
    where.push("(su.name LIKE ? OR su.phone LIKE ?)");
    const like = `%${options.search.trim()}%`;
    params.push(like, like);
  }
  const rows = all<SupplierWithTotals>(`SELECT * FROM (${TOTALS_SQL} WHERE ${where.join(" AND ")}) ORDER BY balance > 0 DESC, name COLLATE NOCASE`, ...params);
  return options.filter === "owing" ? rows.filter((s) => s.balance > 0) : rows;
}

export function getSupplier(shopId: number, id: number) {
  return one<SupplierWithTotals>(`${TOTALS_SQL} WHERE su.shop_id = ? AND su.id = ?`, shopId, id);
}

export function totalPayable(shopId: number) {
  const owing = listSuppliers(shopId, { filter: "owing" });
  return { total: owing.reduce((sum, s) => sum + s.balance, 0), count: owing.length };
}

export type SupplierInput = { name: string; phone?: string | null; address?: string | null; notes?: string | null; openingDue?: number | null; date?: string | null };

// Returns the existing supplier when the name is already there, so photos of bills never create duplicates.
export function createSupplier(actor: Actor, input: SupplierInput) {
  const name = input.name.trim();
  assert(name, "Supplier name is required");
  assert(input.openingDue === undefined || input.openingDue === null || (Number.isFinite(input.openingDue) && input.openingDue >= 0), "Old dues can't be negative");
  const existing = one<Supplier>("SELECT * FROM suppliers WHERE shop_id = ? AND archived = 0 AND name = ? COLLATE NOCASE", actor.shopId, name);
  if (existing) return existing.id;
  return tx(() => {
    const result = run(
      "INSERT INTO suppliers (shop_id, name, phone, address, notes) VALUES (?, ?, ?, ?, ?)",
      actor.shopId,
      name,
      normalizePhone(input.phone),
      input.address?.trim() || null,
      input.notes?.trim() || null,
    );
    logActivity(actor, { entity: "supplier", entityId: result.id, action: "created", message: `New supplier ${name}` });
    if (input.openingDue && input.openingDue > 0) addSupplierOpeningDue(actor, result.id, input.openingDue, input.date ?? undefined);
    return result.id;
  });
}

export function updateSupplier(actor: Actor, id: number, input: Omit<SupplierInput, "openingDue">) {
  const supplier = getSupplier(actor.shopId, id);
  assert(supplier, "Supplier not found");
  const name = input.name.trim();
  assert(name, "Supplier name is required");
  assert(!one("SELECT id FROM suppliers WHERE shop_id = ? AND archived = 0 AND name = ? COLLATE NOCASE AND id != ?", actor.shopId, name, id), `${name} is already in your suppliers`);
  run("UPDATE suppliers SET name = ?, phone = ?, address = ?, notes = ? WHERE id = ?", name, normalizePhone(input.phone), input.address?.trim() || null, input.notes?.trim() || null, id);
  logActivity(actor, { entity: "supplier", entityId: id, action: "updated", message: `Supplier ${name} updated` });
}

export function archiveSupplier(actor: Actor, id: number) {
  assert(actor.role === "owner", "Only the owner can remove suppliers");
  const supplier = getSupplier(actor.shopId, id);
  assert(supplier, "Supplier not found");
  assert(supplier.balance === 0, `You still owe ${supplier.name} ${formatMoney(supplier.balance)}. Settle it first.`);
  run("UPDATE suppliers SET archived = 1 WHERE id = ?", id);
  logActivity(actor, { entity: "supplier", entityId: id, action: "archived", message: `${supplier.name} was removed from suppliers` });
}

// Dues from before the app: a purchase with no items, so it shows on the supplier khata but moves no stock.
export function addSupplierOpeningDue(actor: Actor, supplierId: number, amount: number, date?: string) {
  const supplier = one<Supplier>("SELECT * FROM suppliers WHERE id = ? AND shop_id = ?", supplierId, actor.shopId);
  assert(supplier, "Supplier not found");
  assert(Number.isFinite(amount) && amount > 0, "Amount must be more than zero");
  const number = nextNumber(actor.shopId, "PUR");
  const result = run(
    "INSERT INTO purchases (shop_id, number, supplier_id, date, total, paid, note, source, created_by) VALUES (?, ?, ?, ?, ?, 0, 'Old dues (before Khata)', ?, ?)",
    actor.shopId, number, supplierId, date && isISODate(date) ? date : todayISO(), Math.round(amount), actor.source ?? "manual", actor.userId,
  );
  logActivity(actor, { entity: "purchase", entityId: result.id, action: "opening", message: `Old dues to ${supplier.name}: ${formatMoney(amount)}` });
  return result.id;
}

export type PurchaseItemInput = {
  productId?: number | null;
  name: string;
  qty: number;
  unitCost: number;
  newProductSellPrice?: number | null;
  // Bought by the pack: qty is packs and unitCost is per pack.
  byPack?: boolean;
};

export type PurchaseInput = {
  supplierId?: number | null;
  supplierName?: string | null;
  date?: string;
  items: PurchaseItemInput[];
  paid?: number;
  method?: PaymentMethod | string;
  note?: string | null;
  fileId?: number | null;
};

function insertSupplierPayment(actor: Actor, row: { supplierId: number | null; purchaseId: number | null; amount: number; method: PaymentMethod; date: string; note?: string | null; groupKey?: string | null; fileId?: number | null }) {
  run(
    `INSERT INTO supplier_payments (shop_id, supplier_id, purchase_id, amount, method, date, note, group_key, source, file_id, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    actor.shopId, row.supplierId, row.purchaseId, row.amount, row.method, row.date, row.note?.trim() || null, row.groupKey ?? null, actor.source ?? "manual", row.fileId ?? null, actor.userId,
  );
}

// Buying stock: adds quantity, refreshes the cost price, and creates products that don't exist yet.
export function createPurchase(actor: Actor, input: PurchaseInput) {
  assert(input.items.length > 0, "Add at least one item");
  for (const item of input.items) {
    assert(item.name.trim(), "Every item needs a name");
    assert(Number.isFinite(item.qty) && item.qty > 0, `Quantity for ${item.name} must be more than zero`);
    assert(Number.isFinite(item.unitCost) && item.unitCost >= 0, `Cost for ${item.name} can't be negative`);
  }
  assertOwnFile(actor.shopId, input.fileId);
  if (input.supplierId) assert(one("SELECT id FROM suppliers WHERE id = ? AND shop_id = ?", input.supplierId, actor.shopId), "Supplier not found");
  const method = asPaymentMethod(input.method);
  return tx(() => {
    let supplierId = input.supplierId ?? null;
    if (!supplierId && input.supplierName?.trim()) supplierId = createSupplier(actor, { name: input.supplierName });
    const date = input.date && isISODate(input.date) ? input.date : todayISO();
    const total = input.items.reduce((sum, item) => sum + Math.round(item.qty * item.unitCost), 0);
    const paidInput = input.paid ?? total;
    assert(Number.isFinite(paidInput), "Paid amount must be a number");
    const paid = Math.min(Math.max(Math.round(paidInput), 0), total);
    // Without a supplier there is no khata to hold what's left to pay.
    assert(supplierId || paid >= total, "Choose a supplier to buy on credit. Without one, the purchase must be fully paid.");
    const number = nextNumber(actor.shopId, "PUR");
    const purchase = run(
      "INSERT INTO purchases (shop_id, number, supplier_id, date, total, paid, note, source, file_id, created_by) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)",
      actor.shopId, number, supplierId, date, total, input.note?.trim() || null, actor.source ?? "manual", input.fileId ?? null, actor.userId,
    );
    for (const item of input.items) {
      let product: Product | undefined;
      if (item.productId) {
        product = getProduct(actor.shopId, item.productId);
        assert(product, `Product for ${item.name} not found`);
      } else {
        product = one<Product>("SELECT * FROM products WHERE shop_id = ? AND archived = 0 AND name = ? COLLATE NOCASE", actor.shopId, item.name.trim());
        if (!product) {
          const id = createProduct(actor, { name: item.name, sellPrice: item.newProductSellPrice ?? Math.round(item.unitCost * 1.25), costPrice: item.unitCost, stock: 0 });
          product = getProduct(actor.shopId, id)!;
        }
      }
      const factor = item.byPack && product.pack_size && product.pack_size > 0 ? product.pack_size : 1;
      run(
        "INSERT INTO purchase_items (purchase_id, product_id, name, qty, unit_cost, amount, unit_factor, pack_unit) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        purchase.id, product.id, item.name.trim(), item.qty, Math.round(item.unitCost), Math.round(item.qty * item.unitCost), factor, factor !== 1 ? product.pack_unit : null,
      );
      changeStock(product.id, item.qty * factor);
      run("UPDATE products SET cost_price = ? WHERE id = ?", Math.round(item.unitCost / factor), product.id);
    }
    if (paid > 0) insertSupplierPayment(actor, { supplierId, purchaseId: purchase.id, amount: paid, method, date, fileId: input.fileId, note: "Paid when bought" });
    const supplier = supplierId ? one<Supplier>("SELECT * FROM suppliers WHERE id = ? AND shop_id = ?", supplierId, actor.shopId) : null;
    logActivity(actor, {
      entity: "purchase",
      entityId: purchase.id,
      action: "created",
      message: `Stock bought${supplier ? " from " + supplier.name : ""}: ${input.items.map((i) => `${i.name} × ${formatQty(i.qty)}`).join(", ")} · ${formatMoney(total)}${paid < total ? ` (${formatMoney(total - paid)} still to pay)` : ""}`,
    });
    return { id: purchase.id, number, total };
  });
}

export type PurchaseRow = { id: number; number: string; date: string; total: number; paid: number; due: number; supplier_id: number | null; supplier_name: string | null; items: string | null; note: string | null; source: string };

const PURCHASE_SELECT = `
  SELECT p.id, p.number, p.date, p.total, p.note, p.source, p.supplier_id, su.name supplier_name,
    COALESCE((SELECT SUM(amount) FROM supplier_payments WHERE purchase_id = p.id), 0) paid,
    p.total - COALESCE((SELECT SUM(amount) FROM supplier_payments WHERE purchase_id = p.id), 0) due,
    (SELECT GROUP_CONCAT(name || ' × ' || rtrim(rtrim(printf('%.3f', qty), '0'), '.'), ', ') FROM purchase_items WHERE purchase_id = p.id) items
  FROM purchases p LEFT JOIN suppliers su ON su.id = p.supplier_id
`;

export function listPurchases(shopId: number, options: { supplierId?: number; limit?: number } = {}) {
  const where = ["p.shop_id = ?"];
  const params: (string | number)[] = [shopId];
  if (options.supplierId) {
    where.push("p.supplier_id = ?");
    params.push(options.supplierId);
  }
  return all<PurchaseRow>(`${PURCHASE_SELECT} WHERE ${where.join(" AND ")} ORDER BY p.date DESC, p.id DESC LIMIT ?`, ...params, options.limit ?? 100);
}

export function getPurchase(shopId: number, id: number) {
  return one<PurchaseRow>(`${PURCHASE_SELECT} WHERE p.shop_id = ? AND p.id = ?`, shopId, id);
}

// Pay one purchase bill.
export function paySupplier(actor: Actor, purchaseId: number, amount: number, options: { method?: PaymentMethod | string; date?: string } = {}) {
  const purchase = getPurchase(actor.shopId, purchaseId);
  assert(purchase, "Purchase not found");
  assert(Number.isFinite(amount) && amount > 0, "Amount must be more than zero");
  assert(amount <= purchase.due, `Only ${formatMoney(purchase.due)} is left to pay`);
  const method = asPaymentMethod(options.method);
  insertSupplierPayment(actor, { supplierId: purchase.supplier_id, purchaseId, amount, method, date: options.date && isISODate(options.date) ? options.date : todayISO() });
  logActivity(actor, { entity: "purchase", entityId: purchaseId, action: "paid", message: `Paid ${formatMoney(amount)} to ${purchase.supplier_name ?? "supplier"} for ${purchase.number} (${PAYMENT_METHOD_LABELS[method]})` });
}

// A payment to a supplier settles their oldest unpaid purchases first.
export function recordSupplierPayment(
  actor: Actor,
  input: { supplierId: number; amount: number; method?: PaymentMethod | string; date?: string; note?: string | null; fileId?: number | null },
) {
  const supplier = getSupplier(actor.shopId, input.supplierId);
  assert(supplier && !supplier.archived, "Supplier not found");
  assert(Number.isFinite(input.amount) && input.amount > 0, "Amount must be more than zero");
  assert(input.amount <= supplier.balance, supplier.balance > 0 ? `You owe ${supplier.name} only ${formatMoney(supplier.balance)}` : `You don't owe ${supplier.name} anything`);
  assertOwnFile(actor.shopId, input.fileId);
  const method = asPaymentMethod(input.method);
  const date = input.date && isISODate(input.date) ? input.date : todayISO();
  return tx(() => {
    let remaining = input.amount;
    const key = `spay-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const touched: string[] = [];
    const open = all<{ id: number; number: string; due: number }>(
      `SELECT p.id, p.number, p.total - COALESCE((SELECT SUM(amount) FROM supplier_payments WHERE purchase_id = p.id), 0) due
       FROM purchases p WHERE p.shop_id = ? AND p.supplier_id = ? ORDER BY p.date, p.id`,
      actor.shopId, supplier.id,
    ).filter((p) => p.due > 0);
    for (const purchase of open) {
      if (remaining <= 0) break;
      const amount = Math.min(remaining, purchase.due);
      insertSupplierPayment(actor, { supplierId: supplier.id, purchaseId: purchase.id, amount, method, date, note: input.note, groupKey: key, fileId: input.fileId });
      touched.push(purchase.number);
      remaining -= amount;
    }
    const balance = supplier.balance - input.amount;
    logActivity(actor, {
      entity: "supplier_payment",
      entityId: supplier.id,
      action: "paid",
      message: `Paid ${formatMoney(input.amount)} to ${supplier.name} (${PAYMENT_METHOD_LABELS[method]})${touched.length ? ` for ${touched.join(", ")}` : ""} · ${balance > 0 ? "still owe " + formatMoney(balance) : "all settled"}`,
    });
    return { appliedTo: touched, balance };
  });
}

export type SupplierLedgerEntry = { kind: "purchase" | "payment"; id: number; date: string; created_at: string; description: string; bought: number; paid: number; balance: number; purchase_id: number | null };

export function supplierLedger(shopId: number, supplierId: number): SupplierLedgerEntry[] {
  const purchases = all<{ id: number; number: string; date: string; created_at: string; total: number; note: string | null; items: string | null }>(
    `SELECT p.id, p.number, p.date, p.created_at, p.total, p.note,
       (SELECT GROUP_CONCAT(name || ' × ' || rtrim(rtrim(printf('%.3f', qty), '0'), '.'), ', ') FROM purchase_items WHERE purchase_id = p.id) items
     FROM purchases p WHERE p.shop_id = ? AND p.supplier_id = ?`,
    shopId, supplierId,
  );
  const payments = all<{ id: number; date: string; created_at: string; amount: number; method: string; number: string | null; note: string | null; group_key: string | null }>(
    `SELECT sp.id, sp.date, sp.created_at, sp.amount, sp.method, p.number, sp.note, sp.group_key
     FROM supplier_payments sp LEFT JOIN purchases p ON p.id = sp.purchase_id
     WHERE sp.shop_id = ? AND sp.supplier_id = ?`,
    shopId, supplierId,
  );
  // One payment spread over several bills is one line on the khata.
  const grouped = new Map<string, (typeof payments)[number] & { numbers: string[] }>();
  for (const p of payments) {
    const key = p.group_key ?? `row-${p.id}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.amount += p.amount;
      if (p.number) existing.numbers.push(p.number);
    } else grouped.set(key, { ...p, numbers: p.number ? [p.number] : [] });
  }
  const entries: Omit<SupplierLedgerEntry, "balance">[] = [
    ...purchases.map((p) => ({ kind: "purchase" as const, id: p.id, date: p.date, created_at: p.created_at, description: `${p.number}${p.items ? " · " + p.items : p.note ? " · " + p.note : ""}`, bought: p.total, paid: 0, purchase_id: p.id })),
    ...[...grouped.values()].map((p) => ({
      kind: "payment" as const,
      id: p.id,
      date: p.date,
      created_at: p.created_at,
      description: `Paid${p.numbers.length ? " for " + p.numbers.join(", ") : ""} · ${PAYMENT_METHOD_LABELS[p.method as PaymentMethod] ?? p.method}${p.note && p.note !== "Paid when bought" ? " · " + p.note : ""}`,
      bought: 0,
      paid: p.amount,
      purchase_id: null,
    })),
  ];
  entries.sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at) || (a.kind === b.kind ? 0 : a.kind === "purchase" ? -1 : 1) || a.id - b.id);
  let balance = 0;
  return entries.map((e) => {
    balance += e.bought - e.paid;
    return { ...e, balance };
  });
}
