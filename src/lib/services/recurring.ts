import { all, one, run, tx } from "../db";
import { addDays, bsMonthRange, daysBetween, formatAD, formatBS, formatMoney, formatQty, isISODate, todayISO } from "../format";
import { assert, logActivity, type Actor } from "./core";
import { getCustomer } from "./customers";
import { getProduct } from "./products";
import { createSale } from "./sales";

export type RecurringItem = {
  id: number;
  shop_id: number;
  customer_id: number;
  customer_name: string;
  product_id: number | null;
  name: string;
  qty: number;
  unit_price: number;
  frequency: "daily" | "monthly";
  start_date: string;
  billed_until: string | null;
  active: number;
  created_at: string;
};

export type RecurringDue = RecurringItem & { from: string; to: string; units: number; totalQty: number; amount: number; label: string };

// What hasn't been billed yet, up to `today`.
// Daily items (milk) count every day; monthly items (newspaper) count each BS month that has started.
export function pendingFor(item: RecurringItem, today = todayISO()): RecurringDue | null {
  const from = item.billed_until ? addDays(item.billed_until, 1) : item.start_date;
  if (from > today) return null;
  let to: string;
  let units: number;
  let label: string;
  if (item.frequency === "daily") {
    to = today;
    units = daysBetween(from, to) + 1;
    label = units === 1 ? formatAD(from, true) : `${formatAD(from)} – ${formatAD(to, true)} (${units} days)`;
  } else {
    // Bill whole BS months, through the end of the current one.
    const current = bsMonthRange(today);
    to = current.to;
    units = 0;
    let cursor = from;
    const labels: string[] = [];
    while (cursor <= to && units < 24) {
      const month = bsMonthRange(cursor);
      labels.push(month.label);
      units++;
      cursor = addDays(month.to, 1);
    }
    label = labels.length > 2 ? `${labels[0]} – ${labels[labels.length - 1]}` : labels.join(", ");
  }
  const totalQty = Math.round(item.qty * units * 1000) / 1000;
  return { ...item, from, to, units, totalQty, amount: Math.round(totalQty * item.unit_price), label };
}

export function listRecurring(shopId: number, options: { customerId?: number; activeOnly?: boolean } = {}) {
  const where = ["r.shop_id = ?"];
  const params: (string | number)[] = [shopId];
  if (options.customerId) {
    where.push("r.customer_id = ?");
    params.push(options.customerId);
  }
  if (options.activeOnly !== false) where.push("r.active = 1");
  return all<RecurringItem>(
    `SELECT r.*, c.name customer_name FROM recurring_items r JOIN customers c ON c.id = r.customer_id
     WHERE ${where.join(" AND ")} AND c.archived = 0 ORDER BY c.name COLLATE NOCASE, r.id`,
    ...params,
  );
}

export function dueRecurring(shopId: number, today = todayISO()) {
  return listRecurring(shopId)
    .map((item) => pendingFor(item, today))
    .filter((d): d is RecurringDue => !!d && d.amount > 0);
}

export function addRecurring(
  actor: Actor,
  input: { customerId: number; productId?: number | null; name: string; qty: number; unitPrice: number; frequency: "daily" | "monthly"; startDate?: string | null },
) {
  const customer = getCustomer(actor.shopId, input.customerId);
  assert(customer && !customer.archived, "Customer not found");
  const product = input.productId ? getProduct(actor.shopId, input.productId) : undefined;
  assert(!input.productId || product, "Product not found");
  const name = (product?.name ?? input.name).trim();
  assert(name, "What do they take regularly?");
  assert(Number.isFinite(input.qty) && input.qty > 0, "Quantity must be more than zero");
  assert(Number.isFinite(input.unitPrice) && input.unitPrice >= 0, "Price can't be negative");
  assert(input.frequency === "daily" || input.frequency === "monthly", "Choose every day or every month");
  const start = input.startDate && isISODate(input.startDate) ? input.startDate : todayISO();
  const result = run(
    "INSERT INTO recurring_items (shop_id, customer_id, product_id, name, qty, unit_price, frequency, start_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    actor.shopId, customer.id, product?.id ?? null, name, input.qty, Math.round(input.unitPrice), input.frequency, start,
  );
  logActivity(actor, {
    entity: "recurring",
    entityId: result.id,
    customerId: customer.id,
    action: "created",
    message: `${customer.name} takes ${name} × ${formatQty(input.qty)} every ${input.frequency === "daily" ? "day" : "month"} at ${formatMoney(input.unitPrice)} from ${formatAD(start, true)}`,
  });
  return result.id;
}

export function stopRecurring(actor: Actor, id: number) {
  const item = one<RecurringItem>("SELECT r.*, c.name customer_name FROM recurring_items r JOIN customers c ON c.id = r.customer_id WHERE r.id = ? AND r.shop_id = ?", id, actor.shopId);
  assert(item, "Regular item not found");
  run("UPDATE recurring_items SET active = 0 WHERE id = ?", id);
  logActivity(actor, { entity: "recurring", entityId: id, customerId: item.customer_id, action: "stopped", message: `${item.customer_name} stopped taking ${item.name} regularly` });
}

// One udhaaro bill for everything not yet billed. Customers pay it like any other bill.
export function billRecurring(actor: Actor, id: number, today = todayISO()) {
  const item = one<RecurringItem>("SELECT r.*, c.name customer_name FROM recurring_items r JOIN customers c ON c.id = r.customer_id WHERE r.id = ? AND r.shop_id = ?", id, actor.shopId);
  assert(item && item.active, "Regular item not found");
  const due = pendingFor(item, today);
  assert(due && due.amount > 0, "Nothing to bill yet");
  return tx(() => {
    const sale = createSale(actor, {
      customerId: item.customer_id,
      date: today,
      items: [{ productId: item.product_id, name: item.name, qty: due.totalQty, unitPrice: item.unit_price }],
      paid: 0,
      note: `${item.frequency === "daily" ? "Daily" : "Monthly"} ${item.name}: ${due.label} (${formatBS(due.from)} – ${formatBS(due.to)})`,
    });
    run("UPDATE recurring_items SET billed_until = ? WHERE id = ?", due.to, id);
    return sale;
  });
}
