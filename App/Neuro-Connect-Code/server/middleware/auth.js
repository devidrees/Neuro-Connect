import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { parse } from "cookie";
import { adminEmail } from "../config.js";
import User from "../models/User.js";
import LoginSession from "../models/LoginSession.js";

const issuer = "neuro-connect";
const audience = "neuro-connect-app";
const cookieName = () =>
  process.env.NODE_ENV === "production"
    ? "__Host-neuro-session"
    : "neuro-session";
const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict",
  path: "/",
});

export function sessionToken(headers) {
  if (headers.authorization)
    return /^Bearer (\S+)$/i.exec(headers.authorization)?.[1];
  return parse(headers.cookie || "")[cookieName()];
}

export function allowedIdentity(user) {
  return user.role === "admin"
    ? Boolean(adminEmail()) && user.email === adminEmail() && user.isActive
    : user.email !== adminEmail();
}

export async function issueSession(res, user) {
  if (!allowedIdentity(user)) throw new Error("Invalid account");
  const lifetime = user.role === "admin" ? 1800 : 7200;
  const jti = randomUUID();
  const token = jwt.sign(
    {
      role: user.role,
      version: user.sessionVersion ?? 0,
      ...(user.role === "admin" && { email: user.email }),
    },
    process.env.JWT_SECRET,
    {
      algorithm: "HS256",
      subject: String(user._id),
      issuer,
      audience,
      jwtid: jti,
      expiresIn: lifetime,
    },
  );
  await LoginSession.create({
    _id: jti,
    user: user._id,
    expiresAt: new Date(Date.now() + lifetime * 1000),
  });
  res.cookie(cookieName(), token, {
    ...cookieOptions(),
    maxAge: lifetime * 1000,
  });
}

function verifyToken(token) {
  const claims = jwt.verify(token, process.env.JWT_SECRET, {
    algorithms: ["HS256"],
    issuer,
    audience,
  });
  if (
    !Number.isInteger(claims.exp) ||
    typeof claims.jti !== "string" ||
    typeof claims.sub !== "string" ||
    !/^[a-f0-9]{24}$/.test(claims.sub)
  )
    throw new Error("Invalid session");
  return claims;
}

export async function endSession(req, res) {
  let claims;
  try {
    claims = verifyToken(sessionToken(req.headers));
  } catch {
    // An already expired cookie can be cleared without a database lookup.
  }
  if (claims) {
    await LoginSession.deleteOne({ _id: claims.jti, user: claims.sub });
    req.app.locals.disconnectSession(claims.jti);
  }
  res.clearCookie(cookieName(), cookieOptions());
}

export async function tokenIdentity(token) {
  const claims = verifyToken(token);
  const [user, active] = await Promise.all([
    User.findById(claims.sub).select("-password +sessionVersion"),
    LoginSession.exists({
      _id: claims.jti,
      user: claims.sub,
      expiresAt: { $gt: new Date() },
    }),
  ]);
  if (
    !active ||
    !user ||
    (claims.version ?? 0) !== (user.sessionVersion ?? 0) ||
    user.role !== claims.role ||
    !allowedIdentity(user) ||
    (user.role === "admin" && claims.email !== user.email) ||
    (!user.isActive &&
      !(user.role === "doctor" && user.verificationStatus !== "approved"))
  )
    throw new Error("Inactive account");
  return { user, claims };
}
export const authenticate = async (req, res, next) => {
  try {
    const token = sessionToken(req.headers);
    if (!token)
      return res.status(401).json({ message: "Authentication required" });
    req.user = (await tokenIdentity(token)).user;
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
