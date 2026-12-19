import {
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import express from "express";
import rateLimit from "express-rate-limit";
import User, { hashPassword } from "../models/User.js";
import { allowedIdentity } from "../middleware/auth.js";

const router = express.Router();
const maxAttempts = 5;
const invalid = {
  message:
    "This code is invalid or expired. Check the latest email or request a new code.",
};
const limit = (count, options = {}) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: count,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Too many attempts. Please try again in 15 minutes." },
    ...options,
  });

function address(value) {
  if (typeof value !== "string") return "";
  const email = value.trim().toLowerCase();
  return email.length <= 254 &&
    /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)
    ? email
    : "";
}

// A bare hash of a six-digit code is easy to guess from a database copy.
function digest(email, nonce, code) {
  return createHmac("sha256", process.env.JWT_SECRET)
    .update(JSON.stringify(["password-reset", email, nonce, code]))
    .digest();
}

async function deliver(sendOtp, email, code, nonce) {
  try {
    await sendOtp(email, code);
  } catch {
    // Never log the provider response, destination or OTP.
    console.error(
      "Password reset email failed. Check the transactional email service.",
    );
    await User.updateOne(
      { email, "passwordReset.nonce": nonce },
      { $unset: { passwordReset: 1 } },
    ).catch(() => console.error("Could not clear undelivered password reset."));
  }
}

// Apply the same mailbox limit to every address, including unknown accounts.
const mailboxLimit = limit(5, {
  keyGenerator: (req) => address(req.body?.email) || "invalid",
});

router.post(
  "/forgot-password",
  limit(10),
  mailboxLimit,
  async (req, res, next) => {
    try {
      const email = address(req.body?.email);
      if (!email)
        return res
          .status(400)
          .json({ message: "Enter a valid email address." });
      const { sendOtp } = req.app.locals;
      if (!sendOtp)
        return res.status(503).json({
          message:
            "Password reset emails are temporarily unavailable. Please try again later.",
        });

      const now = Date.now();
      const nonce = randomBytes(16).toString("hex");
      const code = String(randomInt(1_000_000)).padStart(6, "0");
      // Claim the send atomically so parallel requests cannot bypass the cooldown.
      const user = await User.findOneAndUpdate(
        {
          email,
          adminSetupPending: { $ne: true },
          $or: [
            { "passwordReset.sentAt": { $exists: false } },
            { "passwordReset.sentAt": { $lte: new Date(now - 60_000) } },
          ],
        },
        {
          $set: {
            passwordReset: {
              nonce,
              digest: digest(email, nonce, code).toString("hex"),
              sentAt: new Date(now),
              expiresAt: new Date(now + 600_000),
              attempts: 0,
            },
          },
        },
      ).select("email role isActive");

      // The HTTP response never waits on the email provider or discloses membership.
      res.status(202).json({
        message:
          "If this account is eligible, check your email for a six-digit code.",
      });
      if (user && allowedIdentity(user))
        void deliver(sendOtp, user.email, code, nonce);
    } catch (error) {
      next(error);
    }
  },
);

router.post("/reset-password", limit(25), async (req, res, next) => {
  try {
    const { code, password } = req.body || {};
    const email = address(req.body?.email);
    if (
      typeof password !== "string" ||
      password.trim().length < 15 ||
      Buffer.byteLength(password) > 72
    )
      return res
        .status(400)
        .json({ message: "Use at least 15 characters and at most 72 bytes." });
    if (!email || typeof code !== "string" || !/^\d{6}$/.test(code))
      return res.status(400).json(invalid);

    // Reserve one attempt before comparing, including for concurrent submissions.
    const user = await User.findOneAndUpdate(
      {
        email,
        adminSetupPending: { $ne: true },
        "passwordReset.expiresAt": { $gt: new Date() },
        "passwordReset.attempts": { $lt: maxAttempts },
      },
      { $inc: { "passwordReset.attempts": 1 } },
    ).select("+passwordReset +sessionVersion");
    if (!user || !allowedIdentity(user)) return res.status(400).json(invalid);
    const challenge = user.passwordReset;
    if (
      !timingSafeEqual(
        Buffer.from(challenge.digest, "hex"),
        digest(email, challenge.nonce, code),
      )
    )
      return res.status(400).json(invalid);

    // Recheck expiry and nonce after hashing. Only one reset can consume the OTP.
    const hash = await hashPassword(password);
    const result = await User.updateOne(
      {
        _id: user._id,
        email,
        role: user.role,
        adminSetupPending: { $ne: true },
        "passwordReset.nonce": challenge.nonce,
        "passwordReset.expiresAt": { $gt: new Date() },
      },
      {
        $set: { password: hash },
        $unset: { passwordReset: 1 },
        $inc: { sessionVersion: 1 },
      },
    );
    if (!result.modifiedCount) return res.status(400).json(invalid);
    req.app.locals.disconnectAccount(user.id, user.sessionVersion ?? 0);
    res.sendStatus(204);
  } catch (error) {
    next(error);
  }
});

export default router;
