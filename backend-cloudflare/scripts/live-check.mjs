// End-to-end check against a running Dixlen API (local wrangler dev
// or production). Usage: node scripts/live-check.mjs [baseUrl]
// Registers fresh throwaway users and exercises the v2 surface.
const BASE = (process.argv[2] ?? "https://dixlen-api.dixlen.workers.dev").replace(/\/$/, "");
const suffix = Math.random().toString(36).slice(2, 8);
let passed = 0;
function check(name, cond, extra = "") {
  if (!cond) throw new Error(`FAIL ${name} ${extra}`);
  passed++;
  console.log(`ok ${name}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, { token, json, raw, headers } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : raw,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* binary */ }
  return { status: res.status, data, text, headers: res.headers };
}

async function register(name) {
  const username = `t_${name}_${suffix}`;
  const r = await api("POST", "/auth/register", {
    json: { username, password: "test-password-1", display_name: `Test ${name}` },
  });
  check(`register ${name}`, r.status === 201, JSON.stringify(r.data));
  return { username, token: r.data.token, id: r.data.user.id };
}

const a = await register("a");
const b = await register("b");
const c = await register("c");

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
r = await api("GET", `/users/search?q=${a.username}`, { token: b.token });
check("search has avatar/display_name", r.data.users[0]?.avatar_url === avatarUrl && r.data.users[0]?.display_name === "Alice A");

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
check("group create", r.status === 201 && r.data.conversation.kind === "group" && r.data.conversation.member_count === 2, JSON.stringify(r.data));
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
check("channel create", r.status === 201 && r.data.conversation.kind === "channel");
const channel = r.data.conversation_id;
r = await api("POST", `/conversations/${channel}/messages`, { token: b.token, json: { body: "member post", client_id: `ch1-${suffix}` } });
check("channel member post = 403", r.status === 403 && r.data.error.code === "channel_read_only", JSON.stringify(r.data));
r = await api("POST", `/conversations/${channel}/messages`, { token: a.token, json: { body: "owner post", client_id: `ch2-${suffix}` } });
check("channel owner post = 201", r.status === 201);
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
r = await api("GET", "/posts?kind=post&limit=50", { token: b.token });
check("GET /posts feed", r.data.posts.some((p) => p.id === postId && p.author.avatar_url === avatarUrl));
r = await api("GET", `/users/${a.username}/posts`, { token: b.token });
check("user posts", r.data.posts.length >= 2);
r = await api("DELETE", `/posts/${postId}`, { token: b.token });
check("delete other's post = 403", r.status === 403);
r = await api("DELETE", `/posts/${postId}`, { token: a.token });
check("delete own post", r.status === 200);

// Bots: search, DM, offline note, cannot log in
r = await api("GET", "/users/search?q=claude", { token: a.token });
check("bot in search", r.data.users.some((u) => u.username === "claude" && u.is_bot === true));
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

console.log(`\nALL ${passed} CHECKS PASSED against ${BASE} (users t_*_${suffix})`);
