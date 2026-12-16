// End-to-end encryption for real DMs (client side).
//
// Scheme: one ECDH P-256 device keypair per account on this device,
// stored in IndexedDB. Keys created before 2026-12-13 are
// non-extractable (page scripts can derive with them but never read
// their bytes) and therefore CANNOT be backed up or moved. Keys
// created from 2026-12-13 on are extractable so the owner can make
// an encrypted key backup (exportKeyBackup below); that is a real
// tradeoff -- any script running on this origin could export the
// private key -- accepted so a lost device no longer means lost
// message history. The public JWK is
// uploaded with PUT /me/public-key; the peer's is fetched from
// GET /users/:username/public-key.
//
// Per-DM key: ECDH deriveBits -> HKDF-SHA256 (salt = conversation
// id, info = "dixlen-dm-v1") -> AES-GCM-256. Message text/captions
// are encrypted with a fresh 96-bit IV; the wire form is
// { body: base64(ciphertext), enc: 1, iv: base64(iv) }.
//
// Honest limits (also stated in the chat profile UI):
// - One key per device/account, no multi-device sync. An encrypted
//   key backup exists (Settings): restore it on a new device to
//   keep decrypting. Without a backup (or with a pre-2026-12-13
//   non-extractable key, which cannot be backed up), a new device
//   creates a new key and old encrypted messages show "Can't
//   decrypt on this device".
// - Only message text/captions are encrypted. Media bytes, sticker
//   ids, GIF urls, post ids and voice durations go through the
//   existing server-readable paths.
// - Groups/channels are not E2E (no group key protocol yet).
// - If the peer has no key yet (old cached version), the caller
//   sends plaintext and the UI says so; once both keys exist every
//   new DM text is encrypted.

import {
  getPeerPublicKey,
  isReauthRequired,
  putPublicKey,
  type ReauthFields,
} from "./real-api";

export type PublicJwk = JsonWebKey & { x: string; y: string };

const DB_NAME = "dixlen-e2e";
const STORE = "device-keys";

interface StoredKey {
  privateKey: CryptoKey;
  publicJwk: PublicJwk;
}

function idb<T>(run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains(STORE)) {
        open.result.createObjectStore(STORE);
      }
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, "readwrite");
      const req = run(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    };
  });
}

const keyCache = new Map<string, Promise<StoredKey>>();

/** This device's keypair for the account, created on first use. */
export function deviceKey(username: string): Promise<StoredKey> {
  const name = username.trim().toLowerCase();
  let pending = keyCache.get(name);
  if (!pending) {
    pending = (async () => {
      // Serialize across tabs: two tabs generating at once used to
      // create two different keys, last IDB write + last upload won,
      // and messages encrypted to the losing key became unreadable.
      const run = async (): Promise<StoredKey> => {
      // A failed read must NOT fall through to generating a fresh
      // key: that would overwrite the real device key in IDB and
      // orphan every message encrypted to it.
      const existing = await idb<StoredKey | undefined>((s) => s.get(name));
      if (existing?.privateKey && existing.publicJwk?.x) return existing;
      if (existing) {
        throw new Error("Stored message key is incomplete on this device.");
      }
      // extractable=true (2026-12-13): new keys must be exportable
      // or the encrypted key backup below is impossible. Existing
      // non-extractable keys are untouched and keep working here;
      // they just cannot be backed up (exportKeyBackup says so).
      const pair = await crypto.subtle.generateKey(
        { name: "ECDH", namedCurve: "P-256" },
        true,
        ["deriveBits"],
      );
      const jwk = (await crypto.subtle.exportKey(
        "jwk",
        pair.publicKey,
      )) as PublicJwk;
      const stored: StoredKey = {
        privateKey: pair.privateKey,
        publicJwk: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y },
      };
      await idb((s) => s.put(stored, name));
      const verify = await idb<StoredKey | undefined>((s) => s.get(name));
      if (verify?.publicJwk?.x !== stored.publicJwk.x) {
        // Another tab won the race; use the persisted key so this
        // tab never encrypts to a key that is not stored here.
        if (verify?.privateKey && verify.publicJwk?.x) return verify;
        throw new Error("Message key could not be stored on this device.");
      }
      return stored;
      };
      const locks = (navigator as Navigator & { locks?: LockManager }).locks;
      return locks
        ? locks.request(`dixlen-e2e-key-${name}`, run)
        : run();
    })();
    // A rejected attempt must not poison the session cache.
    pending.catch(() => {
      if (keyCache.get(name) === pending) keyCache.delete(name);
    });
    keyCache.set(name, pending);
  }
  return pending;
}

const uploadedFor = new Set<string>();

export type OwnKeyState =
  | { status: "ok"; publicJwk: PublicJwk }
  | { status: "mismatch"; publicJwk: PublicJwk; serverJwk: PublicJwk }
  // Server has no key yet and publishing one needs the account
  // password (+ TOTP): the UI prompts, then replacePublicKey().
  | { status: "reauth"; publicJwk: PublicJwk }
  | { status: "error"; publicJwk: PublicJwk | null };

const sameJwk = (a?: { x?: string; y?: string } | null, b?: { x?: string; y?: string } | null) =>
  Boolean(a?.x && b?.x && a.x === b.x && a.y === b.y);

/**
 * Publish this device's public key ONLY when the server has none
 * (or already has this exact key). The old behaviour uploaded
 * unconditionally on every chat open, so opening Dixlen on any
 * other browser/device silently replaced the registered key:
 * peers then encrypted to that other device and every message
 * showed "Can't decrypt on this device" here. A differing server
 * key is now reported as a mismatch and never overwritten
 * silently; replacePublicKey() is the explicit user action.
 */
export async function ensurePublicKeyUploaded(
  username: string,
): Promise<OwnKeyState> {
  let publicJwk: PublicJwk;
  try {
    publicJwk = (await deviceKey(username)).publicJwk;
  } catch {
    return { status: "error", publicJwk: null };
  }
  const name = username.trim().toLowerCase();
  if (uploadedFor.has(name)) return { status: "ok", publicJwk };
  try {
    const serverJwk = await getPeerPublicKey(username);
    if (serverJwk?.x && !sameJwk(serverJwk, publicJwk)) {
      return {
        status: "mismatch",
        publicJwk,
        serverJwk: { kty: "EC", crv: "P-256", x: serverJwk.x, y: serverJwk.y },
      };
    }
    if (!serverJwk?.x) {
      try {
        await putPublicKey(publicJwk);
      } catch (err) {
        if (isReauthRequired(err)) return { status: "reauth", publicJwk };
        throw err;
      }
    }
    uploadedFor.add(name);
    return { status: "ok", publicJwk };
  } catch {
    return { status: "error", publicJwk };
  }
}

/**
 * Explicitly make THIS device the registered E2E device. The
 * caller prompts for the account password (+ TOTP when enabled)
 * and passes the fields; without them the backend answers 401
 * reauth_required. Guests are exempt and pass {}.
 */
export async function replacePublicKey(
  username: string,
  reauth: ReauthFields = {},
): Promise<PublicJwk> {
  const { publicJwk } = await deviceKey(username);
  await putPublicKey(publicJwk, reauth);
  uploadedFor.add(username.trim().toLowerCase());
  return publicJwk;
}

export interface DmKey {
  key: CryptoKey;
  myJwk: PublicJwk;
  peerJwk: PublicJwk;
  safetyNumber: string;
  /** True when the peer key differs from the last one seen here. */
  peerKeyChanged: boolean;
  /**
   * True when the server holds a DIFFERENT public key for this
   * account (registered on another device/browser). Incoming
   * messages are encrypted to that key and cannot be read here,
   * and sending with this device's key would be unreadable for
   * the peer -- the UI must ask the user to restore the key
   * backup or explicitly make this the registered device.
   */
  ownKeyMismatch: boolean;
  /** Server has no key for this account yet; publishing needs reauth. */
  ownKeyReauthNeeded: boolean;
}

function peerKeyStoreKey(peerUsername: string): string {
  return `dixlen-peer-key-${peerUsername.trim().toLowerCase()}`;
}

/**
 * Explicitly accept the peer's current key after a change: records
 * its fingerprint so sending unblocks. Until this is called,
 * dmKeyFor keeps reporting peerKeyChanged.
 */
export function acceptPeerKey(peerUsername: string, peerJwk: PublicJwk): void {
  try {
    window.localStorage.setItem(
      peerKeyStoreKey(peerUsername),
      `${peerJwk.x}.${peerJwk.y}`,
    );
  } catch {
    /* device-local bookkeeping only */
  }
}

/**
 * Derive the DM key with a peer, or null when the peer has no key
 * yet (or the backend does not serve keys yet). Callers treat null
 * as "plaintext, labelled" — never as silent encryption.
 */
export async function dmKeyFor(
  myUsername: string,
  peerUsername: string,
  conversationId: string,
): Promise<DmKey | null> {
  const own = await ensurePublicKeyUploaded(myUsername);
  if (!own.publicJwk) return null;
  const myJwk = own.publicJwk;
  let peerJwk: PublicJwk | null = null;
  if (peerUsername.trim().toLowerCase() === myUsername.trim().toLowerCase()) {
    // Saved Messages: always derive with THIS device's key, never
    // the server-registered one, so saved text stays readable here
    // even when another device is the registered E2E device.
    peerJwk = myJwk;
  } else {
    try {
      peerJwk = await getPeerPublicKey(peerUsername);
    } catch {
      return null;
    }
  }
  if (!peerJwk?.x || !peerJwk?.y) return null;
  try {
    const { privateKey } = await deviceKey(myUsername);
    const peerKey = await crypto.subtle.importKey(
      "jwk",
      { kty: "EC", crv: "P-256", x: peerJwk.x, y: peerJwk.y },
      { name: "ECDH", namedCurve: "P-256" },
      false,
      [],
    );
    const shared = await crypto.subtle.deriveBits(
      { name: "ECDH", public: peerKey },
      privateKey,
      256,
    );
    const hkdfKey = await crypto.subtle.importKey("raw", shared, "HKDF", false, [
      "deriveKey",
    ]);
    const key = await crypto.subtle.deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: new TextEncoder().encode(conversationId),
        info: new TextEncoder().encode("dixlen-dm-v1"),
      },
      hkdfKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    const peerFingerprint = `${peerJwk.x}.${peerJwk.y}`;
    const storeKey = peerKeyStoreKey(peerUsername);
    let peerKeyChanged = false;
    try {
      const seen = window.localStorage.getItem(storeKey);
      peerKeyChanged = Boolean(seen && seen !== peerFingerprint);
      // A changed key is NOT recorded until the user explicitly
      // accepts it (acceptPeerKey): until then every resolve keeps
      // reporting the change and sending stays blocked. Only the
      // first-seen key is recorded silently.
      if (!seen) window.localStorage.setItem(storeKey, peerFingerprint);
    } catch {
      /* device-local bookkeeping only */
    }
    return {
      key,
      myJwk,
      peerJwk,
      safetyNumber: await safetyNumber(myJwk, peerJwk),
      peerKeyChanged,
      ownKeyMismatch: own.status === "mismatch",
      ownKeyReauthNeeded: own.status === "reauth",
    };
  } catch {
    return null;
  }
}

/**
 * Safety number: grouped digits from SHA-256 over both public keys
 * (order-independent), for out-of-band comparison in chat profile.
 */
export async function safetyNumber(
  a: PublicJwk,
  b: PublicJwk,
): Promise<string> {
  const parts = [`${a.x}.${a.y}`, `${b.x}.${b.y}`].sort();
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`dixlen-safety-v1:${parts.join(":")}`),
  );
  const bytes = new Uint8Array(digest);
  const groups: string[] = [];
  for (let i = 0; i < 12; i++) {
    const n = ((bytes[i * 2] << 8) | bytes[i * 2 + 1]) % 100000;
    groups.push(String(n).padStart(5, "0"));
  }
  return groups.join(" ");
}

const b64 = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  bytes.forEach((byte) => {
    s += String.fromCharCode(byte);
  });
  return btoa(s);
};

const unb64 = (text: string) =>
  Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export interface EncryptedPayload {
  body: string;
  enc: 1;
  iv: string;
}

export async function encryptText(
  key: CryptoKey,
  plaintext: string,
): Promise<EncryptedPayload> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plaintext),
  );
  return { body: b64(ct), enc: 1, iv: b64(iv) };
}

/** Decrypt one enc message body; null when this device cannot. */
export async function decryptText(
  key: CryptoKey,
  body: string | null | undefined,
  iv: string | null | undefined,
): Promise<string | null> {
  if (!body || !iv) return null;
  try {
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unb64(iv) },
      key,
      unb64(body),
    );
    return new TextDecoder().decode(pt);
  } catch {
    return null;
  }
}

export const UNDECRYPTABLE = "Can't decrypt on this device";

// --- Encrypted key backup -------------------------------------------
//
// The private key JWK is encrypted on this device with a key derived
// from the user's backup passphrase (PBKDF2-SHA256, 310k iterations
// -> AES-GCM-256, fresh salt + IV per backup). Only the resulting
// opaque blob { v, salt, iv, ciphertext } (base64 fields) goes to
// the server (PUT /me/key-backup); the server never sees the
// passphrase or the key. A lost passphrase means the backup is
// unrecoverable -- there is no reset, by design.

export class KeyBackupError extends Error {
  code: "non-extractable" | "wrong-passphrase" | "bad-blob" | "no-key";
  constructor(
    code: KeyBackupError["code"],
    message: string,
  ) {
    super(message);
    this.code = code;
  }
}

const BACKUP_PBKDF2_ITERATIONS = 310_000;

async function backupAesKey(
  passphrase: string,
  salt: Uint8Array,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: salt as BufferSource,
      iterations: BACKUP_PBKDF2_ITERATIONS,
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/**
 * Encrypt this device's private key under `passphrase`; resolves to
 * the opaque blob string to store server-side. Throws
 * KeyBackupError("non-extractable") for keys created before
 * extractable keys existed -- those genuinely cannot leave the
 * device, and no code path here pretends otherwise.
 */
export async function exportKeyBackup(
  username: string,
  passphrase: string,
): Promise<string> {
  const { privateKey } = await deviceKey(username);
  let jwk: JsonWebKey;
  try {
    jwk = await crypto.subtle.exportKey("jwk", privateKey);
  } catch {
    throw new KeyBackupError(
      "non-extractable",
      "This device's message key was created before key backup existed and cannot be exported. It keeps working on this device, but it cannot be backed up or moved.",
    );
  }
  if (!jwk.d || !jwk.x || !jwk.y) {
    throw new KeyBackupError(
      "non-extractable",
      "This device's message key cannot be exported, so it cannot be backed up.",
    );
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await backupAesKey(passphrase, salt);
  const plaintext = new TextEncoder().encode(
    JSON.stringify({
      username: username.trim().toLowerCase(),
      jwk: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, d: jwk.d },
    }),
  );
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    key,
    plaintext,
  );
  return JSON.stringify({
    v: 1,
    salt: b64(salt),
    iv: b64(iv),
    ciphertext: b64(ciphertext),
  });
}

/**
 * Decrypt a backup blob with `passphrase` and install the key as
 * this device's key for the account (replacing any key here), then
 * upload its public half so peers encrypt to the restored key.
 * Throws KeyBackupError on a wrong passphrase / malformed blob /
 * backup belonging to a different account; nothing is installed
 * unless decryption and validation fully succeed.
 */
export async function importKeyBackup(
  username: string,
  blob: string,
  passphrase: string,
  reauth: ReauthFields = {},
): Promise<PublicJwk> {
  let parsed: { v?: unknown; salt?: unknown; iv?: unknown; ciphertext?: unknown };
  try {
    parsed = JSON.parse(blob) as typeof parsed;
  } catch {
    throw new KeyBackupError("bad-blob", "That key backup is not readable.");
  }
  if (
    parsed.v !== 1 ||
    typeof parsed.salt !== "string" ||
    typeof parsed.iv !== "string" ||
    typeof parsed.ciphertext !== "string"
  ) {
    throw new KeyBackupError("bad-blob", "That key backup is not readable.");
  }
  let plaintext: ArrayBuffer;
  try {
    const key = await backupAesKey(passphrase, unb64(parsed.salt));
    plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unb64(parsed.iv) as BufferSource },
      key,
      unb64(parsed.ciphertext) as BufferSource,
    );
  } catch {
    throw new KeyBackupError(
      "wrong-passphrase",
      "That passphrase did not unlock the backup. Check it and try again.",
    );
  }
  let payload: { username?: unknown; jwk?: JsonWebKey };
  try {
    payload = JSON.parse(new TextDecoder().decode(plaintext)) as typeof payload;
  } catch {
    throw new KeyBackupError("bad-blob", "That key backup is not readable.");
  }
  const name = username.trim().toLowerCase();
  if (payload.username !== name) {
    throw new KeyBackupError(
      "bad-blob",
      "That backup belongs to a different account, so it was not installed.",
    );
  }
  const jwk = payload.jwk;
  if (!jwk?.d || !jwk.x || !jwk.y) {
    throw new KeyBackupError("bad-blob", "That key backup is not readable.");
  }
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, d: jwk.d },
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const publicJwk: PublicJwk = { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y };
  const stored: StoredKey = { privateKey, publicJwk };
  await idb((store) => store.put(stored, name));
  keyCache.set(name, Promise.resolve(stored));
  uploadedFor.delete(name);
  await replacePublicKey(username, reauth);
  return publicJwk;
}

/**
 * Body fields for a DM text sent outside the thread UI (story /
 * note replies, which used to go out as plaintext while thread
 * messages were encrypted). Throws on own-key mismatch rather
 * than sending something the peer cannot read or silently
 * downgrading to plaintext.
 */
export async function encryptedDmFields(
  myUsername: string,
  peerUsername: string,
  conversationId: string,
  text: string,
): Promise<{ body: string; enc?: 1; iv?: string }> {
  const dm = await dmKeyFor(myUsername, peerUsername, conversationId);
  if (!dm) return { body: text };
  if (dm.ownKeyMismatch) {
    throw new Error(
      "This device is not your registered encryption device. Open the chat to fix it before sending.",
    );
  }
  if (dm.peerKeyChanged) {
    throw new Error(
      "The safety number for this chat changed. Open the chat and accept the new key before sending.",
    );
  }
  return encryptText(dm.key, text);
}
