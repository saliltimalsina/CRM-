import { test as base, expect, type Page, type Locator } from "@playwright/test";

export { expect };

export const OWNER = { shop: "Sharma Kapada Pasal", name: "Ram Sharma", phone: "9800000001", password: "secret123" };

// The first test sets the shop up; later tests log in to the same throwaway database.
export async function login(page: Page) {
  await page.goto("/");
  if (page.url().includes("/setup")) {
    await page.getByLabel("Shop name").fill(OWNER.shop);
    await page.getByLabel("Your name").fill(OWNER.name);
    await page.getByLabel("Mobile number").fill(OWNER.phone);
    await page.getByLabel("Password").fill(OWNER.password);
    await page.getByRole("button", { name: "Start using Khata" }).click();
  } else if (page.url().includes("/login")) {
    await page.getByLabel("Mobile number").fill(OWNER.phone);
    await page.getByLabel("Password").fill(OWNER.password);
    await page.getByRole("button", { name: "Log in" }).click();
  }
  await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
}

export async function loginAs(page: Page, phone: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
}

export async function logout(page: Page) {
  // The log-out button lives in the sidebar (desktop) or the mobile menu.
  const button = page.getByRole("button", { name: "Log out" });
  if (!(await button.isVisible())) await page.getByRole("button", { name: "Open menu" }).click();
  await button.click();
  await expect(page).toHaveURL(/\/login/);
}

let seq = 0;
/** Short unique suffix so every spec creates its own records. */
export function uid() {
  seq += 1;
  return `${Date.now().toString(36).slice(-5)}${seq}`;
}

/** A unique 10-digit Nepali mobile number. */
export function phone() {
  return "98" + String(Date.now() * 10 + (seq++ % 10)).slice(-8);
}

/**
 * Fixture that fails the test on any uncaught page error or any 5xx response.
 * Tests that expect a server error can opt out with `test.use({ allowServerErrors: true })`.
 */
export const test = base.extend<{ watchErrors: void; allowServerErrors: boolean }>({
  allowServerErrors: [false, { option: true }],
  watchErrors: [
    async ({ page, allowServerErrors }, use, testInfo) => {
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
      page.on("response", (response) => {
        if (response.status() >= 500) problems.push(`HTTP ${response.status()} ${response.request().method()} ${response.url()}`);
      });
      await use();
      if (problems.length && !allowServerErrors) {
        await testInfo.attach("errors", { body: problems.join("\n") });
        expect(problems, "uncaught page errors / server 5xx during the test").toEqual([]);
      }
    },
    { auto: true },
  ],
});

/** Rs 1,23,456.50 -> 123456.5 */
export function money(text: string | null) {
  const cleaned = (text ?? "").replace(/Rs|,|\s/g, "");
  const negative = cleaned.startsWith("-");
  const value = Number(cleaned.replace("-", "")) || 0;
  return negative ? -value : value;
}

/** Format rupees like the app: Rs 1,00,000 */
export function rs(value: number) {
  const neg = value < 0;
  const abs = Math.abs(value);
  const int = Math.floor(abs).toString();
  const frac = Math.round((abs - Math.floor(abs)) * 100);
  const grouped = int.length <= 3 ? int : int.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + int.slice(-3);
  return `${neg ? "-" : ""}Rs ${grouped}${frac ? "." + String(frac).padStart(2, "0") : ""}`;
}

/** The value element of a <Stat label=...> card. */
export function stat(page: Page | Locator, label: string) {
  return page.locator(`xpath=//div[span[normalize-space()=${JSON.stringify(label)}]]/span[contains(@class,'tabular')]`).first();
}

export async function createProduct(page: Page, p: { name: string; price: number; cost?: number; stock?: number; lowAt?: number }) {
  await page.goto("/products?new=1");
  const dialog = page.getByRole("dialog", { name: "New product" });
  await dialog.getByLabel("Product name").fill(p.name);
  await dialog.getByLabel("Selling price (Rs)").fill(String(p.price));
  if (p.cost !== undefined) await dialog.getByLabel("Cost price (Rs)").fill(String(p.cost));
  await dialog.getByLabel("In stock").fill(String(p.stock ?? 0));
  if (p.lowAt !== undefined) await dialog.getByLabel("Alert below").fill(String(p.lowAt));
  await dialog.getByRole("button", { name: "Add product" }).click();
  await expect(page.getByRole("heading", { name: p.name })).toBeVisible();
  await expect(page).toHaveURL(/\/products\/\d+$/);
  return Number(page.url().split("/").pop());
}

export async function createCustomer(page: Page, c: { name: string; phone?: string }) {
  await page.goto("/customers?new=1");
  const dialog = page.getByRole("dialog", { name: "New customer" });
  await dialog.getByLabel("Name").fill(c.name);
  if (c.phone) await dialog.getByLabel("Mobile number").fill(c.phone);
  await dialog.getByRole("button", { name: "Add customer" }).click();
  await expect(page).toHaveURL(/\/customers\/\d+/);
  await expect(page.getByRole("heading", { name: c.name })).toBeVisible();
  return Number(new URL(page.url()).pathname.split("/").pop());
}

type SaleLine = { product?: string; name?: string; qty: number; price?: number; discount?: number };

/** Fill and save the new-sale form. `paid: undefined` keeps "fully paid". Returns the sale id. */
export async function createSale(
  page: Page,
  s: { customer?: string; pickCustomer?: boolean; lines: SaleLine[]; billDiscount?: number; paid?: number; method?: string; expectTotal?: string },
) {
  await page.goto("/sales/new");
  if (s.customer) {
    await page.getByRole("combobox", { name: "Customer" }).fill(s.customer);
    if (s.pickCustomer) await page.getByRole("option", { name: new RegExp(`^${escape(s.customer)}`) }).click();
  }
  for (let i = 0; i < s.lines.length; i++) {
    const line = s.lines[i];
    if (i > 0) await page.getByRole("button", { name: "Add item" }).click();
    const box = page.getByRole("combobox", { name: `Item ${i + 1}` });
    if (line.product) {
      await box.fill(line.product);
      await page.getByRole("option", { name: new RegExp(`^${escape(line.product)}`) }).click();
    } else {
      await box.fill(line.name!);
      await box.press("Escape");
    }
    await page.getByLabel(`Quantity ${i + 1}`).fill(String(line.qty));
    if (line.price !== undefined) await page.getByLabel(`Rate ${i + 1}`).fill(String(line.price));
    if (line.discount !== undefined) await page.getByLabel(`Discount ${i + 1}`).fill(String(line.discount));
  }
  if (s.billDiscount !== undefined) await page.getByLabel("Bill discount").fill(String(s.billDiscount));
  if (s.expectTotal) await expect(page.getByTestId("bill-total")).toHaveText(s.expectTotal);
  if (s.paid !== undefined) await page.getByLabel("Paid now (Rs)").fill(String(s.paid));
  if (s.method) await page.getByLabel("Paid by").selectOption(s.method);
  await page.getByRole("button", { name: "Save sale" }).click();
  await expect(page).toHaveURL(/\/sales\/\d+$/);
  await expect(page.getByRole("heading", { name: /INV-\d+/ })).toBeVisible();
  return Number(page.url().split("/").pop());
}

export function escape(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Text of the "In stock" stat on a product page, e.g. "7 pcs". */
export async function productStock(page: Page, productId: number) {
  await page.goto(`/products/${productId}`);
  return stat(page, "In stock");
}

/** Pure-JS 1x1 PNG. */
export const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
