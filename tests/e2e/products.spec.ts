import { createProduct, createSale, expect, login, productStock, stat, test, uid } from "./helpers";

test.describe("products", () => {
  test("create, edit price and stock", async ({ page }) => {
    await login(page);
    const name = `Pant ${uid()}`;
    const id = await createProduct(page, { name, price: 1000, cost: 600, stock: 12 });
    await expect(stat(page, "Selling price")).toHaveText("Rs 1,000");
    await expect(stat(page, "Cost price")).toHaveText("Rs 600");
    await expect(page.getByText("40% margin")).toBeVisible();
    await expect(stat(page, "In stock")).toHaveText("12 pcs");

    await page.getByRole("button", { name: "Edit" }).click();
    const dialog = page.getByRole("dialog", { name: `Edit ${name}` });
    await expect(dialog.getByLabel("Selling price (Rs)")).toHaveValue("1000");
    await dialog.getByLabel("Selling price (Rs)").fill("1250.50");
    await dialog.getByLabel("In stock").fill("7");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(stat(page, "Selling price")).toHaveText("Rs 1,250.50");
    await expect(stat(page, "In stock")).toHaveText("7 pcs");
    await expect(stat(page, "Cost price")).toHaveText("Rs 600");

    await page.goto(`/products?q=${encodeURIComponent(name)}`);
    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row).toContainText("Rs 1,250.50");
    await expect(row).toContainText("Rs 600");
    await expect(row).toContainText("7 pcs");
    expect(id).toBeGreaterThan(0);
  });

  test("duplicate product name is rejected", async ({ page }) => {
    await login(page);
    const name = `Dupe Product ${uid()}`;
    await createProduct(page, { name, price: 10 });
    await page.goto("/products?new=1");
    const dialog = page.getByRole("dialog", { name: "New product" });
    await dialog.getByLabel("Product name").fill(name.toUpperCase());
    await dialog.getByLabel("Selling price (Rs)").fill("20");
    await dialog.getByRole("button", { name: "Add product" }).click();
    await expect(page.getByRole("alert").filter({ hasText: `"${name.toUpperCase()}" already exists in your products` })).toBeVisible();
  });

  test("renaming a product to an existing product's name is rejected", async ({ page }) => {
    // BUG: updateProduct() has no duplicate-name check (createProduct does), so two products can end up with the same name,
    // which then breaks AI/name matching and search.
    await login(page);
    const tag = uid();
    const first = `Rename Target ${tag}`;
    await createProduct(page, { name: first, price: 10 });
    await createProduct(page, { name: `Rename Source ${tag}`, price: 20 });
    await page.getByRole("button", { name: "Edit" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Product name").fill(first);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "already exists" })).toBeVisible();
  });

  test("low-stock tag and filter", async ({ page }) => {
    await login(page);
    const tag = uid();
    const low = `Lowitem ${tag}`;
    const ok = `Plentyitem ${tag}`;
    const lowId = await createProduct(page, { name: low, price: 50, stock: 3, lowAt: 5 });
    await expect(stat(page, "In stock")).toHaveText("3 pcs");
    await expect(page.getByText("Running low")).toBeVisible();
    await createProduct(page, { name: ok, price: 50, stock: 30, lowAt: 5 });
    await expect(page.getByText("Alert below 5")).toBeVisible();

    await page.goto(`/products?q=${tag}`);
    await expect(page.getByRole("row").filter({ hasText: low }).getByText("Low")).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: ok }).getByText("Low", { exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: /^Low stock \d+$/ }).click();
    await expect(page).toHaveURL(/filter=low/);
    await expect(page.getByRole("row").filter({ hasText: low })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: ok })).toHaveCount(0);

    // selling it down to the threshold makes it low
    await createSale(page, { lines: [{ product: ok, qty: 25 }] });
    await page.goto(`/products?filter=low&q=${tag}`);
    await expect(page.getByRole("row").filter({ hasText: ok })).toBeVisible();

    // dashboard "Running low" lists it
    await page.goto("/");
    await expect(page.getByRole("link", { name: low, exact: true })).toBeVisible();
    expect(lowId).toBeGreaterThan(0);
  });

  test("buy stock: existing + new item, supplier tab, mark paid, stock movements", async ({ page }) => {
    await login(page);
    const tag = uid();
    const existing = `Blanket ${tag}`;
    const fresh = `Pillow ${tag}`;
    const supplier = `Wholesale ${tag}`;
    const pid = await createProduct(page, { name: existing, price: 1200, cost: 700, stock: 2 });

    await page.goto("/products");
    await page.getByRole("button", { name: "Buy stock" }).click();
    const dialog = page.getByRole("dialog", { name: "Stock purchase" });
    await dialog.getByLabel("Supplier", { exact: true }).fill(supplier);
    await dialog.getByRole("combobox", { name: "Purchase item 1" }).fill(existing);
    await dialog.getByRole("option", { name: new RegExp(existing) }).click();
    await expect(dialog.getByLabel("Cost 1")).toHaveValue("700");
    await dialog.getByLabel("Purchase quantity 1").fill("5");
    await dialog.getByLabel("Cost 1").fill("800");
    await dialog.getByRole("button", { name: "Add item" }).click();
    await dialog.getByRole("combobox", { name: "Purchase item 2" }).fill(fresh);
    await dialog.getByLabel("Purchase quantity 2").fill("4");
    await dialog.getByLabel("Cost 2").fill("100");
    await expect(dialog.getByText("Total").locator("..")).toContainText("Rs 4,400");
    await expect(dialog.getByLabel("Paid to supplier (Rs)")).toHaveValue("4400");
    await dialog.getByLabel("Paid to supplier (Rs)").fill("4000");
    await dialog.getByRole("button", { name: "Save purchase" }).click();
    await expect(dialog).toBeHidden();

    // existing product: stock 2 + 5, cost updated to 800
    await expect(await productStock(page, pid)).toHaveText("7 pcs");
    await expect(stat(page, "Cost price")).toHaveText("Rs 800");

    // new product was created with the bought stock
    await page.goto(`/products?q=${encodeURIComponent(fresh)}`);
    const row = page.getByRole("row").filter({ hasText: fresh });
    await expect(row).toContainText("4 pcs");
    await expect(row).toContainText("Rs 100");
    await row.getByRole("link").click();
    await expect(stat(page, "In stock")).toHaveText("4 pcs");
    await expect(page.getByRole("row").filter({ hasText: "Bought" })).toContainText("+4");

    // purchases tab
    await page.goto("/products?tab=purchases");
    const purchase = page.getByRole("row").filter({ hasText: supplier });
    await expect(purchase).toContainText("Rs 4,400");
    await expect(purchase).toContainText("Rs 400");

    // suppliers tab
    await page.goto("/products?tab=suppliers");
    const sup = page.getByRole("row").filter({ hasText: supplier });
    await expect(sup.locator("td").nth(2)).toHaveText("1");
    await expect(sup.locator("td").nth(3)).toHaveText("Rs 4,400");
    await expect(sup.locator("td").nth(4)).toHaveText("Rs 400");

    // the supplier's khata shows the Rs 400 still owed
    await sup.getByRole("link", { name: supplier }).click();
    await expect(page.getByTestId("supplier-balance")).toHaveText("Rs 400");

    // pay the rest from the purchase list
    await page.goto("/products?tab=purchases");
    await page.getByRole("row").filter({ hasText: supplier }).getByRole("button", { name: "Pay" }).click();
    const pay = page.getByRole("dialog", { name: "Pay for this purchase" });
    await expect(pay.getByLabel("Amount (Rs)")).toHaveValue("400");
    await pay.getByRole("button", { name: "Save payment" }).click();
    await expect(pay).toBeHidden();
    await expect(page.getByRole("row").filter({ hasText: supplier }).getByRole("button", { name: "Pay" })).toHaveCount(0);
    await page.goto("/products?tab=suppliers");
    await expect(page.getByRole("row").filter({ hasText: supplier }).locator("td").nth(4)).toHaveText("—");

    // stock movements on the product page: bought, sold, returned
    const saleId = await createSale(page, { customer: `Movement Buyer ${tag}`, lines: [{ product: existing, qty: 2 }] });
    await page.getByRole("button", { name: "Return items" }).click();
    await page.getByRole("dialog").getByLabel(`Return quantity for ${existing}`).fill("1");
    await page.getByRole("dialog").getByRole("button", { name: "Save return" }).click();
    await expect(page.getByText("1 returned")).toBeVisible();
    await expect(await productStock(page, pid)).toHaveText("6 pcs");
    const moves = page.locator("tbody tr");
    await expect(moves.filter({ hasText: "Bought" })).toContainText("+5");
    await expect(moves.filter({ hasText: "Bought" })).toContainText(supplier);
    await expect(moves.filter({ hasText: "Sold" })).toContainText("-2");
    await expect(moves.filter({ hasText: "Sold" })).toContainText("Rs 2,400");
    await expect(moves.filter({ hasText: "Returned" })).toContainText("+1");
    await expect(moves.filter({ hasText: "Returned" })).toContainText("Rs 1,200");
    await expect(stat(page, "Sold in 30 days")).toHaveText("1");
    expect(saleId).toBeGreaterThan(0);
  });

  test("Escape in the purchase item suggestions closes only the suggestions, not the whole dialog", async ({ page }) => {
    // BUG: Combobox handles Escape (closes its list) but does not stop propagation; Modal listens for Escape on window
    // and closes, throwing away everything typed into the stock purchase form.
    await login(page);
    await page.goto("/products");
    await page.getByRole("button", { name: "Buy stock" }).click();
    const dialog = page.getByRole("dialog", { name: "Stock purchase" });
    await dialog.getByLabel("Supplier", { exact: true }).fill("Escape Supplier");
    await dialog.getByRole("combobox", { name: "Purchase item 1" }).fill("Something");
    await dialog.getByRole("combobox", { name: "Purchase item 1" }).press("Escape");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Supplier", { exact: true })).toHaveValue("Escape Supplier");
  });

  test("removing a product hides it from the list", async ({ page }) => {
    await login(page);
    const name = `Removeme ${uid()}`;
    const id = await createProduct(page, { name, price: 5 });
    await page.getByRole("button", { name: "Remove" }).click();
    await page.getByRole("button", { name: "Yes" }).click();
    await expect(page).toHaveURL(/\/products$/);
    await expect(page.getByRole("link", { name })).toHaveCount(0);
    await page.goto(`/products/${id}`);
    await expect(page.getByText("Page not found")).toBeVisible();
  });
});
