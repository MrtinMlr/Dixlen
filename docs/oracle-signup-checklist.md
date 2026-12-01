# Dixlen hosting — Oracle Always Free signup checklist (corrected 2026-11-30)

Prepared 2026-11-30 ~21:05 Tehran time, after the Oracle-vs-Webdade choice was
presented to Martin at 19:17 the same day. This file CORRECTS two points in that
message and turns option (a) into concrete steps.

## Correction 1 — the free ARM size is 2 OCPU / 12 GB, not 4 / 24

Oracle cut the Always Free Ampere A1 allowance on 15 June 2026. Current official
docs: first 1,500 OCPU-hours + 9,000 GB-hours/month = 2 OCPUs + 12 GB RAM total.
Older guides (and the 19:17 message) still quote 4 OCPU / 24 GB.

- Still enough for Dixlen: Axum API + Next.js + Postgres 16 need ~2 vCPU / 4 GB.
- Rest of the free allowance is unchanged: 200 GB block storage, 10 TB outbound/month.
- Sources: Oracle Always Free docs via computerandmobile.com/oracle-cloud-free-tier-vps/
  and itfriks.com/oracle-cloud-out-of-capacity-a1/ (both checked 2026-11-30).

## Correction 2 — an Iranian (+98) number may fail the SMS step itself

A Threads post from 2026-11-10 shows Oracle's verification page with an Iranian
number (+98) and the warning: "SMS verification is not enabled for your country."
That is one social post, not an Oracle statement — treat it as strong evidence,
not proof. Oracle's own FAQ says Free Tier is available wherever commercial OCI
runs, but it also requires phone verification, and verification guides note the
phone's country should match the card's issuing country or the check can reject it.

What this means for Martin:
- Option (a) Oracle realistically needs BOTH a foreign card AND a foreign mobile
  number from the SAME country — not just "access to a card and a number".
- With only Iranian card/number, signup will most likely stall at phone
  verification, before the card step even matters.
- No workaround is recommended here: no disposable/VoIP numbers (Oracle's
  anti-fraud checks routinely reject them), no borrowed-number tricks.
- The cheap test, if he does have a foreign card+number: start signup at
  signup.cloud.oracle.com — email verification comes first, phone verification
  comes before any charge, and the $1–2 card hold is temporary (3–5 days).

## If he goes Oracle — step by step

1. Home region: pick **Frankfurt (eu-frankfurt-1)** at signup. It cannot be
   changed later. Frankfurt has 3 availability domains (most regions have 1)
   and is closest to his European visitors. Note: capacity reports conflict —
   one guide says Frankfurt provisions within minutes, an Oracle community post
   from ~6 days ago reports persistent "Out of host capacity" there too.
2. Account type: individual; billing country must match the card's country.
   One free account per person; do not create a second account to change region.
3. Card: international credit/debit card that works like a credit card. NOT
   accepted: PIN debit, virtual, single-use or prepaid cards.
4. Create the instance: shape VM.Standard.A1.Flex, Ubuntu 24.04 ARM.
   Start SMALL if capacity errors appear: 1 OCPU / 6 GB first (can resize later),
   try each availability domain (AD-1/2/3), leave fault domain empty, retry at
   different times of day — Oracle says new capacity can take several days.
5. Firewall: open ports 80/443 in the OCI security list AND in the instance
   (Oracle's Ubuntu image blocks ports until both are opened). Keep 3000/3001
   internal only (Next.js + Axum talk to each other on the box).
6. Idle rule: an Always Free instance idle for 7 days (95th-percentile CPU,
   network AND memory all < 20%) may be reclaimed. After signup, upgrade the
   account to Pay-As-You-Go — Always Free amounts stay $0, and PAYG stops idle
   reclamation and often eases capacity errors. Only usage above the free
   limits is billed, so stay inside 2 OCPU / 12 GB / 200 GB.
7. Then I deploy Dixlen exactly like local: Postgres 16 + Axum on 3001 +
   Next.js on 3000 behind dixlen.com (A record to the instance IP).

## If he does NOT have a matching foreign card + number — Webdade

Webdade Netherlands Lite-Pro, 2,651,700 Toman/month (verified from the provider
page 2026-11-30): 2 vCPU / 4 GB / 80 GB SSD, Toman or USDT payment, free weekly
backup. No foreign card, phone or signup wall — this is the path he can do
himself. Nothing is bought until he picks it.

## What is still needed from Martin

One word: (الف) Oracle — only if he has a foreign card + a foreign number from
the same country — or (ب) Webdade. No signup or purchase has been started.
