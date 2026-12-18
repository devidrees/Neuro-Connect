import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
dotenv.config({
  path: fileURLToPath(new URL("./.env", import.meta.url)),
  quiet: true,
});
export function validateConfig() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required");
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)
    throw new Error("JWT_SECRET must contain at least 32 characters");
  if (
    (process.env.NODE_ENV === "production" || adminEmail()) &&
    !/^[^\s,@;]+@[^\s,@;]+\.[^\s,@;]+$/.test(adminEmail())
  )
    throw new Error("A single ADMIN_EMAIL is required");
}
export const adminEmail = () =>
  process.env.ADMIN_EMAIL?.trim().toLowerCase() || "";
export const origins = () =>
  (process.env.CLIENT_URL || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
export function allowOrigin(origin) {
  if (!origin) return true;
  if (origins().includes(origin)) return true;
  if (process.env.RENDER_EXTERNAL_URL === origin) return true;
  try {
    const url = new URL(origin);
    return (
      process.env.NODE_ENV !== "production" &&
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname)
    );
  } catch {
    return false;
  }
}
