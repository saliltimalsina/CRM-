import { expect, login, test } from "./helpers";

test("setup, add product, sell on udhaaro, receive payment", async ({ page }) => {
  await login(page);

  await page.goto("/products?new=1");
  await page.getByLabel("Product name").fill("Shirt");
  await page.getByLabel("Selling price (Rs)").fill("2000");
  await page.getByLabel("Cost price (Rs)").fill("1200");
  await page.getByLabel("In stock").fill("10");
  await page.getByRole("button", { name: "Add product" }).click();
  await expect(page.getByRole("heading", { name: "Shirt" })).toBeVisible();

  await page.goto("/sales/new");
  await page.getByRole("combobox", { name: "Customer" }).fill("Hari Thapa");
  await page.getByRole("combobox", { name: "Item 1" }).fill("Shi");
  await page.getByRole("option", { name: /Shirt/ }).click();
  await page.getByLabel("Quantity 1").fill("2");
  await expect(page.getByTestId("bill-total")).toHaveText("Rs 4,000");
  await page.getByRole("button", { name: "All udhaaro" }).click();
  await page.getByRole("button", { name: "Save sale" }).click();
  await expect(page.getByTestId("sale-due")).toHaveText("Rs 4,000");

  await page.getByRole("link", { name: "Hari Thapa" }).first().click();
  await expect(page.getByTestId("customer-balance")).toHaveText("Rs 4,000");
  await page.getByRole("button", { name: "Receive payment" }).click();
  await page.getByLabel("Amount received (Rs)").fill("1500");
  await page.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByTestId("customer-balance")).toHaveText("Rs 2,500");
});

test("AI box drafts a sale and saves it after confirmation", async ({ page }) => {
  await login(page);
  await page.getByLabel("Tell Khata AI what happened").fill("sale Sita Gurung: 1 Shirt 2000; paid 500 esewa");
  await page.getByLabel("Tell Khata AI what happened").press("Enter");
  const card = page.getByTestId("draft-card");
  await expect(card).toBeVisible();
  await expect(card.getByText("Rs 1,500")).toBeVisible();
  await card.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("New sale saved")).toBeVisible();
  await page.goto("/customers?filter=owing");
  await expect(page.getByRole("link", { name: /Sita Gurung/ })).toBeVisible();
});
