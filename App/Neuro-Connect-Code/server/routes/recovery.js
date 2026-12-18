import { createHash, randomBytes } from "node:crypto";
import express from "express";
import rateLimit from "express-rate-limit";
import User, { hashPassword } from "../models/User.js";
import { allowedIdentity, authenticate } from "../middleware/auth.js";

const router = express.Router();
const digest = (code) => createHash("sha256").update(code).digest("hex");
const invalid = {
  message: "Check your email and recovery code. Each code works once.",
};

// Bind creation to the password that was just verified. A concurrent login
// cannot replace a code, and an old login cannot undo a password reset.
export async function issueRecoveryCode(user, replace = false) {
  if (user.recoveryCodeHash && !replace) return;
  const code = randomBytes(16).toString("hex");
  const result = await User.updateOne(
    {
      _id: user._id,
      password: user.password,
      recoveryCodeHash: user.recoveryCodeHash ?? { $exists: false },
    },
    { $set: { recoveryCodeHash: digest(code) } },
  );
  if (result.modifiedCount) return code.match(/.{4}/g).join("-");
}

router.use(
  ["/recovery-code", "/reset-password"],
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 15,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Too many attempts. Please try again in 15 minutes." },
  }),
);

router.post("/recovery-code", authenticate, async (req, res, next) => {
  try {
    const password = req.body?.password;
    const user = await User.findById(req.user.id).select(
      "+recoveryCodeHash +sessionVersion",
    );
    if (
      !user ||
      !allowedIdentity(user) ||
      user.sessionVersion !== req.user.sessionVersion ||
      typeof password !== "string" ||
      !(await user.comparePassword(password))
    )
      return res.status(403).json({ message: "Check your current password." });
    const recoveryCode = await issueRecoveryCode(user, true);
    if (!recoveryCode)
      return res
        .status(409)
        .json({ message: "Account changed. Please sign in again." });
    res.json({ recoveryCode });
  } catch (error) {
    next(error);
  }
});

router.post("/reset-password", async (req, res, next) => {
  try {
    const { email, code, password } = req.body || {};
    if (
      typeof password !== "string" ||
      password.trim().length < 15 ||
      Buffer.byteLength(password) > 72
    )
      return res
        .status(400)
        .json({ message: "Use at least 15 characters and at most 72 bytes." });
    const cleanCode =
      typeof code === "string" ? code.toLowerCase().replace(/[\s-]/g, "") : "";
    if (typeof email !== "string" || !/^[a-f0-9]{32}$/.test(cleanCode))
      return res.status(400).json(invalid);
    const match = {
      email: email.trim().toLowerCase(),
      recoveryCodeHash: digest(cleanCode),
      adminSetupPending: { $ne: true },
    };
    const user = await User.findOne(match).select("+sessionVersion");
    if (!user || !allowedIdentity(user)) return res.status(400).json(invalid);

    // Consume the code and invalidate every existing JWT in the same write.
    // Login records expire via their TTL index, including any in-flight login.
    const result = await User.updateOne(
      { ...match, _id: user._id, role: user.role },
      {
        $set: { password: await hashPassword(password) },
        $unset: { recoveryCodeHash: 1 },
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
