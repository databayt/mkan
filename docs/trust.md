# Trust: what a tenant can see that makes a home safe to ask about

> Abdout, 2026-11-29: one TikTok home drew far more likes than the rest and he read it as a scam sign. Price alone
> never calls a scam (docs/pricing.md), so trust is built the other way too: show what is true, loudly and early.
> Every element below states a counted fact or a promise Mkan keeps; none is decoration.

The rule for all of it: **a trust element shows only when the fact behind it is true and counted.** No fact, no badge.
(Persuasion rules: docs/engage.md.)

## The elements

| Element | Where it shows | The fact behind it | Number it should move | Keep / kill |
|---|---|---|---|---|
| **Price check line** ("Price check · Fair price · similar homes nearby rent 90,000 – 190,000 RWF (10 homes)") | `/[lang]/k/<code>`, under the rent; the chat when a tenant asks "is 150k fair?" (`price_check` tool) | `priceCheck` against the saved model `price-model:v1`: a range and the number of homes behind it. Never "worth X": MdAPE is ~31% | Viewers who write (chat per 1,000 views, TikTok tile) and chat to shortlist; fewer "is this a scam?" questions | Keep while the model's 80% range holds 70%-90% on new homes and MdAPE stays under 35% (docs/pricing.md). Kill the line if either breaks |
| **"Far below similar homes: ask the broker why"** | Same line, when z <= -2.5 | The home is far under its area. It is a question for the broker, not a deal | Fewer tenants arriving at a viewing for a home that is not real; broker unreachable after a yes | Keep. It must never say "deal" |
| **Checked today** | `/k` page | A **broker's own yes** in the last 72 h (`brokerAnswers`, a BrokerRequest `AVAILABLE`). Not `lastAvailabilityConfirmedAt`: imports stamp that at scrape time | Taken-after-yes rate (0 of 27 asks said available on 11-29); chat to viewing | Keep. Kill if "checked" homes are later found taken more than unchecked ones |
| **Free viewing · someone from Mkan meets you · never pay before you see it** | `/k` page, below the price; the chat's first offer (free-viewing line, phrasebook); TikTok end card | Mkan's own terms (10% from the broker, the tenant pays nothing, a Mkan person at every viewing) | Viewing booked per chat; tenants who write | Keep. It is the single biggest scam answer we have |
| **Mkan is a product of Databayt Ltd · TIN** | Every site footer; the glass card on each TikTok video (`TIKTOK_COMPANY_LINE=0` turns it off) | RDB registration (`src/lib/company.ts`) | Viewing booked per chat; tenants who write | Keep. A renter can check the number |
| **Broker tier** (Bronze / Silver / Gold) | Ranking now (Gold +6, Silver +3); on cards later | The reliability score, docs/engage.md | Taken-after-yes rate; answer rate; viewings per chat | Keep if Gold homes get more viewings than Bronze at equal price; kill the rank boost if not |
| **Reviews after a viewing** (1-5 and a line) | The broker's homes (later) | Tenant ratings already recorded after viewings (`AgentEvent` feedback `{kind:"score"}`) | Return tenants; second viewing booked | Build once 20+ ratings exist; before that the sample is noise |
| **Company proof** (Databayt Ltd, TIN 157332933, the Kimironko office) | `/k` footer and the TikTok bio, **once Abdout OKs showing it** | The Rwanda registration, certificate saved 11-13 | Bio-link taps; chats from TikTok | Not shown yet: his call |
| **/safety page**, "How rental scams work in Kigali and how Mkan checks" and a pinned TikTok post | Planned | Our own checks (docs/scam.md) | Follows; comments; "is this real?" questions | Build after docs/scam.md lands |

## How each is built (so a change does not break the honesty)

- `src/lib/pricing/price-say-pure.ts` is the only place a price is turned into words: it rounds the range outward (5k steps under
  100k, 10k above), says "similar homes nearby rent A-B (n homes)" with n of 3 or more and "homes like this in the area usually rent A-B"
  with fewer, and never "worth". The chat gets the line in the tenant's language (en, rw, fr, sw, ar) and the model may repeat only
  those numbers: the number guard (`guardDriverText`) refuses any other.
- A shortlist reason "a good price for the area" (`goodPrice`) exists only when the verdict is `good_deal` and not the too-good tail.
- The page hides each element cleanly: no saved model, a nightly or non-RWF listing, a read slower than 2.5 s, or no broker yes in 72 h
  shows nothing. Nothing on the page writes.
- `src/lib/trust/trust-pure.ts`: `isCheckedRecently(confirmedAt, now)` is the only definition of "Checked today" (72 h).

## Keep or kill (review each quarter, with the pricing review)

| Number | Target | Reading |
|---|---|---|
| Chats per 1,000 TikTok views | up from today's ~0 | price line + free-viewing line on `/k` should lift it; judge on 10 homes with the line vs the previous 10 |
| Viewing booked per chat | up | the free-viewing line in the first offer |
| Homes found taken after a broker's yes | down | Checked today + tiers |
| "Is this a scam?" in chats | down | count the phrase in WhatsApp chats |

Kill any element that moves none of these in a quarter.
