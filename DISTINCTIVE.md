# Dixlen distinctive features

Written 2026-12-12 at Martin's order: several unique features, Shop first.
Rule for everything below: a feature is only distinctive if a bigger
platform cannot copy it without breaking its own model, or if it serves a
group the big platforms ignore. "We also have X" is not a wedge.

Honest constraint up front: payments from Iran are blocked. No card
gateway, no PayPal, no Stripe for an Iranian seller. So Shop starts as
storefront + order-by-DM / link-out, and only becomes checkout when a
payment rail exists (crypto, or a foreign company). Anything below that
implies taking money is labelled with that dependency.

## Shop

TikTok Shop, YouTube Shopping and Facebook Shops all exist. Copying them
loses. The wedges that are actually open:

### 1. Connect your existing store, sell where you already talk
- What: seller pastes a Shopify storefront token, WooCommerce keys, or a
  plain product feed URL (CSV/JSON). Products sync into the profile Shop
  tab and group shops. Buy button links out to their store, or opens a DM
  order thread with the product attached.
- Why defensible: TikTok/YouTube require their own checkout and take a
  cut; they will never happily sync a Shopify catalog and send the sale
  away. Dixlen takes no cut at first, so it is the only social surface
  where a small seller keeps 100% and their own store.
- Cost: medium. Feed import first (no OAuth), Shopify Storefront API
  second. No payment handling, so no compliance burden.
- First version: manual product add + feed URL import, order by DM.

### 2. Group shop
- What: a group (Discord-style server) gets a Shop channel. Members list
  products, the group admin curates, orders happen in DM with the seller.
  Think a bazaar inside a community that already trusts each other.
- Why defensible: Facebook Groups has buy/sell groups but no real chat
  server around them; Discord has servers but no commerce; Telegram has
  channels with pinned price lists and no product structure. A structured
  shop inside a living community is the gap, and it fits Dixlen's
  beachhead logic: one small group, real trust, real transactions.
- Cost: low-medium once products exist. Curation + report flow needed.
- This is the strongest shop wedge. Build order: profile shop, then
  group shop.

### 3. Digital goods with instant delivery in chat
- What: seller stocks digital items (accounts, keys, files, subscriptions
  — the ProShop model). Buyer pays however they agree (crypto, card to
  card, link-out), seller taps "deliver" in the DM and the item is sent
  from stock, logged, one-time reveal.
- Why defensible: this is exactly how Iranian digital-goods sellers
  already work in Telegram, with zero structure. Structure (stock count,
  delivery log, dispute evidence) is the product. Big platforms ban or
  ignore this category.
- Cost: medium. Stock table + delivery action + audit log. Fraud and
  chargeback risk sits with the parties; Dixlen is the record keeper.
- Note: category policy must be written before launch (no stolen
  accounts, no cracked software). The tool is neutral; the policy is not.

### 4. Creator storefront tied to levels, not followers
- What: Shop tab unlocks and ranks by Dixlen level/quests (earned
  activity), not follower count or paid verification. A new seller in a
  niche group can surface before a big account.
- Why defensible: every other platform ranks commerce by audience size
  and ad spend. Earned-status ranking is Dixlen's gamification doing
  real work instead of decoration.
- Cost: low, once levels exist in backend.

## Beyond shop

### 5. AI contacts as first-class citizens
- What: Claude, ChatGPT, DeepSeek, Gemini, Grok as suggested chats
  (UI shipping now, replies when keys exist). Later: add an AI to a group
  chat, everyone sees the same answers, pin the good ones.
- Why defensible: AI in WhatsApp/Telegram is a private side chat. AI as
  a shared group member with memory of the group is a different product,
  and small groups (study, trading, coding) are the beachhead.
- Cost: API keys + per-group rate limits. Bring-your-own-key option makes
  it free to run.

### 6. One identity across chat, community, shop, video
- What: the same profile is your DM identity, group member, seller, and
  reel creator, with one level. Telegram splits this across bots and
  channels; Instagram splits shop from chat trust.
- Why defensible: it is the accumulation that matters, not any single
  surface. Switching cost grows with every role.
- Cost: already the architecture. Keep it that way; resist separate
  "seller accounts".

### 7. Open source + self-hostable groups
- What: repo is AGPL already. A group can export its members, messages
  and shop catalog. Later: a community can run its own Dixlen node and
  federate DMs.
- Why defensible: no big platform will offer exit. For the first 100
  users, "you can leave with everything" is a trust feature, not a risk.
- Cost: export first (low), federation much later (high, only if asked).

### 8. Persian-first commerce and support
- What: RTL done properly, Toman pricing, card-to-card order flow,
  Persian search that actually works. The beachhead can be Iranian
  creators/sellers whom TikTok Shop does not serve at all.
- Why defensible: TikTok Shop does not operate in Iran. That is not a
  feature gap, it is an empty market with existing Telegram-bazaar
  behavior to formalize.
- Cost: low. Mostly copy, formats, and not breaking RTL.

## What not to build

- Own checkout before a payment rail exists. Storefront + DM order first.
- Paid verification, gifting, credits-as-money. Already decided: status
  is earned, never bought.
- A general marketplace feed competing with Explore. Shop lives in
  profiles and groups, where trust already exists.
- Live shopping before live video exists.

## Suggested order

1. Profile Shop tab with manual products + DM order (exists as UI shell).
2. Feed import (CSV/JSON URL), then Shopify sync.
3. Group shop channel.
4. Digital-goods stock + deliver-in-DM.
5. AI group member (needs keys).
6. Export everything.
