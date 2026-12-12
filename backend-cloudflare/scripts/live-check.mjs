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
// Real-looking peer: t_* throwaways are excluded from picker/search,
// so positive search checks run against this account.
const peerReg = await api("POST", "/auth/register", {
  json: { username: `peer${suffix}`, password: "test-password-1", display_name: "Peer Person" },
});
check("register peer", peerReg.status === 201, JSON.stringify(peerReg.data));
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
r = await api("GET", "/posts?kind=post&limit=50", { token: b.token });
check("GET /posts feed", r.data.posts.some((p) => p.id === postId && p.author.avatar_url === avatarUrl));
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

// --- v3: reposts, search, nicknames, disappearing, block/report,
// public profiles, large uploads ---
const tokenWord = `zebra${suffix}`;
r = await api("POST", "/posts", { token: a.token, json: { kind: "post", caption: `hello ${tokenWord} world`, media_key: mediaKey } });
check("v3 post create repost fields", r.status === 201 && r.data.post.repost_count === 0 && r.data.post.reposted_by_me === false && r.data.post.author_username === a.username);
const post2 = r.data.post.id;
r = await api("POST", `/posts/${post2}/repost`, { token: b.token, json: {} });
check("repost toggle on", r.status === 200 && r.data.reposted === true && r.data.repost_count === 1 && r.data.post.reposted_by_me === true, JSON.stringify(r.data));
r = await api("GET", "/posts?kind=post&limit=50", { token: b.token });
const feedPost2 = r.data.posts.find((p) => p.id === post2);
check("feed repost_count/by_me", feedPost2?.repost_count === 1 && feedPost2.reposted_by_me === true && feedPost2.author_display_name === "Alice A" && !!feedPost2.author_avatar_url);
r = await api("GET", "/posts?kind=reel&limit=50", { token: b.token });
check("reels feed kind filter + author", r.data.posts.length >= 1 && r.data.posts.every((p) => p.kind === "reel") && r.data.posts.some((p) => p.author_username === a.username));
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

console.log(`\nALL ${passed} CHECKS PASSED against ${BASE} (users t_*_${suffix})`);
