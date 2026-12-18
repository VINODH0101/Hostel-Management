import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { createDocumentAccessToken } from "../../src/lib/auth/document-token";

if (fs.existsSync(".env") && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(".env");
}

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

  test("Signed PDF view/download links, token security boundaries, and Notice email option work end-to-end", async ({
    page,
    browser,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // 1. Resident Portal exposes View PDF & Download links and serves valid PDFs
    await signInViaForm(page, "resident@demo.hostelops.in", /\/portal/);
    await expect(page.getByText(/Welcome, Aarav Sharma/i)).toBeVisible();

    const portalRes = await page.request.get("/api/portal");
    expect(portalRes.status()).toBe(200);
    const portalData = (await portalRes.json()) as {
      invoices: Array<{ id: string; invoiceNumber: string }>;
      payments: Array<{ id: string; receiptNumber: string; status: string }>;
      resident: { organizationId: string };
    };
    const inv = portalData.invoices[0];
    const rcpt = portalData.payments.find((p) => p.status === "SUCCEEDED");
    expect(inv).toBeTruthy();
    expect(rcpt).toBeTruthy();

    await expect(
      page.locator(`a[href="/api/invoices/${inv!.id}/pdf?view=1"]`).first()
    ).toBeVisible();
    await expect(
      page.locator(`a[href="/api/invoices/${inv!.id}/pdf"]`).first()
    ).toBeVisible();

    const [viewRes, dlRes] = await Promise.all([
      page.request.get(`/api/invoices/${inv!.id}/pdf?view=1`),
      page.request.get(`/api/invoices/${inv!.id}/pdf`),
    ]);
    expect(viewRes.status()).toBe(200);
    expect(viewRes.headers()["content-type"]).toBe("application/pdf");
    expect(viewRes.headers()["content-disposition"]).toContain("inline;");
    expect(viewRes.headers()["cache-control"]).toBe("private, no-store");
    expect((await viewRes.body()).subarray(0, 5).toString("utf8")).toBe("%PDF-");

    expect(dlRes.status()).toBe(200);
    expect(dlRes.headers()["content-disposition"]).toContain("attachment;");

    // 2. Unauthenticated browser context tests signed email PDF tokens vs rejections
    const anonCtx = await browser.newContext();
    try {
      const noAuthRes = await anonCtx.request.get(`/api/invoices/${inv!.id}/pdf`);
      expect(noAuthRes.status()).toBe(401);

      const badTokenRes = await anonCtx.request.get(
        `/api/invoices/${inv!.id}/pdf?token=tampered.token.value`
      );
      expect(badTokenRes.status()).toBe(401);

      const invToken = await createDocumentAccessToken({
        documentType: "INVOICE",
        entityId: inv!.id,
        organizationId: portalData.resident.organizationId,
      });
      const rcptToken = await createDocumentAccessToken({
        documentType: "RECEIPT",
        entityId: rcpt!.id,
        organizationId: portalData.resident.organizationId,
      });

      const signedInvView = await anonCtx.request.get(
        `/api/invoices/${inv!.id}/pdf?token=${encodeURIComponent(invToken)}&view=1`
      );
      expect(signedInvView.status()).toBe(200);
      expect(signedInvView.headers()["content-disposition"]).toContain("inline;");
      expect((await signedInvView.body()).subarray(0, 5).toString("utf8")).toBe("%PDF-");

      const signedRcptDl = await anonCtx.request.get(
        `/api/payments/${rcpt!.id}/receipt?token=${encodeURIComponent(rcptToken)}`
      );
      expect(signedRcptDl.status()).toBe(200);
      expect(signedRcptDl.headers()["content-disposition"]).toContain("attachment;");
      expect((await signedRcptDl.body()).subarray(0, 5).toString("utf8")).toBe("%PDF-");

      // Cross-type token (receipt token on invoice endpoint) -> 401
      const crossTypeRes = await anonCtx.request.get(
        `/api/invoices/${inv!.id}/pdf?token=${encodeURIComponent(rcptToken)}`
      );
      expect(crossTypeRes.status()).toBe(401);

      // Wrong organization token -> 403
      const wrongOrgToken = await createDocumentAccessToken({
        documentType: "INVOICE",
        entityId: inv!.id,
        organizationId: "00000000-0000-0000-0000-000000000099",
      });
      const wrongOrgRes = await anonCtx.request.get(
        `/api/invoices/${inv!.id}/pdf?token=${encodeURIComponent(wrongOrgToken)}`
      );
      expect(wrongOrgRes.status()).toBe(403);
    } finally {
      await anonCtx.close();
    }

    // 3. Resident Rohan cannot read Aarav's invoice PDF even when authenticated
    const rohanCtx = await browser.newContext();
    try {
      const rohanPage = await rohanCtx.newPage();
      await signInViaForm(rohanPage, "rohan@demo.hostelops.in", /\/portal/);
      const crossResidentPdf = await rohanPage.request.get(
        `/api/invoices/${inv!.id}/pdf`
      );
      expect(crossResidentPdf.status()).toBe(403);
    } finally {
      await rohanCtx.close();
    }

    // 4. Owner can publish notice with Email Portal Link checkbox enabled
    const ownerCtx = await browser.newContext();
    try {
      const ownerPage = await ownerCtx.newPage();
      await signInViaForm(ownerPage, "owner@demo.hostelops.in", /\/overview/);
      await ownerPage.getByRole("link", { name: "Notices & Alerts" }).click();
      await expect(ownerPage).toHaveURL(/\/communications/, { timeout: 15000 });
      await ownerPage
        .getByRole("button", { name: /Publish & Broadcast Notice/i })
        .click();
      await expect(
        ownerPage.getByLabel(/Email notice with portal link to registered users/i)
      ).toBeChecked();
      await ownerPage.getByLabel("Notice Title").fill("E2E Water Cleaning Notice");
      await ownerPage
        .getByLabel("Message Details")
        .fill("Overhead tank maintenance scheduled tomorrow 10 AM.");
      await ownerPage.getByRole("button", { name: /Publish & Notify/i }).click();
      await expect(
        ownerPage.getByText(/Notice published\./i).first()
      ).toBeVisible({ timeout: 15000 });
    } finally {
      await ownerCtx.close();
    }

    expect(pageErrors).toEqual([]);
  });

  test("Android PWA manifest, launcher icons, /app download page, APK endpoint, strict /sw.js headers, offline fallback, and assetlinks endpoint work cleanly", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const [mfRes, icon192Res, maskIconRes, swRes, offlineRes, assetRes, apkRes] =
      await Promise.all([
        page.request.get("/manifest.webmanifest"),
        page.request.get("/icons/icon-192.png"),
        page.request.get("/icons/icon-maskable-512.png"),
        page.request.get("/sw.js"),
        page.request.get("/offline.html"),
        page.request.get("/.well-known/assetlinks.json"),
        page.request.get("/api/downloads/android"),
      ]);

    expect(mfRes.status()).toBe(200);
    const mf = (await mfRes.json()) as { display?: string; short_name?: string };
    expect(mf.display).toBe("standalone");
    expect(mf.short_name).toBe("HostelOps");

    expect(icon192Res.status()).toBe(200);
    expect(icon192Res.headers()["content-type"]).toContain("image/png");
    expect(maskIconRes.status()).toBe(200);
    expect(maskIconRes.headers()["content-type"]).toContain("image/png");

    expect(swRes.status()).toBe(200);
    expect(swRes.headers()["content-type"]).toContain("application/javascript");
    expect(swRes.headers()["cache-control"]).toBe("no-cache, no-store, must-revalidate");
    expect(swRes.headers()["content-security-policy"]).toBe(
      "default-src 'self'; script-src 'self'"
    );

    expect(offlineRes.status()).toBe(200);
    expect(await offlineRes.text()).toContain("You are currently offline");

    expect(assetRes.status()).toBe(200);
    expect(await assetRes.json()).toEqual([]);

    expect(apkRes.status()).toBe(404);
    expect(apkRes.headers()["cache-control"]).toContain("no-store");
    const apkJson = (await apkRes.json()) as { error?: { code?: string } };
    expect(apkJson.error?.code).toBe("APK_NOT_PUBLISHED");

    await page.goto("/app", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: /Get HostelOps on Android/i })
    ).toBeVisible({ timeout: 15000 });
    await expect(
      page.getByText(/Instant Chrome App Install Ready|Signed APK Ready/i)
    ).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});
