/**
 * The road to money — every sprint from the first paid deal to a chatbot that pays Databayt's burn
 * (Abdout, 2026-11-07: "plan every sprint needed, every task needed"). Pure data + helpers, read by
 * /monetize (the road) and by the sprint planner (scripts/sprint-cycle.ts): each new WEEK sprint is
 * planned from its roadmap entry, adapted to that day's numbers and lessons, and a sprint whose work is
 * done early pulls the next entry's tasks forward. The planner extends this file when fewer than
 * three sprints are left ahead (a commit like any other).
 *
 * Every task names a live metric key (scripts/sprint/live.ts → readMetrics) so the loop can measure it.
 * `gate` is the one thing Abdout decides: the unattended run prepares everything, then stops blocked
 * with that ask — it never sends, books or moves money itself.
 */
import { USD_TO_RWF } from "./costs";

export type RoadBlock = "scrape" | "enhance" | "post" | "chat" | "cost";

export interface RoadTask {
  title: string;
  block: RoadBlock;
  metric: string;
  /** What to do, in one or two sentences. */
  do: string;
  doneWhen: string;
  /** Abdout's one decision or step, when there is one. */
  gate?: string;
}

/**
 * Tasks every week carries, whatever the road says (Abdout, 2026-11-07: "TikTok is our main entity.
 * Take good care of it… Embed this in the sprint every time"). roadmapPlan adds them to each week;
 * the planner is told to keep them.
 */
export const STANDING_TASKS: RoadTask[] = [
  {
    title: "TikTok: more followers, views and interactions",
    block: "post",
    metric: "followersWeek",
    do: "TikTok is Mkan's main entity. Read docs/tiktok-playbook.md and the TikTok tile on /monetize (its weakest part: part.<key> in the metrics). Judge the experiment in the playbook's Experiments list if one is due; then pick the playbook lever for the weakest TikTok number and make that one change in the posting code (the caption, the on-screen hook, the length, the follow ask, the question, the cadence, or the \"Guess the rent\" series: lever 14 in the playbook, aimed at comments and interaction, whose reveal line is the area range from priceCheck), with its baseline written in the Experiments list. Never post or reply by hand.",
    doneWhen: "one lever is changed on main with its experiment written down (or the running one judged and the playbook updated), and the TikTok tile's weakest number has a before value",
  },
  {
    // Abdout, 2026-11-16: the inbound number (new people reaching Mkan, 7 a week) is THE number; the loop always
    // works on it. Measured on `people` (real people reaching the line); the experiment itself is read on Sunday
    // through its ?s= marker, which shows up as a source in the numbers message.
    title: "Inbound: run one experiment to bring people",
    block: "chat",
    metric: "people",
    do: "Inbound (new people reaching Mkan, web and WhatsApp, target 7 a week) is the number. Read docs/demand.md and context.inbound: judge last week's experiment by its ?s= marker in this week's sources, then run ONE new experiment from the doc's ladder aimed at the bottleneck, and give every link it uses an ?s= marker so Sunday's numbers can read it. Write it down in the doc's Experiments list with its baseline. Change code or config only; never contact a person.",
    doneWhen: "one inbound experiment is live on main with its ?s= marker and baseline written in docs/demand.md (or last week's judged and the doc updated)",
  },
];

export interface RoadSprint {
  key: string;
  /** Monday → next Monday, UTC (the loop's week window). */
  startsAt: string;
  endsAt: string;
  title: string;
  goal: string;
  /** The number the sprint is judged by. */
  metric: string;
  tasks: RoadTask[];
}

export interface RoadMonth {
  /** YYYY-MM */
  month: string;
  /** Revenue target as a multiple of break-even. */
  breakEvenX: number;
  goal: string;
}

/** The money ladder, in received money per month. The second rung is the live break-even. */
export const RUNGS = [
  { key: "M1", usd: 0, label: "first" },
  { key: "M2", usd: null, label: "breakEven" },
  { key: "M3", usd: 100, label: "plan" },
  { key: "M4", usd: 500, label: "burn" },
] as const;
export type RungLabel = (typeof RUNGS)[number]["label"];

export const ROADMAP: RoadSprint[] = [
  {
    key: "S1",
    startsAt: "2026-11-02",
    endsAt: "2026-11-09",
    title: "First paid deal",
    goal: "One tenant from a Mkan chat signs a home, and Mkan's share is recorded.",
    metric: "paidDeals",
    tasks: [],
  },
  {
    key: "S2",
    startsAt: "2026-11-09",
    endsAt: "2026-11-16",
    title: "First intros",
    goal: "Three tenants introduced to a broker who agreed Mkan's terms, each followed up.",
    metric: "intros",
    tasks: [
      {
        title: "Intros that reach both sides",
        block: "chat",
        metric: "intros",
        do: "Until 10 deals are paid, a broker's yes for a WhatsApp tenant asks the broker to agree Mkan's terms (10% of their commission, free viewing) and then gives each side the other's number (deal-intro.ts). Watch every intro on /monetize and in #mkan; fix any step that stalls, so the terms ask reaches the broker within minutes and the tenant hears within the hour.",
        doneWhen: "3 intros are on record (intros ≥ 3) and none waited more than an hour for its next message",
      },
      {
        title: "Every intro followed up",
        block: "chat",
        metric: "viewingsBooked",
        do: "Read each 24-hour and 7-day answer: a tenant who saw the home moves the deal to viewed, a SIGNED from either side moves it to signed and the share request goes out. Make any answer the code misread read right, with a test.",
        doneWhen: "every intro older than 24 hours has an answer or a second try, and misread answers have tests",
      },
      {
        title: "Move the weakest number",
        block: "chat",
        metric: "viewingsBooked",
        do: "Take the scorecard's weakest part (score.weakest on /monetize) and do what its fix line says; measure it again after 24 hours.",
        doneWhen: "the part's number moved, and a lesson says by how much",
      },
      {
        title: "The TikTok bio page, ready for mkan.rw",
        block: "post",
        metric: "adChats",
        do: "Build /[lang]/tt: the homes from today's TikTok posts, each with its code and an \"Ask on WhatsApp\" button that opens Mkan's chat with that code, plus one general WhatsApp button. Tag the chats that start there as tiktok_bio (whatsapp-format.ts refSourceOf and its RefSource) and count them on the scorecard apart from the captions' codes. It is the page the TikTok profile's Website link will open (kun.databayt.org/en/docs/mkan-setup), served at mkan.sd/en/tt until mkan.rw is live.",
        doneWhen: "mkan.sd/en/tt lists today's posted homes with a WhatsApp button each, a chat started there carries refSource tiktok_bio, and tests cover both",
      },
      {
        title: "Web chats reach WhatsApp",
        block: "chat",
        metric: "waChats",
        do: "When /find is about to ask a broker, ask the tenant for a WhatsApp number first, so the broker's answer reaches someone (4 of 4 'available' answers last week reached nobody).",
        doneWhen: "a web tenant who gives a number gets the broker's answer on WhatsApp, proven by pnpm wa:e2e",
      },
      {
        title: "The 48-hour rule",
        block: "chat",
        metric: "viewingsBooked",
        do: "When a broker says available, send the tenant the deal sheet within the hour and one nudge at 24 h (warm leads went cold in a week).",
        doneWhen: "the rule is in code behind a switch, with a test",
        gate: "say yes to the automatic deal sheet and nudge",
      },
      {
        title: "Book a viewing with one tap",
        block: "chat",
        metric: "viewingsBooked",
        do: "When a tenant names a time, prepare the exact booking (home, tenant, broker, time, terms, share) and put it on /monetize as a Yes / No decision.",
        doneWhen: "a prepared booking shows as a decision and Yes books it",
        gate: "tap Yes on each booking",
      },
      {
        title: "Search keeps the area (mkan#54)",
        block: "chat",
        metric: "shortlistRate",
        do: "A search that names an area returns homes in that area, and the photo tour opens.",
        doneWhen: "issue #54's cases pass on production",
      },
      {
        title: "WhatsApp chats read again",
        block: "scrape",
        metric: "brokersNewWeek",
        do: "wa:chats fails with EPERM under the Hermes gateway; find the exact binary that needs Full Disk Access.",
        doneWhen: "the demand job reads WhatsApp chats again",
        gate: "add the binary to Full Disk Access",
      },
    ],
  },
  {
    key: "S3",
    startsAt: "2026-11-16",
    endsAt: "2026-11-23",
    title: "First money in",
    goal: "The first Rwandan franc is received and recorded.",
    metric: "revenueMonthRwf",
    tasks: [
      {
        title: "Walk an intro to paid",
        block: "chat",
        metric: "paidDeals",
        do: "Follow the first signed intro: the broker's commission on record, Mkan's 10% priced, the share request with the pay number sent, and the deal marked paid when the money is in.",
        doneWhen: "the deal is PAID and its COMMISSION entry shows on /monetize",
        gate: "confirm the money arrived",
      },
      {
        title: "MoMo request-to-pay, sandbox first",
        block: "chat",
        metric: "paidDeals",
        do: "Bring the MTN MoMo Collections client from ~/food (src/lib/momo/client.ts, with its fix for the \"#\" MTN's firewall refuses) into mkan, so \"Send share request\" on /monetize can also send the broker a MoMo request to pay Mkan's share, and its callback marks the deal paid and records the money once. Build and test it in the MoMo sandbox only; production waits for the MoMo API step of the business setup (kun.databayt.org/en/docs/mkan-setup).",
        doneWhen: "a sandbox request-to-pay from the Deals card is answered and its callback marks a test deal paid, with tests; nothing reaches a real wallet",
      },
      {
        title: "Offer the broker subscription",
        block: "chat",
        metric: "revenueMonthRwf",
        do: "Turn docs/broker-subscription.md into the offer: recommend the first 2 leads free instead of a free month, so cash lands in November; pick the 5 brokers.",
        doneWhen: "the offer and the 5 brokers are ready to send",
        gate: "approve the price and the send",
      },
      {
        title: "Brokers answer: 15% → 30%",
        block: "chat",
        metric: "brokerAnswerRate",
        do: "Ask in Kinyarwanda first, nudge once after 2 daytime hours, and ask the brokers who answered before first.",
        doneWhen: "the change is live and the 7-day answer rate is measured",
      },
      {
        title: "200 views a post",
        block: "post",
        metric: "viewsPerPost",
        do: "Judge the spread-posting experiment and pin a short 'how to rent with Mkan' video.",
        doneWhen: "the experiment is closed with its result",
      },
      {
        title: "Three clean videos ready a day ahead",
        block: "enhance",
        metric: "videosClean",
        do: "Keep three stripped-clean listing videos rendered a day before they post.",
        doneWhen: "seven days in a row start with three ready",
      },
    ],
  },
  {
    key: "S4",
    startsAt: "2026-11-23",
    endsAt: "2026-11-30",
    title: "Break-even November",
    goal: "Money received in November covers every cost on /monetize.",
    metric: "revenueMonthRwf",
    tasks: [
      {
        title: "Shortlists lead with homes that pay",
        block: "chat",
        metric: "viewingsBooked",
        do: "Rank homes whose broker agreed a share, and rents of 200,000 RWF and up, first in the shortlist.",
        doneWhen: "the ranking is live with a test",
      },
      {
        title: "Run without the always-on container",
        block: "cost",
        metric: "costMonthRwf",
        do: "Rebuild the OpenNext lane from the parked stash, prove it with pnpm wa:e2e and pnpm deal:e2e on a staging Worker, then switch (about $29 a month saved).",
        doneWhen: "production runs without the container and every check passes",
        gate: "say yes or no to going containerless",
      },
      {
        title: "Costs from invoices",
        block: "cost",
        metric: "costMonthRwf",
        do: "Replace the estimated fixed costs with the real bills.",
        doneWhen: "the page says the costs come from invoices",
        gate: "store the real monthly bills in the Keychain",
      },
      {
        title: "The same videos on Instagram and Facebook",
        block: "post",
        metric: "viewsPerPost",
        do: "Cross-post every clean video to Instagram and Facebook Reels with the same caption.",
        doneWhen: "a day's three videos are on all three pages",
        gate: "connect the Instagram and Facebook pages once",
      },
      {
        title: "Twenty people write a week",
        block: "chat",
        metric: "people",
        do: "Find where tenants drop before writing (post → profile → WhatsApp) and fix the weakest step.",
        doneWhen: "people who wrote reaches 20 in 7 days, or the fix is live with the reason",
      },
    ],
  },
  {
    key: "S5",
    startsAt: "2026-11-30",
    endsAt: "2026-12-07",
    title: "Deals repeat",
    goal: "Two deals a week in the pipeline; every step automatic except the money.",
    metric: "viewingsBooked",
    tasks: [
      { title: "The deal pipeline on /monetize", block: "chat", metric: "viewingsBooked", do: "Show each live deal, its next step and the days it has waited (admins only).", doneWhen: "every live deal shows with its next step" },
      { title: "'We signed' read from the tenant", block: "chat", metric: "paidDeals", do: "Read a signing from the tenant's words, ask the broker for the share, and offer Abdout one tap to mark it paid.", doneWhen: "a signed deal reaches a paid decision without a session" },
      { title: "A broker scorecard", block: "chat", metric: "brokerAnswerRate", do: "Score brokers by answers, agreed share and deals; silent ones stop getting asks.", doneWhen: "the ask order follows the scorecard" },
      {
        title: "Middle-man ready before the 10th paid deal",
        block: "chat",
        metric: "viewingsBooked",
        do: "After 10 paid deals Mkan stays in the middle: ask the tenant's viewing time when they pick a home, carry it in the broker's ask, and book with one tap — no numbers swapped. Prove it with the relay path of the end-to-end deal test.",
        doneWhen: "the relay path books a viewing with one tap in the deal test, with the time asked at the pick",
      },
      { title: "Ratings above target", block: "chat", metric: "score.tenants", do: "Read every 1–5 rating from tenants and brokers; fix the most common complaint first.", doneWhen: "tenants rate Mkan 4.3 or more and brokers rate our tenants 4 or more, over at least 3 ratings each" },
    ],
  },
  {
    key: "S6",
    startsAt: "2026-12-07",
    endsAt: "2026-12-14",
    title: "Brokers pay monthly",
    goal: "Three brokers pay a monthly subscription.",
    metric: "revenueMonthRwf",
    tasks: [
      { title: "The subscription in code", block: "chat", metric: "revenueMonthRwf", do: "Subscribers, leads matched to their zones, receipts and renewal reminders; SUBSCRIPTION money on the page.", doneWhen: "a subscriber gets a matched lead and a receipt" },
      { title: "Offer it to ten more brokers", block: "chat", metric: "revenueMonthRwf", do: "Pick the next 10 by homes, answers and zone demand and prepare the offer.", doneWhen: "the offers are ready", gate: "approve the batch" },
    ],
  },
  {
    key: "S7",
    startsAt: "2026-12-14",
    endsAt: "2026-12-21",
    title: "Free, and trusted",
    goal: "Tenants and brokers are connected for free, and both sides say it was worth it.",
    metric: "viewingsBooked",
    // Abdout, 2026-12-15: everything is free for now. The licence and the subscription are parked; later, brokers only.
    tasks: [
      { title: "Connections that reach both sides", block: "chat", metric: "waChats", do: "A tenant who asks for the broker gets their number once the broker says yes, and the broker gets theirs (connect.ts). Read every connection and fix what stopped one.", doneWhen: "every connection asked for this week ended in two numbers or an honest no" },
      { title: "No viewing without a real place", block: "chat", metric: "viewingsBooked", do: "Read every booked viewing: the place came from the broker, and the tenant had it before leaving.", doneWhen: "no viewing this week was sent to the middle of an area" },
      { title: "Nobody angry left alone", block: "chat", metric: "waChats", do: "Read the unhappy-message cards and the thumbs down, fix the cause in code with a test, and prepare the answer for a person to send.", doneWhen: "every card this week has a cause and a fix" },
      { title: "Judge the simple banner", block: "post", metric: "followersWeek", do: "Judge lever 17 in docs/tiktok-playbook.md on 10 posts older than 48 hours.", doneWhen: "the playbook carries the verdict" },
    ],
  },
  {
    key: "S8",
    startsAt: "2026-12-21",
    endsAt: "2026-12-28",
    title: "Homes people visit",
    goal: "Ten people connected to a broker, and five viewings that really happened.",
    metric: "viewingsBooked",
    tasks: [
      { title: "More homes like the ones people ask for", block: "post", metric: "adChats", do: "Post more homes at the price and in the areas tenants ask for most, confirmed free first.", doneWhen: "half of the week's posts match the top demand" },
      { title: "When to charge brokers again", block: "chat", metric: "viewingsBooked", do: "Report real viewings held in 30 days and the brokers' thumbs. The suggested signal is 20 viewings held and mostly thumbs up; tenants never pay.", doneWhen: "the numbers are in front of Abdout, with the next eight weeks written into this roadmap", gate: "decide when brokers pay again" },
    ],
  },
  // Free for both sides since 2026-12-15 (databayt/mkan#152): no task below asks anyone for money, and a tenant never pays.
  // Where S9 starts (2026-12-31): 37 tenants shortlisted, 28 broker asks, 8 homes available, 2 viewings, 0 paid.
  {
    key: "S9",
    startsAt: "2026-12-28",
    endsAt: "2027-01-04",
    title: "Turn a broker's yes into a viewing",
    goal: "Every tenant with an available home is offered a time, and the viewings booked go from 2 to 5.",
    metric: "viewingsBooked",
    tasks: [
      { title: "Every yes gets a time", block: "chat", metric: "viewingsBooked", do: "Read every available broker answer of the last 7 days that has no viewing (the viewing asks on /monetize; 8 homes available against 2 viewings). For each, find where it stopped: no time asked, no time named, no answer to the time, or no real meeting place. Fix the most common stop in code, with a test.", doneWhen: "every available answer has a viewing or a named reason, and the most common reason is fixed with a test" },
      { title: "A named time becomes one tap", block: "chat", metric: "viewingsBooked", do: "For each tenant who named a time and whose broker said yes, prepare the booking (home, chat, time, the broker's visit fee told first) as a Yes / No decision on /monetize.", doneWhen: "every agreed time shows as a decision, and none has passed unseen", gate: "tap Yes on each booking" },
      { title: "More asks end in a yes or no", block: "chat", metric: "brokerAnswerRate", do: "Read the asks of the last 7 days that got no answer (28 asked so far) and make one change to who is asked first or what the ask says, with its before value written down.", doneWhen: "the change is on main with its before value" },
    ],
  },
  {
    key: "S10",
    startsAt: "2027-01-04",
    endsAt: "2027-01-11",
    title: "Viewings that happen",
    goal: "Five viewings really held, each with the tenant's and the broker's word on it.",
    metric: "viewings7",
    tasks: [
      { title: "Nobody misses a viewing", block: "chat", metric: "viewings7", do: "Follow every booked viewing: the broker gave the exact place, both sides had the time and place before it, and both were reminded. Fix any step that did not happen, with a test.", doneWhen: "no booked viewing this week lacked a place, a time or a reminder" },
      { title: "Know which viewings were held", block: "chat", metric: "viewingsBooked", do: "After each viewing time, read both sides' answers and record it as held or not held with the reason (a completed visit, a viewed deal). Make any answer the code misread read right, with a test. The count of booked viewings does not say a viewing happened.", doneWhen: "every past viewing is recorded as held or not held with a reason" },
      { title: "A missed or refused home leads to the next one", block: "chat", metric: "shortlistRate", do: "A tenant whose viewing fell through or who did not like the home is offered other homes in the same area and budget, and a new time.", doneWhen: "the path is in code with a test, and every such chat of the week has a next home or an honest no" },
    ],
  },
  {
    key: "S11",
    startsAt: "2027-01-11",
    endsAt: "2027-01-18",
    title: "The first signing",
    goal: "One tenant who saw a home through Mkan says they signed it, and it is on record.",
    metric: "signed7",
    tasks: [
      { title: "Walk each held viewing to a decision", block: "chat", metric: "signed7", do: "For every held viewing, record what the tenant decided and what stopped them: price, advance, deposit, water, power, place or time. Put the terms they ask about on the home before the next viewing.", doneWhen: "every held viewing has a decision or a named blocker, and the most common blocker has a fix on main" },
      { title: "'We signed' read and recorded", block: "chat", metric: "signed7", do: "Read a signing from either side's words in all four languages and record the deal as signed, with tests for the misses found in real chats.", doneWhen: "the signing words are covered by tests and a signed home reaches the deal record" },
      { title: "A free signing asks for nothing", block: "chat", metric: "paidDeals", do: "While Mkan is free, check that a signed deal on /monetize shows no commission or share to ask the broker for, and that no invoice is drafted anywhere.", doneWhen: "a signed deal in free mode shows no money step, with a test" },
    ],
  },
  {
    key: "S12",
    startsAt: "2027-01-18",
    endsAt: "2027-01-25",
    title: "The first franc recorded",
    goal: "The evidence is in front of Abdout, and the first franc is recorded once he decides brokers pay again or money has arrived. Until then the month stays at 0.",
    metric: "revenueMonthRwf",
    tasks: [
      { title: "The evidence for his decision", block: "chat", metric: "revenueMonthRwf", do: "Report from the records: viewings held in the last 30 days (the signal to reopen is 20), signings, and the brokers' thumbs up and down. Nothing is offered or asked of anyone.", doneWhen: "the three numbers are in front of Abdout with what is still missing from the signal", gate: "decide when brokers pay again" },
      { title: "Money that arrives is recorded once", block: "chat", metric: "revenueMonthRwf", do: "Prove with a test on a copy of the database that money received is recorded once and shows in this month's revenue and on the ladder. Fix any gap. Record nothing real unless Abdout says it arrived.", doneWhen: "a test entry shows once in the month's revenue on a copy of the database, and nothing on production changed", gate: "confirm any money that arrived" },
      { title: "Repeat what led to the signing", block: "chat", metric: "viewingsBooked", do: "Trace the deal that got furthest (post, chat, ask, viewing) and make its weakest step work for the next tenants. Write the next four weeks into this roadmap.", doneWhen: "one fix is on main and the roadmap has three or more sprints ahead" },
    ],
  },
];

export const MONTHS: RoadMonth[] = [
  { month: "2026-11", breakEvenX: 1, goal: "Money received in November covers every cost on /monetize." },
  { month: "2026-12", breakEvenX: 2, goal: "December's money covers every cost twice." },
  { month: "2027-01", breakEvenX: 1, goal: "Viewings held and a first signed home, free for both sides; money counts only once Abdout decides brokers pay again." },
];

const t = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** The roadmap sprint whose week holds `now`, if any. */
export function roadmapWeek(now = new Date()): RoadSprint | null {
  const x = now.getTime();
  return ROADMAP.find((s) => t(s.startsAt) <= x && x < t(s.endsAt)) ?? null;
}

/** The next `n` roadmap sprints after the one holding `now`. */
export function roadmapNext(now = new Date(), n = 3): RoadSprint[] {
  const x = now.getTime();
  return ROADMAP.filter((s) => t(s.startsAt) > x).slice(0, n);
}

/** Roadmap sprints still ahead (start after now) — the planner extends the file below three. */
export const roadmapAhead = (now = new Date()) => ROADMAP.filter((s) => t(s.startsAt) > now.getTime()).length;

export function roadmapMonth(now = new Date()): RoadMonth | null {
  return MONTHS.find((m) => m.month === now.toISOString().slice(0, 7)) ?? null;
}

export interface RungView {
  key: string;
  label: RungLabel;
  /** The rung's monthly target in RWF (0 for the first: any money at all). */
  targetRwf: number;
  /** 0–1. */
  progress: number;
  reached: boolean;
}

/** The ladder against this month's received money. */
export function rungsView(revenueRwf: number, breakEvenRwf: number): RungView[] {
  return RUNGS.map((r) => {
    const targetRwf = r.label === "breakEven" ? Math.round(breakEvenRwf) : Math.round((r.usd ?? 0) * USD_TO_RWF);
    const reached = targetRwf === 0 ? revenueRwf > 0 : revenueRwf >= targetRwf;
    const progress = targetRwf === 0 ? (revenueRwf > 0 ? 1 : 0) : Math.max(0, Math.min(1, revenueRwf / targetRwf));
    return { key: r.key, label: r.label, targetRwf, progress, reached };
  });
}

/** A roadmap task as the prompt an unattended session runs (the planner may rewrite it). */
export function roadTaskPrompt(task: RoadTask, sprint: RoadSprint): string {
  const gate = task.gate
    ? ` This needs Abdout to ${task.gate}: do all the preparation, then stop and report blocked with exactly that ask — never send, book or move money yourself.`
    : "";
  return (
    `In ~/mkan (roadmap ${sprint.key} "${sprint.title}" — ${sprint.goal}): ${task.do} Done when ${task.doneWhen}.${gate} ` +
    `Report the before/after of ${task.metric}, then run pnpm sprint:done <this prompt's id> --metric=${task.metric} --lesson="what moved it, or why not".`
  );
}
