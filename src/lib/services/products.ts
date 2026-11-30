import { all, nextNumber, one, run, tx } from "../db";
import { addDays, formatMoney, formatQty, isISODate, todayISO } from "../format";
import { assertOwnFile } from "./files";
import { assert, logActivity, type Actor } from "./core";

export type Product = {
  id: number;
  shop_id: number;
  name: string;
  aliases: string;
  unit: string;
  pack_unit: string | null;
  pack_size: number | null;
  sell_price: number;
  cost_price: number;
  stock: number;
  low_stock_at: number | null;
  archived: number;
  created_at: string;
};

export type ProductWithStats = Product & { sold_qty_30d: number; is_low: number; threshold: number };

export function listProducts(shopId: number, options: { search?: string; filter?: "all" | "low" } = {}) {
  const shop = one<{ low_stock_default: number }>("SELECT low_stock_default FROM shops WHERE id = ?", shopId);
  const fallback = shop?.low_stock_default ?? 5;
  const where = ["p.shop_id = ?", "p.archived = 0"];
  const params: (string | number)[] = [fallback, fallback, addDays(todayISO(), -29), shopId];
  if (options.search?.trim()) {
    where.push("(p.name LIKE ? OR p.aliases LIKE ?)");
    const like = `%${options.search.trim()}%`;
    params.push(like, like);
  }
  const rows = all<ProductWithStats>(
    `SELECT p.*,
       COALESCE(p.low_stock_at, ?) AS threshold,
       CASE WHEN p.stock <= COALESCE(p.low_stock_at, ?) THEN 1 ELSE 0 END AS is_low,
       COALESCE((SELECT SUM((si.qty - si.returned_qty) * si.unit_factor) FROM sale_items si JOIN sales s ON s.id = si.sale_id
                 WHERE si.product_id = p.id AND s.voided = 0 AND s.date >= ?), 0) AS sold_qty_30d
     FROM products p WHERE ${where.join(" AND ")}
     ORDER BY p.name COLLATE NOCASE`,
    ...params,
  );
  return options.filter === "low" ? rows.filter((p) => p.is_low) : rows;
}

export function getProduct(shopId: number, id: number) {
  return one<Product>("SELECT * FROM products WHERE shop_id = ? AND id = ?", shopId, id);
}

export type ProductInput = {
  name: string;
  aliases?: string;
  unit?: string;
  sellPrice: number;
  costPrice?: number;
  stock?: number;
  lowStockAt?: number | null;
  // "carton" of 12: sold or bought by the pack, stock is kept in the base unit.
  packUnit?: string | null;
  packSize?: number | null;
};

function packFields(input: Pick<ProductInput, "packUnit" | "packSize">, current?: Product) {
  if (input.packUnit === undefined && input.packSize === undefined) return { packUnit: current?.pack_unit ?? null, packSize: current?.pack_size ?? null };
  const packUnit = input.packUnit?.trim() || null;
  if (!packUnit) return { packUnit: null, packSize: null };
  assert(Number.isFinite(input.packSize) && (input.packSize ?? 0) > 1, `How many pieces are in one ${packUnit}? Enter a number more than 1.`);
  return { packUnit, packSize: input.packSize! };
}

function validateProductNumbers(input: { sellPrice: number; costPrice?: number; stock?: number; lowStockAt?: number | null }) {
  assert(Number.isFinite(input.sellPrice) && input.sellPrice >= 0, "Selling price must be zero or more");
  assert(input.costPrice === undefined || (Number.isFinite(input.costPrice) && input.costPrice >= 0), "Cost price must be zero or more");
  assert(input.stock === undefined || Number.isFinite(input.stock), "Stock must be a number");
  assert(input.lowStockAt === undefined || input.lowStockAt === null || (Number.isFinite(input.lowStockAt) && input.lowStockAt >= 0), "Low stock alert must be zero or more");
}

export function createProduct(actor: Actor, input: ProductInput) {
  const name = input.name.trim();
  assert(name, "Product name is required");
  validateProductNumbers(input);
  const duplicate = one<Product>("SELECT * FROM products WHERE shop_id = ? AND archived = 0 AND name = ? COLLATE NOCASE", actor.shopId, name);
  assert(!duplicate, `"${name}" already exists in your products`);
  const pack = packFields(input);
  const result = run(
    "INSERT INTO products (shop_id, name, aliases, unit, sell_price, cost_price, stock, low_stock_at, pack_unit, pack_size) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    actor.shopId,
    name,
    input.aliases?.trim() ?? "",
    input.unit?.trim() || "pcs",
    input.sellPrice,
    actor.role === "owner" ? (input.costPrice ?? 0) : 0,
    input.stock ?? 0,
    input.lowStockAt ?? null,
    pack.packUnit,
    pack.packSize,
  );
  logActivity(actor, {
    entity: "product",
    entityId: result.id,
    action: "created",
    message: `New product ${name} at ${formatMoney(input.sellPrice)}${input.stock ? ` · ${formatQty(input.stock)} in stock` : ""}`,
  });
  return result.id;
}

export function updateProduct(actor: Actor, id: number, input: ProductInput) {
  const product = getProduct(actor.shopId, id);
  assert(product, "Product not found");
  const name = input.name.trim();
  assert(name, "Product name is required");
  validateProductNumbers(input);
  assert(
    !one("SELECT id FROM products WHERE shop_id = ? AND archived = 0 AND name = ? COLLATE NOCASE AND id != ?", actor.shopId, name, id),
    `"${name}" already exists in your products`,
  );
  // Undefined stock means "unchanged", so sales made while the form was open aren't wiped out.
  const stock = input.stock ?? product.stock;
  const pack = packFields(input, product);
  run(
    "UPDATE products SET name = ?, aliases = ?, unit = ?, sell_price = ?, cost_price = ?, stock = ?, low_stock_at = ?, pack_unit = ?, pack_size = ? WHERE id = ?",
    name,
    input.aliases?.trim() ?? product.aliases,
    input.unit?.trim() || product.unit,
    input.sellPrice,
    actor.role === "owner" ? (input.costPrice ?? product.cost_price) : product.cost_price,
    stock,
    input.lowStockAt === undefined ? product.low_stock_at : input.lowStockAt,
    pack.packUnit,
    pack.packSize,
    id,
  );
  const changes: string[] = [];
  if (product.sell_price !== input.sellPrice) changes.push(`price ${formatMoney(product.sell_price)} → ${formatMoney(input.sellPrice)}`);
  if (product.stock !== stock) changes.push(`stock ${formatQty(product.stock)} → ${formatQty(stock)}`);
  if (product.name !== name) changes.push(`renamed from ${product.name}`);
  logActivity(actor, { entity: "product", entityId: id, action: "updated", message: `${name} updated${changes.length ? ": " + changes.join(", ") : ""}` });
}

export function archiveProduct(actor: Actor, id: number) {
  assert(actor.role === "owner", "Only the owner can remove products");
  const product = getProduct(actor.shopId, id);
  assert(product, "Product not found");
  run("UPDATE products SET archived = 1 WHERE id = ?", id);
  logActivity(actor, { entity: "product", entityId: id, action: "archived", message: `${product.name} was removed from products` });
}

export function changeStock(productId: number, delta: number) {
  run("UPDATE products SET stock = stock + ? WHERE id = ?", delta, productId);
}

export function productHistory(shopId: number, productId: number) {
  return all<{ kind: string; date: string; ref: string; qty: number; amount: number; party: string | null; ref_id: number }>(
    `SELECT 'sale' kind, s.date, s.number ref, -(si.qty * si.unit_factor) qty, si.amount, c.name party, s.id ref_id
       FROM sale_items si JOIN sales s ON s.id = si.sale_id LEFT JOIN customers c ON c.id = s.customer_id
       WHERE si.product_id = ? AND s.shop_id = ? AND s.voided = 0
     UNION ALL
     SELECT 'purchase', p.date, p.number, pi.qty * pi.unit_factor, pi.amount, su.name, p.id
       FROM purchase_items pi JOIN purchases p ON p.id = pi.purchase_id LEFT JOIN suppliers su ON su.id = p.supplier_id
       WHERE pi.product_id = ? AND p.shop_id = ?
     UNION ALL
     SELECT 'return', r.date, s.number, ri.qty * si.unit_factor, ri.amount, c.name, s.id
       FROM return_items ri JOIN returns r ON r.id = ri.return_id JOIN sale_items si ON si.id = ri.sale_item_id
       JOIN sales s ON s.id = r.sale_id LEFT JOIN customers c ON c.id = r.customer_id
       WHERE si.product_id = ? AND r.shop_id = ?
     ORDER BY date DESC LIMIT 100`,
    productId, shopId, productId, shopId, productId, shopId,
  );
}
