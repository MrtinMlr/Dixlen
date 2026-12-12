// End-to-end encryption for real DMs (client side).
//
// Scheme: one ECDH P-256 device keypair per account on this device.
// The private key is generated non-extractable and stored in
// IndexedDB, so page scripts (including ours after generation) can
// use it for derivation but never read its bytes. The public JWK is
// uploaded with PUT /me/public-key; the peer's is fetched from
// GET /users/:username/public-key.
//
// Per-DM key: ECDH deriveBits -> HKDF-SHA256 (salt = conversation
// id, info = "dixlen-dm-v1") -> AES-GCM-256. Message text/captions
// are encrypted with a fresh 96-bit IV; the wire form is
// { body: base64(ciphertext), enc: 1, iv: base64(iv) }.
//
// Honest limits (also stated in the chat profile UI):
// - One key per device/account, no multi-device sync or key backup:
//   a new device (or cleared site data) creates a new key and old
//   encrypted messages show "Can't decrypt on this device".
// - Only message text/captions are encrypted. Media bytes, sticker
//   ids, GIF urls, post ids and voice durations go through the
//   existing server-readable paths.
// - Groups/channels are not E2E (no group key protocol yet).
// - If the peer has no key yet (old cached version), the caller
//   sends plaintext and the UI says so; once both keys exist every
//   new DM text is encrypted.

import { getPeerPublicKey, putPublicKey } from "./real-api";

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
      const existing = await idb<StoredKey | undefined>((s) =>
        s.get(name),
      ).catch(() => undefined);
      if (existing?.privateKey && existing.publicJwk?.x) return existing;
      // extractable=false: private key non-extractable, public key
      // stays exportable (WebCrypto guarantees that split for ECDH).
      const pair = await crypto.subtle.generateKey(
        { name: "ECDH", namedCurve: "P-256" },
        false,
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
      await idb((s) => s.put(stored, name)).catch(() => undefined);
      return stored;
    })();
    keyCache.set(name, pending);
  }
  return pending;
}

const uploadedFor = new Set<string>();

/**
 * Make sure this device's public key is on the server. Once per
 * session per account; failures are silent here (the thread UI
 * derives its encryption state from the peer key + send results,
 * and the next chat open retries).
 */
export async function ensurePublicKeyUploaded(
  username: string,
): Promise<PublicJwk | null> {
  try {
    const { publicJwk } = await deviceKey(username);
    const name = username.trim().toLowerCase();
    if (!uploadedFor.has(name)) {
      await putPublicKey(publicJwk);
      uploadedFor.add(name);
    }
    return publicJwk;
  } catch {
    return null;
  }
}

export interface DmKey {
  key: CryptoKey;
  myJwk: PublicJwk;
  peerJwk: PublicJwk;
  safetyNumber: string;
  /** True when the peer key differs from the last one seen here. */
  peerKeyChanged: boolean;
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
  const myJwk = await ensurePublicKeyUploaded(myUsername);
  if (!myJwk) return null;
  let peerJwk: PublicJwk | null = null;
  try {
    peerJwk = await getPeerPublicKey(peerUsername);
  } catch {
    return null;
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
    const storeKey = `dixlen-peer-key-${peerUsername.trim().toLowerCase()}`;
    let peerKeyChanged = false;
    try {
      const seen = window.localStorage.getItem(storeKey);
      peerKeyChanged = Boolean(seen && seen !== peerFingerprint);
      window.localStorage.setItem(storeKey, peerFingerprint);
    } catch {
      /* device-local bookkeeping only */
    }
    return {
      key,
      myJwk,
      peerJwk,
      safetyNumber: await safetyNumber(myJwk, peerJwk),
      peerKeyChanged,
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
