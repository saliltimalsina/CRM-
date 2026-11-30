import { expect, login, test } from "./helpers";

test("dark mode toggle persists across reloads and pages", async ({ page }) => {
  await login(page);
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Dark mode" }).click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("button", { name: "Light mode" })).toBeVisible();
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);

  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("button", { name: "Light mode" })).toBeVisible();
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(bg);

  await page.goto("/customers");
  await expect(html).toHaveAttribute("data-theme", "dark");
  // login page (logged out) keeps it too
  await page.context().clearCookies();
  await page.goto("/login");
  await expect(html).toHaveAttribute("data-theme", "dark");

  await login(page);
  await page.getByRole("button", { name: "Light mode" }).click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "light");
  await expect(page.getByRole("button", { name: "Dark mode" })).toBeVisible();
});

test.describe("system dark preference", () => {
  test.use({ colorScheme: "dark" });
  test("follows the system theme when nothing was chosen", async ({ page }) => {
    await login(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("button", { name: "Light mode" })).toBeVisible();
  });
});
