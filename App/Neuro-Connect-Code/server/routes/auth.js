import express from "express";
import rateLimit from "express-rate-limit";
import User from "../models/User.js";
import Upload from "../models/Upload.js";
import {
  allowedIdentity,
  authenticate,
  endSession,
  issueSession,
} from "../middleware/auth.js";
import { activateAdmin } from "../adminSetup.js";
import { adminEmail } from "../config.js";
import { upload, saveUpload } from "../uploads.js";
import { userView } from "../privacy.js";
import recoveryRoutes, { issueRecoveryCode } from "./recovery.js";
const router = express.Router();
router.use(recoveryRoutes);
router.use(
  ["/login", "/register", "/admin-setup"],
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 50,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  }),
);
const cleanEmail = (value) =>
  typeof value === "string" ? value.trim().toLowerCase() : "";
router.post(
  "/register",
  upload().array("documents", 5),
  async (req, res, next) => {
    let user;
    try {
      const { name, password, specialization, qualifications, licenseNumber } =
        req.body;
      const email = cleanEmail(req.body.email),
        role = req.body.role || "student";
      if (!["student", "doctor"].includes(role))
        return res.status(400).json({ message: "Invalid registration role" });
      if (
        typeof name !== "string" ||
        !name.trim() ||
        !/^\S+@\S+\.\S+$/.test(email) ||
        typeof password !== "string" ||
        password.length < 8 ||
        Buffer.byteLength(password) > 72
      )
        return res.status(400).json({
          message:
            "Name, valid email and a password of at least 8 characters and at most 72 bytes are required",
        });
      const experience = Number(req.body.experience);
      if (
        role === "doctor" &&
        (!specialization?.trim() ||
          !qualifications?.trim() ||
          !licenseNumber?.trim() ||
          !Number.isFinite(experience) ||
          experience < 0)
      )
        return res
          .status(400)
          .json({ message: "Complete all doctor qualifications" });
      if (email === adminEmail() || (await User.exists({ email })))
        return res.status(409).json({ message: "Email already registered" });
      user = await User.create({
        name: name.trim(),
        email,
        password,
        role,
        ...(role === "doctor"
          ? {
              specialization,
              qualifications,
              licenseNumber,
              experience,
              isActive: false,
            }
          : {}),
      });
      if (role === "doctor") {
        for (const file of req.files || [])
          user.documents.push({
            name: file.originalname,
            path: await saveUpload(file, user._id, "documents"),
          });
        await user.save();
      }
      const recoveryCode = await issueRecoveryCode(user);
      await issueSession(res, user);
      res.status(201).json({
        recoveryCode,
        message:
          role === "doctor"
            ? "Doctor registration successful. Please wait for admin verification."
            : "Registration successful",
        user: userView(user),
      });
    } catch (e) {
      if (user) {
        await Upload.deleteMany({ owner: user._id });
        await User.deleteOne({ _id: user._id });
      }
      next(e);
    }
  },
);
router.post("/admin-setup", async (req, res, next) => {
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
    const user = await activateAdmin(cleanEmail(email), code, password);
    if (!user)
      return res.status(403).json({
        message:
          "Check your email address. This setup link may have expired or already been used.",
      });
    const recoveryCode = await issueRecoveryCode(user);
    await issueSession(res, user);
    res.json({ user: userView(user), recoveryCode });
  } catch (error) {
    next(error);
  }
});
router.post("/login", async (req, res, next) => {
  try {
    if (
      typeof req.body?.password !== "string" ||
      typeof req.body.email !== "string"
    )
      return res.status(400).json({ message: "Email and password required" });
    const user = await User.findOne({
      email: cleanEmail(req.body.email),
    }).select("+sessionVersion +recoveryCodeHash");
    if (
      !user ||
      !allowedIdentity(user) ||
      (user.role === "admin" && Buffer.byteLength(req.body.password) > 72) ||
      !(await user.comparePassword(req.body.password))
    )
      return res.status(401).json({ message: "Invalid credentials" });
    if (
      !user.isActive ||
      (user.role === "doctor" && user.verificationStatus !== "approved")
    )
      return res
        .status(403)
        .json({ message: "Account inactive or pending verification" });
    const recoveryCode = await issueRecoveryCode(user);
    await issueSession(res, user);
    res.json({
      message: "Login successful",
      recoveryCode,
      user: userView(user),
    });
  } catch (e) {
    next(e);
  }
});
router.post("/logout", async (req, res, next) => {
  try {
    await endSession(req, res);
    res.sendStatus(204);
  } catch (error) {
    next(error);
  }
});
router.get("/me", authenticate, (req, res) => res.json(userView(req.user)));
export default router;
