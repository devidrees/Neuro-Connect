import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createEmailSender } from "../email.js";

const source = readFileSync(
  new URL("../mail/Code.gs", import.meta.url),
  "utf8",
);
const url = "https://script.google.com/macros/s/demo/exec";
const address = "synthetic@example.test";

// Run the actual Apps Script with Google's services replaced at the boundary.
function setup() {
  const settings = new Map(),
    messages = [];
  const context = vm.createContext({
    MailApp: {
      getRemainingDailyQuota: () => 100,
      sendEmail: (msg) => messages.push(msg),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key) => settings.get(key),
        setProperty: (key, value) => settings.set(key, value),
      }),
    },
    LockService: {
      getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }),
    },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (data) => ({ setMimeType: () => JSON.parse(data) }),
    },
    Utilities: {
      Charset: { UTF_8: "utf8" },
      getUuid: randomUUID,
      computeHmacSha256Signature: (text, key, encoding) =>
        createHmac("sha256", key).update(text, encoding).digest(),
      base64Encode: (bytes) => bytes.toString("base64"),
    },
  });
  vm.runInContext(source, context);
  context.initializeMail();
  const env = {
    OTP_MAIL_KEY: settings.get("OTP_MAIL_KEY"),
    OTP_SCRIPT_URL: url,
  };
  const post = (contents) => context.doPost({ postData: { contents } });
  return { context, env, settings, messages, post };
}

test("the owned mail script sends one fixed reset email per signed request", async () => {
  const { context, env, settings, messages, post } = setup();
  context.initializeMail();
  assert.equal(settings.get("OTP_MAIL_KEY"), env.OTP_MAIL_KEY);
  let body, reply;
  const send = createEmailSender(async (destination, options) => {
    if (options.method === "POST") {
      assert.equal(destination, url);
      assert.equal(options.redirect, "manual");
      body = options.body;
      assert.ok(!body.includes(env.OTP_MAIL_KEY));
      reply = post(body);
      return new Response(null, {
        status: 302,
        headers: {
          location:
            "https://script.googleusercontent.com/macros/echo?result=demo",
        },
      });
    }
    assert.equal(options.method, "GET");
    assert.equal(options.body, undefined);
    assert.equal(options.redirect, "error");
    return Response.json(reply);
  }, env);
  await send(address, "000123");
  assert.deepEqual(reply, { accepted: true });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].to, address);
  assert.match(messages[0].body, /\n\n000123\n\n/);
  assert.doesNotMatch(messages[0].subject, /000123/);
  assert.equal(post(body).accepted, false);
  assert.equal(messages.length, 1);
  assert.equal(settings.get("OTP_RECENT").includes(address), false);
});

test("script rejects altered, unsigned, stale and multi-recipient messages and handles exhausted quota", async () => {
  const { context, env, messages, post } = setup();
  let body;
  const send = createEmailSender(async (_, options) => {
    body = options.body;
    return Response.json({ accepted: true });
  }, env);
  await send(address, "012345");
  assert.equal(
    post(body.replace(address, "elsewhere@example.test")).accepted,
    false,
  );
  assert.equal(post("{}").accepted, false);
  assert.equal(post("[").accepted, false);
  vm.runInContext("Date.now = () => " + (Date.now() + 120000), context);
  assert.equal(post(body).accepted, false);
  vm.runInContext("Date.now = () => " + Date.now(), context);
  await send(address + ",another@example.test", "123456");
  assert.equal(post(body).accepted, false);
  await send(address, "invalid");
  assert.equal(post(body).accepted, false);
  context.MailApp.getRemainingDailyQuota = () => 0;
  await send(address, "123456");
  assert.equal(post(body).accepted, false);
  assert.equal(messages.length, 0);
});

test("sender fails closed on bad settings, redirects, login pages and rejected delivery", async () => {
  const { env } = setup();
  for (const url of [
    "https://example.test/exec",
    "https://script.google.com/macros/s/abc/dev",
    "http://script.google.com/macros/s/abc/exec",
  ])
    assert.equal(
      createEmailSender(undefined, { ...env, OTP_SCRIPT_URL: url }),
      null,
    );
  assert.equal(
    createEmailSender(undefined, { ...env, OTP_MAIL_KEY: "short" }),
    null,
  );
  for (const response of [
    new Response(null, {
      status: 307,
      headers: { location: "https://example.test" },
    }),
    new Response(null, {
      status: 302,
      headers: {
        location: "https://script.googleusercontent.com.example.test",
      },
    }),
    new Response("<html>Login</html>"),
    Response.json({ accepted: false }),
  ]) {
    let calls = 0;
    const send = createEmailSender(async () => {
      calls++;
      return response;
    }, env);
    await assert.rejects(send(address, "123456"));
    assert.equal(calls, 1);
  }
});
