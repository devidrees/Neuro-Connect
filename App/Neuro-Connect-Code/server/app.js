import "./config.js";
import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import { allowOrigin } from "./config.js";
import { createEmailSender } from "./email.js";
import authRoutes from "./routes/auth.js";
import userRoutes from "./routes/users.js";
import postRoutes from "./routes/posts.js";
import sessionRoutes from "./routes/sessions.js";
import chatRoutes from "./routes/chat.js";
import adminRoutes from "./routes/admin.js";
import aiRoutes from "./routes/ai.js";
import fileRoutes from "./uploads.js";
import socketHandler, { broadcast } from "./socket/socketHandler.js";
export function createApplication({ sendOtp = createEmailSender() } = {}) {
  const app = express(),
    server = createServer(app);
  app.locals.sendOtp = sendOtp;
  if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: [
            "'self'",
            "blob:",
            "data:",
            "https://images.pexels.com",
            "https://images.unsplash.com",
          ],
          connectSrc: [
            "'self'",
            ...(process.env.CLIENT_URL || "").split(",").filter(Boolean),
          ],
        },
      },
    }),
  );
  app.use(
    cors({
      origin(origin, cb) {
        cb(null, allowOrigin(origin));
      },
      credentials: true,
    }),
  );
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    const origin = req.get("Origin");
    if (
      !allowOrigin(origin) ||
      (!origin &&
        req.headers.cookie &&
        req.get("X-Requested-With") !== "XMLHttpRequest")
    )
      return res.status(403).json({ message: "Untrusted request origin" });
    next();
  });
  app.use(express.json({ limit: "100kb" }));
  app.use(express.urlencoded({ extended: false, limit: "100kb" }));
  app.get("/api/health", (req, res) =>
    res.status(mongoose.connection.readyState === 1 ? 200 : 503).json({
      status: mongoose.connection.readyState === 1 ? "ok" : "unavailable",
      database:
        mongoose.connection.readyState === 1 ? "connected" : "disconnected",
    }),
  );
  app.use(
    "/api",
    rateLimit({
      windowMs: 15 * 60000,
      limit: 1000,
      standardHeaders: "draft-7",
      legacyHeaders: false,
    }),
  );
  const io = new Server(server, {
    cors: {
      origin: (origin, cb) => cb(null, allowOrigin(origin)),
      credentials: true,
    },
    allowRequest: (req, cb) => cb(null, allowOrigin(req.headers.origin)),
    maxHttpBufferSize: 65536,
  });
  app.locals.broadcastMessage = (id) => broadcast(io, id);
  app.locals.disconnectSession = (id) =>
    io.in("login:" + id).disconnectSockets(true);
  app.locals.disconnectAccount = (id, version) =>
    io.in("account:" + id + ":" + version).disconnectSockets(true);
  for (const [prefix, router] of Object.entries({
    auth: authRoutes,
    users: userRoutes,
    posts: postRoutes,
    sessions: sessionRoutes,
    chat: chatRoutes,
    admin: adminRoutes,
    ai: aiRoutes,
    files: fileRoutes,
  }))
    app.use("/api/" + prefix, router);
  app.use("/api", (req, res) =>
    res.status(404).json({ message: "API endpoint not found" }),
  );
  app.use("/uploads", (req, res) =>
    res.status(404).json({ message: "File not found" }),
  );
  const dist = fileURLToPath(new URL("../client/dist/", import.meta.url));
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get("*", (req, res) => res.sendFile(dist + "index.html"));
  }
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const bad =
      err.name === "ValidationError" ||
      err.name === "CastError" ||
      err.name === "MulterError" ||
      err.type === "entity.parse.failed";
    const status = err.code === 11000 ? 409 : err.status || (bad ? 400 : 500);
    res.status(status).json({
      message:
        status >= 500
          ? "Server error"
          : err.code === 11000
            ? "A unique value is already in use"
            : err.message,
    });
  });
  socketHandler(io);
  return { app, server, io };
}
