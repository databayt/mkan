# Demand — the people who reach Mkan

**Written 2026-11-16. The bottleneck now is the top of the funnel: almost nobody reaches Mkan.** The rental
agent, the WhatsApp line, the viewing loop and the deal pipeline all work. In the last two days 0 real people
wrote, on the web or on WhatsApp. This doc studies that number, says why it is low, and ranks what to do about
it. The live number is on [/monetize](https://www.mkan.sd/en/monetize): two cards, Web and WhatsApp, at the top
of the page.

> Abdout, 2026-11-16: "We want to know how many approach us in web alone and how many approach us from
> WhatsApp also alone … this number we will decide on all the processes that can rise with this number. So we
> know we have a problem even before, not after."

---

## 1. The number, defined once

- **A person** is a real profile: not the team, not a test phone, not one of Abdout's contacts, not an admin,
  not a headless browser, not a browser the team marked as its own (`REAL_PERSON`,
  `src/lib/monetize/team.ts`).
- **Their day** is the Kigali day of their first message.
- **Their channel** is where they first wrote:
  - **Web**: the /find chat or the bubble.
  - **WhatsApp**: the line, +250 780 984 777.
  - Someone who starts on the web and taps "Continue on WhatsApp" counts **once, under web**, and shows as
    "→ WhatsApp" there.
- **Target: 1 new person a day, both channels together (7 a week).** It is a floor, not a goal. It moves up
  once the data says what is reachable.
- **Upstream of a person**, counted since 2026-11-16 (`SiteSignal`), always as people, not hits:
  - **visitors**: home, /find, /today, /tt, /k, listings;
  - **chat opens**: the bubble or /find;
  - **WhatsApp taps**: every "Chat / Ask / Check availability on WhatsApp" button;
  - **where each came from**: a `?s=` marker, else the referrer.

Code: `src/lib/monetize/inbound-pure.ts` (the definition), `src/lib/monetize/inbound.ts` (the loader),
`src/components/monetize/inbound-cards.tsx` (the cards).

## 2. The study — what the numbers say

### The series (real people, by first day, 45 days to 2026-11-16)

| Kigali day | Web | WhatsApp |
| --- | --- | --- |
| 10-21 | 3 | |
| 10-22 | 13 | |
| 10-23 | 2 | |
| 10-24 | 6 | |
| 10-25 … 10-27 | 3 | |
| 11-01 … 11-05 | 3 | |
| 11-11 | 1 | |
| 11-12 | | 1 (from a /k page) |
| 11-13 … 11-16 | 0 | 0 |
| **Total** | **31** | **1** |

### What that means

1. **Launch week was mostly us.** On 10-22 the same starter-card text ("2 bedroom in Kicukiro") arrives from
   fresh browsers every one to two minutes. Next to it come wizard taps ("Months, Kicukiro"), the second
   starter card, and Sudanese Arabic ("داير بيت في كبيزا", "شقتي بغرفتين في كيا") from a Kigali site in its
   first days. That is the team testing from anonymous browsers, which pass the real-person filter. **The true
   baseline is lower than every number shown until now.**
   - The cards' admin list shows each person's first words with an "Ours" tap.
   - Cleaning launch week is the first job; every number below should be re-read after it.
2. **Since 10-27: 6 people in 20 days (0.3 a day), against a floor of 1 a day.**
   - A few read like real renters: "i want two bed rooms in kimironkio", "I need your services please! A friend
     of mine is looking for…", "Check K5811 for me".
   - Real demand exists, at a trickle.
3. **WhatsApp: 1 person, ever.** They came from a home's /k page on the web, not from TikTok directly.
4. **TikTok:**
   - About 2,700 views on 10 days of posting, 0 comments, 25 followers.
   - 1 chat traced to it: **about 1 chat per 2,700 views**.
   - At ~70 views a post and 5 posts a day, TikTok alone would bring about one person every 8 days.
5. **No source is recorded for any web person.** Every web chat says "web": nobody knows how they found the
   site. From 2026-11-16 the `?s=` marker and the referrer fix that.
6. **What happens after they arrive** (the next bottleneck, §7):
   - 30 of 32 were shown homes and 8 picked one;
   - 22 saw homes and picked none.

### What we could not see before 2026-11-16

- Site visits, WhatsApp-button taps and chat opens were not counted, outside the listing pages. So nobody
  could tell **reach** problems (nobody saw us) from **conversion** problems (they saw us and left).
- That is now counted, and the early-warning ladder (§5) reads it.

## 3. Why almost nobody arrives

1. **No audience yet.** 25 TikTok followers, about 70 views a post, no comment ever.
   - TikTok shows a new account to few people until it earns watch time and interaction.
   - We post houses, and houses alone don't make people stop, comment or follow.
2. **The web has no traffic source.**
   - Nothing sends people to mkan.sd:
     - no Google presence for "house for rent Kigali";
     - no Google Business Profile;
     - /k and /tt are noindex;
     - the trust gate hid the 4,685 Airbnb homes;
     - nobody shares links in the places renters ask.
   - A website with no inbound links is invisible.
3. **The WhatsApp door depends on one step that rarely happens.** A viewer must read the caption, find the
   number, open WhatsApp and type the code. The bio link isn't clickable under 1,000 followers. Every extra step
   loses most people.
4. **The first screen doesn't speak to a Kigali renter.** The English homepage hero offers nightly stays
   ("Book unique accommodations", islands, boats) and ends on "Inspiration for your next trip in Sudan". The
   Kigali calls to action sit in the strip under it.
5. **Trust.** Kigali renters have been burned by fake listings and brokers who vanish. A new brand with no
   reviews, no office photo and no faces asks for trust it hasn't earned yet.

## 4. The levers — ranked by people per hour of effort

The method is *Bullseye* (Weinberg, *Traction*): test the cheapest channels in parallel for a week each,
measure them with a `?s=` marker, then put the effort into the one or two that work. Every lever below has its
marker, a guess at people a week, a cost, and a rule to kill or keep it after one week.

| # | Lever | Marker | People/week (guess) | Cost | Keep if |
| --- | --- | --- | --- | --- | --- |
| 1 | **Post the day's homes where Kigali renters already ask.** 5–10 Kigali housing Facebook groups, WhatsApp groups and WhatsApp Status: the /today link plus the best home, every day. 20 minutes a day by a person. | `s=fb-<group>`, `s=wa-group-<name>`, `s=wa-status` | 3–10 | time only | ≥ 2 people from one group in a week |
| 2 | **Brokers repost their own cleaned video, tagging @mkan.rw.** Every broker who said yes gets their clean cut on WhatsApp with one line to post. | `s=broker-<handle>` (in the caption link) | 1–5 | time only | any broker's repost brings a chat |
| 3 | **Google Business Profile**, "Mkan — homes for rent, Kigali", at the Kimironko office, linking to /today, with weekly photo posts. Free; it shows in Maps searches. | `s=gbp` | 1–3 after verification | free, ~1 h set-up | profile views > 0 in 2 weeks |
| 4 | **Be findable on Google.** Make /today and the published homes indexable, with the words people type: "house for rent Kigali", "apartment Kimironko", "inzu ikodeshwa", "maison à louer Kigali". Each home's page title: "2-bedroom house for rent in Kimironko — 350,000 RWF". | referrer `google` | slow (4–8 weeks), then steady | dev time | impressions in Search Console grow week on week |
| 5 | **TikTok, comments first.** End every post with a question ("Which area should we show next?"), answer every comment within the hour, pin "WhatsApp +250… send the code". Add an informational video a week ("What 300k gets you in Kigali", "How renting works: deposit, commission"). | referrer `tiktok`, code | 1–3 | time only | comments > 0 and a chat a week |
| 6 | **Posters with a QR code** to /today at the campuses (UR, ALU, AUCA, Mount Kenya University) and in Kimironko / Remera kiosks: "Find a room near campus — free viewing". Students move every term. | `s=poster-<place>` | 2–5 per placement | ~5,000 RWF printing | ≥ 1 chat per poster in 2 weeks |
| 7 | **Partners who see people arriving in Kigali:** university housing and international offices, HR at employers who hire from outside Kigali, relocation agents, NGO admin teams. One message each, with a link that tells us they sent the person. | `s=partner-<name>` | lumpy; 1 partner can mean 5 a month | time only | any partner sends one person |
| 8 | **Referral.** Every tenant who gets a viewing gets a link to send a friend ("your friend's viewing is free too"). | `s=ref-<code>` | grows with deals | free | after the first viewings |
| 9 | **Paid Promote**, only on a post that already beat 200 views and 5% interaction. Goal: messages on WhatsApp, Kigali, 20–45, three days. Judge on people per dollar. | `s=promote-<post>` | unknown; test with $5 | money (Abdout chose $0 for now) | cost per person < 2,000 RWF |

**My advice: start with levers 1, 2 and 3 this week.** They cost nothing but a person's time, they put Mkan
where renters already are, and the markers make each one countable by next Sunday. Levers 4 and 6 come next.
Lever 9 waits until something organic works.

Two fixes make every lever pay more and need no new channel:

- **The homepage hero.** For English and Kinyarwanda visitors, lead with "Find a home to rent in Kigali — free
  viewing", one button to the chat and one to WhatsApp. The Sudan site keeps its own. This is Abdout's call;
  the hero is shared with the Sudan site.
- **Trust on every page.** Show the office in Kimironko, "a person from Mkan comes to every viewing", that Mkan
  never asks for money before a viewing, and the company name and TIN once Databayt Ltd's details are public.

## 5. Knowing before, not after — the early-warning ladder

A drop shows upstream before it shows in people. Each Sunday the numbers message reads the ladder from the top
and names the first step that fell by 30% or more:

| Step | Counted as | If it falls | First thing to do |
| --- | --- | --- | --- |
| **Reach** | TikTok views, site visitors | Fewer people saw us | More posting where renters are (levers 1–3); check TikTok didn't bury the posts (5-a-day cap) |
| **Intent** | Chat opens, WhatsApp taps | People came but didn't act | The pages' call to action: the hero, the strip, the /today and /k buttons |
| **Arrival** | New people (the two cards) | They tapped but didn't write | The WhatsApp door: is the line paired, is the hook alive (📡 alert), is the prefilled text right? |
| **First reply** | Shown homes | They wrote but left | The first screen of the chat: speed, the homes shown, the language |

The cards show the same ladder for the week: Web shows visitors → opened the chat → wrote; WhatsApp shows taps →
arrived, plus TikTok views.

## 6. The weekly rhythm

The canon is EOS, *Traction* (Wickman), principle #17: a weekly Scorecard of a few numbers, each with one owner.
A red number becomes an Issue to Identify, Discuss and Solve.

- **Owner:** one person owns "people reaching us" (suggested: whoever runs Mkan's social and sales).
- **Sunday 20:00:** the numbers message to Abdout leads with this number: web and WhatsApp this week vs last
  week vs 7, what moved upstream, the bottleneck, and the sources (which marker brought whom).
- **Monday:** the same block as a #mkan card. The owner picks **one** experiment from §4, gives its links a
  marker, and runs it all week.
- **The next Sunday:** keep it, kill it, or double it, by the rules in §4.
- **The sprint loop** carries a standing weekly "Inbound" task, so it plans for this number whenever it runs.

## 7. The next bottleneck — after people arrive

Once 7 people a week arrive, the funnel's weakest step is **shown → picked: 27%.** 22 of 32 saw homes and picked
none. The likely reasons are fit, not the bot:

- the area they asked for has few homes;
- the price is above what they said;
- the homes don't match on furnishing or size;
- they only wanted to look.

The work then:

- read each "picked none" chat's request against what was shown;
- widen supply where requests cluster (the TikTok sweep and broker asks by area);
- add one line under the homes, "None of these? Tell me what's wrong", so a quiet tenant tells us why.

The /monetize ladder marks it as "next" now, so the move is ready when this one turns green.

## 8. What not to do

- **No more conversion features until people arrive.** The 11-15 report said it, and these numbers say it
  again.
- **No bought followers, no spam in groups.** One useful post a day per group, the way a member would.
- **No paid reach before an organic post shows it works** (lever 9's rule).
- **Never stop the TikTok house posting.** Only the count is tuned. The other video kinds come on top.

## 9. Experiments

One at a time. Each has its marker, its baseline and the rule that judges it.

**Reading on 2026-12-08** (the 7 days to that day, against the 7 before). The top of this doc is out of date:
inbound is **33 people a week against 23**, over the floor of 7. The falling side is the web.

| | This week | Week before |
| --- | --- | --- |
| New people, web | 4 | 9 |
| New people, WhatsApp | 29 | 14 |
| Web visitors → opened the chat | 32 → 3 | 33 → 7 |
| WhatsApp taps (people) | 9 | 5 |
| TikTok views | 4,360 | 5,191 |

- **Last week's experiment:** none was written here, and no `?s=` marker brought anyone, so there is nothing to
  judge. This week's sources are `organic`, `tiktok`, `k_page` and `web` only.
- The funnel's bottleneck after arrival is now **booked** (viewings), not inbound.

### E1 · Send a home to a friend — `?s=ref-k` (lever 8, started 2026-12-08)

- **Why this one:** /k home pages are the most visited door (32 people this week, 9 tapped WhatsApp) and had no
  way to pass a home on. Lever 8 said "after the first viewings"; this is its form that needs no viewing, no
  message from Mkan and no one's time. It brings friends to the web page; the ones who write do it on WhatsApp.
- **What:** a "Send this home to a friend" button on every free home's /k page (en, ar, rw). The link is
  `/{lang}/k/K<code>?s=ref-k`.
- **Baseline:** 0 people, 0 visits from `ref-k` (it did not exist). /k visitors: 32 a week.
- **Counted as:**
  - people: source `ref-k` in this week's WhatsApp sources (it counts over the /k page's `k_page` mark);
  - friends who visited: `SiteSignal` rows with `source = 'ref-k'` (a friend who chats on the web instead shows
    here as `chat_open`, because web people are all listed as `web`);
  - share taps: `SiteSignal` rows with `kind = 'share'` (a tap, not proof it was sent).
- **Guess:** 0–2 people a week. The pool is small.
- **Judge:** the first Sunday at least 7 days after the deploy. Sunday's message shows only the people; visits
  and share taps need a direct query of `SiteSignal`.
  - **Keep** if one real `ref-k` person arrived (a team test does not count).
  - **Move the button up** if there are no share taps but /k still has visitors.
  - **Kill** after two weeks with share taps and no person.
- A friend whose first visit in the last 30 days came from a marker or another site keeps that source, so they
  are not counted.

**E1 reading on 2026-12-12 (Saturday).** Live and working; no result yet. Too early to judge: the first Sunday
7 days after the deploy is **2026-12-20**.

- **On production:** the button shows on a free home's /k page in en, ar and rw, and shares
  `/{lang}/k/K<code>?s=ref-k`. A headless run with the beacon stubbed (nothing written) sent `visit`, `share` and
  `wa_tap` with source `ref-k`, and the WhatsApp text ended `s:ref-k`. The live `/api/track` stored a `share` and
  a `visit` row under a test source; both rows were then deleted. The tagger's tests pass (40 of 40).
- **So far:** 0 share taps, 0 `ref-k` visits, 0 `ref-k` people. Only 3 /k visits are counted after the deploy on
  record (12-10 05:01 UTC). The button may have gone live earlier, but that is not on record, so the /k visitors
  of the week (21) are not all people who saw it.

### The drop: 12-06 to 12-12, against 11-29 to 12-05

Read on the evening of 12-12, so the last day is not over.

| Ladder step | This week | Week before |
| --- | --- | --- |
| Reach: TikTok posts / views | 20 / 5,193 | 11 / 9,040 |
| Reach: web visitors (/find, home, /k) | 25 (4, 4, 21) | 43 (18, 12, 37) |
| Intent: chat opens / WhatsApp taps (people) | 1 / 4 | 9 / 13 |
| Arrival: new people (web, WhatsApp) | 20 (2, 18) | 43 (12, 31) |
| First reply: median seconds by day, unanswered | 3–6 s, 0 | 5–6 s, 0 |

- **Slot count is not the cause.** Posts went up, 11 to 20, while views fell. Both are short of 5 a day.
  Rejected renders went from 20 to 36 (by pick day), about two picks in three both weeks.
- **The shared-tab fix (12-11, #136).** Six upload slots failed that day before it. Posts per day were 1, 3, 2
  and 1 from 12-07 to 12-10, then 5 on 12-11 and 4 by the evening of 12-12. Those nine have no settled views
  yet, so the fix cannot be credited or blamed. A lost tab leaves no failed row, so the post records cannot say
  whether it also hit earlier days.
- **No broken step found.** The /k and /today WhatsApp buttons and the home chat bubble work on production.
  Every WhatsApp turn that arrived was answered (15 s at most), and the backstop poll, which is running, has
  recorded no webhook miss since 11-30. Whether every message reached us cannot be checked from here. A headless run of the rw home page logged one React hydration
  warning (#418); the bubble still opened.
- **TikTok: the views fell, and the cause is only partly visible.**
  - The week before had two posts over 2,000 views (K7106 3,311; K7201 2,301); this week had one (K7266 2,610).
  - WhatsApp arrivals were highest in the days around those posts. This is timing, not a proven link.
  - The typical post looks lower too: a median of 244 for this week's nine ordinary posts that were 2 days old
    or more when read, against 332 for the week before's nine. The older ones had longer to collect views.
  - The 5,193 is not final: 4 posts had no views read, and 6 were read within 30 hours of posting.
- **Web: the data does not show a cause.** All 25 visits this week are `direct` (39 of 44 the week before), so we
  cannot tell which door closed. Some /k visits are probably people already chatting, opening links the line sent them.
- **Nothing was changed for the drop.** There is no technical fault the data supports.
- **Next reading:** on 12-20, with E1, compare views of posts at the same age.

**E1 reading on 2026-12-14 (Monday).** Still too early (judged 12-20). The 7 days to now: 0 share taps, 0 `ref-k`
visits, 0 `ref-k` people, 17 /k visitors (all `direct`). Those 17 cannot yet be split from
brokers and tenants opening links the line sent them, so its "move the button up" rule waits for 12-20 and the
button was not moved.

### E2 · Forward today's homes — `?s=wa-friend` (lever 8 from WhatsApp, built 2026-12-14, issue #144)

- **Why this one:** WhatsApp is where people arrive (14 of 17 this week) and someone hunting knows others who are.
  It needs no person's time and writes to nobody first: the line is part of a reply the tenant asked for. It does
  not touch the /k button, so E1 reads as before; it has its own marker.
- **What:** under a chat's **first** list of homes, one line: "Know someone else looking? Forward them today's
  homes:" with `/{lang}/today?s=wa-friend` (en, ar, rw, fr, sw). Once per chat; not on the today list, not in a
  TikTok DM.
- **Baseline:** 0 people, 0 visits from `wa-friend` (it did not exist). New people this week: 17 (web 3, WhatsApp
  14), against 43 (8, 35) the week before. Shown → picked: 27% (§7).
- **Counted as:** people with source `wa-friend` in the week's WhatsApp sources (it counts over the page marks);
  `SiteSignal` rows with `source = 'wa-friend'` for visits and WhatsApp taps. Visits include the sender's own taps,
  so judge on people.
- **Guess:** 0–3 people a week.
- **Judge:** 2026-12-27 if main ships by 12-20, else the first Sunday at least 7 days after it ships.
  - **Keep** if one real `wa-friend` person arrived (a team test does not count).
  - **Kill** after two Sundays with none, or sooner if shown → picked falls under 20%.

### Marked links (2026-12-14)

So a drop can be explained, every link Mkan sends out now says where it came from. Tested in
`tests/analytics/sent-links.test.ts`.

| Link | Marker |
| --- | --- |
| Home and today's-list links in a WhatsApp reply or alert | `?s=wa-chat` |
| The chat's page (`/find?c=…`, where `s` is the signature) | `&m=wa-chat` |
| The same home links in a TikTok DM | `?s=tt-dm` |
| Home links in messages to brokers | `?s=broker` |
| The forward line (E2) | `?s=wa-friend` |
| "Send this home to a friend" on /k (E1) | `?s=ref-k` |
| The two buttons at the top of the Kigali home (E3) | `?s=home-top` |
| The TikTok profile's Website (typed by a person) | `https://mkan.rw/?s=tiktok_bio` |

- Already marked: WhatsApp buttons on /k (`mkan.sd`), /today (`mkan_today`) and /tt (`tiktok_bio`).
- Not marked: in-site links (the first-touch cookie covers them), the brokers' own pages (`/b/…`, not counted) and
  links to the team.
- A `direct` visit from now on is mostly a typed address, a bookmark or a link someone copied without the marker.

**Found on the way, not fixed (#145):** the `/en/listings/…` address of a published broker home
(`tiktok:…`, `web:…`) answers 404 on production, and the sitemap lists about 1,050 of them. Anyone, or Google,
that follows one gets nothing. It is the first job for lever 4.

### Verdicts, 2026-12-31 (issue #197)

Read from `SiteSignal` and the people's recorded sources. Production was build `65564b4` (12-22), which holds
both E1 and E2.

| | `ref-k` (E1) | `wa-friend` (E2) |
| --- | --- | --- |
| People | 0 | 0 |
| Visits | 0 | 0 |
| Share taps / WhatsApp taps | 0 / 0 | — / 0 |
| Live since | 12-12 at the latest | 12-16 (build `5af9898`, see #145) |

- **E1: not kept. Its "move the button up" rule applies, and the move is already made.** There were no share taps
  while /k still had visitors (17, 12 and 14 in the weeks from 12-08, 12-15 and 12-22 to 12-31). The room-page
  redesign of 12-22 (`dd15c394`) put share over the photo on phones and beside the title on desktop, and both are
  on production. The kill rule needs share taps, so it does not apply. **Re-read 2027-01-10:** remove the button
  if there is still no tap.
- **E2: not kept, not yet killed.** The 12-27 reading has none, although about 37 of 39 WhatsApp chats since 12-16
  got a list that carries the line (worked out from the message rules; sent text is not stored). Shown → picked
  did not fall, so the 20% stop does not apply. The kill rule needs two Sundays: **final reading 2027-01-03**, and
  the line comes out if it is still none.

### Booked: what the funnel was counting

The "viewing time named" stage was stamped by any `viewing_proposed` event, and Mkan writes one when it only
**offers** two slots. Fixed on 12-31 (`firstNamedTime`): only a time from the tenant's side counts.

| Chats since 12-15 | broker said yes | time named | booked | named, not booked |
| --- | --- | --- | --- | --- |
| Before the fix | 25 | 19 | 4 | 14 |
| After the fix | 17 | 8 | 4 | 4 |

- "Broker said yes" fell too (25 to 17): the false time stamp had carried chats past a yes they never had.
- Time → booked is 4 of 8, not 4 of 19. The loss is earlier: of the 14 chats once read as "named, not booked",
  about 10 were offered slots and never chose one (they asked something else, turned the home down, or went quiet).
  The 4 that still count have a time on record and wait on a broker. One of them last wrote "let me check my
  schedule", and its automatic time was not traced to the tenant's own words.
- One tenant wrote that weekdays are work days. Both offered slots are usually the next two weekdays; offering a
  weekend time as the second one is a candidate for a later experiment.
- The fixes for held confirmations and buried time questions (`56abb59c`, `fae0a839`) are **not deployed**.

### E3 · The two buttons at the top of the Kigali home — `?s=home-top` (§5 "Intent", built 2026-12-31, issue #197)

- **Why this one:** home is the most visited page and nobody has tapped WhatsApp on it: its only two buttons sat
  under the last row. It targets the step from arriving to writing, not booking itself; a person who writes is
  shortlisted and can be taken to a viewing. It needs no one's time and Mkan writes to nobody first.
- **What:** "Tell Mkan what you need" (`/{lang}/find?s=home-top`) and "Chat on WhatsApp" (message ends
  `s:home-top`) above the first row of the Kigali home. The pair under the last row stays as it was
  (`mkan_today`), so the two can be told apart. Both messages are classified the same way apart from the source.
  The layout was not checked by eye: on a phone the two buttons stack above the first row of a page that otherwise
  follows Airbnb's home.
- **Baseline:** 0 WhatsApp taps from `home` in every week read since 12-08; 0 people and 0 visits from
  `home-top` (it did not exist). Home visitors: 47 (12-15 to 12-21), 21 (12-22 to 12-31, ten days). All inbound:
  17 new people 12-25 to 12-31 (web 3, WhatsApp 14), 19 the week before.
- **Counted as:** people with source `home-top` on WhatsApp; `SiteSignal` visits with `source = 'home-top'`
  (a web person who came through the chat button) and `wa_tap` rows with `place = 'home'`, which count both pairs.
- **Guess:** 0–2 people a week. Many home visits are `direct` and may not be tenants.
- **Judge:** the first Sunday at least 7 days after the deploy.
  - **Keep** if one real tenant arrived through either button.
  - **Kill** after two Sundays with no `wa_tap` and no `home-top` visit.
- **Deploy state:** on main, **not deployed**.

### E4 · A weekend time as the second offer (built 2027-01-01, issue #203)

- **Why this one:** the largest stop between a broker's yes and a booked viewing is still a tenant who was offered
  two times and picked neither. Both times were usually the next two weekdays, and one tenant wrote that weekdays are
  work days.
- **What:** the first time stays the nearest free one (a bare "yes" takes it). The second is now a Saturday from
  10:00, when the first is a weekday and a Saturday is within 7 days. On a month's last Saturday it is from 12:00,
  after Umuganda. Sunday is offered only if `MKAN_VIEWING_DAYS` includes it. Brokers are asked about the same two
  times. A typed weekday is now read in French, Swahili, Arabic and "ku wa …" too: before, "السبت 10 صباحا" was read
  as tomorrow.
- **Baseline** (the 14 days to 2027-01-01, `scripts/agent/yes-steps.ts`, production `65564b4`): 19 broker yeses,
  **3 booked**, 10 tenant silent after an offer, 5 with no time, 1 time passed. No agreed time was waiting on a
  Yes / No.
- **Counted as:** yeses that end booked, and tenant silent, over yeses from the deploy on; and how many bookings are
  for the Saturday time.
- **Guess:** 1 more booking in 10 yeses. The numbers are small, so read the chats, not just the rate.
- **Judge:** the second Sunday after the deploy.
  - **Keep** if any tenant books or names the Saturday time.
  - **Undo** if booked per yes falls and nobody takes a Saturday.
- **Deploy state:** on main, **not deployed**.
