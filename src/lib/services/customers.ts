import { all, one, run, tx } from "../db";
import { formatMoney, isISODate, normalizePhone, todayISO } from "../format";
import { assertOwnFile } from "./files";
import { asPaymentMethod, assert, logActivity, PAYMENT_METHOD_LABELS, shareToken, type Actor, type PaymentMethod } from "./core";

export type Customer = {
  id: number;
  shop_id: number;
  name: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  promise_date: string | null;
  archived: number;
  share_token: string | null;
  last_reminded_at: string | null;
  created_at: string;
};

export type CustomerWithTotals = Customer & {
  total_sales: number;
  total_paid: number;
  total_returns: number;
  balance: number;
  last_sale_date: string | null;
  sale_count: number;
};

// Balance = what the customer still owes. Negative means the shop holds an advance.
const TOTALS_SQL = `
  SELECT c.*,
    COALESCE(s.total_sales, 0) AS total_sales,
    COALESCE(p.total_paid, 0) AS total_paid,
    COALESCE(r.total_returns, 0) AS total_returns,
    COALESCE(s.total_sales, 0) - COALESCE(p.total_paid, 0) - COALESCE(r.total_returns, 0) AS balance,
    s.last_sale_date,
    COALESCE(s.sale_count, 0) AS sale_count
  FROM customers c
  LEFT JOIN (SELECT customer_id, SUM(total) total_sales, MAX(date) last_sale_date, COUNT(*) sale_count
             FROM sales WHERE voided = 0 GROUP BY customer_id) s ON s.customer_id = c.id
  LEFT JOIN (SELECT customer_id, SUM(amount) total_paid FROM payments GROUP BY customer_id) p ON p.customer_id = c.id
  LEFT JOIN (SELECT r.customer_id, SUM(r.amount) total_returns FROM returns r JOIN sales s2 ON s2.id = r.sale_id AND s2.voided = 0
             GROUP BY r.customer_id) r ON r.customer_id = c.id
`;

export function listCustomers(
  shopId: number,
  options: { search?: string; filter?: "all" | "owing" | "overdue"; sort?: "name" | "balance" | "recent" } = {},
) {
  const where = ["c.shop_id = ?", "c.archived = 0"];
  const params: (string | number)[] = [shopId];
  if (options.search?.trim()) {
    where.push("(c.name LIKE ? OR c.phone LIKE ?)");
    const like = `%${options.search.trim()}%`;
    params.push(like, like);
  }
  let having = "";
  if (options.filter === "owing") having = "WHERE balance > 0";
  if (options.filter === "overdue") {
    having = "WHERE balance > 0 AND promise_date IS NOT NULL AND promise_date < ?";
    params.push(todayISO());
  }
  const order =
    options.sort === "balance" ? "balance DESC, name" : options.sort === "recent" ? "COALESCE(last_sale_date, created_at) DESC" : "name COLLATE NOCASE";
  return all<CustomerWithTotals>(
    `SELECT * FROM (${TOTALS_SQL} WHERE ${where.join(" AND ")}) ${having} ORDER BY ${order}`,
    ...params,
  );
}

export function getCustomer(shopId: number, id: number) {
  return one<CustomerWithTotals>(`${TOTALS_SQL} WHERE c.shop_id = ? AND c.id = ?`, shopId, id);
}

export function findCustomerByPhone(shopId: number, phone: string) {
  const normalized = normalizePhone(phone);
  if (!normalized) return undefined;
  return one<Customer>("SELECT * FROM customers WHERE shop_id = ? AND phone = ? AND archived = 0", shopId, normalized);
}

export type CustomerInput = { name: string; phone?: string | null; address?: string | null; notes?: string | null; promiseDate?: string | null };

export function createCustomer(actor: Actor, input: CustomerInput) {
  const name = input.name.trim();
  assert(name, "Customer name is required");
  const phone = normalizePhone(input.phone);
  if (phone) {
    const existing = findCustomerByPhone(actor.shopId, phone);
    assert(!existing, `${existing?.name} already uses this phone number`);
  }
  const result = run(
    "INSERT INTO customers (shop_id, name, phone, address, notes, promise_date) VALUES (?, ?, ?, ?, ?, ?)",
    actor.shopId,
    name,
    phone,
    input.address?.trim() || null,
    input.notes?.trim() || null,
    input.promiseDate && isISODate(input.promiseDate) ? input.promiseDate : null,
  );
  logActivity(actor, { entity: "customer", entityId: result.id, customerId: result.id, action: "created", message: `New customer ${name}` });
  return result.id;
}

export function updateCustomer(actor: Actor, id: number, input: CustomerInput) {
  const customer = getCustomer(actor.shopId, id);
  assert(customer, "Customer not found");
  const name = input.name.trim();
  assert(name, "Customer name is required");
  const phone = normalizePhone(input.phone);
  if (phone) {
    const existing = findCustomerByPhone(actor.shopId, phone);
    assert(!existing || existing.id === id, `${existing?.name} already uses this phone number`);
  }
  const promise = input.promiseDate && isISODate(input.promiseDate) ? input.promiseDate : null;
  run(
    "UPDATE customers SET name = ?, phone = ?, address = ?, notes = ?, promise_date = ? WHERE id = ?",
    name,
    phone,
    input.address?.trim() || null,
    input.notes?.trim() || null,
    promise,
    id,
  );
  const changes: string[] = [];
  if (customer.name !== name) changes.push(`name → ${name}`);
  if ((customer.phone ?? null) !== phone) changes.push(`phone → ${phone ?? "none"}`);
  if ((customer.promise_date ?? null) !== promise) changes.push(promise ? `promised to pay by ${promise}` : "payment promise cleared");
  if ((customer.notes ?? null) !== (input.notes?.trim() || null)) changes.push("notes updated");
  if ((customer.address ?? null) !== (input.address?.trim() || null)) changes.push("address updated");
  if (changes.length) {
    logActivity(actor, { entity: "customer", entityId: id, customerId: id, action: "updated", message: `${name}: ${changes.join(", ")}` });
  }
}

export function archiveCustomer(actor: Actor, id: number) {
  assert(actor.role === "owner", "Only the owner can remove customers");
  const customer = getCustomer(actor.shopId, id);
  assert(customer, "Customer not found");
  assert(customer.balance === 0, `${customer.name} still has a balance of ${formatMoney(customer.balance)}. Settle it first.`);
  run("UPDATE customers SET archived = 1 WHERE id = ?", id);
  logActivity(actor, { entity: "customer", entityId: id, customerId: id, action: "archived", message: `${customer.name} was removed from the list` });
}

export type LedgerEntry = {
  kind: "sale" | "payment" | "refund" | "return" | "advance";
  id: number;
  date: string;
  created_at: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
  sale_id: number | null;
  method?: string | null;
};

export function customerLedger(shopId: number, customerId: number): LedgerEntry[] {
  const sales = all<{ id: number; number: string; date: string; created_at: string; total: number; items: string | null }>(
    `SELECT s.id, s.number, s.date, s.created_at, s.total,
       (SELECT GROUP_CONCAT(name || ' × ' || rtrim(rtrim(printf('%.3f', qty), '0'), '.'), ', ') FROM sale_items WHERE sale_id = s.id) AS items
     FROM sales s WHERE s.shop_id = ? AND s.customer_id = ? AND s.voided = 0`,
    shopId,
    customerId,
  );
  // Advance applied to a sale is an internal move between two payment rows; it nets to zero.
  const payments = all<{ id: number; date: string; created_at: string; amount: number; method: string; sale_id: number | null; number: string | null; note: string | null }>(
    `SELECT p.id, p.date, p.created_at, p.amount, p.method, p.sale_id, s.number, p.note
     FROM payments p LEFT JOIN sales s ON s.id = p.sale_id
     WHERE p.shop_id = ? AND p.customer_id = ? AND p.method != 'advance'`,
    shopId,
    customerId,
  );
  const returns = all<{ id: number; date: string; created_at: string; amount: number; sale_id: number; number: string; reason: string | null }>(
    `SELECT r.id, r.date, r.created_at, r.amount, r.sale_id, s.number, r.reason
     FROM returns r JOIN sales s ON s.id = r.sale_id
     WHERE r.shop_id = ? AND r.customer_id = ? AND s.voided = 0`,
    shopId,
    customerId,
  );

  const entries: Omit<LedgerEntry, "balance">[] = [
    ...sales.map((s) => ({
      kind: "sale" as const,
      id: s.id,
      date: s.date,
      created_at: s.created_at,
      description: `${s.number}${s.items ? " · " + s.items : ""}`,
      debit: s.total,
      credit: 0,
      sale_id: s.id,
    })),
    ...payments.map((p) => ({
      kind: (p.amount < 0 ? "refund" : p.sale_id ? "payment" : "advance") as LedgerEntry["kind"],
      id: p.id,
      date: p.date,
      created_at: p.created_at,
      description:
        p.amount < 0
          ? `Refund${p.number ? " for " + p.number : ""} (${PAYMENT_METHOD_LABELS[p.method as PaymentMethod] ?? p.method})`
          : `Payment${p.number ? " for " + p.number : " (advance)"} · ${PAYMENT_METHOD_LABELS[p.method as PaymentMethod] ?? p.method}${p.note ? " · " + p.note : ""}`,
      debit: p.amount < 0 ? -p.amount : 0,
      credit: p.amount > 0 ? p.amount : 0,
      sale_id: p.sale_id,
      method: p.method,
    })),
    ...returns.map((r) => ({
      kind: "return" as const,
      id: r.id,
      date: r.date,
      created_at: r.created_at,
      description: `Return from ${r.number}${r.reason ? " · " + r.reason : ""}`,
      debit: 0,
      credit: r.amount,
      sale_id: r.sale_id,
    })),
  ];

  // Same-day order: sales before the money that settles them.
  const kindOrder = { sale: 0, return: 1, payment: 2, advance: 2, refund: 3 };
  entries.sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at) || kindOrder[a.kind] - kindOrder[b.kind] || a.id - b.id);

  let balance = 0;
  return entries.map((entry) => {
    balance += entry.debit - entry.credit;
    return { ...entry, balance };
  });
}

type OpenSale = { id: number; number: string; due: number };

export function openSalesForCustomer(customerId: number): OpenSale[] {
  return all<OpenSale>(
    `SELECT s.id, s.number,
       s.total - COALESCE((SELECT SUM(amount) FROM payments WHERE sale_id = s.id), 0)
               - COALESCE((SELECT SUM(amount) FROM returns WHERE sale_id = s.id), 0) AS due
     FROM sales s WHERE s.customer_id = ? AND s.voided = 0
     ORDER BY s.date, s.id`,
    customerId,
  ).filter((s) => s.due > 0);
}

export function unappliedAdvance(customerId: number) {
  return one<{ amount: number }>("SELECT COALESCE(SUM(amount), 0) amount FROM payments WHERE customer_id = ? AND sale_id IS NULL", customerId)!.amount;
}

// Move any advance the customer has into their oldest unpaid bills, so each bill shows the right status.
export function applyAdvance(actor: Actor, customerId: number, date = todayISO()) {
  let advance = unappliedAdvance(customerId);
  if (advance <= 0) return 0;
  let applied = 0;
  for (const sale of openSalesForCustomer(customerId)) {
    if (advance <= 0) break;
    const amount = Math.min(advance, sale.due);
    const key = `adv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${sale.id}`;
    run(
      `INSERT INTO payments (shop_id, customer_id, sale_id, amount, method, date, note, group_key, source, created_by)
       VALUES (?, ?, ?, ?, 'advance', ?, 'Advance applied', ?, ?, ?)`,
      actor.shopId, customerId, sale.id, amount, date, key, actor.source ?? "manual", actor.userId,
    );
    run(
      `INSERT INTO payments (shop_id, customer_id, sale_id, amount, method, date, note, group_key, source, created_by)
       VALUES (?, ?, NULL, ?, 'advance', ?, 'Advance applied', ?, ?, ?)`,
      actor.shopId, customerId, -amount, date, key, actor.source ?? "manual", actor.userId,
    );
    advance -= amount;
    applied += amount;
  }
  return applied;
}

// A khata payment is spread over the oldest unpaid bills first; anything left becomes an advance.
export function recordCustomerPayment(
  actor: Actor,
  input: { customerId: number; amount: number; method?: PaymentMethod | string; date?: string; note?: string | null; fileId?: number | null },
) {
  const customer = getCustomer(actor.shopId, input.customerId);
  assert(customer && !customer.archived, "Customer not found");
  assert(Number.isFinite(input.amount) && input.amount > 0, "Payment amount must be more than zero");
  assertOwnFile(actor.shopId, input.fileId);
  const method = asPaymentMethod(input.method);
  const date = input.date && isISODate(input.date) ? input.date : todayISO();
  return tx(() => {
    let remaining = input.amount;
    const key = `pay-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const touched: string[] = [];
    for (const sale of openSalesForCustomer(customer.id)) {
      if (remaining <= 0) break;
      const amount = Math.min(remaining, sale.due);
      run(
        `INSERT INTO payments (shop_id, customer_id, sale_id, amount, method, date, note, group_key, source, file_id, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        actor.shopId, customer.id, sale.id, amount, method, date, input.note?.trim() || null, key, actor.source ?? "manual", input.fileId ?? null, actor.userId,
      );
      touched.push(sale.number);
      remaining -= amount;
    }
    if (remaining > 0) {
      run(
        `INSERT INTO payments (shop_id, customer_id, sale_id, amount, method, date, note, group_key, source, file_id, created_by)
         VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
        actor.shopId, customer.id, remaining, method, date, input.note?.trim() || null, key, actor.source ?? "manual", input.fileId ?? null, actor.userId,
      );
    }
    if (customer.promise_date && customer.balance - input.amount <= 0) {
      run("UPDATE customers SET promise_date = NULL WHERE id = ?", customer.id);
    }
    const newBalance = customer.balance - input.amount;
    logActivity(actor, {
      entity: "payment",
      customerId: customer.id,
      action: "received",
      message:
        `${formatMoney(input.amount)} received from ${customer.name} (${PAYMENT_METHOD_LABELS[method]})` +
        (touched.length ? ` for ${touched.join(", ")}` : "") +
        ` · ${newBalance > 0 ? "remaining " + formatMoney(newBalance) : newBalance < 0 ? "advance " + formatMoney(-newBalance) : "fully settled"}`,
    });
    return { appliedTo: touched, advance: Math.max(0, remaining), balance: newBalance };
  });
}

// The private link a customer opens to see their own khata. Made on first use so old customers get one too.
export function customerShareToken(shopId: number, customerId: number) {
  const customer = getCustomer(shopId, customerId);
  assert(customer, "Customer not found");
  if (customer.share_token) return customer.share_token;
  const token = shareToken();
  run("UPDATE customers SET share_token = ? WHERE id = ? AND shop_id = ?", token, customerId, shopId);
  return token;
}

// A new link stops the old one working, for when a link went to the wrong person.
export function resetCustomerShareToken(actor: Actor, customerId: number) {
  const customer = getCustomer(actor.shopId, customerId);
  assert(customer, "Customer not found");
  run("UPDATE customers SET share_token = ? WHERE id = ?", shareToken(), customerId);
  logActivity(actor, { entity: "customer", entityId: customerId, customerId, action: "link_reset", message: `${customer.name}'s khata link was changed; the old link no longer works` });
}

export function getCustomerByToken(token: string) {
  const row = one<{ id: number; shop_id: number }>("SELECT id, shop_id FROM customers WHERE share_token = ? AND archived = 0", token);
  return row ? getCustomer(row.shop_id, row.id) : undefined;
}

export function markReminded(actor: Actor, customerId: number, channel: string) {
  const customer = getCustomer(actor.shopId, customerId);
  assert(customer, "Customer not found");
  run("UPDATE customers SET last_reminded_at = ? WHERE id = ?", new Date().toISOString(), customerId);
  logActivity(actor, { entity: "customer", entityId: customerId, customerId, action: "reminded", message: `Reminder sent to ${customer.name} by ${channel} · ${formatMoney(customer.balance)} due` });
}
