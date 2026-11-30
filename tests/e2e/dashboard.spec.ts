import type { Page } from "@playwright/test";
import { createCustomer, createProduct, createSale, expect, login, money, rs, stat, test, uid } from "./helpers";

async function dashboardNumbers(page: Page) {
  await page.goto("/");
  const read = async (label: string) => money(await stat(page, label).textContent());
  const profitHint = await page.getByText(/^Profit today /).textContent();
  const bills = Number((await page.getByText(/^\d+ bills?$/).first().textContent())!.split(" ")[0]);
  return {
    sales: await read("Today's sales"),
    received: await read("Money received today"),
    udhaaro: await read("Total udhaaro (to collect)"),
    expenses: await read("Expenses today"),
    profit: money(profitHint!.replace("Profit today ", "")),
    bills,
  };
}

async function reportNumbers(page: Page) {
  await page.goto("/reports?period=today");
  const read = async (label: string) => money(await stat(page, label).textContent());
  return {
    sales: await read("Sales"),
    received: await read("Money received"),
    returns: await read("Returns"),
    expenses: await read("Expenses"),
    gross: await read("Gross profit"),
    net: await read("Net profit"),
    udhaaroNow: await read("Total udhaaro now"),
  };
}

test.describe("dashboard and reports", () => {
  test("numbers move by exactly the known set of transactions", async ({ page }) => {
    await login(page);
    const tag = uid();
    const product = `Dashitem ${tag}`;
    await createProduct(page, { name: product, price: 500, cost: 300, stock: 20 });
    const customer = `Dash Customer ${tag}`;
    const cid = await createCustomer(page, { name: customer });

    const d0 = await dashboardNumbers(page);
    const r0 = await reportNumbers(page);

    // A: customer, 2 x 500 = 1000, paid 400
    await createSale(page, { customer, pickCustomer: true, lines: [{ product, qty: 2 }], paid: 400 });
    // B: walk-in, 1 x 500, fully paid
    const saleB = await createSale(page, { lines: [{ product, qty: 1 }] });
    // khata payment 100 from the customer
    await page.goto(`/customers/${cid}`);
    await page.getByRole("button", { name: "Receive payment" }).click();
    await page.getByRole("dialog").getByLabel("Amount received (Rs)").fill("100");
    await page.getByRole("dialog").getByRole("button", { name: "Save payment" }).click();
    await expect(page.getByTestId("customer-balance")).toHaveText("Rs 500");
    // expense 250
    await page.goto("/expenses?new=1");
    const exp = page.getByRole("dialog", { name: "New expense" });
    await exp.getByLabel("Category").fill("Transport");
    await exp.getByLabel("Amount (Rs)").fill("250");
    await exp.getByRole("button", { name: "Save expense" }).click();
    await expect(exp).toBeHidden();
    // return B's item with a refund
    await page.goto(`/sales/${saleB}`);
    await page.getByRole("button", { name: "Return items" }).click();
    await page.getByRole("dialog").getByLabel(`Return quantity for ${product}`).fill("1");
    await page.getByRole("dialog").getByRole("button", { name: "Save return" }).click();
    await expect(page.getByText("1 returned")).toBeVisible();

    const d1 = await dashboardNumbers(page);
    expect.soft(d1.sales - d0.sales, "today's sales").toBe(1500);
    expect.soft(d1.bills - d0.bills, "bill count").toBe(2);
    expect.soft(d1.received - d0.received, "money received (400 + 500 + 100 - 500 refund)").toBe(500);
    expect.soft(d1.udhaaro - d0.udhaaro, "total udhaaro").toBe(500);
    expect.soft(d1.expenses - d0.expenses, "expenses today").toBe(250);
    // profit = (sales 1500 - returns 500) - cost (2 x 300) - expenses 250
    expect.soft(d1.profit - d0.profit, "profit today").toBe(150);

    const r1 = await reportNumbers(page);
    expect.soft(r1.sales - r0.sales, "report sales").toBe(1500);
    expect.soft(r1.received - r0.received, "report received").toBe(500);
    expect.soft(r1.returns - r0.returns, "report returns").toBe(500);
    expect.soft(r1.expenses - r0.expenses, "report expenses").toBe(250);
    expect.soft(r1.gross - r0.gross, "gross profit").toBe(400);
    expect.soft(r1.net - r0.net, "net profit").toBe(150);
    expect.soft(r1.udhaaroNow, "report udhaaro equals dashboard").toBe(d1.udhaaro);

    // the dashboard's udhaaro equals the sum of the Udhaaro filter on /customers
    await page.goto("/customers?filter=owing");
    await expect(page.locator("tfoot")).toContainText(rs(d1.udhaaro));
    await expect(page.getByRole("row").filter({ hasText: customer })).toContainText("Rs 500");

    // best-selling products for today shows the net quantity (3 sold - 1 returned)
    await page.goto("/reports?period=today");
    const best = page.getByRole("row").filter({ hasText: product });
    await expect(best.locator("td").nth(1)).toHaveText("2");
    await expect(best.locator("td").nth(2)).toHaveText("Rs 1,000");
    await expect(best.locator("td").nth(3)).toHaveText("Rs 400");
    // top customers
    await expect(page.getByRole("row").filter({ hasText: customer })).toContainText("Rs 1,000");
  });

  test("dashboard activity feed records what happened", async ({ page }) => {
    await login(page);
    const tag = uid();
    const customer = `Feed Customer ${tag}`;
    await createSale(page, { customer, lines: [{ name: `Feeditem ${tag}`, qty: 2, price: 150 }], paid: 100 });
    await page.goto("/");
    await expect(page.getByText(new RegExp(`${customer} bought Feeditem ${tag} × 2 · Rs 300 \\(INV-\\d+\\) · paid Rs 100 Cash · Rs 200 on udhaaro`))).toBeVisible();
  });

  test("reports period tabs switch", async ({ page }) => {
    await login(page);
    await page.goto("/reports");
    await expect(page.getByRole("link", { name: "Last 30 days" })).toHaveClass(/font-medium/);
    await page.getByRole("link", { name: "All time" }).click();
    await expect(page).toHaveURL(/period=all/);
    await expect(page.getByRole("link", { name: "All time" })).toHaveClass(/font-medium/);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Sales (Excel)" }).click()]);
    expect(download.suggestedFilename()).toMatch(/^sales-.*\.csv$/);
  });
});
