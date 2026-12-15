# TikTok playbook: the page is Mkan's front door

> Abdout, 2026-11-07: "TikTok is our main entity. Take good care of it." Every WEEK sprint carries
> at least one TikTok prompt drawn from this file (`src/lib/monetize/roadmap.ts` STANDING_TASKS, the
> planner prompt in `scripts/sprint-cycle.ts`). Change one thing at a time, measure it, keep what
> moves the numbers. Update this file when an experiment teaches something.

## Browser — its own headless Chrome (2026-11-30)

Every TikTok script (`tt:upload`, `tt:inbox`, `tt:stats`, the search sweep, takedowns) drives **its own Chrome**:
headless, one profile (`~/.claude/chrome-tiktok-profile`), CDP `127.0.0.1:9223`, kept alive by launchd
`com.databayt.tiktok-chrome` (kun `.claude/bin/chrome-tiktok-{run,agent}.sh`). The one door is
`scripts/crm/tiktok-browser.ts`: `openTikTok()` → `ttPage()` → `requireLogin()`. It never attaches to the
session vault (:9222) and never shows a window.

- **Why:** the vault is Abdout's own browser and holds two profiles. On 11-23 the jobs slid from the
  signed-in "databayt" profile into "Your Chrome" and asked for a QR every day. A month on one QR (10-21 → 11-23)
  shows the session itself lasts. Their `newPage()` calls were also the tabs that kept popping up.
- **Sign in:** `pnpm tt:login` shows the QR in Preview (scan it with the TikTok app). `--from-vault` copies a
  signed-in vault profile's cookies instead (read-only). `--status` prints in or out.
- **Logged out:** the preflight reads the `sessionid` cookie with no navigation, sends one #mkan line
  per 12 h, and the job exits 77. There is no more /login storm.
- **If TikTok ever challenges headless:** `TIKTOK_CHROME_MODE=hidden bash ~/.claude/bin/chrome-tiktok-agent.sh install`
  runs the same profile headed, hidden and unfocused.
- `chrome-tiktok-agent.sh status` reports state. The log is `~/.claude/chrome-tiktok.log`.

## Why TikTok first

Every tenant who reaches a broker started as a viewer. 30 days to 11-08: 17 posts → 2,248 views →
**0 viewers wrote** — not one chat has ever sent a post's code, and the "58 people wrote → 17 asked a
broker" read on 11-07 was the team testing the bot (Abdout, 2026-11-08; the scorecard now leaves the
team out: `src/lib/monetize/team.ts`). Getting a viewer to write is the first job, before reach.
More reach and more interaction feed every step below them, and a viewer who follows sees the next
home without being found again.

## The numbers (the TikTok tile on /monetize, `scorecard.ts`)

| Number | Target | What it says |
|---|---|---|
| Posts a day | ≥ 3 | Enough chances to be shown |
| New followers a week | ≥ 20 | The page grows, so each post starts warmer |
| Views a week | ≥ 4,200 | 3 posts a day × 200 views |
| Views per post | ≥ 200 | The algorithm keeps showing our videos |
| Like rate (likes ÷ views) | ≥ 3% | The home and the video please |
| Interaction rate ((likes + comments + shares) ÷ views) | ≥ 5% | People engage, which the ranking weighs above likes alone |
| Follow rate (new followers ÷ views, a week) | ≥ 1% | Viewers want the next home too |
| Viewers who write (chats ÷ views, 30 days) | ≥ 1% | Reach turns into tenants: the conversion |

Data we do not have yet, and should add (a loop task): per-post watch time and completion, profile
visits, shares and saves per post (TikTok Studio analytics, read in the logged-in Chrome like `tt:stats`).

## What TikTok rewards (sources below)

- **Watching to the end, and watching again.** TikTok says a strong signal, such as finishing a
  longer video, weighs more than a weak one; the guides rank watch time and completion first,
  then rewatches, shares, saves and comments. Likes count least.
- **What the video says it is.** Captions, sounds and hashtags are "video information". Search
  also reads the on-screen text and the spoken words, so the words people search for belong in the
  first line of the caption and on screen in the first seconds, all saying the same thing.
- **Follower count is not a direct factor** (TikTok). A new page can reach far on one good video;
  the first audience is a small test group, then wider if they watch.
- **Variety.** The feed avoids two videos in a row from one creator or one sound: post spread through
  the day rather than in bursts.
- **Hook early.** TikTok's ad guidance says to put the hook in the first 6 seconds; most guides say 1–3.
  For a home: the best room and the price on screen at once.
- **Native and simple beats polished.** Real tours, natural light, captions on screen (many watch muted).
- **Trust.** Rental scams are common on TikTok: a study flagged most TikTok rental listings it checked;
  a non-local number and below-market prices were top warning signs. A local number, real prices and
  "checked by Mkan" earn the trust a scam page cannot.

## The levers, where they live, and how to test them

Each is one experiment: alternate posts with and without the change (or one week against the last),
at least 10 posts per side, and judge on views per post, like rate, interaction rate and follow
rate per post (`TikTokPost.views`, `likes`; page stats for followers). Record it in **Experiments**
at the end of this file and as the sprint lesson; keep the winner as the default.

1. **The hook on screen.** In the first second, a text line on the video: "2 bedrooms · Kimihurura ·
   400k/month". It is both the hook and the search keyword (on-screen text is read). Where: the render
   step in `scripts/crm/tiktok-post.ts` (the end card is drawn there already).
2. **Length.** Trim listing videos to 12–25 s so most viewers finish; open on the best room, not the gate.
3. **Search-first caption.** First line in plain words people search: "House for rent in Kimihurura,
   Kigali: 2 bedrooms, 400,000 RWF a month". Full sentences, then 3–5 hashtags (#kigali #houseforrent
   #inzuikodeshwa + the area). Where: `captionFor` in `scripts/crm/tiktok-post-pure.ts`.
4. **Ask for the follow.** "Follow for new Kigali homes every day" in the caption and on the end card.
5. **Ask a question.** "Which area should we show next? 👇": comments are a stronger signal than likes,
   and the answers are demand data. Replies to comments go out from a person (Abdout's call), never automatically.
6. **Cadence.** Every day, spread over the evening hours Kigali scrolls (17:00–21:30, the plan-B slots);
   never two in a row from the same broker's footage.
7. **Series and pins.** Playlists by price and area ("Under 200k", "Kimihurura"); pin three videos: "How
   renting with Mkan works" (free viewing, no fee, WhatsApp the code), the best-viewed home, a trust video.
8. **Conversion path.** The code in the caption + WhatsApp number (live; the second line since 11-08,
   where TikTok shows it before "more"); a chat that says "on TikTok" or "saw your video" counts as
   TikTok's without the code (`refSourceOf`); the WhatsApp link in the bio
   (Business account: check the follower minimum), and the same instruction as the pinned comment.
   The whole setup behind it — Databayt Ltd, the business number, mkan.rw, the verified Business page,
   MoMo — is [kun.databayt.org/en/docs/mkan-setup](https://kun.databayt.org/en/docs/mkan-setup); the bio link
   opens mkan.rw → the homes from our videos (`/[lang]/tt`), and those chats are tagged `tiktok_bio`.
9. **Sound.** Keep the broker's sound with spoken numbers muted, or test a Commercial Music Library
   track (business accounts may only use that library).
10. **Trust line.** "Checked by Mkan: real home, real price, free viewing" on the end card.
14. **"Guess the rent" series** (docs/engage.md). Our weakest numbers are comments (about 0.2%) and interaction
    (about 2.2%). Post a home with its details but not its price on screen, ask "What is the rent? Guess in the
    comments", and reveal the next day: the rent, and the area range from `priceCheck` ("similar homes in Gikondo
    rent 90k-190k, 10 homes"; ranges only, never "worth X"). Rules: only a home a broker confirmed free in the last
    72 h (the reveal must stay true), the reveal quotes the broker's real ask, and no reply to a comment goes
    out automatically. Two posts a week, so it never crowds the daily homes. Text and the standing task only:
    nothing here posts by itself. Metric: comments per 1,000 views and interaction rate on the series' posts
    against the other posts of the same week; keep if comments per 1,000 views at least double over 10 posts, drop below 1.5x.

## Rules

(Numbering: the 2026-11-30 rows reuse "lever 12" and "lever 13" for card v3 and hashtags v3, which the 11-15 rows below already use for the 1,000-followers road and the cadence cap, and the guess-the-rent series above is lever 14 beside the short code: renumber on sight; the flag names are the stable handle.)

- One lever at a time; the loop never posts by hand and never replies to people (gated).
- A change that cuts views per post by more than 20% over 10 posts is rolled back.
- Every finished experiment updates this file: what moved, by how much, kept or dropped.

## Experiments

One line each, newest first: date started · lever · the change · baseline · result (date judged) · kept or dropped.

- 2026-12-15 · lever 14 ("Guess the rent") · built, switch OFF (`TIKTOK_GUESS_RENT=1` is the flag name; nothing posts by itself) · `scripts/crm/tiktok-guess-rent-pure.ts` holds the rules and the two captions: only a home a broker confirmed free in the last 72 h (`guessEligible`), two a week (`guessSlotFree`), day 1 asks "What is the rent?" with no price, day 2 reveals the broker's real ask and the area range from `priceCheck` as a range only, left out when under 5 homes stand behind it (`revealCaption`); tests in `tests/crm/tiktok-guess-rent.test.ts`. It is the one change of this week, chosen for the weakest real numbers (interaction 2.0% against 5%, follow rate 0.31% against 1%) because its control is the same week's other posts, which suits a window already crowded with unjudged levers (12-07 follow ask, card v4, the 11-30 four) · baseline 12-08 to 12-14 (20 posts at least a day old): interaction 2.0% (tile), comments 0.7 per 1,000 views (page: 32 comments / 37,383 views since the start, 0.86), median views 156 · a person picks the home and posts both days; Abdout switches it on · judge on 10 posts of the series: keep if comments per 1,000 views at least double against the same weeks' other posts, drop below 1.5x · result: not started
- 2026-12-15 · note for a later week (not a change) · 48 of the 70 featured videos in the last 7 days were REJECTED at the clean step (video reject rate 0.73), mostly for text added on 16-26% of the frame; the clean step has more to lose than any caption lever. Look at the broker footage that survives (which brokers, which kind of overlay) before the next week's pick, and whether a crop that trims 16-26% still leaves a usable frame · result: noted
- 2026-12-15 JUDGED (the 12-14 re-reads; data from the TikTokPost records, posts at least a day old, views as of 12-15; the 12-14 and 12-15 posts are too young)
  - lever 4 again (follow ask v2, on since 12-07): followers 125 → 149 in the week (24), views that week 7,617, follow rate 0.31% against the 0.29% bar (baseline 0.24%): the keep rule is MET. The roll-back rule is ALSO tripped: the median of the 20 posts since 12-07 is 156 views against the 288 baseline (n=16 posts two days or older: 166), under 230. Not resolved by this read: the same window carries card v4, the company line and posts that are still gathering views, and the follower gain is page-level. KEPT PROVISIONALLY, not rolled back; re-judge 12-21 with posts split by age. If the median is still under 230 then, set `TIKTOK_FOLLOW_ASK=0` in the Mac's mkan .env.
  - card v4 (lever 16, on since 12-10 06:45): 11 mature v4 posts (12-10 to 12-13) have median 156, mean 172 views, interaction about 2.0%: CLEARS the 111 floor, which is this lever's stated bar. Against the v3 posts of 11-30 to 12-09 (median 269) the fall is 42%, but the v3 posts of 12-07 to 12-09 alone (the same weeks, same company line) have median 184, so the card's own share is about 15%, inside the 20% line. KEPT; the whole page's views drifted down since early December and the card is not the cause.
  - the 11-30 rows (card v3 on 11-30 17:20): 17 v3 posts to 12-09 have median 269 views, floor 111 cleared, against a median of about 530 for the 10 mature v2 posts before it: a fall of about 50%, but the v2 posts had two to four more weeks to collect views and the best of them (10,000) is an outlier of the sort the median ignores. Card v3 is superseded by v4. Tags v3, the short code (lever 14 of 11-30) and the comment replies share these posts with no arms, so they are NOT judged: 17 posts, 7 TikTok chats in 7 days on 7,617 views (0.9 per 1,000). A clean test of each needs its own two arms; none is scheduled.
  - posts a day: the tile read 0 because the page read stops at 60 videos; it now counts TikTokPost rows with status POSTED and postedAt in the last 7 days (20 posts, 2.9 a day, `posted7` in `score-samples.ts`, issue #148). Followers a week 24 against 20.
- 2026-12-08 · not a lever (business setup) · the glass card carries "Mkan is a product of Databayt Ltd · TIN …" on every new render (`TIKTOK_COMPANY_LINE=0` turns it off) · no arms; it shares its window with the unjudged levers, so read their verdicts with this in mind · the 20% views rule applies.
- 2026-12-07 · lever 4 again (ask for the follow, v2 caption) · ON (`TIKTOK_FOLLOW_ASK=1` in the Mac's mkan .env) · every post's caption gets "Follow for new Kigali homes every day" under the WhatsApp line (which stays line 2); every post, not two arms, because Studio gives us no per-post followers; the first posts may be renders made before the switch · baseline 12-07: followers 125, followersWeek 34, tile follow rate 0.24% (target 1%), page views that week about 14,000 · shares its window with the four unjudged 11-30 levers · judge 2026-12-14 on at least 10 posts carrying the line: keep if the tile's follow rate reaches 0.29% (1.2x); roll back if those posts' median views fall under 230 (-20% on the 288 median of the 12 posts before) · result: pending
- 2026-12-15 · lever 17 (card v5, the simple banner) · ON since 2026-12-15 evening (`TIKTOK_CARD=v5` in the Mac's mkan .env; replaces v4, which stays as the way back) · one flat light box at the bottom safe line, narrower, two lines in one text size: the title ("Home for rent in …") for about 3 seconds, then the facts ("4 bed · 2 bath", the franc sign, "300K/mo"). No corner mark, no contact line: the WhatsApp number, the code and the company line are in the caption · baseline, the 10 newest v4 posts older than 48 h: mean 171, median 155 views · judge on 10 v5 posts older than 48 h, and watch the chats that bring a code too, since the number left the picture: keep at a median of 125 or more, else back to v4 · result: pending
- 2026-12-10 · lever 16 (card v4, the reference banner in Liquid Glass) · ON since 2026-12-10 06:45 (`TIKTOK_CARD=v4` in the Mac's mkan .env; replaces v3) · Abdout's 12-09 reference (a Sky News frame) gives the place: one box in the lower middle (x 64..928, centred at 64% of the height, never into TikTok's caption area) with a white corner bracket on its top-left outside corner, Geist Bold start-aligned: "Apartment, Kimironko" / "RF 2.9M / month" / "WhatsApp chat only · 0780 984 777 · No. 55"; the material is v3's Liquid Glass (12-10): frosted white veil set by `cardTintV3` on the picture under the box itself, sheen, bright rim, rim refraction, soft wide shadow, dark ink. The company/TIN line (12-08) stays on the card as a faint fourth line (Geist Bold 24, 60% ink); the caption does not carry it. Fixed the same day: an odd box height failed every v4 render in ffmpeg (4:2:0 crop vs the maps), so `boxV4` keeps height and top even. Renders made under v3 are set aside at upload and made again (`cardStale`). Stills: `pnpm tsx scripts/crm/tiktok-v4-preview.ts --out=<dir>` · CONFOUNDS the 12-14 re-read of v3 (the card is the change after 12-10) · baseline: the v3 posts of 11-30 to 12-09 · judge after 10 mature v4 posts; floor 111 views/post · result: not started
- 2026-12-07 VERDICT lever 4 (the 11-07 row below) · 29 asked and 34 not asked, posted 11-08 to 11-15: median views 31 against 35, like rate 0.99% against 1.60%, interaction 1.14% against 1.96%; follower gain is page-level and cannot be split by side. INCONCLUSIVE on follows; not run as two arms again · lever 3 (queued 11-08, never switched on) is superseded by the v2 caption and stays off.
- 2026-12-07 VERDICT lever 11 (format v2) · KEPT: 19 posts 11-16 to 11-30 have median 466 and mean 1,214 views (floor 111), like rate 1.52%; the last 10 before it had median 96, mean 106, 0.38%. The 5-a-day cap started the same day, so the gain is not the format's alone.
- 2026-12-07 VERDICT lever 12 of 11-15 (road to 1,000 followers) · followers 25 to 67 by 11-22, 42 a week against a target of 75: target MISSED, direction up; shared with the cap and v2.
- 2026-12-07 interim, the four 11-30 rows (card v3, tags v3, short code, comment replies) · they went on together; 11 posts at least a day old: median 290, mean 465 views, interaction 1.88%, comments 0.98 per 1,000, against the 10 before: median 469.5, mean 1,696, 2.24%, 1.06. NOT judged: the earlier posts had one to three more weeks to collect views. All clear the 111 floor. Re-read 12-14 with both sets older; if the fall is still over 20%, the card is the first suspect.
- 2026-12-07 broken gauge (FIXED 2026-12-15, issue #148: the count now comes from the TikTokPost records; the text below is the 12-07 finding) · the tile's "Posts a day" reads 0 because the page read stops at 60 videos, so the count never grows (12 homes were posted in the 7 days, 1.7 a day). "Views a week" stays close to the page's real week (new posts plus what older ones gained, less the small totals that leave the 60), so it and the follow rate remain usable.
- 2026-11-30 · lever 14 (2-digit home code, no "K") · ON since 2026-11-30 17:20 (`TIKTOK_SHORT_CODE=1` in the Mac's mkan .env) · a viewer types "72", not "K6972": 90 numbers (10–99) for the homes live on the page, reserved when a home is rendered (the card and caption are made then), kept in WaState `tt-short-codes` (no schema change; `scripts/crm/tiktok-short-code-pure.ts`, I/O in `tiktok-short-code.ts`), given back when the home is taken (Listing.lostAt) or its render died, and 21 days after its post; the number freed longest ago goes out next; with all 90 live the K code stays (about 5 posts a day for 21 days is 105, so expect this at full pace). The card pill reads "No. 72" and the caption says "send 72"; the K code stays the home's identity in the ledger, the files and TikTokPost.ref, and old "K6972" messages resolve forever. Resolver: `homeForShortCode` in `src/components/agent/home-ref.ts` ("72", "#72", "no 72", "nimero 72", "numéro 72", "رقم 72" only; never a number inside a sentence). wired into the chat (`whatsapp-chat.ts` → `homeForShortCode`, never as the answer to the agent's own question; deployed in 8391d65) · baseline 13 of 72 chats in 30 days used a K code · metric: chats that carry a code, per 1,000 views; keep if it rises at least 1.5x over 10 posts, drop below 1.1x · tt:stats and the upload settle read "send 72" back through the pool · result: not started
- 2026-11-30 · lever 13 (hashtags v3) · ON since 2026-11-30 17:20 (`TIKTOK_TAGS_V3=1` in the Mac's mkan .env) · the v2 caption's last line becomes at most 6 tags, deduped, most specific search first: #apartmentforrent or #roomforrent (a house's type tag is #houseforrent, listed once), #houseforrent, #kigali, the area, #inzuikodeshwa, #rwanda (`tagsV3` in `tiktok-post-pure.ts`); today it is #kigali #houseforrent · baseline: no usable one. Read-only check of our own posts, 2026-11-30: only 35 of 91 posted homes still have a caption file, all 34 mature ones carry #kigali #houseforrent so those two cannot be compared; the 7-tag posts (old format, median 93 views, n=18) and the 2-tag posts (v2 format, median 362, n=16) differ in the whole format, not the tags, and the area tags have n of 1 to 8 with no pattern. No signal either way, so this is a clean test, not a decision · metric: views per post and the share reaching 50 views, tags v3 against the 2-tag v2 posts of the same two weeks, 10 per side · result: not started
- 2026-11-30 · lever 12 (card v3, a light Liquid Glass banner at the top) · ON since 2026-11-30 17:20 (`TIKTOK_CARD=v3` in the Mac's mkan .env; v2 stays the code default) · full-width banner at y=150 (x 48..1032, under TikTok's top bar), frosted white glass over the blurred video with a thin bright rim, soft wide shadow and a sheen; dark ink #1a2530; title "2-bedroom house in Kimihurura" (Bricolage Grotesque SemiBold), facts "2 bedrooms · 1 kitchen · 1 bathroom" (Figtree Medium, only what the listing has; the kitchen only when it carries the Kitchen amenity), the rent as R₣ 300K / mo (Figtree SemiBold, the franc sign from `assets/rwf.png` as an ink mask), the code in an accent pill at the right end, the WhatsApp number beside it only when it fits; the white veil is as opaque as the dark end of the picture needs (4.5:1 against the ink) and more opaque over bright footage (`cardTintV3`). Text is drawn from the font outlines (`tiktok-v3-text.ts`) because sharp's text input ignores `fontfile` on this Mac and draws a system face. Stills: `pnpm tsx scripts/crm/tiktok-v3-preview.ts --out=<dir>` (nothing is posted) · baseline: the 10 mature v2 posts · judge after 10 mature v3 posts; same floor as lever 11 (111 views/post) · result: not started
- 2026-11-30 · lever 15 (answer the comments) · ON since 2026-11-30 17:20 (`TIKTOK_COMMENTS=1` in the Mac's mkan .env) · in `tt:inbox`, after the DMs, the hidden vault page reads the comments under our last 10 posts and answers each price / place / "still free?" / contact question (English, Kinyarwanda, French) once with the code and "WhatsApp 0780 984 777"; at most 20 a Kigali day, state in WaState `tt-comments` (`tiktok-comments-pure.ts`). This changes the rule below ("never replies to people", lever 5: replies go out from a person): Abdout's call to lift it for these questions only; selectors checked on the live page 2026-11-30: the list opens only after a click on the comment icon, and the author is the handle in the profile link; the first `--dry` read K6972's 5 comments and would answer 2 · metric: TikTok chats per 1,000 views and comments answered · result: not started
- 2026-11-15 · lever 13 (cadence: a cap on posts in any rolling 24 h) · at most 5 posts in any 24 h (`CADENCE.defaultCap`, state in `scripts/crm/.data/tiktok/cadence.json`), enforced in tt:upload whatever the mode (`--force` bypasses by hand), the daily pick cut to match (POSTS_FLOOR 4, POSTS_CEILING 5; TIKTOK_POSTS_MAX still overrides), 5 upload slots (07:00, 11:30, 15:30, 18:30, 20:30, all already cron times, no reinstall), and a weekly evidence loop (`tt:cadence`, and the daily 21:00 tt:stats line) that re-measures the cliff and moves the cap one step (3 to 8) · baseline, prod posts at least 24 h old, n=59, by posts in the 24 h before each one: 0–5 prior posts median ~140 views (14 of 14 reached 50 views); 6+ prior posts median ~6 views (0 of 45 reached 50). Time of day and spacing barely mattered; the over-posting also suppressed the next day's first posts · rule: raise the cap by 1 when posts at the cap's position hold at least 50% of the median views of positions 1–3, lower by 1 below 25%, otherwise hold; at most once every 7 days, with at least 5 posts in both groups, only posts older than 48 h from the last 28 days. House posting is never switched off: the cap bounds volume and never goes under 3 · judge weekly (tt:cadence) · result: pending
- 2026-11-15 · lever 12 (the road to 1,000 followers, organic only: Abdout chose $0 for paid reach) · (a) the WhatsApp assistant adds one line with the page link under the first reply that shows homes, once per phone, ever (scripts/wa/tenant-pure.ts followLine, wa-tenant.ts, state key tfollow:<phone>); (b) the first "what a budget gets" video, "What 300k a month gets you in Kigali" (K6739 200k Nyamirambo, K6424 230k Nyamirambo, K6719 250k Gatenga, K6668 350k Kagarama), needs on-screen prices, so it needs Abdout's yes on text; (c) a person shares the top 3 posts to Kigali rental Facebook groups, WhatsApp Status and Instagram Reels, and asks brokers who said yes to repost and tag @mkan.rw (texts in kun content/docs/mkan-tiktok.mdx, "The road to 1,000") · baseline 25 followers (Studio 11-15 05:00), follow line on even posts since 11-07, 14 posts on 11-14 against the guide's 3–5 · metric: followers a week (target 75) and views per post · judge 2026-11-22 · result: target missed, 42 followers a week against 75 (see the 2026-12-07 verdict above)
- 2026-11-09 · lever 11 (format v2 — Abdout's call, a bundle: levers 1, 3 and 9 together) · the broker's video cleaned of everything added on top with no blur (scripts/crm/video: Vision tells a caption held still on the screen from text in the scene; trim, crop or fill from other frames, LaMa only for small leftovers; skipped when it cannot be cleaned), a text-only glass card (price, home, area, WhatsApp + code), a Commercial Music Library track chosen in Studio with the broker's audio muted, and the short English caption with no emoji (WhatsApp stays on line 2) · TIKTOK_FORMAT=v2 — LIVE since 2026-11-15 (Abdout approved; `.env` TIKTOK_FORMAT=v2 TIKTOK_V2_LIVE=1; each render also leaves `<ref>.fcproj` for a hand re-cut in FilmCraft) · baseline: the 10 mature posts before the switch (views/post, like rate, follow rate, TikTok chats per 1,000 views) · judge after 10 mature v2 posts; the floor is 111 views/post · never rolled back to the blur: if it loses, the card, the sound or the caption changes · lever 4 (follow ask) stops here at 5/16 — the new caption has no follow line · result: KEPT (see the 2026-12-07 verdict above)
- 2026-11-08 · lever 8 (conversion path) · the `📲 WhatsApp … — send "K…"` line moves from the third caption line to the second (under the search line when lever 3 is on), so it shows before "more"; both lever-4 arms get it, so the follow test stays fair · baseline 0 TikTok chats in 17 posts / 2,248 views (no message ever carried a code; viewsToChats now counts TikTok-tagged chats only) · metric: TikTok chats per 1,000 views on /monetize ("TikTok viewers who write") · judge after 10 posts with the new caption · result: pending
- 2026-11-09 · lever 8 (conversion path) · audit only, nothing changed: caption line 2 carries the home code + WhatsApp line (captionFor); the video carries no on-screen code by Abdout's 2026-11-05 "no text on the video" decision, so an on-screen code needs his yes · /tt (459f657) and the tiktok_bio tagging are built and tested but not deployed (this run may not deploy) · result: pending

- 2026-11-08 · lever 3 (search-first caption) · QUEUED, switch OFF (`TIKTOK_SEARCH_CAPTION=1` turns it on) · first line in plain searched words ("House for rent in Kimihurura, Kigali: 2 bedrooms, 400,000 RWF a month"), then 3–5 hashtags incl. #inzuikodeshwa and the area; code, WhatsApp line and askFollow tag kept · baseline follow rate 0.32%, viewsPerPost 115, like rate 2.5% (66 likes / 2,650 views, tt:stats 11-07 19:01) · turns on the day lever 4 is judged, never before · result: never switched on; superseded by the v2 caption (2026-12-07)
- 2026-11-07 · lever 4 (ask for the follow) · every even post number's caption adds "Follow for new Kigali homes every day" (English + Kinyarwanda) after the home code and WhatsApp lines; odd posts unchanged; tagged `askFollow` in the ledger and queue · baseline follow rate 0.31%, followersWeek 5.8 · judge after 10 posts per side, compare views, likes and follower gain · result: inconclusive on follows (see the 2026-12-07 verdict above)
  2026-11-08 fix: the 11-07 posts carried no tag because they were queued before lever 4 shipped (20:33); every pick since writes `askFollow` to the ledger and to `TikTokPost` (new columns `askFollow`, `waLine`), and `tt:stats` now reads both marks back from the live caption, so the 11-07 posts are classified too. Per-post comments, shares, saves, watch time and completion are stored by `tt:stats` (Studio fields need the logged-in Chrome; migration 20261108120000_tiktok_post_per_post_numbers).
  interim 2026-11-08: askFollow 0 of 10 posts per side in the ledger (the 11-07 posts predate the tag or carry none; 3 posted 11-07, none tagged), so no per-side numbers yet. Page-level tt:stats 11-07 19:01: followers 21, views 2,650, likes 66, comments 0, shares 5, 10 home videos; followers gained since lever 4 began (20 → 21) = 1, not attributable to a side.
- 2026-11-06 · lever 6 (cadence) · posts spread ~5.5 h apart instead of one 07:00 burst · baseline viewsPerPost 139 · not due until 10 spread posts · result: pending
  interim 2026-11-08: 11 spread posts in the ledger (9 on 11-07, 2 on 11-08), 13 home videos / 836 views = 64 views a post against 139 (−54%, past the −20% rollback line). Not a verdict: 5 of the 11 are under 24 h old and views keep growing for days, only 6 are mature, and levers 4 and 8 changed the captions in the same window. Judge on 10 mature spread posts (≈ 11-10); roll back only if the mature ones still sit under 111.
  interim 2026-11-08 18:00: 16 spread posts in the ledger (2 on 11-06, 9 on 11-07, 5 on 11-08); the 6 older than a day average 109 views against 139 (−22%, just past the −20% rollback line but 2 under the 111 floor of the rule above), all 16 average 54. Still not a verdict: 10 mature posts are due ≈ 11-10 and levers 4 and 8 share the window. Per-post interaction (likes+comments+shares+saves over views) last 7 days: 2.1% of 856 views; best K6552 4.9% of 184, worst K6496 0.0% of 83. The comments/shares/saves/watch-time columns exist in code but migration 20261108120000_tiktok_post_per_post_numbers is not applied, so tt:stats cannot write TikTokPost yet (the ledger file is filled).
  interim 2026-11-08 evening: 17 spread posts in the ledger, 7 older than a day averaging 93 views against 139 (−33%, under the 111 floor); all 17 average 50. Not due: 10 mature posts arrive ≈ 11-10, and levers 4 and 8 share the window. tt:stats now fills the ledger for every post (16 of 17 carry the askFollow tag, 3 asked, and the lever-8 line mark); the TikTokPost columns stay unwritten until migration 20261108120000_tiktok_post_per_post_numbers is applied. Interaction last 7 days, 16 posts: best K6552 4.9% of 184, worst K6496 0.0% of 83.
  interim 2026-11-08 night: 20 spread posts in the ledger, 8 older than a day averaging 104 views against 139 (−25%, under the 111 floor); all 20 average 44. Not due: 10 mature posts arrive ≈ 11-10, and levers 4 and 8 share the window. tt:stats re-run: ledger filled, TikTokPost write still fails ("column comments does not exist") until migration 20261108120000_tiktok_post_per_post_numbers is applied. Interaction last 7 days, 20 posts: 2.07%; best K6552 4.9% of 184, worst K6496 0.0% of 83.
  interim 2026-11-08 late: 20 spread posts in the ledger, 9 older than a day averaging 94 views against 139 (−32%, under the 111 floor); all 20 average 44. Not due: 9 of the 10 mature posts needed, the tenth matures ≈ 11-09/11-10; levers 4 and 8 share the window. Ledger carries askFollow on 20 of 20 spread posts (5 asked) and the lever-8 line on all 20; the TikTokPost write waits on migration 20261108120000_tiktok_post_per_post_numbers. Interaction last 7 days, 15 posts: 2.07% of 871 views; best K6552 4.9% of 184, worst with 50+ views K6496 0.0% of 83.
  interim 2026-11-08 (lever 4 count, sprint run): ledger counts per side = 5 asked / 15 not asked (20 spread posts); the asked side is short by 5 of 10, so lever 4 is NOT judged and lever 3 stays OFF (`TIKTOK_SEARCH_CAPTION` untouched). tt:stats could not refresh in this run (no logged-in Chrome), so the numbers are the ledger's; the TikTokPost columns still wait on migration 20261108120000_tiktok_post_per_post_numbers (apply it). Due: the 10th asked post lands ≈ 11-10 at the current pace and needs a day to mature, so judge ≈ 11-11; lever 3 goes live the same day with a baseline refreshed from that day's tt:stats.
  interim 2026-11-08 (sprint run, migration applied): tt:stats ran against Studio and wrote 20 TikTokPost rows (comments, shares, saves, watch time, completion where shown; askFollow and waLine marks). Lever 6 count: 20 spread posts, 9 mature (older than a day) averaging 94 views against 139 (−32%); the tenth matures ≈ 11-09, so NOT judged, no verdict. Levers 4 (5 asked of 20) and 8 share the window; lever 3 stays off. Interaction last 7 days: best K6552 4.9% of 184, worst K6496 0.0% of 83.
  (note: lever 4 overlaps the cadence run; judge its two sides against each other, never against 139.)
  2026-11-09 VERDICT lever 6 (tt:stats refreshed, 21 TikTokPost rows): 13 mature spread posts (older than a day) average 69 views a post against the 139 baseline (-50%), under the 111 floor, so the rule says ROLL BACK to the old slots. Caveat for the next test: all 13 are the 11-06/11-07 posts and 12 of them were not asked-follow; the evening slots drew 1-11 views each in their first day, so the evening hours did not beat the morning ones here. Not applied in this run: the schedule lives in the installed launchd jobs (`bash scripts/crm/install-tiktok-post.sh` after restoring the pre-02ef707 SLOT_HOURS, 07:00 then :30 past 08-22, in tiktok-post-pure.ts); needs Abdout to run it. Until then the evening slots keep running.
  2026-11-09 lever 6 ROLLED BACK (code): SLOT_TIMES in tiktok-post-pure.ts is the pre-02ef707 set again, 07:00 then :30 past 08-22 (retry 30 8-17, evening copy 30 18-22; EVENING_FROM 18:30), test updated; Experiment row cmw55i8np00007lsddy5zygje closed lost, result 69, note 'rolled back'. Levers 3 (OFF), 4 and 8 untouched. The installed schedule changes only after `bash scripts/crm/install-tiktok-post.sh`.
  2026-11-09 lever 4 count: ledger/TikTokPost per side = 5 asked / 16 not asked (21 posts, 1 asked post mature). Asked side is 5 of 10, NOT judged, no keep/drop. Asked posts so far average 4 views (all under a day old), not-asked 57; not comparable yet. Page followers 21 (tt:stats 11-09), 28 posts in the last 7 days, 1,933 views. Lever 3 (TIKTOK_SEARCH_CAPTION) stays OFF; its baseline for the day lever 4 is judged: follow rate 0.0025 (part.followRate at 11-09), views per post 69 mature / 44 all, like rate 72 likes / 2,997 views = 2.4%.

## Sources (read 2026-11-07)

- [How TikTok recommends videos #ForYou (TikTok Newsroom)](https://newsroom.tiktok.com/en-us/how-tiktok-recommends-videos-for-you)
- [Introduction to the TikTok recommendation system (TikTok Transparency)](https://www.tiktok.com/transparency/en/recommendation-system)
- [Creative best practices for performance ads (TikTok Ads help)](https://ads.tiktok.com/help/article/creative-best-practices?lang=en)
- [How the TikTok algorithm works in 2026 (Hootsuite)](https://blog.hootsuite.com/tiktok-algorithm/)
- [TikTok Algorithm 2026 Explained (SocialPilot)](https://www.socialpilot.co/blog/tiktok-algorithm)
- [TikTok SEO: actionable tips (SocialPilot)](https://www.socialpilot.co/blog/tiktok-seo)
- [How to Use TikTok for Real Estate in 2026 (Tom Ferry)](https://www.tomferry.com/blog/tiktok-for-real-estate/)
- [TikTok for Real Estate Agents: 2026 Guide (reel-e)](https://www.reel-e.ai/blog/tiktok-real-estate-agents)
- [Nearly 70% of TikTok rental listings raise red flags (Multifamily Executive)](https://www.multifamilyexecutive.com/apartment-trends/nearly-70-tiktok-rental-listings-raise-red-flags-study-finds)
- [How to drive TikTok leads to WhatsApp (ManyChat help)](https://help.manychat.com/hc/en-us/articles/19074496861468-How-to-drive-TikTok-leads-to-WhatsApp)
- [How to add a WhatsApp link to TikTok (Trengo)](https://trengo.com/blog/how-to-add-whatsapp-link-to-tiktok)
- [Pinned TikTok posts (Planoly)](https://www.planoly.com/blog/pinned-tiktok-post.md)

Most guide figures (point weights, the "3-second" rule, caption lengths) are vendor claims TikTok has
not confirmed: treat them as hypotheses for experiments, not facts.
