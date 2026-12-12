// End-to-end check against a running Dixlen API (local wrangler dev
// or production). Usage: node scripts/live-check.mjs [baseUrl]
// Registers fresh throwaway users and exercises the v2 surface.
// Every post created here is tracked and deleted in a finally-style
// cleanup at the end (even when a check fails), so live checks stop
// leaving junk posts in the production feed.
const BASE = (process.argv[2] ?? "https://dixlen-api.dixlen.workers.dev").replace(/\/$/, "");
const suffix = Math.random().toString(36).slice(2, 8);
let passed = 0;
function check(name, cond, extra = "") {
  if (!cond) throw new Error(`FAIL ${name} ${extra}`);
  passed++;
  console.log(`ok ${name}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// {id, token} for every post this run creates (any author), filled
// by api() below; deleted by the runner after main() settles.
const createdPosts = [];

async function api(method, path, { token, json, raw, headers, noRetry } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      Origin: "https://mrtinmlr.github.io",
      ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : raw,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* binary */ }
  // Rate limits are real now (register 5/min/IP etc.): a rerun in
  // the same minute legitimately gets 429s. Wait out Retry-After
  // and retry, except in the dedicated rate-limit checks.
  if (res.status === 429 && !noRetry) {
    const wait = Math.min(65, parseInt(res.headers.get("retry-after") ?? "60", 10) || 60);
    console.log(`   (429 on ${method} ${path}; waiting ${wait}s for rate-limit window)`);
    await sleep((wait + 1) * 1000);
    return api(method, path, { token, json, raw, headers, noRetry: true });
  }
  if (method === "POST" && path === "/posts" && res.status === 201 && data?.post?.id) {
    createdPosts.push({ id: data.post.id, token });
  }
  return { status: res.status, data, text, headers: res.headers };
}

const RECOVERY_RE = /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/;
async function register(name) {
  const username = `t_${name}_${suffix}`;
  const r = await api("POST", "/auth/register", {
    json: { username, password: "test-password-1", display_name: `Test ${name}` },
  });
  check(`register ${name}`, r.status === 201, JSON.stringify(r.data));
  check(`register ${name} returns recovery_code`,
    RECOVERY_RE.test(r.data.recovery_code ?? ""), JSON.stringify(r.data));
  return { username, token: r.data.token, id: r.data.user.id, recovery_code: r.data.recovery_code };
}

async function main() {
const a = await register("a");
const b = await register("b");
const c = await register("c");
// Real-looking peer: t_* throwaways are excluded from picker/search,
// so positive search checks run against this account.
const peerReg = await api("POST", "/auth/register", {
  json: { username: `peer${suffix}`, password: "test-password-1", display_name: "Peer Person" },
});
check("register peer", peerReg.status === 201, JSON.stringify(peerReg.data));
check("register peer returns recovery_code", RECOVERY_RE.test(peerReg.data.recovery_code ?? ""));
const peer = { username: `peer${suffix}`, token: peerReg.data.token, id: peerReg.data.user.id };

// Profile edit + avatar + public profile + search
let r = await api("PATCH", "/me", { token: a.token, json: { display_name: "Alice A", bio: "hello bio" } });
check("PATCH /me", r.status === 200 && r.data.user.bio === "hello bio" && r.data.user.display_name === "Alice A");
const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
r = await api("POST", "/me/avatar", { token: a.token, raw: png, headers: { "Content-Type": "image/png", "X-Filename": "a.png" } });
check("avatar upload", r.status === 200 && r.data.avatar_url?.includes("/media/avatars/"), JSON.stringify(r.data));
const avatarUrl = r.data.avatar_url;
let mediaRes = await fetch(avatarUrl);
check("avatar GET", mediaRes.status === 200 && mediaRes.headers.get("content-type") === "image/png");
r = await api("GET", `/users/${a.username}`, { token: b.token });
check("public profile", r.status === 200 && r.data.user.avatar_url === avatarUrl && r.data.user.bio === "hello bio" && !!r.data.user.joined_at);
r = await api("GET", `/users/search?q=${peer.username}`, { token: b.token });
check("picker search finds real user", r.data.users[0]?.username === peer.username && r.data.users[0]?.display_name === "Peer Person", JSON.stringify(r.data.users));
r = await api("GET", `/users/search?q=${a.username}`, { token: b.token });
check("picker search excludes t_* throwaway", !r.data.users.some((u) => u.username === a.username), JSON.stringify(r.data.users.map((u) => u.username)));
for (const q of ["claude", "chatgpt", "wsd_", "t_", "wire_", "lk2_", "test"]) {
  r = await api("GET", `/users/search?q=${encodeURIComponent(q)}`, { token: b.token });
  check(`picker search excludes bots/test for q=${q}`,
    r.data.users.every((u) => !u.is_bot && !/^(wsd_|t_|wire_|lk2_)/.test(u.username) && !u.username.includes("test")),
    JSON.stringify(r.data.users.map((u) => u.username)));
}
r = await api("POST", "/conversations/dm", { token: b.token, json: { username: peer.username } });
check("DM to real user found via picker search", r.status === 200 && r.data.user.username === peer.username);

// Media upload + serve
r = await api("POST", "/media", { token: a.token, raw: Buffer.from("hello media bytes"), headers: { "Content-Type": "text/plain", "X-Filename": "note.txt" } });
check("media upload", r.status === 201 && r.data.key.startsWith(`users/${a.id}/`) && r.data.url, JSON.stringify(r.data));
const mediaKey = r.data.key;
mediaRes = await fetch(r.data.url);
check("media GET bytes", mediaRes.status === 200 && (await mediaRes.text()) === "hello media bytes");

// DM + messages: text, reply, sticker, image, edit, delete, reaction, pin
r = await api("POST", "/conversations/dm", { token: a.token, json: { username: b.username } });
check("dm create", r.status === 200 && r.data.conversation_id.startsWith("dm:"));
const dm = r.data.conversation_id;
const dmPath = `/conversations/${encodeURIComponent(dm)}`;
r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { body: "first", client_id: `c1-${suffix}` } });
check("send text", r.status === 201 && r.data.message.kind === "text" && r.data.message.sender_username === a.username);
const m1 = r.data.message.id;
r = await api("POST", `${dmPath}/messages`, { token: b.token, json: { body: "replying", client_id: `c2-${suffix}`, reply_to_id: m1 } });
check("reply", r.status === 201 && r.data.message.reply_to?.id === m1 && r.data.message.reply_to.body === "first" && r.data.message.reply_to.sender_username === a.username, JSON.stringify(r.data.message?.reply_to));
const m2 = r.data.message.id;
r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { kind: "sticker", sticker_id: "pack1:wave", client_id: `c3-${suffix}` } });
check("sticker", r.status === 201 && r.data.message.sticker_id === "pack1:wave");
r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { kind: "file", media_key: mediaKey, media_name: "note.txt", media_mime: "text/plain", media_size: 17, client_id: `c4-${suffix}` } });
check("file message", r.status === 201 && r.data.message.media_url?.endsWith(mediaKey));
r = await api("PATCH", `${dmPath}/messages/${m1}`, { token: b.token, json: { body: "hijack" } });
check("edit other's = 403", r.status === 403);
r = await api("PATCH", `${dmPath}/messages/${m1}`, { token: a.token, json: { body: "first (edited)" } });
check("edit own", r.status === 200 && r.data.message.body === "first (edited)" && r.data.message.edited_at > 0);

// WebSocket: connect as b, then a reacts/pins/edits -> events arrive
const wsUrl = `${BASE.replace(/^http/, "ws")}${dmPath}/ws?token=${b.token}`;
const events = [];
const ws = new WebSocket(wsUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; setTimeout(() => reject(new Error("ws timeout")), 8000); });
ws.onmessage = (e) => { try { events.push(JSON.parse(e.data)); } catch {} };
check("ws connect", true);
r = await api("POST", `${dmPath}/messages/${m1}/reactions`, { token: a.token, json: { emoji: "🔥" } });
check("reaction add", r.status === 200 && r.data.active === true && r.data.reactions[0].count === 1 && r.data.reactions[0].mine === true, JSON.stringify(r.data));
r = await api("POST", `${dmPath}/pin`, { token: a.token, json: { message_id: m1 } });
check("pin", r.status === 200 && r.data.pinned_message?.body === "first (edited)");
await sleep(700);
check("ws reaction:update", events.some((e) => e.type === "reaction:update" && e.message_id === m1 && e.reactions[0].emoji === "🔥"), JSON.stringify(events.map((e) => e.type)));
check("ws pin:update", events.some((e) => e.type === "pin:update" && e.pinned_message_id === m1));
ws.close();
r = await api("POST", `${dmPath}/messages/${m1}/reactions`, { token: a.token, json: { emoji: "🔥" } });
check("reaction toggle off", r.status === 200 && r.data.active === false && r.data.reactions.length === 0);
r = await api("POST", `${dmPath}/messages/${m1}/reactions`, { token: b.token, json: { emoji: "❤️" } });
check("reaction by b", r.data.active === true);
r = await api("GET", `${dmPath}/messages`, { token: a.token });
const histM1 = r.data.messages.find((m) => m.id === m1);
check("history reactions+pin", histM1.reactions[0]?.emoji === "❤️" && histM1.reactions[0].mine === false && r.data.pinned_message?.id === m1 && !!r.data.conversation);
r = await api("DELETE", `${dmPath}/messages/${m2}`, { token: b.token });
check("delete own (soft)", r.status === 200 && r.data.message.deleted_at > 0 && r.data.message.body === "");

// Group + forward + add participants
r = await api("POST", "/conversations/group", { token: a.token, json: { title: "Test Group", usernames: [b.username] } });
check("group create", r.status === 201 && r.data.conversation.kind === "group" && r.data.conversation.member_count === 2 && r.data.conversation.avatar_key === null && r.data.conversation.avatar_url === null, JSON.stringify(r.data));
const group = r.data.conversation_id;
r = await api("POST", `/conversations/${group}/messages`, { token: b.token, json: { body: "hi group", client_id: `g1-${suffix}` } });
check("group message", r.status === 201);
r = await api("POST", `${dmPath}/messages/${m1}/forward`, { token: a.token, json: { to_conversation_id: group } });
check("forward to group", r.status === 201 && r.data.message.forwarded_from_id === m1 && r.data.conversation_id === group);
r = await api("POST", `/conversations/${group}/participants`, { token: b.token, json: { usernames: [c.username] } });
check("add participant (any member)", r.status === 200 && r.data.member_count === 3 && r.data.added[0].username === c.username);
r = await api("GET", `/conversations/${group}/participants`, { token: c.token });
check("participants list roles", r.data.participants.find((p) => p.username === a.username)?.role === "owner");

// Channel: member cannot post, owner can
r = await api("POST", "/conversations/channel", { token: a.token, json: { title: "Test Channel", usernames: [b.username] } });
check("channel create", r.status === 201 && r.data.conversation.kind === "channel" && r.data.conversation.avatar_url === null);
const channel = r.data.conversation_id;
r = await api("POST", `/conversations/${channel}/messages`, { token: b.token, json: { body: "member post", client_id: `ch1-${suffix}` } });
check("channel member post = 403", r.status === 403 && r.data.error.code === "channel_read_only", JSON.stringify(r.data));
r = await api("POST", `/conversations/${channel}/messages`, { token: a.token, json: { body: "owner post", client_id: `ch2-${suffix}` } });
check("channel owner post = 201", r.status === 201);
r = await api("GET", `/conversations/${channel}/messages`, { token: b.token });
check("channel member can read owner post", r.status === 200 && r.data.messages.some((m) => m.body === "owner post"));
r = await api("GET", "/conversations", { token: b.token });
const chanRow = r.data.conversations.find((x) => x.conversation_id === channel);
const groupRow = r.data.conversations.find((x) => x.conversation_id === group);
const dmRow = r.data.conversations.find((x) => x.conversation_id === dm);
check("list kind/title/role/member_count/pin", chanRow?.kind === "channel" && chanRow.title === "Test Channel" && chanRow.role === "member" && groupRow?.member_count === 3 && dmRow?.pinned_message?.id === m1 && dmRow.other_username === a.username, JSON.stringify({ chanRow, groupRow, dmRow }));

// Mute / clear / delete-chat
r = await api("POST", `${dmPath}/mute`, { token: b.token, json: { muted: true } });
check("mute", r.status === 200 && r.data.muted === true);
r = await api("GET", "/conversations", { token: b.token });
check("list muted", r.data.conversations.find((x) => x.conversation_id === dm)?.muted === true);
await sleep(5);
r = await api("POST", `${dmPath}/clear`, { token: b.token, json: {} });
check("clear", r.status === 200 && r.data.cleared_before_at > 0);
r = await api("GET", `${dmPath}/messages`, { token: b.token });
check("history cleared for me", r.data.messages.length === 0);
r = await api("GET", `${dmPath}/messages`, { token: a.token });
check("history intact for other", r.data.messages.length >= 4);
await sleep(5);
r = await api("POST", `${dmPath}/delete-chat`, { token: b.token, json: {} });
check("delete-chat", r.status === 200);
r = await api("GET", "/conversations", { token: b.token });
check("deleted chat hidden", !r.data.conversations.some((x) => x.conversation_id === dm));
await sleep(5);
r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { body: "back again", client_id: `c9-${suffix}` } });
check("new message after delete", r.status === 201);
r = await api("GET", "/conversations", { token: b.token });
check("chat reappears on new message", r.data.conversations.some((x) => x.conversation_id === dm && x.last_body === "back again"));

// Posts
r = await api("POST", "/posts", { token: a.token, json: { kind: "post", caption: "my first post", media_key: mediaKey } });
check("post create", r.status === 201 && r.data.post.author.username === a.username && r.data.post.media_url?.endsWith(mediaKey) && r.data.post.media_type === "text/plain", JSON.stringify(r.data));
const postId = r.data.post.id;
r = await api("POST", "/posts", { token: a.token, json: { kind: "reel", caption: "reel!", media_key: mediaKey, media_type: "video/mp4" } });
check("reel create", r.status === 201);
const aReelId = r.data.post.id;
// Real-looking peer content is what the feed may show; t_* authors
// are excluded server-side from feed/explore/reels/search.
r = await api("POST", "/posts", { token: peer.token, json: { kind: "post", caption: `peer feed ${suffix}`, media_key: mediaKey } });
check("peer feed post create", r.status === 201);
const peerFeedPostId = r.data.post.id;
r = await api("POST", "/posts", { token: peer.token, json: { kind: "reel", caption: "peer reel", media_key: mediaKey, media_type: "video/mp4" } });
check("peer reel create", r.status === 201);
const peerReelId = r.data.post.id;
r = await api("GET", "/posts?kind=post&limit=50", { token: b.token });
check("GET /posts feed (real author in, t_* author out)",
  r.data.posts.some((p) => p.id === peerFeedPostId) &&
  !r.data.posts.some((p) => p.id === postId) &&
  r.data.posts.every((p) => !/^(wsd_|t_|wire_|lk2_)/.test(p.author_username) && !p.author_username.includes("test")),
  JSON.stringify(r.data.posts.map((p) => p.author_username)));
r = await api("GET", `/users/${a.username}/posts`, { token: b.token });
check("user posts", r.data.posts.length >= 2);
r = await api("DELETE", `/posts/${postId}`, { token: b.token });
check("delete other's post = 403", r.status === 403);
r = await api("DELETE", `/posts/${postId}`, { token: a.token });
check("delete own post", r.status === 200);

// Bots: excluded from picker search, DM via Suggested still works,
// offline note, cannot log in
r = await api("GET", "/users/search?q=claude", { token: a.token });
check("bot not in picker search", !r.data.users.some((u) => u.username === "claude" || u.is_bot));
r = await api("POST", "/conversations/dm", { token: a.token, json: { username: "claude" } });
check("bot dm create", r.status === 200 && r.data.user.is_bot === true);
const botDm = `/conversations/${encodeURIComponent(r.data.conversation_id)}`;
r = await api("POST", `${botDm}/messages`, { token: a.token, json: { body: "hi claude", client_id: `bot1-${suffix}` } });
check("bot message offline note, no fake reply", r.status === 201 && r.data.bot_offline?.username === "claude" && typeof r.data.system_note === "string", JSON.stringify(r.data));
r = await api("GET", `${botDm}/messages`, { token: a.token });
check("bot history has only my message", r.data.messages.length === 1 && r.data.messages[0].sender_username === a.username);
r = await api("POST", "/auth/login", { json: { username: "claude", password: "whatever-123" } });
check("bot cannot log in", r.status === 401);
r = await api("GET", "/users/grok", { token: a.token });
check("bot profile", r.data.user.is_bot === true && r.data.user.display_name === "Grok");

// Contacts
r = await api("GET", "/contacts", { token: a.token });
const contactB = r.data.contacts.find((x) => x.username === b.username);
check("contacts", !!contactB && contactB.last_active_at > 0 && contactB.conversation_id === dm && r.data.contacts.some((x) => x.username === "claude"), JSON.stringify(r.data.contacts.map((x) => x.username)));

// Backward compat: login + /me + read
r = await api("POST", "/auth/login", { json: { username: a.username, password: "test-password-1" } });
check("login still works", r.status === 200 && !!r.data.token);
r = await api("POST", `${dmPath}/read`, { token: b.token, json: {} });
check("read", r.status === 200 && r.data.read_at > 0);

// --- Password recovery codes (on c; tokens stay valid across a
// reset, JWTs are stateless, so c keeps working below) ---
{
  // Wrong code and unknown user: same generic 401, no enumeration.
  const wrong = await api("POST", "/auth/reset-password", {
    json: { username: c.username, recovery_code: "AAAA-AAAA-AAAA", new_password: "test-password-2" },
  });
  check("reset wrong code = generic 401", wrong.status === 401 &&
    wrong.data.error.code === "bad_recovery", JSON.stringify(wrong.data));
  const unknown = await api("POST", "/auth/reset-password", {
    json: { username: `t_nope_${suffix}`, recovery_code: "AAAA-AAAA-AAAA", new_password: "test-password-2" },
  });
  check("reset unknown user = same generic 401", unknown.status === 401 &&
    unknown.data.error.code === wrong.data.error.code &&
    unknown.data.error.message === wrong.data.error.message, JSON.stringify(unknown.data));
  // (bad_password checked on the unknown-user bucket so c's
  // 5/min reset budget below is spent only on real attempts)
  r = await api("POST", "/auth/reset-password", {
    json: { username: `t_nope_${suffix}`, recovery_code: c.recovery_code, new_password: "short" },
  });
  check("reset short new_password = 400", r.status === 400 && r.data.error.code === "bad_password");
  // Correct code, typed lowercase without hyphens: resets and
  // returns a fresh code (the used one is consumed).
  r = await api("POST", "/auth/reset-password", {
    json: {
      username: c.username,
      recovery_code: c.recovery_code.replace(/-/g, "").toLowerCase(),
      new_password: "test-password-2",
    },
  });
  check("reset with recovery code", r.status === 200 && r.data.ok === true &&
    RECOVERY_RE.test(r.data.recovery_code ?? "") &&
    r.data.recovery_code !== c.recovery_code, JSON.stringify(r.data));
  const codeAfterReset = r.data.recovery_code;
  r = await api("POST", "/auth/login", { json: { username: c.username, password: "test-password-1" } });
  check("old password fails after reset", r.status === 401);
  r = await api("POST", "/auth/login", { json: { username: c.username, password: "test-password-2" } });
  check("new password works after reset", r.status === 200 && !!r.data.token);
  const cToken2 = r.data.token;
  r = await api("POST", "/auth/reset-password", {
    json: { username: c.username, recovery_code: c.recovery_code, new_password: "test-password-x" },
  });
  check("used recovery code cannot replay", r.status === 401 && r.data.error.code === "bad_recovery");
  // Rotate while logged in; old code dies, new code resets.
  r = await api("POST", "/auth/recovery-code", { json: {} });
  check("recovery-code rotate requires auth", r.status === 401);
  r = await api("POST", "/auth/recovery-code", { token: cToken2, json: {} });
  check("recovery-code rotate", r.status === 200 && r.data.ok === true &&
    RECOVERY_RE.test(r.data.recovery_code ?? "") &&
    r.data.recovery_code !== codeAfterReset, JSON.stringify(r.data));
  const rotatedCode = r.data.recovery_code;
  r = await api("POST", "/auth/reset-password", {
    json: { username: c.username, recovery_code: codeAfterReset, new_password: "test-password-x" },
  });
  check("pre-rotate code invalid after rotate", r.status === 401 && r.data.error.code === "bad_recovery");
  r = await api("POST", "/auth/reset-password", {
    json: { username: c.username, recovery_code: rotatedCode, new_password: "test-password-3" },
  });
  check("reset with rotated code", r.status === 200 &&
    RECOVERY_RE.test(r.data.recovery_code ?? "") &&
    r.data.recovery_code !== rotatedCode, JSON.stringify(r.data));
  r = await api("POST", "/auth/login", { json: { username: c.username, password: "test-password-3" } });
  check("login with second reset password", r.status === 200 && !!r.data.token);
}

// --- v3: reposts, search, nicknames, disappearing, block/report,
// public profiles, large uploads ---
const tokenWord = `zebra${suffix}`;
r = await api("POST", "/posts", { token: a.token, json: { kind: "post", caption: `hello ${tokenWord} world`, media_key: mediaKey } });
check("v3 post create repost fields", r.status === 201 && r.data.post.repost_count === 0 && r.data.post.reposted_by_me === false && r.data.post.author_username === a.username);
const post2 = r.data.post.id;
r = await api("POST", `/posts/${post2}/repost`, { token: b.token, json: {} });
check("repost toggle on", r.status === 200 && r.data.reposted === true && r.data.repost_count === 1 && r.data.post.reposted_by_me === true, JSON.stringify(r.data));
r = await api("GET", "/posts?kind=post&limit=50", { token: b.token });
check("feed excludes t_* post2", !r.data.posts.some((p) => p.id === post2));
r = await api("GET", `/posts/${post2}`, { token: b.token });
check("GET /posts/:id repost_count/by_me", r.status === 200 && r.data.post.repost_count === 1 && r.data.post.reposted_by_me === true && r.data.post.author_display_name === "Alice A" && !!r.data.post.author_avatar_url, JSON.stringify(r.data));
r = await api("GET", "/posts?kind=reel&limit=50", { token: b.token });
check("reels feed kind filter + author (real in, t_* out)",
  r.data.posts.length >= 1 && r.data.posts.every((p) => p.kind === "reel") &&
  r.data.posts.some((p) => p.id === peerReelId) &&
  !r.data.posts.some((p) => p.id === aReelId));
r = await api("GET", `/users/${b.username}`, { token: a.token });
check("profile reposts tab", r.data.reposts?.some((p) => p.id === post2 && p.reposted_at > 0) && r.data.user.repost_count >= 1 && Array.isArray(r.data.posts) && Array.isArray(r.data.reels) && r.data.counts.followers === 0, JSON.stringify(r.data.counts));
r = await api("GET", `/users/${a.username}`);
check("anon profile", r.status === 200 && r.data.user.username === a.username && r.data.posts.some((p) => p.id === post2 && p.reposted_by_me === false) && r.data.reels.length >= 1 && r.data.user.post_count >= 2 && r.data.user.blocked_by_me === false, JSON.stringify(r.data.user));
r = await api("GET", `/users/${a.username}/posts?kind=reel`);
check("anon user reels", r.status === 200 && r.data.posts.every((p) => p.kind === "reel"));
r = await api("GET", "/users/claude");
check("anon bot profile", r.status === 200 && r.data.user.is_bot === true && r.data.user.bio.length > 0 && r.data.counts && Array.isArray(r.data.reposts), JSON.stringify(r.data.user));
r = await api("GET", "/me", { token: b.token });
check("/me counts+tabs", r.data.user.username === b.username && r.data.reposts.some((p) => p.id === post2) && r.data.counts.reposts >= 1);
r = await api("POST", `/posts/${post2}/repost`, { token: b.token, json: {} });
check("repost toggle off", r.data.reposted === false && r.data.repost_count === 0);
r = await api("POST", `/posts/${post2}/repost`, { token: b.token, json: {} });
check("repost toggle back on", r.data.reposted === true && r.data.repost_count === 1);

// Global search: real users/posts in, test throwaways (a is t_*) out,
// bots still discoverable here (only the picker excludes them).
r = await api("POST", "/posts", { token: peer.token, json: { kind: "post", caption: `peer ${tokenWord} post` } });
check("peer post create", r.status === 201, JSON.stringify(r.data));
const peerPostId = r.data.post.id;
r = await api("GET", `/search?q=${tokenWord}`, { token: b.token });
check("search posts by caption (real author in, t_* author out)",
  r.data.posts.some((p) => p.id === peerPostId) && !r.data.posts.some((p) => p.id === post2) && Array.isArray(r.data.users),
  JSON.stringify(r.data).slice(0, 200));
r = await api("GET", `/search?q=${a.username}`, { token: b.token });
check("search excludes t_* user and their posts",
  !r.data.users.some((u) => u.username === a.username) && !r.data.posts.some((p) => p.author_username === a.username));
r = await api("GET", `/search?q=${peer.username}`, { token: b.token });
const searchPeer = r.data.users.find((u) => u.username === peer.username);
check("search real user counts", !!searchPeer && searchPeer.post_count >= 1 && searchPeer.follower_count === 0 && r.data.posts.some((p) => p.author_username === peer.username), JSON.stringify(searchPeer));
r = await api("GET", "/search?q=claude", { token: b.token });
check("bot still discoverable in global search", r.data.users.some((u) => u.username === "claude" && u.is_bot === true));
r = await api("GET", `/users/search?q=${peer.username}`, { token: b.token });
check("/users/search still works + counts", r.data.users[0]?.username === peer.username && r.data.users[0].post_count >= 1);

// Nicknames (private to setter)
let pre = await fetch(BASE + dmPath, { method: "OPTIONS", headers: { Origin: "https://mrtinmlr.github.io", "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "authorization,content-type" } });
check("CORS preflight allows PUT", (pre.headers.get("access-control-allow-methods") ?? "").includes("PUT"), pre.headers.get("access-control-allow-methods"));
r = await api("PUT", `${dmPath}/nickname`, { token: a.token, json: { username: b.username, nickname: "Bee" } });
check("nickname set", r.status === 200 && r.data.nicknames[b.username] === "Bee", JSON.stringify(r.data));
r = await api("GET", dmPath, { token: a.token });
check("nickname in conversation info", r.data.conversation.nicknames[b.username] === "Bee" && r.data.conversation.disappearing_seconds === 0);
r = await api("GET", "/conversations", { token: a.token });
check("nickname in list", r.data.conversations.find((x) => x.conversation_id === dm)?.nicknames[b.username] === "Bee");
r = await api("GET", `${dmPath}/messages`, { token: a.token });
check("nickname in history", r.data.nicknames[b.username] === "Bee" && r.data.conversation.nicknames[b.username] === "Bee");
r = await api("GET", dmPath, { token: b.token });
check("nickname private to setter", Object.keys(r.data.conversation.nicknames).length === 0);
r = await api("PUT", `${dmPath}/nickname`, { token: a.token, json: { username: b.username, nickname: "" } });
check("nickname clear", r.status === 200 && r.data.nickname === null && !(b.username in r.data.nicknames));

// Disappearing messages (1s test value) in a fresh a-c DM
r = await api("POST", "/conversations/dm", { token: a.token, json: { username: c.username } });
const dmAC = `/conversations/${encodeURIComponent(r.data.conversation_id)}`;
r = await api("PUT", `${dmAC}/disappearing`, { token: a.token, json: { seconds: 123 } });
check("disappearing bad seconds = 400", r.status === 400 && r.data.error.code === "bad_seconds");
const ws2 = new WebSocket(`${BASE.replace(/^http/, "ws")}${dmAC}/ws?token=${c.token}`);
const events2 = [];
await new Promise((resolve, reject) => { ws2.onopen = resolve; ws2.onerror = reject; setTimeout(() => reject(new Error("ws2 timeout")), 8000); });
ws2.onmessage = (e) => { try { events2.push(JSON.parse(e.data)); } catch {} };
r = await api("PUT", `${dmAC}/disappearing`, { token: a.token, json: { seconds: 1 } });
check("disappearing set 1s", r.status === 200 && r.data.disappearing_seconds === 1 && r.data.conversation.disappearing_seconds === 1);
await sleep(700);
check("ws disappearing:update", events2.some((e) => e.type === "disappearing:update" && e.disappearing_seconds === 1), JSON.stringify(events2.map((e) => e.type)));
ws2.close();
r = await api("POST", `${dmAC}/messages`, { token: a.token, json: { body: "gone soon", client_id: `d1-${suffix}` } });
check("message expires_at set", r.status === 201 && r.data.message.expires_at > r.data.message.created_at);
const goneId = r.data.message.id;
r = await api("GET", `${dmAC}/messages`, { token: c.token });
check("message visible before expiry", r.data.messages.some((m) => m.id === goneId));
await sleep(1400);
r = await api("GET", `${dmAC}/messages`, { token: c.token });
check("message gone after expiry (history)", !r.data.messages.some((m) => m.id === goneId));
r = await api("GET", "/conversations", { token: c.token });
const dmACRow = r.data.conversations.find((x) => x.other_username === a.username);
check("expired excluded from list", dmACRow && dmACRow.last_body !== "gone soon" && dmACRow.disappearing_seconds === 1, JSON.stringify(dmACRow));
r = await api("PUT", `${dmAC}/disappearing`, { token: c.token, json: { seconds: 86400 } });
check("disappearing any participant", r.status === 200 && r.data.disappearing_seconds === 86400);
r = await api("PUT", `${dmAC}/disappearing`, { token: a.token, json: { seconds: 0 } });
check("disappearing off", r.status === 200 && r.data.disappearing_seconds === 0);
r = await api("PUT", `/conversations/${channel}/disappearing`, { token: b.token, json: { seconds: 3600 } });
check("channel disappearing member = 403", r.status === 403);
r = await api("PUT", `/conversations/${channel}/disappearing`, { token: a.token, json: { seconds: 3600 } });
check("channel disappearing owner ok", r.status === 200);
r = await api("PUT", `/conversations/${channel}/disappearing`, { token: a.token, json: { seconds: 0 } });
check("channel disappearing reset", r.status === 200);

// Block + report: c blocks a
r = await api("POST", `/users/${a.username}/block`, { token: c.token, json: {} });
check("block toggle on", r.status === 200 && r.data.blocked === true);
r = await api("GET", `/users/${a.username}`, { token: c.token });
check("blocked_by_me true for blocker", r.data.user.blocked_by_me === true);
r = await api("GET", `/users/${c.username}`, { token: a.token });
check("blocked_by_me false for blocked", r.data.user.blocked_by_me === false);
r = await api("POST", "/conversations/dm", { token: a.token, json: { username: c.username } });
check("blocked user DM create = 403", r.status === 403 && r.data.error.code === "blocked", JSON.stringify(r.data));
r = await api("POST", `${dmAC}/messages`, { token: a.token, json: { body: "hello?", client_id: `blk1-${suffix}` } });
check("blocked user send = 403", r.status === 403 && r.data.error.code === "blocked");
r = await api("POST", `/users/${a.username}/report`, { token: c.token, json: { reason: "spam test" } });
check("report stored", r.status === 200 && r.data.ok === true && !!r.data.report_id);
r = await api("POST", `/users/${a.username}/block`, { token: c.token, json: {} });
check("block toggle off", r.data.blocked === false);
r = await api("POST", `${dmAC}/messages`, { token: a.token, json: { body: "unblocked hello", client_id: `blk2-${suffix}` } });
check("send works after unblock", r.status === 201);

// Large uploads: >4MB and ~9MB, byte-verified
for (const mb of [4.5, 9]) {
  const size = Math.floor(mb * 1024 * 1024);
  const bytes = Buffer.alloc(size);
  for (let i = 0; i < size; i += 997) bytes[i] = (i / 997) % 251;
  bytes[size - 1] = 0xab;
  const t0 = Date.now();
  r = await api("POST", "/media", { token: a.token, raw: bytes, headers: { "Content-Type": "image/jpeg", "X-Filename": "big.jpg" } });
  check(`large upload ${mb}MB`, r.status === 201 && r.data.size === size, `${r.status} ${JSON.stringify(r.data).slice(0, 160)}`);
  const got = Buffer.from(await (await fetch(r.data.url)).arrayBuffer());
  check(`large upload ${mb}MB byte-verify`, got.length === size && got.equals(bytes), `got ${got.length}`);
  console.log(`   (${mb}MB upload+download ${Date.now() - t0}ms)`);
}
// Multipart upload also accepted
{
  const form = new FormData();
  form.append("file", new Blob([Buffer.from("multipart-bytes")], { type: "image/png" }), "m.png");
  const res = await fetch(BASE + "/media", { method: "POST", headers: { Authorization: `Bearer ${a.token}`, Origin: "https://mrtinmlr.github.io" }, body: form });
  const data = await res.json();
  check("multipart media upload", res.status === 201 && data.content_type === "image/png" && data.name === "m.png", JSON.stringify(data));
  const got = await (await fetch(data.url)).text();
  check("multipart bytes", got === "multipart-bytes");
}
// Error responses are JSON with CORS
r = await api("POST", "/media", { token: a.token, raw: Buffer.alloc(0), headers: { "Content-Type": "image/jpeg" } });
check("empty upload JSON error + CORS", r.status === 400 && r.data.error.code === "empty_upload" && r.headers.get("access-control-allow-origin") === "https://mrtinmlr.github.io");


// --- v4: E2E key directory, encrypted DM text, post share,
// voice, saved GIFs ---
r = await api("GET", "/health");
check("health api_version 4", r.data.api_version === 4, JSON.stringify(r.data));
r = await api("GET", `/users/${c.username}/public-key`, { token: a.token });
check("public-key null before publish", r.status === 200 && r.data.username === c.username && r.data.public_key === null, JSON.stringify(r.data));
r = await api("GET", `/users/${b.username}/public-key`);
check("public-key requires auth", r.status === 401);
r = await api("PUT", "/me/public-key", { token: a.token, json: { public_key: { kty: "RSA", crv: "P-256", x: "abc", y: "def" } } });
check("bad JWK rejected", r.status === 400 && r.data.error.code === "bad_public_key");
r = await api("GET", "/users/no_such_user_xyz/public-key", { token: a.token });
check("public-key unknown user 404", r.status === 404);

// Real ECDH P-256 keypairs, exactly as a client would generate.
const subtle = crypto.subtle;
const genKey = () => subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey", "deriveBits"]);
const aKeys = await genKey();
const bKeys = await genKey();
const aJwk = await subtle.exportKey("jwk", aKeys.publicKey);
const bJwk = await subtle.exportKey("jwk", bKeys.publicKey);
r = await api("PUT", "/me/public-key", { token: a.token, json: { public_key: aJwk } });
check("PUT a public-key", r.status === 200 && r.data.public_key.x === aJwk.x && r.data.public_key.kty === "EC" && r.data.public_key.crv === "P-256", JSON.stringify(r.data));
r = await api("PUT", "/me/public-key", { token: b.token, json: { public_key: bJwk } });
check("PUT b public-key", r.status === 200 && r.data.public_key.y === bJwk.y);
r = await api("GET", `/users/${b.username}/public-key`, { token: a.token });
check("GET b public-key as a", r.data.public_key.x === bJwk.x && r.data.public_key.y === bJwk.y);
r = await api("GET", "/conversations", { token: a.token });
check("list other_public_key", r.data.conversations.find((x) => x.conversation_id === dm)?.other_public_key?.x === bJwk.x);
r = await api("GET", "/contacts", { token: a.token });
check("contacts public_key", r.data.contacts.find((x) => x.username === b.username)?.public_key?.x === bJwk.x);
r = await api("PUT", "/me/public-key", { token: c.token, json: { public_key: aJwk } });
check("PUT c public-key", r.status === 200);
r = await api("PUT", "/me/public-key", { token: c.token, json: { public_key: null } });
check("clear public-key", r.status === 200 && r.data.public_key === null);
r = await api("GET", `/users/${c.username}/public-key`, { token: a.token });
check("cleared public-key reads null", r.data.public_key === null);

// Derive the shared AES-GCM key from the *published* JWKs, encrypt,
// and send ciphertext only. The server must never see plaintext.
const deriveAes = async (priv, jwk) => subtle.deriveKey(
  { name: "ECDH", public: await subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, true, []) },
  priv, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
const aAes = await deriveAes(aKeys.privateKey, bJwk);
const bAes = await deriveAes(bKeys.privateKey, aJwk);
const secret = `topsecret-${suffix}-do-not-leak`;
const ivBytes = crypto.getRandomValues(new Uint8Array(12));
const cipherBytes = new Uint8Array(await subtle.encrypt(
  { name: "AES-GCM", iv: ivBytes }, aAes, new TextEncoder().encode(secret)));
const b64 = (bytes) => Buffer.from(bytes).toString("base64");
const ciphertext = b64(cipherBytes);
const ivB64 = b64(ivBytes);
check("ciphertext is not plaintext", ciphertext !== secret && !ciphertext.includes(secret));

const ws3 = new WebSocket(`${BASE.replace(/^http/, "ws")}${dmPath}/ws?token=${b.token}`);
const events3 = [];
await new Promise((resolve, reject) => { ws3.onopen = resolve; ws3.onerror = reject; setTimeout(() => reject(new Error("ws3 timeout")), 8000); });
ws3.onmessage = (e) => { try { events3.push(JSON.parse(e.data)); } catch {} };

r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { body: ciphertext, enc: 1, iv: ivB64, client_id: `enc1-${suffix}` } });
check("send encrypted", r.status === 201 && r.data.message.enc === 1 && r.data.message.iv === ivB64 && r.data.message.body === ciphertext && r.data.message.kind === "text", JSON.stringify(r.data).slice(0, 200));
const encId = r.data.message.id;
await sleep(700);
const wsEnc = events3.find((e) => e.type === "message:new" && e.message.id === encId);
check("ws encrypted payload", !!wsEnc && wsEnc.message.enc === 1 && wsEnc.message.iv === ivB64 && wsEnc.message.body === ciphertext, JSON.stringify(events3.map((e) => e.type)));
r = await api("GET", `${dmPath}/messages`, { token: b.token });
const histEnc = r.data.messages.find((m) => m.id === encId);
check("history stores ciphertext not plaintext", histEnc?.body === ciphertext && histEnc.enc === 1 && histEnc.iv === ivB64 && !JSON.stringify(r.data).includes(secret));
const plainBytes = await subtle.decrypt(
  { name: "AES-GCM", iv: Buffer.from(histEnc.iv, "base64") }, bAes,
  Buffer.from(histEnc.body, "base64"));
check("recipient decrypts with published key", new TextDecoder().decode(plainBytes) === secret);
r = await api("GET", "/conversations", { token: b.token });
const encRow = r.data.conversations.find((x) => x.conversation_id === dm);
check("list preview hides ciphertext", encRow?.last_body === "Encrypted message" && encRow.last_enc === 1 && encRow.last_kind === "text" && !JSON.stringify(encRow).includes(ciphertext) && !JSON.stringify(encRow).includes(secret), JSON.stringify(encRow).slice(0, 200));
r = await api("GET", "/contacts", { token: b.token });
const encContact = r.data.contacts.find((x) => x.username === a.username);
check("contacts preview hides ciphertext", encContact?.last_body === "Encrypted message" && encContact.last_enc === 1, JSON.stringify(encContact).slice(0, 200));
r = await api("POST", `${dmPath}/pin`, { token: b.token, json: { message_id: encId } });
check("pin preview hides ciphertext", r.status === 200 && r.data.pinned_message.body === "Encrypted message" && r.data.pinned_message.enc === 1);
r = await api("GET", "/conversations", { token: b.token });
check("list pinned preview hides ciphertext", r.data.conversations.find((x) => x.conversation_id === dm)?.pinned_message?.body === "Encrypted message");
r = await api("POST", `${dmPath}/pin`, { token: b.token, json: { message_id: null } });
check("unpin encrypted", r.status === 200 && r.data.pinned_message === null);
r = await api("POST", `${dmPath}/messages`, { token: b.token, json: { body: "got it", reply_to_id: encId, client_id: `encr-${suffix}` } });
check("reply preview hides ciphertext + carries enc/iv/ciphertext", r.status === 201 && r.data.message.reply_to?.body === "Encrypted message" && r.data.message.reply_to.enc === 1 && r.data.message.reply_to.iv === ivB64 && r.data.message.reply_to.ciphertext === ciphertext, JSON.stringify(r.data.message?.reply_to));
r = await api("GET", `/search?q=${encodeURIComponent(secret)}`, { token: b.token });
check("search cannot find plaintext", !r.text.includes(secret) && !r.text.includes(ciphertext));
r = await api("GET", `/search?q=${encodeURIComponent(ciphertext.slice(0, 24))}`, { token: b.token });
check("search cannot match ciphertext", !r.text.includes(ciphertext) && r.data.posts.length === 0);
r = await api("PATCH", `${dmPath}/messages/${encId}`, { token: a.token, json: { body: "edit" } });
check("encrypted not editable", r.status === 400 && r.data.error.code === "not_editable");
r = await api("POST", `${dmPath}/messages/${encId}/forward`, { token: a.token, json: { to_conversation_id: group } });
check("encrypted not forwardable", r.status === 400 && r.data.error.code === "encrypted_not_forwardable");
r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { body: ciphertext, enc: 1, client_id: `enc2-${suffix}` } });
check("encrypted without iv rejected", r.status === 400 && r.data.error.code === "bad_iv");
r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { body: "not base64!!", enc: 1, iv: ivB64, client_id: `enc3-${suffix}` } });
check("encrypted non-base64 rejected", r.status === 400 && r.data.error.code === "bad_body");

// Post share (post, then reel for the preview wording)
r = await api("POST", `${dmPath}/messages`, { token: b.token, json: { kind: "post_share", post_id: post2, client_id: `ps1-${suffix}` } });
check("post_share send + summary", r.status === 201 && r.data.message.kind === "post_share" && r.data.message.post_id === post2 &&
  r.data.message.post?.id === post2 && r.data.message.post.kind === "post" &&
  r.data.message.post.caption.includes(tokenWord) && r.data.message.post.media_url?.endsWith(mediaKey) &&
  r.data.message.post.author_username === a.username && !!r.data.message.post.author_avatar_url &&
  r.data.message.post.author.username === a.username, JSON.stringify(r.data.message?.post));
const shareId = r.data.message.id;
await sleep(700);
const wsShare = events3.find((e) => e.type === "message:new" && e.message.id === shareId);
check("ws post_share payload", !!wsShare && wsShare.message.post_id === post2 && wsShare.message.post?.id === post2);
ws3.close();
r = await api("GET", `${dmPath}/messages`, { token: a.token });
const histShare = r.data.messages.find((m) => m.id === shareId);
check("history post_share summary", histShare?.post?.id === post2 && histShare.post.author_username === a.username);
r = await api("GET", "/conversations", { token: a.token });
const shareRow = r.data.conversations.find((x) => x.conversation_id === dm);
check("list preview shared post", shareRow?.last_body === "Shared a post" && shareRow.last_kind === "post_share" && shareRow.last_post_id === post2, JSON.stringify(shareRow).slice(0, 200));
r = await api("POST", "/posts", { token: a.token, json: { kind: "reel", caption: "share me", media_key: mediaKey, media_type: "video/mp4" } });
const reelId = r.data.post.id;
r = await api("POST", `${dmPath}/messages`, { token: b.token, json: { kind: "post_share", post_id: reelId, client_id: `ps2-${suffix}` } });
check("reel_share send", r.status === 201 && r.data.message.post?.kind === "reel");
r = await api("GET", "/conversations", { token: a.token });
check("list preview shared reel", r.data.conversations.find((x) => x.conversation_id === dm)?.last_body === "Shared a reel");
r = await api("POST", `${dmPath}/messages`, { token: b.token, json: { kind: "post_share", post_id: "no-such-post", client_id: `ps3-${suffix}` } });
check("post_share unknown post 404", r.status === 404 && r.data.error.code === "post_not_found");
r = await api("POST", `${dmPath}/messages`, { token: b.token, json: { kind: "post_share", client_id: `ps4-${suffix}` } });
check("post_share without post_id 400", r.status === 400 && r.data.error.code === "bad_post_id");

// Voice note: upload audio, then kind=voice with duration_ms
r = await api("POST", "/media", { token: a.token, raw: Buffer.from("fake-opus-audio-bytes"), headers: { "Content-Type": "audio/webm", "X-Filename": "voice.webm" } });
check("voice media upload", r.status === 201 && r.data.key, JSON.stringify(r.data));
const voiceKey = r.data.key;
r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { kind: "voice", media_key: voiceKey, media_mime: "audio/webm", media_size: 21, duration_ms: 2345, client_id: `v1-${suffix}` } });
check("voice send", r.status === 201 && r.data.message.kind === "voice" && r.data.message.duration_ms === 2345 && r.data.message.media_url?.endsWith(voiceKey), JSON.stringify(r.data.message).slice(0, 200));
const voiceId = r.data.message.id;
r = await api("GET", `${dmPath}/messages`, { token: b.token });
const histVoice = r.data.messages.find((m) => m.id === voiceId);
check("history voice fields", histVoice?.kind === "voice" && histVoice.duration_ms === 2345 && histVoice.media_url?.endsWith(voiceKey));
r = await api("GET", "/conversations", { token: b.token });
const voiceRow = r.data.conversations.find((x) => x.conversation_id === dm);
check("list preview voice", voiceRow?.last_body === "Voice message" && voiceRow.last_kind === "voice" && voiceRow.last_duration_ms === 2345, JSON.stringify(voiceRow).slice(0, 200));
r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { kind: "voice", media_key: voiceKey, client_id: `v2-${suffix}` } });
check("voice without duration 400", r.status === 400 && r.data.error.code === "bad_duration");
r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { kind: "voice", duration_ms: 1000, client_id: `v3-${suffix}` } });
check("voice without media 400", r.status === 400 && r.data.error.code === "media_required");
r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { kind: "voice", media_key: voiceKey, media_mime: "image/png", duration_ms: 1000, client_id: `v4-${suffix}` } });
check("voice non-audio mime 400", r.status === 400 && r.data.error.code === "bad_media_mime");

// Saved GIFs (per user)
const gifUrl = `https://media.example.com/gifs/${suffix}.gif`;
r = await api("GET", "/me/gifs", { token: a.token });
check("gifs empty", r.status === 200 && Array.isArray(r.data.gifs) && r.data.gifs.length === 0);
r = await api("POST", "/me/gifs", { token: a.token, json: { url: gifUrl } });
check("gif save 201", r.status === 201 && r.data.gif.url === gifUrl && r.data.gif.created_at > 0, JSON.stringify(r.data));
r = await api("POST", "/me/gifs", { token: a.token, json: { url: gifUrl } });
check("gif save duplicate idempotent", r.status === 200 && r.data.gif.url === gifUrl);
r = await api("GET", "/me/gifs", { token: a.token });
check("gifs list", r.data.gifs.length === 1 && r.data.gifs[0].url === gifUrl);
r = await api("GET", "/me/gifs", { token: b.token });
check("gifs are per-user", r.data.gifs.length === 0);
r = await api("POST", "/me/gifs", { token: a.token, json: { url: "http://media.example.com/x.gif" } });
check("gif http rejected", r.status === 400 && r.data.error.code === "bad_gif_url");
r = await api("POST", "/me/gifs", { token: a.token, json: { url: "not a url" } });
check("gif garbage rejected", r.status === 400 && r.data.error.code === "bad_gif_url");
r = await api("DELETE", "/me/gifs", { token: a.token, json: { url: gifUrl } });
check("gif delete", r.status === 200 && r.data.deleted === true && r.data.url === gifUrl);
r = await api("GET", "/me/gifs", { token: a.token });
check("gifs empty after delete", r.data.gifs.length === 0);
r = await api("DELETE", "/me/gifs", { token: a.token, json: { url: gifUrl } });
check("gif delete again deleted=false", r.status === 200 && r.data.deleted === false);
r = await api("POST", "/me/gifs", { token: a.token, json: { url: gifUrl } });
check("gif re-save", r.status === 201);
r = await api("DELETE", `/me/gifs?url=${encodeURIComponent(gifUrl)}`, { token: a.token });
check("gif delete via query", r.status === 200 && r.data.deleted === true);
// v4.1 frontend contract: gif kind + dixlen-gif: refs, duration alias
r = await api("POST", "/me/gifs", { token: a.token, json: { url: "dixlen-gif:party" } });
check("saved built-in gif dixlen-gif:", r.status === 201 && r.data.gif.url === "dixlen-gif:party", JSON.stringify(r.data));
r = await api("GET", "/me/gifs", { token: a.token });
check("saved built-in gif listed", r.data.gifs.some((g) => g.url === "dixlen-gif:party"));
r = await api("POST", "/me/gifs", { token: a.token, json: { url: "dixlen-gif:bad id!" } });
check("saved gif bad dixlen-gif id rejected", r.status === 400 && r.data.error.code === "bad_gif_url");
r = await api("DELETE", "/me/gifs", { token: a.token, json: { url: "dixlen-gif:party" } });
check("saved built-in gif deleted", r.status === 200 && r.data.deleted === true);
r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { kind: "gif", media_url: "dixlen-gif:party", client_id: `gif1-${suffix}` } });
check("gif message dixlen-gif:", r.status === 201 && r.data.message.kind === "gif" && r.data.message.media_url === "dixlen-gif:party", JSON.stringify(r.data.message).slice(0, 200));
const gifMsgId = r.data.message.id;
r = await api("GET", `${dmPath}/messages`, { token: b.token });
check("history gif message", r.data.messages.find((m) => m.id === gifMsgId)?.media_url === "dixlen-gif:party");
r = await api("GET", "/conversations", { token: b.token });
const gifRow = r.data.conversations.find((x) => x.conversation_id === dm);
check("list preview gif + last_enc present", gifRow?.last_body === "GIF" && gifRow.last_kind === "gif" && gifRow.last_enc === 0, JSON.stringify(gifRow).slice(0, 200));
r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { kind: "gif", media_url: "https://media.example.com/x.gif", client_id: `gif2-${suffix}` } });
check("gif message https media_url", r.status === 201 && r.data.message.media_url === "https://media.example.com/x.gif");
r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { kind: "gif", media_url: "javascript:alert(1)", client_id: `gif3-${suffix}` } });
check("gif message bad media_url rejected", r.status === 400 && r.data.error.code === "bad_gif_url");
r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { kind: "gif", client_id: `gif4-${suffix}` } });
check("gif message without media rejected", r.status === 400 && r.data.error.code === "media_required");
r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { kind: "voice", media_key: voiceKey, media_mime: "audio/webm", duration: 3456, client_id: `v5-${suffix}` } });
check("voice duration alias (ms)", r.status === 201 && r.data.message.duration_ms === 3456 && r.data.message.duration === 3456 && r.data.message.duration_seconds === 3.456, JSON.stringify(r.data.message).slice(0, 200));
r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { kind: "voice", media_key: voiceKey, duration: 2.5, client_id: `v6-${suffix}` } });
check("voice fractional duration = seconds", r.status === 201 && r.data.message.duration_ms === 2500 && r.data.message.duration === 2500);
console.log(`   (v4 enc message ${encId} ciphertext ${ciphertext.slice(0, 24)}... iv ${ivB64})`);

// --- Stories (24h), single-post fetch, conversation avatar ---
r = await api("POST", "/posts", { token: peer.token, json: { kind: "story", caption: `peer story ${tokenWord}`, media_key: mediaKey } });
check("story create", r.status === 201 && r.data.post.kind === "story", JSON.stringify(r.data));
const peerStoryId = r.data.post.id;
r = await api("POST", "/posts", { token: a.token, json: { kind: "story", caption: `a story ${tokenWord}`, media_key: mediaKey } });
check("t_* story create", r.status === 201);
const aStoryId = r.data.post.id;
r = await api("GET", "/posts?limit=50", { token: b.token });
check("default feed excludes stories",
  r.data.posts.every((p) => p.kind !== "story") &&
  !r.data.posts.some((p) => p.id === peerStoryId || p.id === aStoryId) &&
  r.data.posts.some((p) => p.id === peerPostId));
r = await api("GET", "/posts?kind=story&limit=50", { token: b.token });
check("story tray: fresh real stories only, t_* out",
  r.data.posts.every((p) => p.kind === "story" && p.created_at > Date.now() - 24 * 60 * 60 * 1000) &&
  r.data.posts.some((p) => p.id === peerStoryId) &&
  !r.data.posts.some((p) => p.id === aStoryId),
  JSON.stringify(r.data.posts.map((p) => p.author_username)));
r = await api("GET", `/users/${peer.username}/posts`);
check("profile posts exclude stories", r.status === 200 &&
  r.data.posts.every((p) => p.kind !== "story") &&
  !r.data.posts.some((p) => p.id === peerStoryId) &&
  r.data.posts.some((p) => p.id === peerPostId));
r = await api("GET", `/users/${peer.username}/posts?kind=story`);
check("profile kind=story returns live stories", r.status === 200 &&
  r.data.posts.every((p) => p.kind === "story") &&
  r.data.posts.some((p) => p.id === peerStoryId));
r = await api("GET", `/users/${peer.username}`);
check("profile payload stories tab + count", r.data.stories?.some((p) => p.id === peerStoryId) && r.data.counts.stories >= 1, JSON.stringify(r.data.counts));
r = await api("GET", `/search?q=${tokenWord}`, { token: b.token });
check("search excludes stories", !r.data.posts.some((p) => p.id === peerStoryId || p.id === aStoryId || p.kind === "story"));
r = await api("GET", `/posts/${peerStoryId}`);
check("GET /posts/:id anon story", r.status === 200 && r.data.post.kind === "story" && r.data.post.author_username === peer.username);
r = await api("GET", `/posts/${peerPostId}`);
check("GET /posts/:id anon post", r.status === 200 && r.data.post.id === peerPostId && r.data.post.reposted_by_me === false);
r = await api("GET", "/posts/no-such-post-id");
check("GET /posts/:id missing 404", r.status === 404 && r.data.error.code === "not_found");

// Group/channel avatar: owner sets, member cannot, DM rejected.
const avatarForm = () => {
  const form = new FormData();
  form.append("file", new Blob([png], { type: "image/png" }), "group.png");
  return form;
};
r = await api("PATCH", `/conversations/${group}/avatar`, { token: a.token, raw: avatarForm() });
check("group avatar owner PATCH", r.status === 200 && r.data.avatar_url?.includes("/media/avatars/conversations/") && r.data.conversation.avatar_url === r.data.avatar_url, JSON.stringify(r.data));
const groupAvatarUrl = r.data.avatar_url;
const groupAvatarKey = r.data.avatar_key;
mediaRes = await fetch(groupAvatarUrl);
check("group avatar GET bytes", mediaRes.status === 200 && mediaRes.headers.get("content-type") === "image/png");
r = await api("GET", "/conversations", { token: b.token });
const groupAvatarRow = r.data.conversations.find((x) => x.conversation_id === group);
check("group avatar in list", groupAvatarRow?.avatar_url === groupAvatarUrl && groupAvatarRow.avatar_key === groupAvatarKey, JSON.stringify(groupAvatarRow).slice(0, 200));
r = await api("GET", `/conversations/${group}`, { token: b.token });
check("group avatar in meta", r.data.conversation.avatar_url === groupAvatarUrl && r.data.conversation.avatar_key === groupAvatarKey);
r = await api("GET", `/conversations/${group}/participants`, { token: b.token });
check("group avatar in participants payload", r.data.avatar_url === groupAvatarUrl && r.data.conversation.avatar_url === groupAvatarUrl);
r = await api("GET", `/conversations/${group}/messages`, { token: b.token });
check("group avatar in thread payload", r.data.conversation.avatar_url === groupAvatarUrl);
r = await api("PATCH", `/conversations/${group}/avatar`, { token: b.token, raw: avatarForm() });
check("group avatar member = 403", r.status === 403, JSON.stringify(r.data));
r = await api("PATCH", `${dmPath}/avatar`, { token: a.token, raw: avatarForm() });
check("DM avatar rejected 400", r.status === 400 && r.data.error.code === "dm_no_avatar", JSON.stringify(r.data));
r = await api("PATCH", `/conversations/${channel}/avatar`, { token: a.token, raw: avatarForm() });
check("channel avatar owner PATCH", r.status === 200 && !!r.data.avatar_url, JSON.stringify(r.data));
r = await api("PATCH", `/conversations/${channel}/avatar`, { token: b.token, raw: avatarForm() });
check("channel avatar member = 403", r.status === 403);

// --- Security hardening: headers, upload types, WS tickets,
// rate limits (rate-limit checks last: they exhaust this IP's
// register bucket for the rest of the minute) ---
{
  const health = await fetch(BASE + "/health", { headers: { Origin: "https://mrtinmlr.github.io" } });
  check("security headers on API JSON",
    health.headers.get("x-content-type-options") === "nosniff" &&
    health.headers.get("referrer-policy") === "no-referrer" &&
    health.headers.get("x-frame-options") === "DENY" &&
    (health.headers.get("content-security-policy") ?? "").includes("frame-ancestors 'none'") &&
    health.headers.get("cache-control") === "no-store",
    JSON.stringify([...health.headers.entries()].filter(([k]) => k.startsWith("x-") || k.includes("security") || k.includes("referrer"))));
  const mediaHead = await fetch(avatarUrl);
  check("security headers on media",
    mediaHead.headers.get("x-content-type-options") === "nosniff" &&
    (mediaHead.headers.get("content-security-policy") ?? "").includes("sandbox") &&
    mediaHead.headers.get("x-frame-options") === "DENY");
  r = await api("POST", "/media", { token: a.token, raw: Buffer.from("<script>alert(1)</script>"), headers: { "Content-Type": "text/html", "X-Filename": "x.html" } });
  check("html upload blocked", r.status === 400 && r.data.error.code === "bad_type", JSON.stringify(r.data));
  r = await api("POST", "/media", { token: a.token, raw: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), headers: { "Content-Type": "image/svg+xml", "X-Filename": "x.svg" } });
  check("svg upload allowed", r.status === 201, JSON.stringify(r.data));
  const svgRes = await fetch(r.data.url);
  check("svg served sandboxed",
    svgRes.headers.get("content-type") === "image/svg+xml" &&
    (svgRes.headers.get("content-security-policy") ?? "").includes("sandbox") &&
    svgRes.headers.get("x-content-type-options") === "nosniff");
  r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { kind: "image", media_url: "javascript:alert(1)", client_id: `sec1-${suffix}` } });
  check("javascript: media_url rejected", r.status === 400 && r.data.error.code === "bad_media_url", JSON.stringify(r.data));
  r = await api("POST", `${dmPath}/messages`, { token: a.token, json: { kind: "file", media_key: "../etc/passwd", client_id: `sec2-${suffix}` } });
  check("traversal media_key rejected", r.status === 400 && r.data.error.code === "bad_media_key", JSON.stringify(r.data));
}

// WS tickets: mint -> connect once -> reuse/wrong-room rejected.
const wsConnect = (pathAndQuery) => new Promise((resolve) => {
  const sock = new WebSocket(BASE.replace(/^http/, "ws") + pathAndQuery);
  const timer = setTimeout(() => { try { sock.close(); } catch {} resolve(false); }, 8000);
  sock.onopen = () => { clearTimeout(timer); sock.close(); resolve(true); };
  sock.onerror = () => { clearTimeout(timer); resolve(false); };
});
r = await api("POST", `${dmPath}/ws-ticket`, { token: c.token, json: {} });
check("ws-ticket non-participant 403", r.status === 403, JSON.stringify(r.data));
r = await api("POST", `${dmPath}/ws-ticket`, { json: {} });
check("ws-ticket requires auth", r.status === 401);
r = await api("POST", `${dmPath}/ws-ticket`, { token: b.token, json: {} });
check("ws-ticket mint", r.status === 201 && typeof r.data.ticket === "string" &&
  r.data.ticket.length >= 40 && r.data.expires_in === 60 && r.data.expires_at > Date.now(),
  JSON.stringify(r.data).slice(0, 120));
const ticket1 = r.data.ticket;
check("ws ticket wrong conversation rejected",
  !(await wsConnect(`/conversations/${group}/ws?ticket=${encodeURIComponent(ticket1)}`)));
check("ws ticket connect", await wsConnect(`${dmPath}/ws?ticket=${encodeURIComponent(ticket1)}`));
check("ws ticket reuse rejected (single-use)",
  !(await wsConnect(`${dmPath}/ws?ticket=${encodeURIComponent(ticket1)}`)));
check("ws garbage ticket rejected",
  !(await wsConnect(`${dmPath}/ws?ticket=not-a-real-ticket`)));
check("ws legacy ?token= still works",
  await wsConnect(`${dmPath}/ws?token=${b.token}`));

// Rate limit: login 10/min per IP+username (fresh username).
{
  let saw429 = null;
  let unauthorized = 0;
  for (let i = 0; i < 25 && !saw429; i++) {
    const attempt = await api("POST", "/auth/login", {
      json: { username: `rl_${suffix}`, password: "wrong-password-1" }, noRetry: true,
    });
    if (attempt.status === 429) saw429 = attempt;
    else if (attempt.status === 401) unauthorized++;
    else check("login rate-limit attempt status", false, `${attempt.status} ${JSON.stringify(attempt.data)}`);
  }
  check("login rate limited 429", !!saw429 && unauthorized >= 10 && unauthorized <= 20,
    `401s=${unauthorized}`);
  check("login 429 shape + headers + CORS",
    saw429.data.error.code === "rate_limited" &&
    Number(saw429.headers.get("retry-after")) >= 1 &&
    saw429.headers.get("x-ratelimit-limit") === "10" &&
    saw429.headers.get("x-ratelimit-remaining") === "0" &&
    saw429.headers.get("access-control-allow-origin") === "https://mrtinmlr.github.io",
    JSON.stringify(saw429.data));
}

// Rate limit: messages 60/min per user (peer has sent none yet).
{
  const dmPeer = await api("POST", "/conversations/dm", { token: peer.token, json: { username: b.username } });
  const peerPath = `/conversations/${encodeURIComponent(dmPeer.data.conversation_id)}`;
  let sent = 0;
  let saw429 = null;
  for (let batch = 0; batch < 14 && !saw429; batch++) {
    const results = await Promise.all(Array.from({ length: 10 }, (_, j) => {
      const i = batch * 10 + j;
      return api("POST", `${peerPath}/messages`, {
        token: peer.token, noRetry: true,
        json: { body: `rate limit probe ${i}`, client_id: `rl-${suffix}-${i}` },
      });
    }));
    for (const res of results) {
      if (res.status === 201) sent++;
      else if (res.status === 429) saw429 = res;
      else check("message rate-limit attempt status", false, `${res.status} ${JSON.stringify(res.data)}`);
    }
  }
  check("messages rate limited 429 after 60/min", !!saw429 && sent >= 60 && sent <= 120,
    `sent=${sent}`);
  check("message 429 headers",
    saw429.data.error.code === "rate_limited" &&
    saw429.headers.get("x-ratelimit-limit") === "60" &&
    Number(saw429.headers.get("retry-after")) >= 1);
}

// --- Notifications (migration 0011): like/follow/repost/DM
// message, dedupe + retract, throttle, mute, mark-read authz ---
{
  const notifsOf = async (user) => {
    const res = await api("GET", "/notifications?limit=100", { token: user.token });
    check(`notifications list ${user.username}`, res.status === 200 && Array.isArray(res.data.notifications), JSON.stringify(res.data).slice(0, 200));
    return res.data;
  };
  const unreadOf = (data, type, actor, postId) => data.notifications.filter(
    (n) => !n.is_read && n.type === type &&
      (!actor || n.actor_username === actor) &&
      (!postId || n.post_id === postId),
  );

  r = await api("GET", "/notifications");
  check("notifications require auth", r.status === 401);
  r = await api("POST", "/notifications/read", { json: { all: true } });
  check("notifications read requires auth", r.status === 401);

  // Start from a clean slate for a and b (also proves mark-all).
  for (const user of [a, b]) {
    r = await api("POST", "/notifications/read", { token: user.token, json: { all: true } });
    check(`notifications mark-all ${user.username}`, r.status === 200 && r.data.ok === true && r.data.unread_count === 0, JSON.stringify(r.data));
  }

  // Like: b likes a's post2 -> one unread like with actor + post.
  r = await api("POST", `/posts/${post2}/like`, { token: b.token, json: {} });
  check("like toggle on", r.status === 200 && r.data.liked === true && r.data.like_count >= 1, JSON.stringify(r.data));
  let data = await notifsOf(a);
  let likes = unreadOf(data, "like", b.username, post2);
  check("like notification", likes.length === 1 && data.unread_count >= 1 &&
    likes[0].actor.username === b.username && "avatar_url" in likes[0].actor &&
    likes[0].post?.id === post2 && likes[0].post?.media_url?.includes("/media/") &&
    likes[0].created_at > 0,
    JSON.stringify(likes));
  const likeNotifId = likes[0].id;

  // Unlike retracts the unread row; re-like creates exactly one.
  r = await api("POST", `/posts/${post2}/like`, { token: b.token, json: {} });
  check("like toggle off", r.data.liked === false);
  data = await notifsOf(a);
  check("unlike retracts unread like notification",
    unreadOf(data, "like", b.username, post2).length === 0);
  await api("POST", `/posts/${post2}/like`, { token: b.token, json: {} });
  data = await notifsOf(a);
  likes = unreadOf(data, "like", b.username, post2);
  check("re-like one unread like notification (dedupe)", likes.length === 1);

  // Self-like never notifies.
  const unreadBeforeSelf = data.unread_count;
  await api("POST", `/posts/${post2}/like`, { token: a.token, json: {} });
  data = await notifsOf(a);
  check("self-like no notification", data.unread_count === unreadBeforeSelf &&
    unreadOf(data, "like", a.username).length === 0);
  await api("POST", `/posts/${post2}/like`, { token: a.token, json: {} }); // unlike own

  // Follow: c follows a; unfollow retracts; re-follow notifies.
  r = await api("POST", `/users/${a.username}/follow`, { token: c.token, json: {} });
  check("follow toggle on", r.status === 200 && r.data.following === true, JSON.stringify(r.data));
  data = await notifsOf(a);
  check("follow notification", unreadOf(data, "follow", c.username).length === 1);
  await api("POST", `/users/${a.username}/follow`, { token: c.token, json: {} });
  data = await notifsOf(a);
  check("unfollow retracts unread follow notification",
    unreadOf(data, "follow", c.username).length === 0);
  await api("POST", `/users/${a.username}/follow`, { token: c.token, json: {} });
  data = await notifsOf(a);
  check("re-follow notification", unreadOf(data, "follow", c.username).length === 1);

  // Repost: b currently reposts post2; off then on -> notification.
  await api("POST", `/posts/${post2}/repost`, { token: b.token, json: {} });
  await api("POST", `/posts/${post2}/repost`, { token: b.token, json: {} });
  data = await notifsOf(a);
  check("repost notification", unreadOf(data, "repost", b.username, post2).length === 1);

  // DM message throttle: two messages from c, one unread row;
  // reading the conversation clears it.
  await api("POST", `${dmAC}/messages`, { token: c.token, json: { body: "notif one", client_id: `ntf1-${suffix}` } });
  await api("POST", `${dmAC}/messages`, { token: c.token, json: { body: "notif two", client_id: `ntf2-${suffix}` } });
  data = await notifsOf(a);
  const dmNotifs = data.notifications.filter(
    (n) => !n.is_read && n.type === "message" && n.actor_username === c.username,
  );
  check("DM message notification throttled to one unread", dmNotifs.length === 1 && !!dmNotifs[0].conversation_id,
    JSON.stringify(dmNotifs));
  r = await api("POST", `${dmAC}/read`, { token: a.token, json: {} });
  check("conversation read", r.status === 200);
  data = await notifsOf(a);
  check("conversation read clears message notification",
    data.notifications.filter((n) => !n.is_read && n.type === "message" && n.actor_username === c.username).length === 0);

  // Muted DM: no message notification; unmuted: one, throttled.
  await api("POST", "/notifications/read", { token: b.token, json: { all: true } });
  await api("POST", `${dmPath}/mute`, { token: b.token, json: { muted: true } });
  await api("POST", `${dmPath}/messages`, { token: a.token, json: { body: "muted hello", client_id: `ntf3-${suffix}` } });
  data = await notifsOf(b);
  check("muted DM creates no message notification", data.unread_count === 0, JSON.stringify(data.notifications.slice(0, 3)));
  await api("POST", `${dmPath}/mute`, { token: b.token, json: { muted: false } });
  await api("POST", `${dmPath}/messages`, { token: a.token, json: { body: "unmuted hello", client_id: `ntf4-${suffix}` } });
  await api("POST", `${dmPath}/messages`, { token: a.token, json: { body: "unmuted again", client_id: `ntf5-${suffix}` } });
  data = await notifsOf(b);
  check("unmuted DM one throttled message notification",
    data.unread_count === 1 && data.notifications[0].type === "message" &&
    data.notifications[0].actor_username === a.username,
    JSON.stringify(data.notifications.slice(0, 3)));

  // Group message: no message notification (DM-only minimum).
  await api("POST", "/notifications/read", { token: b.token, json: { all: true } });
  await api("POST", `/conversations/${group}/messages`, { token: a.token, json: { body: "group hello", client_id: `ntf6-${suffix}` } });
  data = await notifsOf(b);
  check("group message creates no notification", data.unread_count === 0);

  // Mark-read authz: c cannot mark a's notification read.
  data = await notifsOf(a);
  const aUnread = data.notifications.find((n) => !n.is_read);
  check("a still has unread notifications", !!aUnread && data.unread_count >= 1);
  r = await api("POST", "/notifications/read", { token: c.token, json: { ids: [aUnread.id] } });
  check("mark other's notification updates nothing", r.status === 200 && r.data.updated === 0, JSON.stringify(r.data));
  const aCountBefore = data.unread_count;
  data = await notifsOf(a);
  check("other's mark-read left mine unread", data.unread_count === aCountBefore);

  // Single mark-read by ids, then unread-count + /me agree.
  r = await api("POST", "/notifications/read", { token: a.token, json: { ids: [aUnread.id] } });
  check("mark one read by ids", r.status === 200 && r.data.updated === 1 &&
    r.data.unread_count === aCountBefore - 1, JSON.stringify(r.data));
  r = await api("GET", "/notifications/unread-count", { token: a.token });
  check("unread-count endpoint", r.status === 200 && r.data.unread_count === aCountBefore - 1);
  r = await api("GET", "/me", { token: a.token });
  check("/me notifications_unread_count", r.data.notifications_unread_count === aCountBefore - 1,
    JSON.stringify(r.data.notifications_unread_count));

  // Legacy aliases: /:id/read and /read-all.
  data = await notifsOf(a);
  const nextUnread = data.notifications.find((n) => !n.is_read);
  if (nextUnread) {
    r = await api("POST", `/notifications/${nextUnread.id}/read`, { token: a.token, json: {} });
    check("alias /notifications/:id/read", r.status === 200 && r.data.updated === 1);
  }
  r = await api("POST", "/notifications/read-all", { token: a.token, json: {} });
  check("alias /notifications/read-all", r.status === 200 && r.data.unread_count === 0);
  void likeNotifId;

  // Comments (migration 0015): b + c comment on a's post2, a is
  // notified per comment (never for their own), counts ride on the
  // post, own/post-author delete works, third party cannot, and
  // deleting a comment retracts its notification. Caption edit is
  // author-only. Everything created here is deleted again.
  r = await api("GET", `/posts/${post2}/comments`);
  check("comments require auth", r.status === 401);
  r = await api("POST", `/posts/${post2}/comments`, { token: b.token, json: { body: "live-check comment b" } });
  check("comment create", r.status === 201 && r.data.comment.body === "live-check comment b" &&
    r.data.comment.author.username === b.username && r.data.comment_count >= 1, JSON.stringify(r.data));
  const bCommentId = r.data.comment.id;
  const countAfterB = r.data.comment_count;
  r = await api("POST", `/posts/${post2}/comments`, { token: c.token, json: { body: "live-check comment c" } });
  const cCommentId = r.data.comment.id;
  check("second comment count", r.status === 201 && r.data.comment_count === countAfterB + 1);
  r = await api("GET", `/posts/${post2}/comments`, { token: a.token });
  check("comment list", r.status === 200 && r.data.comment_count === countAfterB + 1 &&
    r.data.comments.some((x) => x.id === bCommentId) &&
    r.data.comments.some((x) => x.id === cCommentId), JSON.stringify(r.data).slice(0, 300));
  r = await api("GET", `/posts/${post2}`, { token: a.token });
  check("post comment_count", r.data.post.comment_count === countAfterB + 1, JSON.stringify(r.data.post.comment_count));
  data = await notifsOf(a);
  const commentNotifs = data.notifications.filter(
    (n) => n.type === "comment" && n.post_id === post2 && !n.is_read);
  check("comment notifications", commentNotifs.length === 2 &&
    commentNotifs.every((n) => n.comment_id && n.comment?.body), JSON.stringify(commentNotifs));
  r = await api("DELETE", `/posts/${post2}/comments/${bCommentId}`, { token: c.token });
  check("third-party comment delete 403", r.status === 403);
  r = await api("DELETE", `/posts/${post2}/comments/${bCommentId}`, { token: b.token });
  check("own comment delete", r.status === 200 && r.data.comment_count === countAfterB);
  r = await api("DELETE", `/posts/${post2}/comments/${cCommentId}`, { token: a.token });
  check("post-author comment delete", r.status === 200 && r.data.comment_count === countAfterB - 1);
  data = await notifsOf(a);
  check("comment delete retracts notification",
    !data.notifications.some((n) => n.type === "comment" && n.post_id === post2));
  r = await api("PATCH", `/posts/${post2}`, { token: b.token, json: { caption: "hijack" } });
  check("caption edit non-author 403", r.status === 403);
  r = await api("GET", `/posts/${post2}`, { token: a.token });
  const captionBefore = r.data.post.caption;
  r = await api("PATCH", `/posts/${post2}`, { token: a.token, json: { caption: "live-check edited caption" } });
  check("caption edit", r.status === 200 && r.data.post.caption === "live-check edited caption", JSON.stringify(r.data));
  await api("PATCH", `/posts/${post2}`, { token: a.token, json: { caption: captionBefore } });

  // Post deletion removes its notifications.
  r = await api("POST", "/posts", { token: a.token, json: { kind: "post", caption: `notif cleanup ${suffix}` } });
  const doomedPost = r.data.post.id;
  await api("POST", `/posts/${doomedPost}/like`, { token: b.token, json: {} });
  data = await notifsOf(a);
  check("like notification before post delete",
    unreadOf(data, "like", b.username, doomedPost).length === 1);
  r = await api("DELETE", `/posts/${doomedPost}`, { token: a.token });
  check("delete liked post", r.status === 200);
  data = await notifsOf(a);
  check("post delete removes its notifications",
    !data.notifications.some((n) => n.post_id === doomedPost));
}

// --- Idempotent posts, authoritative counters, post reactions,
// notification prefs (migration 0017) ---
{
  const notifsOf2 = async (user) => {
    const res = await api("GET", "/notifications?limit=100", { token: user.token });
    check(`notifications list (0017) ${user.username}`,
      res.status === 200 && Array.isArray(res.data.notifications));
    return res.data;
  };

  // Double-submit with the same client_id = one post. First 201,
  // replay 200 with the same id; a different author may reuse the
  // same client_id; a malformed one is a 400.
  const clientId = `lc-post-${suffix}-1`;
  r = await api("POST", "/posts", {
    token: a.token,
    json: { kind: "post", caption: `idempotent ${suffix}`, client_id: clientId },
  });
  check("idempotent post create 201", r.status === 201 &&
    r.data.deduplicated === false && r.data.post.client_id === clientId &&
    r.data.post.like_count === 0 && r.data.post.comment_count === 0 &&
    Array.isArray(r.data.post.reactions) && r.data.post.my_reaction === null,
    JSON.stringify(r.data));
  const idemPost = r.data.post.id;
  r = await api("POST", "/posts", {
    token: a.token,
    json: { kind: "post", caption: `idempotent ${suffix}`, client_id: clientId },
  });
  check("idempotent post replay 200 same id", r.status === 200 &&
    r.data.deduplicated === true && r.data.post.id === idemPost,
    JSON.stringify(r.data));
  r = await api("GET", `/users/${a.username}/posts?limit=100`, { token: a.token });
  check("double-submit created exactly one post",
    r.data.posts.filter((p) => p.id === idemPost).length === 1 &&
    r.data.posts.filter((p) => p.client_id === clientId).length === 1,
    JSON.stringify(r.data.posts.map((p) => p.client_id)));
  r = await api("POST", "/posts", {
    token: b.token,
    json: { kind: "post", caption: `same client id, other author ${suffix}`, client_id: clientId },
  });
  check("same client_id other author creates own post",
    r.status === 201 && r.data.post.id !== idemPost, JSON.stringify(r.data));
  r = await api("POST", "/posts", {
    token: a.token, json: { kind: "post", caption: "bad client id", client_id: "x" },
  });
  check("malformed client_id 400", r.status === 400 &&
    r.data.error.code === "bad_client_id", JSON.stringify(r.data));

  // Like counters are authoritative and agree everywhere.
  r = await api("POST", `/posts/${idemPost}/like`, { token: b.token, json: {} });
  check("like count 1", r.status === 200 && r.data.liked === true &&
    r.data.like_count === 1, JSON.stringify(r.data));
  r = await api("GET", `/posts/${idemPost}`, { token: b.token });
  check("liked_by_me true for liker", r.data.post.liked_by_me === true &&
    r.data.post.like_count === 1, JSON.stringify(r.data.post));
  r = await api("GET", `/posts/${idemPost}`, { token: a.token });
  check("liked_by_me false for author", r.data.post.liked_by_me === false &&
    r.data.post.like_count === 1, JSON.stringify(r.data.post));
  r = await api("POST", `/posts/${idemPost}/like`, { token: c.token, json: {} });
  check("like count 2", r.data.liked === true && r.data.like_count === 2);
  r = await api("POST", `/posts/${idemPost}/like`, { token: b.token, json: {} });
  check("unlike count back to 1", r.data.liked === false && r.data.like_count === 1);
  r = await api("GET", `/posts/${idemPost}`, { token: b.token });
  check("post like_count agrees after unlike",
    r.data.post.like_count === 1 && r.data.post.liked_by_me === false);

  // Comment counters on create/delete + on the post itself.
  r = await api("POST", `/posts/${idemPost}/comments`, {
    token: b.token, json: { body: "counter comment" },
  });
  check("comment create count 1", r.status === 201 &&
    r.data.comment_count === 1 && !!r.data.comment.id, JSON.stringify(r.data));
  const counterCommentId = r.data.comment.id;
  r = await api("GET", `/posts/${idemPost}`, { token: a.token });
  check("post comment_count 1", r.data.post.comment_count === 1 &&
    r.data.post.comments_count === 1, JSON.stringify(r.data.post));
  r = await api("DELETE", `/posts/${idemPost}/comments/${counterCommentId}`,
    { token: b.token });
  check("comment delete count 0", r.status === 200 && r.data.comment_count === 0);
  r = await api("GET", `/posts/${idemPost}`, { token: a.token });
  check("post comment_count back to 0", r.data.post.comment_count === 0);

  // Reactions: set, idempotent re-set, change, second user,
  // remove, invalid values, summary + my_reaction on the post.
  await api("POST", "/notifications/read", { token: a.token, json: { all: true } });
  r = await api("POST", `/posts/${idemPost}/reaction`, {
    token: b.token, json: { reaction: "love" },
  });
  check("reaction set love", r.status === 200 &&
    r.data.my_reaction === "love" && r.data.reaction_count === 1 &&
    r.data.reactions.length === 1 &&
    r.data.reactions[0].reaction === "love" && r.data.reactions[0].count === 1 &&
    r.data.post.my_reaction === "love", JSON.stringify(r.data));
  r = await api("POST", `/posts/${idemPost}/reaction`, {
    token: b.token, json: { reaction: "love" },
  });
  check("reaction re-set is idempotent (no toggle-off)",
    r.data.my_reaction === "love" && r.data.reaction_count === 1);
  r = await api("POST", `/posts/${idemPost}/reaction`, {
    token: b.token, json: { reaction: "haha" },
  });
  check("reaction change love->haha", r.data.my_reaction === "haha" &&
    r.data.reactions.length === 1 &&
    r.data.reactions[0].reaction === "haha" && r.data.reaction_count === 1,
    JSON.stringify(r.data));
  r = await api("POST", `/posts/${idemPost}/reaction`, {
    token: c.token, json: { reaction: "wow" },
  });
  check("second user reaction", r.data.my_reaction === "wow" &&
    r.data.reaction_count === 2 && r.data.reactions.length === 2,
    JSON.stringify(r.data));
  r = await api("GET", `/posts/${idemPost}`, { token: b.token });
  check("post reactions summary + my_reaction",
    r.data.post.my_reaction === "haha" && r.data.post.reaction_count === 2 &&
    r.data.post.reactions.some((x) => x.reaction === "wow" && x.count === 1),
    JSON.stringify(r.data.post.reactions));
  r = await api("GET", `/posts/${idemPost}`, { token: a.token });
  check("author my_reaction null, summary visible",
    r.data.post.my_reaction === null && r.data.post.reaction_count === 2);
  let data = await notifsOf2(a);
  const reactionNotifs = data.notifications.filter(
    (n) => !n.is_read && n.type === "reaction" && n.post_id === idemPost);
  check("reaction notifications (deduped per actor, latest reaction)",
    reactionNotifs.length === 2 &&
    reactionNotifs.some((n) => n.actor_username === b.username && n.reaction === "haha") &&
    reactionNotifs.some((n) => n.actor_username === c.username && n.reaction === "wow"),
    JSON.stringify(reactionNotifs));
  r = await api("POST", `/posts/${idemPost}/reaction`, {
    token: b.token, json: { reaction: null },
  });
  check("reaction remove", r.status === 200 && r.data.my_reaction === null &&
    r.data.reaction_count === 1 &&
    r.data.reactions.length === 1 && r.data.reactions[0].reaction === "wow",
    JSON.stringify(r.data));
  data = await notifsOf2(a);
  check("reaction remove retracts unread notification",
    !data.notifications.some((n) => !n.is_read && n.type === "reaction" &&
      n.actor_username === b.username && n.post_id === idemPost));
  r = await api("POST", `/posts/${idemPost}/reaction`, {
    token: b.token, json: { reaction: "like" },
  });
  check("reaction 'like' rejected (like is separate)", r.status === 400 &&
    r.data.error.code === "bad_reaction", JSON.stringify(r.data));
  r = await api("POST", `/posts/${idemPost}/reaction`, {
    token: b.token, json: { reaction: "banana" },
  });
  check("unknown reaction 400", r.status === 400);
  r = await api("POST", `/posts/${idemPost}/reaction`, {
    token: b.token, json: {},
  });
  check("missing reaction field 400", r.status === 400);

  // Notification prefs: defaults on, PATCH persists, creation
  // respects them for likes/comments/follows/messages, and
  // turning them back on resumes notifications.
  r = await api("GET", "/me/notification-prefs", { token: a.token });
  check("notification prefs default all on", r.status === 200 &&
    r.data.prefs.likes === true && r.data.prefs.comments === true &&
    r.data.prefs.follows === true && r.data.prefs.messages === true,
    JSON.stringify(r.data));
  r = await api("PATCH", "/me/notification-prefs", {
    token: a.token, json: { likes: "yes" },
  });
  check("notification prefs non-boolean 400", r.status === 400);
  r = await api("PATCH", "/me/notification-prefs", {
    token: a.token,
    json: { likes: false, comments: false, follows: false, messages: false },
  });
  check("notification prefs patch off", r.status === 200 &&
    r.data.prefs.likes === false && r.data.prefs.messages === false,
    JSON.stringify(r.data));
  r = await api("GET", "/me/notification-prefs", { token: a.token });
  check("notification prefs persisted", r.data.prefs.likes === false &&
    r.data.prefs.comments === false && r.data.prefs.follows === false &&
    r.data.prefs.messages === false, JSON.stringify(r.data));
  r = await api("GET", "/me", { token: a.token });
  check("/me carries notification_prefs",
    r.data.notification_prefs?.likes === false,
    JSON.stringify(r.data.notification_prefs));

  await api("POST", "/notifications/read", { token: a.token, json: { all: true } });
  r = await api("POST", "/posts", {
    token: a.token, json: { kind: "post", caption: `prefs target ${suffix}` },
  });
  const prefsPost = r.data.post.id;
  await api("POST", `/posts/${prefsPost}/like`, { token: b.token, json: {} });
  await api("POST", `/posts/${prefsPost}/reaction`, {
    token: b.token, json: { reaction: "love" },
  });
  await api("POST", `/posts/${prefsPost}/comments`, {
    token: b.token, json: { body: "prefs comment" },
  });
  await api("POST", `/users/${a.username}/follow`, { token: b.token, json: {} });
  await api("POST", `${dmAC}/messages`, {
    token: c.token, json: { body: "prefs dm", client_id: `prefs-${suffix}` },
  });
  data = await notifsOf2(a);
  check("prefs off: no like/reaction/comment/follow/message notifications",
    data.unread_count === 0, JSON.stringify(data.notifications.slice(0, 3)));

  r = await api("PATCH", "/me/notification-prefs", {
    token: a.token,
    json: { prefs: { likes: true, comments: true, follows: true, messages: true } },
  });
  check("notification prefs patch back on (nested)", r.status === 200 &&
    r.data.prefs.likes === true && r.data.prefs.messages === true);
  await api("POST", `/users/${a.username}/follow`, { token: b.token, json: {} });
  await api("POST", `/users/${a.username}/follow`, { token: b.token, json: {} });
  data = await notifsOf2(a);
  check("prefs back on: follow notification resumes",
    data.notifications.some((n) => !n.is_read && n.type === "follow" &&
      n.actor_username === b.username),
    JSON.stringify(data.notifications.slice(0, 3)));
}

// Rate limit: register 5/min per IP. LAST: exhausts this IP's
// register bucket until the window rolls.
{
  let saw429 = null;
  let created = 0;
  for (let i = 0; i < 12 && !saw429; i++) {
    const attempt = await api("POST", "/auth/register", {
      json: { username: `t_rl${i}_${suffix}`, password: "test-password-1" }, noRetry: true,
    });
    if (attempt.status === 429) saw429 = attempt;
    else if (attempt.status === 201) created++;
    else check("register rate-limit attempt status", false, `${attempt.status} ${JSON.stringify(attempt.data)}`);
  }
  check("register rate limited 429", !!saw429 && created <= 10, `created=${created}`);
  check("register 429 headers",
    saw429.data.error.code === "rate_limited" &&
    saw429.headers.get("x-ratelimit-limit") === "5" &&
    Number(saw429.headers.get("retry-after")) >= 1 &&
    saw429.headers.get("access-control-allow-origin") === "https://mrtinmlr.github.io");
}

} // end main

// Finally-style cleanup: delete every post this run created, even
// when a check above threw, so production keeps no live-check junk.
// Posts already deleted mid-run read 404 and count as cleaned.
let mainError = null;
try {
  await main();
} catch (err) {
  mainError = err;
}
let cleanupFailures = 0;
for (const { id, token } of [...createdPosts].reverse()) {
  try {
    const res = await api("DELETE", `/posts/${id}`, { token });
    if (res.status !== 200 && res.status !== 404) cleanupFailures++;
  } catch {
    cleanupFailures++;
  }
}
console.log(`cleanup: ${createdPosts.length - cleanupFailures}/${createdPosts.length} created posts deleted`);
if (!mainError && createdPosts.length > 0) {
  const probe = await api("GET", `/posts/${createdPosts[createdPosts.length - 1].id}`);
  check("cleanup verified (created post gone)", probe.status === 404, `${probe.status}`);
}
if (mainError) throw mainError;
if (cleanupFailures > 0) throw new Error(`cleanup failed for ${cleanupFailures} post(s)`);
console.log(`\nALL ${passed} CHECKS PASSED against ${BASE} (users t_*_${suffix})`);
