# Engage: tiers for brokers, play for tenants, and honest persuasion

> Gamification here means making honest behaviour visible and rewarded. Nothing is invented: every number is counted, every
> promise is one Mkan keeps. Tools: `src/lib/trust/` (broker score, tiers, weekly message draft), the TikTok "Guess the rent" series.

## 1. Broker reliability and tiers

### The four measures (all from our own records, last 90 days)

Each has a **minimum sample**; below it the measure is "not enough data" and is left out, never guessed.

| Measure | Formula | Needs | Why |
|---|---|---|---|
| answer | `(answered + 1) / (asked + 2)` | 3 asks | Laplace smoothing: one ask is not a verdict. Asks are sent availability asks; a later tenant joining an ask is not another ask |
| honest | `(kept + 1) / (yes + 2)`, `kept = yes - yesThenTaken` | 2 yeses | A "yes, free" that became "taken" within 7 days with no viewing held is the bait-and-switch a tenant pays for in time |
| speed | `clamp(1 - ln(m / 60) / ln(1440 / 60), 0, 1)` with m = median reply minutes | a known `Broker.replyMinutes` | 1 at an hour or faster, 0 at a day or slower, on a log scale (the gap between 5 min and 1 h matters less than 1 h and 1 day) |
| rating | `((n*avg + 3*3.5) / (n + 3) - 1) / 4` | 3 ratings | Tenant 1-5 after a viewing, shrunk toward 3.5 with weight 3, mapped to 0..1 |

**Score** (0-100) = `100 * sum(w_i x_i) / sum(w_i)` over the measures that have data, with weights **answer .35, honest .30, speed .15, rating .20**.
No answer measure (under 3 asks) means "not rated yet": a new broker is neither punished nor promoted.

Worked example (a tested one): 8 of 10 answered, 5 yeses all kept, replies in an hour. answer = 9/12 = .75, honest = 6/7 = .857,
speed = 1, no ratings yet. Score = 100 * (.35*.75 + .30*.857 + .15*1) / .80 = **84**.

### Tiers (a score alone is not enough: evidence is required)

| Tier | Rule |
|---|---|
| **Gold** "Trusted broker" | score >= 80, asked >= 10, yeses >= 3 |
| **Silver** | score >= 60, asked >= 5 |
| **Bronze** | rated (asked >= 3) but short of Silver |
| not rated | fewer than 3 asks |

### Today (read-only, `pnpm trust:tiers`, 2026-11-29, 33 brokers asked in 90 days)

Gold 0 · Silver 3 · Bronze 16 · not rated 14. Nobody is Gold yet: most brokers answer under half of the asks. That is the real
finding, and the reason the weekly message names one lever. No broker has a counted "yes then taken" (the K6972 broker's yes and
"taken" came through the WhatsApp chat, not a BrokerRequest, so this measure under-counts until those chats are linked) and nobody has
three tenant ratings yet.

### What the tier does

- **Ranking**: a small boost, `TIER_RANK_POINTS` = Gold +6, Silver +3 (`src/components/agent/rank.ts`, from `brokerTier`). It breaks ties;
  a broker-confirmed free home is +20 and a budget fit up to +30, so trust never outranks a home that fits. Tiers are cached 30 minutes.
- **Gold homes post first on @mkan.rw** and a monthly "Top brokers" TikTok post: planned, not built.
- **The weekly broker message** (`weeklyBrokerMessage`, draft only, **not scheduled or sent**): "You answered 8 of 10, 2 viewings.
  Silver. Answer within 1 h to reach Gold." in the broker's language (en, rw, fr, sw, ar), naming the one lever with the biggest
  weighted gap: reply faster, answer every ask (even "taken"), or tell us the moment a home is rented. A broker with too little data
  gets "Not rated yet" and no tier. Abdout decides when this lane goes live.

## 2. Tenants

### "Guess the rent" (TikTok, lever 14 in docs/tiktok-playbook.md)

Show a home without its price, ask for a guess in the comments, reveal the next day: the real rent and the area range from
`priceCheck` ("similar homes in Gikondo rent 90k-190k, 10 homes"). It targets our weakest numbers (comments about 0.2%, interaction
about 2.2%) and teaches fair prices, which is the trust story. Rules: only a home a broker confirmed free in the last 72 h; the
reveal quotes the broker's real ask; ranges only; no automatic replies to comments. Two a week. Keep if comments per 1,000 views at
least double over 10 posts. (Standing task text only: nothing posts by itself.)

### Referral (idea, not built)

A link a tenant sends to a friend; when the friend books a viewing, the referrer is thanked. **The reward amount is Abdout's call**,
from Mkan's share (10% of the broker's commission). Mkan's per-deal share is small, so a cash reward must come out of it: decide a
fixed amount well below it, or a non-cash reward (priority viewing slots). Measure: referred chats per referrer and cost per referred viewing.

### Search progress (idea, not built)

A line in the chat that shows where the tenant is: "brief done · homes found · checked with the broker · viewing next". It is
commitment through small steps; every step shown must be a real state of the search.

## 3. The persuasion rules (enforced, not hoped for)

1. **Social proof only from counted data.** "10 homes", "8 of 10 answered", "checked today" come from a query. Never "popular", never
   a made-up count, never a view or like count we did not read.
2. **Scarcity only when a broker confirmed it.** "Still free" needs a broker's yes (the guard already refuses "available" with no
   confirmation); "taken" is said when a broker said taken. No countdowns, no "only 2 left", no "people are looking at this".
3. **Reciprocity = what we give first**: the free viewing, the free price check, the free honest answer about a scam price.
4. **Commitment by small steps**: tell us the area, then the budget, then pick a home, then a time. One question at a time.
5. **No fake views, no invented urgency, no dark patterns**, no hidden fees, no pressure to pay before seeing a home.

Where they are enforced in code: `guardDriverText` (driver-pure.ts) refuses any number that no tool or the tenant gave, any
"available" with no broker yes, any promise that a person will call; `price-say-pure.ts` is the only place a price is worded and never
says "worth"; `isGoodPrice` lets "a good price for the area" through only for a real `good_deal`; `isCheckedRecently` is the only
"Checked today". A new surface that states a number must take it from one of these.

## Keep or kill

| Element | Number | Keep if | Kill if |
|---|---|---|---|
| Tiers + rank boost | viewings per chat for Gold/Silver vs Bronze homes; taken-after-yes rate | Gold/Silver homes get more viewings at equal price | no difference after 30 viewings |
| Weekly broker message | answer rate week over week | answered share rises for brokers who got it | no change in 4 weeks, or complaints |
| Guess the rent | comments per 1,000 views; interaction rate | comments at least double | under 1.5x over 10 posts |
| Referral | referred viewings per reward spent | cost per referred viewing under the share it earns | cost above the share |
