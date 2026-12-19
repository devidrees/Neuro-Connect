import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { MongoMemoryServer } from "mongodb-memory-server";
import { io as connect } from "socket.io-client";
import { createApplication } from "../app.js";
import User from "../models/User.js";
import Challenge from "../models/PasskeyChallenge.js";
import Session from "../models/Session.js";
import Message from "../models/Message.js";
import Upload from "../models/Upload.js";
import { validateConfig, allowOrigin } from "../config.js";
import { prepareAdmin } from "../adminSetup.js";
let mongo,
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
const password = "sample1!";
const invalidPasswords = [
  "short1!",
  "example!",
  "example1",
  "abc def1",
  "é".repeat(36) + "1!",
];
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
    ({ server, io } = createApplication());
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
  for (const value of invalidPasswords)
    assert.equal((await activate({ password: value })).status, 400);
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
  for (const value of invalidPasswords) {
    const body = {
      ...credentials("student", "weak@example.test"),
      password: value,
    };
    assert.equal((await api("/api/auth/register", { body })).status, 400);
  }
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
test("doctor feeds filter authors, limit profile fields and reject invalid IDs", async () => {
  const byDoctor = (id) =>
    api("/api/posts/doctor/" + id, { token: student.token });

  const feed = await byDoctor(doctor.id);
  assert.equal(feed.status, 200);
  assert.equal(feed.data.length, 1);
  const [post] = feed.data;
  assert.equal(post.author._id, doctor.id);
  assert.equal(post.author.email, undefined);
  assert.equal(post.comments[0].user._id, student.id);
  assert.equal(post.comments[0].user.email, undefined);
  assert.deepEqual((await byDoctor(student.id)).data, []);

  const invalid = await byDoctor("invalid-id");
  assert.equal(invalid.status, 400);
  assert.deepEqual(invalid.data, { message: "Unable to process post" });
});
const adminGet = (path, token = admin.token) =>
  api("/api/admin/" + path, { token });
const adminPatch = (path, body, token = admin.token) =>
  api("/api/admin/" + path, { token, method: "PATCH", body });

test("administration lists are restricted, minimize account details and support a private follow-up queue", async () => {
  for (const route of [
    "directory",
    "reports",
    "events",
    "content",
    "health",
    "directory/" + student.id,
  ]) {
    assert.equal((await adminGet(route, student.token)).status, 403);
    assert.equal((await adminGet(route, doctor.token)).status, 403);
    assert.equal((await api("/api/admin/" + route)).status, 401);
  }
  const people = await adminGet(
    "directory?role=doctor&status=approved&q=doc&order=name&page=900",
  );
  assert.equal(people.status, 200);
  assert.equal(people.data.page, 1);
  assert.equal(people.data.total, 1);
  const person = people.data.items[0];
  for (const field of [
    "password",
    "passkey",
    "sessionVersion",
    "documents",
    "licenseNumber",
  ])
    assert.equal(person[field], undefined);
  assert.equal((await adminGet("directory?q=%5B.*")).data.total, 0);
  const detail = await adminGet("directory/" + doctor.id);
  assert.equal(detail.data.documents.length, 1);
  assert.equal(detail.data.password, undefined);
  const mark = "directory/" + student.id + "/follow-up";
  const flag = { enabled: true, reason: "Check registration" };
  assert.equal((await adminPatch(mark, flag, student.token)).status, 403);
  assert.equal(
    (await adminPatch(mark, { enabled: true, reason: "unapproved free text" }))
      .status,
    400,
  );
  assert.equal((await adminPatch(mark, flag)).status, 204);
  assert.equal(
    (await adminGet("directory?follow=yes")).data.items[0].followUp,
    flag.reason,
  );
  assert.equal((await adminGet("stats")).data.followUps, 1);
  const me = await api("/api/auth/me", { token: student.token });
  assert.equal(me.status, 200);
  assert.equal(me.data.followUp, undefined);
  assert.equal((await adminPatch(mark, { enabled: false })).status, 204);
  assert.equal((await adminGet("directory?follow=yes")).data.total, 0);
  const events = await adminGet("events?group=accounts&outcome=completed");
  assert.equal(events.data.total, 2);
  assert.equal(events.data.items[0].action, "Resolved follow-up");
  assert.equal(
    (
      await adminPatch("doctors/" + doctor.id + "/verify", {
        status: "rejected",
        previous: "pending",
      })
    ).status,
    409,
  );
  assert.equal(
    (await adminGet("directory/" + doctor.id)).data.verificationStatus,
    "approved",
  );
});
test("moderation filters comments, posts and interaction responses and is reversible", async () => {
  const list = await adminGet(
    "content?status=published&category=general&q=synthetic",
  );
  assert.equal(list.status, 200);
  assert.equal(list.data.total, 1);
  const item = list.data.items[0];
  assert.equal(item.commentCount, 1);
  assert.equal(item.content, undefined);
  const path = "content/" + item._id;
  const post = (await adminGet(path)).data;
  const url = path + "/visibility";
  const commentId = post.comments[0]._id;
  const hide = { visible: false, reason: "Spam" };
  const restore = { visible: true };
  const studentFeed = async () =>
    (await api("/api/posts", { token: student.token })).data;
  assert.equal((await adminPatch(url, hide, doctor.token)).status, 403);
  assert.equal((await adminPatch(url, { visible: false })).status, 400);
  assert.equal((await adminPatch(url, { ...hide, commentId })).status, 204);
  assert.equal((await studentFeed())[0].comments.length, 0);
  assert.equal(
    (await adminGet("content?status=comments")).data.items[0].hiddenComments,
    1,
  );
  const like = await api("/api/posts/" + item._id + "/like", {
    token: student.token,
    body: {},
  });
  assert.equal(like.data.comments.length, 0);
  assert.equal((await adminPatch(url, { ...restore, commentId })).status, 204);
  assert.equal((await studentFeed())[0].comments.length, 1);
  assert.equal((await adminPatch(url, hide)).status, 204);
  assert.equal((await studentFeed()).length, 0);
  assert.equal(
    (await api("/api/posts/doctor/" + doctor.id, { token: student.token })).data
      .length,
    0,
  );
  assert.equal(
    (
      await api("/api/posts/" + item._id + "/comment", {
        token: student.token,
        body: { content: "Synthetic" },
      })
    ).status,
    404,
  );
  assert.equal((await adminPatch(url, hide)).status, 409);
  assert.equal(
    (await adminGet("events?outcome=failed")).data.items[0].outcome,
    "failed",
  );
  assert.equal((await adminPatch(url, restore)).status, 204);
  assert.equal((await studentFeed()).length, 1);
  assert.equal(
    (await adminGet("events?group=content&outcome=completed")).data.total,
    4,
  );
});
test("reports expose only aggregate counseling data and measured system status", async () => {
  const result = await adminGet("reports?days=30");
  assert.equal(result.status, 200);
  assert.equal(result.data.timeline.length, 30);
  assert.ok(
    result.data.timeline.reduce((total, r) => total + r.requests, 0) >= 2,
  );
  assert.deepEqual(Object.keys(result.data.timeline[0]).sort(), [
    "date",
    "messages",
    "registrations",
    "requests",
    "uploads",
  ]);
  assert.equal((await adminGet("reports?days=999999")).data.timeline.length, 7);
  const report = JSON.stringify(result.data);
  assert.ok(!report.includes(student.email));
  assert.ok(!report.includes(anonymous._id));
  assert.ok(!report.includes(session.title));
  assert.equal(
    (await api("/api/sessions/my-sessions", { token: admin.token })).data
      .length,
    0,
  );
  assert.equal(
    (await api("/api/chat/" + session._id, { token: admin.token })).status,
    403,
  );
  const health = (await adminGet("health")).data;
  assert.equal(health.database, "healthy");
  assert.ok(health.connections >= 2);
  assert.ok(
    health.storage.some((row) => row._id === "documents" && row.bytes > 0),
  );
  assert.equal(health.aiConfigured, false);
  assert.ok(!JSON.stringify(health).includes("example.test"));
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

const site = "https://neuro-connect.example.test";
const replacement = "change2#";
test("previously registered passwords remain valid for sign-in", async () => {
  const email = "existing@example.test";
  await User.create(credentials("student", email));
  const legacy = "previouspassword";
  await User.updateOne(
    { email },
    { $set: { password: await bcrypt.hash(legacy, 10) } },
  );
  const result = await api("/api/auth/login", {
    body: { email, password: legacy },
  });
  assert.equal(result.status, 200);
});
const passRequest = (path, body = {}, token, origin = site) =>
  api("/api/auth/passkey" + path, { token, body, headers: { Origin: origin } });

test("enrollment confirms the current password, origin and session and consumes each challenge once", async () => {
  process.env.CLIENT_URL = site;
  const email = "passkey-enroll@example.test";
  const signup = await api("/api/auth/register", {
    body: credentials("student", email),
  });
  const login = await api("/api/auth/login", { body: { email, password } });
  assert.equal(signup.data.recoveryCode, undefined);
  assert.equal(login.data.recoveryCode, undefined);
  assert.equal(
    (
      await api("/api/auth/recovery-code", {
        token: signup.token,
        body: { password },
      })
    ).status,
    404,
  );
  assert.equal(
    (await api("/api/auth/forgot-password", { body: { email } })).status,
    404,
  );
  const options = "/enroll/options";
  assert.equal((await passRequest(options, { password })).status, 401);
  assert.equal(
    (await passRequest(options, { password: "incorrect" }, signup.token))
      .status,
    403,
  );
  assert.equal(
    (
      await passRequest(
        options,
        { password },
        signup.token,
        "https://untrusted.example",
      )
    ).status,
    403,
  );
  const result = await passRequest(options, { password }, signup.token);
  assert.equal(result.status, 200);
  assert.equal(result.data.rp.id, new URL(site).hostname);
  assert.equal(result.data.authenticatorSelection.residentKey, "required");
  assert.equal(result.data.authenticatorSelection.userVerification, "required");
  const challenge = result.data.challenge;
  const invalid = { challenge, credential: {} };
  assert.equal(
    (await passRequest("/enroll", invalid, login.token)).status,
    400,
  );
  assert.ok(await Challenge.exists({ _id: challenge }));
  assert.equal(
    (await passRequest("/enroll", invalid, signup.token)).status,
    400,
  );
  assert.equal(await Challenge.exists({ _id: challenge }), null);
  assert.equal(
    (await api("/api/auth/passkey", { token: signup.token })).data.enrolledAt,
    null,
  );
  assert.equal(
    (await passRequest("/remove", { password: "wrong" }, login.token)).status,
    403,
  );
});

test("recovery options reveal no account data and an expired or invalid assertion never authorizes a reset", async () => {
  const options = await passRequest("/recover/options");
  assert.equal(options.status, 200);
  assert.equal(options.data.userVerification, "required");
  assert.equal(options.data.allowCredentials?.length ?? 0, 0);
  const challenge = options.data.challenge;
  await Challenge.updateOne(
    { _id: challenge },
    { $set: { expiresAt: new Date(0) } },
  );
  const result = await passRequest("/recover", { challenge, credential: {} });
  assert.equal(result.status, 400);
  assert.equal(result.cookie, undefined);
  const fresh = await passRequest("/recover/options");
  const invalid = await passRequest("/recover", {
    challenge: fresh.data.challenge,
    credential: { id: "unknown", response: { userHandle: "invalid" } },
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.cookie, undefined);
  assert.equal(
    (
      await api("/api/auth/reset-password", {
        body: { account: adminAddress, code: "123456", password: replacement },
        headers: { Origin: site },
      })
    ).status,
    400,
  );
});

// The browser suite verifies the entire WebAuthn ceremony. Seed only the
// post-verification state here to test expiry, account binding and concurrency.
async function seedGrant(email, ttl = 60000) {
  const grant = randomBytes(32).toString("hex");
  const user = await User.findOneAndUpdate(
    { email },
    {
      $set: {
        passkey: {
          credentialId: randomBytes(32).toString("base64url"),
          rpID: new URL(site).hostname,
          userHandle: randomBytes(32).toString("base64url"),
          enrolledAt: new Date(),
          resetHash: createHash("sha256").update(grant).digest("hex"),
          resetExpiresAt: new Date(Date.now() + ttl),
        },
      },
    },
  );
  return "__Host-neuro-reset=" + user.id + "." + grant;
}
const reset = (account, cookie, password = replacement) =>
  api("/api/auth/reset-password", {
    body: { account, password },
    headers: { Origin: site, Cookie: cookie },
  });

test("passkey recovery is account-bound, expires, runs once and revokes every login and active chat", async () => {
  const email = "recover@example.test";
  const signup = await api("/api/auth/register", {
    body: credentials("student", email),
  });
  const login = (password) =>
    api("/api/auth/login", { body: { email, password } });
  const another = await login(password);
  assert.equal((await reset(email, await seedGrant(email, -1000))).status, 400);
  const cookie = await seedGrant(email);
  for (const value of invalidPasswords)
    assert.equal((await reset(email, cookie, value)).status, 400);
  assert.equal((await reset(adminAddress, cookie)).status, 400);
  assert.equal((await reset(email, cookie + "a")).status, 400);
  assert.equal(
    (await api("/api/auth/me", { token: another.token })).data.passkey,
    undefined,
  );
  assert.equal((await login(password)).data.user.passkey, undefined);
  const socket = await socketFor(signup.token);
  const disconnected = wait(socket, "disconnect");
  const results = await Promise.all([
    reset(email, cookie),
    reset(email, cookie),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [204, 400]);
  await disconnected;
  assert.equal((await reset(email, cookie)).status, 400);
  for (const token of [signup.token, another.token])
    assert.equal((await api("/api/auth/me", { token })).status, 401);
  assert.equal((await login(password)).status, 401);
  const current = await login(replacement);
  assert.equal(current.status, 200);
  assert.equal(
    (await api("/api/admin/stats", { token: current.token })).status,
    403,
  );
  const pending = await seedGrant(email);
  assert.equal(
    (await passRequest("/remove", { password: replacement }, current.token))
      .status,
    204,
  );
  assert.equal((await reset(email, pending)).status, 400);
});

test("doctor approval and sole administrator restrictions survive password recovery", async () => {
  const email = "pending-recovery@example.test";
  await User.create(credentials("doctor", email));
  assert.equal((await reset(email, await seedGrant(email))).status, 204);
  assert.equal(
    (await api("/api/auth/login", { body: { email, password: replacement } }))
      .status,
    403,
  );
  await User.updateOne(
    { email: adminAddress },
    { $unset: { sessionVersion: 1 } },
  );
  const login = (password) =>
    api("/api/auth/login", { body: { email: adminAddress, password } });
  const original = await login(password);
  const cookie = await seedGrant(adminAddress);
  const users = await api("/api/admin/users", { token: original.token });
  assert.ok(users.data.every((user) => user.passkey === undefined));
  assert.equal((await reset(adminAddress, cookie)).status, 204);
  assert.equal(
    (await api("/api/admin/users", { token: original.token })).status,
    401,
  );
  const current = await login(replacement);
  assert.equal(current.data.user.role, "admin");
  assert.equal(await User.countDocuments({ role: "admin" }), 1);
});
