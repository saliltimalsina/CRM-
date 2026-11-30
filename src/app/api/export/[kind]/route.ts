import { formatQty, toRupees } from "@/lib/format";
import { listCustomers } from "@/lib/services/customers";
import { listExpenses } from "@/lib/services/expenses";
import { listProducts } from "@/lib/services/products";
import { listSales } from "@/lib/services/sales";
import { currentUser } from "@/lib/session";

function csv(rows: (string | number | null | undefined)[][]) {
  // A leading =,+,-,@ would run as a formula in Excel; prefix it so data stays data.
  const cell = (value: string | number | null | undefined) => {
    let text = value === null || value === undefined ? "" : String(value);
    if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = "'" + text;
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

export async function GET(request: Request, context: RouteContext<"/api/export/[kind]">) {
  const user = await currentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { kind } = await context.params;
  const params = new URL(request.url).searchParams;
  const from = params.get("from") ?? undefined;
  const to = params.get("to") ?? undefined;
  let rows: (string | number | null)[][];
  if (kind === "sales") {
    rows = [["Bill", "Date", "Customer", "Phone", "Items", "Subtotal", "Discount", "Total", "Paid", "Returned", "Remaining", "Status", "Source"]];
    for (const s of listSales(user.shopId, { from, to, limit: 100000 })) {
      rows.push([s.number, s.date, s.customer_name ?? "Walk-in", s.customer_phone, s.item_summary, toRupees(s.subtotal), toRupees(s.discount), toRupees(s.total), toRupees(s.paid), toRupees(s.returned), toRupees(Math.max(0, s.due)), s.status, s.source]);
    }
  } else if (kind === "customers") {
    rows = [["Name", "Phone", "Address", "Total bought", "Total paid", "Returns", "Balance", "Promised by", "Notes"]];
    for (const c of listCustomers(user.shopId)) {
      rows.push([c.name, c.phone, c.address, toRupees(c.total_sales), toRupees(c.total_paid), toRupees(c.total_returns), toRupees(c.balance), c.promise_date, c.notes]);
    }
  } else if (kind === "products") {
    const owner = user.role === "owner";
    rows = [["Name", "Unit", "Selling price", ...(owner ? ["Cost price"] : []), "Stock", "Low stock at", "Sold (30 days)"]];
    for (const p of listProducts(user.shopId)) {
      rows.push([p.name, p.unit, toRupees(p.sell_price), ...(owner ? [toRupees(p.cost_price)] : []), formatQty(p.stock), p.threshold, formatQty(p.sold_qty_30d)]);
    }
  } else if (kind === "expenses") {
    rows = [["Date", "Category", "Amount", "Method", "Note"]];
    for (const e of listExpenses(user.shopId, { from, to })) rows.push([e.date, e.category, toRupees(e.amount), e.method, e.note]);
  } else {
    return new Response("Not found", { status: 404 });
  }
  return new Response(csv(rows), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${kind}-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
