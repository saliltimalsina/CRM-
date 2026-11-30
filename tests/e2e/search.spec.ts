import { createCustomer, createProduct, createSale, expect, login, test, uid } from "./helpers";

test.describe("search palette", () => {
  test("Ctrl/Cmd+K finds a customer and a product; arrow + Enter navigates", async ({ page }) => {
    await login(page);
    const tag = uid();
    const customer = `Findme Customer ${tag}`;
    const product = `Findme Product ${tag}`;
    const cid = await createCustomer(page, { name: customer, phone: "98" + String(Date.now()).slice(-8) });
    const pid = await createProduct(page, { name: product, price: 321 });

    await page.goto("/");
    await page.keyboard.press("ControlOrMeta+k");
    const dialog = page.getByRole("dialog", { name: "Search" });
    const input = dialog.getByPlaceholder("Search customers, products, bills… or ask AI");
    await expect(input).toBeFocused();
    await input.fill(customer);
    const option = dialog.getByRole("button", { name: new RegExp(`^${customer}`) });
    await expect(option).toBeVisible();
    await expect(dialog.getByText("Customers", { exact: true })).toBeVisible();
    // Enter opens the best match; "Ask AI" comes after the matches.
    await input.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/customers/${cid}$`));
    await expect(dialog).toBeHidden();

    await page.keyboard.press("ControlOrMeta+k");
    await input.fill(product);
    await expect(dialog.getByRole("button", { name: new RegExp(`^${product}`) })).toContainText("Rs 321");
    await expect(dialog.getByText("Products", { exact: true })).toBeVisible();
    await input.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/products/${pid}$`));

    // the sidebar Search button opens it too; Escape closes
    await page.getByRole("button", { name: /^Search/ }).click();
    await expect(dialog).toBeVisible();
    await input.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("finds a bill by customer name and a 'New sale' action", async ({ page }) => {
    await login(page);
    const tag = uid();
    const customer = `Billsearch ${tag}`;
    const saleId = await createSale(page, { customer, lines: [{ name: `Item ${tag}`, qty: 1, price: 10 }] });
    await page.keyboard.press("ControlOrMeta+k");
    const dialog = page.getByRole("dialog", { name: "Search" });
    await dialog.getByRole("textbox").fill(customer);
    const bill = dialog.getByRole("button", { name: new RegExp(`INV-\\d+ · ${customer}`) });
    await expect(bill).toBeVisible();
    await bill.click();
    await expect(page).toHaveURL(new RegExp(`/sales/${saleId}$`));

    await page.keyboard.press("ControlOrMeta+k");
    await dialog.getByRole("textbox").fill("new sale");
    await dialog.getByRole("button", { name: "New sale", exact: true }).click();
    await expect(page).toHaveURL(/\/sales\/new$/);
  });

  test("New customer action from the palette opens the form", async ({ page }) => {
    await login(page);
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("dialog", { name: "Search" }).getByRole("button", { name: "New customer", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "New customer" })).toBeVisible();
  });
});
