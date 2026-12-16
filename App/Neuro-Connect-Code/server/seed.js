import "./config.js";
import mongoose from "mongoose";
import User from "./models/User.js";
import { validateConfig } from "./config.js";
try {
  validateConfig();
  const {
    ADMIN_EMAIL,
    ADMIN_PASSWORD,
    ADMIN_NAME = "Administrator",
  } = process.env;
  if (
    !ADMIN_EMAIL ||
    !ADMIN_PASSWORD ||
    ADMIN_PASSWORD.length < 12 ||
    ADMIN_PASSWORD.length > 72
  )
    throw new Error("Set ADMIN_EMAIL and a 12 to 72 character ADMIN_PASSWORD");
  await mongoose.connect(process.env.MONGODB_URI);
  if (await User.exists({ email: ADMIN_EMAIL.trim().toLowerCase() }))
    throw new Error("Account already exists; refusing to overwrite");
  await User.create({
    name: ADMIN_NAME,
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
    role: "admin",
    isActive: true,
    verificationStatus: "approved",
  });
  console.log(
    "Administrator created. Remove ADMIN_PASSWORD from the environment.",
  );
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
