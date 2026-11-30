import { all, nextNumber, one, run, tx } from "../db";
import { formatMoney, formatQty, isISODate, todayISO } from "../format";
import { asPaymentMethod, assert, logActivity, PAYMENT_METHOD_LABELS, shareToken, type Actor, type PaymentMethod } from "./core";
import { applyAdvance, createCustomer, getCustomer, type Customer } from "./customers";
import { assertOwnFile } from "./files";
import { changeStock, getProduct, type Product } from "./products";

export type SaleStatus = "paid" | "partial" | "unpaid" | "voided";

export type SaleRow = {
  id: number;
  shop_id: number;
  number: string;
  customer_id: number | null;
  customer_name: string | null;
  customer_phone: string | null;
  date: string;
  subtotal: number;
  discount: number;
  total: number;
  paid: number;
  returned: number;
  due: number;
  note: string | null;
  due_date: string | null;
  source: string;
  file_id: number | null;
  quotation_id: number | null;
  share_token: string;
  voided: number;
  kind: "sale" | "opening";
  created_at: string;
  item_summary: string | null;
  item_count: number;
};

export type SaleItem = {
  id: number;
  sale_id: number;
  product_id: number | null;
  name: string;
  qty: number;
  unit_price: number;
  discount: number;
  cost_price: number;
  amount: number;
  returned_qty: number;
  unit: string | null;
  unit_factor: number;
  pack_unit: string | null;
};

export function saleStatus(sale: Pick<SaleRow, "total" | "paid" | "due" | "voided">): SaleStatus {
  if (sale.voided) return "voided";
  if (sale.due <= 0) return "paid";
  if (sale.paid > 0) return "partial";
  return "unpaid";
}

const SALE_SELECT = `
  SELECT s.*, c.name customer_name, c.phone customer_phone,
    COALESCE((SELECT SUM(amount) FROM payments WHERE sale_id = s.id), 0) AS paid,
    COALESCE((SELECT SUM(amount) FROM returns WHERE sale_id = s.id), 0) AS returned,
    s.total - COALESCE((SELECT SUM(amount) FROM payments WHERE sale_id = s.id), 0)
            - COALESCE((SELECT SUM(amount) FROM returns WHERE sale_id = s.id), 0) AS due,
    (SELECT GROUP_CONCAT(name || ' × ' || rtrim(rtrim(printf('%.3f', qty), '0'), '.'), ', ') FROM sale_items WHERE sale_id = s.id) AS item_summary,
    (SELECT COUNT(*) FROM sale_items WHERE sale_id = s.id) AS item_count
  FROM sales s LEFT JOIN customers c ON c.id = s.customer_id
`;

export type SaleItemInput = {
  productId?: number | null;
  name: string;
  qty: number;
  unitPrice: number;
  discount?: number;
  // Sold by the pack ("2 carton"): qty is packs, unitPrice is per pack.
  byPack?: boolean;
};

export type SaleInput = {
  customerId?: number | null;
  newCustomer?: { name: string; phone?: string | null } | null;
  date?: string;
  items: SaleItemInput[];
  discount?: number;
  paid?: number;
  method?: PaymentMethod | string;
  note?: string | null;
  dueDate?: string | null;
  fileId?: number | null;
  quotationId?: number | null;
};

export function computeTotals(items: SaleItemInput[], billDiscount = 0) {
  const lines = items.map((item) => {
    const gross = Math.round(item.qty * item.unitPrice);
    const discount = Math.max(0, Math.round(item.discount ?? 0));
    return { gross, discount, amount: gross - discount };
  });
  const subtotal = lines.reduce((sum, line) => sum + line.amount, 0);
  const discount = Math.max(0, Math.round(billDiscount));
  return { lines, subtotal, discount, total: subtotal - discount };
}

export function validateItems(items: SaleItemInput[]) {
  assert(items.length > 0, "Add at least one item");
  for (const item of items) {
    assert(item.name?.trim(), "Every item needs a name");
    assert(Number.isFinite(item.qty) && item.qty > 0, `Quantity for ${item.name} must be more than zero`);
    assert(Number.isFinite(item.unitPrice) && item.unitPrice >= 0, `Price for ${item.name} can't be negative`);
    assert(Number.isFinite(item.discount ?? 0) && (item.discount ?? 0) >= 0, `Discount on ${item.name} can't be negative`);
    const gross = Math.round(item.qty * item.unitPrice);
    assert((item.discount ?? 0) <= gross, `Discount on ${item.name} is more than its price`);
  }
}

export function resolveCustomer(actor: Actor, input: Pick<SaleInput, "customerId" | "newCustomer">): Customer | null {
  if (input.customerId) {
    const customer = getCustomer(actor.shopId, input.customerId);
    assert(customer && !customer.archived, "Customer not found");
    return customer;
  }
  if (input.newCustomer?.name?.trim()) {
    const id = createCustomer(actor, input.newCustomer);
    return getCustomer(actor.shopId, id)!;
  }
  return null;
}

export function createSale(actor: Actor, input: SaleInput) {
  validateItems(input.items);
  const totals = computeTotals(input.items, input.discount);
  assert(totals.discount <= totals.subtotal, "Discount is more than the bill amount");
  let paid = Math.round(input.paid ?? totals.total);
  // Rupee totals computed on a phone can differ from the per-line paisa rounding by a paisa or two; treat that as fully paid.
  if (Math.abs(paid - totals.total) <= input.items.length) paid = totals.total;
  assert(paid >= 0, "Paid amount can't be negative");
  assert(paid <= totals.total, `Paid amount is more than the bill (${formatMoney(totals.total)})`);
  assertOwnFile(actor.shopId, input.fileId);
  const method = asPaymentMethod(input.method);
  const date = input.date && isISODate(input.date) ? input.date : todayISO();

  return tx(() => {
    const customer = resolveCustomer(actor, input);
    assert(customer || paid >= totals.total, "Choose a customer to give udhaaro (credit). Walk-in sales must be paid in full.");
    const number = nextNumber(actor.shopId, "INV");
    const sale = run(
      `INSERT INTO sales (shop_id, number, customer_id, date, subtotal, discount, total, note, due_date, source, file_id, quotation_id, share_token, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      actor.shopId, number, customer?.id ?? null, date, totals.subtotal, totals.discount, totals.total,
      input.note?.trim() || null,
      input.dueDate && isISODate(input.dueDate) ? input.dueDate : null,
      actor.source ?? "manual", input.fileId ?? null, input.quotationId ?? null, shareToken(), actor.userId,
    );

    const lowStock: string[] = [];
    input.items.forEach((item, index) => {
      let product: Product | undefined;
      if (item.productId) {
        product = getProduct(actor.shopId, item.productId);
        assert(product, `Product for ${item.name} not found`);
      } else {
        product = one<Product>("SELECT * FROM products WHERE shop_id = ? AND archived = 0 AND name = ? COLLATE NOCASE", actor.shopId, item.name.trim());
      }
      const line = totals.lines[index];
      const factor = item.byPack && product?.pack_size && product.pack_size > 0 ? product.pack_size : 1;
      run(
        `INSERT INTO sale_items (sale_id, product_id, name, qty, unit_price, discount, cost_price, amount, unit_factor, pack_unit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        sale.id, product?.id ?? null, product?.name ?? item.name.trim(), item.qty, Math.round(item.unitPrice), line.discount, Math.round((product?.cost_price ?? 0) * factor), line.amount,
        factor, factor !== 1 ? product!.pack_unit : null,
      );
      if (product) {
        changeStock(product.id, -item.qty * factor);
        const after = product.stock - item.qty * factor;
        const threshold = product.low_stock_at ?? one<{ v: number }>("SELECT low_stock_default v FROM shops WHERE id = ?", actor.shopId)!.v;
        if (after <= threshold) lowStock.push(`${product.name} (${formatQty(after)} left)`);
      }
    });

    if (paid > 0) {
      run(
        `INSERT INTO payments (shop_id, customer_id, sale_id, amount, method, date, source, file_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        actor.shopId, customer?.id ?? null, sale.id, paid, method, date, actor.source ?? "manual", input.fileId ?? null, actor.userId,
      );
    }
    const advanceUsed = customer && paid < totals.total ? applyAdvance(actor, customer.id, date) : 0;

    const due = totals.total - paid - advanceUsed;
    const who = customer?.name ?? "Walk-in customer";
    const itemText = input.items.map((i) => `${i.name} × ${formatQty(i.qty)}`).join(", ");
    logActivity(actor, {
      entity: "sale",
      entityId: sale.id,
      customerId: customer?.id ?? null,
      action: "created",
      message:
        `${who} bought ${itemText} · ${formatMoney(totals.total)} (${number})` +
        (totals.discount ? ` · discount ${formatMoney(totals.discount)}` : "") +
        (paid ? ` · paid ${formatMoney(paid)} ${PAYMENT_METHOD_LABELS[method]}` : "") +
        (advanceUsed ? ` · ${formatMoney(advanceUsed)} from advance` : "") +
        (due > 0 ? ` · ${formatMoney(due)} on udhaaro` : ""),
    });
    for (const item of lowStock) {
      logActivity(actor, { entity: "product", action: "low_stock", message: `Low stock: ${item}` });
    }
    return { id: sale.id, number, total: totals.total, due, lowStock };
  });
}

export function getSale(shopId: number, id: number) {
  const sale = one<SaleRow>(`${SALE_SELECT} WHERE s.shop_id = ? AND s.id = ?`, shopId, id);
  if (!sale) return null;
  const items = all<SaleItem>(
    "SELECT si.*, p.unit FROM sale_items si LEFT JOIN products p ON p.id = si.product_id WHERE si.sale_id = ? ORDER BY si.id",
    id,
  );
  const payments = all<{ id: number; amount: number; method: string; date: string; note: string | null; created_at: string; source: string }>(
    "SELECT id, amount, method, date, note, created_at, source FROM payments WHERE sale_id = ? ORDER BY date, id",
    id,
  );
  const returns = all<{ id: number; amount: number; date: string; reason: string | null; items: string }>(
    `SELECT r.id, r.amount, r.date, r.reason,
       (SELECT GROUP_CONCAT(si.name || ' × ' || rtrim(rtrim(printf('%.3f', ri.qty), '0'), '.'), ', ') FROM return_items ri JOIN sale_items si ON si.id = ri.sale_item_id WHERE ri.return_id = r.id) items
     FROM returns r WHERE r.sale_id = ? ORDER BY r.date, r.id`,
    id,
  );
  return { ...sale, status: saleStatus(sale), items, payments, returns };
}

export function getSaleByToken(token: string) {
  const sale = one<{ id: number; shop_id: number }>("SELECT id, shop_id FROM sales WHERE share_token = ?", token);
  return sale ? getSale(sale.shop_id, sale.id) : null;
}

export function listSales(
  shopId: number,
  options: { status?: SaleStatus | "all"; search?: string; from?: string; to?: string; customerId?: number; limit?: number } = {},
) {
  const where = ["s.shop_id = ?"];
  const params: (string | number)[] = [shopId];
  if (options.customerId) {
    where.push("s.customer_id = ?");
    params.push(options.customerId);
  }
  if (options.from) {
    where.push("s.date >= ?");
    params.push(options.from);
  }
  if (options.to) {
    where.push("s.date <= ?");
    params.push(options.to);
  }
  if (options.search?.trim()) {
    const like = `%${options.search.trim()}%`;
    where.push("(s.number LIKE ? OR c.name LIKE ? OR c.phone LIKE ? OR EXISTS (SELECT 1 FROM sale_items WHERE sale_id = s.id AND name LIKE ?))");
    params.push(like, like, like, like);
  }
  if (options.status !== "voided") where.push("s.voided = 0");
  const rows = all<SaleRow>(
    `${SALE_SELECT} WHERE ${where.join(" AND ")} ORDER BY s.date DESC, s.id DESC LIMIT ?`,
    ...params,
    options.limit ?? 500,
  ).map((row) => ({ ...row, status: saleStatus(row) }));
  if (!options.status || options.status === "all") return rows;
  return rows.filter((row) => row.status === options.status);
}

export function addSalePayment(
  actor: Actor,
  input: { saleId: number; amount: number; method?: PaymentMethod | string; date?: string; note?: string | null; fileId?: number | null },
) {
  const sale = getSale(actor.shopId, input.saleId);
  assert(sale, "Bill not found");
  assert(!sale.voided, "This bill was cancelled");
  assert(input.amount > 0, "Payment amount must be more than zero");
  assert(Number.isFinite(input.amount) && input.amount <= sale.due, `Only ${formatMoney(Math.max(0, sale.due))} is left on this bill`);
  assertOwnFile(actor.shopId, input.fileId);
  const method = asPaymentMethod(input.method);
  const date = input.date && isISODate(input.date) ? input.date : todayISO();
  run(
    `INSERT INTO payments (shop_id, customer_id, sale_id, amount, method, date, note, source, file_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    actor.shopId, sale.customer_id, sale.id, input.amount, method, date, input.note?.trim() || null, actor.source ?? "manual", input.fileId ?? null, actor.userId,
  );
  const remaining = sale.due - input.amount;
  logActivity(actor, {
    entity: "payment",
    entityId: sale.id,
    customerId: sale.customer_id,
    action: "received",
    message: `${formatMoney(input.amount)} received${sale.customer_name ? " from " + sale.customer_name : ""} for ${sale.number} (${PAYMENT_METHOD_LABELS[method]}) · ${remaining > 0 ? "remaining " + formatMoney(remaining) : "fully paid"}`,
  });
  return { remaining };
}

export function createReturn(
  actor: Actor,
  input: { saleId: number; items: { saleItemId: number; qty: number }[]; reason?: string | null; refund?: boolean; method?: PaymentMethod | string; date?: string },
) {
  const sale = getSale(actor.shopId, input.saleId);
  assert(sale, "Bill not found");
  assert(!sale.voided, "This bill was cancelled");
  assert(sale.kind === "sale", "Old udhaaro has no items to return");
  // Merge repeated lines so the same item can't be returned twice in one go.
  const merged = new Map<number, number>();
  for (const c of input.items) if (Number.isFinite(c.qty) && c.qty > 0) merged.set(c.saleItemId, (merged.get(c.saleItemId) ?? 0) + c.qty);
  const chosen = [...merged].map(([saleItemId, qty]) => ({ saleItemId, qty }));
  assert(chosen.length > 0, "Choose at least one item to return");
  const date = input.date && isISODate(input.date) ? input.date : todayISO();

  return tx(() => {
    const lines = chosen.map((choice) => {
      const item = sale.items.find((i) => i.id === choice.saleItemId);
      assert(item, "Item not found on this bill");
      const left = item.qty - item.returned_qty;
      assert(choice.qty <= left + 1e-9, `Only ${formatQty(left)} of ${item.name} can be returned`);
      // Refund what was actually charged for the line (its share of the bill discount included).
      // The last piece takes whatever is left, so returning everything always cancels the line exactly.
      const billShare = sale.subtotal > 0 ? 1 - sale.discount / sale.subtotal : 1;
      const lineNet = Math.round(item.amount * billShare);
      const prior = one<{ v: number }>("SELECT COALESCE(SUM(amount), 0) v FROM return_items WHERE sale_item_id = ?", item.id)!.v;
      const amount = choice.qty >= left - 1e-9 ? lineNet - prior : Math.round((lineNet * choice.qty) / item.qty);
      return { item, qty: choice.qty, amount, fullyReturned: choice.qty >= left - 1e-9 };
    });
    let amount = lines.reduce((sum, line) => sum + line.amount, 0);
    // Returning everything must cancel the bill to the paisa, whatever rounding happened per line.
    const everythingBack = sale.items.every((i) => {
      const line = lines.find((l) => l.item.id === i.id);
      return line ? line.fullyReturned : i.qty - i.returned_qty <= 1e-9;
    });
    if (everythingBack) amount = sale.total - sale.returned;
    const result = run(
      "INSERT INTO returns (shop_id, sale_id, customer_id, amount, date, reason, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
      actor.shopId, sale.id, sale.customer_id, amount, date, input.reason?.trim() || null, actor.userId,
    );
    for (const line of lines) {
      run("INSERT INTO return_items (return_id, sale_item_id, qty, amount) VALUES (?, ?, ?, ?)", result.id, line.item.id, line.qty, line.amount);
      run("UPDATE sale_items SET returned_qty = returned_qty + ? WHERE id = ?", line.qty, line.item.id);
      if (line.item.product_id) changeStock(line.item.product_id, line.qty * (line.item.unit_factor || 1));
    }
    // The bill is now overpaid by this much; pay it back in cash if asked.
    const overpaid = -(sale.due - amount);
    let refunded = 0;
    // A walk-in customer has no khata to hold credit, so their money always goes back.
    if ((input.refund || !sale.customer_id) && overpaid > 0) {
      refunded = Math.min(overpaid, amount);
      run(
        `INSERT INTO payments (shop_id, customer_id, sale_id, amount, method, date, note, source, created_by) VALUES (?, ?, ?, ?, ?, ?, 'Refund for return', ?, ?)`,
        actor.shopId, sale.customer_id, sale.id, -refunded, asPaymentMethod(input.method), date, actor.source ?? "manual", actor.userId,
      );
    }
    // Credit left on the bill moves to the khata as an advance, so the next udhaaro bill uses it.
    const kept = overpaid - refunded;
    if (kept > 0 && sale.customer_id) {
      const key = `ret-${result.id}`;
      run(
        `INSERT INTO payments (shop_id, customer_id, sale_id, amount, method, date, note, group_key, source, created_by) VALUES (?, ?, ?, ?, 'advance', ?, 'Return credit', ?, ?, ?)`,
        actor.shopId, sale.customer_id, sale.id, -kept, date, key, actor.source ?? "manual", actor.userId,
      );
      run(
        `INSERT INTO payments (shop_id, customer_id, sale_id, amount, method, date, note, group_key, source, created_by) VALUES (?, ?, NULL, ?, 'advance', ?, 'Return credit', ?, ?, ?)`,
        actor.shopId, sale.customer_id, kept, date, key, actor.source ?? "manual", actor.userId,
      );
      applyAdvance(actor, sale.customer_id, date);
    }
    logActivity(actor, {
      entity: "return",
      entityId: sale.id,
      customerId: sale.customer_id,
      action: "created",
      message:
        `${lines.map((l) => `${l.item.name} × ${formatQty(l.qty)}`).join(", ")} returned from ${sale.number}${sale.customer_name ? " by " + sale.customer_name : ""} · ${formatMoney(amount)}` +
        (refunded ? ` · ${formatMoney(refunded)} refunded` : "") +
        (kept > 0 && sale.customer_id ? ` · ${formatMoney(kept)} kept as advance` : "") +
        " · stock updated",
    });
    return { id: result.id, amount, refunded };
  });
}

export function voidSale(actor: Actor, saleId: number, reason?: string) {
  assert(actor.role === "owner", "Only the owner can cancel a bill");
  const sale = getSale(actor.shopId, saleId);
  assert(sale, "Bill not found");
  assert(!sale.voided, "This bill is already cancelled");
  assert(sale.returns.length === 0, "This bill has returns. Cancel isn't possible; record a return instead.");
  tx(() => {
    for (const item of sale.items) if (item.product_id) changeStock(item.product_id, (item.qty - item.returned_qty) * (item.unit_factor || 1));
    // Money taken for this bill goes back on the customer's khata as an advance, never silently lost.
    if (sale.customer_id) run("UPDATE payments SET sale_id = NULL WHERE sale_id = ? AND method != 'advance'", saleId);
    else run("DELETE FROM payments WHERE sale_id = ?", saleId);
    const advanceRows = all<{ group_key: string }>("SELECT group_key FROM payments WHERE sale_id = ? AND method = 'advance'", saleId);
    for (const row of advanceRows) run("DELETE FROM payments WHERE group_key = ? AND method = 'advance'", row.group_key);
    run("UPDATE sales SET voided = 1, note = COALESCE(note || ' · ', '') || ? WHERE id = ?", `Cancelled${reason ? ": " + reason : ""}`, saleId);
    if (sale.customer_id) applyAdvance(actor, sale.customer_id);
    logActivity(actor, {
      entity: "sale",
      entityId: saleId,
      customerId: sale.customer_id,
      action: "voided",
      message: `${sale.number} (${formatMoney(sale.total)}) was cancelled${reason ? ": " + reason : ""} · stock put back${sale.paid > 0 ? (sale.customer_id ? ` · ${formatMoney(sale.paid)} kept as advance` : ` · ${formatMoney(sale.paid)} given back`) : ""}`,
    });
  });
}

export const OPENING_ITEM_NAME = "Old udhaaro (before Khata)";

// Udhaaro from the paper notebook. It sits on the khata like a bill, but reports never count it as a sale.
export function createOpeningBalance(actor: Actor, input: { customerId: number; amount: number; date?: string | null; note?: string | null }) {
  const customer = getCustomer(actor.shopId, input.customerId);
  assert(customer && !customer.archived, "Customer not found");
  assert(Number.isFinite(input.amount) && input.amount > 0, "Old udhaaro must be more than zero");
  const amount = Math.round(input.amount);
  const date = input.date && isISODate(input.date) && input.date <= todayISO() ? input.date : todayISO();
  return tx(() => {
    const number = nextNumber(actor.shopId, "OB");
    const sale = run(
      `INSERT INTO sales (shop_id, number, customer_id, date, subtotal, discount, total, note, source, share_token, created_by, kind)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'opening')`,
      actor.shopId, number, customer.id, date, amount, amount, input.note?.trim() || null, actor.source ?? "manual", shareToken(), actor.userId,
    );
    run("INSERT INTO sale_items (sale_id, product_id, name, qty, unit_price, discount, cost_price, amount) VALUES (?, NULL, ?, 1, ?, 0, 0, ?)", sale.id, OPENING_ITEM_NAME, amount, amount);
    applyAdvance(actor, customer.id, date);
    logActivity(actor, {
      entity: "sale",
      entityId: sale.id,
      customerId: customer.id,
      action: "opening",
      message: `Old udhaaro added for ${customer.name}: ${formatMoney(amount)}${input.note?.trim() ? " · " + input.note.trim() : ""}`,
    });
    return { id: sale.id, number };
  });
}
