import { all, one, run } from "../db";
import { formatMoney, isISODate, todayISO } from "../format";
import { assert, logActivity, type Actor } from "./core";

export type CashClosing = {
  id: number;
  date: string;
  opening: number;
  expected: number;
  counted: number;
  taken_out: number;
  note: string | null;
  created_by: number | null;
  user_name: string | null;
  created_at: string;
};

const DIGITAL = ["esewa", "khalti", "fonepay"] as const;

// Everything the galla page shows for one business day. Money is paisa.
export function cashDay(shopId: number, date = todayISO(), options: { opening?: number } = {}) {
  const previous = one<CashClosing>("SELECT * FROM cash_closings WHERE shop_id = ? AND date < ? ORDER BY date DESC LIMIT 1", shopId, date);
  const closing = one<CashClosing>(
    "SELECT c.*, u.name user_name FROM cash_closings c LEFT JOIN users u ON u.id = c.created_by WHERE c.shop_id = ? AND c.date = ?",
    shopId,
    date,
  );
  // Yesterday's count minus what was taken home or to the bank. The first day has no count, so the owner types it.
  const carried = previous ? previous.counted - previous.taken_out : null;
  const opening = closing?.opening ?? options.opening ?? carried ?? 0;

  const byMethod = all<{ method: string; amount: number }>(
    "SELECT method, SUM(amount) amount FROM payments WHERE shop_id = ? AND method != 'advance' AND date = ? GROUP BY method",
    shopId,
    date,
  );
  const received = (method: string) => byMethod.find((m) => m.method === method)?.amount ?? 0;
  const cashIn = received("cash");
  const digitalIn = DIGITAL.reduce((sum, m) => sum + received(m), 0);
  const bankIn = received("bank") + received("cheque");

  const expensesCash = one<{ v: number }>("SELECT COALESCE(SUM(amount), 0) v FROM expenses WHERE shop_id = ? AND date = ? AND method = 'cash'", shopId, date)!.v;
  const expensesOther = one<{ v: number }>("SELECT COALESCE(SUM(amount), 0) v FROM expenses WHERE shop_id = ? AND date = ? AND method != 'cash'", shopId, date)!.v;
  const suppliersCash = one<{ v: number }>("SELECT COALESCE(SUM(amount), 0) v FROM supplier_payments WHERE shop_id = ? AND date = ? AND method = 'cash'", shopId, date)!.v;
  const suppliersOther = one<{ v: number }>("SELECT COALESCE(SUM(amount), 0) v FROM supplier_payments WHERE shop_id = ? AND date = ? AND method != 'cash'", shopId, date)!.v;

  const sales = one<{ count: number; total: number }>(
    "SELECT COUNT(*) count, COALESCE(SUM(total), 0) total FROM sales WHERE shop_id = ? AND voided = 0 AND kind = 'sale' AND date = ?",
    shopId,
    date,
  )!;
  // Udhaaro given today: what today's bills still owed at the end of the day they were made.
  const udhaaroGiven = one<{ v: number }>(
    `SELECT COALESCE(SUM(due), 0) v FROM (
       SELECT s.total - COALESCE((SELECT SUM(amount) FROM payments p WHERE p.sale_id = s.id AND p.date <= s.date), 0) due
       FROM sales s WHERE s.shop_id = ? AND s.voided = 0 AND s.kind = 'sale' AND s.customer_id IS NOT NULL AND s.date = ?)`,
    shopId,
    date,
  )!.v;

  const expected = opening + cashIn - expensesCash - suppliersCash;
  return {
    date,
    opening,
    openingKnown: !!closing || carried !== null || options.opening !== undefined,
    cashIn,
    digitalIn,
    bankIn,
    byMethod,
    expensesCash,
    expensesOther,
    suppliersCash,
    suppliersOther,
    expected,
    salesCount: sales.count,
    salesTotal: sales.total,
    udhaaroGiven: Math.max(0, udhaaroGiven),
    closing: closing ?? null,
  };
}

export function closeCashDay(actor: Actor, input: { date?: string; counted: number; takenOut?: number; opening?: number | null; note?: string | null }) {
  const date = input.date && isISODate(input.date) ? input.date : todayISO();
  assert(date <= todayISO(), "You can't close a day that hasn't happened yet");
  assert(Number.isFinite(input.counted) && input.counted >= 0, "Counted cash must be zero or more");
  const takenOut = Math.round(input.takenOut ?? 0);
  assert(Number.isFinite(takenOut) && takenOut >= 0, "Cash taken out can't be negative");
  assert(takenOut <= input.counted, "You can't take out more cash than you counted");
  assert(input.opening === undefined || input.opening === null || (Number.isFinite(input.opening) && input.opening >= 0), "Starting cash can't be negative");
  const day = cashDay(actor.shopId, date, { opening: input.opening ?? undefined });
  const counted = Math.round(input.counted);
  run(
    `INSERT INTO cash_closings (shop_id, date, opening, expected, counted, taken_out, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(shop_id, date) DO UPDATE SET opening = excluded.opening, expected = excluded.expected, counted = excluded.counted,
       taken_out = excluded.taken_out, note = excluded.note, created_by = excluded.created_by, created_at = datetime('now')`,
    actor.shopId, date, day.opening, day.expected, counted, takenOut, input.note?.trim() || null, actor.userId,
  );
  const difference = counted - day.expected;
  logActivity(actor, {
    entity: "cash",
    action: day.closing ? "recounted" : "closed",
    message:
      `Galla closed for ${date}: counted ${formatMoney(counted)}, expected ${formatMoney(day.expected)}` +
      (difference === 0 ? " · matches" : difference > 0 ? ` · ${formatMoney(difference)} extra` : ` · ${formatMoney(-difference)} short`) +
      (takenOut ? ` · ${formatMoney(takenOut)} taken out` : ""),
  });
  return { expected: day.expected, difference };
}

export function listClosings(shopId: number, limit = 30) {
  return all<CashClosing>(
    "SELECT c.*, u.name user_name FROM cash_closings c LEFT JOIN users u ON u.id = c.created_by WHERE c.shop_id = ? ORDER BY c.date DESC LIMIT ?",
    shopId,
    limit,
  );
}
