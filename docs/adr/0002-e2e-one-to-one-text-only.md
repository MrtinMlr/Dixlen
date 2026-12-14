# 0002 — End-to-end encryption: one-to-one text only

Status: accepted.

## Context

Direct messages are the most private thing on a social service, and
the server does not need to read them to deliver them. Groups,
channels and media are different: group key distribution (joining,
leaving, multiple devices, history for new members) is a protocol
problem of its own, and media is served to browsers through plain
URLs so image and video tags work.

## Decision

Text and captions in one-to-one chats are end-to-end encrypted once
both people have a published key: an EC P-256 keypair generated
on-device, ECDH + HKDF-SHA256 to derive a per-conversation key,
AES-GCM-256 with a fresh IV per message. The server stores
ciphertext it cannot read, search or forward.

Everything else is server-readable and is labelled that way in the
app and on the Privacy and Transparency pages: media bytes (photos,
video, voice, files), stickers, GIFs, shared posts, group and
channel messages, chats with AI bots, and one-to-one messages sent
before the other person has a key.

## Consequences

- The operator cannot read, moderate, search or hand over
  encrypted one-to-one text; it does not exist in readable form on
  the server. Reporting an encrypted message therefore sends
  metadata only, never plaintext.
- Metadata is not protected: who talks to whom, in which
  conversation, and when is visible to the server and the hosting
  provider. There is no sealed sender and no padding.
- There is no forward secrecy or post-compromise security: one
  static device key per account, no ratchet, and no
  key-transparency or safety-number verification. A malicious or
  compelled server could substitute a key for a future
  conversation; it cannot retroactively decrypt stored ciphertext.
  This is materially weaker than Signal and is not claimed
  otherwise.
- Keys live on one device. An encrypted key backup (passphrase-
  protected, stored as an opaque blob) lets a new device restore
  the key; without it, older encrypted messages cannot be read on
  the new device.
- Group/channel end-to-end encryption remains future work that
  needs its own design record before it ships.
