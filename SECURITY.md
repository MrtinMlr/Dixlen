# Security Policy

Dixlen is a small, open-source project in active development with a small
real user base. There is no security team, no paid audit, and **no bug
bounty** — we cannot pay for reports, and we will not pretend otherwise.
What we can do is read reports carefully, fix real issues, and credit
reporters who want credit.

For how the system actually works — password hashing, tokens, encryption
scope, and its honest limits — see
[docs/SECURITY-ARCHITECTURE.md](docs/SECURITY-ARCHITECTURE.md).

## Reporting a vulnerability

There is **no security email address**. Please do not write to an address
you find elsewhere claiming to be one.

1. **Preferred:** use GitHub's private vulnerability reporting on this
   repository (the **Security** tab → **Report a vulnerability**), if it
   is enabled. That keeps the details private until a fix exists.
2. **If that is not available:** open a GitHub issue that says only that
   you have a security report and how to reach you privately. **Do not
   put exploit details, other people's data, passwords, recovery codes,
   or tokens in a public issue.**
3. Account-specific problems (someone bothering you, a locked account)
   are not vulnerabilities: use block/report in the app, or Settings →
   Help while signed in.

A useful report says what you did, what you expected, what happened
instead, and which account or endpoint was affected. A minimal proof of
concept against **your own** test account is ideal.

## Scope

In scope:

- The production API (`backend-cloudflare/`, the Cloudflare Worker + D1)
  and the production frontend (`frontend/`) as deployed.
- Authentication, session tokens, recovery codes, rate limiting.
- End-to-end encryption of 1:1 DM text (`frontend/lib/chat-crypto.ts`)
  and the public-key directory.
- Authorization bugs: reading or modifying another user's private data,
  messages, or account.

Out of scope:

- The Rust + PostgreSQL backend in `backend/` — it is not what serves
  production today.
- Third-party infrastructure itself (Cloudflare, GitHub). Report those
  to the provider. A Dixlen misconfiguration of them is in scope.
- Denial of service by volume, spam, or quota exhaustion. Dixlen runs
  on free tiers; we already know that ceiling exists (see the
  architecture doc). A cheap, asymmetric way to take the service down
  for everyone is still worth reporting privately.
- Social engineering, physical access, and attacks that require a
  victim's unlocked device or their password/recovery code.
- Missing hardening headers or scanner output with no demonstrated
  impact, self-XSS, and clickjacking on pages with no sensitive action.
- Known, documented limits are not vulnerabilities: media bytes and
  group/channel messages are not end-to-end encrypted, and message
  metadata is visible to the server. These are stated plainly in
  [docs/SECURITY-ARCHITECTURE.md](docs/SECURITY-ARCHITECTURE.md) and the
  in-app Privacy page. A way to read data **beyond** those stated
  limits is very much in scope.

## Rules for testing

- Test only against accounts you created. Do not access, modify, or
  delete other people's data, and stop as soon as you have proven an
  issue.
- No automated load or credential-stuffing tests against production.
  Auth and write endpoints are rate-limited; please do not try to map
  the limits by brute force.
- If you accidentally reach someone else's data, stop, do not copy it,
  and tell us in your report.

## What to expect

- No promised response time. This is a small project; clear, specific
  reports get read first.
- We will tell you whether we could reproduce it and, when a fix ships,
  say so. Coordinated disclosure is appreciated: please give us a
  reasonable chance to fix before publishing details, especially while
  real accounts exist.
- Credit in the changelog or release notes if you want it; anonymity if
  you prefer. No payment, swag, or bounty is on offer.
