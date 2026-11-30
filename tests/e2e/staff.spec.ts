import { createCustomer, createProduct, createSale, expect, login, loginAs, phone, stat, test, uid } from "./helpers";

test.describe("staff role", () => {
  test("owner adds staff; staff sees no cost/profit/remove/cancel; turning access off blocks login", async ({ page, browser }) => {
    await login(page);
    const tag = uid();
    const staffName = `Hari Staff ${tag}`;
    const staffPhone = phone();
    const staffPass = "staffpass1";

    // data the staff will look at
    const product = `Staffview ${tag}`;
    const pid = await createProduct(page, { name: product, price: 500, cost: 320, stock: 9 });
    const customer = `Staff Customer ${tag}`;
    const cid = await createCustomer(page, { name: customer });
    const saleId = await createSale(page, { customer, pickCustomer: true, lines: [{ product, qty: 1 }], paid: 0 });
    await page.goto("/expenses?new=1");
    const exp = page.getByRole("dialog", { name: "New expense" });
    await exp.getByLabel("Category").fill("Tea & snacks");
    await exp.getByLabel("Amount (Rs)").fill("40");
    await exp.getByLabel("Note").fill(`staffexp ${tag}`);
    await exp.getByRole("button", { name: "Save expense" }).click();
    await expect(exp).toBeHidden();

    // owner adds staff
    await page.goto("/settings");
    await page.getByRole("button", { name: "Add person" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a person" });
    await dialog.getByLabel("Name").fill(staffName);
    await dialog.getByLabel("Mobile number").fill(staffPhone);
    await dialog.getByLabel("Password").fill(staffPass);
    await expect(dialog.getByLabel("Access")).toHaveValue("staff");
    await dialog.getByRole("button", { name: "Add person" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(`${staffName} can now log in`)).toBeVisible();
    const staffRow = page.locator("li").filter({ hasText: staffName });
    await expect(staffRow.getByText("Staff", { exact: true })).toBeVisible();

    // duplicate phone is refused
    await page.getByRole("button", { name: "Add person" }).click();
    await dialog.getByLabel("Name").fill("Someone else");
    await dialog.getByLabel("Mobile number").fill(staffPhone);
    await dialog.getByLabel("Password").fill("whatever1");
    await dialog.getByRole("button", { name: "Add person" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "This phone number is already registered" })).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();

    // staff logs in
    const staffCtx = await browser.newContext();
    const staff = await staffCtx.newPage();
    await loginAs(staff, staffPhone, staffPass);
    await expect(staff.getByRole("heading", { name: /Good (morning|afternoon|evening), Hari/ })).toBeVisible();
    await expect(staff.getByText("Staff", { exact: true })).toBeVisible();
    await expect(stat(staff, "Expenses today")).toBeVisible();
    await expect(staff.getByText(/Profit today/)).toHaveCount(0);

    // products: no Cost column, no cost on product page, no Remove
    await staff.goto(`/products?q=${encodeURIComponent(product)}`);
    await expect(staff.getByRole("columnheader", { name: "Price" })).toBeVisible();
    await expect(staff.getByRole("columnheader", { name: "Cost" })).toHaveCount(0);
    await expect(staff.getByRole("row").filter({ hasText: product })).not.toContainText("Rs 320");
    await staff.goto(`/products/${pid}`);
    await expect(staff.getByText("Cost price")).toHaveCount(0);
    await expect(staff.getByText(/margin/)).toHaveCount(0);
    await expect(staff.getByRole("button", { name: "Remove" })).toHaveCount(0);
    // staff edits the price; cost must be preserved
    await staff.getByRole("button", { name: "Edit" }).click();
    const edit = staff.getByRole("dialog", { name: `Edit ${product}` });
    await expect(edit.getByLabel("Cost price (Rs)")).toHaveCount(0);
    await edit.getByLabel("Selling price (Rs)").fill("550");
    await edit.getByRole("button", { name: "Save" }).click();
    await expect(edit).toBeHidden();
    await expect(stat(staff, "Selling price")).toHaveText("Rs 550");

    // products CSV for staff has no cost
    const csv = await (await staff.request.get("/api/export/products")).text();
    expect(csv.split("\r\n")[0]).not.toContain("Cost");

    // reports: no profit
    await staff.goto("/reports?period=today");
    await expect(stat(staff, "Sales")).toBeVisible();
    await expect(staff.getByText("Gross profit")).toHaveCount(0);
    await expect(staff.getByText("Net profit")).toHaveCount(0);
    await expect(staff.getByRole("columnheader", { name: "Profit" })).toHaveCount(0);

    // customer: no Remove; sale: no Cancel bill; expenses: no Delete
    await staff.goto(`/customers/${cid}`);
    await expect(staff.getByRole("heading", { name: customer })).toBeVisible();
    await expect(staff.getByRole("button", { name: "Remove" })).toHaveCount(0);
    await staff.goto(`/sales/${saleId}`);
    await expect(staff.getByRole("button", { name: "Add payment" })).toBeVisible();
    await expect(staff.getByRole("button", { name: "Cancel bill" })).toHaveCount(0);
    await staff.goto(`/expenses?q=staffexp ${tag}`);
    await expect(staff.getByRole("row").filter({ hasText: `staffexp ${tag}` })).toBeVisible();
    await expect(staff.getByRole("button", { name: "Delete" })).toHaveCount(0);

    // settings: no shop form, can't add people or turn anyone off
    await staff.goto("/settings");
    await expect(staff.getByLabel("Shop name")).toHaveCount(0);
    await expect(staff.getByRole("button", { name: "Add person" })).toHaveCount(0);
    await expect(staff.getByRole("button", { name: /Turn (off|on)/ })).toHaveCount(0);

    // owner sees the cost price kept after the staff edit
    await page.goto(`/products/${pid}`);
    await expect(stat(page, "Cost price")).toHaveText("Rs 320");
    await expect(stat(page, "Selling price")).toHaveText("Rs 550");

    // owner turns staff access off
    await page.goto("/settings");
    await staffRow.getByRole("button", { name: "Turn off" }).click();
    await staffRow.getByRole("button", { name: "Yes" }).click();
    await expect(staffRow.getByText("No access")).toBeVisible();
    await expect(staffRow.getByRole("button", { name: "Turn on" })).toBeVisible();

    // existing staff session no longer works
    await staff.goto("/customers");
    await expect(staff).toHaveURL(/\/login$/);
    // and staff can't log in
    await loginAs(staff, staffPhone, staffPass);
    await expect(staff.locator("form").getByRole("alert")).toBeVisible();
    await expect(staff).toHaveURL(/\/login$/);

    // turn back on: staff can log in again
    await staffRow.getByRole("button", { name: "Turn on" }).click();
    await staffRow.getByRole("button", { name: "Yes" }).click();
    await expect(staffRow.getByText("No access")).toHaveCount(0);
    await staffCtx.clearCookies();
    await loginAs(staff, staffPhone, staffPass);
    await expect(staff.getByRole("heading", { name: /Good (morning|afternoon|evening), Hari/ })).toBeVisible();
    await staffCtx.close();
  });

  test("turning access off ends the staff's existing sessions for good", async ({ page, browser }) => {
    // BUG: "Turn off" only makes currentUser() return null while users.active = 0; the session cookie is not revoked.
    // When the owner turns access back on, every old session (e.g. on a lost phone) silently works again.
    await login(page);
    const staffName = `Session Staff ${uid()}`;
    const staffPhone = phone();
    await page.goto("/settings");
    await page.getByRole("button", { name: "Add person" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a person" });
    await dialog.getByLabel("Name").fill(staffName);
    await dialog.getByLabel("Mobile number").fill(staffPhone);
    await dialog.getByLabel("Password").fill("staffpass1");
    await dialog.getByRole("button", { name: "Add person" }).click();
    await expect(dialog).toBeHidden();

    const ctx = await browser.newContext();
    const staff = await ctx.newPage();
    await loginAs(staff, staffPhone, "staffpass1");
    await expect(staff.getByRole("heading", { name: /Good (morning|afternoon|evening)/ })).toBeVisible();

    const row = page.locator("li").filter({ hasText: staffName });
    await row.getByRole("button", { name: "Turn off" }).click();
    await row.getByRole("button", { name: "Yes" }).click();
    await expect(row.getByText("No access")).toBeVisible();
    await row.getByRole("button", { name: "Turn on" }).click();
    await row.getByRole("button", { name: "Yes" }).click();
    await expect(row.getByText("No access")).toHaveCount(0);

    // the old device should have to log in again
    await staff.goto("/customers");
    await expect(staff).toHaveURL(/\/login$/);
    await ctx.close();
  });

  test("owner can't turn off their own access", async ({ page }) => {
    await login(page);
    await page.goto("/settings");
    const me = page.locator("li").filter({ hasText: "(you)" });
    await expect(me).toBeVisible();
    await expect(me.getByRole("button", { name: /Turn (off|on)/ })).toHaveCount(0);
  });
});
