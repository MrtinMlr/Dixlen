// AI bot wake-on-message, provider-ready (2026-12-13 mega-fix).
//
// Honest state: no provider key is configured yet. Martin adds
// GEMINI_API_KEY later through the secure secret flow (Worker
// secret, never in code/chat); until then maybeBotReply answers
// with the honest bot:offline note and bots never fake a reply.
//
// When the key exists, a DM to a bot (or an @mention in a group)
// wakes it: recent plain-text history -> Gemini generateContent ->
// reply inserted as the bot's message and broadcast. Encrypted
// messages are never sent to the provider (the server cannot read
// them anyway); they are skipped in history. Per-user + per-bot
// rate limits cap cost. The pure request/response helpers are
// unit-tested with a mock provider payload (test/bot.test.mjs).

export interface BotHistoryTurn { role: "user" | "model"; text: string }

export const GEMINI_MODEL = "gemini-2.0-flash";

export function buildGeminiRequest(
  botName: string, history: BotHistoryTurn[],
): Record<string, unknown> {
  return {
    systemInstruction: {
      parts: [{ text: `You are ${botName}, an AI assistant inside Dixlen, a social community app. Reply helpfully and concisely in the language the user writes in. You are an AI, never claim to be human.` }],
    },
    contents: history.map((t) => ({
      role: t.role, parts: [{ text: t.text.slice(0, 4000) }],
    })),
    generationConfig: { maxOutputTokens: 1024, temperature: 0.7 },
  };
}

export function parseGeminiReply(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) return null;
  const candidates = (payload as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const parts = (candidates[0] as { content?: { parts?: unknown } })
    ?.content?.parts;
  if (!Array.isArray(parts)) return null;
  const text = parts
    .map((p) => (typeof (p as { text?: unknown })?.text === "string"
      ? (p as { text: string }).text : ""))
    .join("").trim();
  return text ? text.slice(0, 8000) : null;
}

export async function callGemini(
  apiKey: string, botName: string, history: BotHistoryTurn[],
  fetchFn: typeof fetch = fetch,
): Promise<string | null> {
  // Hard timeout + response-size cap: a hung or endless provider
  // response must not pin the Worker invocation (or its quota).
  const res = await fetchFn(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(buildGeminiRequest(botName, history)),
      signal: AbortSignal.timeout(10_000),
    },
  ).catch(() => null);
  if (!res || !res.ok) return null;
  if (typeof res.text === "function") {
    const text = await res.text().catch(() => "");
    if (!text || text.length > 65_536) return null;
    try { return parseGeminiReply(JSON.parse(text)); } catch { return null; }
  }
  return parseGeminiReply(await res.json().catch(() => null));
}
