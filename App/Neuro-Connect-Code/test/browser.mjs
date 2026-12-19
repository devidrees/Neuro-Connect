import { chromium, expect } from "@playwright/test";
import { MongoMemoryServer } from "../server/node_modules/mongodb-memory-server/index.js";
import mongoose from "../server/node_modules/mongoose/index.js";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import { createApplication } from "../server/app.js";
import { prepareAdmin } from "../server/adminSetup.js";
import Session from "../server/models/Session.js";
process.env.NODE_ENV = "production";
process.env.JWT_SECRET = randomBytes(48).toString("hex");
const setupCode = randomBytes(32).toString("hex");
process.env.ADMIN_EMAIL = "admin@example.test";
process.env.ADMIN_SETUP_HASH = createHash("sha256")
  .update(process.env.ADMIN_EMAIL + ":" + setupCode)
  .digest("hex");
process.env.ADMIN_SETUP_EXPIRES_AT = new Date(
  Date.now() + 600000,
).toISOString();
delete process.env.GEMINI_API_KEY;
delete process.env.GEMINI_MODEL;
let mongo, browser, server, io;
const password = "sample1!";
const errors = [];
let checks = 0;
function pass(name) {
  checks++;
  console.log("PASS " + name);
}
try {
  mongo = await MongoMemoryServer.create({
    instance: { dbName: "neuro_connect_synthetic_browser" },
  });
  await mongoose.connect(mongo.getUri());
  await prepareAdmin();
  ({ server, io } = createApplication());
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = "http://localhost:" + server.address().port;
  process.env.CLIENT_URL = base;
  browser = await chromium.launch({
    headless: true,
    ...(process.platform === "win32" ? { channel: "chrome" } : {}),
  });
  const createPage = async () => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      acceptDownloads: true,
    });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    return page;
  };
  const login = async (page, email) => {
    await page.goto(base + "/login");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator("button[type=submit]").click();
    await expect(page).toHaveURL(
      base + (email === process.env.ADMIN_EMAIL ? "/admin" : "/dashboard"),
    );
  };
  const register = async (page, name, email, doctor = false) => {
    await page.goto(base + "/register");
    if (doctor) await page.locator("input[value=doctor]").check();
    for (const [id, value] of Object.entries({
      name,
      email,
      password,
      confirmPassword: password,
      ...(doctor
        ? {
            specialization: "Synthetic Specialty",
            experience: "0",
            qualifications: "Synthetic Qualification",
            licenseNumber: "TEST-ONLY",
          }
        : {}),
    }))
      await page.locator("#" + id).fill(value);
    if (doctor)
      await page.locator("#documents").setInputFiles({
        name: "synthetic-license.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 Synthetic test license"),
      });
    await page.locator("button[type=submit]").click();
    await expect(page).toHaveURL(base + "/dashboard");
  };
  const student = await createPage();
  await student.goto(base);
  await expect(
    student.getByRole("heading", { name: /Mental Wellness/, level: 1 }),
  ).toBeVisible();
  pass("production home page renders");
  const doctor = await createPage();
  await register(doctor, "Synthetic Doctor", "doctor@example.test", true);
  await expect(
    doctor.getByText("Verification Pending", { exact: true }),
  ).toBeVisible();
  pass("doctor registration with a private verification document");
  const admin = await createPage();
  await admin.goto(base + "/admin/setup#" + setupCode);
  await expect(admin).toHaveURL(base + "/admin/setup");
  await admin.locator("#email").fill(process.env.ADMIN_EMAIL);
  await admin.locator("#password").fill("example!");
  await admin.locator("#confirmPassword").fill("example!");
  await admin.locator("button[type=submit]").click();
  await expect(admin.getByRole("alert")).toContainText("at least one number");
  await admin.locator("#password").fill(password);
  await admin.locator("#confirmPassword").fill(password);
  await admin.locator("button[type=submit]").click();
  await expect(admin).toHaveURL(base + "/admin");
  await expect(
    admin.getByRole("button", { name: "Overview", exact: true }),
  ).toBeVisible();
  expect(await admin.evaluate(() => localStorage.getItem("token"))).toBeNull();
  expect(await admin.evaluate(() => document.cookie)).not.toContain(
    "neuro-session",
  );
  await admin.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(admin).toHaveURL(base + "/");
  await admin.goto(base + "/admin");
  await expect(admin).toHaveURL(base + "/login");
  pass("single-use admin setup, protected cookie and logout");
  await login(admin, "admin@example.test");
  await admin.goto(base + "/admin");
  const section = (name) =>
    admin.getByRole("button", { name, exact: true }).click();
  const review = () =>
    admin.getByRole("button", { name: "Review", exact: true }).first().click();
  await expect(admin.getByText("Doctor review queue")).toBeVisible();
  fs.mkdirSync("test-results", { recursive: true });
  await admin.screenshot({
    path: "test-results/admin-overview.png",
    fullPage: true,
  });
  await section("Doctor reviews");
  await review();
  const downloadPromise = admin.waitForEvent("download");
  await admin.getByRole("link", { name: "synthetic-license.pdf" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("synthetic-license.pdf");
  pass("administrator downloads protected verification document");
  await admin.getByRole("button", { name: "Approve", exact: true }).click();
  await section("Confirm");
  await expect(admin.getByText("No matching applications")).toBeVisible();
  await admin.getByLabel("Status", { exact: true }).selectOption("approved");
  await expect(
    admin.getByText("Synthetic Doctor", { exact: true }),
  ).toBeVisible();
  await section("System health");
  await expect(
    admin.getByText("Not configured", { exact: true }),
  ).toBeVisible();
  pass("administrator approval and honest system health UI");
  await section("Accounts");
  await admin.getByRole("searchbox").fill("doctor@example.test");
  await expect(admin.getByText("1 result", { exact: true })).toBeVisible();
  await section("Details");
  await section("Flag for follow-up");
  await section("Confirm");
  await expect(admin.getByRole("dialog")).toHaveCount(0);
  await section("Follow-ups");
  await expect(
    admin.getByText("Check registration", { exact: true }),
  ).toBeVisible();
  await section("Details");
  await section("Resolve follow-up");
  await section("Confirm");
  await expect(admin.getByText("No matching follow-ups")).toBeVisible();
  await section("Activity log");
  await expect(
    admin.getByText("Approved doctor", { exact: true }),
  ).toBeVisible();
  await expect(
    admin.getByText("Resolved follow-up", { exact: true }),
  ).toBeVisible();
  pass("admin directory search, review flags and activity history");
  await doctor.context().clearCookies();
  await doctor.evaluate(() => localStorage.clear());
  await login(doctor, "doctor@example.test");
  pass("approved doctor login");
  const content = await doctor.request.post(base + "/api/posts", {
    headers: { Origin: base },
    data: {
      title: "Synthetic browser post",
      content: "Public demonstration article",
      category: "tips",
    },
  });
  expect(content.status()).toBe(201);
  const post = (await content.json()).post;
  const comment = await doctor.request.post(
    base + "/api/posts/" + post._id + "/comment",
    {
      headers: { Origin: base },
      data: { content: "Synthetic public comment" },
    },
  );
  expect(comment.status()).toBe(200);
  await section("Community posts");
  await review();
  await section("Hide comment");
  await section("Confirm");
  await expect(admin.getByText(/1 hidden/)).toBeVisible();
  await review();
  await section("Restore comment");
  await section("Confirm");
  await expect(admin.getByRole("dialog")).toHaveCount(0);
  await review();
  await section("Hide post");
  await section("Confirm");
  await expect(
    admin.getByText("Hidden", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  expect(
    (await (await doctor.request.get(base + "/api/posts")).json()).length,
  ).toBe(0);
  await review();
  await section("Restore post");
  await section("Confirm");
  await expect(admin.getByRole("dialog")).toHaveCount(0);
  expect(
    (await (await doctor.request.get(base + "/api/posts")).json()).length,
  ).toBe(1);
  pass("reversible post and comment moderation updates the community feed");
  await register(student, "Synthetic Student", "student@example.test");
  await student.reload();
  await expect(
    student.getByRole("heading", { name: "Welcome back, Synthetic Student!" }),
  ).toBeVisible();
  pass("student registration and persisted authentication after reload");
  await student.goto(base + "/doctors");
  await student
    .getByRole("button", { name: "Book Session", exact: true })
    .click();
  await student
    .getByPlaceholder("Brief title for your session")
    .fill("Synthetic browser session");
  await student
    .getByPlaceholder("Describe what you'd like to discuss...")
    .fill("Synthetic browser test only");
  await student
    .locator("input[type=datetime-local]")
    .fill(new Date(Date.now() + 86400000).toISOString().slice(0, 16));
  const bookingDialog = student.waitForEvent("dialog").then((d) => d.accept());
  await student.locator("button[type=submit]").click();
  await bookingDialog;
  await student.goto(base + "/sessions");
  await expect(
    student.getByText("Synthetic browser session", { exact: true }),
  ).toBeVisible();
  pass("student books and lists a counseling request");
  await doctor.goto(base + "/sessions");
  await doctor.getByRole("button", { name: "Respond", exact: true }).click();
  await doctor.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(
    doctor.getByRole("button", { name: "Open Chat", exact: true }),
  ).toBeVisible();
  pass("assigned doctor approves a counseling request");
  await student.reload();
  await student.getByRole("button", { name: "Open Chat", exact: true }).click();
  await doctor.getByRole("button", { name: "Open Chat", exact: true }).click();
  await expect(student.getByPlaceholder("Type your message...")).toBeEnabled();
  await expect(doctor.getByPlaceholder("Type your message...")).toBeEnabled();
  await student
    .getByPlaceholder("Type your message...")
    .fill("Synthetic browser real-time message");
  await student.locator("button[type=submit]").click();
  await expect(
    doctor.getByText("Synthetic browser real-time message", { exact: true }),
  ).toBeVisible();
  pass("two-browser real-time text chat");
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB1sAAAAASUVORK5CYII=",
    "base64",
  );
  await student.locator("input[type=file]").setInputFiles({
    name: "synthetic-image.png",
    mimeType: "image/png",
    buffer: png,
  });
  await expect(doctor.locator('img[alt="Shared image"]')).toBeVisible();
  expect(
    await doctor
      .locator('img[alt="Shared image"]')
      .evaluate((img) => img.naturalWidth),
  ).toBeGreaterThan(0);
  pass("protected image upload and authenticated rendering");
  await student.locator("input[type=file]").setInputFiles({
    name: "synthetic-note.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Synthetic browser note"),
  });
  await expect(
    doctor.getByText("synthetic-note.txt", { exact: true }),
  ).toBeVisible();
  const fileDownload = doctor.waitForEvent("download");
  await doctor.getByRole("link", { name: "Download", exact: true }).click();
  expect((await fileDownload).suggestedFilename()).toBe("synthetic-note.txt");
  pass("protected chat file download");
  await student.reload();
  await expect(
    student.getByText("Synthetic browser real-time message", { exact: true }),
  ).toBeVisible();
  await expect(student.getByPlaceholder("Type your message...")).toBeEnabled();
  await student
    .getByPlaceholder("Type your message...")
    .fill("Synthetic message after reload");
  await student.locator("button[type=submit]").click();
  await expect(
    doctor.getByText("Synthetic message after reload", { exact: true }),
  ).toBeVisible();
  pass("chat history and reconnect room membership after reload");
  await student.goto(base + "/admin");
  await expect(student).toHaveURL(base + "/dashboard");
  pass("student cannot enter the administrator UI");
  await section("Session reports");
  await admin
    .getByRole("combobox", { name: "Reporting period" })
    .selectOption("7");
  const file = admin.waitForEvent("download");
  await section("Export CSV");
  const csv = fs.readFileSync(await (await file).path(), "utf8");
  expect(csv.trim().split("\n")).toHaveLength(8);
  expect(csv).not.toMatch(/Synthetic|@example|chatRoom/);
  await expect(admin.getByText("Synthetic browser session")).toHaveCount(0);
  pass(
    "session report exports seven daily totals without participant or counseling data",
  );
  await admin.setViewportSize({ width: 390, height: 844 });
  await section("Open navigation");
  await section("Overview");
  await expect(admin.getByText("Doctor review queue")).toBeVisible();
  expect(
    await admin.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await admin.screenshot({
    path: "test-results/admin-mobile.png",
    fullPage: true,
  });
  await section("Open navigation");
  await section("Accounts");
  await expect(
    admin.getByText("Synthetic Student", { exact: true }),
  ).toBeVisible();
  expect(
    await admin.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await admin.screenshot({
    path: "test-results/admin-directory.png",
    fullPage: true,
  });
  pass(
    "mobile admin navigation, overview and account directory fit a phone screen",
  );
  await student.goto(base + "/ai-chat");
  await student
    .getByPlaceholder(
      "Share your thoughts, feelings, or ask about mental health...",
    )
    .fill("I feel stressed with synthetic homework");
  await student.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    student.getByText(/I'm having trouble connecting right now/),
  ).toBeVisible();
  pass("AI counselor shows a graceful missing-configuration fallback");
  await student.setViewportSize({ width: 390, height: 844 });
  await student.goto(base);
  await expect(
    student.getByRole("heading", { name: /Mental Wellness/, level: 1 }),
  ).toBeVisible();
  expect(
    await student.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  pass("mobile home layout remains within the viewport");
  const recovery = await createPage();
  const address = "recovery@example.test";
  const cdp = await recovery.context().newCDPSession(recovery);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send(
    "WebAuthn.addVirtualAuthenticator",
    {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    },
  );
  await register(recovery, "Synthetic Recovery", address);
  const settings = recovery
    .locator("details")
    .filter({ hasText: "Recovery passkey" });
  await settings.locator("summary").click();
  const currentPassword = settings.getByLabel("Current password");
  await currentPassword.fill("Incorrect synthetic password");
  await settings.getByRole("button", { name: "Create passkey" }).click();
  await expect(settings.getByRole("alert")).toContainText("current password");
  await currentPassword.fill(password);
  await settings.getByRole("button", { name: "Create passkey" }).click();
  await expect(settings.getByRole("status")).toContainText(
    "Recovery passkey enabled",
  );
  const keys = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
  expect(keys.credentials.length).toBe(1);
  expect(keys.credentials[0].isResidentCredential).toBe(true);
  await currentPassword.fill(password);
  await settings.getByRole("button", { name: "Replace passkey" }).click();
  await expect(settings.getByRole("status")).toContainText(
    "Recovery passkey enabled",
  );
  const replacementKeys = await cdp.send("WebAuthn.getCredentials", {
    authenticatorId,
  });
  expect(replacementKeys.credentials).toHaveLength(1);
  expect(replacementKeys.credentials[0].credentialId).not.toBe(
    keys.credentials[0].credentialId,
  );
  pass(
    "password-confirmed enrollment creates a discoverable passkey on a virtual authenticator",
  );

  await recovery.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(recovery).toHaveURL(base + "/");
  await recovery.setViewportSize({ width: 390, height: 844 });
  await recovery.goto(base + "/login");
  await recovery.getByRole("link", { name: "Forgot password?" }).click();
  const verify = recovery.getByRole("button", { name: "Use a passkey" });
  await expect(verify).toBeVisible();
  await expect(recovery.locator("input[type=email]")).toHaveCount(0);
  let assertion;
  recovery.on("request", (request) => {
    if (request.url() === base + "/api/auth/passkey/recover")
      assertion = request.postDataJSON();
  });
  await verify.click();
  await expect(recovery.getByText(/Passkey verified for/)).toBeVisible();
  expect((await recovery.request.get(base + "/api/auth/me")).status()).toBe(
    401,
  );
  const replay = await recovery.request.post(
    base + "/api/auth/passkey/recover",
    {
      data: assertion,
      headers: { Origin: base },
    },
  );
  expect(replay.status()).toBe(400);
  pass(
    "device verification grants only password recovery and rejects replay of the same assertion",
  );
  expect(
    await recovery.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  const nextPassword = "change2#";
  await recovery.getByLabel("New password", { exact: true }).fill("example1");
  await recovery.getByLabel("Confirm new password").fill("example1");
  await recovery.getByRole("button", { name: "Reset password" }).click();
  await expect(recovery.getByRole("alert")).toContainText(
    "at least one symbol",
  );
  await recovery.getByLabel("New password", { exact: true }).fill(nextPassword);
  await recovery
    .getByLabel("Confirm new password")
    .fill("Wrong synthetic password");
  const submitReset = recovery.getByRole("button", { name: "Reset password" });
  await submitReset.click();
  await expect(recovery.getByRole("alert")).toHaveText(
    "Passwords do not match.",
  );
  await recovery.getByLabel("Confirm new password").fill(nextPassword);
  await submitReset.click();
  await expect(
    recovery.getByRole("heading", { name: "Password updated" }),
  ).toBeVisible();
  await recovery.getByRole("link", { name: "Sign in", exact: true }).click();
  await recovery.locator("#email").fill(address);
  await recovery.locator("#password").fill(nextPassword);
  await recovery.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(recovery).toHaveURL(base + "/dashboard");
  pass(
    "mobile passkey recovery, password confirmation and sign-in with the new password",
  );
  await settings.locator("summary").click();
  await currentPassword.fill(nextPassword);
  recovery.once("dialog", (dialog) => dialog.accept());
  await settings.getByRole("button", { name: "Remove passkey" }).click();
  await expect(settings.getByRole("status")).toContainText("Passkey removed");
  await recovery.setViewportSize({ width: 1440, height: 1000 });
  await recovery.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(recovery).toHaveURL(base + "/");
  await recovery.goto(base + "/forgot-password");
  await verify.click();
  await expect(recovery.getByRole("alert")).toContainText(
    "verification failed",
  );
  pass(
    "removing a passkey revokes the copy still present on the virtual device",
  );
  fs.mkdirSync("test-results", { recursive: true });
  await student.screenshot({
    path: "test-results/mobile-home.png",
    fullPage: true,
  });
  expect(errors).toEqual([]);
  pass("no browser JavaScript errors across the tested flows");
  console.log(checks + " browser checks passed. Synthetic database only.");
} catch (e) {
  for (const page of browser?.contexts().flatMap((c) => c.pages()) || []) {
    if (new URL(page.url()).pathname === "/admin") {
      await page
        .screenshot({ path: "test-results/admin-error.png", fullPage: true })
        .catch(() => {});
      console.log("Admin test path", new URL(page.url()).search);
    }
  }
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (io) await new Promise((r) => io.close(r));
  await mongoose.disconnect();
  await mongo?.stop();
}
