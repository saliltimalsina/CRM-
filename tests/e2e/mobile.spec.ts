import type { Page } from "@playwright/test";
import { expect, login, test, uid, escape } from "./helpers";

// Runs under the "mobile" (Pixel 7) project. The desktop project also picks this file up, so skip it there.
test.skip(({ isMobile }) => !isMobile, "mobile only");

async function expectNoHorizontalOverflow(page: Page, where: string) {
  const { scrollWidth, innerWidth, offenders } = await page.evaluate(() => {
    const vw = window.innerWidth;
    const bad: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("input, select, textarea, button, h1, h2"))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      // ignore elements inside an intentionally horizontally-scrolling container (tables)
      let p: HTMLElement | null = el.parentElement;
      let inScroller = false;
      while (p) {
        if (getComputedStyle(p).overflowX === "auto" || getComputedStyle(p).overflowX === "scroll") {
          if (p.scrollWidth > p.clientWidth) inScroller = true;
        }
        p = p.parentElement;
      }
      if (!inScroller && (r.right > vw + 1 || r.left < -1)) bad.push(`${el.tagName} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.left)}..${Math.round(r.right)}`);
    }
    return { scrollWidth: document.scrollingElement!.scrollWidth, innerWidth: vw, offenders: bad };
  });
  expect(scrollWidth, `${where}: page scrollWidth`).toBeLessThanOrEqual(innerWidth);
  expect(offenders, `${where}: controls outside the viewport`).toEqual([]);
}

test.describe("mobile", () => {
  test("menu button opens navigation and a link navigates", async ({ page }) => {
    await login(page);
    await expect(page.getByRole("navigation")).toBeHidden();
    await page.getByRole("button", { name: "Open menu" }).click();
    const nav = page.getByRole("navigation");
    await expect(nav).toBeVisible();
    await expect(nav.getByRole("link")).toHaveText(["Dashboard", "Customers", "Sales", "Products", "Quotations", "Expenses"]);
    await nav.getByRole("link", { name: "Customers" }).click();
    await expect(page).toHaveURL(/\/customers$/);
    await expect(page.getByRole("navigation")).toBeHidden();
    await expect(page.locator("main").getByText("Customers").first()).toBeVisible();
    await expectNoHorizontalOverflow(page, "/customers");
  });

  test("floating Ask AI button opens a full-screen panel", async ({ page }) => {
    await login(page);
    const fab = page.getByRole("button", { name: "Ask AI", exact: true });
    await expect(fab).toBeVisible();
    await fab.click();
    const box = page.getByLabel("Message Khata AI");
    await expect(box).toBeVisible();
    const panel = page.locator("aside").filter({ has: box });
    const vp = page.viewportSize()!;
    // wait for the slide-in animation to settle, then it must cover the whole screen
    await expect
      .poll(async () => {
        const r = await panel.boundingBox();
        return r && [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
      })
      .toEqual([0, 0, vp.width, vp.height]);
    await expect(fab).toBeHidden();

    await box.fill("who owes");
    await box.press("Enter");
    await expect(page.getByText(/(owe you|Nobody owes)/)).toBeVisible();
    await page.getByRole("button", { name: "Close AI panel" }).click();
    await expect(box).toBeHidden();
    await expect(fab).toBeVisible();
  });

  test("new-sale form is usable with no horizontal overflow", async ({ page }) => {
    await login(page);
    const tag = uid();
    const product = `Mobileitem ${tag}`;
    // Submit with Enter: the floating Ask AI button covers the dialog's button on mobile (see the bug test below).
    await page.goto("/products?new=1");
    const dialog = page.getByRole("dialog", { name: "New product" });
    await dialog.getByLabel("Product name").fill(product);
    await dialog.getByLabel("Selling price (Rs)").fill("350");
    await dialog.getByLabel("In stock").fill("5");
    await dialog.getByLabel("In stock").press("Enter");
    await expect(page.getByRole("heading", { name: product })).toBeVisible();
    await page.goto("/sales/new");
    await expectNoHorizontalOverflow(page, "/sales/new (empty)");
    await page.getByRole("combobox", { name: "Customer" }).fill(`Mobile Buyer ${tag}`);
    await page.getByRole("combobox", { name: "Item 1" }).fill(product);
    await page.getByRole("option", { name: new RegExp(`^${escape(product)}`) }).click();
    await page.getByLabel("Quantity 1").fill("2");
    await page.getByRole("button", { name: "Add item" }).click();
    await page.getByRole("combobox", { name: "Item 2" }).fill(`Loose ${tag}`);
    await page.getByLabel("Rate 2").fill("100");
    await page.getByLabel("Discount 1").fill("50");
    await expect(page.getByTestId("bill-total")).toHaveText("Rs 750");
    await page.getByLabel("Paid now (Rs)").fill("250");
    await expectNoHorizontalOverflow(page, "/sales/new (filled)");
    await page.getByRole("button", { name: "Save sale" }).click();
    await expect(page).toHaveURL(/\/sales\/\d+$/);
    await expect(page.getByTestId("sale-due")).toHaveText("Rs 500");
    await expectNoHorizontalOverflow(page, "/sales/[id]");
  });

  test("main pages have no horizontal page overflow", async ({ page }) => {
    await login(page);
    for (const path of ["/", "/sales", "/products", "/quotations", "/expenses", "/reports", "/settings", "/quotations/new"]) {
      await page.goto(path);
      await expect(page.locator("main h1").first()).toBeVisible();
      await expectNoHorizontalOverflow(page, path);
    }
  });

  test("the floating Ask AI button does not cover a dialog's buttons", async ({ page }) => {
    // BUG: Modal is rendered inside PageHeader (sticky, z-10 => its own stacking context), so its z-50 overlay sits
    // below the floating "Ask AI" button (fixed, z-30). On phones the FAB covers the dialog's primary button
    // ("Add product", "Save expense", "Add customer"...) and tapping it opens the AI panel instead.
    await login(page);
    for (const [path, button] of [["/products?new=1", "Add product"], ["/expenses?new=1", "Save expense"], ["/customers?new=1", "Add customer"]]) {
      await page.goto(path);
      const target = page.getByRole("dialog").getByRole("button", { name: button });
      await expect(target).toBeVisible();
      const onTop = await target.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const points = [[r.left + 4, r.top + r.height / 2], [r.left + r.width / 2, r.top + r.height / 2], [r.right - 4, r.top + r.height / 2]];
        return points.every(([x, y]) => el.contains(document.elementFromPoint(x, y)));
      });
      expect(onTop, `${button} button is covered`).toBe(true);
    }
  });

  test("modals fit the screen", async ({ page }) => {
    await login(page);
    await page.goto("/products");
    await page.getByRole("button", { name: "Buy stock" }).click();
    await expect(page.getByRole("dialog", { name: "Stock purchase" })).toBeVisible();
    await expectNoHorizontalOverflow(page, "Stock purchase dialog");
  });
});
