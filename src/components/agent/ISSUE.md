# Agent — open issues

## 2026-12-09 — The line's voice and care for brokers (Track E)

- **Why:** the tenant chat read like a menu and a bot, and brokers were over-asked: in 7 days 38 brokers got 107 asks (12 to one
  broker), and 92 messages expired unsent at 18 h and were counted as broker silence.
- **Shipped (this commit set):** casual `DRIVER_SYSTEM` + tells / length guard; the pure voice modules; rewritten tenant lines;
  `broker-care-pure.ts` (hours, 2 a day, one follow-up, rest, batching with a 2 h settle, opt-out in five languages, thanks,
  digest); broker asks as plain broker-to-broker text. 1380 agent tests pass; the simulated week goes from 34 messages to 12.
- **Owed (needs the frozen files):**
  - `OutboundMessage.notBefore` + the outbox holding a row until then and measuring the 18 h "stale" from it (`wa-outbox.ts`,
    `outbox-pure.ts`, `prisma/schema.prisma`);
  - `broker.ts` feeding `mayAsk` / `planBatches` and the broker history in, and folding a second tenant's ask into a still-queued
    message to the same number;
  - `rank.ts` applying `restRankPenalty`.
- **Also owed:** a native read of the new rw / fr / sw / ar lines; the replay (`agent:eval-chat --replay`) cannot exercise
  `wa-tenant.ts`, so the video-then-line order, the typing delay and the late lead are covered by unit tests only.

## 2026-12-09 — Book on the broker's first yes: free mode (databayt/mkan#128)

- **Why:** 0 viewings ever. A broker said a home was free, the tenant named a time, and `proposeInner` asked the broker a
  second time; 125 of 143 asks went unanswered in 8 days. The one-tap `deal.book` decision on /monetize (986bdb06) was
  never acted on either.
- **Shipped:** `MKAN_VIEWING_MODE` = `free` (default) | `rep`. In free mode a broker yes of the last 72 h plus a time inside
  `MKAN_VIEWING_HOURS` / `DAYS` is booked at once (`bookViewing`); the broker is told (time, tenant name + number, "reply with
  another time"), the tenant gets the broker's name + number and the meeting point. A later counter-time re-uses `countered`
  (tenant asked, yes re-books), "taken" cancels the visit and loses the deal. The `deal.book` decision path is removed
  (`withdrawPickDecision` stays only to clear old ones). `freeThreshold` + `MKAN_FREE_UNTIL_VIEWINGS` (20) is reported in
  the 20:00 schedule, never acted on. Day 7: "did you take it?" → `setDealStatus` SIGNED / LOST.
- **Done (checked 2026-12-10):** the deal sheet, the two-times line and the after-viewing texts drop the Mkan person in free mode
  (`isFreeMode()` in `deal-pure.ts`; `deal.ts` sends `freeBookingConfirmed`, never `viewingConfirmedMessage`, when free).
- **Owed:** the 2 h reminder
  ("we'll be there") is the phrasebook's; `pnpm deal:e2e` was edited, not run (it writes to the production database);
  native read of the new rw / fr / sw / ar lines.

## 2026-11-22 — The line read again: bursts, two addresses, dead links, and media

- **Why:** a read of all 68 chats on the line (21 days, 502 messages) showed that 11-21's fixes had never reached a
  tenant (prod still old). It also found four live faults:
  - one message got 3–5 replies in two languages;
  - two of Abdout's personal contacts got the Mkan greeting, because WhatsApp sends a contact under an @lid and a
    phone number;
  - a broker's "The video is not available, send the link again" was read as taken, so the home was lost;
  - photos, screenshots and voice notes got "I can only read typed messages".

  Abdout: "process videos and images and audios … speak to them in their language … short, practical, friendly,
  human-like"; the loop must finish the work by itself, with no hand-off.
- **Shipped on main:**
  - `7093ee5c`: a broker reply about our link now parses as `resend`. It sends the home's /k page and photo, and the
    home is never marked taken.
  - `0992bc65`:
    - a tenant's lines wait for 25 s of quiet, then one turn answers them all; STOP, START and a pick still go at
      once;
    - the @lid↔phone pair is kept in WaState, and the personal, STOP, hold and rate checks read both addresses.
  - `9dbb2cb6`:
    - `media-in.ts` reads a photo or a video frame with Haiku vision and speech with Groq Whisper; a screenshot's
      K-code pins the home. On 6 real line messages, every screenshot gave its K-code;
    - `language.ts` detects en/rw/fr/ar/sw;
    - the driver's voice is rewritten (we, 1–3 lines, no "each card").
  - `MKAN_DRIVER=on` added to the prod env file.
- **Owed:**
  - Deploy.
  - Whisper has no Kinyarwanda: rw transcripts are guesses and are marked rough. Try Google Speech `rw-RW`.
  - fr/sw strings for the Phase 1 fallback.
  - Plan steps 2–3:
    - pre-verify before showing;
    - the broker side on the driver;
    - autonomous booking;
    - stalls handled by the bot;
    - taken homes taken off TikTok;
    - a first-contact classifier;
    - takeover context.

## 2026-11-22 (b) — Autonomous booking, stalls, and the after-viewing step (plan step 3)

- **Why:** 0 viewings booked in 60 days; the loop still ended at a person (a 📅 card to agree a time by hand, "your call:
  write to them yourself" on a stall). Abdout: the loop finishes the work by itself, never tells a tenant a person will
  speak to them, he attends every viewing, no approvals.
- **Built (not committed, not deployed):**
  - `viewing-loop.ts settleViewingTime` — one function both sides call (contract at the top of the file). Tenant names
    a time / says yes; broker answers, names a time unprompted, or picks a slot. Rep hours, 90 min gap, off days; a clash
    offers the next free time to whoever waits. A home no broker confirmed is asked "is it free?" first and the tenant's
    time is kept (`ViewingAsk.wanted`) until their yes (deal.ts prepareDealSheet).
  - Booking confirmations in the tenant's language (en/rw/fr/ar/sw) and the broker's (EN/FR/RW): time, the home's pin
    (never the Kigali-centre default) or area, "Osman from Mkan will meet you there"; terms the broker did not state are
    "settled at the viewing". The 📅 card is an FYI left for what the line may not do.
  - Stalls: up to two follow-ups the line sends itself (≈20 h: a new matching home, else one question; ≈3 days: a soft
    close); never after STOP, within 12 h of Abdout typing, in a personal chat, or to a team number. The feed line is an FYI.
  - After the viewing: liked → terms + "which day to sign?" and the broker is told; the day they name is asked of the
    broker; not → the next best homes. His words (signed / paid / lost) still override.
- **Owed:** ~~the broker agent calls `settleViewingTime({by:"broker", …})` after recording an availability yes with a time~~ (done:
  `broker-inbox.ts handTime`, since 372acd0e; pinned by `tests/agent/broker-yes-time.test.ts` on 2026-11-29);
  the driver agent's `book_viewing` already goes through `proposeViewing` (now `settleViewingTime`); fr/sw native review of
  the new strings; deploy.

## 2026-11-29 — Fresh homes, responsive brokers, a demand-led brief (not committed, not deployed)

- **Why:** 11-15 to 11-29: 27 broker availability asks, 0 "available" (8 taken, 15 silent). The median home was ~10 days
  old when asked while 61 fresh ones landed in 3 days; 23 of 33 brokers ever answered.
- **Built:** `recency-pure.ts` (ad-age points in `rank.ts`: ≤3 d +14, 4–7 d +6, >14 d −25; the newest 100 monthly ads always
  reach ranking; a duplicate group keeps its freshest ad; pre-verify `preverifyTargets` = fresh first, then the broker's answer
  rate, never a broker with 3+ sent asks and 0 answers, `broker.ts brokerQualityFor`); `brief-pure.ts` + `brief.ts` (one batched
  BROKER_ASK to ≤5 responsive brokers of the area when a real brief has <2 confirmed homes, through the outbox with every gate;
  a broker's offer becomes a lead and one line to the tenant, labelled as the broker's word); `broker-inbox.ts` reads a brief's
  reply (priced home, link, video or photos). Counts: `briefCounts` (events `broker_contact_started` / `broker_replied`, `brief: true`).
- **Owed:** deploy; watch `briefsSent` / `briefsWithOffer` for a week; fr/sw review of the brief and offer lines.

## 2026-11-21 — The chat funnel: sell a viewing, not a list

- **Why:** Abdout: "The chat block is the bottleneck. It's not intuitive, not smart, doesn't sound human,
  doesn't give real value end to end." Every real chat was read (117 web + WhatsApp, 39 WhatsApp tenant threads,
  51 broker threads). Over 60 days: 44 people → 42 shown homes → 11 picks → 4 broker yeses → 0 viewing times,
  ever. His calls: stay fully autonomous (no hand-off, never promise that a person will reply, never refuse);
  a full rebuild in three phases. Analysis: `docs/chat-funnel.md`. Public page: `/docs/chat-funnel`.
- **Shipped on main** (pushed, `cac65ae4..a3f5b961`; **not deployed**, prod is still `d720f2e`):
  - Phase 1 (`64c402dd` `5550e9e2` `91f3d5cb` `953d0b92` `0cd17647` `2dd62d9f` `b008ce97` `b0287090` `9410d063`):
    - Search keeps the brief.
    - No re-search on a restated brief.
    - The budget is asked once.
    - Two homes plus native photos (`MKAN_WA_MEDIA`, on by default).
    - "Talk to someone" leads to two viewing times.
    - A taken home leads to the next, and the broker's other home is kept.
    - The broker ask offers two times, with the cadence pinned.
    - The agent stays out of personal chats.

    README: "The chat funnel".
  - Phase 2 (`8d36778d` `81bc2bf3` `a3f5b961`): the conversational driver, behind `MKAN_DRIVER` (off).
    - One Sonnet 5.5 tool-use turn, spend lane `agent-drive`, using seven tools.
    - `guardDriverText` checks every reply, and Phase 1 is the fallback.
    - It thinks adaptively, answers in the latest message's language, and writes prices as "150k a month".

    README: "The conversational driver".
  - Phase 3 (`332b00e8` `90db683d` `ba74e598` `6b2a13fa`): the `agent:eval-chat` set, scorer and guarded replay.
- **Proof:** tsc clean; vitest 879/879 (61 files); i18n check passes. On the 18 WhatsApp chats, the replay
  scores old line 76.5%, Phase 1 84.4% and driver 98.6% (94.5–98.6% across runs). Driver checks:
  - answered the question: 4 of 5
  - slot offered: 7 of 7
  - no identical repeat: 15 of 15
  - no budget re-ask: 12 of 12
  - one language: 17 of 18

  The eval spent about $2.6 of the $15 cap.
- **Owed** (tracked in databayt/mkan#85):
  - Deploy main. The Mac was on battery, so `ship.sh` refused. No prisma change, so no data step.
  - Then watch `pnpm mkan:read funnel --days=14`. Targets:
    - shown → picked from 26% to ≥40%
    - ≥1 viewing booked in two weeks
    - zero "I can't connect you" replies
  - Abdout's call after a day or two of Phase 1: `MKAN_DRIVER=on`. Then read the `[driver]` timings, since the
    production latency is unmeasured (13 s budget, then Phase 1 answers).
  - Driver tuning:
    - it asks the budget during small talk
    - it re-offers the same two slots too often
  - Driver gaps:
    - it does not write `AgentProfile.memory`
    - its Kinyarwanda replies have not had a native read
  - A broker's proposed time is not yet fed into the tenant's booking.
  - The French locale is still missing on the old path.

## 2026-11-16 — The people reaching us: web alone, WhatsApp alone, seen before they drop

- **Why:** 0 real people in two days. Abdout: track who approaches us on the web and on WhatsApp, study the
  number, know a problem before it shows, two cards on /monetize, and a doc on boosting it (`docs/demand.md`).
  His calls: new people by first channel (web → WhatsApp counts once, under web), target 1 a day in total,
  weekly warnings only.
- **Shipped** (Worker at `d720f2e`):
  - The cards first on /monetize, from `src/lib/monetize/inbound*.ts`. The admin list of the people behind the
    number has an "Ours" tap and "This browser is the team's".
  - Signals upstream (`SiteSignal` via /api/track): a visit, a WhatsApp tap or a chat opened, per person per
    day. Bots, automated browsers, admins and team browsers are skipped.
  - The `?s=` / referrer first touch (`mkan_src`), carried into WhatsApp as ` s:<marker>`.
    `refSourceOf` reads it below the page marks; `firstSource` keeps it.
  - The Sunday numbers lead with inbound; a Monday #mkan card; a standing weekly "Inbound" task for the
    sprint loop.
- **What the chat side changed:** `whatsapp-format.ts` `RefSource` widened to `KnownRefSource | (string & {})`.
  `whatsapp-chat.ts` strips the ` s:` marker before the reader sees it. `actions.ts` stamps a web person's
  `firstSource` from `mkan_src` on the first send.
- **Owed:** clean launch week with the "Ours" taps (most of 10-21..24 was the team); a phone test of
  `mkan.sd/en/today?s=check` → tap WhatsApp → the chat's source reads `check`.

## 2026-11-15 — Abdout in the loop for the first 10 deals; Twenty is the record; Today on Mkan

- **Why:** Abdout: "make me man in the loop for the first 10 deals … send me schedule to go with them to
  visit and track this number to see what it means"; "mkan agent should control crm and send daily posts to
  mkan web app … accessible for in-app chatbot and whatsapp chatbot"; "ensure flow works end to end … all
  needed CTA". His calls: no approvals (watch + take over + he goes to every viewing); Twenty is the source
  of truth; daily posts = the day's @mkan.rw homes + a note.
- **Live first** (Phase 0): main had sat 42 commits ahead of prod since 11-09 — deployed (`305bac9`), then the
  trust gate applied (732 public, 4,685 Airbnb homes with no contact hidden), the 12 Nov stranded tenant told,
  the 48-hour rule on, the vault Chrome back (a stale profile lock; kun `64d45d2`), CI lint under its ratchet.
- **Shipped:** `deal-event.ts` (one call per step → the feed + a CrmOp), the feed / schedule / words / numbers
  (README "Abdout in the loop"), Today on Mkan (`/today`, the homepage strip with "Tell Mkan what you need" +
  "Chat on WhatsApp", the `today` intent in both chats), Twenty `tenant` + `deal` objects (seeded), the CRM
  queue and webhook (src/lib/crm/README.md), the /monetize First 10 tile. Migration
  `20261115180000_loop_crm_today` applied (restore point: Neon branch `pre-loop-crm-today-2026-11-15`).
  Proof: 2,615 unit tests; `wa:e2e` and `deal:e2e` (now through the rep words to PAID) exit 0 with equal
  counts; `tests/e2e/doors.spec.ts` 6/6 on a Neon test branch.
- **Settings:** `MKAN_REP_WHATSAPP` +249 919 071 294 (also a team number — rep words are read first),
  `MKAN_PAYOUT_MOMO` 0780 984 777 (his own MoMo until the merchant code), viewing hours 9–18 Mon–Sat, gap 90 min.
- **Owed:**
  - The homepage hero still sells nightly stays ("Book unique accommodations", islands, boats) and the English
    page ends on "Inspiration for your next trip in Sudan". The strip under it carries the Kigali CTAs; the hero
    itself is Abdout's call (it is shared with the Sudan site).
  - 230 TikTok homes stay hidden until `tt:web` gives them a clean video; re-run `pnpm listings:gate --apply`
    after each batch (the refresh cron does not run the gate).
  - Deal terms from Twenty land as a "terms:" line in `Deal.notes` (no column); unticking optOut in Twenty does
    not undo a STOP; a broker's NO_REPLY is not yet a STALLED step; `deal-intro.ts applyOutcome` writes status
    without a dealEvent.
  - The CRM drain runs on events and the outbox ticks — overnight that is hourly.
  - Native rw read of the new `today.*`, `agent.today.*` and `monetize.deals.firstTen.*` strings.

## 2026-11-14 — The chat closes the loop by itself: no step waits for a person to type

- **Why:** Abdout: "we still didn't close any deal end to end … we asked the tenant to wait, someone from
  Mkan will respond, and this breaks the loop. I expect the cycle to be fully autonomous." Read on
  production (read-only), 11-05..11-13:
  - 12 Nov 21:41: a real tenant from a home page (`k_page`, K5811) asked to meet, picked home 1 and got
    "A person from Mkan will check … and reply to you here", twice. Nobody wrote. That home's only broker
    had been asked every day 10-26..11-01 and never answered, so the 14-day gap left nobody to ask.
  - 16 messages were handed to "a person" in nine days (8 not about a home, 6 under the homes, 2 after a
    hello); none was answered. "Sure I will update u" and "How many bathrooms?" both got "Okay, I've asked
    Osman to reply to you here". A viewer who pasted one of our own TikTok links got a generic search.
  - A tenant's "tomorrow 10am" became a #mkan card for a person to phone the broker and type
    `pnpm deal:book`. 0 viewings and 0 deals, ever; 364 brokers, 0 with agreed terms.
- **Abdout's calls (11-14):** Mkan's cut stays 10% of the broker's commission; a person from Mkan comes to
  every viewing; Mkan stays in the middle from the first deal (no numbers exchanged).
- **Shipped** (`7cad48e`, `6ab41c4`, `3f0b1d3`, `b49fc63`, and the stranded script; 602 agent + WhatsApp
  tests, `pnpm deal:e2e` passes; NOT deployed — Abdout's line):
  - A pick never ends on a person. A tenant's own pick re-asks a broker who was silent on the home (last
    ask 3+ days old, one such re-ask per broker a week, outbox label `pick:` passes the rest but not
    "one message a day"). Nobody to ask → the tenant hears that and is offered another home; a host's own
    home → its page; a failed check is retried once, then asks for the number again. Only paused sends
    and the team's numbers still hand a pick to a person (`availability.ts`, `broker.ts pickBroker`).
  - Under the homes, a message that is neither a pick nor a search goes to the writer with the shown
    homes' facts (`writer.ts writeHomeAnswer`; guard: no person promised, no link, no price, no number
    outside the facts, no unconfirmed "available"). English and Arabic; Kinyarwanda stays on the rules'
    line — one of two rw answers got a bathroom count wrong (`AGENT_ANSWER_LOCALES`).
  - "Are you a bot?" gets the truth and the chat goes on; "person" hears what the assistant does and that
    a person from Mkan is at the viewing. A stranger's off-topic first message gets one "this is Mkan"
    line a week. A TikTok link names its home like a K-code (`tiktok-link.ts`). The same reply is not
    sent twice in three minutes.
  - The line agrees the viewing time and books it (`viewing-loop.ts`): Mkan's person's hours
    (`MKAN_VIEWING_HOURS` 9-18, `MKAN_VIEWING_DAYS` 1-6) and other viewings first, then the broker is
    asked "1 = yes, or send another day and time". Yes → `bookViewing`; another time → the tenant's yes;
    no → the broker is asked when; taken → the home is marked rented; silence → one chase, then the
    tenant is told. No share on record → booked anyway while fewer than 10 deals are paid
    (`MKAN_SHARE_REQUIRED_AFTER`), with Mkan's terms on the confirmation. `MKAN_REP_WHATSAPP` gets the
    booking and the meeting place. `MKAN_VIEWING_AUTO=off` restores the card and the one-tap Yes.
  - One nudge for a tenant who goes quiet under the homes, 3 daytime hours on (`quiet-nudge.ts`,
    `MKAN_QUIET_NUDGE=off`). After a viewing, "I want it" tells the broker and Mkan's person at once;
    an unreadable answer asks 1 or 2 again. SIGNED sends the share request by itself once
    `MKAN_PAYOUT_MOMO` is set.
  - `pnpm agent:stranded` (dry by default) re-runs the picks the old line left waiting: today, one —
    the 12 Nov tenant and K5811.
- **Later the same day:** Mkan's person closes a step from their phone — "signed K5811", "paid K5811",
  "viewed K5811", "lost K5811 <why>", "deals" — from `MKAN_REP_WHATSAPP` (`rep-word.ts`, `1240bba`).
  Mkan in the middle from the first deal is now the code's default (`intro-pure.ts introCap`, 0;
  `MKAN_INTRO_CAP=10` brings the direct intros back), so it is no longer a switch to flip. /monetize
  says what a paid deal earns and how many cover the month (`src/lib/monetize/path.ts`).
- **Evening:** `pnpm mkan:read funnel` reads each real chat's furthest stage and who it waits on
  (`87d17bd`). 30 d: 32 chats, 30 shown homes, 8 picks, 7 asked, 4 broker yes, 0 viewing times; 31
  of 32 were web chats, so "Continue on WhatsApp" is now the main button under the homes (`8290214`).
- **Broker numbers on home photos (11-15):** a TikTok home with its video shows only the video (Abdout: "post the
  video direct, don't take photos from it"); cards and the chat show the video's poster. Its photos are never
  re-made. The gate keeps a TikTok home with numbered photos hidden until it has its video.
- **Trust gate + video homes (11-15):** `pnpm listings:gate` publishes only what a tenant can get (a contact,
  price, place, 3+ clean photos, not gone). Dry run: 4,687 public (all Airbnb, no contact) → 699 (376 TikTok,
  318 web, 3 manual). Broker homes stay leads when published (search.ts `isLead` by source) and live on
  /k/K<id>, video only once it has one (`video-hero.tsx`); `tt:web` puts the @mkan.rw enhance there (AI upscale, text and numbers off), reusing a render when one exists. `Listing.videoUrl` / `videoPosterUrl` migration applied 11-15.
  Order: deploy → `pnpm tt:web --limit=…` (minutes a home with the AI upscale, ~1 min with `--fast`) → `listings:gate --apply` → load
  `install-listings-refresh-cron.sh`. A broker who wants their video off: `pnpm tt:web --remove=K<id> --apply`.
- **After the deploy (each is Abdout's go):** `pnpm wa:deal48h on`; `pnpm agent:stranded --apply`; a
  phone test from the team number through to a booked viewing (team numbers keep the old card path, so
  test the broker side with `pnpm deal:e2e`).
- **Owed:**
  - `MKAN_PAYOUT_MOMO`, `MKAN_REP_WHATSAPP`, and the viewing hours if 9-18 Mon–Sat is wrong.
  - A native Kinyarwanda read of the new lines (checkText slow / unreachable / host / retry, the quiet
    nudge, the viewing-time messages to tenants and brokers) and of `pnpm agent:eval-writer --under`.
  - SIGNED and PAID are still set with `pnpm deal:status` or the Deals card on /monetize: a WhatsApp word
    from Mkan's person ("signed K5811") is the next step, with the funnel ledger.
  - Voice notes still get "please type"; a broker's free-text answer to a tenant's question is not relayed.
  - The dedicated number: until it lands the line carries Abdout's own contacts, and the one-line hello
    can reach a friend who is not on `pnpm wa:personal`.
  - Before the 10th paid deal: the terms-first path for a broker with no share (today that case goes back
    to the #mkan card).

## 2026-11-08 — End-to-end trace of the three doors (web, WhatsApp, the TikTok bio page)

- **How:** three code traces (web chat, WhatsApp, the agent core and broker loop), every claim re-read in
  the code, and production checked read-only (SQL, Workers Logs, the live pages). No real renter had
  chatted yet; these are the dead ends the first one would have hit.
- **Shipped** (`44c3ff9`…`eeebf43`, 8 commits, +51 tests):
  - `/tt` (the TikTok profile's link) never listed a home: its query filtered a `listing` relation
    `TikTokPost` does not have, Prisma refused it, the page caught it. Now two typed queries.
  - WhatsApp: a turn a restart killed was never answered; a claim another run held was marked seen; a
    slow turn re-sent the previous reply; anything over 60 min old was dropped silently; complaints
    ("stop sending me Kicukiro") were read as STOP; nothing noticed the webhook going silent. All fixed —
    see README "WhatsApp chat".
  - The turn: a seq another writer took threw the turn into its error; every non-search reply cleared
    WAITING (the web poll stopped); 9 tasks sat WAITING with nothing pending.
  - A pick nobody could check answered "I'll tell you here if the broker writes back" with no broker
    asked; it goes to a person now.
  - `25c82d7`'s web number reached only the first answer; every later step reads it now, and the card
    says each use of it. The agent no longer says "phone numbers are never kept".
  - Same-day viewings were reminded "tomorrow"; Claude timeouts never cooled down; the Arabic reply-only
    writer ran out of tokens; the guard let "300k" through; broker asks could use the whole daily cap;
    a malformed signed link crashed /find; wa:e2e wrote into Abdout's own chat.
- **Owed:**
  - A native Kinyarwanda read of the new rw lines (STOP / START / late / taken / person / reminders),
    for `docs/i18n/rw-review-2026-11.csv`.
  - Not done on purpose: a boot-time outbox pass after a restart (the local smoke container runs with the
    prod env, so it needs a Cloudflare-only flag), `@lid` answering, Arabic-Indic digits in K-codes.

## 2026-11-03 (2) — The Claude key exists, and the reader passes its gate

- **The key:** the Max plan's included $100 a month in API credits were claimed in the Console (org
  Databayt; promotional credit, auto-reload off, so the card on file is never charged). The key
  `mkan-agent` is in Keychain `cf-mkan-AGENT_ANTHROPIC_API_KEY`.
- **The Claude reader was broken as soon as a key existed.** `pnpm agent:eval` gave Claude 51%
  against the rules' 89%, with p95 at 4.1 s:
  - SDK 0.137.0's `zodOutputFormat` folds `enum` into the description text, so the API enforced
    none of ReaderOut's lists. 33 of 68 replies used a value outside them (`currency` inside
    `set`) and failed validation.
  - Haiku 5.5 thinks by default: 3.3–3.7 s a read, past the reader's 3 s timeout and the writer's
    2.5 s.
- **Fixed:**
  - `strictOutputFormat` (claude.ts) puts the enums back.
  - The reader and the writer run with `thinking: disabled`.
  - The reader's prompt names five conventions: French "N pièces" (N − 1 bedrooms), a weekend (2
    nights), "moteri" (a generator), "not the first one" (h1) and a lone "icyumba" (one room, where
    "ibyumba 3" is 3 bedrooms).
  - Eval: Claude 99% (en 98, ar / rw / fr / sw 100), must-haves 100%, p50 1.7 s, p95 2.2 s, gate
    PASS. Writer: 21/21 replies pass the guard. Tests: `tests/agent/claude-format.test.ts`.
- **Live:** Worker `01e0bf9b` (`3b30c24`, pinned build). The Worker secret was put right before
  the deploy, so no container ran the old reader with the key. Verified on prod at 393 px:
  - a search read by Claude got every chip right, and Claude wrote the reply and the card lines;
  - the cards were up at about 3 s;
  - "How much deposit do landlords usually ask for?" got Claude's answer, with no search;
  - "How are you" stayed with the rules;
  - the console was clean and the watchdog showed `failed: {}`;
  - the ledger counted $0.0014 for 2 reads and 2 writes (month to date $0.025 of the $15 cap).
  - The test chat was deleted.
- **Owed:**
  - The rw writer stays off (`AGENT_WRITER_LOCALES` = en, ar) until a native speaker approves the
    samples `pnpm agent:eval-writer` prints.

## 2026-11-03 — /find answers under the homes too, and the homes stay where they were

- **The gap:** the 11-02 fix was WhatsApp's alone. On /find every message under the homes still ran a
  search: "How are you", "?", "Can we meet now" and "thanks" each showed the cards again, under a new
  "I found 6 homes" line. The web ignored `same`, and an answer turn hid the homes (only the latest
  agent turn drew cards).
- **Shipped:**
  - run.ts reads a message under the homes before any model call (`followUpKind`, follow-up.ts: a
    person, a bot question, a thank-you, a bare yes or a home's number, then WhatsApp's
    `afterHomesKind`). Anything but a search gets a `followUp` message: no search, no Groq call, the
    shortlist untouched. One the rules cannot place goes to Claude when it can read, else the line that
    points to a person. WhatsApp turns (`wa` set) keep their own gate.
  - The lines: check / visit / about / person point to WhatsApp, where the homes come numbered and a
    person answers "person", with a Continue on WhatsApp button that carries the chat. Chat / thanks
    keep the one-tap changes (`agent.followUp.*`, en / ar / rw).
  - The homes stay under the turn that showed them (`homesTurn`), on /find and in the bubble: a line
    after them never moves them down the chat or hides them.
  - `same` on the web: "These are still the best homes for your search…" (`agent.reply.same`). The
    same homes keep Claude's lines and a broker already asked, with nothing written again; a task
    waiting on that broker stays WAITING.
  - "ok thanks" / "great, thanks!" is a thank-you on WhatsApp too (it went to a person).
  - The reader's history names answer / monthly-only turns (it called them "had an error").
  - Tests: `tests/agent/follow-up.test.ts`, plus "under the homes on /find" in `turn.test.ts`.
  - Shipped with Worker `810306bd` (`b59c715`, pinned build). The first build hit 23 Neon connection
    timeouts while prerendering: `/api/listings/published` fell from a 5-minute cache to dynamic, and
    `getAssemblyPoints` would have cached an empty list for an hour. It was rebuilt once the compute
    answered, and the route table then matched 11-02's exactly.
  - Verified on prod at 393 px, en and ar:
    - a search showed 6 homes;
    - "How are you", "Can we meet now" and "Are you still available?" each got their line, and the 6
      homes stayed above;
    - "Give me more options" searched, found the same 6 and said so;
    - the check line's button opens WhatsApp with `ref:<chat>`;
    - the console was clean, health ok, and the watchdog showed `failed: {}`. The test chat was then
      deleted.
- **Owed:**
  - The new rw lines are machine-written, like the 11-02 ones: a native speaker's read.

## 2026-11-02 — Under the homes, a message that moves nothing gets what it asked, not six homes again

- **Measured first:** since the 10-24 speed work, 36 turns ran p50 0.7 s, p90 1.0 s, max 2.1 s, 0 errors
  (`pnpm agent:latency --days=8`), so speed is not the gap. The 14-day transcripts (110 tenant messages)
  were. Under their homes, real tenants wrote "How are you", "?", "What is this", "Can we meet now",
  "Are you still available?", "It's a lot of money" and "All 👍👍😁", and each one re-ran the search and
  got the same six homes. Groq reads them as searches, and its "not a search" intent is not trusted
  (only Claude's is).
- **Shipped:**
  - `afterHomesKind` (whatsapp-format.ts) sorts a message under the homes: search (the rules read a
    field or a change, or "more"), check ("still available?" → which one), visit (meet / see it →
    which one, then a time), about (what is this / ? → what the assistant is), chat (small talk → a line
    and how to go on), or person (anything else → a #mkan card, and the tenant hears a person will
    reply).
  - A price complaint reads as "cheaper" (`CHEAPER_RE`).
  - Emoji-only and "all good" count as a bare yes.
  - A phone number on its own goes to a person, never a search for a RWF 786-million home.
  - Whatever the reader decides, a shortlist with exactly the last one's homes carries `same`, and
    WhatsApp sends one line ("These are still the best homes for your search…") instead of the list.
  - Tests: `tests/agent/wa-after-homes.test.ts`, written from the real messages.
  - Shipped with Worker `f07edc4f` (`a96f9f2`, pinned build). Verified on prod data before the deploy,
    with the shipped handler, a fake test number and no sends:
    - a search got its homes;
    - "How are you" / "Can we meet now" / "?" / "Are you still available?" each got their line;
    - "It's a lot of money" re-searched cheaper (RWF 40k–200k instead of 700k).
  - The same deploy carries "1 bedroom" (singular), and no prefetch on the welcome cards (7 server
    renders per /find visit before).
  - After the deploy: health ok, the watchdog's 5 checks pass, and /en/find at 393 px has a clean
    console.
- **Owed:**
  - ~~The web /find still shows the same cards for small talk~~ — done 11-03 (the entry above).
  - Claude's intent reading, once the key exists, would replace the word lists.
  - The Kinyarwanda lines are machine-written like the rest.

## 2026-11-01 — After a hello, a message that is not about a home goes to a person

- **What happened:** a number wrote "Hello" (the agent asked what kind of home), then "Muherereyehe
  ngo tubazanire ibintu" — "where are you, so we can bring the things" — and got six homes. The
  first-message gate (`b4b66ca`) only reads a chat's opening line, and the reader's "not a search"
  intent counts only from Claude, which waits on its key (Groq read it as a search).
- **Shipped** (`a7818d3`, Worker `1c41108d`, verified end to end on the shipped code with a fake
  number): a chat that has only greeted, whose next message is not about a home, gets no agent reply
  and a #mkan card (`onlyGreetedSoFar`, `aboutHomes`). Purpose and want words count as about a home
  here ("for my family", "I'm a student", "I need something near town"), so a tenant answering the
  opening question is never silenced. The same deploy carries the 📅 card's terms checklist (`2e4dd08`).
- **Then** (`569ba31`, `c09f2a7`, Worker `5fb5e5b6`, both verified end to end): after homes went out, a
  plain thank-you gets "You're welcome! Send the number of a home you like…" instead of the same
  homes again (…772, 11-01), and a bare yes / ok / 👍 with no question pending gets "Which one? Send
  its number, 1 to 3". After a hello, short replies (ok, yes, 👍, thanks, a digit) keep the agent —
  silence there would read as a dead line; only a message that is neither about a home nor short goes
  to a person (`personAfterHello`).
- **Mkan's own page for a broker home** (Abdout said yes, 11-01; `26c2837` + `4849922`, Worker `e774dea6`, checked live on a phone in en + ar): every link a
  tenant could follow to a broker's home was the broker's TikTok post — its caption carries their
  number — and "The link above has the ad" pointed there. Now `/<lang>/k/K<id>`: photos, facts,
  the move-in cost (viewing fee left out, it is Mkan's) and "Check availability on WhatsApp" (opens
  the home on the line by its code); noindex; a published home 308s to its listing page; unknown
  codes 404. `forTenant` (home-path.ts) rewrites links and blanks the broker's handle where a view is
  built (web card, WhatsApp, stored chats) and for the welcome homes; the saved list links it too.
  Residual: lead photos are frames of the broker's video and can carry burned-in text, and their
  CDN path holds the TikTok video id.
- **Owed:** once the Claude key exists, its reading of intent can take over from the word lists.

## 2026-11-01 — Mkan in the middle: deal sheet, three-party viewing, confirmed terms

- **Shipped** (`6e873e1`, deployed): a broker's yes sends the WhatsApp tenant the deal sheet and
  asks when they can come; the time they name becomes a 📅 #mkan card for `MKAN_VIEWING_REP`;
  `pnpm deal:book` creates the three-party `ListingVisit` and a `Deal`; reminders 24 h / 2 h and
  "how did it go?"; `pnpm deal:status`. A broker's "taken" sets `Listing.lostAt` (out of /find and
  the TikTok pick for good). Broker `relationship` / share / `introducedAt` / `lastMessagedAt`, also
  on the Twenty broker record (`578712d`).
- **The terms** (this change): the deal sheet tells the tenant the usual or unstated terms get
  confirmed, and nothing asked them. The 📅 card now lists them (`termsToAsk`), the person asks
  while agreeing the time, and `deal:book --advance=3 --deposit=1 --commission=10 --water=yes
  --power=no --lease=12 --move-in=…` records the answers (BrokerRequest.terms, the home's terms
  with `termsSource BROKER`, the Deal's figures) and restates them to the tenant. No machine
  message to the broker: a person talks to them about their home, as the flow intends.
- **Owed:** the Arabic and Kinyarwanda deal strings want a speaker's read, like the broker ones.
  (The card's checklist shipped with Worker `1c41108d`.)

## 2026-11-01 — Broker sends gated to real WhatsApp tenants; Mkan speaks as Mkan

- **What happened:** brokers complained ("you keep sending sending??"). Measured on prod: 129 broker
  messages 10-26..11-01 to 26 brokers (13 got 5+); 257 asks since 10-24 came from 17 searches, 10 of
  them anonymous web tests; 97 of 113 sent asks had no WhatsApp tenant behind them; ~90 % of each
  day's asks came from searches older than a day; 0 viewings ever.
- **Causes:** (1) any monthly search on /find asked every shown home's broker (`run.ts`), an empty
  one asked 8 area brokers; (2) `expireRequests` re-asked the SAME broker daily — its "asked
  recently" window was 24 h and the expired ask was older (550 of 573 broker homes have one broker);
  (3) queued rows never went stale; (4) nothing could pause sends; (5) STOP only as a whole message.
- **Paused** the same day: 78 queued broker rows SKIPPED, 19 pending requests NO_REPLY (ids in
  `scripts/crm/.data/wa/pause-2026-11-01.jsonl`); WaState `broker-sends` = `off`; Abdout's
  +249919071294 registered as a team number. Reopen with `pnpm wa:brokers gated` once verified.
- **Shipped** (`b0525fb`): the gate, the 14-day gap, a broker budget (1/day, 3/week, 14-day rest
  after two silent asks, 18 h staleness), opt-out phrases, demand asks only on the tenant's yes (3,
  weekly), the Mkan voice with a one-time intro, no broker number to the tenant (🔑 #mkan card to
  `MKAN_VIEWING_REP`), the K-ref handler (it was read as a RWF 5,808 budget), honest "are you a bot?".
- **Owed:** the deal sheet + three-party viewing (`ListingVisit` attendees, reminders) and a `Deal`
  record with the broker's share; `lostAt` on homes a broker says are taken (today: hidden 30 days);
  Broker `answers`/`availableAnswers` counters (0 on all) and relationship fields; the Claude writer
  key. Kinyarwanda/French broker strings are machine-written — a speaker should read them.

## 2026-10-27 — Brokers are asked as the tenant; typed answers count

- Asks read like a renter: "Hey there, is this available?" + the broker's own ad. Homes we ask about
  are unpublished, so a Mkan link would 404; every ask has the ad (`ListingBroker.sourceUrl`).
- Typed answers never counted before this: the inbox looked asks up by `brokerId`, which
  BROKER_REQUEST rows never carry, and read "yes" only at the start of a message. 19 broker replies
  on 10-26/27 sat in #mkan; `scripts/wa/replay-answers.ts` applied the 6 new ones once.
- Queued rows kept the words of the day they were queued (the 10-26 rewrite reached nobody); the
  outbox now words an ask when it sends it.
- **Viewing after a typed yes (10-28, decided: the tenant gets the broker's number).** The time
  picker needs times a broker offers on the form, and brokers answer in words. A yes now hands the
  tenant the broker's number: in the WhatsApp alert (number + wa.me link) and as Call / WhatsApp on
  the confirmed card. The time picker still shows when a broker offered times on the form.

## 2026-10-25 — WhatsApp moves to Cloudflare; brokers' answers reach WhatsApp tenants

- The line now runs on hogwarts' shared Evolution bridge (instance `mkan`), through mkan's Worker
  (`/__wa/*`). The Mac listener, `/api/agent/whatsapp` and the launchd jobs are retired; the outbox
  drains from `/api/cron/wa-outbox` every 2 minutes, state in `WaState` (migration
  `20261028000000_whatsapp_cloud`, also `AgentProfile.waPhone`).
- A broker's AVAILABLE / RENTED answer is sent to every WhatsApp tenant who asked about that home.
- Watch: the new `*/2` cron trigger (hogwarts' new triggers once took ~19 h to start firing); the
  hogwarts container now carries mkan's session too (memory, Evolution's DB growth).
- Not built: photos as images (the first link unfurls), voice notes.

- **Thin monthly supply.** 20 TikTok leads (2026-10-17) next to 4,566 Airbnb homes. Since 10-18 the
  06:00 TikTok sweep runs the mirror itself (`crm:tiktok run --apply`), but its reader is Groq's free
  vision tier: ~30 videos a day, plus caption-only reads of posts that state price and rooms.
- **Auto-send waits on pairing the mkan line (+250780984777).** Since 2026-10-21 every message is
  an `OutboundMessage` row when `MKAN_WA_OUTBOX=1`, drained on the Mac by `scripts/wa/outbox.ts`
  through a local Evolution (`ops/evolution/`). Until the line is paired and the flag is set, every
  message — availability asks, demand asks, tenant alerts — is a #mkan wa.me card a person taps
  (rows kept as SKIPPED), and prod needs `SLACK_BOT_TOKEN` for those cards to appear.
- **Broker photos for a sent home** come by WhatsApp reply only; `/b/d/<token>` takes price, rooms,
  place and a note, so those leads show without photos until someone adds them.
- **Demand reaches only brokers in the directory.** `crm:brokers` builds it from ad history; a
  district with no known broker gets "kept open" and no asks.
- **Twenty is mirrored once a day, not live.** `crm:hygiene` (07:00) notes every broker answer on
  its Twenty home and stamps `lastAvailabilityConfirmedAt` from an AVAILABLE only.
- **Furnished is not a column.** Nightly homes are treated as furnished; monthly homes are unknown.
- **Groq free tier** is shared site-wide (~8k tokens/min). On 429 the rules reader runs alone and
  the model is skipped for 60 s; the event shows `read by rules`. Timeout 3.5 s.
- **No re-ping yet.** A broker who stays silent for 24 h hands the home to the next broker linked to
  it (`ListingBroker`, filled by the mirror when two brokers post one house). There is no 6-h nudge:
  a manual card cannot tell whether a person tapped it, and Evolution is not live.
- **Search caps at 400 candidates** ordered by rating; the panel reports the capped number. (Since Airbnb homes left the
  agent, only ~277 homes are agent-visible, so the cap is never reached.)
- Kinyarwanda strings are machine-written — a native speaker should review `agent.*` in rw.json.

## Bubble + assistant-style /find (2026-10-17)

- Shipped: `/find` in the ChatGPT/Claude/Gemini layout (centred composer → conversation column, steps block folded on the agent's turn, homes inline); the floating bubble on home / search / listings / travel / help, sharing the task via the `mkan_agent` cookie.
- Not done (deliberately): "Copy link" on a turn — tasks are private to the browser's cookie, so a link would not open for anyone else; editing a requirement chip in place.
- The bubble shows an amber dot on the launcher only after it has been opened once in the page (it does not fetch the task on every page load).

## Smarter, fewer steps (2026-10-17)

- Only the stay type blocks a search, and it is inferred when the message answers it (a 450k figure is a month, 40k a night; guests or nights → short; unfurnished / compound / family → long). The budget is offered after the homes, not before.
- The Groq reader is a delta reader: it gets the current search plus the newest message and returns `{set, clear}`, so "cheaper", "Kacyiru instead" or "anywhere" move the search instead of restating it. The rules reader does the same for cheaper / bigger / anywhere / any budget (`parseAdjustments`); `reconcile` keeps neighbourhood ↔ district and nights ↔ months budgets consistent.
- Zero matches widen automatically (`relax.ts`) instead of answering "no homes". Data reality: a 2-bed monthly under ~390k barely exists on mkan yet, so such a search widens to all of Kigali and may show one home — the reply says so.
- Speed (2026-10-17, Worker 2083fc7d): a turn went from 10–13s to ~2–3s on prod. Ranking reads a slim select (158 KB vs 1.5 MB for 400 rows); card fields load for the winners only; trace writes overlap the Groq call and the search and batch with `createMany`. Keep terminal events before the DONE status — the client stops polling at DONE.

## Fewer queries, honest recovery (2026-10-18)

- Zero-match widening loads one pool (the widest ladder step, up to 2,000 slim rows) and ranks every attempt in memory — `passesHardFilters` re-applies each attempt's constraints. A pool that hit its cap falls back to one search per attempt. Was up to 13 searches + 13 broker-answer reads.
- Polling sends the latest turn's events only (bounded at 60) and backs off from 800 ms to 2 s after 4 s.
- A task RUNNING for 90 s lost its `after()`: the next poll fails it with an error reply, the next message runs instead of "busy", and the hourly cron fails any left for an hour.
- The broker loop batches: one read of today's requests, `createManyAndReturn`, one event insert; answers update waiting tasks in parallel and settle them with one `groupBy`.
- Cross-broker duplicates: TikTok leads group by bedrooms + district + neighbourhood + price within 5% (site homes keep the host in the key). The mirror adds a second broker to an existing lead instead of a second listing.
- A lead whose video was taken down loses its `sourceUrl` (crm:hygiene, Mondays) and leaves /find.
- `pnpm agent:funnel` — conversations → shortlists → broker asks → answers → slots → viewings; in the daily #mkan hygiene report. 30 days to 10-18: 15 conversations, 10 shortlists, 0 broker asks.
- With the panel open, the /listings header's "Become a host" link is hidden (`data-agent-panel-hide`) — the centred tabs ran into it at ~60% width.

## ChatGPT iOS shell, lighter polling (2026-10-20)

- /find drops the site header: the conversation owns the screen like ChatGPT on iOS (`header.tsx`). The empty state is the greeting alone with starter cards (`suggestions.tsx`, the long-unused `agent.examples`) above the pill composer; the 4-step wizard sits behind the "Guided search" card and the composer's `+`. The mic dictates through the Web Speech API where the browser has it (hidden otherwise).
- The bubble panel uses the same bar, turns and composer; on phones it slides up as a full-height sheet instead of in from the side.
- Polling moved off a server action to `GET /api/agent/task`: Next runs a client's actions one at a time, so polls queued ahead of every chip, answer and viewing pick. The client sends its `version` (status · updatedAt · last event seq) and gets 204 when nothing moved — one indexed head read instead of messages + shortlist + 60 events. `sendAgentMessage` returns the view, so a send is one round trip, not two.
- Polling pauses in a hidden tab and a broker-waiting task backs off 10 s → 30 s → 60 s (was 10 s forever). The hook keeps unchanged messages and cards by reference; `UserTurn`, `PastAgentTurn` and `ShortlistCard` are memoised, so a poll re-renders the latest turn only. The steps' 1 s ticker is gone, and `AskCard` no longer re-binds its key listener on every render.
- The rate limit counts user turns in Postgres (`jsonb_array_elements`) instead of loading every recent transcript.
- The panel's `/listings` re-filter is debounced 400 ms; the body margin no longer animates (only the panel's transform does).
- The global `p { text-muted-foreground }` (`styles/typography.css`) greyed the replies — chat text sets `text-foreground` explicitly.
- Not done: a separate Dialog for desktop (the bottom sheet is capped at `max-w-lg` and reads fine there); lazy-loading `Wizard` (its `usePicksLabel` is needed by every search).

## Homes before questions (2026-10-20)

- Nothing is asked before the first homes. A message without a stay type ("2 bedroom in Kicukiro") used to get "Months or nights?" first; it now searches monthly rent (every home, nightly ones priced by the month) and offers months-or-nights as the card under the shortlist (`refine: "stay"`), then the budget. Brokers are not asked on a guessed stay type — only after the tenant taps Months.
- The shortlist reply is written as soon as the cards are ranked; the broker asks run after it. Prod traces had the cards waiting 1–5 s on broker contact.
- A tap (wizard picks, an answer card, a refine chip) skips the Groq reader: the fields are exact, and Groq took 0.3–3.6 s per turn in the traces.
- The "Looking for" chips drop a neighbourhood named like its district (duplicate React key).
- No budget → typical prices first (same day): the going rate stands in for a budget. For a monthly search it is the median of the real monthly rents that matched (≥3, else every home); homes score by log-distance from it and within ±25% carry a "Typical price" badge. A stated budget or "cheapest" still rules.
- Search bug found on the way: broker monthly homes carry no ratings, so the best-rated 400 shut them out of every monthly search with a truncated pool (0 of 40 two-bed broker homes reached a Kicukiro search). They now load in a pool of their own (`MAX_MONTHLY`, cheapest first). Real data, 2-bed Kicukiro with no budget: first cards RWF 660k–1.1M a month, were 2.4–3.2M. 2-bed monthly in Kigali: broker rents p25–p75 330k–700k, nightly homes ×30 1.8M–4M.
- Kimihurura still opens at ~3.6M: one broker home matches there, so the median is the nightly market's — a stock gap, not a ranking one.

## ☰ chats, profiles, hardening (2026-10-21)

- Shipped: `AgentProfile` (anonymous cookie, merged on sign-in, closed after sign-out), `/find?c=<id>` chats,
  the ☰ sheet (/find + bubble), delete, 👍 / 👎 saved as silent events. Migration
  `20261022000000_agent_profiles` (additive; `sessionKey` made nullable — apply it before the code ships).
- Fixed on the way: every cron trusted a spoofable `x-vercel-cron` header (now Bearer only, `lib/cron-auth.ts`);
  the rate limit counted a chat's whole history whenever anything touched it (now user messages by time, plus
  120 / h per `cf-connecting-ip`); the cron failed stuck turns without a reply (now error reply, or DONE if
  the cards were up); a confirmed viewing never named the signed-in tenant (`guestUserId`); a neighbourhood
  the model invents no longer forces zero results; `stay` / `nights` / `guests` / `maxUpfront` can be cleared.
- Sheet primitive: side sheets slide from their logical edge (Arabic slid from the wrong side before).
- Next: Claude Haiku 5.5 reader on the included API credits (capped ledger `ApiSpend`), memory reads/writes,
  welcome back, saved homes, best-match ranking, model-written replies — see the plan of 2026-10-21.

## Smart reader, memory, best match, written replies (2026-10-21)

- Shipped dark until the key exists: Claude Haiku 5.5 reader + writer on the included credits, capped in
  code. **Blocker: the credits are not claimed** — Keychain `mkan-ANTHROPIC_API_KEY` and
  `cf-mkan-AGENT_ANTHROPIC_API_KEY` are missing, so prod reads with Groq then the rules, and replies stay templates.
  Once stored: `pnpm agent:eval` (gate) → `scripts/cf-secrets.sh` → redeploy → one warm-up turn (the first call
  with a new schema compiles its grammar and can pass the 3 s timeout).
- Memory: sticky fields, notes, liked / dismissed / seen; written only from a trusted reader. A Groq-only turn
  cannot teach it a place (seen: "near Kigali Heights" → Kicukiro).
- Best match: must-haves scored on listing data (`hasMustHave`: null = ask the broker), distance to a landmark
  (24 approximate pins in `areas.ts` — refine against a map), neutral rating for unrated homes, leads stay in area
  searches, "unfurnished" leaves out nightly homes. `Listing.furnished` + `WaterTank` / `BackupGenerator` filled for
  leads by the mirror from the video's features (from the next mirror run).
- One tap: ♥ (site favorites; guest hearts merge on sign-in), Not for me (too expensive → 85% ceiling, too small →
  +1 bedroom, not this one → hidden), Check availability on a lead the agent did not ask about.
- Not done: Kinyarwanda writing (`AGENT_WRITER_LOCALES`) waits for a native review of `pnpm agent:eval-writer`
  samples; the e2e suite needs a test branch (the repo `.env` is production); "new since" only counts homes created
  after the last search (a price drop on an old home is not "new").
- 2026-10-21: the composer is read-only until hydration — a message typed on a slow phone before the page was interactive used to vanish (Enter went nowhere, hydration cleared the box).

## Fast and stall-free (2026-10-24)

Prod said otherwise than "2–3 s": 81 turns over 7 days ran p50 3.4 s, p90 14.4 s, 27 over 6 s, tap turns
sat 23–25 s before their first step, and one hung 27 s and errored. `pnpm agent:latency` splits every turn;
Workers Logs (the observability telemetry API) showed why:

- **The one half-vCPU container ran out of CPU.** AhrefsBot sent 251 image resizes in 40 s (10-21) and walked
  `/ar|/rw/listings/*`; a /listings grid behind the bubble pushed 132 resizes into the container in 10 minutes
  (10-22: images up to 66 s, the chat's sends up to 35 s, its polls up to 13 s). → WebP only (AVIF encodes several times slower), card images sized
  50vw for the 2-up phone grid, SEO crawlers disallowed in robots.txt and answered 403 by the Worker, and the
  bubble no longer sends the site to /listings.
- **Every send re-rendered the page before the turn started.** `requireProfile()` set the cookie on each
  write, which makes Next re-render the current page into the action's response, and `after()` waited for
  it. → The cookie is set only when new, rotated or a month old; `startTurn` begins the turn at once, and the
  send waits ≤ 6 s for its first reply.
- **The database was ~96 ms away per query** (container in London, Neon in Virginia), ~20 queries a turn. →
  `constraints.regions: ["ENAM"]` (now Columbus, `cmh02`): 17–24 ms. Kigali requests travel further, and still
  come back faster (liveness 0.65–0.72 s, was 0.71–0.91 s).
- **Nothing bounded a stalled query.** The pool is now bounded (connect 5 s, query 15 s), and a turn with no
  reply after 15 s answers with the error and a Try again chip. Correction to the commit `eaf2ec2` message:
  production already ran `PrismaPg` over TCP (its env never set `DATABASE_URL_ADAPTER`; the WebSocket driver is
  `.env`'s local setting) — the fix was the pool's missing timeouts, not the driver.

Reading Workers Logs: what a visitor waited is the Worker's event (no `entrypoint`). The container's Durable
Object logs the same request again, and that event runs on until the object's next event or its 3-minute
alarm tick (~1 ms CPU, no status). So a 2–3 minute `MkanContainer` fetch in a quiet hour is bookkeeping, not
a stall: the 10-23 Bingbot `/ar/travel/trips/15097` (158.6 s) and 10-24's 05:00–05:45Z cron, favicon and
`/ar/host` (116–172 s) all answered in 0.1–1.1 s.

Numbers on prod from Kigali at 393 px after both deploys: typed first message → cards 1.55 s (server 0.7 s),
a tap → cards 0.83 s (server 0.3 s), both inside the send's own response.

Monthly only (Abdout, 2026-10-24): a few nights get one honest line and "Show monthly homes"; the wizard lost its
months/nights step; a stay-less search offers the budget under the cards (a budget tap settles the stay, so
brokers are still asked only once the tenant engages). New `agent.reply.*` / `agent.examples.room` rw strings are
machine-written like the rest.

Not done (measure first): the in-memory pool of agent homes and Prisma `relationJoins` (the search step is
~0.1–0.3 s now); long-poll/SSE (the send carries the first reply); lazy-loading the conversation-only
components on /find; a bigger container or edge image resizing (only if Workers Logs still show slow
`/_next/image` misses).

## 2026-11-30 — a Claude-like voice that guesses and asks one thing, and supply that stops waiting on silent brokers

Live numbers (7d): 20 real /find people, 18 shortlists, 20 broker asks, 6 answers, 0 available; 30d asks 58 sent, 44 no reply, 11 rented, 3 available; 0 deals. Two fixes, both pure-first:

**Voice (WhatsApp, web, TikTok DM share this stack).**
- Every clarifying turn is a short guess plus ONE question about the single most result-changing open field, with 2–3 options ("Sounds like a 2-bed in Kicukiro — 260K, 310K or 350K a month?"). `clarify-pure.ts` words it (en/fr/rw/sw/ar; budget, then area, size, type); the driver gets it as `state.suggestedAsk` and the prompt tells the model to translate and keep the options. The guard refuses a second question (`questionCount`). The web clarify card asks one field now (`clarifyFields` returns the first missing), not three.
- Infer before asking: `carry-pure.ts` `carryOverBrief` fills area and size from the pinned home (K-code, TikTok video, ad match: every route lands in `refHome`) where the tenant said nothing. The home's rent becomes only an *assumed band* (±15%) used to word the guess, never `maxPrice` (ref-budget-pure.ts: a home's price is not a budget). `state.assumed` carries it; the prompt forbids passing it to search_homes.
- Tighter: prompt target 220 characters, 1–2 lines (voice guard 3 → 2 lines, `MAX_LEN` 320 stays; driver guard 520 → 420). A warm opener only on the tenant's first turn (`state.firstTurn`; voice notices by `alreadySent`), a later greeting is refused unless they just greeted. `filler-pure.ts` bans "great question", "I'd be happy to", "feel free", "don't hesitate", "certainly!" and the French equivalents in the driver, notice and writer guards. Every earlier guard rule (no invented numbers, no person promises, never deny being an assistant when sincerely asked) is unchanged.

**Supply.**
- Pre-verify asks the brokers of the best 3 homes at once (was 2; already parallel). They must be 3 different brokers (`HomeBrokerQuality.brokerId`): a broker gets one message a day, so a second home of the same broker only waits. `AGENT_PREVERIFY=2` (or 1; 0 = off) switches back, default 3. The 1-a-day and 3-a-week caps (broker-gate, outbox) are untouched.
- Rank: a broker whose last two asks (each at least 24 h old) went unanswered gets `lastTwoSilent`: tier 1, −20, half the rate in `homeBrokerQuality` (never dropped when nobody else posted the home). A home confirmed free in the last 72 hours gets +40 in `rank.ts` and leads `preverifyTargets`.
- Limits: a broker's answer still arrives later by WhatsApp, so "lead with the first yes" is the existing path (confirmed-free first, then the honest "checking" lines), not a wait inside the turn. `ShortlistItem` carries no `confirmedAt`, so the 72 h rule bites in ranking (Candidate has it), not in the pre-verify sort until the item does.

Tests: `tests/agent/voice-clarify.test.ts`, `tests/agent/broker-parallel.test.ts`; `kigali-terms` (one clarify field) and `driver-pick` (PREVERIFY 3, `preverifyCount`) updated. Not run: `pnpm agent:eval-chat` (needs EVAL_DATABASE_URL).

## 2026-12-10 — the broker subscription (#134)

Subscribers, one zone-matched tenant a day (no tenant number or name), SUBSCRIPTION money with a receipt, one
renewal reminder: `subscription.ts`, rules in `src/lib/monetize/subscription-pure.ts`, `pnpm sub`
(docs/broker-subscription.md "Running it"). Subscriber lines skip the weekly ask budget and the silent rest
(`isSubscriberLine`); one a day, hours, the daily cap and STOP still apply.

Owed:
- Apply migration `20261210000000_broker_subscriptions`, deploy, `pnpm sub sends on`.
- The price and free month come from the draft Abdout has not approved yet (the roadmap also floated "first 2
  leads free").
- A native check of the new Kinyarwanda (lead, receipt, reminder).
- A broker's reply to a lead is read like any home offered unasked; it is not tied back to that tenant.
- A lead the outbox drops as stale is not retried (the tenant counts as already sent to that broker).
- The guarantee month is given by hand (`pnpm sub free`).

## 2026-12-11 — subscriber leads need the tenant's consent (#134)

A lead is only a tenant with a `BrokerRequest.consentAt` (picked a home, asked Mkan to check it):
`tenantConsented`, `subscription-pure.ts`. `TenantRequest.optInAt` is set by the line itself, so it does not
count. An "ask around" yes is not stored on its own, so it does not count either. This makes leads fewer:
check `pnpm sub preview` before promising the 3-a-month guarantee.
