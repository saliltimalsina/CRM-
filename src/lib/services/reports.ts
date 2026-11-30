import { all, one } from "../db";
import { addDays, bsMonthRange, fiscalYearRange, todayISO } from "../format";
import { listCustomers } from "./customers";
import { listProducts } from "./products";

export const PERIODS = ["today", "yesterday", "week", "month", "bs_month", "bs_last_month", "fiscal_year", "year", "all"] as const;
export type Period = (typeof PERIODS)[number];

export const PERIOD_LABELS: Record<Period, string> = {
  today: "Today",
  yesterday: "Yesterday",
  week: "Last 7 days",
  month: "Last 30 days",
  bs_month: "This month (BS)",
  bs_last_month: "Last month (BS)",
  fiscal_year: "This fiscal year",
  year: "Last 365 days",
  all: "All time",
};

// "Mangsir 2083" or "FY 2083/84" for the BS periods; the fixed label otherwise.
export function periodLabel(period: Period, today = todayISO()) {
  if (period === "bs_month") return bsMonthRange(today).label;
  if (period === "bs_last_month") return bsMonthRange(today, -1).label;
  if (period === "fiscal_year") return fiscalYearRange(today).label;
  return PERIOD_LABELS[period];
}

export function periodRange(period: Period, today = todayISO()): { from: string; to: string } {
  switch (period) {
    case "today":
      return { from: today, to: today };
    case "yesterday": {
      const y = addDays(today, -1);
      return { from: y, to: y };
    }
    case "week":
      return { from: addDays(today, -6), to: today };
    case "month":
      return { from: addDays(today, -29), to: today };
    case "year":
      return { from: addDays(today, -364), to: today };
    case "bs_month":
      return { from: bsMonthRange(today).from, to: today };
    case "bs_last_month": {
      const { from, to } = bsMonthRange(today, -1);
      return { from, to };
    }
    case "fiscal_year":
      return { from: fiscalYearRange(today).from, to: today };
    default:
      return { from: "0000-01-01", to: "9999-12-31" };
  }
}

export function asPeriod(value: unknown): Period {
  return PERIODS.includes(value as Period) ? (value as Period) : "today";
}

export function summary(shopId: number, period: Period) {
  const { from, to } = periodRange(period);
  const sales = one<{ count: number; total: number; discount: number }>(
    "SELECT COUNT(*) count, COALESCE(SUM(total), 0) total, COALESCE(SUM(discount), 0) discount FROM sales WHERE shop_id = ? AND voided = 0 AND kind = 'sale' AND date BETWEEN ? AND ?",
    shopId, from, to,
  )!;
  // Money that actually came in (or went back as refunds) during the period, whatever bill it belongs to.
  const received = one<{ total: number }>(
    "SELECT COALESCE(SUM(amount), 0) total FROM payments WHERE shop_id = ? AND method != 'advance' AND date BETWEEN ? AND ?",
    shopId, from, to,
  )!.total;
  const returns = one<{ total: number }>(
    "SELECT COALESCE(SUM(r.amount), 0) total FROM returns r JOIN sales s ON s.id = r.sale_id WHERE r.shop_id = ? AND s.voided = 0 AND r.date BETWEEN ? AND ?",
    shopId, from, to,
  )!.total;
  const expenses = one<{ total: number }>("SELECT COALESCE(SUM(amount), 0) total FROM expenses WHERE shop_id = ? AND date BETWEEN ? AND ?", shopId, from, to)!.total;
  const cost = one<{ total: number }>(
    `SELECT COALESCE(SUM(si.cost_price * (si.qty - si.returned_qty)), 0) total
     FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE s.shop_id = ? AND s.voided = 0 AND s.kind = 'sale' AND s.date BETWEEN ? AND ?`,
    shopId, from, to,
  )!.total;
  const newCredit = one<{ total: number }>(
    `SELECT COALESCE(SUM(due), 0) total FROM (
       SELECT s.total - COALESCE((SELECT SUM(amount) FROM payments p WHERE p.sale_id = s.id AND p.amount > 0 AND p.date <= s.date), 0) due
       FROM sales s WHERE s.shop_id = ? AND s.voided = 0 AND s.kind = 'sale' AND s.customer_id IS NOT NULL AND s.date BETWEEN ? AND ?)`,
    shopId, from, to,
  )!.total;
  const netSales = sales.total - returns;
  return {
    from,
    to,
    saleCount: sales.count,
    salesTotal: sales.total,
    discounts: sales.discount,
    returns,
    netSales,
    received,
    expenses,
    newCredit: Math.max(0, newCredit),
    grossProfit: netSales - cost,
    profit: netSales - cost - expenses,
  };
}

export function totalOutstanding(shopId: number) {
  const customers = listCustomers(shopId, { filter: "owing" });
  return { total: customers.reduce((sum, c) => sum + c.balance, 0), count: customers.length };
}

export function duesList(shopId: number) {
  const today = todayISO();
  return listCustomers(shopId, { filter: "owing", sort: "balance" }).map((c) => ({
    ...c,
    overdue: !!c.promise_date && c.promise_date < today,
  }));
}

export function dailySeries(shopId: number, days = 14) {
  const today = todayISO();
  const from = addDays(today, -(days - 1));
  const sales = all<{ date: string; total: number }>(
    "SELECT date, SUM(total) total FROM sales WHERE shop_id = ? AND voided = 0 AND kind = 'sale' AND date BETWEEN ? AND ? GROUP BY date",
    shopId, from, today,
  );
  const received = all<{ date: string; total: number }>(
    "SELECT date, SUM(amount) total FROM payments WHERE shop_id = ? AND method != 'advance' AND date BETWEEN ? AND ? GROUP BY date",
    shopId, from, today,
  );
  const salesBy = new Map(sales.map((r) => [r.date, r.total]));
  const receivedBy = new Map(received.map((r) => [r.date, r.total]));
  return Array.from({ length: days }, (_, index) => {
    const date = addDays(from, index);
    return { date, sales: salesBy.get(date) ?? 0, received: receivedBy.get(date) ?? 0 };
  });
}

export function topProducts(shopId: number, period: Period, limit = 5) {
  const { from, to } = periodRange(period);
  return all<{ name: string; product_id: number | null; qty: number; amount: number; profit: number }>(
    // Each line carries its share of the bill discount, so these match the sales summary.
    `SELECT si.name, si.product_id, SUM((si.qty - si.returned_qty) * si.unit_factor) qty,
       SUM((si.amount - si.amount * si.returned_qty / si.qty) * (CASE WHEN s.subtotal > 0 THEN 1.0 - s.discount * 1.0 / s.subtotal ELSE 1 END)) amount,
       SUM(((si.amount * 1.0 / si.qty) * (CASE WHEN s.subtotal > 0 THEN 1.0 - s.discount * 1.0 / s.subtotal ELSE 1 END) - si.cost_price) * (si.qty - si.returned_qty)) profit
     FROM sale_items si JOIN sales s ON s.id = si.sale_id
     WHERE s.shop_id = ? AND s.voided = 0 AND s.kind = 'sale' AND s.date BETWEEN ? AND ?
     GROUP BY COALESCE(si.product_id, si.name) HAVING qty > 0 ORDER BY amount DESC LIMIT ?`,
    shopId, from, to, limit,
  );
}

export function topCustomers(shopId: number, period: Period, limit = 5) {
  const { from, to } = periodRange(period);
  return all<{ id: number; name: string; amount: number; count: number }>(
    `SELECT c.id, c.name, SUM(s.total) amount, COUNT(*) count
     FROM sales s JOIN customers c ON c.id = s.customer_id
     WHERE s.shop_id = ? AND s.voided = 0 AND s.kind = 'sale' AND s.date BETWEEN ? AND ?
     GROUP BY c.id ORDER BY amount DESC LIMIT ?`,
    shopId, from, to, limit,
  );
}

export function expensesByCategory(shopId: number, period: Period) {
  const { from, to } = periodRange(period);
  return all<{ category: string; amount: number; count: number }>(
    "SELECT category, SUM(amount) amount, COUNT(*) count FROM expenses WHERE shop_id = ? AND date BETWEEN ? AND ? GROUP BY category ORDER BY amount DESC",
    shopId, from, to,
  );
}

export function paymentsByMethod(shopId: number, period: Period) {
  const { from, to } = periodRange(period);
  return all<{ method: string; amount: number }>(
    "SELECT method, SUM(amount) amount FROM payments WHERE shop_id = ? AND method != 'advance' AND date BETWEEN ? AND ? GROUP BY method ORDER BY amount DESC",
    shopId, from, to,
  );
}

export function lowStock(shopId: number) {
  return listProducts(shopId, { filter: "low" });
}

export type ActivityRow = {
  id: number;
  source: string;
  entity: string;
  entity_id: number | null;
  customer_id: number | null;
  action: string;
  message: string;
  created_at: string;
  user_name: string | null;
};

export function activityFeed(shopId: number, options: { customerId?: number; limit?: number; before?: number } = {}) {
  const where = ["a.shop_id = ?"];
  const params: (number | string)[] = [shopId];
  if (options.customerId) {
    where.push("a.customer_id = ?");
    params.push(options.customerId);
  }
  if (options.before) {
    where.push("a.id < ?");
    params.push(options.before);
  }
  return all<ActivityRow>(
    `SELECT a.*, u.name user_name FROM activity a LEFT JOIN users u ON u.id = a.user_id
     WHERE ${where.join(" AND ")} ORDER BY a.id DESC LIMIT ?`,
    ...params,
    options.limit ?? 50,
  );
}

export function globalSearch(shopId: number, query: string) {
  const like = `%${query.trim()}%`;
  if (!query.trim()) return { customers: [], products: [], sales: [] };
  return {
    customers: all<{ id: number; name: string; phone: string | null }>(
      "SELECT id, name, phone FROM customers WHERE shop_id = ? AND archived = 0 AND (name LIKE ? OR phone LIKE ?) ORDER BY name LIMIT 6",
      shopId, like, like,
    ),
    products: all<{ id: number; name: string; stock: number; sell_price: number }>(
      "SELECT id, name, stock, sell_price FROM products WHERE shop_id = ? AND archived = 0 AND (name LIKE ? OR aliases LIKE ?) ORDER BY name LIMIT 6",
      shopId, like, like,
    ),
    sales: all<{ id: number; number: string; total: number; date: string; customer_name: string | null }>(
      `SELECT s.id, s.number, s.total, s.date, c.name customer_name FROM sales s LEFT JOIN customers c ON c.id = s.customer_id
       WHERE s.shop_id = ? AND (s.number LIKE ? OR c.name LIKE ?) ORDER BY s.id DESC LIMIT 6`,
      shopId, like, like,
    ),
  };
}
