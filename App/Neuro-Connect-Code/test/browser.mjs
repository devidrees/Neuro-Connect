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
let mongo, browser, app, server, io;
const password = "Browser-synthetic-only!";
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
  const inbox = new Map();
  const sendOtp = async (email, code) => inbox.set(email, code);
  ({ app, server, io } = createApplication({ sendOtp }));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + server.address().port;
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
  await admin.getByRole("button", { name: /Pending Approvals/ }).click();
  const downloadPromise = admin.waitForEvent("download");
  await admin.getByRole("link", { name: "synthetic-license.pdf" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("synthetic-license.pdf");
  pass("administrator downloads protected verification document");
  await admin.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(
    admin.getByRole("button", { name: "Pending Approvals (0)", exact: true }),
  ).toBeVisible();
  await admin
    .getByRole("button", { name: "System Health", exact: true })
    .click();
  await expect(
    admin.getByText("Not configured", { exact: true }),
  ).toBeVisible();
  pass("administrator approval and honest system health UI");
  await doctor.context().clearCookies();
  await doctor.evaluate(() => localStorage.clear());
  await login(doctor, "doctor@example.test");
  pass("approved doctor login");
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
  await register(recovery, "Synthetic Recovery", address);
  await expect(
    recovery.getByText(/recovery code|password recovery/i),
  ).toHaveCount(0);
  await recovery.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(recovery).toHaveURL(base + "/");
  await recovery.setViewportSize({ width: 390, height: 844 });
  await recovery.goto(base + "/login");
  await recovery.locator("#email").fill(address);
  await recovery.getByRole("link", { name: "Forgot password?" }).click();
  await expect(recovery.getByLabel("Email address")).toHaveValue(address);
  const send = recovery.getByRole("button", { name: "Send code" });
  app.locals.sendOtp = null;
  await send.click();
  await expect(recovery.getByRole("alert")).toContainText(
    "temporarily unavailable",
  );
  expect(inbox.has(address)).toBe(false);
  await expect(recovery.getByLabel("Email address")).toHaveValue(address);
  pass("missing sender configuration shows an error without claiming delivery");
  app.locals.sendOtp = sendOtp;
  await send.click();
  await expect(
    recovery.getByRole("heading", { name: "Check your email" }),
  ).toBeVisible();
  await expect(
    recovery.getByRole("button", { name: /Resend code in/ }),
  ).toBeDisabled();
  const code = inbox.get(address);
  expect(code).toMatch(/^\d{6}$/);
  await expect(recovery.getByText(code)).toHaveCount(0);
  expect(
    await recovery.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  const otp = recovery.getByLabel("Email code (OTP)");
  await otp.fill(code);

  const nextPassword = "Synthetic replacement password";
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
  await otp.fill(code === "000000" ? "000001" : "000000");
  await submitReset.click();
  await expect(recovery.getByRole("alert")).toContainText("invalid or expired");
  await otp.fill(code);
  await submitReset.click();
  await expect(
    recovery.getByRole("heading", { name: "Password updated" }),
  ).toBeVisible();
  await recovery.getByRole("link", { name: "Sign in", exact: true }).click();
  await recovery.locator("#email").fill(address);
  await recovery.locator("#password").fill(nextPassword);
  await recovery.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(recovery).toHaveURL(base + "/dashboard");
  await expect(
    recovery.getByText(/recovery code|password recovery/i),
  ).toHaveCount(0);
  pass(
    "mobile email OTP reset, wrong code, password confirmation and sign-in with new password",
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
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (io) await new Promise((r) => io.close(r));
  await mongoose.disconnect();
  await mongo?.stop();
}
