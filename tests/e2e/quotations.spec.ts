import { createProduct, expect, login, productStock, test, uid, escape } from "./helpers";
import { addDays } from "./dates";

test.describe("quotations", () => {
  test("create for a new customer, convert to sale with partial payment, cannot convert twice", async ({ page, context }) => {
    await login(page);
    const tag = uid();
    const product = `Curtain ${tag}`;
    const pid = await createProduct(page, { name: product, price: 900, stock: 10 });
    const customer = `Quote Person ${tag}`;

    await page.goto("/quotations/new");
    await page.getByRole("combobox", { name: "Customer" }).fill(customer);
    await page.getByRole("combobox", { name: "Item 1" }).fill(product);
    await page.getByRole("option", { name: new RegExp(`^${escape(product)}`) }).click();
    await page.getByLabel("Quantity 1").fill("3");
    await expect(page.getByTestId("bill-total")).toHaveText("Rs 2,700");
    await expect(page.getByLabel("Valid until")).toHaveValue(addDays(15));
    await expect(page.getByLabel("Paid now (Rs)")).toHaveCount(0);
    await page.getByRole("button", { name: "Save quotation" }).click();
    await expect(page).toHaveURL(/\/quotations\/\d+$/);
    const heading = page.getByRole("heading", { name: /QT-\d+/ });
    await expect(heading).toContainText("Open");
    const qtNumber = (await heading.textContent())!.match(/QT-\d+/)![0];
    await expect(page.getByText(customer)).toBeVisible();
    await expect(page.getByText("Total", { exact: true }).locator("..")).toContainText("Rs 2,700");
    // a quotation does not touch stock
    const qUrl = page.url();
    await expect(await productStock(page, pid)).toHaveText("10 pcs");

    // quotation PDF
    const pdf = await page.request.get(`/api/pdf/quotation/${qUrl.split("/").pop()}`);
    expect(pdf.headers()["content-type"]).toBe("application/pdf");

    // A second tab still showing the open quotation
    const other = await context.newPage();
    await other.goto(qUrl);
    await expect(other.getByRole("button", { name: "Convert to sale" })).toBeVisible();

    await page.goto(qUrl);
    await page.getByRole("button", { name: "Convert to sale" }).click();
    const dialog = page.getByRole("dialog", { name: "Convert to sale" });
    await expect(dialog.getByText("This creates a sale for Rs 2,700")).toBeVisible();
    await expect(dialog.getByLabel("Paid now (Rs)")).toHaveValue("2700");
    await dialog.getByLabel("Paid now (Rs)").fill("1000");
    await dialog.getByRole("button", { name: "Convert to sale" }).click();
    await expect(page).toHaveURL(/\/sales\/\d+$/);
    await expect(page.getByRole("heading", { name: /INV-\d+/ })).toContainText("Partly paid");
    await expect(page.getByTestId("sale-due")).toHaveText("Rs 1,700");
    await expect(page.getByText(`From quotation ${qtNumber}`)).toBeVisible();
    await expect(page.getByRole("link", { name: customer })).toBeVisible();
    const saleNumber = (await page.getByRole("heading", { name: /INV-\d+/ }).textContent())!.match(/INV-\d+/)![0];

    await expect(await productStock(page, pid)).toHaveText("7 pcs");

    await page.goto(qUrl);
    await expect(page.getByRole("heading", { name: /QT-\d+/ })).toContainText("Sold");
    await expect(page.getByRole("button", { name: "Convert to sale" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: `Open sale ${saleNumber}` })).toBeVisible();

    // the stale tab tries to convert again: refused
    await other.getByRole("button", { name: "Convert to sale" }).click();
    await other.getByRole("dialog").getByRole("button", { name: "Convert to sale" }).click();
    await expect(other.getByRole("alert").filter({ hasText: "This quotation is already a sale" })).toBeVisible();
    await expect(await productStock(page, pid)).toHaveText("7 pcs");

    // customer khata owes 1,700
    await page.goto("/customers");
    await page.getByRole("link", { name: customer }).click();
    await expect(page.getByTestId("customer-balance")).toHaveText("Rs 1,700");

    // list filter
    await page.goto(`/quotations?filter=converted&q=${encodeURIComponent(customer)}`);
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(page.locator("tbody tr")).toContainText("Sold");
    await page.goto(`/quotations?filter=open&q=${encodeURIComponent(customer)}`);
    await expect(page.locator("tbody tr")).toHaveCount(0);
  });

  test("cancel an open quotation", async ({ page }) => {
    await login(page);
    const tag = uid();
    await page.goto("/quotations/new");
    await page.getByRole("combobox", { name: "Customer" }).fill(`Cancel Quote ${tag}`);
    await page.getByRole("combobox", { name: "Item 1" }).fill(`Quoteitem ${tag}`);
    await page.getByLabel("Rate 1").fill("50");
    await page.getByLabel("Quantity 1").fill("2");
    await page.getByLabel("Bill discount").fill("10");
    await expect(page.getByTestId("bill-total")).toHaveText("Rs 90");
    await page.getByRole("button", { name: "Save quotation" }).click();
    await expect(page.getByRole("heading", { name: /QT-\d+/ })).toContainText("Open");
    await expect(page.getByText("Discount", { exact: true }).locator("..")).toContainText("-Rs 10");
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Yes" }).click();
    await expect(page.getByRole("heading", { name: /QT-\d+/ })).toContainText("Cancelled");
    await expect(page.getByRole("button", { name: "Convert to sale" })).toHaveCount(0);
  });

  test("quotation with no items cannot be saved", async ({ page }) => {
    await login(page);
    await page.goto("/quotations/new");
    await page.getByRole("combobox", { name: "Customer" }).fill(`Empty Quote ${uid()}`);
    await page.getByRole("button", { name: "Save quotation" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Add at least one item" })).toBeVisible();
    await expect(page).toHaveURL(/\/quotations\/new$/);
  });
});
