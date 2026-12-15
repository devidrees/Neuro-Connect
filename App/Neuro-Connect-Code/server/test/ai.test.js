import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createAiRouter } from "../routes/ai.js";
test("AI proxy keeps keys server-side, forwards context, and handles upstream failures", async () => {
  const app = express();
  app.use(express.json());
  let captured,
    fail = false;
  process.env.GEMINI_API_KEY = "synthetic-key-never-a-real-credential";
  process.env.GEMINI_MODEL = "test-model";
  app.use(
    "/api/ai",
    createAiRouter(async (url, options) => {
      captured = { url, options };
      return fail
        ? { ok: false }
        : {
            ok: true,
            json: async () => ({
              candidates: [
                {
                  content: {
                    parts: [{ text: "Synthetic supportive response" }],
                  },
                },
              ],
            }),
          };
    }),
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const request = () =>
    fetch("http://127.0.0.1:" + server.address().port + "/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Synthetic question",
        history: [
          { type: "user", content: "Prior synthetic context" },
          { type: "ai", content: "Prior synthetic reply" },
        ],
      }),
    });
  try {
    const response = await request();
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      text: "Synthetic supportive response",
    });
    assert.equal(captured.url.includes(process.env.GEMINI_API_KEY), false);
    assert.equal(
      captured.options.headers["x-goog-api-key"],
      process.env.GEMINI_API_KEY,
    );
    const body = JSON.parse(captured.options.body);
    assert.equal(body.contents.length, 3);
    assert.ok(body.system_instruction);
    fail = true;
    const failed = await request();
    assert.equal(failed.status, 502);
    assert.equal(
      JSON.stringify(await failed.json()).includes(process.env.GEMINI_API_KEY),
      false,
    );
  } finally {
    await new Promise((r) => server.close(r));
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
  }
});
