import { expect, login, money, rs, stat, test, uid } from "./helpers";

test.describe("expenses", () => {
  test("add an expense, see it in the list and the total, then delete it", async ({ page }) => {
    await login(page);
    const note = `Meter ${uid()}`;
    await page.goto("/expenses?filter=today");
    const totalBefore = money(await stat(page, "Total in this period").textContent());

    await page.getByRole("button", { name: "New expense" }).click();
    const dialog = page.getByRole("dialog", { name: "New expense" });
    await dialog.getByLabel("Category").fill("electricity");
    await dialog.getByLabel("Amount (Rs)").fill("2300.50");
    await dialog.getByLabel("Paid by").selectOption("esewa");
    await dialog.getByLabel("Note").fill(note);
    await dialog.getByRole("button", { name: "Save expense" }).click();
    await expect(dialog).toBeHidden();

    const row = page.getByRole("row").filter({ hasText: note });
    await expect(row).toContainText("Electricity"); // category is normalised
    await expect(row).toContainText("eSewa");
    await expect(row).toContainText("Rs 2,300.50");
    await expect(stat(page, "Total in this period")).toHaveText(rs(totalBefore + 2300.5));

    // search by note
    await page.getByRole("textbox", { name: "Search" }).fill(note);
    await expect(page).toHaveURL(/q=/);
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(stat(page, "Total in this period")).toHaveText("Rs 2,300.50");
    await expect(page.getByText("1 expense", { exact: true })).toBeVisible();

    // delete (owner)
    await page.getByRole("row").filter({ hasText: note }).getByRole("button", { name: "Delete" }).click();
    await page.getByRole("row").filter({ hasText: note }).getByRole("button", { name: "Yes" }).click();
    await expect(page.getByRole("row").filter({ hasText: note })).toHaveCount(0);
    await expect(page.getByText("No expenses match")).toBeVisible();
    await page.goto("/expenses?filter=today");
    await expect(stat(page, "Total in this period")).toHaveText(rs(totalBefore));
  });

  test("zero amount is not accepted", async ({ page }) => {
    await login(page);
    await page.goto("/expenses?new=1");
    const dialog = page.getByRole("dialog", { name: "New expense" });
    await dialog.getByLabel("Category").fill("Rent");
    await dialog.getByLabel("Amount (Rs)").fill("0");
    await dialog.getByRole("button", { name: "Save expense" }).click();
    const invalid = await dialog.getByLabel("Amount (Rs)").evaluate((el: HTMLInputElement) => !el.validity.valid);
    expect(invalid).toBe(true);
    await expect(dialog).toBeVisible();
  });

  test("an expense dated in the past shows under the right period only", async ({ page }) => {
    await login(page);
    const note = `Old rent ${uid()}`;
    await page.goto("/expenses?new=1");
    const dialog = page.getByRole("dialog", { name: "New expense" });
    await dialog.getByLabel("Category").fill("Rent");
    await dialog.getByLabel("Amount (Rs)").fill("100");
    const { addDays } = await import("./dates");
    await dialog.getByLabel("Date").fill(addDays(-10));
    await dialog.getByLabel("Note").fill(note);
    await dialog.getByRole("button", { name: "Save expense" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("row").filter({ hasText: note })).toBeVisible(); // default: 30 days
    await page.goto(`/expenses?filter=today&q=${encodeURIComponent(note)}`);
    await expect(page.getByRole("row").filter({ hasText: note })).toHaveCount(0);
    await page.goto(`/expenses?filter=week&q=${encodeURIComponent(note)}`);
    await expect(page.getByRole("row").filter({ hasText: note })).toHaveCount(0);
  });
});
