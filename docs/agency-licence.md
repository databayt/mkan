# Agency licence: your homes answered on WhatsApp, day and night (draft, 2026-12-12)

**Status: DRAFT. Nothing has been sent and nobody has been contacted.** Abdout approves the price first.

## The offer

**RWF 60,000 a month per agency, or RWF 150,000 for 3 months paid up front. First 14 days free.**

Each of your monthly homes on Mkan has its own page, with a link to put on your TikTok, Jiji,
Facebook and status. The page's WhatsApp button opens a chat that names the home, and Mkan's agent answers.

**What you get**
- An answer to the tenant at any hour, in English or Kinyarwanda: the home, its rent and its photos.
- The agent asks what the tenant needs: area, budget, bedrooms, move-in date.
- When the tenant wants your home, we ask you if it is free and for a viewing time (08:00 to 20:00), confirm it with the tenant and remind you both.
- Matched tenants from Mkan's own channels in your areas (the lead subscription is included, so no separate RWF 20,000).
- You keep 100% of your commission on new tenants while the licence is paid. Our 10% share stays on anyone already asking before it starts.
- Homes of yours that are not on Mkan yet are added first. You send the photos and the price.

**The promise:** fewer than 3 tenants passed to you in a paid month and the next month is free. Stop any month.

**What it is not, today**
- It answers on Mkan's WhatsApp number under Mkan's name, not on your number.
- If your home is taken or does not fit, the agent may show homes from other brokers.
- There is no agency dashboard. The monthly count of tenants is sent by hand.
- We message an agency at most once a day and ask about availability at most 3 times a week.

## The price

| | RWF a month |
| --- | --- |
| Fixed bills (Cloudflare, database, WhatsApp line, Mac and internet; estimates) | 79,978 |
| Full month at this month's run rate, model spend included (12 Dec) | 101,400 |
| Spent so far this month (12 Dec) | 38,715 |
| One licence | 60,000 |
| Two licences | 120,000, covers the full month |

- The RWF 15,665 quoted when this was planned was an earlier month-to-date figure. Price is set against the full month.
- **Cost to serve:** at most about RWF 330 a chat (all of this month's variable spend, including reading TikTok ads, divided by chats). 100 chats would be at most RWF 33,000.
- **Value to the agency:** one extra signed home at RWF 400,000 rent is about RWF 110,000 of commission (27.5%), more than the price.
- **Why above RWF 20,000:** the licence includes the lead subscription and answers every enquiry on the agency's own homes.
- **December:** one 3-month prepayment is RWF 150,000, 68% of the RWF 220,000 target. It needs a yes by about 17 December so the 14 free days end before the month does.

## The 10 agencies

From the broker directory (read on 12 Dec): kind agency, not opted out. "Live" is monthly homes
published on Mkan now. Names, numbers and filled-in messages are in
`.data/agency-licence-2026-12-12.md` on the Mac (git-ignored; this repo is public).

| # | Broker id | Phone | Live / ads seen | Why |
| - | --- | --- | --- | --- |
| 1 | `cmvi8c8qq000peksdu19fhb4l` | …222 | 26 / 88 | Most live homes, replies in about 11 min, wrote today: the best first ask. |
| 2 | `cmvi8ak690007eksdvfzshf3t` | …881 | 20 / 28 | 20 homes ready to link; has talked on WhatsApp (28 Oct). |
| 3 | `cmvi8ark70009eksd127pa8p1` | …133 | 16 / 54 | Big stock, replies in about 13 min, active on ads this week. |
| 4 | `cmvi8cd5h000veksd6nl1wip9` | …225 | 12 / 38 | Replies in about 11 min, rents 350k to 900k, near what tenants ask. |
| 5 | `cmvj8yfk80003a1sdcabm6e5c` | …479 | 5 / 17 | Replies in about 1 min; wide price range including high-end homes. |
| 6 | `cmvj8zbgn0005a1sdt6b6hsqo` | …874 | 5 / 9 | Replies in about 12 min; homes in Gacuriro, Kimironko, Kabeza, Masaka. |
| 7 | `cmvi8bv6s000geksdfec8ggq1` | …984 | 3 / 7 | Typical reply takes about 15 hours, the problem the licence solves; has a website. |
| 8 | `cmvj8ye0a0002a1sdss5zit6g` | …606 | 1 / 7 | Replies in about 3 min; Kabeza, Kicukiro, Kanombe, where tenants ask most. |
| 9 | `cmwixazkh00005si96h45quen` | …500 | 1 / 4 | Has a website and publishes a WhatsApp number; high-rent homes (725k and up). Never messaged. |
| 10 | `cmvi8ctqe001zeksd25ylm3f9` | …273 | 0 / 1 | Has a website and publishes a WhatsApp number; luxury segment. Weakest: its homes would have to be added first. Never messaged. |

- 1 to 8 have talked on WhatsApp; 9 and 10 only publish a number.
- None of the 10 is in the 2-free-tenants batch or the "next 10" file. 1, 3 and 4 are in the older
  first-5 lead draft in `broker-subscription.md`, so send them this **or** that, never both.
- #3 has a second, duplicate row in the directory; merge it before recording a yes.

## The message

> Hi {name}, it's Abdout from Mkan (mkan.org).
>
> You have {n} homes on Mkan. I'd like Mkan's assistant to answer the people who ask about them on WhatsApp, day and night.
>
> • Each home has its own Mkan page. Put the link on your TikTok, Jiji and status.
> • A tenant taps WhatsApp on the page and is answered at once, in English or Kinyarwanda.
> • When they want to see it, we ask you for a time and book the viewing.
> • We also send you matched tenants in your areas. You keep 100% of your commission on new ones.
> • It runs on Mkan's WhatsApp number, and if your home is taken it may show other homes.
>
> **Free for 14 days. Then RWF 60,000 a month, or RWF 150,000 for 3 months.** Fewer than 3 tenants in a paid month and the next month is free.
>
> Reply YES to try it. If you'd rather not get messages from Mkan, reply STOP.

## After a yes

- Record the money with the revenue form on /monetize, line **LICENSE**. `pnpm sub pay` records it as a subscription, so don't use it for this.
- `pnpm sub add` turns on the matched tenants. It starts a free month, not 14 days.
- Not built, to do for the first paying agency: lift the once-a-day and 3-a-week limits for licensees.
