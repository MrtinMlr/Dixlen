import { test } from "node:test";
import assert from "node:assert/strict";
import { buildGeminiRequest, parseGeminiReply, callGemini } from "../src/bot.ts";

test("gemini request shape (mock provider)", () => {
  const req = buildGeminiRequest("Gemini", [
    { role: "user", text: "سلام" },
    { role: "model", text: "سلام! چطور کمک کنم؟" },
    { role: "user", text: "x".repeat(5000) },
  ]);
  assert.equal(req.contents.length, 3);
  assert.equal(req.contents[0].role, "user");
  assert.equal(req.contents[2].parts[0].text.length, 4000);
  assert.match(req.systemInstruction.parts[0].text, /never claim to be human/);
});

test("gemini reply parsing incl. empty/blocked", () => {
  assert.equal(parseGeminiReply({
    candidates: [{ content: { parts: [{ text: "Hel" }, { text: "lo" }] } }],
  }), "Hello");
  assert.equal(parseGeminiReply({ candidates: [] }), null);
  assert.equal(parseGeminiReply({}), null);
  assert.equal(parseGeminiReply(null), null);
});

test("callGemini with mock fetch; key in header, never URL", async () => {
  let seenUrl = ""; let seenHeaders = {};
  const mockFetch = async (url, init) => {
    seenUrl = url; seenHeaders = init.headers;
    return {
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: "hi" }] } }] }),
    };
  };
  const reply = await callGemini("test-key", "Gemini",
    [{ role: "user", text: "hello" }], mockFetch);
  assert.equal(reply, "hi");
  assert.equal(seenHeaders["x-goog-api-key"], "test-key");
  assert.ok(!seenUrl.includes("test-key"));
  const failing = async () => ({ ok: false, json: async () => ({}) });
  assert.equal(await callGemini("k", "Gemini", [], failing), null);
});
