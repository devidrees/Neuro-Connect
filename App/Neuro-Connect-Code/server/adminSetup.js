import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { adminEmail } from "./config.js";
import User, { hashPassword } from "./models/User.js";
import LoginSession from "./models/LoginSession.js";

function setupEnabled() {
  return (
    /^[a-f0-9]{64}$/.test(process.env.ADMIN_SETUP_HASH || "") &&
    Date.parse(process.env.ADMIN_SETUP_EXPIRES_AT) > Date.now()
  );
}

// Reserve the owner before serving traffic. Only an explicitly named former
// administrator may be replaced. Never promote an existing public account.
export async function prepareAdmin() {
  await User.init();
  if (!adminEmail() || !setupEnabled()) return;
  const email = adminEmail();
  const existing = await User.findOne({ role: "admin" });
  if (existing?.email === email) return;
  const previous = process.env.ADMIN_MIGRATE_FROM?.trim().toLowerCase();
  if (existing && existing.email !== previous)
    throw new Error("Administrator migration requires the previous address");
  if (await User.exists({ email }))
    throw new Error("Administrator address is already registered");
  const fields = {
    name: "Administrator",
    email,
    role: "admin",
    isActive: false,
    adminSetupPending: true,
    verificationStatus: "approved",
  };
  const unusablePassword = randomBytes(32).toString("hex");
  if (!existing) {
    await User.create({ ...fields, password: unusablePassword });
    return;
  }
  // Keep the ID used by doctor verification records and invalidate the old password.
  await LoginSession.deleteMany({ user: existing._id });
  const result = await User.updateOne(
    { _id: existing._id, email: previous, role: "admin" },
    {
      $set: { ...fields, password: await hashPassword(unusablePassword) },
      $unset: { recoveryCodeHash: 1 },
      $inc: { sessionVersion: 1 },
    },
  );
  if (!result.matchedCount)
    throw new Error("Administrator changed during setup");
}

export async function activateAdmin(email, code, password) {
  if (
    !setupEnabled() ||
    !email ||
    email !== adminEmail() ||
    typeof code !== "string" ||
    !/^[a-f0-9]{64}$/.test(code)
  )
    return null;
  const digest = createHash("sha256")
    .update(email + ":" + code)
    .digest();
  if (
    !timingSafeEqual(digest, Buffer.from(process.env.ADMIN_SETUP_HASH, "hex"))
  )
    return null;

  // One atomic transition wins even when two tabs submit the same invitation.
  const hash = await hashPassword(password);
  if (!setupEnabled()) return null;
  return User.findOneAndUpdate(
    { email, role: "admin", isActive: false, adminSetupPending: true },
    {
      $set: { password: hash, isActive: true },
      $unset: { adminSetupPending: 1 },
    },
    { returnDocument: "after" },
  ).select("+sessionVersion");
}
