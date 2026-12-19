import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { MongoMemoryServer } from "mongodb-memory-server";
import { io as connect } from "socket.io-client";
import { createApplication } from "../app.js";
import User from "../models/User.js";
import { createEmailSender } from "../email.js";
import Session from "../models/Session.js";
import Message from "../models/Message.js";
import Upload from "../models/Upload.js";
import { validateConfig, allowOrigin } from "../config.js";
import { prepareAdmin } from "../adminSetup.js";
const inbox = new Map();
let app,
  mongo,
  server,
  io,
  base,
  student,
  doctor,
  admin,
  outsider,
  session,
  anonymous,
  studentSocket,
  doctorSocket;
const password = "Synthetic-test-password!";
const adminAddress = "admin@example.test";
const setupCode = randomBytes(32).toString("hex");
const credentials = (role, email) => ({
  name: "Synthetic " + role,
  email,
  password,
  role,
  ...(role === "doctor"
    ? {
        specialization: "Test specialty",
        qualifications: "Test qualification",
        experience: 0,
        licenseNumber: "TEST-ONLY",
      }
    : {}),
});
async function api(
  path,
  { token, body, method = body ? "POST" : "GET", headers = {} } = {},
) {
  const form = body instanceof FormData;
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(!form && body ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body ? (form ? body : JSON.stringify(body)) : undefined,
  });
  const data = res.headers.get("content-type")?.includes("application/json")
    ? await res.json()
    : await res.text();
  const cookie = res.headers.get("set-cookie")?.split(";")[0];
  return {
    status: res.status,
    data,
    headers: res.headers,
    cookie,
    token: cookie?.split("=")[1],
  };
}
const form = (fields, file, field = "file") => {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.append(k, String(v));
  if (file)
    data.append(
      field,
      new Blob([file.content], { type: file.mime }),
      file.name,
    );
  return data;
};
const wait = (socket, event) =>
  new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off(event, done);
      reject(new Error("Timed out: " + event));
    }, 6000);
    const done = (data) => {
      clearTimeout(timeout);
      resolve(data);
    };
    socket.once(event, done);
  });
async function socketFor(token, transports = ["websocket"]) {
  const socket = connect(base, {
    autoConnect: false,
    auth: { token },
    transports,
    reconnection: false,
  });
  const connected = wait(socket, "connect");
  socket.connect();
  await connected;
  return socket;
}
before(
  async () => {
    process.env.JWT_SECRET = randomBytes(48).toString("hex");
    process.env.NODE_ENV = "production";
    process.env.ADMIN_EMAIL = adminAddress;
    process.env.ADMIN_MIGRATE_FROM = "previous@example.test";
    process.env.ADMIN_SETUP_HASH = createHash("sha256")
      .update(adminAddress + ":" + setupCode)
      .digest("hex");
    process.env.ADMIN_SETUP_EXPIRES_AT = new Date(
      Date.now() + 600000,
    ).toISOString();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
    mongo = await MongoMemoryServer.create({
      instance: { dbName: "neuro_connect_synthetic_tests" },
    });
    await mongoose.connect(mongo.getUri());
    await Promise.all([
      User.init(),
      Session.init(),
      Message.init(),
      Upload.init(),
    ]);
    const sendOtp = async (email, code) => {
      if (!inbox.has(email)) inbox.set(email, []);
      inbox.get(email).push(code);
    };
    ({ app, server, io } = createApplication({ sendOtp }));
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = "http://127.0.0.1:" + server.address().port;
    process.env.CLIENT_URL = base;
    await User.create({
      ...credentials("admin", process.env.ADMIN_MIGRATE_FROM),
      isActive: true,
    });
    await prepareAdmin();
  },
  { timeout: 240000 },
);
after(async () => {
  studentSocket?.disconnect();
  doctorSocket?.disconnect();
  if (io) await new Promise((r) => io.close(r));
  await mongoose.disconnect();
  await mongo?.stop();
});
test("production configuration fails closed and CORS rejects unlisted origins", () => {
  assert.doesNotThrow(validateConfig);
  const uri = process.env.MONGODB_URI,
    secret = process.env.JWT_SECRET;
  delete process.env.MONGODB_URI;
  assert.throws(validateConfig, /MONGODB_URI/);
  process.env.MONGODB_URI = uri;
  process.env.JWT_SECRET = "short";
  assert.throws(validateConfig, /JWT_SECRET/);
  process.env.JWT_SECRET = secret;
  delete process.env.ADMIN_EMAIL;
  assert.throws(validateConfig, /ADMIN_EMAIL/);
  process.env.ADMIN_EMAIL = adminAddress;
});
// Set an isolated URI for config validation, never a real Atlas connection.
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/unused_synthetic_config";
test("health, SPA deep links and API 404 routing", async () => {
  assert.equal((await api("/api/health")).data.database, "connected");
  const spa = await api("/sessions");
  assert.equal(spa.status, 200);
  assert.match(spa.data, /<div id="root">/);
  assert.equal((await api("/api/missing")).status, 404);
  assert.equal((await api("/uploads/chat/old-private-file.png")).status, 404);
  assert.equal((await api("/api/auth/me")).status, 401);
  assert.equal(
    (
      await api("/api/health", {
        headers: { Origin: "https://untrusted.example" },
      })
    ).headers.get("access-control-allow-origin"),
    null,
  );
  assert.equal(allowOrigin("https://untrusted.example"), false);
});
test("only the invited admin can activate once, including concurrent submissions and restarts", async () => {
  assert.equal((await requestCode(adminAddress)).status, 202);
  assert.equal(inbox.has(adminAddress), false);
  const activate = (changes = {}) =>
    api("/api/auth/admin-setup", {
      body: {
        email: " ADMIN@example.test ",
        code: setupCode,
        password,
        ...changes,
      },
    });
  for (const email of [adminAddress, process.env.ADMIN_MIGRATE_FROM]) {
    assert.equal(
      (await api("/api/auth/login", { body: { email, password } })).status,
      401,
    );
  }
  assert.equal(
    (
      await api("/api/auth/register", {
        body: credentials("student", "  ADMIN@example.test "),
      })
    ).status,
    409,
  );
  assert.equal((await activate({ code: "0".repeat(64) })).status, 403);
  assert.equal(
    (await activate({ email: "somebody@example.test" })).status,
    403,
  );
  assert.equal((await activate({ password: "short" })).status, 400);
  const expiry = process.env.ADMIN_SETUP_EXPIRES_AT;
  process.env.ADMIN_SETUP_EXPIRES_AT = new Date(0).toISOString();
  assert.equal((await activate()).status, 403);
  process.env.ADMIN_SETUP_EXPIRES_AT = expiry;
  const results = await Promise.all([activate(), activate()]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 403]);
  const result = results.find((r) => r.status === 200);
  assert.equal(result.data.user.role, "admin");
  assert.equal(result.data.token, undefined);
  assert.equal(result.data.user.password, undefined);
  assert.equal(result.data.user.adminSetupPending, undefined);
  assert.equal(result.data.recoveryCode, undefined);
  assert.equal(result.data.user.recoveryCodeHash, undefined);
  assert.match(
    result.headers.get("set-cookie"),
    /__Host-neuro-session=.*HttpOnly; Secure; SameSite=Strict/,
  );
  const claims = jwt.verify(result.token, process.env.JWT_SECRET, {
    issuer: "neuro-connect",
    audience: "neuro-connect-app",
  });
  assert.equal(claims.exp - claims.iat, 1800);
  assert.equal(claims.sub, result.data.user.id);
  await prepareAdmin();
  assert.equal((await activate()).status, 403);
  assert.equal(await User.countDocuments({ role: "admin" }), 1);
  await assert.rejects(
    User.create(credentials("admin", "second@example.test")),
    { code: 11000 },
  );
  const headers = { Cookie: result.cookie, Origin: base };
  assert.equal((await api("/api/admin/stats", { headers })).status, 200);
  process.env.ADMIN_EMAIL = "replacement@example.test";
  assert.equal((await api("/api/admin/stats", { headers })).status, 401);
  assert.equal(
    (await api("/api/auth/login", { body: { email: adminAddress, password } }))
      .status,
    401,
  );
  process.env.ADMIN_EMAIL = adminAddress;
  assert.equal(
    (
      await api("/api/auth/logout", {
        method: "POST",
        headers: { ...headers, Origin: "https://evil.example" },
      })
    ).status,
    403,
  );
  assert.equal(
    (await api("/api/auth/logout", { method: "POST", headers })).status,
    204,
  );
  assert.equal((await api("/api/admin/health", { headers })).status, 401);
  const login = await api("/api/auth/login", {
    body: { email: adminAddress, password },
  });
  assert.equal(login.status, 200);
  admin = { ...login.data.user, token: login.token };
});
test("registration normalizes emails, hashes passwords and rejects admin escalation", async () => {
  assert.equal(
    (
      await api("/api/auth/register", {
        body: credentials("admin", "attacker@example.test"),
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await api("/api/auth/register", {
        body: {
          ...credentials("student", "weak@example.test"),
          password: "short",
        },
      })
    ).status,
    400,
  );
  const result = await api("/api/auth/register", {
    body: credentials("student", "  STUDENT@EXAMPLE.TEST  "),
  });
  assert.equal(result.status, 201);
  student = { ...result.data.user, token: result.token };
  const user = await User.findById(student.id);
  assert.notEqual(user.password, password);
  assert.equal(await user.comparePassword(password), true);
  assert.equal(
    (
      await api("/api/auth/register", {
        body: credentials("student", "student@example.test"),
      })
    ).status,
    409,
  );
  const other = await api("/api/auth/register", {
    body: credentials("student", "outsider@example.test"),
  });
  outsider = { ...other.data.user, token: other.token };
  assert.equal(
    (await api("/api/auth/login", { body: { email: { $ne: null }, password } }))
      .status,
    400,
  );
  assert.equal(
    (
      await api("/api/auth/login", {
        body: { email: "student@example.test", password: "incorrect" },
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await api("/api/auth/login", {
        body: { email: "STUDENT@example.test", password },
      })
    ).status,
    200,
  );
  const me = await api("/api/auth/me", { token: student.token });
  assert.equal(me.data.id, student.id);
  assert.equal(me.data.password, undefined);
  const forged = jwt.sign({ id: student.id }, "old-public-secret");
  assert.equal((await api("/api/auth/me", { token: forged })).status, 401);
  const expired = jwt.sign({ id: student.id }, process.env.JWT_SECRET, {
    expiresIn: -1,
  });
  assert.equal((await api("/api/auth/me", { token: expired })).status, 401);
});
test("doctor registration, private documents and admin verification", async () => {
  const fields = credentials("doctor", "doctor@example.test");
  const body = form(
    fields,
    {
      name: "test-license.pdf",
      mime: "application/pdf",
      content: "%PDF-1.4 synthetic test document",
    },
    "documents",
  );
  const result = await api("/api/auth/register", { body });
  assert.equal(result.status, 201);
  doctor = { ...result.data.user, token: result.token };
  const doc = result.data.user.documents[0].path;
  assert.equal((await api(doc)).status, 401);
  assert.equal((await api(doc, { token: student.token })).status, 403);
  assert.equal((await api(doc, { token: admin.token })).status, 200);
  assert.equal(
    (await api("/api/auth/login", { body: { email: fields.email, password } }))
      .status,
    403,
  );
  assert.equal((await api("/api/posts", { token: doctor.token })).status, 403);
  assert.equal(
    (await api("/api/admin/users", { token: student.token })).status,
    403,
  );
  assert.equal(
    (
      await api("/api/admin/doctors/" + doctor.id + "/verify", {
        token: admin.token,
        method: "PATCH",
        body: { status: "admin" },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await api("/api/admin/doctors/" + doctor.id + "/verify", {
        token: admin.token,
        method: "PATCH",
        body: { status: "approved" },
      })
    ).status,
    200,
  );
  assert.equal(
    (await api("/api/auth/login", { body: { email: fields.email, password } }))
      .status,
    200,
  );
  const doctors = await api("/api/users/doctors", { token: student.token });
  assert.equal(doctors.data.length, 1);
  assert.equal(doctors.data[0].documents, undefined);
  assert.equal(doctors.data[0].email, undefined);
  assert.equal(doctors.data[0].licenseNumber, undefined);
  assert.equal(
    (await api("/api/users/" + student.id, { token: outsider.token })).status,
    403,
  );
});
test("logout disconnects sockets, revokes the cookie and leaves separate sessions usable", async () => {
  const login = await api("/api/auth/login", {
    body: { email: student.email, password },
  });
  const headers = { Cookie: login.cookie, Origin: base };
  const socket = connect(base, {
    autoConnect: false,
    extraHeaders: headers,
    transports: ["websocket"],
    reconnection: false,
  });
  const ready = wait(socket, "connect");
  socket.connect();
  await ready;
  const closed = wait(socket, "disconnect");
  assert.equal(
    (await api("/api/auth/logout", { method: "POST", headers })).status,
    204,
  );
  await closed;
  assert.equal((await api("/api/auth/me", { token: login.token })).status, 401);
  assert.equal(
    (await api("/api/auth/me", { token: student.token })).status,
    200,
  );
  const payload = jwt.decode(student.token);
  const { exp, ...withoutExpiry } = payload;
  const noExpiry = jwt.sign(withoutExpiry, process.env.JWT_SECRET);
  assert.equal((await api("/api/auth/me", { token: noExpiry })).status, 401);
  for (const change of [
    { aud: "wrong" },
    { iss: "wrong" },
    { exp: 0 },
    { jti: "unknown" },
    { role: "admin" },
  ]) {
    const token = jwt.sign({ ...payload, ...change }, process.env.JWT_SECRET);
    assert.equal((await api("/api/auth/me", { token })).status, 401);
  }
});
test("multiple session requests, valid transitions and anonymous identity protection", async () => {
  const details = {
    doctorId: doctor.id,
    title: "Synthetic test session",
    description: "Synthetic content only",
    preferredDateTime: new Date(Date.now() + 86400000).toISOString(),
  };
  assert.equal(
    (
      await api("/api/sessions", {
        token: student.token,
        body: { ...details, preferredDateTime: "invalid" },
      })
    ).status,
    400,
  );
  const r = await api("/api/sessions", { token: student.token, body: details });
  assert.equal(r.status, 201);
  session = r.data.session;
  const a = await api("/api/sessions", {
    token: student.token,
    body: { ...details, isAnonymous: true, anonymousName: "Test Alias" },
  });
  assert.equal(a.status, 201);
  anonymous = a.data.session;
  const d = await api("/api/sessions/my-sessions", { token: doctor.token });
  const hidden = d.data.find((s) => s._id === anonymous._id);
  assert.deepEqual(hidden.student, { _id: "anonymous", name: "Test Alias" });
  assert.deepEqual(
    (await api("/api/sessions/my-sessions", { token: admin.token })).data,
    [],
  );
  for (const s of [session, anonymous])
    assert.equal(
      (
        await api("/api/sessions/" + s._id + "/status", {
          token: doctor.token,
          method: "PATCH",
          body: { status: "approved", doctorResponse: "Synthetic approval" },
        })
      ).status,
      200,
    );
  assert.equal(
    (
      await api("/api/sessions/" + session._id + "/status", {
        token: student.token,
        method: "PATCH",
        body: { status: "completed" },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await api("/api/sessions/" + session._id + "/status", {
        token: doctor.token,
        method: "PATCH",
        body: { status: "pending" },
      })
    ).status,
    400,
  );
  assert.equal(
    (await api("/api/chat/" + session._id, { token: outsider.token })).status,
    403,
  );
});
test("an anonymous-only student profile cannot be retrieved by the doctor", async () => {
  const r = await api("/api/sessions", {
    token: outsider.token,
    body: {
      doctorId: doctor.id,
      title: "Anonymous synthetic",
      description: "Synthetic only",
      isAnonymous: true,
      preferredDateTime: new Date(Date.now() + 86400000).toISOString(),
    },
  });
  assert.equal(r.status, 201);
  assert.equal(
    (await api("/api/users/" + outsider.id, { token: doctor.token })).status,
    403,
  );
  assert.equal(
    (await api("/api/users/" + student.id, { token: doctor.token })).status,
    200,
  );
});
test("real WebSocket chat persists messages and isolates other users", async () => {
  const invalid = connect(base, {
    autoConnect: false,
    auth: { token: "invalid" },
    transports: ["websocket"],
    reconnection: false,
  });
  const denied = wait(invalid, "connect_error");
  invalid.connect();
  await denied;
  invalid.disconnect();
  studentSocket = await socketFor(student.token);
  doctorSocket = await socketFor(doctor.token);
  for (const socket of [studentSocket, doctorSocket]) {
    const joined = wait(socket, "joined-session");
    socket.emit("join-session", session._id);
    await joined;
  }
  const received = wait(doctorSocket, "new-message");
  studentSocket.emit("send-message", {
    sessionId: session._id,
    content: "Synthetic WebSocket message",
  });
  assert.equal((await received).content, "Synthetic WebSocket message");
  const history = await api("/api/chat/" + session._id, {
    token: doctor.token,
  });
  assert.equal(history.data.length, 1);
  const other = await socketFor(outsider.token);
  const error = wait(other, "error");
  other.emit("join-session", session._id);
  await error;
  other.disconnect();
  const typing = wait(doctorSocket, "user-typing");
  studentSocket.emit("typing", { sessionId: session._id });
  assert.equal((await typing).userName, student.name);
});
test("polling transport works and anonymous broadcasts redact names and IDs", async () => {
  const socket = await socketFor(student.token, ["polling"]);
  const joined = wait(socket, "joined-session");
  socket.emit("join-session", anonymous._id);
  await joined;
  const doctorJoined = wait(doctorSocket, "joined-session");
  doctorSocket.emit("join-session", anonymous._id);
  await doctorJoined;
  const received = wait(doctorSocket, "new-message");
  socket.emit("send-message", {
    sessionId: anonymous._id,
    content: "Anonymous synthetic message",
  });
  assert.deepEqual((await received).sender, {
    _id: "anonymous",
    name: "Test Alias",
  });
  const history = await api("/api/chat/" + anonymous._id, {
    token: doctor.token,
  });
  assert.equal(history.data[0].sender._id, "anonymous");
  const typing = wait(doctorSocket, "user-typing");
  socket.emit("typing", { sessionId: anonymous._id });
  assert.equal((await typing).userName, "Test Alias");
  socket.disconnect();
});
test("chat files are durable and require session membership before upload and download", async () => {
  const before = await Upload.countDocuments();
  const file = {
    name: "synthetic.txt",
    mime: "text/plain",
    content: "Synthetic attachment only",
  };
  assert.equal(
    (
      await api("/api/chat/" + session._id + "/message", {
        token: outsider.token,
        body: form({ type: "file" }, file),
      })
    ).status,
    403,
  );
  assert.equal(await Upload.countDocuments(), before);
  const received = wait(doctorSocket, "new-message");
  const sent = await api("/api/chat/" + session._id + "/message", {
    token: student.token,
    body: form({ type: "file" }, file),
  });
  assert.equal(sent.status, 201);
  assert.equal((await received).filePath, sent.data.filePath);
  const path = sent.data.filePath;
  assert.equal((await api(path)).status, 401);
  assert.equal((await api(path, { token: outsider.token })).status, 403);
  assert.equal((await api(path, { token: admin.token })).status, 403);
  const download = await api(path, { token: doctor.token });
  assert.equal(download.status, 200);
  assert.equal(download.data, file.content);
  assert.equal(download.headers.get("cache-control"), "private, no-store");
  const bad = await api("/api/chat/" + session._id + "/message", {
    token: student.token,
    body: form(
      { type: "image" },
      { name: "fake.png", mime: "image/png", content: "not an image" },
    ),
  });
  assert.equal(bad.status, 400);
  const executable = await api("/api/chat/" + session._id + "/message", {
    token: student.token,
    body: form(
      { type: "file" },
      { name: "evil.html", mime: "text/html", content: "<script>bad</script>" },
    ),
  });
  assert.equal(executable.status, 400);
  const tooLarge = await api("/api/chat/" + session._id + "/message", {
    token: student.token,
    body: form(
      { type: "file" },
      { ...file, content: Buffer.alloc(10 * 1024 * 1024 + 1, 65) },
    ),
  });
  assert.equal(tooLarge.status, 400);
});
test("doctor posts, protected images, likes and comments", async () => {
  assert.equal(
    (
      await api("/api/posts", {
        token: student.token,
        body: { title: "No", content: "No" },
      })
    ).status,
    403,
  );
  const image = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB1sAAAAASUVORK5CYII=",
    "base64",
  );
  const created = await api("/api/posts", {
    token: doctor.token,
    body: form(
      {
        title: "Synthetic post",
        content: "Synthetic community content",
        category: "general",
      },
      { name: "test.png", mime: "image/png", content: image },
      "image",
    ),
  });
  assert.equal(created.status, 201);
  const post = created.data.post;
  assert.equal((await api(post.image, { token: student.token })).status, 200);
  assert.equal(
    (
      await api("/api/posts/" + post._id + "/like", {
        token: student.token,
        body: {},
      })
    ).data.likes.length,
    1,
  );
  assert.equal(
    (
      await api("/api/posts/" + post._id + "/like", {
        token: student.token,
        body: {},
      })
    ).data.likes.length,
    0,
  );
  assert.equal(
    (
      await api("/api/posts/" + post._id + "/comment", {
        token: student.token,
        body: { content: "Synthetic comment" },
      })
    ).data.comments.length,
    1,
  );
  assert.equal(
    (
      await api("/api/posts/" + post._id + "/comment", {
        token: student.token,
        body: { content: "" },
      })
    ).status,
    400,
  );
  assert.equal(
    (await api("/api/users/dashboard", { token: doctor.token })).data.posts,
    1,
  );
});
test("completed sessions reject sends and revoked doctors lose REST and active socket access", async () => {
  assert.equal(
    (
      await api("/api/sessions/" + session._id + "/status", {
        token: doctor.token,
        method: "PATCH",
        body: { status: "completed" },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await api("/api/chat/" + session._id + "/message", {
        token: student.token,
        body: form({ type: "text", content: "blocked" }),
      })
    ).status,
    409,
  );
  const error = wait(studentSocket, "error");
  studentSocket.emit("send-message", {
    sessionId: session._id,
    content: "blocked",
  });
  await error;
  assert.equal(
    (
      await api("/api/admin/doctors/" + doctor.id + "/verify", {
        token: admin.token,
        method: "PATCH",
        body: { status: "rejected" },
      })
    ).status,
    200,
  );
  const rejected = await User.findById(doctor.id);
  assert.equal(rejected.isActive, false);
  assert.equal(
    (
      await api("/api/posts", {
        token: doctor.token,
        body: { title: "Blocked", content: "Blocked" },
      })
    ).status,
    403,
  );
  const revoked = wait(doctorSocket, "error");
  doctorSocket.emit("typing", { sessionId: anonymous._id });
  await revoked;
});
test("AI missing credentials fail gracefully, malformed input and IDs do not crash server", async () => {
  const result = await api("/api/ai/chat", {
    body: { message: "Synthetic stress question", history: [] },
  });
  assert.equal(result.status, 503);
  assert.equal(JSON.stringify(result.data).includes("API_KEY"), false);
  assert.equal(
    (await api("/api/ai/chat", { body: { message: { bad: true } } })).status,
    400,
  );
  assert.equal(
    (await api("/api/users/not-an-id", { token: student.token })).status,
    400,
  );
  assert.equal(
    (await api("/api/chat/not-an-id", { token: student.token })).status,
    400,
  );
  assert.equal(
    (await api("/api/admin/health", { token: admin.token })).data.lastBackup,
    null,
  );
  assert.equal(
    (await api("/api/admin/stats", { token: admin.token })).data.totalUsers,
    4,
  );
});

function requestCode(email, ip = "192.0.2.1") {
  return api("/api/auth/forgot-password", {
    body: { email },
    headers: { "X-Forwarded-For": ip },
  });
}
const replacement = "Another synthetic password!";
const reset = (email, code, newPassword = replacement) =>
  api("/api/auth/reset-password", {
    body: { email, code, password: newPassword },
  });

test("email reset gives a neutral response, sends once and revokes sessions and chat atomically", async () => {
  const email = "recover@example.test";
  const signup = await api("/api/auth/register", {
    body: credentials("student", email),
  });
  const login = (password) =>
    api("/api/auth/login", { body: { email, password } });
  const another = await login(password);
  assert.equal(signup.data.recoveryCode, undefined);
  assert.equal(another.data.recoveryCode, undefined);
  assert.equal(
    (
      await api("/api/auth/recovery-code", {
        token: signup.token,
        body: { password },
      })
    ).status,
    404,
  );
  assert.equal((await reset(email, "a".repeat(32))).status, 400);
  assert.equal(inbox.has(email), false);

  const unknown = await requestCode("unknown@example.test");
  assert.equal(unknown.status, 202);
  assert.equal(inbox.has("unknown@example.test"), false);
  const requests = await Promise.all([
    requestCode("  RECOVER@example.test "),
    requestCode(email),
  ]);
  for (const response of requests) {
    assert.equal(response.status, 202);
    assert.deepEqual(response.data, unknown.data);
    assert.equal(response.cookie, undefined);
  }
  assert.equal(inbox.get(email).length, 1);
  const [code] = inbox.get(email);
  assert.match(code, /^\d{6}$/);
  const record = await User.findOne({ email }).select("+passwordReset");
  assert.match(record.passwordReset.digest, /^[a-f0-9]{64}$/);
  assert.equal(
    record.passwordReset.expiresAt - record.passwordReset.sentAt,
    600000,
  );
  assert.equal(
    Object.values(record.passwordReset.toObject()).includes(code),
    false,
  );
  assert.equal((await User.findOne({ email })).passwordReset, undefined);
  assert.equal(
    (await api("/api/auth/me", { token: signup.token })).data.passwordReset,
    undefined,
  );
  assert.equal((await login(password)).data.user.passwordReset, undefined);
  assert.equal((await reset("unknown@example.test", code)).status, 400);
  assert.equal((await reset(email, code, "weak")).status, 400);
  const socket = await socketFor(signup.token);
  const disconnected = wait(socket, "disconnect");
  const attempts = await Promise.all([
    reset("  RECOVER@example.test ", code),
    reset(email, code),
  ]);
  assert.deepEqual(attempts.map((r) => r.status).sort(), [204, 400]);
  await disconnected;
  assert.equal((await reset(email, code)).status, 400);
  assert.equal(
    (await User.findOne({ email }).select("+passwordReset")).passwordReset,
    undefined,
  );
  for (const token of [another.token, signup.token]) {
    assert.equal((await api("/api/auth/me", { token })).status, 401);
  }
  assert.equal((await login(password)).status, 401);
  const current = await login(replacement);
  assert.equal(current.status, 200);
  assert.equal(current.data.recoveryCode, undefined);
  assert.equal(
    (await api("/api/auth/me", { token: current.token })).status,
    200,
  );
  assert.equal(
    (await api("/api/admin/stats", { token: current.token })).status,
    403,
  );
});

test("attempts are capped, resends supersede old challenges and expired codes fail", async () => {
  const email = "expiry@example.test";
  await User.create(credentials("doctor", email));
  const send = () => requestCode(email, "192.0.2.2");
  const challenge = async () =>
    (await User.findOne({ email }).select("+passwordReset")).passwordReset;
  await send();
  const code = inbox.get(email)[0];
  const wrong = code === "000000" ? "000001" : "000000";
  const failures = await Promise.all(
    Array.from({ length: 6 }, () => reset(email, wrong)),
  );
  assert.ok(failures.every((r) => r.status === 400));
  const initial = await challenge();
  assert.equal(initial.attempts, 5);
  assert.equal((await reset(email, code)).status, 400);
  await User.updateOne(
    { email },
    { $set: { "passwordReset.sentAt": new Date(0) } },
  );
  await send();
  const second = await challenge();
  assert.notEqual(initial.nonce, second.nonce);
  assert.equal(second.attempts, 0);
  const latest = inbox.get(email)[1];
  if (code !== latest) assert.equal((await reset(email, code)).status, 400);
  await User.updateOne(
    { email },
    { $set: { "passwordReset.expiresAt": new Date(0) } },
  );
  assert.equal((await reset(email, latest)).status, 400);
  await User.updateOne(
    { email },
    { $set: { "passwordReset.sentAt": new Date(0) } },
  );
  await send();
  assert.equal((await reset(email, inbox.get(email)[2])).status, 204);
  const doctor = await User.findOne({ email });
  assert.equal(doctor.isActive, false);
  assert.equal(doctor.verificationStatus, "pending");
  assert.equal(
    (await api("/api/auth/login", { body: { email, password: replacement } }))
      .status,
    403,
  );
});

test("the activated administrator keeps sole access after email recovery", async () => {
  await User.updateOne(
    { email: adminAddress },
    { $unset: { sessionVersion: 1 } },
  );
  const login = (password) =>
    api("/api/auth/login", { body: { email: adminAddress, password } });
  const first = await login(password);
  assert.equal(first.data.recoveryCode, undefined);
  assert.equal((await requestCode(adminAddress)).status, 202);
  const usersBefore = await api("/api/admin/users", { token: first.token });
  assert.ok(usersBefore.data.every((user) => user.passwordReset === undefined));
  const changed = "Replacement synthetic admin password";
  assert.equal(
    (await reset(adminAddress, inbox.get(adminAddress)[0], changed)).status,
    204,
  );
  assert.equal(
    (await api("/api/admin/users", { token: first.token })).status,
    401,
  );
  const newLogin = await login(changed);
  assert.equal(newLogin.data.user.role, "admin");
  const users = await api("/api/admin/users", { token: newLogin.token });
  assert.equal(users.status, 200);
  assert.equal(users.data.filter((user) => user.role === "admin").length, 1);
});

test("sender configuration, provider payload, failure handling and request limits", async () => {
  const email = "mail-test@example.test";
  await User.create(credentials("student", email));
  const originalSender = app.locals.sendOtp;
  const originalEnv = process.env;
  try {
    process.env = { ...originalEnv, BREVO_API_KEY: "", EMAIL_FROM: "" };
    app.locals.sendOtp = createEmailSender();
    assert.equal(app.locals.sendOtp, null);
    assert.equal((await requestCode(email)).status, 503);
    assert.equal((await requestCode("nobody@example.test")).status, 503);
    assert.equal((await requestCode({})).status, 400);
    process.env.BREVO_API_KEY = "dummy-test-only";
    process.env.EMAIL_FROM = "sender@example.test";
    let outgoing;
    const send = createEmailSender(async (url, options) => {
      outgoing = { url, options };
      return { status: 201 };
    });
    await send(email, "001234");
    assert.equal(outgoing.url, "https://api.brevo.com/v3/smtp/email");
    assert.equal(outgoing.options.headers["api-key"], "dummy-test-only");
    const payload = JSON.parse(outgoing.options.body);
    assert.equal(payload.sender.email, "sender@example.test");
    assert.deepEqual(payload.to, [{ email }]);
    assert.match(payload.textContent, /001234/);
    assert.doesNotMatch(payload.subject, /001234/);
    const rejected = createEmailSender(async () => ({ status: 401 }));
    await assert.rejects(rejected(email, "000000"), /rejected/);
    app.locals.sendOtp = rejected;
    const fail = await requestCode(email, "192.0.2.3");
    assert.equal(fail.status, 202);
    const hasReset = () =>
      User.exists({ email, passwordReset: { $exists: true } });
    for (let i = 0; i < 50 && (await hasReset()); i++)
      await new Promise((r) => setTimeout(r, 10));
    assert.equal(await hasReset(), null);
    app.locals.sendOtp = originalSender;
    assert.equal((await requestCode(email, "192.0.2.3")).status, 202);
    for (let i = 0; i < 8; i++)
      assert.equal(
        (await requestCode("unknown-" + i + "@example.test", "192.0.2.3"))
          .status,
        202,
      );
    assert.equal(inbox.get(email).length, 1);
    assert.equal((await requestCode(email, "192.0.2.3")).status, 429);
    for (let i = 0; i < 5; i++)
      assert.equal(
        (await requestCode("shared@example.test", "192.0.2." + (10 + i)))
          .status,
        202,
      );
    assert.equal(
      (await requestCode(" SHARED@example.test ", "192.0.2.20")).status,
      429,
    );
  } finally {
    app.locals.sendOtp = originalSender;
    process.env = originalEnv;
  }
});
