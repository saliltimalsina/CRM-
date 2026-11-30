import type { BrowserContext, Page } from "@playwright/test";

export const PRODUCTS = [
  { name: "Shirt", sell: 2000, cost: 1200, stock: 30, unit: "pcs" },
  { name: "Jeans", sell: 3500, cost: 2200, stock: 20, unit: "pcs" },
  { name: "Jacket", sell: 7500, cost: 5000, stock: 8, unit: "pcs" },
  { name: "Chamal 25kg bora", sell: 2200, cost: 1900, stock: 15, unit: "bora" },
  { name: "Dal", sell: 180, cost: 150, stock: 50, unit: "kg" },
  { name: "Coke 500ml", sell: 70, cost: 55, stock: 48, unit: "pcs" },
  { name: "Wai Wai", sell: 25, cost: 20, stock: 60, unit: "pcs" },
];

export const CUSTOMERS = [
  { name: "Ram Sharma", phone: "9800000000" },
  { name: "Ram Thapa", phone: "9811111111" },
  { name: "Sita Gurung", phone: "9822222222" },
  { name: "Hari Prasad Koirala", phone: "" },
];

async function addProduct(page: Page, p: (typeof PRODUCTS)[number]) {
  await page.goto("/products?new=1");
  await page.getByLabel("Product name").fill(p.name);
  await page.getByLabel("Selling price (Rs)").fill(String(p.sell));
  await page.getByLabel("Cost price (Rs)").fill(String(p.cost));
  await page.getByLabel("In stock").fill(String(p.stock));
  await page.getByLabel("Unit").fill(p.unit);
  await page.getByRole("button", { name: "Add product" }).click();
  await page.getByRole("heading", { name: p.name }).waitFor();
}

async function addCustomer(page: Page, c: (typeof CUSTOMERS)[number]) {
  await page.goto("/customers?new=1");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name").fill(c.name);
  if (c.phone) await dialog.getByLabel("Mobile number").fill(c.phone);
  await dialog.getByRole("button", { name: "Add customer" }).click();
  await page.waitForURL(/\/customers\/\d+/);
}

async function creditSale(page: Page, customer: string, product: string, qty: number, paid: number) {
  await page.goto("/sales/new");
  await page.getByRole("combobox", { name: "Customer" }).fill(customer);
  await page.getByRole("option", { name: new RegExp(customer) }).first().click();
  await page.getByRole("combobox", { name: "Item 1" }).fill(product.slice(0, 4));
  await page.getByRole("option", { name: new RegExp(product) }).first().click();
  await page.getByLabel("Quantity 1").fill(String(qty));
  await page.getByLabel("Paid now (Rs)").fill(String(paid));
  await page.getByRole("button", { name: "Save sale" }).click();
  await page.getByTestId("sale-due").waitFor();
}

export async function seed(context: BrowserContext) {
  const page = await context.newPage();
  for (const p of PRODUCTS) await addProduct(page, p);
  for (const c of CUSTOMERS) await addCustomer(page, c);
  // Ram Sharma owes 3500 (1 Jeans on udhaaro); Sita Gurung owes 2500 (2 Shirt, paid 1500).
  await creditSale(page, "Ram Sharma", "Jeans", 1, 0);
  await creditSale(page, "Sita Gurung", "Shirt", 2, 1500);
  await page.close();
}
