import { expect, test, type Page } from "@playwright/test";

async function signInViaForm(
  page: Page,
  email: string,
  expectedUrl: RegExp
) {
  await page.goto("/login");
  // Demo quick-login cards and credentials must never be exposed in production
  await expect(page.getByText("Quick Demo Sign-In")).toHaveCount(0);
  await expect(page.getByText("Password: Demo@1234")).toHaveCount(0);

  await page.getByLabel("Email Address").fill(email);
  await page.getByRole("textbox", { name: "Password" }).fill("Demo@1234");
  await page.getByRole("button", { name: /^Sign In$/i }).click();
  await expect(page).toHaveURL(expectedUrl, { timeout: 15000 });
}

test.describe("HostelOps End-to-End Browser Journeys", () => {
  test("Landing -> Owner Login -> Overview Capacity & Rooms -> Finance -> 320px Mobile Check", async ({
    page,
  }) => {
    const homeRes = await page.goto("/");
    expect(homeRes?.headers()["x-frame-options"]).toBe("DENY");
    expect(homeRes?.headers()["x-content-type-options"]).toBe("nosniff");

    await expect(
      page.getByRole("heading", { name: /One trustworthy record/i })
    ).toBeVisible();

    await page.getByRole("link", { name: /Sign In to Workspace/i }).first().click();
    await expect(page).toHaveURL(/\/login/);

    await signInViaForm(page, "owner@demo.hostelops.in", /\/overview/);
    await expect(page.getByText("Sample Data")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Operations Dashboard/i })
    ).toBeVisible();

    // Bed capacity ring and legend must agree on the rentable capacity denominator
    await expect(page.getByText("Bed Capacity")).toBeVisible();
    await expect(page.getByText(/rentable beds/i)).toBeVisible();

    // Rooms & Occupancy Board
    await page.getByRole("link", { name: "Rooms & Beds" }).click();
    await expect(page).toHaveURL(/\/rooms/, { timeout: 15000 });
    await expect(page.getByText("101-A")).toBeVisible();
    await expect(page.getByText("104-A")).toBeVisible();

    // Finance & Payments
    await page.getByRole("link", { name: "Finance & Payments" }).click();
    await expect(page).toHaveURL(/\/finance/, { timeout: 15000 });
    await expect(page.getByText(/Security Deposits Held/i).first()).toBeVisible();

    // Mobile 320px viewport overflow check
    await page.setViewportSize({ width: 320, height: 640 });
    const hasOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth + 2;
    });
    expect(hasOverflow).toBe(false);
  });

  test("Resident portal UPI QR checkout reconciles open dues via signed webhook", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await signInViaForm(page, "resident@demo.hostelops.in", /\/portal/);
    await expect(page.getByText(/Welcome, Aarav Sharma/i)).toBeVisible();

    await page.getByRole("button", { name: /Pay via UPI/i }).click();
    await expect(page.getByRole("heading", { name: /UPI Payment Checkout/i })).toBeVisible();
    await expect(page.getByAltText(/UPI payment QR for/i)).toBeVisible();
    await page.getByRole("button", { name: /Complete Test Payment/i }).click();
    await expect(
      page.getByText(/Payment confirmed! Your digital receipt is ready/i).first()
    ).toBeVisible();
    await expect(page.getByText(/All dues clear/i).first()).toBeVisible();

    await page.getByRole("tab", { name: /Complaints/i }).click();
    await page.getByPlaceholder(/Issue summary/i).fill("Fan switch loose");
    await page.getByPlaceholder(/Describe the repair needed/i).fill("Ceiling fan regulator sparks when turned on.");
    await page.getByRole("button", { name: /Submit Complaint/i }).click();
    await expect(page.getByText(/Maintenance ticket submitted/i).first()).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test("Resident portal sign-in and disputed checkout view", async ({ page }) => {
    await signInViaForm(page, "rohan@demo.hostelops.in", /\/portal/);
    await expect(page.getByText(/Welcome, Rohan Verma/i)).toBeVisible();

    await page.getByRole("tab", { name: /Move-Out & Documents/i }).click();
    await expect(
      page.getByRole("heading", { name: /Move-Out Status: Disputed/i })
    ).toBeVisible();
  });

  test("Maintenance staff sees scoped navigation without Finance or Residents", async ({
    page,
  }) => {
    await signInViaForm(page, "maintenance@demo.hostelops.in", /\/maintenance/);
    await expect(page.getByRole("link", { name: "Maintenance" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Finance & Payments" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Residents & Import" })).toHaveCount(0);
  });

  test("Guardian portal shows linked ward Diya and blocks overview access", async ({
    page,
  }) => {
    await signInViaForm(page, "guardian@demo.hostelops.in", /\/guardian/);
    await expect(page.getByText(/Diya Sharma/i).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Overview" })).toHaveCount(0);

    const [overviewRes, platformRes] = await Promise.all([
      page.request.get("/api/overview"),
      page.request.get("/api/platform"),
    ]);
    expect(overviewRes.status()).toBe(403);
    expect(platformRes.status()).toBe(403);
  });

  test("Security staff opens Gate Pass & Visitors tab by default in Campus & Gate workspace", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await signInViaForm(page, "guard@demo.hostelops.in", /\/operations/);
    await expect(page.getByText(/Gate Pass Check/i)).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/Visitor Desk/i)).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test("Owner can invite resident to dedicated WhatsApp and registered mobile without exposing raw URLs", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await signInViaForm(page, "owner@demo.hostelops.in", /\/overview/);
    await page.getByRole("link", { name: "Residents & Import" }).click();
    await expect(page).toHaveURL(/\/residents/, { timeout: 15000 });

    await page.getByRole("button", { name: /Invite Resident/i }).click();
    await page.getByLabel("Full Name").fill("Diya Nair");
    await page.getByLabel(/Registered Mobile Number/i).fill("9811223344");
    await page.getByLabel(/Email Address/i).fill("diya.nair@example.com");

    await page.getByLabel(/WhatsApp number is same as registered mobile/i).uncheck();
    await page.getByLabel("Dedicated WhatsApp Number").fill("9899887766");
    await expect(
      page.getByLabel(/Also send onboarding invite to registered mobile number/i)
    ).toBeChecked();

    await page.getByRole("button", { name: /Invite & Send WhatsApp/i }).click();

    await expect(
      page.getByRole("heading", { name: /Send Onboarding Invite · Diya Nair/i })
    ).toBeVisible({ timeout: 15000 });

    // Raw onboarding URL / token must never be printed verbatim in UI
    await expect(page.getByText(/\/onboarding\/ONB-/)).toHaveCount(0);

    // Both WhatsApp targets (dedicated WhatsApp + registered mobile) are ready to send
    await expect(
      page.locator('a[href^="https://wa.me/919899887766"]')
    ).toBeVisible();
    await expect(
      page.locator('a[href^="https://wa.me/919811223344"]')
    ).toBeVisible();

    await page.getByRole("button", { name: /Show Desk QR/i }).click();
    await expect(
      page.getByAltText("Onboarding QR code for Diya Nair")
    ).toBeVisible();
    await expect(page.getByText(/\/onboarding\/ONB-/)).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
});
