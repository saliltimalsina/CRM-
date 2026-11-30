import type { Page } from "@playwright/test";
import { addDays } from "./dates";
import { createCustomer, createProduct, expect, login, phone, productStock, test, uid } from "./helpers";

/** Letters only, so the mock AI grammar (which splits on numbers) never misreads a name. */
function letters() {
  return (Date.now().toString(36) + Math.random().toString(36).slice(2, 5)).replace(/\d/g, (d) => "abcdefghij"[Number(d)]);
}

async function askAi(page: Page, text: string) {
  await page.getByRole("button", { name: /^Ask AI/ }).first().click();
  const box = page.getByLabel("Message Khata AI");
  await box.fill(text);
  await box.press("Enter");
  return page.getByTestId("draft-card").last();
}

test.describe("shop book features", () => {
  test("supplier khata: old dues, partial payment, balance", async ({ page }) => {
    await login(page);
    const name = `Hari Traders ${uid()}`;
    await page.goto("/products?tab=suppliers");
    await page.getByRole("button", { name: "New supplier" }).click();
    const dialog = page.getByRole("dialog", { name: "New supplier" });
    await dialog.getByLabel("Supplier name").fill(name);
    await dialog.getByLabel("Old dues (Rs)").fill("5000");
    await dialog.getByRole("button", { name: "Add supplier" }).click();
    await expect(page.getByRole("heading", { name })).toBeVisible();
    await expect(page.getByTestId("supplier-balance")).toHaveText("Rs 5,000");

    await page.getByRole("button", { name: "Pay supplier" }).click();
    const pay = page.getByRole("dialog", { name: "Pay supplier" });
    await pay.getByLabel("Amount paid (Rs)").fill("2000");
    await pay.getByLabel("Paid by").selectOption("esewa");
    await pay.getByRole("button", { name: "Save payment" }).click();
    await expect(pay).toBeHidden();
    await expect(page.getByTestId("supplier-balance")).toHaveText("Rs 3,000");
    await expect(page.getByRole("row").filter({ hasText: "eSewa" })).toContainText("Rs 2,000");

    await page.goto("/products?tab=suppliers");
    await expect(page.getByRole("row").filter({ hasText: name }).locator("td").nth(4)).toHaveText("Rs 3,000");
  });

  test("old udhaaro on a new customer, khata link opens without login", async ({ page, browser }) => {
    await login(page);
    const name = `Purano ${uid()}`;
    await page.goto("/customers?new=1");
    const dialog = page.getByRole("dialog", { name: "New customer" });
    await dialog.getByLabel("Name").fill(name);
    await dialog.getByLabel("Mobile number").fill(phone());
    await dialog.getByLabel("Old udhaaro (Rs)").fill("2500");
    await dialog.getByRole("button", { name: "Add customer" }).click();
    await expect(page.getByRole("heading", { name })).toBeVisible();
    await expect(page.getByTestId("customer-balance")).toHaveText("Rs 2,500");
    await expect(page.getByRole("row").filter({ hasText: "Old udhaaro" })).toContainText("Rs 2,500");

    const link = await page.getByTestId("khata-link").getAttribute("href");
    const visitor = await browser.newPage();
    await visitor.goto(link!);
    await expect(visitor.getByText(`Namaste ${name} ji`)).toBeVisible();
    await expect(visitor.getByTestId("public-balance")).toHaveText("Rs 2,500");
    await visitor.close();

    // the reminders page lists them with the link in the message
    await page.goto("/customers/reminders");
    const row = page.getByTestId("reminder-row").filter({ hasText: name });
    await expect(row).toContainText("Rs 2,500");
    const href = await row.getByRole("link", { name: `Remind ${name} on WhatsApp` }).getAttribute("href");
    expect(decodeURIComponent(href!)).toContain(link!);
  });

  test("a bad khata link is a 404", async ({ page }) => {
    const response = await page.goto("/k/not-a-real-token-123");
    expect(response?.status()).toBe(404);
  });

  test("galla: count matches what the app expected", async ({ page }) => {
    await login(page);
    await page.goto("/galla");
    const expected = (await page.getByTestId("galla-expected").textContent())!;
    const opening = page.getByLabel("Cash in galla when the day started (Rs)");
    const rupees = Number(expected.replace(/[^\d.]/g, ""));
    if (await opening.isVisible()) await opening.fill("0");
    await page.getByLabel("Cash you counted now (Rs)").fill(String(rupees + 100));
    await expect(page.getByTestId("galla-difference")).toContainText("Extra cash");
    await page.getByLabel("Cash you counted now (Rs)").fill(String(rupees));
    await expect(page.getByTestId("galla-difference")).toContainText("Matches");
    await page.getByRole("button", { name: /Close galla|Update count/ }).click();
    await expect(page.getByRole("button", { name: "Update count" })).toBeVisible();
    await expect(page.getByTestId("day-summary")).toContainText("Aaja ko bikri");
    await page.goto("/");
    await expect(page.getByTestId("galla-card")).toContainText("Galla counted");
  });

  test("selling by the carton takes 12 pieces out of stock", async ({ page }) => {
    await login(page);
    const name = `Noodles ${uid()}`;
    const id = await createProduct(page, { name, price: 25, stock: 48 });
    await page.getByRole("button", { name: "Edit" }).click();
    const edit = page.getByRole("dialog", { name: /Edit/ });
    await edit.getByLabel("Also sold by the pack").fill("carton");
    await edit.getByLabel("Pieces in one pack").fill("12");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(edit).toBeHidden();

    await page.goto("/sales/new");
    await page.getByRole("combobox", { name: "Item 1" }).fill(name);
    await page.getByRole("option", { name: new RegExp(`^${name}`) }).click();
    await page.getByRole("button", { name: "carton (12 pcs)" }).click();
    await expect(page.getByLabel("Rate 1")).toHaveValue("300");
    await page.getByLabel("Quantity 1").fill("2");
    await expect(page.getByTestId("bill-total")).toHaveText("Rs 600");
    await page.getByRole("button", { name: "Save sale" }).click();
    await expect(page).toHaveURL(/\/sales\/\d+$/);
    await expect(await productStock(page, id)).toHaveText("24 pcs");
  });

  test("an unfinished bill survives a reload", async ({ page }) => {
    await login(page);
    await page.goto("/sales/new");
    const item = `Half bill ${uid()}`;
    await page.getByRole("combobox", { name: "Item 1" }).fill(item);
    await page.getByLabel("Rate 1").fill("150");
    // autosave is debounced
    await expect.poll(() => page.evaluate(() => localStorage.getItem("khata-unsaved-sale") ?? "")).toContain(item);
    await page.reload();
    await expect(page.getByTestId("restored-draft")).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Item 1" })).toHaveValue(item);
    await page.getByRole("button", { name: "Start over" }).click();
    await expect(page.getByRole("combobox", { name: "Item 1" })).toHaveValue("");
  });

  test("regular milk customer: bill unbilled days in one tap", async ({ page }) => {
    await login(page);
    const name = `Dudh ${uid()}`;
    await createCustomer(page, { name });
    await page.getByRole("button", { name: "Regular item" }).click();
    const dialog = page.getByRole("dialog", { name: "Takes regularly" });
    await dialog.getByRole("combobox", { name: "Item" }).fill("Milk");
    await dialog.getByRole("combobox", { name: "Item" }).press("Escape");
    await dialog.getByLabel("Quantity each time").fill("2");
    await dialog.getByLabel("Rate (Rs)").fill("60");
    await dialog.getByLabel("Starting from").fill(addDays(-2));
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("regular-items")).toContainText("Rs 360");
    await page.getByTestId("regular-items").getByRole("button", { name: "Make bill" }).click();
    await expect(page.getByTestId("customer-balance")).toHaveText("Rs 360");
    await expect(page.getByTestId("regular-items")).toContainText("All billed");
  });

  test("thermal receipt page for 58mm and 80mm", async ({ page }) => {
    await login(page);
    const name = `Receipt item ${uid()}`;
    await createProduct(page, { name, price: 99, stock: 5 });
    await page.goto("/sales/new");
    await page.getByRole("combobox", { name: "Item 1" }).fill(name);
    await page.getByRole("option", { name: new RegExp(`^${name}`) }).click();
    await page.getByRole("button", { name: "Save sale" }).click();
    await expect(page).toHaveURL(/\/sales\/\d+$/);
    await page.getByRole("link", { name: "Receipt", exact: true }).click();
    await expect(page.getByTestId("receipt")).toContainText(name);
    await expect(page.getByTestId("receipt")).toContainText("TOTAL Rs");
    await page.getByRole("link", { name: "80mm" }).click();
    await expect(page).toHaveURL(/w=80/);
    await expect(page.getByTestId("receipt")).toBeVisible();
  });

  test("Nepali language toggle", async ({ page }) => {
    await login(page);
    await page.getByRole("button", { name: "नेपाली" }).click();
    try {
      await expect(page.getByRole("link", { name: "ग्राहक" })).toBeVisible();
      await expect(page.getByText("आजको बिक्री")).toBeVisible();
    } finally {
      // Language is saved per person; switch back so the other tests see English.
      await page.getByRole("button", { name: "English" }).click();
      await expect(page.getByRole("link", { name: "Customers" })).toBeVisible();
    }
  });

  test("reports have BS month and fiscal year tabs", async ({ page }) => {
    await login(page);
    await page.goto("/reports?period=fiscal_year");
    await expect(page.getByRole("link", { name: /^FY 20\d\d\/\d\d$/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /^(Baisakh|Jestha|Asar|Shrawan|Bhadra|Aswin|Kartik|Mangsir|Poush|Magh|Falgun|Chaitra) 20\d\d$/ }).first()).toBeVisible();
  });

  test("owner adds a festival date in settings", async ({ page }) => {
    await login(page);
    await page.goto("/settings");
    const festival = `Chhath ${uid()}`;
    await page.getByLabel("Festival").fill(festival);
    await page.getByLabel("Date", { exact: true }).fill(addDays(10));
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByTestId("festival-list")).toContainText(festival);
    await expect(page.getByTestId("festival-list")).toContainText("Nepali New Year");
  });

  test("AI: old khata page becomes old udhaaro for each person", async ({ page }) => {
    await login(page);
    const a = `Kancha ${letters()}`;
    const b = `Maili ${letters()}`;
    const card = await askAi(page, `khata: ${a} 500, ${b} 1200`);
    await expect(card).toContainText("Old khata (udhaaro)");
    await expect(card.getByTestId("opening-entry")).toHaveCount(2);
    await expect(card).toContainText("Rs 1,700");
    await card.getByRole("button", { name: "Save" }).click();
    await expect(card).toContainText("saved");
    await page.goto(`/customers?q=${encodeURIComponent(b)}`);
    await expect(page.getByRole("row").filter({ hasText: b })).toContainText("Rs 1,200");
  });

  test("AI: paying a supplier", async ({ page }) => {
    await login(page);
    const name = `Bikash ${letters()}`;
    await page.goto("/products?tab=suppliers");
    await page.getByRole("button", { name: "New supplier" }).click();
    const dialog = page.getByRole("dialog", { name: "New supplier" });
    await dialog.getByLabel("Supplier name").fill(name);
    await dialog.getByLabel("Old dues (Rs)").fill("900");
    await dialog.getByRole("button", { name: "Add supplier" }).click();
    await expect(page.getByTestId("supplier-balance")).toHaveText("Rs 900");

    const card = await askAi(page, `paid supplier ${name} 400 khalti`);
    await expect(card).toContainText("Paid to supplier");
    await expect(card).toContainText("Still to pay after this");
    await card.getByRole("button", { name: "Save" }).click();
    await expect(card).toContainText("saved");
    await page.reload();
    await expect(page.getByTestId("supplier-balance")).toHaveText("Rs 500");
  });
});
