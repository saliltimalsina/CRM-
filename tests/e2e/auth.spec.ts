import { expect, login, logout, OWNER, test } from "./helpers";

test.describe("setup and login", () => {
  test("logout, wrong password error, login again", async ({ page }) => {
    await login(page);
    await logout(page);

    await page.getByLabel("Mobile number").fill(OWNER.phone);
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.locator("form").getByRole("alert")).toHaveText("Wrong phone number or password");
    await expect(page).toHaveURL(/\/login/);

    await page.getByLabel("Password").fill(OWNER.password);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening), Ram/ })).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });

  test("unknown phone number gets the same error", async ({ page }) => {
    await login(page);
    await logout(page);
    await page.getByLabel("Mobile number").fill("9811111199");
    await page.getByLabel("Password").fill(OWNER.password);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.locator("form").getByRole("alert")).toHaveText("Wrong phone number or password");
  });

  test("unauthenticated access to app pages redirects to /login", async ({ page }) => {
    await login(page); // make sure a shop exists
    await page.context().clearCookies();
    for (const path of ["/customers", "/sales", "/products", "/reports", "/settings", "/sales/new"]) {
      await page.goto(path);
      await expect(page, `${path} should redirect`).toHaveURL(/\/login$/);
    }
  });

  test("API routes refuse logged-out requests", async ({ page, request }) => {
    await login(page);
    const anon = await request.storageState();
    expect(anon.cookies.length).toBe(0);
    expect((await request.get("/api/export/sales")).status()).toBe(401);
    expect((await request.get("/api/pdf/sale/1")).status()).toBe(401);
    expect((await request.get("/api/search?q=a")).status()).toBe(401);
  });

  test("/setup redirects to /login once a shop exists", async ({ page }) => {
    await login(page);
    await page.context().clearCookies();
    await page.goto("/setup");
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
  });

  test("logged-in user visiting /login goes to the dashboard", async ({ page }) => {
    await login(page);
    await page.goto("/login");
    await expect(page).toHaveURL(/\/$/);
  });
});
