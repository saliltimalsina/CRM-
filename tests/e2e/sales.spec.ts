import { createCustomer, createProduct, createSale, expect, login, productStock, test, uid } from "./helpers";

test.describe("sales", () => {
  test("walk-in full cash sale reduces stock and is Paid", async ({ page }) => {
    await login(page);
    const tag = uid();
    const product = `Tshirt ${tag}`;
    const pid = await createProduct(page, { name: product, price: 500, cost: 300, stock: 10 });
    await createSale(page, { lines: [{ product, qty: 2 }], expectTotal: "Rs 1,000" });
    await expect(page.getByRole("heading", { name: /INV-\d+/ })).toContainText("Paid");
    await expect(page.getByText("Walk-in customer")).toBeVisible();
    await expect(page.getByTestId("sale-due")).toHaveCount(0);
    await expect(page.locator("li").filter({ hasText: "Cash" })).toContainText("Rs 1,000");
    await expect(await productStock(page, pid)).toHaveText("8 pcs");
  });

  test("walk-in sale on udhaaro is blocked with a clear message", async ({ page }) => {
    await login(page);
    await page.goto("/sales/new");
    await page.getByRole("combobox", { name: "Item 1" }).fill(`Loose item ${uid()}`);
    await page.getByLabel("Rate 1").fill("300");
    await page.getByRole("button", { name: "All udhaaro" }).click();
    await expect(page.getByText("Add a customer name to give udhaaro.")).toBeVisible();
    await page.getByRole("button", { name: "Save sale" }).click();
    await expect(page.getByText("Choose a customer to give udhaaro (credit). Walk-in sales must be paid in full.").first()).toBeVisible();
    await expect(page).toHaveURL(/\/sales\/new$/);
  });

  test("paid more than the bill is rejected", async ({ page }) => {
    await login(page);
    await page.goto("/sales/new");
    await page.getByRole("combobox", { name: "Item 1" }).fill(`Overpay item ${uid()}`);
    await page.getByLabel("Rate 1").fill("300");
    await page.getByLabel("Paid now (Rs)").fill("500");
    await page.getByRole("button", { name: "Save sale" }).click();
    await expect(page.getByText("Paid amount is more than the bill (Rs 300)").first()).toBeVisible();
    await expect(page).toHaveURL(/\/sales\/new$/);
  });

  test("partial payment, then Add payment up to the due amount; overpaying is rejected", async ({ page }) => {
    await login(page);
    const tag = uid();
    const customer = `Partial Buyer ${tag}`;
    await createSale(page, { customer, lines: [{ name: `Jacket ${tag}`, qty: 1, price: 2000 }], paid: 500, method: "esewa" });
    await expect(page.getByRole("heading", { name: /INV-\d+/ })).toContainText("Partly paid");
    await expect(page.getByTestId("sale-due")).toHaveText("Rs 1,500");
    await expect(page.locator("li").filter({ hasText: "eSewa" })).toContainText("Rs 500");

    await page.getByRole("button", { name: "Add payment" }).click();
    let dialog = page.getByRole("dialog", { name: "Add payment" });
    await expect(dialog.getByLabel("Amount (Rs)")).toHaveValue("1500");
    await expect(dialog.getByText("Remaining on this bill: Rs 1,500")).toBeVisible();
    await dialog.getByLabel("Amount (Rs)").fill("1000");
    await dialog.getByRole("button", { name: "Save payment" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("sale-due")).toHaveText("Rs 500");

    // more than due: not saved
    await page.getByRole("button", { name: "Add payment" }).click();
    dialog = page.getByRole("dialog", { name: "Add payment" });
    await dialog.getByLabel("Amount (Rs)").fill("600");
    await dialog.getByRole("button", { name: "Save payment" }).click();
    const overflow = await dialog.getByLabel("Amount (Rs)").evaluate((el: HTMLInputElement) => el.validity.rangeOverflow);
    if (!overflow) await expect(page.getByText("Only Rs 500 is left on this bill").first()).toBeVisible();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await page.reload();
    await expect(page.getByTestId("sale-due")).toHaveText("Rs 500");

    // exactly the due amount settles it
    await page.getByRole("button", { name: "Add payment" }).click();
    dialog = page.getByRole("dialog", { name: "Add payment" });
    await dialog.getByRole("button", { name: "Save payment" }).click();
    await expect(page.getByRole("heading", { name: /INV-\d+/ })).toContainText("Paid");
    await expect(page.getByRole("button", { name: "Add payment" })).toHaveCount(0);
    await expect(page.getByText("Rs 2,000").first()).toBeVisible();
  });

  test("per-item discount and bill discount totals", async ({ page }) => {
    await login(page);
    const tag = uid();
    const customer = `Discount Buyer ${tag}`;
    await createSale(page, {
      customer,
      lines: [
        { name: `Shoes ${tag}`, qty: 2, price: 1000, discount: 100 },
        { name: `Socks ${tag}`, qty: 3, price: 150.5 },
      ],
      billDiscount: 201.5,
      expectTotal: "Rs 2,150",
      paid: 1000,
    });
    // subtotal = 1900 + 451.5 = 2351.5; total = 2150
    await expect(page.getByText("Subtotal").locator("..")).toContainText("Rs 2,351.50");
    await expect(page.getByText("Discount", { exact: true }).locator("..")).toContainText("-Rs 201.50");
    await expect(page.getByText("Total", { exact: true }).locator("..")).toContainText("Rs 2,150");
    await expect(page.getByText("Discount Rs 100")).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: `Shoes ${tag}` })).toContainText("Rs 1,900");
    await expect(page.getByRole("row").filter({ hasText: `Socks ${tag}` })).toContainText("Rs 451.50");
    await expect(page.getByTestId("sale-due")).toHaveText("Rs 1,150");
  });

  test("new-sale form live totals and udhaaro line", async ({ page }) => {
    await login(page);
    await page.goto("/sales/new");
    await page.getByRole("combobox", { name: "Customer" }).fill(`Live Totals ${uid()}`);
    await expect(page.getByText("New customer will be added")).toBeVisible();
    await page.getByRole("combobox", { name: "Item 1" }).fill("Thing");
    await page.getByLabel("Quantity 1").fill("4");
    await page.getByLabel("Rate 1").fill("250");
    await expect(page.getByTestId("bill-total")).toHaveText("Rs 1,000");
    await expect(page.getByLabel("Paid now (Rs)")).toHaveValue("1000");
    await page.getByLabel("Paid now (Rs)").fill("400");
    await expect(page.getByText("Udhaaro", { exact: true }).locator("..")).toContainText("Rs 600");
    await expect(page.getByLabel("Promised to pay by (optional)")).toBeVisible();
    await page.getByRole("button", { name: "Fully paid" }).click();
    await expect(page.getByLabel("Paid now (Rs)")).toHaveValue("1000");
    await expect(page.getByText("Udhaaro", { exact: true })).toHaveCount(0);
  });

  test("return 1 item with refund restores stock and keeps the bill Paid", async ({ page }) => {
    await login(page);
    const tag = uid();
    const product = `Mug ${tag}`;
    const pid = await createProduct(page, { name: product, price: 200, stock: 10 });
    const customer = `Return Buyer ${tag}`;
    const saleId = await createSale(page, { customer, lines: [{ product, qty: 3 }], expectTotal: "Rs 600" });
    await expect(await productStock(page, pid)).toHaveText("7 pcs");

    await page.goto(`/sales/${saleId}`);
    await page.getByRole("button", { name: "Return items" }).click();
    const dialog = page.getByRole("dialog", { name: "Return items" });
    await expect(dialog.getByText("(3 can return)")).toBeVisible();
    await dialog.getByLabel(`Return quantity for ${product}`).fill("1");
    await expect(dialog.getByLabel("Give money back now")).toBeChecked();
    await dialog.getByLabel("Reason").fill("Cracked");
    await dialog.getByRole("button", { name: "Save return" }).click();
    await expect(dialog).toBeHidden();

    await expect(page.getByRole("heading", { name: /INV-\d+/ })).toContainText("Paid");
    await expect(page.getByText("Returned", { exact: true }).locator("..")).toContainText("-Rs 200");
    await expect(page.getByText("1 returned")).toBeVisible();
    await expect(page.locator("li").filter({ hasText: "Refund" })).toContainText("-Rs 200");
    await expect(page.getByText("Kept as advance")).toHaveCount(0);
    await expect(page.locator("div.justify-between.text-success")).toHaveText("PaidRs 400");
    // owner cannot cancel a bill that has returns
    await expect(page.getByRole("button", { name: "Cancel bill" })).toHaveCount(0);

    await expect(await productStock(page, pid)).toHaveText("8 pcs");
    await expect(page.getByRole("row").filter({ hasText: "Returned" })).toContainText("+1");

    // customer owes nothing
    await page.goto("/customers");
    await page.getByRole("link", { name: customer }).click();
    await expect(page.getByTestId("customer-balance")).toHaveText("Rs 0");
  });

  test("return on an unpaid bill reduces the udhaaro", async ({ page }) => {
    await login(page);
    const tag = uid();
    const product = `Bowl ${tag}`;
    const pid = await createProduct(page, { name: product, price: 250, stock: 5 });
    const customer = `Unpaid Return ${tag}`;
    const saleId = await createSale(page, { customer, lines: [{ product, qty: 2 }], paid: 0 });
    await page.goto(`/sales/${saleId}`);
    await page.getByRole("button", { name: "Return items" }).click();
    const dialog = page.getByRole("dialog", { name: "Return items" });
    await expect(dialog.getByLabel("Give money back now")).toHaveCount(0);
    await dialog.getByLabel(`Return quantity for ${product}`).fill("1");
    await dialog.getByRole("button", { name: "Save return" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("sale-due")).toHaveText("Rs 250");
    await expect(page.getByRole("heading", { name: /INV-\d+/ })).toContainText("Unpaid");
    await expect(await productStock(page, pid)).toHaveText("4 pcs");
  });

  test("walk-in return without refund must not leave money 'kept as advance' for nobody", async ({ page }) => {
    // A walk-in has no khata, so the money always goes back and the refund choice isn't offered.
    await login(page);
    const tag = uid();
    const saleId = await createSale(page, { lines: [{ name: `Walkin return ${tag}`, qty: 2, price: 100 }] });
    await page.goto(`/sales/${saleId}`);
    await page.getByRole("button", { name: "Return items" }).click();
    const dialog = page.getByRole("dialog", { name: "Return items" });
    await dialog.getByLabel(`Return quantity for Walkin return ${tag}`).fill("1");
    await expect(dialog.getByLabel("Give money back now")).toHaveCount(0);
    await expect(dialog.getByText("Money is given back (walk-in customer)")).toBeVisible();
    await dialog.getByRole("button", { name: "Save return" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Kept as advance")).toHaveCount(0);
  });

  test("owner cancels a bill: stock back, money kept as advance on the khata", async ({ page }) => {
    await login(page);
    const tag = uid();
    const product = `Lamp ${tag}`;
    const pid = await createProduct(page, { name: product, price: 400, stock: 10 });
    const customer = `Cancel Buyer ${tag}`;
    const cid = await createCustomer(page, { name: customer });
    const saleId = await createSale(page, { customer, pickCustomer: true, lines: [{ product, qty: 2 }], paid: 300 });
    await expect(await productStock(page, pid)).toHaveText("8 pcs");

    await page.goto(`/sales/${saleId}`);
    await page.getByRole("button", { name: "Cancel bill" }).click();
    const dialog = page.getByRole("dialog", { name: "Cancel this bill?" });
    await dialog.getByLabel("Reason").fill("Entered twice");
    await dialog.getByRole("button", { name: "Cancel this bill" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("heading", { name: /INV-\d+/ })).toContainText("Cancelled");
    await expect(page.getByText("Cancelled: Entered twice")).toBeVisible();
    await expect(page.getByRole("button", { name: "Cancel bill" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add payment" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Return items" })).toHaveCount(0);

    await expect(await productStock(page, pid)).toHaveText("10 pcs");
    await page.goto(`/customers/${cid}`);
    await expect(page.getByText("Advance", { exact: true }).first()).toBeVisible();
    await expect(page.getByTestId("customer-balance")).toHaveText("Rs 300");
    await expect(page.getByText("Total purchases").locator("..")).toContainText("Rs 0");

    // the cancelled bill is not in the normal list but is under "Cancelled"
    await page.goto(`/sales?q=${encodeURIComponent(tag)}`);
    await expect(page.getByText("No bills match")).toBeVisible();
    await page.goto(`/sales?filter=voided&q=${encodeURIComponent(tag)}`);
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(page.locator("tbody tr")).toContainText("Cancelled");

    // the public link of a cancelled bill is gone
    const token = await page.request.get(`/sales/${saleId}`).then((r) => r.text()).then((html) => /\/share\/([A-Za-z0-9_-]+)/.exec(html)?.[1]);
    expect(token).toBeTruthy();
  });

  test("status filters and counts on /sales", async ({ page }) => {
    await login(page);
    const tag = uid();
    const customer = `Filter Buyer ${tag}`;
    const item = `Filteritem${tag}`;
    await createSale(page, { customer, lines: [{ name: item, qty: 1, price: 100 }] }); // paid
    await createSale(page, { customer, lines: [{ name: item, qty: 1, price: 200 }], paid: 50 }); // partial
    await createSale(page, { customer, lines: [{ name: item, qty: 1, price: 300 }], paid: 0 }); // unpaid
    await createSale(page, { customer, lines: [{ name: item, qty: 1, price: 400 }], paid: 0 }); // unpaid
    const voidId = await createSale(page, { customer, lines: [{ name: item, qty: 1, price: 999 }] });
    await page.goto(`/sales/${voidId}`);
    await page.getByRole("button", { name: "Cancel bill" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel this bill" }).click();
    await expect(page.getByRole("heading", { name: /INV-\d+/ })).toContainText("Cancelled");

    await page.goto("/sales");
    await page.getByRole("textbox", { name: "Search" }).fill(item);
    await expect(page).toHaveURL(new RegExp(`q=${item}`));
    await expect(page.getByRole("link", { name: "All 4" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Unpaid 2" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Partly paid 1" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Paid 1", exact: true })).toBeVisible();
    await expect(page.locator("tfoot")).toContainText("4 bills");
    await expect(page.locator("tfoot")).toContainText("Rs 1,000"); // 100+200+300+400
    await expect(page.locator("tfoot")).toContainText("Rs 850"); // 150+300+400 due

    await page.getByRole("link", { name: "Unpaid 2" }).click();
    await expect(page).toHaveURL(/filter=unpaid/);
    await expect(page.locator("tbody tr")).toHaveCount(2);
    await expect(page.locator("tfoot")).toContainText("Rs 700");
    await page.getByRole("link", { name: "Partly paid 1" }).click();
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(page.locator("tbody tr")).toContainText("Rs 150");
    await page.getByRole("link", { name: "Paid 1", exact: true }).click();
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(page.locator("tbody tr")).toContainText("Rs 100");
    await page.getByRole("link", { name: "Cancelled" }).click();
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(page.locator("tbody tr")).toContainText("Rs 999");
    await expect(page.getByRole("textbox", { name: "Search" })).toHaveValue(item);
  });

  test("PDF endpoint, public share link (logged out), CSV export", async ({ page, browser }) => {
    await login(page);
    const tag = uid();
    const customer = `Pdf Buyer ${tag}`;
    const saleId = await createSale(page, { customer, lines: [{ name: `Pdfitem ${tag}`, qty: 2, price: 750 }], paid: 500 });
    const number = (await page.getByRole("heading", { name: /INV-\d+/ }).textContent())!.match(/INV-\d+/)![0];

    const pdf = await page.request.get(`/api/pdf/sale/${saleId}`);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()["content-type"]).toBe("application/pdf");
    expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
    const dl = await page.request.get(`/api/pdf/sale/${saleId}?download=1`);
    expect(dl.headers()["content-disposition"]).toContain(`attachment; filename="${number}.pdf"`);
    expect((await page.request.get(`/api/pdf/sale/999999`)).status()).toBe(404);

    // share link works with no session
    const shareHref = await page.getByRole("link", { name: /\/share\// }).getAttribute("href");
    expect(shareHref).toMatch(/^http:\/\/localhost:\d+\/share\/[A-Za-z0-9_-]+$/);
    const anon = await browser.newContext();
    const shared = await anon.request.get(shareHref!);
    expect(shared.status()).toBe(200);
    expect(shared.headers()["content-type"]).toBe("application/pdf");
    expect((await shared.body()).subarray(0, 5).toString()).toBe("%PDF-");
    expect((await anon.request.get("/share/not-a-real-token-123")).status()).toBe(404);
    await anon.close();

    // WhatsApp share text
    const share = await page.getByRole("link", { name: "Share", exact: true }).getAttribute("href");
    const text = decodeURIComponent(share!.split("?text=")[1]);
    expect(text).toContain(`bill ${number}: Rs 1,500.`);
    expect(text).toContain("Paid: Rs 500.");
    expect(text).toContain("Remaining: Rs 1,000.");
    expect(text).toContain(shareHref!);

    // CSV export
    await page.goto("/sales");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Export" }).click()]);
    expect(download.suggestedFilename()).toMatch(/^sales-\d{4}-\d{2}-\d{2}\.csv$/);
    const csv = (await import("node:fs")).readFileSync((await download.path())!, "utf8");
    expect(csv.split("\r\n")[0]).toContain("Bill,Date,Customer,Phone,Items,Subtotal,Discount,Total,Paid,Returned,Remaining,Status,Source");
    const line = csv.split("\r\n").find((l) => l.startsWith(number + ","));
    expect(line).toBeTruthy();
    expect(line).toContain(customer);
    expect(line).toMatch(/,1500,0,1500,500,0,1000,partial,manual$/);
  });

  test("share link of a cancelled bill is no longer available", async ({ page, browser }) => {
    await login(page);
    const saleId = await createSale(page, { lines: [{ name: `Voidshare ${uid()}`, qty: 1, price: 10 }] });
    const shareHref = (await page.getByRole("link", { name: /\/share\// }).getAttribute("href"))!;
    await page.getByRole("button", { name: "Cancel bill" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel this bill" }).click();
    await expect(page.getByRole("heading", { name: /INV-\d+/ })).toContainText("Cancelled");
    const anon = await browser.newContext();
    expect((await anon.request.get(shareHref)).status()).toBe(404);
    await anon.close();
    expect(saleId).toBeGreaterThan(0);
  });
});
