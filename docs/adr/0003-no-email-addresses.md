# 0003 — No email addresses

Status: accepted.

## Context

An email address is both an identifier that links an account to a
person's other activity and a dependency: a mail service, sending
reputation, and a reset flow that becomes the weakest way into an
account. Dixlen accounts need neither a contact channel nor a
marketing list to function.

## Decision

Accounts are a username and a password. No email address or phone
number is collected, stored, or required, and there is no OAuth
sign-in. Password recovery uses a one-time-shown recovery code
(`XXXX-XXXX-XXXX`, 60 bits of entropy) of which only a salted hash
is stored. The code can be rotated while signed in; using it
consumes and rotates it.

## Consequences

- There is no email password reset, and the operator cannot recover
  an account for someone who loses both the password and the
  recovery code. That loss is permanent and is stated at signup.
- There are no email notifications, digests, or announcements;
  notifications are in-app only.
- Account verification, abuse follow-up and legal contact cannot
  use email either; the public routes are the Contact page and the
  issue tracker, with private details kept out of public issues.
- Less personal data exists to leak, sell, or hand over: a database
  copy contains usernames, password hashes and content, not a list
  of email addresses.
- If email is ever added, it needs its own record covering what is
  collected, why, retention, and how reset security changes.
