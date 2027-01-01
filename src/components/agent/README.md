# Agent — the Kigali rental agent (`/find`)

A tenant describes the home they need; the agent reads it, searches real Mkan
homes, groups near-identical ads, ranks what fits and prices the move-in — and
shows every step as it happens — the Claude iOS app's way (2026-11-07): finished steps fold into one row, the
step running now has a live row, an orange line says it is working, and its questions come on one card.

The panel renders `AgentEvent` rows. A step with no row did not happen; the
agent never animates work it is not doing, and never calls a home available
or booked without a person's confirmation.

## Flow

```
sendAgentMessage (server action) ──► AgentTask(RUNNING) + startTurn: the turn begins at once (after(turn.done)),
                                     and the send waits ≤ 6 s for its first reply — a normal turn's cards come
                                     back in the send's own response, no poll needed
runTurn: requirements_extracted (Groq skipped on taps) ─► search_done ─► dedup_grouped ─► filtered ─► ranked
         ─► needs_confirmation (uncertain) + the shortlist reply (cards visible, still RUNNING)
         ─► broker asks ─► shortlist_ready (+ `ms`, the server's clock) ─► DONE / WAITING
         a few nights → "monthly only" + Show monthly homes: no search, no demand, no broker (monthly rentals only)
         no stay type → searched as monthly rent, no broker asks, the budget offered under the cards
         no reply in 15 s → the error reply (+ Try again); everything the turn writes after it is dropped
client: the message shows the moment it is sent. GET /api/agent/task?id=&v=<version> every 800 ms → 2 s while
        RUNNING; 10 s → 30 s → 60 s while WAITING, only with the chat in view (the bubble's panel open) and for
        30 min at most; paused while the tab is hidden; 204 when the version is unchanged.
chats:  /find?c=<id> opens a chat (reload, back and forward work); a bare /find is a new chat. The bubble
        reopens this browser's last chat (localStorage pointer, 3 days). ☰ lists every chat of the profile.
```

## Who a chat belongs to

`AgentProfile` (`profile.ts`). A browser is its httpOnly `mkan_agent` cookie — `<uuid>.<issue day>`, the uuid
stored only as a sha256 (`keyHash`), set for a year when it is new, rotated or 30+ days old. Not on every send:
a Server Action that sets a cookie makes Next re-render the whole current page into its response. Signing in attaches the browser's profile to the
account, or folds it into the account's profile from another device (chats move, memory merges). A profile
with a `userId` opens only with that session: after sign-out the browser gets a fresh cookie and an empty
profile. Reads (page render, poll) never write; writes (actions, the chat list) adopt pre-profile tasks
(`sessionKey` = the raw cookie), merge, create and rotate.

## Files

| File | Role |
| --- | --- |
| `requirements.ts` | Zod schema + deterministic en/ar/rw reader, merge, missing hard field |
| `reader.ts` | The reader: Claude Haiku 5.5 first (structured output — a flat, fully required `ReaderOut`, every value range-checked here), Groq with what is left of the 3.5 s budget, then the rules. Reads the screen as [h1]…[h6] (`like` / `notLike`), landmarks (`near`), must-haves, move-in, USD, memory continuity, `intent` (search / question / other) |
| `llm.ts` | Groq free-tier reader (`openai/gpt-oss-20b`) — the fallback; a place it names counts only when the message names it |
| `claude.ts` | The capped Claude client: `ApiSpend` ledger (priced from `usage`), $15/month (`AGENT_API_CAP_USD`), daily pacing, 429/5xx cooldowns, a 402 or a `capped` row stops every instance |
| `writer.ts` · `knowledge.ts` | Claude writes the reply and one "why this home" per card from facts with no money and no dates; answers renting questions from `knowledge.ts` (built from the cost constants and the areas). `guardText` drops any piece with a number not in the facts, a price, an "available" without a broker's yes, or the wrong script — the template stands instead |
| `memory.ts` · `feedback-actions.ts` | What the agent remembers (sticky search fields, ≤10 sanitized notes, liked / dismissed / seen homes) — written after each turn from a trusted reader only; ♥ / Not for me / Check availability / the Memory view's edits |
| `welcome.tsx` · `app/api/agent/welcome` | Welcome back: the remembered search as one tap, and homes listed since the last search |
| `saved-view.tsx` · `memory-view.tsx` | ☰ → Saved homes (the site's favorites) and ☰ → Memory (change, remove, forget) |
| `amenities.ts` | A TikTok video's features → `Amenity` values, furnishing, parking, pets (the mirror writes them onto leads) |
| `cost.ts` | Short stay (nights + 12% fee) · month in a nightly home · Kigali broker terms: the ad's own deposit / commission / viewing fee when the lead reader found them (each line `source: "ad"`), else the typical 3 months + ½ deposit + 25–30% commission + 5k viewing (`"typical"`); months up front only ever come from a broker, at booking (`monthsInAdvance`, deal.ts); an owner's post or "no commission" has no commission line; water and electricity are status lines (included / paid separately / not stated) |
| `rank.ts` | Duplicate grouping, hard filters, scoring with reasons. A stated furnishing, home type (apartment / house / room; studio = 0 bedrooms), "water included" or "no commission" drops only homes known to be the opposite — an ad that is silent stays, ranked lower, with `ask` ("ask the broker"). Purpose: family 2+ bedrooms and houses, study campus / rooms / cheaper, work the business areas. A lead is placed by its `Location.neighbourhood` / `sector` zone slug (its centre scores areas and "near"), else its address text |
| `search.ts` | Prisma query over published RWF Kigali homes → candidates; shortlist cards. Airbnb imports (`source = AIRBNB`) are excluded — the agent shows broker leads and hosts' own homes only |
| `run.ts` | One turn, writing the trace. `startTurn` runs it at once and says when its first reply is written (`shown`); a 15 s deadline answers with the error (`appendReply`) and a write gate drops the turn's later writes |
| `actions.ts` | `sendAgentMessage` (starts the turn, waits ≤ 6 s for its first reply, returns the task view; 30 turns/hour counted in SQL), `getAgentTask` (page render) |
| `scripts/agent/latency.ts` | `pnpm agent:latency [--days=N]` — every turn split by its trace rows (start, reader, search, cards), p50/p90 and the slowest |
| `task-view.ts` · `app/api/agent/task/route.ts` | Cookie-scoped task loading, stuck-turn recovery, and the GET poll (`pollTask`: one head read, 204 when `version` holds) |
| `fields.ts` | Client-safe requirement constants (district codes, clearable fields, `roundPrice`) — keeps zod and the parsers out of the browser bundle |
| `content.tsx` · `header.tsx` · `turn.tsx` · `composer.tsx` · `suggestions.tsx` · `use-stick-to-bottom.ts` | /find UI mirroring ChatGPT on iOS — chat bar (☰ · Mkan start-aligned · new chat · ⋯ guided search / delete), greeting mid-screen with starter cards; a grey round `+` beside a grey pill composer ("Ask anything", a mic that dictates into the box, one black button: send, or a stop square while a turn runs — no voice conversation; Mkan always answers in the chat), Claude's user bubbles (a 5% tint of the text colour, 85% wide), agent text as light markdown (`Prose`: bold, bullets, steps, heads) with copy / 👍 / 👎 / share / ⋯ search again, scroll that sticks to the bottom only when the reader is there. The ☰ drawer: bold Mkan, round tiles (Saved · Memory · Homes), bold day heads, a floating black ✎ Chat pill |
| `shortlist-card.tsx` · `card-sheet.tsx` | Homes as a swipeable inline card row; a tap opens a bottom sheet (cost breakdown, reasons, viewing booking, listing link), loaded on first tap |
| `clarify-card.tsx` | A vague first message (no place, size or budget) missing 2+ of home / furnishing / purpose (the stay is never asked — monthly only): run.ts answers a `clarify` message and the docked question card asks them all — home (Apartment recommended), furnishing (Unfurnished recommended), purpose (no recommendation: it is the tenant's). The answers picked so far travel with a message typed in the composer instead (`onDraft`) |
| `wizard.tsx` · `areas.ts` | The guided search (+ in the composer, ⋯ Guided search, the starter card) on the docked question card: where (Gasabo · Kicukiro · Nyarugenge, each naming its neighbourhoods, or anywhere) → what home → monthly budget (each priced to move in, cost.ts); "Show homes" starts a new search with exactly the picked fields. Bedrooms, bathrooms, furnishing and the rest come through "Other" or the refine chips under the homes. `areas.ts` holds the neighbourhoods and the centre / business / university areas |
| `activity.tsx` · `activity-pure.ts` | The agent's work as the Claude iOS app shows it (2026-11-07; colours sampled from its screenshots — `kun/.claude/handoff/reverse/claude-ios-chat/TEARDOWN.md`). The finished steps of the latest turn fold into one grey row — "Read your message, searched 120 homes, ranked 8…" with a `+8 −112` badge (homes on the list · searched homes that did not fit) — that opens the trace: "Understood: …" (the reader's fields — the model's own thinking stays off), then one line per step with its time. The step running now gets a live row with its name shimmering (read · search · widen · the writer while the cards are up). Under a running turn, the orange line: three tumbling dots and a word that claims no action ("Weighing it up…", eight per language, every 2.5 s), the seconds from 3 s, broker checks still running in blue; screen readers hear "Working" once. A WAITING turn ends on "Asked brokers about N homes". `turnActivity` reads only `AgentEvent` rows — a message sent after the last turn began shows no rows until its own arrive |
| `question-card.tsx` · `questions.ts` | Every question the agent asks, on one card shaped like the Claude iOS app's: "‹ 1 of 3 ›" and a round ×, the question large, options with a grey line each and a blue ✓, "Other" typed in the card, a black "Next →" / "Submit" that stays grey until the question in view is answered (the chevrons skip; a skipped question stays unset). `dock` takes the composer's place over a veiled chat (the guided search; the agent's clarify, until × leaves a "3 questions ›" row that reopens it; the panel's Esc closes the card before the panel); `inline` is a single tap-to-send question (`AskCard`, Refine's budget offer). Keys: 1–n, Enter, ←/→ (mirrored in Arabic), Esc. A submitted card sends its words, its exact fields and `answers` (kept on the user message, `coerceAnswers` on the server) — the tenant's turn is drawn as the card again: each question in grey, the answer under it |
| `relax.ts` · `refine.tsx` | No dead ends: when nothing fits every detail, run.ts tries each single widening and the cumulative ladder (neighbourhood → its district, area, home type, bathrooms, furnished, budget +30%, all Kigali) in parallel and keeps the fewest-changes attempt; the reply names each change. After a shortlist, `Refine` offers the budget (when the search ran without one) and one-tap follow-ups — cheaper, more bedrooms, furnished, anywhere |
| `use-agent-task.ts` | Shared conversation state + polling for /find and the bubble; the sent message shows at once (a stand-in task with no id for a new chat), chats load over GET; `open(id)` / `reset()` keep `?c=` and the bubble's last-chat pointer in step, `popstate` follows back and forward; `active` (the panel open) gates WAITING polls |
| `profile.ts` | `resolveViewer({ write })` — the profile behind the cookie and the session; `ownedBy(viewer)` is the `where` every task query uses |
| `memory.ts` | The `AgentProfile.memory` shape: sticky search fields, short notes (phones and emails stripped), liked / dismissed / seen homes; `mergeMemory` for sign-in |
| `chats-sheet.tsx` · `chat-list.ts` · `chips.ts` · `app/api/agent/chats` | The ☰ sheet: New chat, chats by day (Today / Yesterday / Previous 7 days / Older, the viewer's own days), inline delete, a sign-in line for anonymous chats; titles from the search's chips, else the first words. z-60, above the bubble panel |
| `bubble/bubble.tsx` · `bubble/panel.tsx` | The floating chat on home / search / listings / travel / help, launched by the hogwarts robot mark (`public/illustrations/robot-fill.png`, through the optimiser); same task as /find, expand → /find. The page behind it stays as it is (until 2026-10-24 it was sent to /listings and re-filtered — a page render and a grid of image resizes per change, and the sends queued behind it); the panel's chunk is warmed when the page is idle |

## Rules

- Monthly rentals only (Abdout, 2026-10-24): no nightly home reaches the agent (Airbnb imports are left out), so a
  few nights — a night count or a nightly price — get one honest line and a one-tap "Show monthly homes". Any bare
  figure is a month's rent.
- The model reads the tenant and writes words. Numbers, filters, ranking and money are code, and every written piece passes the guard.
- Claude spends only the Max plan's included API credits (D-20261021-included-api-credits-for-find): `AGENT_ANTHROPIC_API_KEY` (never `ANTHROPIC_API_KEY` — that switches on the uncapped report triage), `AGENT_API_CAP_USD` (15), `AGENT_CLAUDE=off`, `AGENT_CLAUDE_MODEL`, `AGENT_WRITER_LOCALES` (en,ar), `USD_TO_RWF` (1450). Kill switch without a restart: insert an `ApiSpend` row with lane `capped` for today.
- Quality gates: `pnpm agent:eval` (45 golden reader cases, Claude vs Groq vs rules; gate ≥ 90%, never worse than the rules, p95 ≤ 2.5 s) and `pnpm agent:eval-writer` (guard pass rate + ar/rw samples for a person). E2E: `tests/e2e/find.spec.ts` against a dev server on a Neon **test branch** only (`AGENT_E2E=1`).
- Retention: `/api/cron/agent-retention` (03:00 UTC) deletes anonymous profiles idle 180 days with their chats.
- `Listing.lastAvailabilityConfirmedAt` is stamped by imports, so it is **not** a
  confirmation. Only a broker's answer (phase 2) makes a card "confirmed".
- Every string lives under `agent.*` in en/ar/rw.
- The tenant's own taps (👍 / 👎, saves) are `SILENT_EVENTS`: kept for counting, never drawn, never part of
  the poll's version or its 60-row window.
- Env: `GROQ_API_KEY` (optional — without it the rules reader runs alone), `GROQ_AGENT_MODEL`.
- Where it runs: one Cloudflare container in Eastern North America (`wrangler.jsonc` `constraints.regions: ["ENAM"]`),
  next to Neon (us-east-1) — `/api/health?detailed=true` shows the placement, DB latency and event-loop lag. Prisma
  uses `PrismaPg` over TCP with a bounded pool (connect 5 s, idle 60 s, query 15 s; `src/lib/db.ts`).

## The chat funnel — sell a viewing, not a list (2026-11-21)

Read from every real chat (`docs/chat-funnel.md`; the public page is `content/docs-*/chat-funnel.mdx`): 60 days,
44 people → 42 shown homes → 11 picks → 4 broker yeses → **0 viewing times**. The chat now has one job per stage
(understand → show two → ask the broker with two times → book), and stays autonomous (Abdout, 2026-11-21): no
hand-off and no promise that a person will reply. What it says instead is true: a Mkan person goes to every viewing.

Phase 1, inside the existing pipeline (live with the next deploy):

- **Search keeps the brief** (`rank.ts`, `search.ts`, `requirements.ts`). The top of a price range is the ceiling.
  Every place listed is kept. Shops, business rooms and nightly stays never reach a monthly search.
- **WhatsApp never re-searches the same brief.** A restated brief gets a one-line "same homes" answer. A brief with
  no budget asks for it once, before any list. A known budget is never asked again, the generic
  "area, size and budget" line included.
- **A list that reads like WhatsApp** (`whatsapp-format.ts`). Two homes, not three. Each home is also sent as a native
  photo (`sendMedia`; `MKAN_WA_MEDIA` is on by default, and the text goes out even when a photo fails). The long tail
  is sent once per chat. One language per message, and the last message is never sent again.
- **"Talk to someone"** is answered, never refused. The reply says a Mkan person meets the tenant at the house and
  offers two free times. It posts no #mkan card and makes no promise. The home-answer writer may no longer refuse.
- **Taken → next.** A taken pick gets the next two homes at once (the list is reordered, so "1" checks the next one).
  A broker's "taken, but I have another…" is kept on the asking chats and answered with a request for its photos
  and rent (`broker-reply.ts`, `broker-home.ts`).
- **Brokers.** The availability ask offers two viewing times ("Is it free? Could we view it A or B?"), and a yes
  that names a time is kept. Cadence (pinned by tests): one message per broker per day, never the same home within
  72 h, at most three asks a week.
- **Personal chats.** A chat where a person talked long ago and the agent never did is marked personal and left
  alone (STOP and START still work). Mkan's own person writing from their phone is never taken for a tenant.
- **First contact (2026-11-22).** The line is also Abdout's own phone, so the bot speaks only to someone about housing.
  `contact-kind.ts` labels each new writer — tenant, broker, landlord, personal, vendor or unknown — from the new lines
  and the chat's earlier lines on both addresses (Abdout's own typing included), rules first (`contact-kind-pure.ts`),
  then one Haiku call (lane `agent-classify`) for what is ambiguous. Tenant and landlord get the normal turn; broker goes
  to the broker path; personal, vendor and unknown get silence (no reply, no "please type", no card). A bare greeting
  is unknown and is read again when they write more. Our own surfaces (a K-code, `ref:`, ` s:`, mkan.sd) are always
  tenant. The label is kept in WaState `kind:<address>` as `{kind, why, at, source}` (never message words). Hand
  controls: `pnpm wa:personal set <address> <kind|clear>` (wins over everything), `list-kinds`; the personal list and
  `Broker.phones` still win over a guess. Proof: `pnpm wa:classify-backtest --dry` (masked, no text, no sends).

Proof: `pnpm agent:eval-chat` (`scripts/agent/eval-chat*.ts`, `tests/agent/eval-chat-score.test.ts`). The masked real
chats (18 WhatsApp with both sides, 28 web) are scored on eleven checks: budget, commercial homes, repeated lists,
budget re-asks, refusing or promising a person, unanswered questions, language flips, viewing-slot offer, plural.
- `--baseline` scores the old line's real replies for free.
- `--replay` drives each chat through `handleTenantWhatsApp` on `EVAL_DATABASE_URL`, a Neon test branch distinct
  from `DATABASE_URL`, with sends locked.
- `--print` shows each replayed chat.
- `--driver=on|off` sets the driver.

The spend per lane is printed at the end of a run. On the 18 WhatsApp chats: old line 76.5%, Phase 1 84.4%,
driver 98.6%.

## The conversational driver — WhatsApp (2026-11-21, `MKAN_DRIVER=on`; off by default)

The Phase 1 turn (reader → search → template) is a search box in a chat skin. With `MKAN_DRIVER=on` a WhatsApp
tenant message is ONE Claude tool-use turn (`driver.ts`, Sonnet 5.5 — `AGENT_CLAUDE_MODEL` overrides, `AGENT_CLAUDE=off`
kills it, spend lane `agent-drive` under the same monthly cap) that sells a viewing: it sees the chat (both sides),
the brief, the homes shown, pending broker asks and the viewing state, calls tools, and writes one message.

```
whatsapp-chat.ts (after STOP / "are you a bot?" / a viewing already being arranged / a deal's next step)
  └─ driveTurn: appendUserMessage ─► driver-loop.ts converse (≤4 tool rounds, then a call with no tools; a refused
     message goes back with its reason ≤2×; AGENT_TURN_DEADLINE_MS − 2 s) ─► tools in driver.ts:
       update_brief · search_homes (searchKigali + rankCandidates + relax; never homes already shown, never past the
       budget, never a shop) · show_homes (≤2, the Phase 1 list + native photos, becomes AgentTask.shortlist so "1"
       still picks) · answer_from_listing (writerFacts) · check_availability (askAvailabilityFor, in parallel) ·
       offer_viewing_slots (viewing-loop offerSlots + openViewingAsk) · book_viewing (deal.ts proposeViewing)
     ─► guardDriverText (driver-pure.ts): no number a tool or the tenant did not give, no link, no "available" without a
        broker's yes, no "can't connect you", no promise that a person will reply, no claim to be human, no budget
        re-ask, same script as the tenant, no sentence already sent in the chat
  └─ API off / capped / slow / failed with nothing done: the message is taken back out of the chat and the Phase 1
     path answers, unchanged. Failed after a tool acted (homes shown, a broker asked): it still answers, from what the
     tools did — a broker is never asked twice.
```

Every tool call is an `AgentEvent` (search_done, shortlist_ready, availability_asked, viewing_proposed, requirements_extracted
with `reader: "driver"`), so the /find panel and `mkan:read` keep working. Web /find stays on the Phase 1 pipeline.
Eval: `pnpm agent:eval-chat --replay --driver=on --print` (spend per lane is printed at the end).

## Broker sends — who may reach a broker (2026-11-01)

A broker is asked about a home **only** for a real WhatsApp tenant who picked it — a digit, or
"yes" under a ref's home — while WaState `broker-sends` is `gated` (`broker-sends.ts`, flipped
with `pnpm wa:brokers off|gated`, no deploy; a missing row reads as `off`). A browser on /find
never reaches a broker: its "Check availability on WhatsApp" opens the same chat on the line
(`ref:<task>` + `K<id>`). The team's own numbers (`pnpm wa:brokers test add …`) run the whole
chat; their picks become 🧪 TEST cards in #mkan. While `off`, a tenant's pick is a #mkan card a
person acts on, the line answers no broker reply, and queued broker rows are skipped.

Why: until 11-01 every monthly search asked the broker of each home it showed, an empty one asked
8 area brokers, and the hourly cron asked the same broker about the same home again every day —
129 messages in a week reached 26 brokers, 97 of them with no WhatsApp tenant behind them.

Each broker number also has a budget in the outbox (`scripts/wa/outbox-pure.ts`): one message a
day (an availability ask and a demand ask used to make two), three asks a week (`broker-week`),
a 14-day rest after two unanswered in a row (`broker-resting`), and a queued ask expires after
18 h. "stop", "please stop", "you keep sending", "wrong number", "ntimwongere" opt out — from a
poster outside the directory too.

## Broker loop (phase 2) and viewings (phase 3)

```
tenant picks ─► availability.ts askAvailabilityFor: the gate (broker-gate.ts) — else a #mkan card
             └─ requestConfirmations: one WhatsApp per broker, as Mkan: their first message says
                who we are and how to stop; later ones are short and name the tenant's need, in
                Broker.preferredLanguage (EN/FR/RW) — worded at send time (askBodyNow).
                BrokerRequest per home (24 h, sha256 token), task WAITING
             └─ asked about this home in the last 14 days? a pending question is joined
                (channel "joined"); a silent or "rented" broker is not asked again
broker types "yes" / "taken" (broker-inbox.ts) — or, for asks sent before 10-27, taps /b/<token>
             ─► Available (+ up to 3 times on the form, Kigali time) | Rented
             └─ applyAnswer: every pending question about the home answered,
                every waiting task's card + panel updated, lastAvailabilityConfirmedAt set;
                until 10 deals are paid a yes starts a direct intro (deal-intro.ts: the tenant
                and broker get each other's WhatsApp once the broker agrees the terms); after
                that, or with no answer in 24 h, Mkan stays in the middle: the WhatsApp tenant gets the deal sheet (deal.ts sendDealSheet — rent, the
                move-in total, commission, viewing free because Mkan pays it, water and
                electricity, next steps) and is asked when they can come; MKAN_VIEWING_REP
                (Osman) gets a 🔑 #mkan card with both chats
WhatsApp tenant names a time ("tomorrow 10am", "ejo saa yine") ─► viewing-loop.ts settleViewingTime (2026-11-22):
                the line settles it itself — Mkan's person must be free (MKAN_VIEWING_HOURS/DAYS, the 90 min gap,
                `off` days), else the nearest free time goes back; the broker is asked (a home nobody confirmed
                yet is asked "is it free?" first and the time kept); their yes books it, another time goes to the
                tenant. Both get a short confirmation in their language (time, pin or area, "Osman from Mkan will
                meet you there"); Abdout gets an FYI. The 📅 #mkan card remains only as an FYI when the line may not
                (MKAN_VIEWING_AUTO=off, sends paused, a team number, a web tenant). A broker with no agreed share is always booked: the booking message asks for Mkan's share in one line)
(only for those fallbacks) a person books it ─► `pnpm deal:book --task … --listing … --at … [--advance=3 --deposit=1
                --commission=10 --water=yes --power=no --lease=12 --move-in=YYYY-MM-DD]`:
                ListingVisit (tenant + broker + rep) and a Deal priced on what the broker
                said; the terms go on BrokerRequest.terms and on the home (termsSource
                BROKER, the next tenant's card shows them as stated); the tenant's
                confirmation restates them. Reminders 24 h + 2 h before, "how did it go?"
                3 h after (hourly cron); `pnpm deal:status --status=signed` → home lost,
                broker PARTNER
web tenant picks a time + name + phone + consent ─► new token → broker "confirm" message
broker confirms ─► ListingVisit(Scheduled) — the only place a viewing is booked;
                   the broker sees the tenant's name and phone only now
after the time ─► tenant taps how it went ─► ListingVisit outcome + notes
cron /api/cron/broker-requests (hourly) ─► unanswered after 24 h = NO_REPLY → a DIFFERENT broker
                                          linked to the home is asked, only for a gated tenant who
                                          wrote in the last 72 h; when none is left the WhatsApp
                                          tenant is told "no reply". Also fails stuck turns.
```

| File | Role |
| --- | --- |
| `broker.ts` | request creation + dedup (batched), `pickBroker` (14-day gap), answer fan-out, expiry → a different broker, the 🔑 viewing card, stuck-turn sweep |
| `broker-message.ts` | the exact words a broker receives, as Mkan (tested): intro once, then short asks; EN/FR/RW |
| `viewing-loop.ts` | `settleViewingTime`: the one call both sides of a viewing time make (the call contract is at the top of the file); `follow-homes.ts` finds the next best homes from a chat's brief |
| `quiet-nudge.ts` · `quiet-nudge-pure.ts` | the line's own follow-ups to a quiet tenant: a new home or one question after ~20 h, a soft close after ~3 days, never more than 2, never after STOP / a human hold / personal |
| `deal.ts` · `deal-pure.ts` · `scripts/agent/deal.ts` | from a yes to a signed lease: the deal sheet, viewing times in the tenant's words, the 📅 card with the terms to ask, `deal:book` / `deal:status` / `deal:list`, reminders; the words are pure and tested (EN/AR/RW) |
| `broker-sends.ts` · `broker-gate.ts` | the `broker-sends` switch and the team's numbers (WaState); the pure gate: WhatsApp tenant, not a team number, sends `gated` |
| `home-ref.ts` | a TikTok post's code ("K5808") → that home's exact search; the turn pins it first (`pin`) |
| `home-path.ts` + `app/[lang]/k/[ref]` | Mkan's own page for a broker home (`/en/k/K5808`): photos, facts, move-in cost, "Check availability on WhatsApp"; `forTenant` sends every tenant link to a broker home there and blanks the broker's handle (task-view, welcome, saved list) — never the broker's ad, handle or number (2026-11-01) |
| `whatsapp.ts` | Outbound WhatsApp: with `MKAN_WA_OUTBOX=1` every message is an `OutboundMessage` row the outbox drains (`wa-outbox.ts`, run on events via `kickOutbox` plus backstop ticks — see `cf/crons.json`, daily cap `MKAN_WA_DAILY_CAP`, default 40); otherwise a #mkan card with a wa.me link (`SLACK_BOT_TOKEN`) |
| `whatsapp-chat.ts` | Tenants chatting on WhatsApp: `handleTenantWhatsApp` runs the same turn for a phone (profile `sha256("wa:<digits>")`), digit picks, `ref:` hand-off, auto opt-in for demand alerts |
| `whatsapp-format.ts` | Pure: the turn as one WhatsApp message (3 homes, numbered options, /find link), `readPick`, `waLang` |
| `append.ts` · `availability.ts` | The message append and the "check availability" loop, shared by the web actions and WhatsApp |
| `wa-link.ts` | Mkan's WhatsApp number and the /find ⋯ "Continue on WhatsApp" link |
| `wa-tenant.ts` | `answerTenant`: the guardrails, "typing…", the turn, the send; `noteFromMe` (a person took the chat over) |
| `wa-outbox.ts` | `runOutbox`: the outbox drain, run on events (`kickOutbox`) + backstop ticks (sends under the caps, broker replies, missed tenant messages) |
| `wa-state.ts` | The bridge's small state in `WaState` (seen ids, STOP list, human holds, lease, streak) |
| `broker-actions.ts` | broker answer/confirm, tenant choose/outcome |
| `broker-answer.tsx` + `app/[lang]/b/[token]` | the broker's one-tap page (noindex, no account) |
| `viewing.tsx` | the tenant's viewing panel on a card |

**Supply for the loop:** `pnpm crm:tiktok-mirror --apply` mirrors Twenty TikTok homes (monthly,
with a broker phone) as **leads** — `draft`, unpublished, `source TIKTOK`, `ListingBroker` rows.
They appear only in long-stay `/find` results, labelled with the broker's handle and linking to
the ad; public search, listing pages and the sitemap never show them.

Plan of record: the Kigali rental agent plan (2026-10-17), from the "Kigali Rental Chatbot Plan" discussion.

### The viewing time at the pick (relay path, `pick-time.ts`)

A pick that waits on a broker (WhatsApp digit, the driver's check, "Check K1234 for me", /find's card) also asks the
tenant when they want to see it; the broker ask never waits for the answer. The time is kept on the request
(`BrokerRequest.need.wantedAt`) and the ask names it when worded at send time (`carriedAt` once sent). The broker's
yes makes it the tenant's time: `prepareDealSheet` settles it like any other (`settleViewingTime`) and it is booked
at once. There is no one-tap `deal.book` decision on /monetize any more (removed 2026-12-09, databayt/mkan#128);
`withdrawPickDecision` only clears one left over from before. `pnpm deal:e2e` steps 2–4 walk it on the team's test number.

### Who meets the tenant — `MKAN_VIEWING_MODE` (2026-12-09, databayt/mkan#128)

0 viewings were ever booked: the broker said a home was free, the tenant named a time, and the line asked the broker a
SECOND time to confirm it (125 of 143 asks went unanswered in 8 days). Now:

```
broker says the home is free (AVAILABLE, respondedAt ≤ 72 h) ─┐
tenant names a time inside MKAN_VIEWING_HOURS / DAYS ─────────┴► bookViewing (deal.ts, the one path)
   ├─ the tenant: "Viewing confirmed … you meet the broker <name> <number> there"   (phrasebook-pure.ts freeBookingConfirmed)
   └─ the broker is TOLD, not asked: time, the tenant's name + number, "reply with another time if it doesn't work"
the broker later: another time ─► countered (the tenant is asked, the booking stands; their yes re-books it)
                  "taken"      ─► taken (visit Cancelled, deal LOST, applyAnswer RENTED tells the tenant + offers the next best)
                  a bare yes   ─► nothing (never books twice)       WaState `viewing-booked:<number>` holds the mark
```

- `free` (default): the broker meets the tenant alone. Mkan's person's gap (`MKAN_VIEWING_GAP_MIN`), `off` days and
  own viewings are skipped; `MKAN_VIEWING_HOURS` / `MKAN_VIEWING_DAYS` still apply. No Mkan fee, terms or share wording in
  the confirmations; a booking needs no agreed share. A broker yes older than 72 h (or none on record) is asked as before.
- `rep`: today's behaviour — Mkan's person goes to every viewing, the broker is asked to confirm, the share rule applies.
- `MKAN_FREE_UNTIL_VIEWINGS` (20): `freeThreshold(bookedLast30d)` → `{limit, booked, reached}`. The 20:00 schedule message
  reports it; nothing switches by itself — the owner decides when to charge.
- Day 7 after the viewing (`deal.ts tookItAsks`, hourly with `viewingReminders`): the tenant is asked "did you take it?"
  once (label `tenant-day7:v<id>`, mark `day7`); their 1 / 2 (`whatsapp-chat.ts`, `tookItFor`) closes the deal SIGNED
  (no share asked in free mode) / LOST through `setDealStatus`, which writes the deal-event step.
- Reminders (24 h, 2 h) and the 3 h "how did it go?" are unchanged. The `deal-event` feed lines to `MKAN_REP_WHATSAPP`
  are FYI only: nothing waits for him.

### The line's voice and care for brokers (2026-12-09, Track E)

**Tenant side** — the line texts like a person who knows Kigali, not a form:

- `DRIVER_SYSTEM` (`driver-pure.ts`) is written in a casual voice with few-shot examples: ONE home first, honest about
  what is not known, the free-mode wording (the broker meets you; no Mkan fee). `driverSystem()` adds a rep-mode note.
- `guardDriverText` refuses the tells in `tells-pure.ts` (menus, "I'd be happy to", stacked emoji, headings, "As an AI")
  and anything over 300 characters; a refused draft goes back with its reason, as before.
- Pure modules, all unit-tested: `tells-pure` (what reads as a bot), `honesty-pure` (never say free / rented / booked
  that a broker did not say), `home-line-pure` (the one-line home), `typing-pure` (typing delay by length) and
  `home-visuals` (the video, then the line). `wa-tenant.ts` sends the video first, then the line after the typing delay.
- The phrasebook, deal, quiet-nudge and `whatsapp-format` lines are rewritten the same way; the two broker answers that
  reach the tenant (`brokerAnswerMessage`, `takenNextMessage`) have no menu left. The quiet nudge and the after-viewing
  offer name ONE plain home with no K-code, so a "yes" relies on the driver searching again from the brief.
- `seedNumber` hashes better, so two chats rarely get the same wording.

**Broker side** (`broker-care-pure.ts`, pure and I/O-free; `broker-message.ts` words it):

| Rule | Value |
| --- | --- |
| Hours | 08:00–19:00 Kigali, Monday to Saturday; Sunday only if the broker wrote that day (`nextSendAt`) |
| Per day | 2 messages to one broker (`MAX_PER_DAY`); what the cap holds back waits, never expires |
| Batch | all pending asks of one broker, from any number of tenants, are ONE message (`planBatches`); nothing leaves until the oldest is 2 h old (`SETTLE_MS`) so same-morning asks fold |
| Follow-up | one per home, after 6 working hours (`FOLLOW_UP_AFTER_WORKING_HOURS`); none after taken / no / free |
| Rest | two unanswered asks within 7 days → no ask for 7 days; `restRankPenalty` (30) lowers their homes in the ranker |
| Opt-out | `readsOptOut`: stop in en / rw / fr / sw / ar, permanent |
| Words | value first, "free for them?"; the first message to a number says who we are and that stop stops us; thanks when a viewing is booked; a monthly digest of the clients their homes brought |

Simulated week (`tests/agent/broker-care.test.ts`, six broker shapes, 34 asks): **34 messages before, 12 after**; never
more than 2 a day, never outside the hours, never on a Sunday, never about a closed home or after STOP.
Not wired: `planBatches` / `mayAsk` and `restRankPenalty`. **What really runs is the outbox** (`scripts/wa/outbox-pure.ts`):
one new ask a day and three a week to a broker, 14 days of rest after two unanswered, at most two unanswered messages a
day, and nothing we start on a Sunday. Answers, bookings and "taken" always go (databayt/mkan#153).

## Abdout in the loop — the first 10 deals (2026-11-15)

Abdout's call: everything stays automatic, **no approvals**. He watches every deal and goes to every viewing
with the tenant until 10 deals are PAID; then the feed folds into the 20:00 day line.

```
any deal step ─► deal-event.ts dealEvent(step, ctx)          (one call per step, never throws)
                 ├─ loop-feed.ts  one line to MKAN_REP_WHATSAPP (live while paid < 10; MKAN_LOOP_FEED=live|digest|off)
                 └─ src/lib/crm   a CrmOp for Twenty, the CRM of record (see src/lib/crm/README.md)
steps: PICKED · BROKER_ASKED (availability.ts) · BROKER_YES / LOST taken (broker.ts applyAnswer) · TIME_PROPOSED
       (viewing-loop.ts) · VIEWING_BOOKED (deal.ts bookViewing — the one booking path) · VIEWED / SIGNED / PAID /
       LOST (deal.ts setDealStatus — rep words, deal:status, /monetize, the Twenty webhook) · STALLED (quiet-nudge,
       failed-handoff). Key: "<taskId>:<listingId>" from the pick to the payment (deal-event-pure.ts dealKey).
07:00 / 20:00 Kigali ─► api/cron/loop-schedule: today's / tomorrow's viewings, each with the time, home, meeting
       point, tenant, broker, terms to confirm, Mkan's 10% share, a Google Calendar link, three questions to ask
       the tenant and the close words; an empty day still gets a line; Sunday 20:00 adds the week's numbers.
       2 h before: a reminder; 3 h after: "How did K5811 go?" (deal.ts viewingReminders).
       Tenant and broker are each reminded 24 h and 2 h before (deal.ts); the broker's asks for the exact place while it is
       missing. Both stay under the send cap's exemption while fresh, and neither is queued in quiet hours.
his words (rep-word*.ts, from MKAN_REP_WHATSAPP, en + ar): signed / paid / viewed / lost K… · deals ·
       take K… / back K… (pause / resume the bot on that tenant's chat, the 12 h human hold) · note K… ·
       cost K… 3000 (Deal.tripCost) · off 2026-11-20 | tomorrow · numbers (loop-numbers*.ts: each figure with
       what it means and when to act; the pivot gate is 20 real WhatsApp tenants and 1 viewing by 2026-11-29)
```

- In `rep` mode viewing times keep a gap for him between viewings (`MKAN_VIEWING_GAP_MIN`, 90) and skip his `off` days
  (WaState `rep-off:<day>`), inside `MKAN_VIEWING_HOURS` / `MKAN_VIEWING_DAYS`. In `free` mode (the default) he does not go
  and the broker meets the tenant alone, so only the hours and days apply.
- Messages to him skip the daily cap and may go 06:00–22:00 (`scripts/wa/outbox-pure.ts` `isRepLabel`); labels
  `loop:*` / `rep-*` are never sent twice.
- Nothing here runs until `MKAN_REP_WHATSAPP` is set.

## Unmet demand (2026-10-21)

A search with nothing that fits — or only widened homes — opens a `TenantRequest` (14 days) in
`demand.ts`. `pickBrokersForDemand` (`demand-pure.ts`) scores the `Broker` directory by district /
neighbourhood coverage, price band, stay, recency and answer rate. Brokers are asked only when a
WhatsApp tenant says yes to "want me to ask brokers around?" (`askAround`, 2026-11-01): the top 3
not asked in a week and not opted out get a `BROKER_ASK` (8 a day, on every empty search, before). A broker's sent home becomes a WEB
lead (`demand-actions.ts` `submitDemandHome`) matched to the chat at once. The tenant can leave a
WhatsApp number (`demand-card.tsx`); `pnpm crm:demand-match` (09:00, Hermes) matches every open
request against the day's new homes, alerts opted-in tenants and posts the #mkan digest.

Sends: `whatsapp.ts` `sendMessages` writes `OutboundMessage` rows. With `MKAN_WA_OUTBOX=1` the cron
drains them (`wa-outbox.ts`, `/api/cron/wa-outbox`: 40/day warm-up, one per broker per day, 08:00–20:00 Kigali,
STOP / HAGARIKA / ARRÊTE opt out); without it one #mkan card carries the wa.me links.

**Brokers answer in WhatsApp words (2026-10-22).** Abdout's own chats with ~20 Kigali brokers
showed it: a vague ask gets "How much?" / "Features&budget", homes come as an album plus a
"Kibagabaga / 2 bedrooms / Price: 300k" caption, never through a link, and a visit costs ~5k.
So `needSummary` names type (self compound / apartment / room), furnishing, neighbourhood,
budget, move-in and household. `broker-reply.ts` reads replies by rules, and
`broker-inbox.ts` (called from the outbox's reply poll) acts on them:

- an offer becomes a lead through `broker-home.ts` `createBrokerHome`, the same path as the
  form, with its photos copied to S3;
- a question gets the need in the tenant's words, once;
- photos without a price get "what's the rent, and where?";
- "yes" / "taken" anywhere in the reply answers an availability ask about one home, recorded like a
  tap on the form and thanked once; "budget?" gets the need, a bare hello gets one "is it still
  available?". A reply goes with the last question its number got, so an older ask never takes it.

**As Mkan (2026-11-01; "as the tenant" 10-27..11-01).** Brokers know who is asking: Mkan finds
tenants for Kigali brokers and brings them to the viewing — the ground for a shared commission.
The first message to a number introduces Mkan and says "just reply stop" (WaState
`broker-intro:<digits>`, set once a message is delivered); follow-ups say only what the tenant told
the agent ("They're looking for a 2-bedroom in Kibagabaga, up to 400k. It's for a family."). The
bot never says it is a person: "are you a bot?" goes to #mkan for one — from a tenant too, who gets
the truth and "person" — and the line's WhatsApp name stays Mkan. Queued asks are worded when they go (`broker.ts` `askBodyNow`), and
skipped when every home on them was answered meanwhile. Whoever posted a home we ask about counts as a
broker even when the directory has another number for them, so the tenant agent never answers one.

`brokerFitScore` favours fast repliers (`Broker.replyMinutes`). Brokers from those chats enter
the directory through `pnpm wa:chats` (`scripts/wa/chats.ts`, reviewed chats only, facts not
messages).

## WhatsApp chat (2026-10-24; on Cloudflare since 10-25)

Tenants message **+250780984777** and get the same agent, free (the agent's rules → Groq →
capped-Claude ladder; `AGENT_CLAUDE=off` keeps it at $0). No Mac in the path.

```
tenant WA → Evolution in the hogwarts container (instance "mkan", shared WhatsappBridge entrypoint)
          ─webhook→ www.mkan.sd/api/whatsapp/hook/<token> → wa-tenant.ts → runTurn in-process
          → reply → Evolution sendText via www.mkan.sd/__wa (cf/worker.js → WHATSAPP binding)
```

- The bridge: hogwarts' Evolution, reached only through mkan's Worker (`/__wa/*`, header
  `x-mkan-wa: MKAN_WA_BRIDGE_SECRET`); Evolution checks `MKAN_EVOLUTION_KEY`, mkan's instance token.
- A chat continues while under a day old; "new" starts another; a bare digit answers the last numbered
  question (a clarify option, or "check home N" → the broker loop, the tenant's consent).
- `/find` ⋯ → Continue on WhatsApp sends `ref:<task id>`: the phone's new chat starts from the web one.
- A search kept open from WhatsApp alerts that same number (`TenantRequest.phone` set on the turn).
- A broker's answer about a home the tenant asked on (WhatsApp words or the link) reaches the tenant on
  WhatsApp (`broker.ts` `tellWhatsAppTenants`, via `AgentProfile.waPhone`). Since 2026-11-07 a yes starts a
  direct intro until 10 deals are paid (`deal-intro.ts`); otherwise (the 2026-11-01 rule, Mkan in the
  middle) it never carries the broker's number: the tenant gets the deal sheet and is asked
  when they can come; tenant-facing titles pass through `scrubTitle` so an ad's own number is dropped too.
- Since 2026-11-06 each WhatsApp message is claimed once (`wa-state.ts` claimMessage — never lost, never
  answered twice), STOP stops every outbound message, a pick during a running turn waits instead of
  being refused, "how did the viewing go?" has a reader (`deal.ts` recordAfterViewing), and links to a
  chat are signed (`chat-link.ts`) so they open its homes read-only in any browser. Proven with
  `pnpm wa:e2e` (no sends).
- Rules (`scripts/wa/tenant-pure.ts`): reply only to messages a tenant sent (never a first message);
  a STOP is the whole message (`isTenantStop`: stop, please stop, stop messaging me, hagarika, arrêtez,
  توقف — never "stop sending me Kicukiro", which is a change to the search) and gets one reply naming
  START plus a #mkan card; START gets a welcome line, not a turn; a person at Mkan typing in the chat
  pauses the agent there for 12 h; a message the line reached late (> 15 min) is answered with "Sorry for
  the slow reply" first, one older than 12 h goes to #mkan; Abdout's own contacts never get a line from
  the bot; 20 replies/phone/hour, 120/line/hour.
- Nothing is lost on the claim path (2026-11-08): a claim another run holds is `held` (left unseen, a pass
  looks again); a retry whose turn a restart killed is re-run once (`whatsapp-format.ts` takenIn /
  retryPlan, `append.ts` reopenForTurn); the reply waits for the turn's first reply or its deadline's error
  and never re-sends the chat's previous one. A pick nobody can check (a host's own home, a broker gone
  quiet, no broker number) goes to a person with a #mkan card, and the tenant hears so.
- Brokers (any number in `Broker.phones`) are left to the outbox's burst reader. The outbox run (on events, plus
  backstop ticks at :00 hourly and :15/:30/:45 07:00–21:45 Kigali — `cf/crons.json`) also
  passes tenant messages the webhook missed; the turn answers each message id once.
- Re-link after a `device_removed`: `pnpm wa:pair` (QR at `scripts/crm/.data/wa/qr.png`).
- **Every reply lands on a :00/:15/:30/:45 tick, none within seconds → the bridge stopped calling
  the hook.** 2026-11-08: Evolution's `updateChatUnreadMessages` runs raw SQL on an unqualified
  `"Message"`; its tables live in schema `evolution_api` (`?schema=` in `EVOLUTION_DATABASE_URL`),
  which raw queries ignore, so every incoming message threw `relation "Message" does not exist`
  before the webhook fired. Fixed in the database, not in code:
  `ALTER DATABASE evolution SET search_path TO evolution_api, public;` (the `public` schema is
  empty), then `pg_terminate_backend` on the bridge's sessions so they reconnect. Its logs are the
  hogwarts container's stdout in Workers Observability (the `cloudflare-api` Keychain token can query them).
  Since 2026-11-08 the webhook marks each tenant message it delivers (`thook:<id>`); the outbox counts
  the ones the poll found without a mark (`hook-miss`) and posts one 📡 card per 6 h at 3 misses, or as
  soon as one waited 30 min — the 11-07 outage went unnoticed for hours.

## TikTok DMs — the same agent, answered in the DM (2026-11-22)

Tenants who DM **@mkan.rw** on TikTok get the agent WhatsApp has, in their language, and hear back in the DM when
a broker answers or a viewing is set. TikTok has no DM API for the account, so the Mac drives the web inbox.

```
tenant DM ─ inbox in the session-vault Chrome (:9222, a hidden page, no focus)
          ─ pnpm tt:inbox (scripts/crm/tiktok-inbox.ts; Hermes job mkan-tiktok-inbox, */10 07:00–22:00 Kigali)
          ─ POST www.mkan.sd/api/agent/tiktok  {handle, lines:[{id,text,at,videoId?}]}   (x-mkan-tt-secret)
          ─ tiktok-chat.ts → handleTenantWhatsApp (the same brain) → reply text → typed in the DM (≤ 2 messages)
later:    sendMessages (whatsapp.ts) sees a TikTok tenant → WaState `tt-outbox` → the next pass types it
```

- **A handle is a pseudo number** (`tiktok-channel-pure.ts`): `+999` and twelve digits of its hash — never a real country
  code. The profile is `sha256("tt:<handle>")` with that number in `waPhone`, so every digit-keyed rule (broker gate,
  viewing ask, deal sheet, STOP, quiet follow-ups, caps) works unchanged. `WaState tt-handle:<digits>` maps it back.
- **One choke point for follow-ups:** `sendMessages` (whatsapp.ts). Broker answers, viewing confirmations, deal sheets
  and quiet-nudges all pass it; a pseudo number is queued in `tt-outbox` `[{id, handle, text, label, at}]`, never on WhatsApp.
- **A shared video is its home:** the card's post id (read from the message's React props) → `TikTokPost.tiktokId` /
  `sourceVideoId` / the ad it was read from → `K6972`, put in front of the tenant's words like a code message.
- **No classifier:** a DM to the brand account is a tenant (contact-kind.ts is not asked). STOP / START work (`tenant-stop`).
  The reply drops the "see all in the chat" web link; `/k` home links stay (no photo send from here).
- **Held for a person:** a message of ours the bot did not type (it records every text it types in `tenant-sent`) marks
  `tenant-human` — the bot is quiet in that chat 12 h, and so are the follow-ups. A chat that opened with OUR message is a
  person's own conversation, never the agent's. Nothing older than 12 h is answered.
- **Manners:** a 25 s quiet burst before one turn; at most two messages per reply (split at the first blank line); the
  pass does nothing while Abdout is at the keyboard (HID idle < 120 s), and never outside 07:00–22:00 Kigali.
- **Auth:** `MKAN_TT_SECRET`, else `MKAN_WA_BRIDGE_SECRET` (the Mac already has it; Keychain `cf-mkan-<name>`). Closed with neither.
- `pnpm tt:inbox --dry` reads the inbox and prints what it would answer and send; it writes and types nothing.
