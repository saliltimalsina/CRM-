import type { DatabaseSync as DatabaseSyncType, SQLInputValue } from "node:sqlite";

// Loaded at runtime: Turbopack's dev bundler can't resolve the node:sqlite builtin as an import.
const { DatabaseSync } = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
type DatabaseSync = DatabaseSyncType;
import fs from "node:fs";
import path from "node:path";

// Money is stored as integer paisa (Rs 1 = 100) so sums never drift.
const SCHEMA = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS shops (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  pan_vat_no TEXT,
  payment_qr_file_id INTEGER,
  bill_footer TEXT,
  low_stock_default INTEGER NOT NULL DEFAULT 5,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','staff')),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  notes TEXT,
  promise_date TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_customers_shop ON customers(shop_id);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  name TEXT NOT NULL,
  aliases TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT 'pcs',
  sell_price INTEGER NOT NULL DEFAULT 0,
  cost_price INTEGER NOT NULL DEFAULT 0,
  stock REAL NOT NULL DEFAULT 0,
  low_stock_at REAL,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_products_shop ON products(shop_id);

CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  disk_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  number TEXT NOT NULL,
  customer_id INTEGER REFERENCES customers(id),
  date TEXT NOT NULL,
  subtotal INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  note TEXT,
  due_date TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  file_id INTEGER REFERENCES files(id),
  quotation_id INTEGER,
  share_token TEXT NOT NULL,
  voided INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sales_shop_date ON sales(shop_id, date);
CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id);

CREATE TABLE IF NOT EXISTS sale_items (
  id INTEGER PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id),
  name TEXT NOT NULL,
  qty REAL NOT NULL,
  unit_price INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  cost_price INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL,
  returned_qty REAL NOT NULL DEFAULT 0
);

-- A payment with sale_id NULL is an advance or a refund-free credit on the khata.
-- Negative amounts are refunds paid back to the customer.
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  customer_id INTEGER REFERENCES customers(id),
  sale_id INTEGER REFERENCES sales(id),
  amount INTEGER NOT NULL,
  method TEXT NOT NULL DEFAULT 'cash',
  date TEXT NOT NULL,
  note TEXT,
  group_key TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  file_id INTEGER REFERENCES files(id),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_payments_customer ON payments(customer_id);
CREATE INDEX IF NOT EXISTS idx_payments_sale ON payments(sale_id);

CREATE TABLE IF NOT EXISTS returns (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  sale_id INTEGER NOT NULL REFERENCES sales(id),
  customer_id INTEGER REFERENCES customers(id),
  amount INTEGER NOT NULL,
  date TEXT NOT NULL,
  reason TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS return_items (
  id INTEGER PRIMARY KEY,
  return_id INTEGER NOT NULL REFERENCES returns(id) ON DELETE CASCADE,
  sale_item_id INTEGER NOT NULL REFERENCES sale_items(id),
  qty REAL NOT NULL,
  amount INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS quotations (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  number TEXT NOT NULL,
  customer_id INTEGER REFERENCES customers(id),
  customer_name TEXT,
  date TEXT NOT NULL,
  valid_until TEXT,
  subtotal INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','converted','cancelled')),
  converted_sale_id INTEGER REFERENCES sales(id),
  source TEXT NOT NULL DEFAULT 'manual',
  file_id INTEGER REFERENCES files(id),
  share_token TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS quotation_items (
  id INTEGER PRIMARY KEY,
  quotation_id INTEGER NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id),
  name TEXT NOT NULL,
  qty REAL NOT NULL,
  unit_price INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  number TEXT NOT NULL,
  supplier_id INTEGER REFERENCES suppliers(id),
  date TEXT NOT NULL,
  total INTEGER NOT NULL,
  paid INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  file_id INTEGER REFERENCES files(id),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id INTEGER PRIMARY KEY,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id),
  name TEXT NOT NULL,
  qty REAL NOT NULL,
  unit_cost INTEGER NOT NULL,
  amount INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  category TEXT NOT NULL,
  amount INTEGER NOT NULL,
  date TEXT NOT NULL,
  note TEXT,
  method TEXT NOT NULL DEFAULT 'cash',
  source TEXT NOT NULL DEFAULT 'manual',
  file_id INTEGER REFERENCES files(id),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expenses_shop_date ON expenses(shop_id, date);

CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  user_id INTEGER REFERENCES users(id),
  source TEXT NOT NULL DEFAULT 'manual',
  entity TEXT NOT NULL,
  entity_id INTEGER,
  customer_id INTEGER,
  action TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_activity_shop ON activity(shop_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_activity_customer ON activity(customer_id);

CREATE TABLE IF NOT EXISTS supplier_payments (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  supplier_id INTEGER REFERENCES suppliers(id),
  purchase_id INTEGER REFERENCES purchases(id),
  amount INTEGER NOT NULL,
  method TEXT NOT NULL DEFAULT 'cash',
  date TEXT NOT NULL,
  note TEXT,
  group_key TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  file_id INTEGER REFERENCES files(id),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_supplier_payments_supplier ON supplier_payments(supplier_id);
CREATE INDEX IF NOT EXISTS idx_supplier_payments_purchase ON supplier_payments(purchase_id);

-- End-of-day galla count. counted - expected is the difference the owner sees.
CREATE TABLE IF NOT EXISTS cash_closings (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  date TEXT NOT NULL,
  opening INTEGER NOT NULL,
  expected INTEGER NOT NULL,
  counted INTEGER NOT NULL,
  taken_out INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (shop_id, date)
);

-- Regular customers billed on a schedule (milk every day, newspaper every month).
CREATE TABLE IF NOT EXISTS recurring_items (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  product_id INTEGER REFERENCES products(id),
  name TEXT NOT NULL,
  qty REAL NOT NULL,
  unit_price INTEGER NOT NULL,
  frequency TEXT NOT NULL CHECK (frequency IN ('daily','monthly')),
  start_date TEXT NOT NULL,
  billed_until TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_recurring_customer ON recurring_items(customer_id);

CREATE TABLE IF NOT EXISTS festivals (
  id INTEGER PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id),
  name TEXT NOT NULL,
  date TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS counters (
  shop_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  value INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (shop_id, kind)
);
`;

let db: DatabaseSync | null = null;

export function dataDir() {
  return process.env.DATA_DIR ?? path.join(process.cwd(), "data");
}

export function getDb(): DatabaseSync {
  if (db) return db;
  const file = process.env.DATABASE_PATH ?? path.join(dataDir(), "khata.db");
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

function addColumn(database: DatabaseSync, table: string, column: string, definition: string) {
  const columns = database.prepare(`PRAGMA table_info(${table})`).all().map((c) => String((c as { name: string }).name));
  if (!columns.includes(column)) database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

// Additive changes for databases created by older versions. user_version marks one-time data moves.
function migrate(database: DatabaseSync) {
  addColumn(database, "users", "session_version", "INTEGER NOT NULL DEFAULT 1");
  addColumn(database, "users", "language", "TEXT NOT NULL DEFAULT 'en'");
  // 'opening' rows carry udhaaro from before the app; they count on the khata but not as sales.
  addColumn(database, "sales", "kind", "TEXT NOT NULL DEFAULT 'sale'");
  addColumn(database, "customers", "share_token", "TEXT");
  addColumn(database, "customers", "last_reminded_at", "TEXT");
  addColumn(database, "products", "pack_unit", "TEXT");
  addColumn(database, "products", "pack_size", "REAL");
  addColumn(database, "suppliers", "archived", "INTEGER NOT NULL DEFAULT 0");
  // A line sold or bought by the pack ("2 carton") moves qty × unit_factor of the product's base unit in stock.
  for (const table of ["sale_items", "purchase_items", "quotation_items"]) {
    addColumn(database, table, "unit_factor", "REAL NOT NULL DEFAULT 1");
    addColumn(database, table, "pack_unit", "TEXT");
  }

  const version = Number((database.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
  if (version < 1) {
    // purchases.paid used to be a stored number; supplier payments are now rows, so balances stay derived.
    database.exec("BEGIN");
    try {
      database.exec(`
        INSERT INTO supplier_payments (shop_id, supplier_id, purchase_id, amount, method, date, note, created_by, created_at)
        SELECT p.shop_id, p.supplier_id, p.id, p.paid, 'cash', p.date, 'Paid when bought', p.created_by, p.created_at
        FROM purchases p
        WHERE p.paid > 0 AND NOT EXISTS (SELECT 1 FROM supplier_payments sp WHERE sp.purchase_id = p.id);
        UPDATE purchases SET paid = 0;
      `);
      database.exec("PRAGMA user_version = 1");
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }
}

// Tests swap in a fresh in-memory database between cases.
export function resetDb() {
  db?.close();
  db = null;
}

export type Row = Record<string, SQLInputValue>;

// node:sqlite rows have a null prototype; React can't pass those to client components, so copy them.
export function all<T>(sql: string, ...params: SQLInputValue[]): T[] {
  return getDb()
    .prepare(sql)
    .all(...params)
    .map((row) => ({ ...row })) as T[];
}

export function one<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
  const row = getDb().prepare(sql).get(...params);
  return row ? ({ ...row } as T) : undefined;
}

export function run(sql: string, ...params: SQLInputValue[]) {
  const result = getDb().prepare(sql).run(...params);
  return { id: Number(result.lastInsertRowid), changes: Number(result.changes) };
}

let depth = 0;
export function tx<T>(fn: () => T): T {
  const database = getDb();
  if (depth > 0) {
    depth++;
    try {
      return fn();
    } finally {
      depth--;
    }
  }
  database.exec("BEGIN");
  depth = 1;
  try {
    const result = fn();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  } finally {
    depth = 0;
  }
}

export function nextNumber(shopId: number, kind: "INV" | "QT" | "PUR" | "OB") {
  run(
    `INSERT INTO counters (shop_id, kind, value) VALUES (?, ?, 1)
     ON CONFLICT(shop_id, kind) DO UPDATE SET value = value + 1`,
    shopId,
    kind,
  );
  const row = one<{ value: number }>("SELECT value FROM counters WHERE shop_id = ? AND kind = ?", shopId, kind)!;
  return `${kind}-${String(row.value).padStart(4, "0")}`;
}
