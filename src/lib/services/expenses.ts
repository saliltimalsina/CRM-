import { all, one, run } from "../db";
import { formatMoney, isISODate, todayISO } from "../format";
import { asPaymentMethod, assert, EXPENSE_CATEGORIES, logActivity, type Actor } from "./core";
import { assertOwnFile } from "./files";

export type Expense = {
  id: number;
  category: string;
  amount: number;
  date: string;
  note: string | null;
  method: string;
  source: string;
  file_id: number | null;
  created_at: string;
};

export function normalizeCategory(raw: string | null | undefined) {
  const value = (raw ?? "").trim();
  if (!value) return "Other";
  const match = EXPENSE_CATEGORIES.find((c) => c.toLowerCase() === value.toLowerCase());
  return match ?? value.slice(0, 40);
}

export function createExpense(
  actor: Actor,
  input: { category: string; amount: number; date?: string; note?: string | null; method?: string; fileId?: number | null },
) {
  assert(Number.isFinite(input.amount) && input.amount > 0, "Amount must be more than zero");
  assertOwnFile(actor.shopId, input.fileId);
  const category = normalizeCategory(input.category);
  const date = input.date && isISODate(input.date) ? input.date : todayISO();
  const result = run(
    "INSERT INTO expenses (shop_id, category, amount, date, note, method, source, file_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    actor.shopId, category, input.amount, date, input.note?.trim() || null, asPaymentMethod(input.method), actor.source ?? "manual", input.fileId ?? null, actor.userId,
  );
  logActivity(actor, {
    entity: "expense",
    entityId: result.id,
    action: "created",
    message: `Expense: ${category} ${formatMoney(input.amount)}${input.note?.trim() ? " · " + input.note.trim() : ""}`,
  });
  return result.id;
}

export function deleteExpense(actor: Actor, id: number) {
  assert(actor.role === "owner", "Only the owner can delete expenses");
  const expense = one<Expense>("SELECT * FROM expenses WHERE id = ? AND shop_id = ?", id, actor.shopId);
  assert(expense, "Expense not found");
  run("DELETE FROM expenses WHERE id = ?", id);
  logActivity(actor, { entity: "expense", entityId: id, action: "deleted", message: `Expense deleted: ${expense.category} ${formatMoney(expense.amount)} (${expense.date})` });
}

export function listExpenses(shopId: number, options: { from?: string; to?: string; category?: string } = {}) {
  const where = ["shop_id = ?"];
  const params: (string | number)[] = [shopId];
  if (options.from) {
    where.push("date >= ?");
    params.push(options.from);
  }
  if (options.to) {
    where.push("date <= ?");
    params.push(options.to);
  }
  if (options.category) {
    where.push("category = ?");
    params.push(options.category);
  }
  return all<Expense>(`SELECT * FROM expenses WHERE ${where.join(" AND ")} ORDER BY date DESC, id DESC`, ...params);
}

export function expenseCategoriesUsed(shopId: number) {
  const used = all<{ category: string }>("SELECT DISTINCT category FROM expenses WHERE shop_id = ? ORDER BY category", shopId).map((r) => r.category);
  return Array.from(new Set([...EXPENSE_CATEGORIES, ...used]));
}

export function todayExpenseTotal(shopId: number) {
  return one<{ total: number }>("SELECT COALESCE(SUM(amount), 0) total FROM expenses WHERE shop_id = ? AND date = ?", shopId, todayISO())!.total;
}
