import jwt from "jsonwebtoken";
import User from "../models/User.js";
export async function tokenUser(token) {
  const decoded = jwt.verify(token, process.env.JWT_SECRET, {
    algorithms: ["HS256"],
  });
  const user = await User.findById(decoded.id).select("-password");
  if (
    !user ||
    (user.role !== "doctor" && !user.isActive) ||
    (user.role === "doctor" &&
      user.verificationStatus === "approved" &&
      !user.isActive)
  )
    throw new Error("Inactive account");
  return user;
}
export const authenticate = async (req, res, next) => {
  try {
    const match = /^Bearer (.+)$/.exec(req.get("Authorization") || "");
    if (!match)
      return res.status(401).json({ message: "Authentication required" });
    req.user = await tokenUser(match[1]);
    next();
  } catch {
    res.status(401).json({ message: "Invalid or expired token" });
  }
};
export const authorize =
  (...roles) =>
  (req, res, next) =>
    roles.includes(req.user.role)
      ? next()
      : res.status(403).json({ message: "Access denied" });
export const requireActiveDoctor = (req, res, next) =>
  req.user.role === "doctor" &&
  (!req.user.isActive || req.user.verificationStatus !== "approved")
    ? res.status(403).json({ message: "Doctor verification required" })
    : next();
