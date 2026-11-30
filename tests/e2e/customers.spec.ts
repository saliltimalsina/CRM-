import { addDays } from "./dates";
import { createCustomer, createProduct, createSale, expect, login, money, phone, rs, test, uid } from "./helpers";

test.describe("customers", () => {
  test("create with phone; duplicate phone is rejected", async ({ page }) => {
    await login(page);
    const name = `Gita Customer ${uid()}`;
    const mobile = phone();
    await createCustomer(page, { name, phone: mobile });
    await expect(page.getByRole("link", { name: mobile })).toHaveAttribute("href", `tel:${mobile}`);

    await page.goto("/customers?new=1");
    const dialog = page.getByRole("dialog", { name: "New customer" });
    await dialog.getByLabel("Name").fill(`Other ${uid()}`);
    await dialog.getByLabel("Mobile number").fill(mobile);
    await dialog.getByRole("button", { name: "Add customer" }).click();
    await expect(page.getByRole("alert").filter({ hasText: `${name} already uses this phone number` })).toBeVisible();
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/\/customers(\?|$)/);
  });

  test("editing a phone to one another customer uses is rejected", async ({ page }) => {
    await login(page);
    const first = `Dup One ${uid()}`;
    const mobile = phone();
    await createCustomer(page, { name: first, phone: mobile });
    await createCustomer(page, { name: `Dup Two ${uid()}`, phone: phone() });
    await page.getByRole("button", { name: "Edit" }).click();
    const dialog = page.getByRole("dialog", { name: /^Edit / });
    await dialog.getByLabel("Mobile number").fill(mobile);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("alert").filter({ hasText: `${first} already uses this phone number` })).toBeVisible();
  });

  test("late promise shows Late tag, Late filter, search, WhatsApp reminder", async ({ page }) => {
    await login(page);
    const tag = uid();
    const productName = `Kurta ${tag}`;
    await createProduct(page, { name: productName, price: 1500, stock: 20 });
    const name = `Late Payer ${tag}`;
    const mobile = phone();
    const id = await createCustomer(page, { name, phone: mobile });
    await createSale(page, { customer: name, pickCustomer: true, lines: [{ product: productName, qty: 2 }], paid: 0, expectTotal: "Rs 3,000" });
    await expect(page.getByTestId("sale-due")).toHaveText("Rs 3,000");

    await page.goto(`/customers/${id}`);
    await page.getByRole("button", { name: "Edit" }).click();
    const dialog = page.getByRole("dialog", { name: `Edit ${name}` });
    const yesterday = addDays(-1);
    await dialog.getByLabel("Promised to pay by").fill(yesterday);
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Late payment", { exact: true })).toBeVisible();
    await expect(page.getByText(/^Promised to pay by /)).toBeVisible();

    // List: Late tag + filter
    await page.goto("/customers");
    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row.getByText("Late", { exact: true })).toBeVisible();
    await expect(row.getByRole("cell").nth(3)).toHaveText("Rs 3,000");
    await page.getByRole("link", { name: /^Late \d+$/ }).click();
    await expect(page).toHaveURL(/filter=overdue/);
    await expect(page.getByRole("row").filter({ hasText: name })).toBeVisible();

    // WhatsApp reminder uses the 977 country code
    const remind = page.getByRole("link", { name: `Remind ${name} on WhatsApp` });
    await expect(remind).toHaveAttribute("href", new RegExp(`^https://wa\\.me/977${mobile}\\?text=`));
    const href = (await remind.getAttribute("href"))!;
    expect(decodeURIComponent(href.split("?text=")[1])).toContain("Rs 3,000");

    // Customer page reminders: WhatsApp with 977, SMS from the owner's phone, and the khata link in the text
    await page.goto(`/customers/${id}`);
    const whatsapp = page.getByRole("link", { name: `Remind ${name} on WhatsApp` });
    await expect(whatsapp).toHaveAttribute("href", new RegExp(`^https://wa\\.me/977${mobile}\\?`));
    expect(decodeURIComponent((await whatsapp.getAttribute("href"))!)).toMatch(/\/k\/[\w-]+/);
    await expect(page.getByRole("link", { name: `Remind ${name} on SMS` })).toHaveAttribute("href", new RegExp(`^sms:\\+977${mobile}\\?body=`));

    // Search filter (debounced, lives in the URL)
    await page.goto("/customers");
    await page.getByRole("textbox", { name: "Search" }).fill(tag);
    await expect(page).toHaveURL(new RegExp(`q=${tag}`));
    await expect(page.getByRole("row").filter({ hasText: name })).toBeVisible();
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await page.getByRole("textbox", { name: "Search" }).fill(`zzz-no-match-${tag}`);
    await expect(page.getByText("No customers match")).toBeVisible();
    // search by phone
    await page.getByRole("textbox", { name: "Search" }).fill(mobile);
    await expect(page.locator("tbody tr")).toHaveCount(1);
  });

  test("a future promise date is not late", async ({ page }) => {
    await login(page);
    const tag = uid();
    const name = `Future Promise ${tag}`;
    const id = await createCustomer(page, { name });
    await createSale(page, { customer: name, pickCustomer: true, lines: [{ name: `Thing ${tag}`, qty: 1, price: 100 }], paid: 0 });
    await page.goto(`/customers/${id}`);
    await page.getByRole("button", { name: "Edit" }).click();
    const dialog = page.getByRole("dialog", { name: `Edit ${name}` });
    await dialog.getByLabel("Promised to pay by").fill(addDays(3));
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Unpaid", { exact: true })).toBeVisible();
    await page.goto("/customers?filter=overdue");
    await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(0);
  });

  test("khata running balance, Bills tab, and removal rules", async ({ page }) => {
    await login(page);
    const tag = uid();
    const productName = `Saree ${tag}`;
    await createProduct(page, { name: productName, price: 3000, stock: 10 });
    const name = `Khata Person ${tag}`;
    const id = await createCustomer(page, { name });

    // 1) Rs 3,000 all udhaaro
    const sale1 = await createSale(page, { customer: name, pickCustomer: true, lines: [{ product: productName, qty: 1 }], paid: 0 });
    // 2) payment Rs 1,000 on the khata
    await page.goto(`/customers/${id}`);
    await page.getByRole("button", { name: "Receive payment" }).click();
    const pay = page.getByRole("dialog", { name: `Payment from ${name}` });
    await expect(pay.getByLabel("Amount received (Rs)")).toHaveValue("3000");
    await pay.getByLabel("Amount received (Rs)").fill("1000");
    await expect(pay.getByText("Remaining after this")).toBeVisible();
    await expect(pay.getByText("Rs 2,000")).toBeVisible();
    await pay.getByRole("button", { name: "Save payment" }).click();
    await expect(page.getByTestId("customer-balance")).toHaveText("Rs 2,000");
    // 3) Rs 600 bill, Rs 100 paid now
    const sale2 = await createSale(page, { customer: name, pickCustomer: true, lines: [{ name: `Ribbon ${tag}`, qty: 2, price: 300 }], paid: 100 });

    await page.goto(`/customers/${id}`);
    await expect(page.getByTestId("customer-balance")).toHaveText("Rs 2,500");
    await expect(page.getByText("Total purchases").locator("..")).toContainText("Rs 3,600");

    // Khata: every row's balance = previous balance + bought - paid; top row = current balance
    const rows = page.locator("tbody tr");
    await expect(rows).toHaveCount(4);
    const data = await rows.evaluateAll((trs) => trs.map((tr) => Array.from(tr.querySelectorAll("td")).map((td) => td.textContent ?? "")));
    const chronological = data.reverse();
    let running = 0;
    for (const cells of chronological) {
      running += money(cells[2]) - money(cells[3]);
      expect(money(cells[4]), `running balance in row "${cells[1]}"`).toBe(running);
    }
    expect(running).toBe(2500);
    await expect(rows.first().locator("td").nth(4)).toHaveText("Rs 2,500");

    // Bills tab
    await page.getByRole("link", { name: /^Bills/ }).click();
    await expect(page).toHaveURL(/tab=bills/);
    const bills = page.locator("tbody tr");
    await expect(bills).toHaveCount(2);
    const b1 = bills.filter({ has: page.locator(`a[href="/sales/${sale1}"]`) });
    const b2 = bills.filter({ has: page.locator(`a[href="/sales/${sale2}"]`) });
    await expect(b1).toContainText("Partly paid");
    await expect(b1.locator("td").nth(3)).toHaveText("Rs 3,000");
    await expect(b1.locator("td").nth(4)).toHaveText("Rs 2,000");
    await expect(b2).toContainText("Partly paid");
    await expect(b2.locator("td").nth(4)).toHaveText("Rs 500");

    // Remove is blocked while there is a balance
    await page.goto(`/customers/${id}`);
    await page.getByRole("button", { name: "Remove" }).click();
    await page.getByRole("button", { name: "Yes" }).click();
    await expect(page.getByRole("alert").filter({ hasText: `${name} still has a balance of Rs 2,500. Settle it first.` })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/customers/${id}$`));
    // The confirmation closes itself once the request is sent.
    await expect(page.getByRole("button", { name: "Yes" })).toHaveCount(0);

    // Settle and remove
    await page.getByRole("button", { name: "Receive payment" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Save payment" }).click();
    await expect(page.getByTestId("customer-balance")).toHaveText("Rs 0");
    await expect(page.getByText("Settled", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Remove" }).click();
    await page.getByRole("button", { name: "Yes" }).click();
    await expect(page).toHaveURL(/\/customers$/);
    await expect(page.getByRole("link", { name: new RegExp(name) })).toHaveCount(0);
  });

  test("payment larger than the balance is kept as advance", async ({ page }) => {
    await login(page);
    const tag = uid();
    const name = `Advance Payer ${tag}`;
    const id = await createCustomer(page, { name });
    await createSale(page, { customer: name, pickCustomer: true, lines: [{ name: `Cap ${tag}`, qty: 1, price: 500 }], paid: 0 });
    await page.goto(`/customers/${id}`);
    await page.getByRole("button", { name: "Receive payment" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Amount received (Rs)").fill("800");
    await expect(dialog.getByText("Advance after this")).toBeVisible();
    await dialog.getByRole("button", { name: "Save payment" }).click();
    await expect(page.getByTestId("customer-balance")).toHaveText(rs(300));
    await expect(page.getByText("Advance", { exact: true }).first()).toBeVisible();
    await page.goto("/customers");
    await expect(page.getByRole("row").filter({ hasText: name })).toContainText("Advance Rs 300");

    // The advance pays the next udhaaro bill automatically
    const sale = await createSale(page, { customer: name, pickCustomer: true, lines: [{ name: `Belt ${tag}`, qty: 1, price: 1000 }], paid: 0 });
    await expect(page.getByTestId("sale-due")).toHaveText("Rs 700");
    await expect(page.getByText("From advance")).toBeVisible();
    await page.goto(`/customers/${id}`);
    await expect(page.getByTestId("customer-balance")).toHaveText("Rs 700");
    expect(sale).toBeGreaterThan(0);
  });
});
