import "./config.js";
import mongoose from "mongoose";
import User from "./models/User.js";
import { validateConfig, adminEmail } from "./config.js";
try {
  validateConfig();
  const { ADMIN_PASSWORD, ADMIN_NAME = "Administrator" } = process.env;
  if (
    !adminEmail() ||
    !ADMIN_PASSWORD ||
    ADMIN_PASSWORD.trim().length < 15 ||
    Buffer.byteLength(ADMIN_PASSWORD) > 72
  )
    throw new Error(
      "Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 15 characters, at most 72 bytes)",
    );
  await mongoose.connect(process.env.MONGODB_URI);
  await User.init();
  if (await User.exists({ $or: [{ email: adminEmail() }, { role: "admin" }] }))
    throw new Error("Account already exists; refusing to overwrite");
  await User.create({
    name: ADMIN_NAME,
    email: adminEmail(),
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
