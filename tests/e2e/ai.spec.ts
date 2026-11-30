import type { Page } from "@playwright/test";
import { createCustomer, createSale, expect, login, test, TINY_PNG } from "./helpers";

/** Letters-only unique tag, so the mock grammar (which splits on numbers) never misreads a name. */
function tag() {
  return (Date.now().toString(36) + Math.random().toString(36).slice(2, 5)).replace(/\d/g, (d) => "abcdefghij"[Number(d)]);
}

async function openAi(page: Page) {
  await page.getByRole("button", { name: /^Ask AI/ }).first().click();
  await expect(page.getByLabel("Message Khata AI")).toBeVisible();
}

async function ask(page: Page, text: string) {
  const box = page.getByLabel("Message Khata AI");
  await box.fill(text);
  await box.press("Enter");
}

const lastCard = (page: Page) => page.getByTestId("draft-card").last();

test.describe("AI panel (mock)", () => {
  test("opens with the Ask AI button and with Ctrl/Cmd+J, closes again", async ({ page }) => {
    await login(page);
    await openAi(page);
    await expect(page.getByText("What happened in the shop?")).toBeVisible();
    await expect(page.getByLabel("Message Khata AI")).toBeFocused();
    await page.getByRole("button", { name: "Close AI panel" }).click();
    await expect(page.getByLabel("Message Khata AI")).toHaveCount(0);

    await page.keyboard.press("ControlOrMeta+j");
    await expect(page.getByLabel("Message Khata AI")).toBeVisible();
    await page.keyboard.press("ControlOrMeta+j");
    await expect(page.getByLabel("Message Khata AI")).toHaveCount(0);
    await page.keyboard.press("Control+j");
    await expect(page.getByLabel("Message Khata AI")).toBeVisible();

    // the Send button is disabled with nothing to send
    await expect(page.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  });

  test("sale draft: edit qty and price, switch to All udhaaro, saved sale uses edited values", async ({ page }) => {
    await login(page);
    const t = tag();
    const customer = `Aisale ${t}`;
    await openAi(page);
    await ask(page, `sale ${customer}: 2 Gizmo${t} 400; paid 100 cash`);
    const card = lastCard(page);
    await expect(card).toBeVisible();
    await expect(card.getByText("New sale")).toBeVisible();
    await expect(card.getByLabel("Customer", { exact: true })).toHaveValue("new");
    await expect(card.getByLabel("New customer name")).toHaveValue(customer);
    await expect(card.getByLabel("Item 1 quantity")).toHaveValue("2");
    await expect(card.getByLabel("Item 1 price")).toHaveValue("200");
    await expect(card.getByText("Total").locator("..")).toContainText("Rs 400");
    await expect(card.getByLabel("Paid now")).toHaveValue("100");
    await expect(card.getByText("Udhaaro (remaining)").locator("..")).toContainText("Rs 300");

    await card.getByLabel("Item 1 quantity").fill("3");
    await card.getByLabel("Item 1 price").fill("250");
    await expect(card.getByText("Total").locator("..")).toContainText("Rs 750");
    await card.getByRole("button", { name: "All udhaaro" }).click();
    await expect(card.getByLabel("Paid now")).toHaveValue("0");
    await expect(card.getByText("Udhaaro (remaining)").locator("..")).toContainText("Rs 750");
    await card.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("New sale saved").last()).toBeVisible();
    await page.getByRole("link", { name: "Open", exact: true }).last().click();

    await expect(page).toHaveURL(/\/sales\/\d+$/);
    await expect(page.getByRole("heading", { name: /INV-\d+/ })).toContainText("Unpaid");
    await expect(page.getByRole("heading", { name: /INV-\d+/ })).toContainText("AI");
    await expect(page.getByTestId("sale-due")).toHaveText("Rs 750");
    const row = page.getByRole("row").filter({ hasText: `Gizmo${t}` });
    await expect(row).toContainText("3");
    await expect(row).toContainText("Rs 250");
    await expect(row).toContainText("Rs 750");
    await expect(page.getByRole("link", { name: customer })).toBeVisible();
  });

  test("editing quantity on a fully-paid draft keeps it fully paid", async ({ page }) => {
    // BUG: DraftCard stores `paid` as a fixed number. When the draft starts fully paid and the user lowers the
    // quantity/price, paid stays at the old total and saving fails with "Paid amount is more than the bill";
    // raising it silently turns the difference into udhaaro. The manual BillForm tracks "fully paid" instead.
    await login(page);
    const t = tag();
    await openAi(page);
    await ask(page, `sale Aifull ${t}: 2 Pen${t} 100`);
    const card = lastCard(page);
    await expect(card.getByLabel("Paid now")).toHaveValue("100");
    await card.getByLabel("Item 1 quantity").fill("1");
    await expect(card.getByText("Total").locator("..")).toContainText("Rs 50");
    await card.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("New sale saved").last()).toBeVisible();
  });

  test("Discard removes the draft without saving", async ({ page }) => {
    await login(page);
    const t = tag();
    await openAi(page);
    await ask(page, `sale Aidiscard ${t}: 1 Thing${t} 999`);
    const card = lastCard(page);
    await card.getByRole("button", { name: "Discard" }).click();
    await expect(page.getByText("Discarded")).toBeVisible();
    await expect(page.getByTestId("draft-card")).toHaveCount(0);
    await page.goto(`/sales?q=Thing${t}`);
    await expect(page.getByText("No bills match")).toBeVisible();
  });

  test("payment draft matched to an existing customer reduces their balance", async ({ page }) => {
    await login(page);
    const t = tag();
    const customer = `Aipayer ${t}`;
    const id = await createCustomer(page, { name: customer });
    await createSale(page, { customer, pickCustomer: true, lines: [{ name: `Coat${t}`, qty: 1, price: 1000 }], paid: 0 });

    await openAi(page);
    await ask(page, `payment ${customer} 400 khalti`);
    const card = lastCard(page);
    await expect(card.getByText("Payment received")).toBeVisible();
    await expect(card.getByLabel("Customer", { exact: true })).toHaveValue(String(id));
    await expect(card.getByLabel("Amount")).toHaveValue("400");
    await expect(card.getByLabel("Payment method")).toHaveValue("khalti");
    await expect(card.getByText("Balance after this").locator("..")).toContainText("Rs 600");
    await card.getByLabel("Amount").fill("450");
    await expect(card.getByText("Balance after this").locator("..")).toContainText("Rs 550");
    await card.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Payment received saved").last()).toBeVisible();

    await page.goto(`/customers/${id}`);
    await expect(page.getByTestId("customer-balance")).toHaveText("Rs 550");
    await expect(page.getByRole("cell", { name: /Khalti/ })).toBeVisible();
  });

  test("expense draft is saved with the edited amount", async ({ page }) => {
    await login(page);
    const t = tag();
    await openAi(page);
    await ask(page, `expense Transport${t} 450`);
    const card = lastCard(page);
    await expect(card.getByText("New expense")).toBeVisible();
    await expect(card.getByLabel("Category")).toHaveValue(`Transport${t}`);
    await expect(card.getByLabel("Amount")).toHaveValue("450");
    await card.getByLabel("Amount").fill("475.25");
    await card.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("New expense saved").last()).toBeVisible();
    await page.goto(`/expenses?q=Transport${t}`);
    await expect(page.getByRole("row").filter({ hasText: `Transport${t}` })).toContainText("Rs 475.25");
  });

  test("'who owes' returns a table that includes a known debtor", async ({ page }) => {
    await login(page);
    const t = tag();
    const customer = `Aidebtor ${t}`;
    await createSale(page, { customer, lines: [{ name: `Hat${t}`, qty: 1, price: 777 }], paid: 0 });
    await openAi(page);
    await ask(page, "who owes");
    const table = page.locator("aside table").last();
    await expect(table).toBeVisible();
    await expect(table.locator("th")).toHaveText(["Customer", "Owes", "Promised by"]);
    const row = table.getByRole("row").filter({ hasText: customer });
    await expect(row).toContainText("Rs 777");
    await expect(page.getByText(/customers? owe you Rs [\d,]+ in total\./)).toBeVisible();
    await row.getByRole("link", { name: customer }).click();
    await expect(page).toHaveURL(/\/customers\/\d+$/);
    await expect(page.getByTestId("customer-balance")).toHaveText("Rs 777");
  });

  test("'sales' and 'low stock' queries answer", async ({ page }) => {
    await login(page);
    await openAi(page);
    await ask(page, "sales today");
    await expect(page.getByText(/^Today: \d+ sales? worth Rs/)).toBeVisible();
    await ask(page, "low stock");
    await expect(page.getByText(/(running low|Everything is well stocked)/).last()).toBeVisible();
    await ask(page, "hello there");
    await expect(page.getByText(/Mock AI: try/)).toBeVisible();
  });

  test("attached image becomes a draft for Photo Customer", async ({ page }) => {
    await login(page);
    await openAi(page);
    await page.getByTestId("ai-file-input").setInputFiles({ name: "bill.png", mimeType: "image/png", buffer: TINY_PNG });
    await expect(page.getByRole("button", { name: "Remove bill.png" })).toBeVisible();
    await page.getByRole("button", { name: "Send", exact: true }).click();
    const card = lastCard(page);
    await expect(card).toBeVisible();
    await expect(card.getByLabel("New customer name")).toHaveValue("Photo Customer");
    await expect(card.getByLabel("Item 1 name")).toHaveValue("Notebook");
    await expect(card.getByLabel("Item 1 quantity")).toHaveValue("3");
    await expect(card.getByLabel("Item 1 price")).toHaveValue("50");
    await expect(card.getByText("Total").locator("..")).toContainText("Rs 150");
    await expect(page.locator("aside img[alt='bill.png']")).toBeVisible();
    await card.getByRole("button", { name: "Save" }).click();
    await page.getByRole("link", { name: "Open", exact: true }).last().click();
    await expect(page.getByRole("link", { name: "Original photo / file" })).toBeVisible();
    const file = await page.request.get((await page.getByRole("link", { name: "Original photo / file" }).getAttribute("href"))!);
    expect(file.status()).toBe(200);
    expect(file.headers()["content-type"]).toContain("image/png");
  });

  test("a sale draft with all items removed shows a clear error", async ({ page }) => {
    // BUG: removing every item from a sale/quotation draft and pressing Save shows the raw zod message
    // ("Array must contain at least 1 element(s)") instead of the app's "Add at least one item".
    await login(page);
    const t = tag();
    await openAi(page);
    await ask(page, `quote Aiquote ${t}: 1 Vase${t} 300`);
    const card = lastCard(page);
    await expect(card.getByText("New quotation")).toBeVisible();
    await card.getByRole("button", { name: "Remove item" }).click();
    await card.getByRole("button", { name: "Save" }).click();
    await expect(card.getByText("Add at least one item")).toBeVisible();
  });

  test("draft edge cases: zero quantity and walk-in udhaaro are rejected with clear messages", async ({ page }) => {
    await login(page);
    const t = tag();
    await openAi(page);
    await ask(page, `sale Aiedge ${t}: 2 Cup${t} 200; paid 0`);
    const card = lastCard(page);
    await card.getByLabel("Item 1 quantity").fill("0");
    await card.getByRole("button", { name: "Save" }).click();
    await expect(card.getByText("Quantity must be more than zero")).toBeVisible();

    await card.getByLabel("Item 1 quantity").fill("2");
    await card.getByLabel("Customer", { exact: true }).selectOption("none");
    await card.getByRole("button", { name: "Save" }).click();
    await expect(card.getByText("Choose a customer to give udhaaro (credit). Walk-in sales must be paid in full.")).toBeVisible();

    await card.getByLabel("Paid now").fill("500");
    await card.getByRole("button", { name: "Save" }).click();
    await expect(card.getByText("Paid amount is more than the bill (Rs 200)")).toBeVisible();

    await card.getByRole("button", { name: "Fully paid" }).click();
    await card.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("New sale saved").last()).toBeVisible();
  });

  test("walk-in sale via 'sale walk-in:' with no payment is fully paid", async ({ page }) => {
    await login(page);
    const t = tag();
    await openAi(page);
    await ask(page, `sale walk-in: 2 Soap${t} 120`);
    const card = lastCard(page);
    await expect(card.getByLabel("Customer", { exact: true })).toHaveValue("none");
    await expect(card.getByLabel("Paid now")).toHaveValue("120");
    await card.getByRole("button", { name: "Save" }).click();
    await page.getByRole("link", { name: "Open", exact: true }).last().click();
    await expect(page.getByText("Walk-in customer", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: /INV-\d+/ })).toContainText("Paid");
  });

  test("the AI endpoint refuses logged-out requests", async ({ request }) => {
    const res = await request.post("/api/ai", { multipart: { text: "who owes" } });
    expect(res.status()).toBe(401);
    expect((await res.json()).kind).toBe("error");
  });
});
