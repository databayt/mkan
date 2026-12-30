import "server-only";

/**
 * The conversational driver — WhatsApp's tenant turn as ONE Claude tool-use conversation (docs/chat-funnel.md,
 * Phase 2, 2026-11-21). Behind MKAN_DRIVER=on (off by default). The model (Sonnet 5.5, through the capped client in
 * claude.ts, spend lane `agent-drive`) holds the chat and sells the viewing; code behind each tool holds every fact:
 * a price, a place, an availability or a time reaches the tenant only if a tool returned it, and the guard
 * (driver-pure.ts) refuses a message that says otherwise.
 *
 * whatsapp-chat.ts calls `driveTurn` after its own guardrails (STOP, "are you a bot?", a viewing already being
 * arranged, a deal's next step). It returns the reply, or `fallback` — the API is capped, off, slow or failed
 * before anything happened — and the Phase 1 pipeline (run.ts) answers instead, unchanged. A turn that already
 * did something (showed homes, asked a broker, offered times) and then failed still answers, from what the
 * tools did, so no tenant is left silent and no broker is asked twice.
 *
 * Every tool call is an AgentEvent, so the /find panel's steps and `mkan:read` keep working.
 */
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { appendUserMessage, type CurrentTask } from "./append";
import { appendTaskEvents, brokerQualityFor, brokerVerdicts } from "./broker";
import { withVerdicts } from "./confirm-pure";
import { briefDue } from "./brief-pure";
import { agencyScope } from "./agency";
import { carryOverBrief } from "./carry-pure";
import { clarifyTurn } from "./clarify-pure";
import { noFreshToAsk, outsideTitle, preverifyTargets, widenedTargets, RECENT_DAYS, type HomeBrokerQuality } from "./recency-pure";
import { askAvailabilityFor, handPickToPerson, type AskOutcome } from "./availability";
import { askTimeAtPick, markPickAsk, pickWaits } from "./pick-time";
import { canSpend, claudeClient, DRIVER_MODEL, noteFailure, recordSpend } from "./claude";
import { openDemand, optInDemand } from "./demand";
import { bookedViewingOf, visitFeeFor, proposeViewing, openViewingAsk, readViewingAsk } from "./deal";
import { phrase } from "./phrasebook-pure";
import { moneyNorms, readViewingTime, viewingLabel } from "./deal-pure";
import { converse, type LoopResult } from "./driver-loop";
import { isSlotAgreement, slotOnAgreement, brokerCheckOf, closestOverBudget, composeReply, driverEnabled, driverSystem, guardDriverText, guardNumbers, hasRealBrief, hasStatedNeed, matchFirst, budgetAsksIn, lowBudgetNote, lowBudgetPlan, mergeHumanLines, pickHumanTurns, preverifyCount, renderTurn, replyLanguageOf, resolvePick, type ChatLine, type DriverState, type HumanTurn, type PickRead } from "./driver-pure";
import { commitExchange, connectionsOf, exchangeNumbers, planExchange, tellBroker } from "./connect";
import { exchangeLimitText, likesShownHome } from "./connect-pure";
import { withoutListingBudget } from "./ref-budget-pure";
import { findChatMessages } from "@/lib/whatsapp/evolution";
import { messageText } from "../../../scripts/wa/outbox-pure";
import { addressList, textHash, type Sent } from "../../../scripts/wa/tenant-pure";
import { lidOfPhone, readState } from "./wa-state";
import { isTtPhone } from "./tiktok-channel-pure";
import { coerceMemory } from "./memory";
import { rankCandidates } from "./rank";
import { relaxations } from "./relax";
import { coerceRequirements, EMPTY_REQUIREMENTS, mergeRequirements, parseRequirements, type Requirements } from "./requirements";
import { restingStatus, TURN_DEADLINE_MS } from "./run";
import { searchKigali, toShortlist } from "./search";
import type { AgentMessage, DriverNote, EventKind, ShortlistItem, StepStatus } from "./types";
import type { Viewer } from "./profile";
import { homeSentence, homesBatchSentence, FIRST_SHOW, LAST_MOVE_SHOW, showCap } from "./home-line-pure";
import { homeVisuals } from "./home-visuals";
import { checkText, isLanguageNeutral, MAX_HOMES, panelLocale, readHomeRef, type CheckOutcome, type HomeMedia, type WaLang } from "./whatsapp-format";
import { offerSlots } from "./viewing-loop";
import { viewingMode } from "./viewing-loop-pure";
import { noteRwSamples, writerFacts } from "./writer";
import { noteFacts, priceNotesFor, priceToolResult, type PriceNote } from "./price-tool";

const json = (v: unknown) => v as Prisma.InputJsonValue;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** "150k" for a round thousand, the full figure otherwise: the way people text a rent (and not a list line to the eval's reader). */
const short = (n: number) => (Math.round(n) % 1000 === 0 ? `${Math.round(n) / 1000}k` : Math.round(n).toLocaleString("en-US"));
/** A home that is not somewhere to live (…922: a shop and a business room for a 150k furnished search). */
const COMMERCIAL_RE = /\b(shop|business room|office|commercial|store|warehouse|boutique|salon|restaurant|bar)\b/i;
/** How long the driver may take before the Phase 1 pipeline answers instead. */
const driverBudgetMs = () => Math.max(4_000, TURN_DEADLINE_MS - 2_000);
const BUSY_WAIT_MS = 20_000;

export type DriveResult =
  | { kind: "reply"; reply: string; taskId: string; media: HomeMedia[] }
  | { kind: "busy" }
  /** Nothing was done and the message is back as it was: run the Phase 1 pipeline. */
  | { kind: "fallback"; why: string };

export interface DriveInput {
  profile: { id: string; userId: string | null; waPhone: string | null };
  viewer: Viewer;
  digits: string;
  current: (CurrentTask & { locale: string }) | null;
  message: Extract<AgentMessage, { role: "user" }>;
  lang: WaLang;
  refSource?: string | null;
  seed?: { messages: AgentMessage[]; requirements: Prisma.JsonValue };
  /** A home code's home ("K6823" from a TikTok post): leads the search when it fits. */
  refHome?: { id: number; filters?: Record<string, unknown>; taken?: boolean; rent?: number } | null;
  onAnswering?: () => void;
}

/** Whether a driver turn may start: switched on, a key, credits left. */
export async function driverReady(): Promise<boolean> {
  return driverEnabled() && !!claudeClient() && (await canSpend().catch(() => false));
}

// ── the chat, as the model reads it ──────────────────────────────────────────

function chatLines(messages: AgentMessage[]): ChatLine[] {
  const out: ChatLine[] = [];
  for (const m of messages) {
    const at = Date.parse(m.at);
    const when = Number.isFinite(at) ? { at } : {};
    if (m.role === "user") {
      out.push({ who: "tenant", text: m.text, ...when });
      continue;
    }
    const said = "said" in m ? m.said : undefined;
    const say = (text: string) => out.push({ who: "mkan", text, ...when });
    // Homes a saved search found overnight are written in the chat, never sent on WhatsApp: the tenant has not seen them.
    if (m.kind === "shortlist" && m.demand) continue;
    if (said) say(said);
    else if (m.kind === "answer" && m.text) say(m.text);
    else if (m.kind === "ask") say(`(asked for their ${m.field === "maxPrice" ? "budget" : m.field})`);
    else if (m.kind === "clarify") say("(asked what kind of home they want)");
    else if (m.kind === "shortlist") say(m.same ? "(said these are the same homes as before)" : `(sent ${Math.min(m.count, LAST_MOVE_SHOW) === 1 ? "one home, with its video or photos" : `${Math.min(m.count, LAST_MOVE_SHOW)} homes`})`);
    else if (m.kind === "none") say("(said nothing matched yet)");
    else if (m.kind === "followUp") say("(sent a short reply)");
  }
  return out;
}

/**
 * The same person's earlier tasks (a chat that went quiet starts a new task): what Mkan said and what they wrote in the last
 * three days, so "the budget is asked once" and "never the same question twice" hold across them, not per task.
 */
async function earlierChat(profileId: string, taskId: string): Promise<{ said: string[]; wrote: string[] }> {
  const rows = await db.agentTask
    .findMany({ where: { profileId, id: { not: taskId }, updatedAt: { gte: new Date(Date.now() - 3 * 86_400_000) } }, orderBy: { updatedAt: "desc" }, take: 5, select: { messages: true } })
    .catch(() => []);
  const said: string[] = [];
  const wrote: string[] = [];
  for (const r of rows) {
    for (const l of chatLines((r.messages as unknown as AgentMessage[] | null) ?? [])) (l.who === "mkan" ? said : wrote).push(l.text);
  }
  return { said, wrote };
}

/** The rent of the home this person's last chat was about (two weeks), or null. */
async function earlierRefRent(profileId: string, taskId: string): Promise<number | null> {
  const row = await db.agentTask
    .findFirst({ where: { profileId, id: { not: taskId }, refListingId: { not: null }, updatedAt: { gte: new Date(Date.now() - 14 * 86_400_000) } }, orderBy: { updatedAt: "desc" }, select: { refListingId: true } })
    .catch(() => null);
  if (!row?.refListingId) return null;
  const home = await db.listing.findUnique({ where: { id: row.refListingId }, select: { priceMonth: true } }).catch(() => null);
  return home?.priceMonth != null ? Number(home.priceMonth) : null;
}

/** A budget stated in a message: a real monthly figure, never a phone number or a year. */
function statedBudget(text: string): number | null {
  const r = parseRequirements(text);
  return r.maxPrice && r.maxPrice >= 10_000 && r.maxPrice <= 5_000_000 && r.stay !== "short" ? r.maxPrice : null;
}

/** How far back a person's own messages in the chat are read: a takeover is remembered for days, not hours. */
const HUMAN_LOOKBACK_MS = 3 * 86_400_000;

/**
 * What a person at Mkan (Abdout) typed in this chat from the phone. The bot stores only WHEN (wa-tenant noteFromMe →
 * WaState `tenant-human`, a time per phone), not the words — the words are in the bridge's message store, which
 * findChatMessages reads per chat (both directions). A message is a person's when it is fromMe in this chat and not one of the
 * bot's own (WaState `tenant-sent`: ids, plus text hashes for an echo that beat its id). Never throws, never slow:
 * no read, no human lines.
 */
async function humanTurnsFor(digits: string, now = Date.now()): Promise<HumanTurn[]> {
  // A TikTok tenant has no WhatsApp chat to read; Mkan's person typing in the DM is held by `tenant-human` (tt:inbox).
  if (isTtPhone(digits)) return [];
  try {
    const lid = await lidOfPhone(digits);
    const addrs = addressList({ phone: digits, lid });
    const since = now - HUMAN_LOOKBACK_MS;
    const [sent, records] = await Promise.all([
      readState<Sent>("tenant-sent", []),
      // This chat only, under both addresses (the phone and the @lid) — not the whole line.
      Promise.race([
        Promise.all([`${digits}@s.whatsapp.net`, ...(lid ? [lid.includes("@") ? lid : `${lid}@lid`] : [])].map((jid) => findChatMessages(jid, 40))).then((r) => r.flat()),
        new Promise<never>((_, no) => setTimeout(() => no(new Error("slow")), 3_500)),
      ]),
    ]);
    return pickHumanTurns(records, {
      addrs,
      sentIds: new Set(sent.map((x) => x.id).filter(Boolean)),
      sent: sent.filter((x) => x.h && addrs.includes(x.phone)).map((x) => ({ at: Date.parse(x.at), h: x.h! })),
      textOf: (m) => messageText(m ?? undefined),
      hash: textHash,
      since,
    });
  } catch (err) {
    console.warn(`[driver] a person's messages were not read: ${(err as Error).message}`);
    return [];
  }
}

// ── one turn ─────────────────────────────────────────────────────────────────

interface Turn {
  taskId: string;
  lang: WaLang;
  phone: string;
  profileId: string;
  requirements: Requirements;
  memoryDismissed: number[];
  pin: number | null;
  /** An agency chat's own homes (agency.ts): the only ones searched; null for an ordinary chat. */
  agency: number[] | null;
  /** The homes of the latest list, in order: "home 1" and "home 2". */
  shown: ShortlistItem[];
  shownIds: Set<number>;
  /** Homes shown before the latest list, newest first: numbered after it, so "the first one, in Kicukiro" can still be meant. */
  earlier: ShortlistItem[];
  /** Candidates from this turn's search. */
  pool: Map<number, ShortlistItem>;
  justShown: ShortlistItem[] | null;
  /** The shown home this message names, read by meaning (driver-pure resolvePick). */
  pick: PickRead | null;
  /** The rent of the home a code named: a yardstick for "similar", never a budget. */
  refRent: number | null;
  /** Homes asked about before showing (this turn's search): their broker check, by id. */
  verified: Map<number, { outcome: string; item: ShortlistItem }>;
  /** Verified homes held behind the list: the next best when a shown one is taken. */
  backups: ShortlistItem[];
  checks: { id: number; title: string; outcome: CheckOutcome | "confirmed" | "busy" }[];
  /** Homes a broker said yes to in the last 48 h / said rented in the last 14 days (confirm-pure.ts), in any chat. */
  fresh: Set<number>;
  taken: Set<number>;
  offered: { id: number; labels: string[]; at: string[] } | null;
  lastOffered: { id: number; at: string[] } | null;
  /** Both sides have each other's number for this home (connect.ts): said by the line itself, after the model's words. */
  exchanged: { id: number; text: string } | null;
  booked: string | null;
  /** What book_viewing told the tenant (proposeViewing's reply): said even when the model fails after the tool ran. */
  bookedText: string | null;
  /** The home the tenant's own check left waiting on a broker: its viewing time is asked in the same reply. */
  picked?: number;
  /** The last thing Mkan said in this chat was "nothing at your price" (DriverNote.noMatch). */
  priorNoMatch: boolean;
  /** This turn's search found nothing within the budget. */
  noMatch: boolean;
  saved: boolean;
  /** This turn's price checks of the candidates (price-tool.ts): a range and n, "good price" only for a real good_deal. */
  prices: Map<number, PriceNote>;
  events: [EventKind, StepStatus, Record<string, unknown>][];
}

/**
 * What a broker's word is worth now (2026-12-01): a home any broker called rented in the last 14 days is dropped, and
 * "confirmed" stays only with a yes from the last 48 h — otherwise the model hears "unconfirmed", never "free".
 */
async function liveItems<T extends ShortlistItem>(t: Turn, items: T[]): Promise<T[]> {
  if (!items.length) return items;
  const v = await brokerVerdicts(items.map((s) => s.id));
  for (const id of v.fresh) t.fresh.add(id);
  for (const id of v.taken) {
    t.taken.add(id);
    t.fresh.delete(id);
  }
  return items.filter((s) => !v.taken.has(s.id)).map((s) => withVerdicts(s, v));
}

/** The latest word on one home, read now (a broker's answer can land mid-turn): true when it is taken. */
async function isTakenNow(t: Turn, id: number): Promise<boolean> {
  const v = await brokerVerdicts([id]);
  if (v.taken.has(id)) t.taken.add(id);
  return v.taken.has(id);
}

const TAKEN_FOR_MODEL = "this home is TAKEN (rented) — a broker said so: tell the tenant in one honest line, never offer or book it, and go straight to the next best home";

function applySlots(t: Turn, input: Record<string, unknown>): { changed: string[]; unplaced?: string[] } {
  let r = t.requirements;
  const changed: string[] = [];
  let unplaced: string[] | undefined;
  const areas = Array.isArray(input.areas) ? (input.areas as unknown[]).filter((a): a is string => typeof a === "string" && !!a.trim()) : [];
  if (areas.length) {
    const read = parseRequirements(areas.join(", "));
    if (read.neighbourhood || read.neighbourhoods?.length || read.district) {
      r = { ...r, neighbourhood: read.neighbourhood, neighbourhoods: read.neighbourhoods, district: read.district, area: null };
      changed.push("areas");
    } else unplaced = areas;
  }
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const budget = num(input.max_budget);
  if (budget && budget >= 10_000 && budget <= 5_000_000) {
    r = { ...r, maxPrice: Math.round(budget), pricePeriod: "month", cheap: null };
    changed.push("max_budget");
  }
  const beds = num(input.bedrooms);
  if (beds != null && beds >= 0 && beds <= 10) {
    r = { ...r, bedrooms: Math.round(beds) };
    changed.push("bedrooms");
  }
  if (typeof input.home_type === "string" && ["apartment", "house", "room", "studio"].includes(input.home_type)) {
    r = input.home_type === "studio" ? { ...r, homeType: "studio", bedrooms: 0 } : { ...r, homeType: input.home_type as Requirements["homeType"] };
    changed.push("home_type");
  }
  if (typeof input.furnished === "boolean") {
    r = { ...r, furnished: input.furnished };
    changed.push("furnished");
  }
  if (typeof input.move_in === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.move_in)) {
    r = { ...r, moveIn: input.move_in };
    changed.push("move_in");
  }
  t.requirements = { ...r, stay: "long", pricePeriod: r.maxPrice ? "month" : r.pricePeriod };
  return { changed, ...(unplaced ? { unplaced } : {}) };
}

const briefView = (r: Requirements) => ({
  areas: r.neighbourhoods?.length ? r.neighbourhoods : r.neighbourhood ? [r.neighbourhood] : r.district ? [r.district] : [],
  max_budget: r.maxPrice ?? null,
  bedrooms: r.bedrooms ?? null,
  home_type: r.homeType ?? null,
  furnished: r.furnished ?? null,
  move_in: r.moveIn ?? null,
});

function candidateFacts(items: ShortlistItem[], t: Turn) {
  const facts = writerFacts({ lang: "en", requirements: t.requirements, relaxed: [], shortlist: items, confirmedIds: t.fresh }).homes;
  return items.map((s, i) => ({
    id: s.id,
    title: s.title,
    rent: `${short(s.cost.headline)} a month`,
    rent_rwf: Math.round(s.cost.headline),
    area: facts[i]?.neighbourhood ?? facts[i]?.area ?? null,
    bedrooms: s.bedrooms,
    bathrooms: s.bathrooms,
    type: facts[i]?.type ?? null,
    furnished: s.furnished ?? "not stated",
    fits: s.reasons.slice(0, 4),
    ask_broker: facts[i]?.askBroker ?? [],
    confirmed_free: s.availability === "confirmed",
    broker_check: brokerCheckOf(t.verified.get(s.id)?.outcome, s.availability),
    ...(t.prices.get(s.id) ? { price_for_area: noteFacts(t.prices.get(s.id)!) } : {}),
  }));
}

async function searchTool(t: Turn, input: Record<string, unknown>) {
  // A pick is not a search: the tenant named a shown home, so it is checked, and nothing else is shown instead.
  if (t.pick?.sure && !t.checks.some((c) => c.id === t.pick!.id)) {
    return { error: `The tenant picked home ${t.pick.number} (${t.pick.title}) from the list. Do not search: call check_availability for home_numbers [${t.pick.number}] and offer_viewing_slots for it now.` };
  }
  const { changed, unplaced } = applySlots(t, input);
  await db.agentTask.update({ where: { id: t.taskId }, data: { requirements: json(t.requirements) } }).catch(() => {});
  const query: Requirements = { ...t.requirements, stay: "long" };
  const excludeIds = [...new Set([...t.memoryDismissed, ...(input.include_shown === true ? [] : [...t.shownIds])])];
  const { candidates } = await searchKigali(query, { excludeIds, ...(t.agency ? { onlyIds: t.agency } : {}) });
  let result = rankCandidates(candidates, query, 6, new Date(), t.pin ?? undefined);
  let relaxedKeys: string[] = [];
  if (result.ranked.length === 0) {
    const attempts = relaxations(query).filter((a) => !a.steps.some((s) => s.key === "budget"));
    const tried = await Promise.all(
      attempts.map(async (attempt) => {
        const found = await searchKigali(attempt.requirements, { excludeIds, ...(t.agency ? { onlyIds: t.agency } : {}) });
        return { attempt, ranked: rankCandidates(found.candidates, attempt.requirements) };
      }),
    );
    const best = tried.filter((x) => x.ranked.ranked.length > 0).sort((x, y) => x.attempt.steps.length - y.attempt.steps.length)[0];
    if (best) {
      result = best.ranked;
      relaxedKeys = best.attempt.steps.map((s) => s.key);
    }
  }
  const items = await liveItems(t, (await toShortlist(result.ranked, panelLocale(t.lang), query.near?.name)).filter((s) => !COMMERCIAL_RE.test(s.title)));
  // Never past the tenant's budget: a stretch is not a fit (budgetRespected), and a list of homes they cannot pay is the old bot.
  const limit = t.requirements.maxPrice ? t.requirements.maxPrice * 1.05 : null;
  const within = limit ? items.filter((s) => s.cost.period !== "month" || s.cost.headline <= limit) : items;
  // No budget given and a code's home in play: similar means near ITS rent, never the tenant's budget.
  const near = !limit && t.refRent ? within.filter((s) => s.cost.period !== "month" || s.cost.headline <= t.refRent! * 1.25) : within;
  const pinned = t.pin ? near.find((s) => s.id === t.pin) : undefined;
  // What they asked for first (rooms, furnished, area), best-ranked and confirmed-free first within that.
  const need = { bedrooms: t.requirements.bedrooms, furnished: t.requirements.furnished, district: t.requirements.district, neighbourhood: t.requirements.neighbourhood };
  const fit = matchFirst(near.filter((s) => s.id !== t.pin), need);
  const rest = fit.ordered;
  const ordered = pinned ? [pinned, ...rest] : rest;
  // Nothing at the price: the closest one or two above it, and how far above (lowBudgetPlan). Offered only from the
  // second "nothing at your price" on — the first is one honest line and one question (2026-11-29: …342 got seven).
  const nothing = ordered.length === 0;
  let aboveItems = items;
  if (nothing && limit && t.priorNoMatch) {
    // The search stops at 10% over the budget: for the closest-above offer it looks further.
    const wide: Requirements = { ...query, maxPrice: Math.round(t.requirements.maxPrice! * 1.6) };
    const found = await searchKigali(wide, { excludeIds, ...(t.agency ? { onlyIds: t.agency } : {}) }).catch(() => null);
    if (found) aboveItems = await liveItems(t, (await toShortlist(rankCandidates(found.candidates, wide, 6, new Date(), t.pin ?? undefined).ranked, panelLocale(t.lang), wide.near?.name)).filter((s) => !COMMERCIAL_RE.test(s.title)));
  }
  const over = nothing && limit ? closestOverBudget(aboveItems, t.requirements.maxPrice!) : [];
  const plan = nothing ? lowBudgetPlan(t.priorNoMatch, over.length) : "none";
  if (nothing) t.noMatch = true;
  t.pool = new Map((plan === "offer-closest" ? over.map((o) => o.item) : ordered.slice(0, 5)).map((s) => [s.id, s]));
  // A rough price check of each candidate: "a good price for the area" is a reason only when it is a real good_deal.
  t.prices = await priceNotesFor([...t.pool.values()]);
  for (const [id, s] of t.pool) if (t.prices.get(id)?.verdict === "good_deal" && !t.prices.get(id)!.tooGood && !s.reasons.includes("goodPrice")) t.pool.set(id, { ...s, reasons: [...s.reasons, "goodPrice"] });
  // The best few are asked before any is shown (inside the broker caps): the tenant is told it is being checked.
  // Only a real brief (an area or a budget) earns a broker's time; small talk never does.
  if (t.pool.size && hasRealBrief(t.requirements)) await verifyTop(t, [...t.pool.values()].filter((s) => s.availability !== "rented"), () => widerFresh(t, query, excludeIds)).catch((err) => console.warn(`[driver] ${t.taskId} pre-verify: ${(err as Error).message}`));
  // Fewer than two homes a broker confirmed: one batched brief to the brokers likeliest to have one (brief.ts).
  const confirmed = [...t.pool.values()].filter((s) => s.availability === "confirmed" || t.verified.get(s.id)?.outcome === "confirmed").length;
  let briefAsked = false;
  // An agency chat never asks other brokers (no brief, no saved search that fills from their homes).
  if (!t.agency && briefDue(confirmed, hasRealBrief(t.requirements))) {
    const res = await import("./brief").then((m) => m.queueDemandBrief(t.taskId)).catch((err) => {
      console.warn(`[driver] ${t.taskId} brief: ${(err as Error).message}`);
      return null;
    });
    // "We've asked brokers" is said only when a brief is out (sent now, or sent in the last day).
    briefAsked = !!res && (res.sent > 0 || res.why === "already");
  }
  t.events.push(["search_done", "done", { tool: "search_homes", candidates: candidates.length, returned: t.pool.size, relaxed: relaxedKeys }]);
  let saved = false;
  if (t.pool.size === 0 && !t.saved && !t.agency) {
    const demand = await openDemand(t.taskId, t.profileId, query, t.lang).catch(() => null);
    if (demand) {
      await optInDemand(t.taskId, t.phone).catch(() => {});
      t.saved = saved = true;
    }
  }
  return {
    brief: briefView(t.requirements),
    ...(changed.length ? { brief_updated: changed } : {}),
    ...(unplaced ? { places_not_recognised: unplaced } : {}),
    candidates: candidateFacts([...t.pool.values()], t),
    ...(hasStatedNeed(need) && t.pool.size
      ? fit.exact
        ? { matches_request: fit.matching.filter((s) => t.pool.has(s.id)).map((s) => s.id), note_match: "the candidates are best first: show the first of matches_request" }
        : { no_exact_match: true, note_match: "nothing matches what they asked (rooms, furnished or area): offer the closest and say so plainly before anything else; never present it as what they asked for" }
      : {}),
    ...(t.verified.size ? { brokers_asked_now: t.verified.size, say_briefly: "the candidates marked asking_now are being checked with their brokers: say so in one short line; the answer reaches the tenant here" } : {}),
    // Homes checked one step out (widerFresh) are not candidates: never let them read as being where the tenant asked.
    ...([...t.verified.keys()].some((id) => !t.pool.has(id)) ? { also_checking: "newer homes elsewhere in the same district are being checked too: if you mention them, say they are outside the neighbourhood asked for" } : {}),
    ...(relaxedKeys.length ? { widened: relaxedKeys, note: "These fit only after widening those details: say so plainly." } : {}),
    ...(nothing
      ? {
          note: lowBudgetNote(plan, briefAsked),
          ...(plan === "offer-closest" ? { closest_over_budget: over.map((o) => ({ id: o.item.id, title: o.item.title, rent: `${short(o.item.cost.headline)} a month`, over_budget_by: `${short(o.by)} a month` })) } : {}),
          ...(saved ? { saved_search: "the search is saved: new matching homes are sent to this chat automatically" } : {}),
        }
      : {}),
  };
}

function homeByNumber(t: Turn, n: unknown): ShortlistItem | null {
  const i = typeof n === "number" ? n - 1 : -1;
  return i >= 0 ? [...t.shown, ...t.earlier][i] ?? null : null;
}

async function showTool(t: Turn, input: Record<string, unknown>) {
  // ONE home, like a broker (Track E): the best match first; a second only when they ask or say no; two or three only as
  // the last move, when what they were shown has gone nowhere (home-line-pure.ts showCap).
  const cap = showCap(t.shownIds.size, t.picked != null);
  const ids = (Array.isArray(input.ids) ? input.ids : []).filter((x): x is number => typeof x === "number").slice(0, cap);
  const found = ids.map((id) => t.pool.get(id)).filter((s): s is ShortlistItem => !!s);
  if (!found.length) return { error: "none of those ids came from the last search_homes: search first and use its ids" };
  // A broker may have said "rented" since the search: a taken home is never shown.
  const picked = await liveItems(t, found);
  if (!picked.length) return { error: `${TAKEN_FOR_MODEL}. None of those homes can be shown: search_homes again for the next best.`, taken: true };
  const onDisk = await db.agentTask.findUnique({ where: { id: t.taskId }, select: { shortlist: true } }).catch(() => null);
  const prior = new Map(((onDisk?.shortlist as unknown as ShortlistItem[] | null) ?? []).map((s) => [s.id, s]));
  const list = picked.map((s) => {
    const was = prior.get(s.id);
    return was && s.availability === "unconfirmed" && was.availability !== "unconfirmed" ? { ...s, availability: was.availability } : s;
  });
  // The homes checked behind the list stay on the shortlist after it, so a "taken" goes straight to them (broker.ts).
  const behind = [...t.verified.values()].map((v) => prior.get(v.item.id) ?? v.item).filter((s) => !list.some((x) => x.id === s.id) && s.availability !== "rented");
  t.backups = list.length >= Math.min(cap, FIRST_SHOW) ? behind : [];
  await db.agentTask.update({ where: { id: t.taskId }, data: { shortlist: json([...list, ...t.backups]) } });
  t.shown = list;
  t.justShown = list;
  const seenBefore = t.shownIds.size > 0;
  list.forEach((s) => t.shownIds.add(s.id));
  t.events.push(["shortlist_ready", "done", { tool: "show_homes", count: list.length, ids: list.map((s) => s.id) }]);
  // The line is built in code (money is code): the model says it in the tenant's language and adds nothing numeric.
  const line = list.length === 1 ? homeSentence(list[0]!, "en", t.phone, seenBefore ? "another" : "first") : homesBatchSentence(list, "en");
  return {
    shown: list.map((s, i) => ({ number: i + 1, title: s.title, rent: `${short(s.cost.headline)} a month` })),
    line_to_say: line,
    attached: "the home's video (or photos) goes out first, then your message. Your message IS this line: say it in the tenant's language with the same area, size and rent, in your own natural words; no list, no number, no title, no link",
  };
}

function answerTool(t: Turn, input: Record<string, unknown>) {
  const item = homeByNumber(t, input.home_number);
  if (!item) return { error: "no such home in the latest list" };
  const f = writerFacts({ lang: "en", requirements: t.requirements, relaxed: [], shortlist: [item], confirmedIds: t.fresh }).homes[0]!;
  t.events.push(["reply_written", "done", { tool: "answer_from_listing", home: input.home_number }]);
  return {
    home_number: input.home_number,
    title: item.title,
    rent: `${short(item.cost.headline)} a month`,
    rent_rwf: Math.round(item.cost.headline),
    move_in_estimate: item.cost.period === "month" ? `${short(item.cost.total)} (RWF ${Math.round(item.cost.total)})` : undefined,
    area: f.neighbourhood ?? f.area,
    type: f.type,
    furnishing: f.furnishing ?? "the ad does not say",
    bedrooms: f.bedrooms,
    bathrooms: f.bathrooms ?? "the ad does not say",
    terms_the_ad_states: f.terms,
    has: f.has,
    the_ad_does_not_say: f.askBroker,
    // Advance months, deposit, commission, water and electricity: answered with the Kigali norm, stated as a norm.
    money: moneyNorms(item.cost),
    confirmed_free_by_broker: f.confirmed,
    photos: "the photos were sent with the list; the viewing shows everything",
  };
}

async function priceTool(t: Turn, input: Record<string, unknown>) {
  const home = typeof input.home_number === "number" ? homeByNumber(t, input.home_number) : null;
  if (typeof input.home_number === "number" && !home) return { error: "no such home in the latest list" };
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const price = num(input.price);
  const res = await priceToolResult({
    home: home ? { id: home.id, title: home.title, cost: { period: home.cost.period, headline: home.cost.headline } } : null,
    price: price && price > 0 ? Math.round(price) : null,
    area: typeof input.area === "string" ? input.area : null,
    bedrooms: num(input.bedrooms),
    homeType: typeof input.home_type === "string" ? input.home_type : null,
    lang: t.lang,
  });
  t.events.push(["reply_written", "done", { tool: "price_check", home: input.home_number ?? null, ok: !("unavailable" in res) }]);
  return res;
}

const EXCHANGED_FOR_MODEL = "the line sends the tenant the broker's name and number right after your message, and the broker has theirs. Write one short warm line that leads into it, answering what they asked. No number, no viewing times, no \"checking with the broker\", no question.";

const OUTCOME_FOR_MODEL: Record<string, string> = {
  asked: "the broker was messaged; the answer usually comes within a day, then you tell the tenant here",
  slow: "the broker was messaged (they have been slow on this home); it may take a while",
  already: "the broker was already asked about this home; the answer will come here",
  confirmed: "a broker confirmed this home is free",
  taken: "this home is TAKEN (rented): go to the next best home",
  unreachable: "no broker can be reached for this home right now: say so, offer another home or the viewing request",
  host: "this is a host's own home with no broker to ask: its request happens at the viewing",
  handed: "the check is noted; give no time for the answer",
  web: "the check is noted; give no time for the answer",
  none: "the check is noted; give no time for the answer",
  busy: "the check could not start just now; say you will check it and offer the viewing slots",
};

/** One home's broker check, inside every cap and gate askAvailabilityFor / askBroker hold (broker-sends, cadence, team numbers). */
async function askOne(t: Turn, item: ShortlistItem): Promise<CheckOutcome | "confirmed" | "busy"> {
  const ask = (): Promise<AskOutcome | null> => askAvailabilityFor(t.taskId, item.id).catch(() => null);
  let res = await ask();
  if (!res) {
    await sleep(1_200);
    res = await ask();
  }
  if (!res) await handPickToPerson(t.taskId, item, "check-failed").catch(() => {});
  const outcome: CheckOutcome | "confirmed" | "busy" = res?.why === "confirmed" ? "confirmed" : res?.asked ? (res.slow ? "slow" : "asked") : ((res?.why as CheckOutcome | undefined) ?? "busy");
  t.checks.push({ id: item.id, title: item.title, outcome });
  return outcome;
}

async function checkTool(t: Turn, input: Record<string, unknown>) {
  const nums = (Array.isArray(input.home_numbers) ? input.home_numbers : []).filter((x): x is number => typeof x === "number");
  const items = [...new Set(nums)].map((n) => homeByNumber(t, n)).filter((s): s is ShortlistItem => !!s);
  if (!items.length) return { error: "no such home in the latest list" };
  // The task is "running" while the driver works: the check waits for a quiet task (availability.ts).
  await db.agentTask.updateMany({ where: { id: t.taskId, status: "RUNNING" }, data: { status: "DONE" } });
  // A tenant who picked a home gets the broker's number, and the broker theirs (#175): nobody waits for "is it free?".
  if (items.length === 1) {
    const item = items[0]!;
    if (!t.exchanged) {
      const text = await exchangeNumbers({ taskId: t.taskId, listingId: item.id, tenant: t.phone, lang: t.lang }).catch(() => null);
      if (text) t.exchanged = { id: item.id, text };
    }
    if (t.exchanged?.id === item.id) return { results: [{ home_number: [...t.shown, ...t.earlier].indexOf(item) + 1, title: item.title, status: "numbers_exchanged", meaning: EXCHANGED_FOR_MODEL }] };
  }
  const results = await Promise.all(
    items.map(async (item) => {
      // A home this turn's search already asked about is not asked twice: its answer is the check's.
      const before = t.verified.get(item.id);
      const outcome = before && before.outcome !== "busy" ? (before.outcome as CheckOutcome | "confirmed") : await askOne(t, item);
      return { home_number: t.shown.indexOf(item) + 1, title: item.title, status: outcome, meaning: OUTCOME_FOR_MODEL[outcome] ?? OUTCOME_FOR_MODEL.busy };
    }),
  );
  t.events.push(["availability_asked", "waiting_person", { tool: "check_availability", homes: items.map((s) => s.id) }]);
  // The tenant's own check of one home is their pick: its time is asked below (pick-time.ts).
  const waiting = items.find((_, i) => pickWaits(results[i]!.status));
  if (waiting) t.picked = waiting.id;
  // Taken is never a dead end: the homes already checked behind the list come first, then a new search.
  const taken = results.some((r) => r.status === "taken");
  const next = taken ? t.backups.filter((s) => s.availability !== "rented" && !t.shown.some((x) => x.id === s.id)) : [];
  return {
    results,
    ...(taken
      ? {
          next_best: next.length
            ? { homes: candidateFacts(next, t), note: "These were already checked with their brokers: show_homes with these ids, best first, before searching again." }
            : { note: "Nothing checked is waiting: search_homes for the next best and show it." },
        }
      : {}),
  };
}

/** The homes one step out from a named neighbourhood (its district), inside the budget: what pre-verify asks when the neighbourhood has only old ads. */
async function widerFresh(t: Turn, query: Requirements, excludeIds: number[]): Promise<ShortlistItem[]> {
  if (t.agency) return [];
  const step = relaxations(query).find((a) => a.steps.length === 1 && a.steps[0]!.key === "neighbourhood");
  if (!step) return [];
  const { candidates } = await searchKigali(step.requirements, { excludeIds });
  // Only recent ads are ranked: the older ones of the district would fill the list first.
  const since = Date.now() - RECENT_DAYS * 86_400_000;
  const recent = candidates.filter((c) => c.adAt && c.adAt.getTime() >= since);
  const ranked = rankCandidates(recent, step.requirements, 6, new Date()).ranked;
  const items = await liveItems(t, (await toShortlist(ranked, panelLocale(t.lang))).filter((s) => !COMMERCIAL_RE.test(s.title)));
  const limit = t.requirements.maxPrice ? t.requirements.maxPrice * 1.05 : null;
  return items.filter((s) => s.availability !== "rented" && (!limit || s.cost.period !== "month" || s.cost.headline <= limit));
}

/**
 * Before the tenant sees any home: the brokers of the best preverifyCount() candidates (3; AGENT_PREVERIFY) are asked, in parallel, inside the
 * same caps and gates as a tenant's own pick (askAvailabilityFor). The shortlist on disk holds the homes shown so far
 * first, then these, so a broker's answer lands on the list (broker.ts applyAnswer) and a "taken" goes on to the next
 * best (nextBestAfterTaken). A home a broker already confirmed is not asked again. When the neighbourhood asked for has
 * no fresh home to ask about, fresh homes of its district are asked beside the best one there (`wider`).
 */
async function verifyTop(t: Turn, items: ShortlistItem[], wider?: () => Promise<ShortlistItem[]>): Promise<void> {
  // Fresh ads whose brokers answer, never a broker who went silent (recency-pure.ts); a read that fails keeps the ranking's order.
  const quality: Map<number, HomeBrokerQuality> = await Promise.resolve()
    .then(() => brokerQualityFor(items.map((s) => s.id)))
    .catch(() => new Map<number, HomeBrokerQuality>());
  const out = wider && noFreshToAsk(items, quality, new Date()) ? await wider().catch(() => [] as ShortlistItem[]) : [];
  if (out.length) for (const [id, q] of await brokerQualityFor(out.map((s) => s.id)).catch(() => new Map<number, HomeBrokerQuality>())) quality.set(id, q);
  const targets = out.length ? widenedTargets(items, out, quality, new Date(), preverifyCount()) : preverifyTargets(items, quality, new Date(), preverifyCount());
  if (!targets.length) return;
  const onDisk = await db.agentTask.findUnique({ where: { id: t.taskId }, select: { shortlist: true } }).catch(() => null);
  const disk = (onDisk?.shortlist as unknown as ShortlistItem[] | null) ?? [];
  const prior = new Map(disk.map((s) => [s.id, s]));
  const front = t.shown.map((s) => prior.get(s.id) ?? s);
  const merged = targets.filter((s) => !front.some((f) => f.id === s.id)).map((s) => {
    const was = prior.get(s.id);
    return was && s.availability === "unconfirmed" && was.availability !== "unconfirmed" ? { ...s, availability: was.availability } : s;
  });
  await db.agentTask.update({ where: { id: t.taskId }, data: { shortlist: json([...front, ...merged]) } });
  await db.agentTask.updateMany({ where: { id: t.taskId, status: "RUNNING" }, data: { status: "DONE" } });
  await Promise.all(
    merged.map(async (item) => {
      const outcome = item.availability === "confirmed" ? "confirmed" : item.availability === "rented" ? "taken" : item.availability === "asked" ? "already" : await askOne(t, item);
      t.verified.set(item.id, { outcome, item });
    }),
  );
  // After the asks, so a broker never reads it: the tenant's own copy of a home from outside says so (outsideTitle).
  const outside = new Set(out.filter((s) => t.verified.has(s.id)).map((s) => s.id));
  if (outside.size && t.requirements.neighbourhood) {
    const name = (s: ShortlistItem) => (outside.has(s.id) ? { ...s, title: outsideTitle(s.title, t.lang, t.requirements.neighbourhood!) } : s);
    const after = await db.agentTask.findUnique({ where: { id: t.taskId }, select: { shortlist: true } }).catch(() => null);
    const list = (after?.shortlist as unknown as ShortlistItem[] | null) ?? [];
    if (list.length) await db.agentTask.update({ where: { id: t.taskId }, data: { shortlist: json(list.map(name)) } });
    for (const [id, v] of t.verified) if (outside.has(id)) t.verified.set(id, { ...v, item: name(v.item) });
  }
  if (t.verified.size) t.events.push(["availability_asked", "waiting_person", { tool: "search_homes", preverify: [...t.verified.keys()] }]);
}

async function slotsTool(t: Turn, input: Record<string, unknown>) {
  const item = input.home_number == null ? null : homeByNumber(t, input.home_number);
  if (input.home_number != null && !item) return { error: "no such home in the latest list" };
  if (item && ((await isTakenNow(t, item.id)) || item.availability === "rented")) return { error: TAKEN_FOR_MODEL, taken: true, home_number: input.home_number };
  // Who is at the house, as it really is (MKAN_VIEWING_MODE): the model was told "someone from Mkan" in free mode too.
  const who = viewingMode() === "rep" ? "someone from Mkan meets the tenant at the house" : "the broker meets the tenant at the house; nobody from Mkan comes";
  const times = await offerSlots().catch(() => [] as Date[]);
  const labels = times.map((x) => viewingLabel(x, t.lang));
  if (!item) {
    t.events.push(["viewing_proposed", "waiting_person", { tool: "offer_viewing_slots", slots: labels }]);
    return labels.length
      ? { slots: labels, who, note: "No home is lined up yet: say viewings can be on these times, then ask the one missing thing so you can find the home." }
      : { slots: [], note: "No time is free in the next days: ask which day suits the tenant." };
  }
  // The first time offered is on the table for a bare "ok" (viewing-loop acceptInner, via whatsapp-chat) — without `offered` on the
  // ask, "Ok" was asked again and again (2026-11-30).
  await openViewingAsk(t.phone, t.taskId, item.id, times.length ? { offered: times[0]!.toISOString(), offeredBy: "mkan", slots: labels } : undefined).catch(() => {});
  t.offered = { id: item.id, labels, at: times.map((x) => x.toISOString()) };
  t.events.push(["viewing_proposed", "waiting_person", { tool: "offer_viewing_slots", listingId: item.id, slots: labels }]);
  const fee = viewingMode() === "free" ? await visitFeeFor(item.id).catch(() => null) : null;
  return labels.length
    ? { home_number: input.home_number, title: item.title, slots: labels, who, ...(fee ? { visit_fee: fee } : {}), note: fee ? `Offer exactly these two labels, and say the broker asks ${fee} for the visit (Mkan itself is free).` : "Offer exactly these two labels." }
    : { home_number: input.home_number, slots: [], who, note: "No time is free in the next days: ask which day suits the tenant." };
}

export async function bookTool(t: Turn, input: Record<string, unknown>) {
  const item = homeByNumber(t, input.home_number);
  if (!item) return { error: "no such home in the latest list" };
  if ((await isTakenNow(t, item.id)) || item.availability === "rented") return { error: TAKEN_FOR_MODEL, taken: true, home_number: input.home_number };
  const offered = t.offered ?? (t.lastOffered && t.lastOffered.id === item.id ? { ...t.lastOffered, labels: [] as string[] } : null);
  let at: Date | null = null;
  const idx = typeof input.slot_index === "number" ? input.slot_index - 1 : -1;
  if (idx >= 0 && offered?.at[idx]) at = new Date(offered.at[idx]!);
  else if (typeof input.when_text === "string") {
    const when = readViewingTime(input.when_text, new Date());
    if (when && "at" in when) at = when.at;
  }
  if (!at) return { error: "no valid time: ask which day and time (within Mkan's viewing hours), or offer slots with offer_viewing_slots" };
  // A slot offered last night can be over by the time the tenant agrees to it (2026-12-09).
  if (at.getTime() <= Date.now()) return { error: "that time has passed: offer new slots with offer_viewing_slots" };
  const phone = t.phone;
  const ask = (await readViewingAsk(phone)) ?? { taskId: t.taskId, listingId: item.id, at: new Date().toISOString() };
  // As in checkTool: a home no broker has confirmed is asked about first, and that ask waits for a quiet task. Left
  // "running", it waited 10 s on this very turn, gave up, and told the tenant no broker could be reached (2026-12-04..09).
  await db.agentTask.updateMany({ where: { id: t.taskId, status: "RUNNING" }, data: { status: "DONE" } });
  const message = await proposeViewing({ ...ask, taskId: t.taskId, listingId: item.id }, at, phone, t.lang);
  const label = viewingLabel(at, t.lang);
  t.booked = label;
  t.bookedText = message;
  t.events.push(["viewing_proposed", "waiting_person", { tool: "book_viewing", listingId: item.id, at: at.toISOString() }]);
  return { status: "the line took the time and answered the tenant (tenant_message): say that, in their language; if it names another time, that is the nearest Mkan can do", time: label, home_number: input.home_number, tenant_message: message };
}

async function updateTool(t: Turn, input: Record<string, unknown>) {
  const { changed, unplaced } = applySlots(t, input);
  await db.agentTask.update({ where: { id: t.taskId }, data: { requirements: json(t.requirements) } }).catch(() => {});
  t.events.push(["requirements_extracted", "done", { tool: "update_brief", requirements: t.requirements, changed }]);
  return { brief: briefView(t.requirements), ...(unplaced ? { places_not_recognised: unplaced } : {}), updated: changed };
}

/** What the tools did, said plainly, when the model failed after they ran: never silence, never a second broker ask. */
function degraded(t: Turn, lang: WaLang): { text: string; homes: boolean } {
  const parts: string[] = [];
  // A home went out: the line that goes with it, not "I've asked the broker about <title>" (12-21 replay).
  const shown = t.justShown?.[0];
  if (shown && !t.bookedText && !t.offered) return { text: homeSentence(shown, lang, t.phone, t.shownIds.size > 1 ? "another" : "first"), homes: true };
  const c = t.checks[0];
  if (c) parts.push(checkText(lang, c.outcome === "busy" ? "retry" : c.outcome, c.title));
  // A time the tenant named was taken (book_viewing ran): the line's own answer to it, never silence or an error.
  if (t.bookedText) parts.push(t.bookedText);
  else if (t.offered?.labels.length) {
    parts.push(phrase("slotOffer", lang, { slots: t.offered.labels.slice(0, 2) }));
  }
  return { text: parts.join("\n\n"), homes: !!t.justShown };
}

async function exec(t: Turn, name: string, input: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case "update_brief":
      return updateTool(t, input);
    case "search_homes":
      return searchTool(t, input);
    case "show_homes":
      return showTool(t, input);
    case "answer_from_listing":
      return answerTool(t, input);
    case "price_check":
      return priceTool(t, input);
    case "check_availability":
      return checkTool(t, input);
    case "offer_viewing_slots":
      return slotsTool(t, input);
    case "book_viewing":
      return bookTool(t, input);
    case "tell_broker":
      return tellTool(t, input);
    default:
      return { error: `unknown tool ${name}` };
  }
}

/** The tenant's words to a broker they are connected with: only words they said, never a number the tools or they did not give. */
async function tellTool(t: Turn, input: Record<string, unknown>) {
  const words = typeof input.message === "string" ? input.message.trim() : "";
  const id = typeof input.home_id === "number" ? input.home_id : NaN;
  if (!words || words.length > 300) return { error: "message must be 1 to 300 characters" };
  const res = await tellBroker({ taskId: t.taskId, listingId: id, words }).catch(() => "not-connected" as const);
  t.events.push(["reply_written", "done", { tool: "tell_broker", listingId: id, res }]);
  if (res === "sent") return { sent: true, meaning: "passed on; the broker's answer comes back here in the tenant's language. Say so in one short line, with no time promised." };
  return { sent: false, meaning: res === "busy" ? "the broker is answering another client right now: tell the tenant to call or write to them directly" : "these two are not connected on this home: use check_availability for the home they like first" };
}

/** The tenant's message taken back out of the chat, so the Phase 1 path sees the chat as it was. */
async function undoAppend(taskId: string, created: boolean, msgId: string | undefined): Promise<void> {
  if (created) {
    await db.agentEvent.deleteMany({ where: { taskId } }).catch(() => {});
    await db.tenantRequest.deleteMany({ where: { taskId } }).catch(() => {});
    await db.agentTask.delete({ where: { id: taskId } }).catch(() => {});
    return;
  }
  const row = await db.agentTask.findUnique({ where: { id: taskId }, select: { messages: true, shortlist: true } });
  if (!row) return;
  const list = (row.messages as unknown as AgentMessage[]) ?? [];
  const at = msgId ? list.findLastIndex((m) => m.role === "user" && m.wa === msgId) : -1;
  const kept = at >= 0 ? list.slice(0, at) : list;
  await db.agentTask.update({ where: { id: taskId }, data: { messages: json(kept), status: restingStatus(row.shortlist) } });
}

/** One driver turn on a WhatsApp message. Never throws: `fallback` hands the message to the Phase 1 pipeline. */
export async function driveTurn(input: DriveInput): Promise<DriveResult> {
  const started = Date.now();
  const { profile, current, message, lang } = input;
  if (!(await driverReady())) return { kind: "fallback", why: "unavailable" };
  const client = claudeClient()!;
  const phone = profile.waPhone ?? `+${input.digits}`;

  // The message goes on the chat the way the pipeline puts it there; a chat mid-turn is "busy".
  let cur = current;
  let appended = await appendUserMessage({ profileId: profile.id, userId: profile.userId, current: cur, message, lang, seed: input.seed, refSource: input.refSource });
  for (const until = Date.now() + BUSY_WAIT_MS; "busy" in appended && Date.now() < until; ) {
    await sleep(1_000);
    cur = cur ? await db.agentTask.findUnique({ where: { id: cur.id }, select: { id: true, status: true, messages: true, updatedAt: true, locale: true } }) : null;
    appended = await appendUserMessage({ profileId: profile.id, userId: profile.userId, current: cur, message, lang, seed: input.seed, refSource: input.refSource });
  }
  if ("busy" in appended) return { kind: "busy" };
  const taskId = appended.taskId;
  const created = !current;
  input.onAnswering?.();

  try {
    const task = await db.agentTask.findUnique({
      where: { id: taskId },
      select: { messages: true, requirements: true, shortlist: true, profile: { select: { memory: true } } },
    });
    if (!task) throw new Error("task vanished");
    const all = (task.messages as unknown as AgentMessage[]) ?? [];
    const before = all.slice(0, all.findLastIndex((m) => m.role === "user" && m.wa === message.wa));
    const stored = (task.shortlist as unknown as ShortlistItem[] | null) ?? [];
    const isList = (m: AgentMessage) => m.role === "agent" && m.kind === "shortlist" && !m.same && !m.demand;
    const listed = before.some(isList);
    // How many of the stored shortlist the tenant was shown: the last list's own count (one home now, up to three at the end).
    const lastList = [...before].reverse().find(isList) as { count?: number; shownIds?: number[] } | undefined;
    const shownN = Math.max(1, Math.min(LAST_MOVE_SHOW, lastList?.count ?? MAX_HOMES));
    // The homes really shown lead, whatever was put on the stored list since (12-20: a tenant pointed at the first home and was
    // told it could not be found again).
    const front = (lastList?.shownIds ?? []).map((id) => stored.find((s) => s.id === id)).filter((s): s is ShortlistItem => !!s);
    const onDisk = [...front, ...stored.filter((s) => !front.includes(s))];
    const lastOffered = [...before].reverse().find((m): m is Extract<AgentMessage, { role: "agent" }> & DriverNote => m.role === "agent" && "offered" in m && !!m.offered);
    const scope = await agencyScope(all);
    const t: Turn = {
      taskId,
      lang,
      phone,
      profileId: profile.id,
      requirements: { ...mergeRequirements(EMPTY_REQUIREMENTS, coerceRequirements(task.requirements)), stay: "long" },
      memoryDismissed: coerceMemory(task.profile?.memory).dismissed,
      // A taken home is not pinned: it cannot be offered, only its neighbours.
      pin: input.refHome && !input.refHome.taken ? input.refHome.id : null,
      agency: scope ? [...scope.ids] : null,
      pick: null,
      refRent: input.refHome?.rent ?? null,
      verified: new Map(),
      backups: listed ? onDisk.slice(shownN).filter((s) => s.availability !== "rented") : [],
      shown: listed ? onDisk.slice(0, shownN) : [],
      shownIds: new Set([...(listed ? onDisk.slice(0, shownN).map((s) => s.id) : []), ...before.flatMap((m) => (m.role === "agent" && "shownIds" in m ? m.shownIds ?? [] : []))]),
      earlier: [],
      pool: new Map(listed ? onDisk.slice(shownN).filter((s) => s.availability !== "rented").map((s) => [s.id, s]) : []),
      justShown: null,
      checks: [],
      fresh: new Set(),
      taken: new Set(),
      offered: null,
      exchanged: null,
      lastOffered: lastOffered?.offered ?? null,
      booked: null,
      bookedText: null,
      priorNoMatch: (before.findLast((m) => m.role === "agent") as (DriverNote & { role: string }) | undefined)?.noMatch === true,
      noMatch: false,
      saved: false,
      prices: new Map(),
      events: [],
    };
    // What a tap on a home's code carries (its own place, size and price) and what the rules read in this
    // message that is plainly a field: the brief the model starts from. It may correct any of it.
    // Its price is the home's, not the tenant's budget: it never enters the brief (ref-budget-pure.ts).
    // What the home they came from suggests (area, size, a rent band): worded as a guess in the first question, never as a stated budget.
    const rf = input.refHome?.filters as { district?: unknown; bedrooms?: unknown } | undefined;
    const { assumed } = carryOverBrief(t.requirements, input.refHome ? { district: typeof rf?.district === "string" ? rf.district : null, bedrooms: typeof rf?.bedrooms === "number" ? rf.bedrooms : null, rent: input.refHome.rent ?? null } : null);
    if (input.refHome?.filters) t.requirements = { ...mergeRequirements(t.requirements, coerceRequirements(withoutListingBudget(input.refHome.filters))), stay: "long" };
    // What brokers have said, in any chat: stale "confirmed" becomes unconfirmed, a rented home is rented (the numbering of the shown list stays).
    {
      const v = await brokerVerdicts([...t.shown, ...t.backups, ...t.pool.values()].map((s) => s.id));
      t.fresh = v.fresh;
      t.taken = v.taken;
      t.shown = t.shown.map((s) => withVerdicts(s, v));
      t.backups = t.backups.filter((s) => !v.taken.has(s.id)).map((s) => withVerdicts(s, v));
      t.pool = new Map([...t.pool].filter(([id]) => !v.taken.has(id)).map(([id, s]) => [id, withVerdicts(s, v)] as [number, ShortlistItem]));
    }
    // The homes shown before the last one, read again (stored lists drop them): the tenant scrolls up and means one of these.
    const past = [...t.shownIds].filter((id) => !t.shown.some((s) => s.id === id) && !t.taken.has(id)).slice(-6).reverse();
    if (past.length) {
      const base: Requirements = { ...EMPTY_REQUIREMENTS, stay: "long" };
      const again = await searchKigali(base, { onlyIds: past }).then((r) => toShortlist(rankCandidates(r.candidates, base, past.length).ranked, panelLocale(lang))).catch(() => [] as ShortlistItem[]);
      t.earlier = past.map((id) => again.find((s) => s.id === id)).filter((s): s is ShortlistItem => !!s);
    }
    t.pick = resolvePick(
      message.text,
      t.shown.map((s, i) => ({ number: i + 1, id: s.id, title: s.title, places: [s.zone, s.district], rentRwf: Math.round(s.cost.headline) })),
    );
    const read = parseRequirements(message.text);
    const budget = statedBudget(message.text);
    t.requirements = mergeRequirements(t.requirements, {
      ...(budget ? { maxPrice: budget, pricePeriod: "month" as const } : {}),
      bedrooms: read.bedrooms,
      furnished: read.furnished,
      homeType: read.homeType,
      neighbourhood: read.neighbourhood,
      neighbourhoods: read.neighbourhoods,
      district: read.district,
    });
    const tenantMessages = [...before.filter((m) => m.role === "user").map((m) => (m as { text: string }).text), message.text];
    const earlier = await earlierChat(t.profileId, taskId);
    // Someone who comes back in a new chat (12-19: asked about a 400k home for days, said hello again and was shown one at 1.2M):
    // the budget they stated then stands, else the rent of the home they came for is the yardstick.
    if (!t.requirements.maxPrice) {
      const before3d = [...earlier.wrote].reverse().map(statedBudget).find((b) => b != null) ?? null;
      if (before3d) t.requirements = { ...t.requirements, maxPrice: before3d, pricePeriod: "month" };
      else if (t.refRent == null) t.refRent = await earlierRefRent(t.profileId, taskId);
    }
    const budgetKnown = !!t.requirements.maxPrice || [...tenantMessages, ...earlier.wrote].some((x) => statedBudget(x) != null);
    // A message with no language in it ("1", "ok", a code) keeps the language of the last one that had some.
    const basisText = !isLanguageNeutral(message.text) ? message.text : [...tenantMessages].reverse().find((x) => !isLanguageNeutral(x)) ?? message.text;
    const viewingAsk = await readViewingAsk(phone).catch(() => null);
    const bookedNow = await bookedViewingOf(phone, lang).catch(() => null);
    // A person at Mkan who typed in this chat (Abdout takes over from the phone): his words are in what the model reads.
    const humans = await humanTurnsFor(input.digits);
    const chat = mergeHumanLines(chatLines(before), humans);
    const lastBot = [...before].reverse().find((m) => m.role === "agent");
    const humanInChat = humans.length > 0 && humans[humans.length - 1]!.at > (lastBot ? Date.parse(lastBot.at) || 0 : 0);
    const said = [...earlier.said.filter((x) => !x.startsWith("(")), ...chat.filter((l) => l.who === "mkan" && !l.text.startsWith("(")).map((l) => l.text)];
    const budgetAsked = budgetAsksIn([...earlier.said, ...chat.filter((l) => l.who === "mkan").map((l) => l.text)]);
    const state: DriverState = {
      now: new Date(Date.now() + 2 * 3_600_000).toISOString().replace("T", " ").slice(0, 16) + " (Kigali)",
      brief: briefView(t.requirements),
      budgetKnown,
      homesShown: t.shown.map((s, i) => ({ number: i + 1, id: s.id, title: s.title, area: s.district, rent: `${short(s.cost.headline)} a month`, availability: s.availability })),
      ...(t.earlier.length ? { earlierHomes: t.earlier.map((s, i) => ({ number: t.shown.length + i + 1, id: s.id, title: s.title, area: s.district, rent: `${short(s.cost.headline)} a month` })) } : {}),
      earlierHomesShown: Math.max(0, t.shownIds.size - t.shown.length),
      viewing: viewingAsk || t.lastOffered ? { homeNumber: t.shown.findIndex((s) => s.id === (viewingAsk?.listingId ?? t.lastOffered?.id)) + 1 || null, slotsOffered: t.lastOffered ? t.lastOffered.at.map((a) => viewingLabel(new Date(a), lang)) : [], requested: !!viewingAsk?.proposedAt } : null,
      replyLanguage: replyLanguageOf(basisText, lang),
      firstTurn: !before.some((m) => m.role === "user"),
      ...(assumed ? { assumed: { ...assumed } } : {}),
      budgetAsked,
      suggestedAsk: t.pick || t.shown.length ? null : (() => {
        const ask = clarifyTurn(t.requirements, assumed, lang);
        // The budget is asked once: after that nothing suggests asking it, and the model shows a home instead.
        return ask && ask.field === "budget" && budgetAsked >= 1 ? null : ask;
      })(),
      pick: t.pick ? { number: t.pick.number, id: t.pick.id, title: t.pick.title, how: t.pick.how, sure: t.pick.sure } : null,
      ...(humanInChat ? { humanInChat } : {}),
      booked: bookedNow ? { home: bookedNow.home, time: bookedNow.time, exactPlace: bookedNow.exactPlace } : null,
      refHome: input.refHome ? { code: `K${input.refHome.id}`, found: true, ...(input.refHome.taken ? { taken: true } : {}) } : readHomeRef(message.text) ? { code: `K${readHomeRef(message.text)}`, found: false } : null,
    };
    // They like a home: its code sent (from a TikTok post or a home's page), a sure pick, or a plain yes right after the ONE home
    // shown. Decided here, not by the model (#175). Planned first and done after the reply, so nothing goes out on a failed turn.
    const lastWords = said.at(-1) ?? null;
    const lastWasOneHome = !!lastBot && isList(lastBot) && t.shown.length === 1;
    const likedId = input.refHome ? (input.refHome.taken ? null : input.refHome.id) : t.pick?.sure ? t.pick.id : lastWasOneHome && isSlotAgreement(message.text) && likesShownHome(lastWords) ? t.shown[0]!.id : null;
    const plan = likedId != null && !t.taken.has(likedId) && !bookedNow ? await planExchange({ taskId, listingId: likedId, tenant: phone, lang }).catch(() => null) : null;
    if (plan && plan !== "limit") state.exchange = { homeId: likedId!, note: EXCHANGED_FOR_MODEL };
    state.connected = await connectionsOf(taskId).catch(() => []);
    const toolResults: unknown[] = [];
    const guard = (raw: string) =>
      guardDriverText(raw, {
        allowed: guardNumbers(message.text, before.filter((m) => m.role === "user").map((m) => (m as { text: string }).text), toolResults, state, chat.map((l) => l.text)),
        tenantText: message.text,
        // Only the home in focus (the pick, else the last one shown) may be called free: a broker's yes on another home in
        // the same chat is no proof (12-09 replay: "The home is free" beside a home nobody had confirmed).
        anyConfirmed: ((focus) => focus != null && (t.shown.some((s) => s.id === focus && s.availability === "confirmed") || t.checks.some((c) => c.id === focus && c.outcome === "confirmed")))(t.pick?.id ?? t.shown.at(-1)?.id),
        budgetKnown: budgetKnown || !!t.requirements.maxPrice,
        budgetAsked,
        replyLanguage: state.replyLanguage,
        firstTurn: state.firstTurn,
        said,
        noChangeAsk: t.priorNoMatch,
      });
    await appendTaskEvents(taskId, [["requirements_extracted", "done", { reader: "driver", requirements: t.requirements }]]).catch(() => {});

    // A bare "ok" after times were offered for a shown home books the FIRST of them, without the model (2026-12-01):
    // 11-30 a tenant wrote "Ok" twice under "Tue 1 Dec, 09:00 or Wed 2 Dec, 09:00" and was asked again both times.
    let quick: string | null = null;
    // A plain yes or a sure pick needs no words of the model's: the exchange is the answer.
    if (plan && !input.refHome) quick = plan === "limit" ? exchangeLimitText(lang) : await commitExchange(plan);
    else if (t.lastOffered) {
      const at = before.findLastIndex((m) => m.role === "agent" && "offered" in m && !!m.offered);
      const since = before.slice(at + 1).filter((m) => m.role === "agent").length;
      const home = t.shown.findIndex((s) => s.id === t.lastOffered!.id) + 1;
      const slot = home > 0 ? slotOnAgreement(message.text, t.lastOffered, { now: new Date(), proposed: !!viewingAsk?.proposedAt, agentTurnsSince: since }) : null;
      if (slot) {
        const res = (await bookTool(t, { home_number: home, slot_index: slot }).catch(() => null)) as { tenant_message?: string } | null;
        if (res?.tenant_message) quick = res.tenant_message;
      }
    }
    const loop: LoopResult = quick
      ? { ok: true, raw: quick, text: quick, calls: 0, tools: [t.booked ? "book_viewing" : "exchange"], effects: true }
      : await converse(
      {
        client,
        model: DRIVER_MODEL,
        system: driverSystem(undefined, !!t.agency),
        exec: (name, args) => exec(t, name, args),
        guard,
        onUsage: (u) => void recordSpend("agent-drive", u, DRIVER_MODEL),
        onTool: (name, args, result, ms) => {
          toolResults.push(result);
          console.log(`[driver] ${taskId} ${name} ${ms} ms`);
        },
        deadline: started + driverBudgetMs(),
      },
      renderTurn(chat, state, message.text),
    );

    let text: string;
    let raw: string;
    let spent = "model";
    if (loop.ok) {
      text = loop.text;
      raw = loop.raw;
    } else {
      if ("error" in loop && loop.error) await noteFailure(loop.error);
      console.warn(`[driver] ${taskId} failed after ${loop.calls} calls (${loop.tools.join(",") || "no tools"}): ${loop.why}`);
      if (!loop.effects) {
        await undoAppend(taskId, created, message.wa);
        return { kind: "fallback", why: loop.why };
      }
      const d = degraded(t, lang);
      raw = text = d.text || checkText(lang, "retry", "");
      spent = "degraded";
    }

    // Homes asked about before showing but never shown (the model asked a question instead): the list the tenant
    // last saw goes back as it was, with the homes asked about behind it, so "1" and "2" still mean what they meant.
    if (t.verified.size && !t.justShown) {
      const now = await db.agentTask.findUnique({ where: { id: taskId }, select: { shortlist: true } }).catch(() => null);
      const disk = (now?.shortlist as unknown as ShortlistItem[] | null) ?? [];
      const front = t.shown.length ? t.shown.map((s) => disk.find((x) => x.id === s.id) ?? s) : onDisk;
      const behind = t.shown.length >= FIRST_SHOW ? disk.filter((x) => t.verified.has(x.id) && !front.some((f) => f.id === x.id) && x.availability !== "rented") : [];
      await db.agentTask.update({ where: { id: taskId }, data: { shortlist: json([...front, ...behind]) } }).catch(() => {});
    }

    // No list block any more: the home's video or photos go first and the model's own line follows (its facts from show_homes).
    let reply = composeReply(text, null, raw);
    if (plan && plan !== "limit" && input.refHome && !t.exchanged && !t.checks.some((c) => c.id === likedId && c.outcome === "taken")) t.exchanged = await commitExchange(plan).then((text) => ({ id: likedId!, text })).catch(() => null);
    // The model ran out of time: the exchange speaks alone, never beside "I've asked the broker".
    if (t.exchanged) reply = spent === "degraded" ? t.exchanged.text : `${reply}\n\n${t.exchanged.text}`;
    if (t.picked && !t.bookedText && !t.exchanged) {
      if (t.offered?.id === t.picked) await markPickAsk(t.phone, taskId, t.picked).catch(() => {});
      else if (!t.offered) {
        const when = await askTimeAtPick(t.phone, taskId, t.picked, lang).catch(() => null);
        if (when) reply = `${reply}\n\n${when}`;
      }
    }
    const note: DriverNote = { said: reply, driver: true, ...(t.noMatch ? { noMatch: true as const } : {}), ...(t.justShown ? { shownIds: t.justShown.map((s) => s.id) } : {}), ...(t.offered ? { offered: { id: t.offered.id, at: t.offered.at } } : {}) };
    const agentMessage: AgentMessage = t.justShown
      ? { role: "agent", kind: "shortlist", count: t.justShown.length, text, at: new Date().toISOString(), ...note }
      : { role: "agent", kind: "answer", topic: "other", text: reply, at: new Date().toISOString(), ...note };
    // Kinyarwanda written by the model waits for a native speaker's read, like the writer's (pnpm agent:rw-samples).
    if (state.replyLanguage === "Kinyarwanda" && loop.ok) void noteRwSamples(taskId, [{ kind: "reply", text: reply, passed: true }]);
    t.events.push(["reply_written", "done", { tool: "reply", via: spent, calls: loop.calls, tools: loop.tools, ms: Date.now() - started }]);
    await appendTaskEvents(taskId, t.events).catch((err) => console.warn(`[driver] events not written: ${(err as Error).message}`));
    const fresh = await db.agentTask.findUnique({ where: { id: taskId }, select: { shortlist: true } });
    await db.$executeRaw`UPDATE "AgentTask" SET "messages" = "messages" || ${JSON.stringify([agentMessage])}::jsonb, "requirements" = ${JSON.stringify(t.requirements)}::jsonb, "status" = ${restingStatus(fresh?.shortlist)}::"AgentTaskStatus", "updatedAt" = now() WHERE "id" = ${taskId}`;
    let media: HomeMedia[] = [];
    if (t.justShown) media = await homeVisuals(t.justShown, { photos: t.justShown.length === 1 ? 3 : 1 }).catch(() => []);
    return { kind: "reply", reply, taskId, media };
  } catch (err) {
    console.error(`[driver] ${taskId} threw: ${(err as Error).message}`);
    // Nothing is known to have happened: take the message back and let the pipeline answer.
    await undoAppend(taskId, created, message.wa).catch(() => {});
    return { kind: "fallback", why: `threw: ${(err as Error).message}` };
  }
}
