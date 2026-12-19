import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import net from "node:net";
import dotenv from "../App/Neuro-Connect-Code/server/node_modules/dotenv/lib/main.js";
import mongoose from "../App/Neuro-Connect-Code/server/node_modules/mongoose/index.js";
import { MongoBinary } from "../App/Neuro-Connect-Code/server/node_modules/mongodb-memory-server/index.js";
import User from "../App/Neuro-Connect-Code/server/models/User.js";
import Post from "../App/Neuro-Connect-Code/server/models/Post.js";
import { passwordError } from "../App/Neuro-Connect-Code/shared/password.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const app = path.join(root, "App", "Neuro-Connect-Code");
const serverDir = path.join(app, "server");
const state = path.join(root, ".local-data");
const dbPath = path.join(state, "mongodb");
const uri = "mongodb://127.0.0.1:27018/neuro_connect_local";
const envPath = path.join(serverDir, ".env");
let database,
  web,
  stopping = false;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const exists = async (p) =>
  fs.access(p).then(
    () => true,
    () => false,
  );
const listening = (port) =>
  new Promise((resolve) => {
    const s = net.connect({ host: "127.0.0.1", port });
    s.once("connect", () => {
      s.destroy();
      resolve(true);
    });
    s.once("error", () => resolve(false));
    s.setTimeout(1000, () => {
      s.destroy();
      resolve(false);
    });
  });
async function until(check, message) {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await pause(250);
  }
  throw new Error(message);
}
async function run(command, args, cwd) {
  await new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: "inherit",
      windowsHide: true,
    });
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new Error("Command failed with exit code " + code)),
    );
  });
}
async function stop() {
  if (stopping) return;
  stopping = true;
  web?.kill();
  await mongoose.disconnect();
  database?.kill();
}
process.on("SIGINT", () => stop().then(() => process.exit(0)));
process.on("SIGTERM", () => stop().then(() => process.exit(0)));
try {
  await fs.mkdir(dbPath, { recursive: true });
  const saved = (await exists(envPath))
    ? dotenv.parse(await fs.readFile(envPath))
    : {};
  if (saved.NODE_ENV === "production" || process.env.NODE_ENV === "production")
    throw new Error(
      "Local demo is disabled in production. Use npm start with your production environment.",
    );
  if (
    (process.env.MONGODB_URI || saved.MONGODB_URI) &&
    (process.env.MONGODB_URI || saved.MONGODB_URI) !== uri
  )
    throw new Error(
      "An external database is configured. Use npm start; this command only seeds its dedicated local demo database.",
    );
  const defaults = {
    NODE_ENV: "development",
    PORT: "8000",
    HOST: "127.0.0.1",
    MONGODB_URI: uri,
    JWT_SECRET: randomBytes(48).toString("hex"),
  };
  const missing = Object.entries(defaults).filter(
    ([key]) => !saved[key] && !process.env[key],
  );
  if (missing.length)
    await fs.appendFile(
      envPath,
      "\n" + missing.map(([key, value]) => key + "=" + value).join("\n") + "\n",
      { mode: 0o600 },
    );
  const settings = dotenv.parse(await fs.readFile(envPath));
  const environment = {
    ...settings,
    ...process.env,
    NODE_ENV: "development",
    HOST: "127.0.0.1",
    MONGODB_URI: uri,
  };
  const port = Number(environment.PORT || 8000);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("PORT must be a valid TCP port");
  if (!environment.JWT_SECRET || environment.JWT_SECRET.length < 32)
    throw new Error(
      "Set a JWT_SECRET of at least 32 characters in server/.env",
    );
  if (await listening(port))
    throw new Error(
      "Port " +
        port +
        " is already in use. The app may already be running; open http://localhost:" +
        port +
        " or stop it first.",
    );
  console.log("Preparing the production client...");
  await run(
    process.execPath,
    [path.join(app, "node_modules", "vite", "bin", "vite.js"), "build"],
    path.join(app, "client"),
  );
  if (!(await listening(27018))) {
    const cached = path.join(
      serverDir,
      "node_modules",
      ".cache",
      "mongodb-binaries",
      "mongod.exe",
    );
    const binary = (await exists(cached))
      ? cached
      : await MongoBinary.getPath({ version: "7.0.24" });
    console.log("Starting local MongoDB on loopback port 27018...");
    database = spawn(
      binary,
      [
        "--dbpath",
        dbPath,
        "--bind_ip",
        "127.0.0.1",
        "--port",
        "27018",
        "--logpath",
        path.join(state, "mongodb.log"),
        "--logappend",
      ],
      { stdio: "ignore", windowsHide: true },
    );
    let databaseError;
    database.once("error", (e) => {
      databaseError = e;
    });
    await until(async () => {
      if (databaseError) throw databaseError;
      if (database.exitCode !== null)
        throw new Error("MongoDB stopped. See .local-data/mongodb.log");
      return listening(27018);
    }, "Local MongoDB did not start");
  }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  const options = await mongoose.connection.db
    .admin()
    .command({ getCmdLineOpts: 1 });
  if (
    path.resolve(options.parsed?.storage?.dbPath || "") !== path.resolve(dbPath)
  )
    throw new Error(
      "Port 27018 belongs to another database. Refusing to seed it.",
    );
  const accountPath = path.join(state, "demo-accounts.json");
  let accounts = (await exists(accountPath))
    ? JSON.parse(await fs.readFile(accountPath, "utf8"))
    : null;
  if (!accounts) {
    accounts = ["doctor", "student"].map((role) => ({
      role,
      email: role + "@neuroconnect.test",
      password: randomBytes(18).toString("base64url") + "1!",
    }));
    await fs.writeFile(accountPath, JSON.stringify(accounts, null, 2) + "\n", {
      mode: 0o600,
    });
  }
  for (const account of accounts) {
    // Older local credential files can contain a retired demo administrator.
    if (!["student", "doctor"].includes(account.role)) continue;
    let user = await User.findOne({ email: account.email });
    if (!user) {
      // The local database may have been recreated from an older demo file.
      if (passwordError(account.password)) {
        account.password = randomBytes(18).toString("base64url") + "1!";
        await fs.writeFile(accountPath, JSON.stringify(accounts, null, 2) + "\n", {
          mode: 0o600,
        });
      }
      user = await User.create({
        name: "Demo " + account.role[0].toUpperCase() + account.role.slice(1),
        ...account,
        isActive: true,
        verificationStatus: "approved",
        ...(account.role === "doctor"
          ? {
              specialization: "Demo Counseling",
              qualifications: "Synthetic demo qualification",
              experience: 0,
              licenseNumber: "SYNTHETIC-DEMO-ONLY",
              verificationDate: new Date(),
            }
          : {}),
      });
    }
    if (!(await user.comparePassword(account.password)))
      console.warn(
        "A demo password has changed. Use the current password for that account.",
      );
  }
  const doctor = await User.findOne({ email: "doctor@neuroconnect.test" });
  if (
    doctor &&
    !(await Post.exists({
      author: doctor._id,
      title: "Welcome to the local demo",
    }))
  )
    await Post.create({
      author: doctor._id,
      title: "Welcome to the local demo",
      content:
        "This is synthetic demonstration content. Browse the demo doctor, request a session, and try chat using separate browser profiles for the student and doctor.",
      category: "general",
    });
  await mongoose.disconnect();
  web = spawn(process.execPath, [path.join(serverDir, "server.js")], {
    cwd: serverDir,
    env: environment,
    stdio: "inherit",
    windowsHide: true,
  });
  let webError;
  web.once("error", (e) => {
    webError = e;
  });
  await until(async () => {
    if (webError) throw webError;
    if (web.exitCode !== null)
      throw new Error("Application stopped during startup");
    try {
      const r = await fetch("http://127.0.0.1:" + port + "/api/health", {
        signal: AbortSignal.timeout(1000),
      });
      return r.ok && (await r.json()).database === "connected";
    } catch {
      return false;
    }
  }, "Application health check failed");
  await fs.writeFile(
    path.join(state, "processes.json"),
    JSON.stringify(
      {
        launcher: process.pid,
        database: database?.pid,
        server: web.pid,
        url: "http://localhost:" + port,
      },
      null,
      2,
    ) + "\n",
  );
  console.log("Ready: http://localhost:" + port);
  console.log("Demo login credentials: " + accountPath);
  console.log("Local data is persistent in " + dbPath);
  console.log(
    environment.GEMINI_API_KEY && environment.GEMINI_MODEL
      ? "Gemini credentials are configured."
      : "AI replies need a fresh GEMINI_API_KEY and GEMINI_MODEL in server/.env.",
  );
  await new Promise((resolve, reject) => {
    web.once("exit", (code) =>
      code === 0 || stopping
        ? resolve()
        : reject(new Error("Application exited with code " + code)),
    );
  });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await stop();
}
