import { expect, test } from "@playwright/test";

test.describe("HostelOps End-to-End Browser Journeys", () => {
  test("Landing -> Owner Demo Login -> Command Center -> Rooms & Finance -> 320px Mobile Check", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: /One trustworthy record/i })
    ).toBeVisible();

    await page.getByRole("link", { name: /Explore Live Role Demos/i }).click();
    await expect(page).toHaveURL(/\/login/);

    // One-click Owner launcher
    await page.getByRole("button", { name: /Hostel Owner/i }).click();
    await expect(page).toHaveURL(/\/overview/, { timeout: 15000 });
    await expect(page.getByText("Sample Data")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Operational Command Center/i })
    ).toBeVisible();

    // Rooms & Occupancy Board
    await page.getByRole("link", { name: "Rooms & Beds" }).click();
    await expect(page).toHaveURL(/\/rooms/, { timeout: 15000 });
    await expect(page.getByText("101-A")).toBeVisible();
    await expect(page.getByText("104-A")).toBeVisible();

    // Finance & Ledger
    await page.getByRole("link", { name: "Finance & Ledger" }).click();
    await expect(page).toHaveURL(/\/finance/, { timeout: 15000 });
    await expect(page.getByText(/Deposit Liability/i)).toBeVisible();

    // Mobile 320px viewport overflow check
    await page.setViewportSize({ width: 320, height: 640 });
    const hasOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth + 2;
    });
    expect(hasOverflow).toBe(false);
  });

  test("Resident portal sign-in and disputed checkout view", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: /Resident \(Rohan\)/i }).click();
    await expect(page).toHaveURL(/\/portal/, { timeout: 15000 });
    await expect(page.getByText(/Welcome, Rohan Verma/i)).toBeVisible();

    await page.getByRole("tab", { name: /Checkout & Docs/i }).click();
    await expect(
      page.getByRole("heading", { name: /Checkout Settlement Status: DISPUTED/i })
    ).toBeVisible();
  });

  test("Maintenance staff sees scoped navigation without Finance or Residents", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: /Maintenance Staff/i }).click();
    await expect(page).toHaveURL(/\/maintenance/, { timeout: 15000 });
    await expect(page.getByRole("link", { name: "Maintenance" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Finance & Ledger" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Residents & CSV" })).toHaveCount(0);
  });

  test("Guardian portal shows linked ward Diya leave request", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: /Guardian \(Sunita\)/i }).click();
    await expect(page).toHaveURL(/\/guardian/, { timeout: 15000 });
    await expect(page.getByText(/Diya Sharma/i).first()).toBeVisible();
  });
});
