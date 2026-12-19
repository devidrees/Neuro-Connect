import { createHash, randomBytes } from "node:crypto";
import { parse } from "cookie";
import express from "express";
import rateLimit from "express-rate-limit";
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import User, { hashPassword } from "../models/User.js";
import Challenge from "../models/PasskeyChallenge.js";
import {
  allowedIdentity,
  authenticate,
  sessionToken,
} from "../middleware/auth.js";
import { allowOrigin } from "../config.js";

const router = express.Router();
const hash = (value) => createHash("sha256").update(value).digest("hex");
const invalid = (res) =>
  res.status(400).json({
    code: "PASSKEY_REQUIRED",
    message: "Passkey verification failed or expired. Please try again.",
  });
const unavailable = (res) =>
  res.status(403).json({
    message:
      "Use the original secure Neuro Connect address for passkey recovery.",
  });
const cookie = () =>
  process.env.NODE_ENV === "production" ? "__Host-neuro-reset" : "neuro-reset";
const cookieOptions = () => ({
  httpOnly: true,
  sameSite: "strict",
  secure: process.env.NODE_ENV === "production",
  path: "/",
});
const grantLifetime = 5 * 60000;
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const limit = rateLimit({
  windowMs: 15 * 60000,
  limit: 40,
  skip: (req) => req.method === "GET",
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Too many attempts. Please try again in 15 minutes." },
});
router.use(["/passkey", "/reset-password"], limit);

// WebAuthn trust comes from the configured frontend origin, never Host or a request parameter.
function site(req, res, next) {
  const origin = req.get("Origin");
  if (!origin || !allowOrigin(origin)) return unavailable(res);
  let url;
  try {
    url = new URL(origin);
  } catch {
    return unavailable(res);
  }
  if (
    url.origin !== origin ||
    (url.protocol !== "https:" && url.hostname !== "localhost")
  )
    return unavailable(res);
  req.site = { origin, rpID: url.hostname };
  next();
}

async function confirmPassword(req, res, next) {
  try {
    const password = req.body?.password;
    const user = await User.findById(req.user.id).select(
      "+sessionVersion +passkey",
    );
    if (
      !user ||
      !allowedIdentity(user) ||
      user.sessionVersion !== req.user.sessionVersion ||
      typeof password !== "string" ||
      Buffer.byteLength(password) > 72 ||
      !(await user.comparePassword(password))
    )
      return res.status(403).json({ message: "Check your current password." });
    req.confirmed = user;
    next();
  } catch (error) {
    next(error);
  }
}

async function consumeChallenge(req, purpose) {
  const challenge = req.body?.challenge;
  if (
    typeof challenge !== "string" ||
    !/^[A-Za-z0-9_-]{32,128}$/.test(challenge)
  )
    return null;
  return Challenge.findOneAndDelete({
    _id: challenge,
    purpose,
    origin: req.site.origin,
    expiresAt: { $gt: new Date() },
    ...(purpose === "enroll" && { session: hash(sessionToken(req.headers)) }),
  });
}

router.get(
  "/passkey",
  authenticate,
  wrap(async (req, res) => {
    const user = await User.findById(req.user.id).select("+passkey");
    res.json({ enrolledAt: user?.passkey?.enrolledAt || null });
  }),
);

router.post(
  "/passkey/enroll/options",
  site,
  authenticate,
  confirmPassword,
  wrap(async (req, res) => {
    // A stable, opaque user handle lets a device replace its existing entry.
    const previous = req.confirmed.passkey?.userHandle;
    const userHandle = previous
      ? Buffer.from(previous, "base64url")
      : randomBytes(32);
    const options = await generateRegistrationOptions({
      rpID: req.site.rpID,
      rpName: "Neuro Connect",
      userID: new Uint8Array(userHandle),
      userName: req.confirmed.email,
      attestationType: "none",
      authenticatorSelection: {
        residentKey: "required",
        requireResidentKey: true,
        userVerification: "required",
      },
    });
    await Challenge.create({
      _id: options.challenge,
      purpose: "enroll",
      origin: req.site.origin,
      session: hash(sessionToken(req.headers)),
      userHandle: userHandle.toString("base64url"),
      expiresAt: new Date(Date.now() + 120000),
    });
    res.json(options);
  }),
);

router.post(
  "/passkey/enroll",
  site,
  authenticate,
  wrap(async (req, res) => {
    const challenge = await consumeChallenge(req, "enroll");
    if (!challenge) return invalid(res);
    const result = await verifyRegistrationResponse({
      response: req.body.credential,
      expectedChallenge: challenge.id,
      expectedOrigin: req.site.origin,
      expectedRPID: req.site.rpID,
      requireUserVerification: true,
    }).catch(() => null);
    if (!result?.verified) return invalid(res);
    const { credential } = result.registrationInfo;
    const enrolledAt = new Date();
    const saved = await User.updateOne(
      {
        _id: req.user._id,
        role: req.user.role,
        email: req.user.email,
        $expr: {
          $eq: [
            { $ifNull: ["$sessionVersion", 0] },
            req.user.sessionVersion ?? 0,
          ],
        },
        adminSetupPending: { $ne: true },
      },
      {
        $set: {
          passkey: {
            credentialId: credential.id,
            publicKey: Buffer.from(credential.publicKey),
            counter: credential.counter,
            userHandle: challenge.userHandle,
            rpID: req.site.rpID,
            enrolledAt,
          },
        },
      },
    );
    if (!saved.modifiedCount) return invalid(res);
    res.json({ enrolledAt });
  }),
);

router.post(
  "/passkey/remove",
  authenticate,
  confirmPassword,
  wrap(async (req, res) => {
    const removed = await User.updateOne(
      {
        _id: req.user._id,
        password: req.confirmed.password,
        "passkey.credentialId": req.confirmed.passkey?.credentialId ?? null,
      },
      { $unset: { passkey: 1 } },
    );
    if (!removed.matchedCount)
      return res
        .status(409)
        .json({ message: "Account changed. Refresh and try again." });
    res.sendStatus(204);
  }),
);

// A discoverable credential lets the device select the account without an email lookup.
router.post(
  "/passkey/recover/options",
  site,
  wrap(async (req, res) => {
    const options = await generateAuthenticationOptions({
      rpID: req.site.rpID,
      userVerification: "required",
    });
    await Challenge.create({
      _id: options.challenge,
      purpose: "recover",
      origin: req.site.origin,
      expiresAt: new Date(Date.now() + 120000),
    });
    res.json(options);
  }),
);

router.post(
  "/passkey/recover",
  site,
  wrap(async (req, res) => {
    const challenge = await consumeChallenge(req, "recover");
    const credential = req.body?.credential;
    if (
      !challenge ||
      typeof credential?.id !== "string" ||
      typeof credential.response?.userHandle !== "string"
    )
      return invalid(res);
    const match = {
      "passkey.credentialId": credential.id,
      "passkey.userHandle": credential.response.userHandle,
      "passkey.rpID": req.site.rpID,
      adminSetupPending: { $ne: true },
    };
    const user = await User.findOne(match).select("+passkey");
    if (!user || !allowedIdentity(user)) return invalid(res);
    const key = user.passkey;
    const result = await verifyAuthenticationResponse({
      response: credential,
      expectedChallenge: challenge.id,
      expectedOrigin: req.site.origin,
      expectedRPID: req.site.rpID,
      requireUserVerification: true,
      credential: {
        id: key.credentialId,
        publicKey: new Uint8Array(key.publicKey),
        counter: key.counter,
      },
    }).catch(() => null);
    if (!result?.verified) return invalid(res);

    // A successful assertion permits one password reset. It never grants a login session.
    const grant = randomBytes(32).toString("hex");
    const saved = await User.updateOne(
      {
        ...match,
        _id: user._id,
        password: user.password,
        "passkey.counter": key.counter,
      },
      {
        $set: {
          "passkey.counter": result.authenticationInfo.newCounter,
          "passkey.resetHash": hash(grant),
          "passkey.resetExpiresAt": new Date(Date.now() + grantLifetime),
        },
      },
    );
    if (!saved.modifiedCount) return invalid(res);
    res.cookie(cookie(), user.id + "." + grant, {
      ...cookieOptions(),
      maxAge: grantLifetime,
    });
    res.json({ email: user.email });
  }),
);

router.post(
  "/reset-password",
  site,
  wrap(async (req, res) => {
    const password = req.body?.password;
    if (
      typeof password !== "string" ||
      password.trim().length < 15 ||
      Buffer.byteLength(password) > 72
    )
      return res
        .status(400)
        .json({ message: "Use at least 15 characters and at most 72 bytes." });
    const grant = parse(req.headers.cookie || "")[cookie()];
    if (!grant || !/^[a-f0-9]{24}\.[a-f0-9]{64}$/.test(grant))
      return invalid(res);
    const [id, token] = grant.split(".");
    const match = {
      _id: id,
      "passkey.resetHash": hash(token),
      "passkey.rpID": req.site.rpID,
      adminSetupPending: { $ne: true },
    };
    const user = await User.findOne({
      ...match,
      "passkey.resetExpiresAt": { $gt: new Date() },
    }).select("+sessionVersion");
    if (!user || req.body.account !== user.email || !allowedIdentity(user))
      return invalid(res);
    const passwordHash = await hashPassword(password);
    const result = await User.updateOne(
      {
        ...match,
        email: user.email,
        role: user.role,
        "passkey.resetExpiresAt": { $gt: new Date() },
      },
      {
        $set: { password: passwordHash },
        $unset: { "passkey.resetHash": 1, "passkey.resetExpiresAt": 1 },
        $inc: { sessionVersion: 1 },
      },
    );
    if (!result.modifiedCount) return invalid(res);
    req.app.locals.disconnectAccount(user.id, user.sessionVersion ?? 0);
    res.clearCookie(cookie(), cookieOptions());
    res.sendStatus(204);
  }),
);

export default router;
