import { all, nextNumber, one, run, tx } from "../db";
import { addDays, formatMoney, formatQty, isISODate, todayISO } from "../format";
import { assert, logActivity, shareToken, type Actor, type PaymentMethod } from "./core";
import { computeTotals, createSale, resolveCustomer, validateItems, type SaleItemInput } from "./sales";
import { assertOwnFile } from "./files";
import { getProduct, type Product } from "./products";

export type Quotation = {
  id: number;
  shop_id: number;
  number: string;
  customer_id: number | null;
  customer_name: string | null;
  customer_phone: string | null;
  date: string;
  valid_until: string | null;
  subtotal: number;
  discount: number;
  total: number;
  note: string | null;
  status: "open" | "converted" | "cancelled";
  converted_sale_id: number | null;
  converted_sale_number: string | null;
  source: string;
  file_id: number | null;
  share_token: string;
  created_at: string;
  item_summary: string | null;
};

export type QuotationItem = { id: number; product_id: number | null; name: string; qty: number; unit_price: number; discount: number; amount: number };

const SELECT = `
  SELECT q.id, q.shop_id, q.number, q.customer_id, COALESCE(c.name, q.customer_name) customer_name, c.phone customer_phone,
    q.date, q.valid_until, q.subtotal, q.discount, q.total, q.note, q.status, q.converted_sale_id, s.number converted_sale_number,
    q.source, q.file_id, q.share_token, q.created_at,
    (SELECT GROUP_CONCAT(name || ' × ' || rtrim(rtrim(printf('%.3f', qty), '0'), '.'), ', ') FROM quotation_items WHERE quotation_id = q.id) item_summary
  FROM quotations q LEFT JOIN customers c ON c.id = q.customer_id LEFT JOIN sales s ON s.id = q.converted_sale_id
`;

export function listQuotations(shopId: number, options: { status?: Quotation["status"] | "all"; search?: string } = {}) {
  const where = ["q.shop_id = ?"];
  const params: (string | number)[] = [shopId];
  if (options.status && options.status !== "all") {
    where.push("q.status = ?");
    params.push(options.status);
  }
  if (options.search?.trim()) {
    const like = `%${options.search.trim()}%`;
    where.push("(q.number LIKE ? OR c.name LIKE ? OR q.customer_name LIKE ?)");
    params.push(like, like, like);
  }
  return all<Quotation>(`${SELECT} WHERE ${where.join(" AND ")} ORDER BY q.date DESC, q.id DESC`, ...params);
}

export function getQuotation(shopId: number, id: number) {
  const quotation = one<Quotation>(`${SELECT} WHERE q.shop_id = ? AND q.id = ?`, shopId, id);
  if (!quotation) return null;
  const items = all<QuotationItem>("SELECT id, product_id, name, qty, unit_price, discount, amount FROM quotation_items WHERE quotation_id = ? ORDER BY id", id);
  return { ...quotation, items };
}

export function getQuotationByToken(token: string) {
  const row = one<{ id: number; shop_id: number }>("SELECT id, shop_id FROM quotations WHERE share_token = ?", token);
  return row ? getQuotation(row.shop_id, row.id) : null;
}

export type QuotationInput = {
  customerId?: number | null;
  newCustomer?: { name: string; phone?: string | null } | null;
  customerName?: string | null;
  date?: string;
  validUntil?: string | null;
  items: SaleItemInput[];
  discount?: number;
  note?: string | null;
  fileId?: number | null;
};

export function createQuotation(actor: Actor, input: QuotationInput) {
  validateItems(input.items);
  assertOwnFile(actor.shopId, input.fileId);
  const totals = computeTotals(input.items, input.discount);
  assert(totals.discount <= totals.subtotal, "Discount is more than the total");
  const date = input.date && isISODate(input.date) ? input.date : todayISO();
  return tx(() => {
    // A quotation to someone new keeps just their name; they become a customer only if they buy.
    const customer = input.customerId ? resolveCustomer(actor, { customerId: input.customerId }) : null;
    const newName = customer ? null : (input.newCustomer?.name?.trim() || input.customerName?.trim() || null);
    const number = nextNumber(actor.shopId, "QT");
    const result = run(
      `INSERT INTO quotations (shop_id, number, customer_id, customer_name, date, valid_until, subtotal, discount, total, note, source, file_id, share_token, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      actor.shopId, number, customer?.id ?? null, newName, date,
      input.validUntil && isISODate(input.validUntil) ? input.validUntil : addDays(date, 15),
      totals.subtotal, totals.discount, totals.total, input.note?.trim() || null, actor.source ?? "manual", input.fileId ?? null, shareToken(), actor.userId,
    );
    input.items.forEach((item, index) => {
      const product: Product | undefined = item.productId
        ? getProduct(actor.shopId, item.productId)
        : one<Product>("SELECT * FROM products WHERE shop_id = ? AND archived = 0 AND name = ? COLLATE NOCASE", actor.shopId, item.name.trim());
      run(
        "INSERT INTO quotation_items (quotation_id, product_id, name, qty, unit_price, discount, amount) VALUES (?, ?, ?, ?, ?, ?, ?)",
        result.id, product?.id ?? null, product?.name ?? item.name.trim(), item.qty, Math.round(item.unitPrice), totals.lines[index].discount, totals.lines[index].amount,
      );
    });
    const who = customer?.name ?? newName ?? "a customer";
    logActivity(actor, {
      entity: "quotation",
      entityId: result.id,
      customerId: customer?.id ?? null,
      action: "created",
      message: `Quotation ${number} for ${who}: ${input.items.map((i) => `${i.name} × ${formatQty(i.qty)}`).join(", ")} · ${formatMoney(totals.total)}`,
    });
    return { id: result.id, number, total: totals.total };
  });
}

export function convertQuotation(
  actor: Actor,
  id: number,
  input: { paid?: number; method?: PaymentMethod | string; newCustomer?: { name: string; phone?: string | null } | null } = {},
) {
  const quotation = getQuotation(actor.shopId, id);
  assert(quotation, "Quotation not found");
  assert(quotation.status === "open", quotation.status === "converted" ? "This quotation is already a sale" : "This quotation was cancelled");
  return tx(() => {
    const sale = createSale(actor, {
      customerId: quotation.customer_id,
      newCustomer: !quotation.customer_id && (input.newCustomer?.name || quotation.customer_name) ? { name: input.newCustomer?.name || quotation.customer_name!, phone: input.newCustomer?.phone } : null,
      items: quotation.items.map((item) => ({ productId: item.product_id, name: item.name, qty: item.qty, unitPrice: item.unit_price, discount: item.discount })),
      discount: quotation.discount,
      paid: input.paid ?? 0,
      method: input.method,
      note: `From quotation ${quotation.number}`,
      quotationId: quotation.id,
    });
    run("UPDATE quotations SET status = 'converted', converted_sale_id = ? WHERE id = ?", sale.id, id);
    logActivity(actor, {
      entity: "quotation",
      entityId: id,
      customerId: quotation.customer_id,
      action: "converted",
      message: `Quotation ${quotation.number} accepted → sale ${sale.number}`,
    });
    return sale;
  });
}

export function cancelQuotation(actor: Actor, id: number) {
  assert(actor.role === "owner", "Only the owner can cancel a quotation");
  const quotation = getQuotation(actor.shopId, id);
  assert(quotation, "Quotation not found");
  assert(quotation.status === "open", "Only open quotations can be cancelled");
  run("UPDATE quotations SET status = 'cancelled' WHERE id = ?", id);
  logActivity(actor, { entity: "quotation", entityId: id, customerId: quotation.customer_id, action: "cancelled", message: `Quotation ${quotation.number} cancelled` });
}
