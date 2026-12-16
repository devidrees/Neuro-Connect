import express from "express";
import jwt from "jsonwebtoken";
import rateLimit from "express-rate-limit";
import User from "../models/User.js";
import Upload from "../models/Upload.js";
import { authenticate } from "../middleware/auth.js";
import { upload, saveUpload } from "../uploads.js";
import { userView } from "../privacy.js";
const router = express.Router();
router.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 50,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  }),
);
const token = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: "24h",
    algorithm: "HS256",
  });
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
        password.length > 72
      )
        return res
          .status(400)
          .json({
            message:
              "Name, valid email and an 8 to 72 character password are required",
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
      if (await User.exists({ email }))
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
      res
        .status(201)
        .json({
          message:
            role === "doctor"
              ? "Doctor registration successful. Please wait for admin verification."
              : "Registration successful",
          user: userView(user),
          token: token(user._id),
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
router.post("/login", async (req, res, next) => {
  try {
    if (
      typeof req.body.password !== "string" ||
      typeof req.body.email !== "string"
    )
      return res.status(400).json({ message: "Email and password required" });
    const user = await User.findOne({ email: cleanEmail(req.body.email) });
    if (!user || !(await user.comparePassword(req.body.password)))
      return res.status(401).json({ message: "Invalid credentials" });
    if (
      !user.isActive ||
      (user.role === "doctor" && user.verificationStatus !== "approved")
    )
      return res
        .status(403)
        .json({ message: "Account inactive or pending verification" });
    res.json({
      message: "Login successful",
      user: userView(user),
      token: token(user._id),
    });
  } catch (e) {
    next(e);
  }
});
router.get("/me", authenticate, (req, res) => res.json(userView(req.user)));
export default router;
