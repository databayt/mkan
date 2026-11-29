# Scam and bait detection

Tool 2 of the price/trust work. A **score 0-100 with reasons** per live monthly home, computed by a pure, tested function
(`src/lib/pricing/risk-pure.ts`), loaded and run by `src/lib/pricing/risk.ts`, reported by `pnpm pricing:risk`.
It builds on the price model (`docs/pricing.md`): the price signal is the model's z-score.

**Principle: precision first.** A wrongly pulled real home costs a broker relationship, so no single signal reaches the pull line.
Price alone tops out at 55. A home leaves /find only when two independent kinds of evidence agree.

## The formula

```
score = min(100, sum of the points of the signals that fire)
```

A capped weighted sum. Each signal contributes at most its weight; the reasons are sorted by points, and the top reason names the home.

| Signal | Fires when | Points | Why this weight |
|---|---|---|---|
| `price` | z of (ln price - ln estimate)/sigma is <= -1 / -2 / -3 / -4 | 8 / 25 / 45 / 55 | The model's 80% range is about +-1.28 sigma, so -2 is outside the range, -3 is rare. Capped at 55 so price alone is "unverified", never "pulled" (rooms stored as Villa, real bargains). |
| `placeholder` | the ask is a round price (multiple of 5,000, <= 30,000) shared by >= 8 ads and >= 4% of cheap ads | 20 | A price typed to fill a box ("rooms from 20k") says nothing about the home. Today only 20,000 qualifies (14 live homes). |
| `engagement` | robust z of log(views) or of like-rate >= 2 against the broker's own posts (page-wide when it has < 5), **and** price z <= -1 | up to 20 (half if z only in -2..-1) | A viral post is normal for a cheap home, so it counts only beside a low price. Robust z = 0.6745 (x - median)/MAD, MAD floored. |
| `duplicate_media` | cover photo dHash (64 bit) within Hamming <= 6 of a home under a **different broker** and a different area or price | 35 (+10 if 3+ others) | The strongest direct evidence: one photo set sold as several homes. Same broker re-posting the same home is ignored. |
| `contact_shared` | one phone number behind >= 3 TikTok handles (2 handles: 8) | 20 | Scam rings reuse numbers across fresh handles. Web hosts are per scraped page, so an agency's one line honestly spans several of them: only `tiktok:` handles count. Weak alone (stays under 40). |
| `new_handle` | the broker's handle first seen < 7 days ago | 10 | New accounts are cheap to burn. |
| `pay_first` | title or description asks for money before a viewing (en/rw/fr/sw patterns: "send money", "pay first", "MoMo first", "deposit before viewing", "ohereza amafaranga mbere", "ishyura mbere", "payer avant", "tuma pesa", "lipa kwanza", ...) | 50 | Direct, and the one thing Mkan tells tenants never to do. Plain "deposit" does not match (it is normal). Alone it is unverified; with a low price it pulls. |
| `bait_switch` | per broker: share of availability yeses followed by "taken" within 96 h is >= 0.5 (30) or >= 0.34 (15); **minimum 3 yeses** | 30 / 15 | Our own WhatsApp data. The minimum sample stops one flip from branding a broker. |
| `bait_other` | >= half of >= 3 "taken" answers came with "but I have another" | 10 | Taken-with-another as a habit is a lead-farming pattern. Weak on purpose. |

Bait data comes from `AgentEvent` (`broker_replied`, answers `confirmed` / `rented`, payload `offered`) plus `BrokerRequest`
(`AVAILABLE` / `RENTED`, `respondedAt`), keyed by the broker directory entry (`ListingBroker.brokerId`), else the host handle.
A typed "taken" overwrites the earlier "available" on the same request, so the event log is the source of the yes.

## Thresholds and actions

| Score | Action |
|---|---|
| >= 70 **pull** | `pnpm pricing:risk --apply`: `isPublished=false`, `lostReason="RISK:<top reason>"` (no `lostAt`: reversible), removed from today's TikTok queue. `listings:gate` keeps it hidden (reason `scam-risk`). |
| 40-69 **unverified** | stored in WaState `listing-risk:v1`. The TikTok pick never takes it (`ineligibleReason`, `RISK_HOLD_AT = 40`). Chat side (not done here): show it only after a broker yes and a location answer, via `loadRiskScores(db)`. |
| < 40 | nothing. A home that fell back under 40 is released on the next `--apply`. |

A missing score store holds nothing back (fail open), so the TikTok pick and the gate work without a scan.

## The labelling loop

1. Start rules-based with the weights above.
2. Collect labels from outcomes into `scripts/crm/.data/pricing/risk-labels.json` (`{"<listingId>": true|false}`): tenant reports,
   broker unreachable after a yes, photos found elsewhere = scam; viewing held and tenant happy = not.
3. With **>= 30 labels** the scan fits a logistic regression on the fired-signal vector (`fitLogistic`, L2, in `risk-pure.ts`) and prints the
   learned weights plus precision and recall of the rules (score >= 40) against the fit. Weights move only if the fit beats the rules on precision.
4. Today: **0 labels**, so rules only.

## K6972, with the real numbers

"1-room house with bathroom in Gikondo", 70,000 a month, stored as `Villa`; 6,291 views, 145 likes, 27 shares on @mkan.rw. Its broker (Saga
Family) said yes 11-23 08:00 and "taken" 11-26 10:45. It is lost now, so it is not in the live scan; scored by hand with the same function:

- price z -1.14 (the room-type model: fair, not cheap) -> `price` **+8**
- views z 3.4 against a page baseline of 91 posts (median ~43 views), price z <= -1 so it counts at half weight -> `engagement` **+7**
- bait: Saga's directory entry has **1 yes** (flipped to taken in 76 h) -> below the 3-yes minimum, **no signal**
- **score 15, action ok.** The scan would not have caught it. The honest reading: the price was fair, the post was an outlier, and one yes->taken
  is not a pattern. It becomes a signal only when a broker repeats it 3 times; the weekly report should list brokers at 2 yeses with 2 flips as "watch".

## Real run, 2026-11-29 (read-only), 1,308 live monthly homes

First pass (rules as drafted): 10 homes at >= 70 and 29 at 40-69, and **14 of the top 15 were the 20,000 teaser ads**
("rooms from 20k"). Those are real rooms advertised at their cheapest price; the ask counted twice (as a placeholder and as
"too cheap"). Two rules were tightened after reading the list:

1. **A placeholder ask scores once.** It is not the home's price, so it is never also "too cheap" (price and engagement points
   are skipped when the placeholder fires). Placeholder homes now score 20.
2. **A shared photo is a copy only when it changes the deal.** The same flat with two agents in the same area at a price within
   15% is a re-listing (common in Kigali), not a copy; handles that share a phone are one agency.

After that: score distribution 0 = 785, 1-19 = 288, 20-39 = 213, **40-69 = 21, >= 70 = 1**. Signals fired: price 135,
contact_shared 374, duplicate_media 44, placeholder 14, new_handle 14, engagement 1. Bait: two brokers have 3 yeses, 0 flips.
`--apply` would hide **1** published home and mark 21 unverified.

| Ref | Title | Price | Score | Reasons |
|---|---|---|---|---|
| K6682 | Kimironko house for rent | 100,000 | 75 | price z -4.85 (est 1.57M); one phone behind 3 handles |
| K6752 | Gacuriro furnished apartment | 400,000 | 63 | same cover as another agent's ad at another price/area; phone behind 3 handles; price z -1.1 |
| K6041 | 2-bedroom apartment in Kimironko | 40,000 | 55 | price z -4.0 (est 389k) |
| K6018, K6116, K6126, K6307, K6480, K6096, K6604, K6700, K6762 | furnished flats, 0.5M-3.6M | | 55 | same cover as another agent's ad (pixel-identical on 2-4 ads of one site, different phones, different price or area); phone behind 3-4 handles |
| K5882 | 3-bedroom house in Kamonyi | 50,000 | 45 | price z -3 |
| K6148 | 2-bedroom villa in Gikondo | 40,000 | 45 | price z -3 |

Reading it: one pull (K6682, a "house" at 100k where similar homes rent near 1.6M). The 40-69 band is mostly one web site's
flats whose identical photos sit under several phone numbers at different prices or areas: not proof of a scam, which is why the
action is only "unverified" (shown after a broker yes, never posted on TikTok). The 20,000 teaser ads stay listed at 20 points;
their real rent is unknown, so a separate data rule should show them as "price on request" rather than at 20,000 in a shortlist.

## Keep / kill numbers

- **Keep** if, once 30 labels exist, rules at >= 40 reach precision >= 0.7; and the weekly pulled list has <= 1 wrongly pulled home in 10.
- **Kill or retune a signal** if its fired homes have < 0.3 precision on labels after 30 labels (candidates today: `contact_shared`, 374 firings; `placeholder`).
- **Kill the pull action** (keep the score as a hint) if any broker with a viewing history complains about a pulled home that was real.
- **bait_switch** stays dormant until a broker has >= 3 yeses with >= 1 flip; today 0 of 2 qualifying brokers flip.

## Run it

```
pnpm pricing:risk            # read-only: risk.csv, risk.md, console report (dHash covers cached in .data/pricing/dhash-cache.json)
pnpm pricing:risk --apply    # Abdout only: writes WaState listing-risk:v1, hides >= 70, trims today's queue
pnpm listings:gate           # now also keeps >= 70 hidden (scam-risk)
```

Price z comes from `scored.csv` (last `pricing:report`); homes missing there are priced live (about 2 s each). Cover hashing is capped at 3 minutes
and 8 s per image; a miss only disables the duplicate signal for that home.
