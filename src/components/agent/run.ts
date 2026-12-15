import "server-only";

/**
 * One agent turn: read the tenant's message, then search → group → filter →
 * (widen) → rank → shortlist. Nothing is asked before the first homes: the
 * agent covers monthly rentals only, so a search without a stay type runs as
 * monthly rent and offers a budget under the cards; a few nights get one
 * honest line instead of a search. Every step writes
 * an AgentEvent before and after it runs, so the panel shows exactly what the
 * system is doing — a step with no row did not happen.
 *
 * Runs inside `after()` from the server action, so the tenant's tab polls the
 * events while the work happens; closing the tab does not stop it.
 */
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { Locale } from "@/components/internationalization/config";
import { DISTRICTS } from "@/lib/geo/rwanda-places";
import { coerceMemory, memoryChanged, rememberTurn, type AgentMemory, type PrefField } from "./memory";
import { rankCandidates } from "./rank";
import { readRequirements, type Reading } from "./reader";
import { brokerVerdicts } from "./broker";
import { canWrite, noteRwSamples, writeAnswer, writeReply, writerFacts, type RwSample, type WriterFacts } from "./writer";
import {
  clarifyFields,
  clearFields,
  coerceRequirements,
  EMPTY_REQUIREMENTS,
  inferStay,
  mergeRequirements,
  parseAdjustments,
  parseRequirements,
  reconcile,
  sameBrief,
  type Requirements,
} from "./requirements";
import { relaxations, type Relaxed } from "./relax";
import { searchKigali, toShortlist } from "./search";
import { openDemand } from "./demand";
import { agencyScope } from "./agency";
import { canSpend } from "./claude";
import { checkTarget, followUpKind, underHomes } from "./follow-up";
import { askedBudget, asksForMore, asksToCheck } from "./whatsapp-format";
import { handOffFailedChat } from "./failed-handoff";
import { asksForToday } from "./today-pure";
import { todayCards } from "./today";
import { fill } from "./format";
import { getDictionary } from "@/components/internationalization/dictionaries";
import type { AgentMessage, EventKind, ShortlistItem, StepStatus } from "./types";

const json = (v: unknown) => v as Prisma.InputJsonValue;
/**
 * What the rules may still fill beside Claude's reading: words they rarely
 * misread. Never money — any figure ≥ 1,000 reads as a budget to a regex, so a
 * phone number or a year would become one — and never nights: "moving in 10
 * days" reads as a 10-night stay.
 */
const RULES_FILL_BESIDE_CLAUDE: readonly (keyof Requirements)[] = [
  "stay",
  "district",
  "neighbourhood",
  "bedrooms",
  "bathrooms",
  "furnished",
  "homeType",
  "area",
  "purpose",
  "waterIncluded",
  "noCommission",
  "cheap",
  "guests",
];
/** Rows loaded once for the zero-match widening; Kigali holds ~4.7k homes in all. */
const WIDE_POOL = 2_000;
/**
 * A turn with no reply by now answers with the error (and the tenant's "Try
 * again") instead of leaving the chat silent: one sat 27 s on a starved
 * container and the database before it failed (2026-10-22).
 *
 * A script run from the Mac (wa:e2e) may set AGENT_TURN_DEADLINE_MS: Kigali → us-east-1 makes every query
 * ~250 ms, and its turns hit the 15 s deadline by design (2026-11-08). Never in production.
 */
export const TURN_DEADLINE_MS =
  process.env.NODE_ENV !== "production" && Number(process.env.AGENT_TURN_DEADLINE_MS) > 0 ? Number(process.env.AGENT_TURN_DEADLINE_MS) : 15_000;

/** One turn's write gate: once the deadline has answered, nothing from the turn writes. */
interface Gate {
  /** The first reply is being written — the deadline stands down. */
  claimed: boolean;
  /** The deadline wrote the error reply — every later write of this turn is dropped. */
  abandoned: boolean;
}

async function lastSeq(taskId: string): Promise<number> {
  const last = await db.agentEvent.findFirst({ where: { taskId }, orderBy: { seq: "desc" }, select: { seq: true } });
  return last?.seq ?? 0;
}

/** A unique violation on AgentEvent(taskId, seq): another writer took that seq. */
const seqTaken = (err: unknown) => (err as { code?: string } | null)?.code === "P2002" || /unique constraint/i.test(String((err as Error | null)?.message ?? ""));

/**
 * A task waits while a home on its shortlist is with a broker. Every reply sets the status from this, so
 * a "thanks" under homes a broker was asked about keeps the task WAITING — DONE stopped the web chat's
 * polling and the broker's answer never showed (2026-11-08).
 */
export const restingStatus = (shortlist: unknown): "WAITING" | "DONE" =>
  Array.isArray(shortlist) && shortlist.some((s) => (s as { availability?: string } | null)?.availability === "asked") ? "WAITING" : "DONE";

class Trace {
  private seq: number;
  /** Other writers (the broker loop) append events too; continue after them. */
  resync(seq: number) {
    this.seq = Math.max(this.seq, seq);
  }

  constructor(
    private taskId: string,
    lastSeq: number,
    private gate?: Gate,
  ) {
    this.seq = lastSeq;
  }

  /**
   * Write `n` events from the next free seq. The range is taken synchronously, so steps the turn runs side
   * by side never share one; a pick, a tap or a broker's answer that took a seq mid-turn is read back and
   * the write goes after it — it used to throw the turn into its error reply (2026-11-08).
   */
  private async withSeqs<T>(n: number, write: (first: number) => Promise<T>): Promise<T | null> {
    for (let attempt = 0; ; attempt += 1) {
      if (this.gate?.abandoned) return null;
      const first = this.seq + 1;
      this.seq += n;
      try {
        return await write(first);
      } catch (err) {
        if (!seqTaken(err) || attempt >= 2) throw err;
        const last = await db.agentEvent.findFirst({ where: { taskId: this.taskId }, orderBy: { seq: "desc" }, select: { seq: true } });
        this.resync(last?.seq ?? 0);
      }
    }
  }

  async start(kind: EventKind, payload: Record<string, unknown> = {}): Promise<number> {
    if (this.gate?.abandoned) return -1;
    const row = await this.withSeqs(1, (seq) =>
      db.agentEvent.create({ data: { taskId: this.taskId, seq, kind, status: "running", payload: json(payload) }, select: { id: true } }),
    );
    return row?.id ?? -1;
  }

  async finish(id: number, status: StepStatus, payload: Record<string, unknown> = {}) {
    if (id < 0 || this.gate?.abandoned) return;
    await db.agentEvent.update({ where: { id }, data: { status, payload: json(payload) } });
  }

  async record(kind: EventKind, status: StepStatus, payload: Record<string, unknown> = {}) {
    await this.recordMany([[kind, status, payload]]);
  }

  /** Several finished steps in one round trip; seqs are taken before the write, in order. */
  async recordMany(rows: [EventKind, StepStatus, Record<string, unknown>][]) {
    if (this.gate?.abandoned || rows.length === 0) return;
    await this.withSeqs(rows.length, (first) =>
      db.agentEvent.createMany({ data: rows.map(([kind, status, payload], i) => ({ taskId: this.taskId, seq: first + i, kind, status, payload: json(payload) })) }),
    );
  }
}

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Groq (a 20B model) names places the tenant never wrote — "near Kigali
 * Heights" came back as Kicukiro. A place it reads counts only when the
 * message names it (in English, Kinyarwanda or Arabic).
 */
function groundGroqPlaces(set: Partial<Requirements>, text: string): Partial<Requirements> {
  const said = plain(text);
  const out = { ...set };
  if (out.neighbourhood && !said.includes(plain(out.neighbourhood))) delete out.neighbourhood;
  if (out.district) {
    const d = DISTRICTS.find((x) => x.code === out.district);
    if (!d || !(said.includes(plain(d.code)) || text.includes(d.nameAr))) delete out.district;
  }
  return out;
}

/**
 * Fields the reader set from memory rather than from the message: equal to a
 * remembered value, and nothing in the message itself (the rules found none).
 */
function fromMemory(reading: Reading | null, memory: AgentMemory, rules: Partial<Requirements>): string[] {
  if (!reading) return [];
  return Object.entries(reading.set)
    .filter(([k, v]) => {
      const pref = memory.prefs[k as keyof AgentMemory["prefs"]];
      return pref && JSON.stringify(pref.value) === JSON.stringify(v) && rules[k as keyof Requirements] == null;
    })
    .map(([k]) => k);
}

/** What this turn teaches the profile's memory — read, merged and written in one transaction. */
async function remember(profileId: string | null, turn: Parameters<typeof rememberTurn>[1]): Promise<void> {
  if (!profileId) return;
  await db
    .$transaction(async (tx) => {
      const row = await tx.agentProfile.findUnique({ where: { id: profileId }, select: { memory: true } });
      if (!row) return;
      const before = coerceMemory(row.memory);
      const after = rememberTurn(before, turn);
      if (!memoryChanged(before, after)) return;
      await tx.agentProfile.update({
        where: { id: profileId },
        data: { memory: json(after), ...(turn.shown.length ? { lastSearchAt: turn.now } : {}) },
      });
    })
    .catch((err) => console.warn(`[agent] memory not saved: ${(err as Error).message}`));
}

/** The agent's reply and the task's new state in one write. */
async function reply(taskId: string, messages: AgentMessage[], msg: AgentMessage, data: Prisma.AgentTaskUpdateInput = {}) {
  await db.agentTask.update({ where: { id: taskId }, data: { ...data, messages: json([...messages, msg]) } });
}

/** Append one agent message without reading the task first — the deadline's error, written even if the task never loaded. */
async function appendReply(taskId: string, msg: AgentMessage, status: "FAILED") {
  await db.$executeRaw`UPDATE "AgentTask" SET "messages" = "messages" || ${JSON.stringify([msg])}::jsonb, "status" = ${status}::"AgentTaskStatus", "updatedAt" = now() WHERE "id" = ${taskId}`;
}

/**
 * Start a turn now — not after the send's response — and say when its first
 * reply is written. The send action waits on `shown` (a few seconds at most),
 * so a normal turn's cards come back in the send itself; `done` is everything,
 * broker asks included, and is handed to `after()` so the request outlives it.
 */
export function startTurn(taskId: string): { shown: Promise<void>; done: Promise<void> } {
  let show!: () => void;
  const shown = new Promise<void>((resolve) => (show = resolve));
  const done = runTurn(taskId, () => show()).finally(() => show());
  return { shown, done };
}

export async function runTurn(taskId: string, onShown: () => void = () => {}): Promise<void> {
  const gate: Gate = { claimed: false, abandoned: false };
  const deadline = setTimeout(() => {
    if (gate.claimed) return;
    gate.abandoned = true;
    console.warn(`[agent] turn ${taskId} had no reply after ${TURN_DEADLINE_MS} ms; answering with the error`);
    void appendReply(taskId, { role: "agent", kind: "error", at: new Date().toISOString() }, "FAILED")
      .then(() => handOffFailedChat(taskId, "deadline"))
      .catch((err) => console.error("[agent] deadline reply not written", err))
      .finally(onShown);
  }, TURN_DEADLINE_MS);
  try {
    await turn(taskId, gate, onShown);
  } catch (err) {
    // A throw before the turn wrote anything (its first read, say, on a Neon blip) would leave the task
    // RUNNING until the 90 s recovery: answer with the error now, as the deadline would (2026-11-06).
    console.error(`[agent] turn ${taskId} threw before its reply`, err);
    if (!gate.claimed && !gate.abandoned) {
      gate.abandoned = true;
      await appendReply(taskId, { role: "agent", kind: "error", at: new Date().toISOString() }, "FAILED")
        .then(() => handOffFailedChat(taskId, "threw"))
        .catch((e) => console.error("[agent] error reply not written", e))
        .finally(onShown);
    }
  } finally {
    clearTimeout(deadline);
  }
}

async function turn(taskId: string, gate: Gate, onShown: () => void): Promise<void> {
  const task = await db.agentTask.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      locale: true,
      messages: true,
      requirements: true,
      shortlist: true,
      profileId: true,
      profile: { select: { memory: true } },
      events: { select: { seq: true }, orderBy: { seq: "desc" }, take: 1 },
    },
  });
  if (!task) return;
  const messages = (task.messages as unknown as AgentMessage[]) ?? [];
  // An agency chat (agency.ts) reads that broker's own homes only.
  const agency = await agencyScope(messages);
  const only = agency ? { onlyIds: [...agency.ids] } : {};
  const trace = new Trace(task.id, task.events[0]?.seq ?? 0, gate);
  const lang = task.locale as Locale;
  const now = () => new Date().toISOString();
  // The server's own clock for this turn (ms from its start), read by `pnpm agent:latency`.
  const t0 = Date.now();
  const ms: Record<string, number> = {};
  const mark = (step: string) => (ms[step] = Date.now() - t0);
  /** The turn's first reply — unless the deadline has already answered. True when written. */
  const firstReply = async (msg: AgentMessage, data: Prisma.AgentTaskUpdateInput = {}): Promise<boolean> => {
    if (gate.abandoned) return false;
    gate.claimed = true;
    try {
      await reply(task.id, messages, msg, data);
    } catch (err) {
      // Not written after all: the deadline (or the catch below) still answers.
      gate.claimed = false;
      throw err;
    }
    onShown();
    return true;
  };

  try {
    // 1. Understand the request.
    const userMessages = messages.filter((m): m is Extract<AgentMessage, { role: "user" }> => m.role === "user");
    const userTexts = userMessages.map((m) => m.text);
    const latest = userTexts[userTexts.length - 1] ?? "";
    const lastUser = userMessages.at(-1);
    const picked = coerceRequirements(lastUser?.filters);
    const base = mergeRequirements(EMPTY_REQUIREMENTS, coerceRequirements(task.requirements));
    const parsed = parseRequirements(latest);
    const adjust = parseAdjustments(latest, base);
    // A tap (picks, an answer card, a refine chip) sets exact fields, so the
    // model has nothing to add and its 0.3–3.5 s is skipped.
    const tapped = Object.keys(picked).length > 0 || (lastUser?.clear?.length ?? 0) > 0;
    const memory = coerceMemory(task.profile?.memory);
    const shown = (task.shortlist as unknown as ShortlistItem[] | null) ?? [];

    // "Today on Mkan" (2026-11-15): the homes @mkan.rw posted today, as the usual cards. Read before any model
    // call, first message or under the homes alike — the ask is the whole message, so it is a rules read, and
    // WhatsApp's digit picks work on these cards like on any shortlist.
    if (!tapped && !lastUser?.pin && asksForToday(latest)) {
      const [cards, dict] = await Promise.all([todayCards(lang).catch(() => null), getDictionary(lang).catch(() => null)]);
      const t = dict?.agent?.today as Record<string, string> | undefined;
      await trace.recordMany([
        ["requirements_extracted", "done", { requirements: base, reader: "rules", intent: "today" }],
        ...(cards ? [["ranked", "done", { top: cards.items.length }] as [EventKind, StepStatus, Record<string, unknown>]] : []),
      ]);
      if (!cards) {
        await firstReply(
          { role: "agent", kind: "answer", topic: "other", text: t?.none ?? "Nothing has been posted in the last few days. New homes go up every day: tell me the area, the size and your budget, and I'll search.", at: now() },
          { status: restingStatus(shown) },
        );
        return;
      }
      const n = cards.items.length;
      const line = cards.isToday
        ? n === 1 ? t?.postedOne ?? "Posted today on Mkan's TikTok: 1 home" : fill(t?.posted ?? "Posted today on Mkan's TikTok: {count} homes", { count: n })
        : n === 1 ? t?.postedEarlierOne ?? "Nothing posted yet today. The latest on Mkan's TikTok: 1 home" : fill(t?.postedEarlier ?? "Nothing posted yet today. The latest on Mkan's TikTok: {count} homes", { count: n });
      await firstReply(
        { role: "agent", kind: "shortlist", count: n, text: line, today: { day: cards.day, ...(cards.isToday ? {} : { earlier: true }) }, at: now() },
        { shortlist: json(cards.items), status: "DONE" },
      );
      await trace.record("shortlist_ready", "done", { count: n, ms }).catch(() => {});
      return;
    }

    // Under the homes on /find, a message that moves nothing about the search gets one line, not the
    // same homes again (2026-11-03; WhatsApp answers these before a turn starts, whatsapp-chat.ts). The
    // rules settle what they are sure of, with no model call; one they cannot place goes to Claude when
    // it can read (it may be a question), else to a person on WhatsApp.
    const followUp = !lastUser?.wa && !tapped && !lastUser?.pin && shown.length > 0 && underHomes(messages) ? followUpKind(latest) : "search";
    if (followUp !== "search" && (followUp !== "person" || !(await canSpend().catch(() => false)))) {
      await trace.record("requirements_extracted", "done", { requirements: base, reader: "rules", intent: followUp });
      // "2" or "is it still available?" under one home: that home's check goes to WhatsApp with it.
      const listingId = followUp === "check" ? checkTarget(latest, shown) : undefined;
      await firstReply({ role: "agent", kind: "followUp", say: followUp, ...(listingId ? { listingId } : {}), at: now() }, { status: restingStatus(shown) });
      return;
    }

    // The step's "running" row and the model call overlap: neither waits on the other.
    const [understandId, reading] = await Promise.all([
      trace.start("requirements_extracted"),
      tapped
        ? null
        : readRequirements({ latest, current: base, history: messages.slice(0, -1), shown, memory, newChat: userMessages.length === 1 }),
    ]);
    mark("read");
    // Who wins a field: taps (picks, refine chips) are exact and beat everything.
    // Claude's reading is trusted whole — the rules only fill what it left
    // alone, and its own "cheaper" / "anywhere" replace the rules' phrases. With
    // Groq (a 20B model that misreads "400k") the rules win every field they
    // found, as before. With no model, the rules read alone.
    const rules = coerceRequirements(parsed);
    const byClaude = reading?.by === "claude";
    const llmSet = reading?.by === "groq" ? groundGroqPlaces(reading.set, latest) : reading?.set ?? {};
    const filled: Partial<Requirements> = byClaude
      ? Object.fromEntries(
          Object.entries(rules).filter(
            ([k]) => RULES_FILL_BESIDE_CLAUDE.includes(k as keyof Requirements) && !(k in llmSet) && !reading.clear.includes(k as never),
          ),
        )
      : { ...rules, ...adjust.set };
    // A price complaint asks for cheaper whoever reads it (2026-11-05): Claude can take "It's a lot of
    // money" for talk, and the same homes came back. The rules' cheaper comes from the current budget,
    // never from a figure in the message, so it stands beside Claude when Claude left the price alone.
    const complaint: Partial<Requirements> =
      byClaude && adjust.set.cheap && llmSet.maxPrice == null && llmSet.cheap == null && !reading.clear.includes("maxPrice" as never)
        ? { ...(adjust.set.maxPrice != null ? { maxPrice: adjust.set.maxPrice } : {}), cheap: true }
        : {};
    const stated: Partial<Requirements> = byClaude ? { ...filled, ...llmSet, ...complaint, ...picked } : { ...filled, ...picked };
    let requirements: Requirements = mergeRequirements(byClaude ? base : mergeRequirements(base, llmSet), stated);
    const clears = [...(reading?.clear ?? []), ...(byClaude ? [] : adjust.clear)].filter((k) => stated[k] == null);
    requirements = clearFields(requirements, [...clears, ...(lastUser?.clear ?? [])]);
    requirements = inferStay(reconcile(base, requirements, stated));
    const remembered = fromMemory(reading, memory, rules);
    // Homes the tenant passed on never come back — remembered ones, and the one this message rejects.
    const rejected = reading?.notLike ? shown[Number(reading.notLike.slice(1)) - 1]?.id : undefined;
    const excludeIds = [...new Set([...memory.dismissed, ...(rejected ? [rejected] : [])])];
    // No stay type yet: search monthly rent (every home, nightly ones priced by
    // the month) and ask months-or-nights under the cards instead of before them.
    const assumed = !requirements.stay;
    const query: Requirements = assumed ? { ...requirements, stay: "long" } : requirements;
    // memory_used takes its seq now, before the search step starts, so the trace reads in order.
    const understood = Promise.all([
      trace.finish(understandId, "done", {
        requirements,
        reader: tapped ? "taps" : reading?.by ?? "rules",
        ...(reading?.intent && reading.intent !== "search" ? { intent: reading.intent } : {}),
        ...(reading?.unplaced ? { unplaced: reading.unplaced } : {}),
        ...(reading?.like ? { like: reading.like } : {}),
        ...(reading?.notLike ? { notLike: reading.notLike } : {}),
      }),
      remembered.length ? trace.record("memory_used", "done", { fields: remembered }) : null,
    ]);
    // Memory keeps only what a trusted reader found: Claude's reading, the rules, or a tap —
    // never a field the 20B fallback model alone proposed.
    const trusted = new Set<string>(byClaude ? Object.keys(requirements) : [...Object.keys(rules), ...Object.keys(adjust.set), ...Object.keys(picked)]);
    const learn = (shownIds: number[]) =>
      remember(task.profileId, {
        requirements: Object.fromEntries(Object.entries(requirements).filter(([k]) => trusted.has(k))) as Partial<Record<PrefField, unknown>>,
        stayGuessed: !requirements.stay,
        tapped,
        remember: reading?.remember ?? [],
        forget: reading?.forget ?? [],
        shown: shownIds,
        now: new Date(),
      });

    // A question about renting, or a greeting, that changes nothing: answer it, no search.
    const asksOnly = byClaude && reading.intent !== "search" && Object.keys(reading.set).length === 0 && reading.clear.length === 0 && !tapped && !complaint.cheap;
    if (asksOnly) {
      const writeLang = (reading.lang ?? lang) as WriterFacts["lang"];
      const samples: RwSample[] = [];
      const text =
        reading.intent === "question" && reading.question && (await canWrite(writeLang))
          ? await writeAnswer(reading.question, writeLang, undefined, undefined, (x) => samples.push(x))
          : null;
      await Promise.all([understood, learn([]), text ? trace.record("reply_written", "done", { answer: true }) : null, noteRwSamples(task.id, samples)]);
      await firstReply(
        { role: "agent", kind: "answer", topic: reading.intent === "question" ? "question" : "other", ...(text ? { text } : {}), at: now() },
        { status: restingStatus(shown) },
      );
      return;
    }

    // Monthly rentals only (2026-10-24): no nightly home is offered, so a few nights get one honest
    // line and a one-tap "show monthly homes" — no search, no demand, no broker asked.
    if (requirements.stay === "short") {
      await understood;
      await firstReply({ role: "agent", kind: "monthlyOnly", at: now() }, { status: restingStatus(shown), requirements: json(requirements) });
      return;
    }

    // A vague first message ("I need a house"): ask what is missing in one card before searching.
    const clarify = clarifyFields(requirements, { first: userMessages.length === 1, tapped });
    if (clarify) {
      await Promise.all([
        understood,
        learn([]),
        trace.record("asked", "waiting_person", { fields: clarify.join(", ") }),
      ]);
      await firstReply({ role: "agent", kind: "clarify", fields: clarify, at: now() }, { status: restingStatus(shown), requirements: json(requirements) });
      return;
    }

    // WhatsApp only (2026-11-21): the chat is not a search box.
    if (lastUser?.wa && !lastUser.pin && !tapped) {
      // Restating the brief under homes already sent ("1 bedroom, 150k, Remera" again) moves nothing: one line,
      // never the same list again (…077 got the same six homes seven times).
      if (shown.length > 0 && !asksForMore(latest) && sameBrief(base, requirements)) {
        await Promise.all([understood, learn([])]);
        await firstReply({ role: "agent", kind: "shortlist", count: shown.length, same: true, at: now() }, { status: restingStatus(shown), requirements: json(requirements) });
        return;
      }
      // No budget yet and no homes sent: ask for it once, before any list. "Looking for one bedroom" got the
      // 500k flats first, and "400k-500k" came after two lists of 800k villas (…114, …715). Not asked twice.
      const statesBrief = (["bedrooms", "district", "neighbourhood", "homeType", "furnished", "area", "near", "purpose"] as const).some((k) => requirements[k] != null);
      if (shown.length === 0 && statesBrief && !requirements.maxPrice && !requirements.cheap && !askedBudget(messages) && !asksToCheck(latest)) {
        await Promise.all([understood, learn([]), trace.record("asked", "waiting_person", { fields: "maxPrice" })]);
        await firstReply({ role: "agent", kind: "ask", field: "maxPrice", at: now() }, { status: restingStatus(shown), requirements: json(requirements) });
        return;
      }
    }

    // 2. Search mkan — the bookkeeping writes ride alongside the query.
    const [searchId, { candidates }] = await Promise.all([
      trace.start("search_done"),
      searchKigali(query, { excludeIds, ...only }),
      understood,
      db.agentTask.update({ where: { id: task.id }, data: { requirements: json(requirements) } }),
    ]);
    mark("search");

    // 3–4. Group duplicate ads, apply the hard filters, rank.
    let result = rankCandidates(candidates, query, undefined, undefined, lastUser?.pin);
    await Promise.all([
      trace.finish(searchId, "done", { candidates: candidates.length }),
      trace.recordMany([
        ["dedup_grouped", "done", { removed: result.duplicatesRemoved }],
        ["filtered", "done", { matching: result.matching }],
      ]),
    ]);

    // Nothing fits every detail: widen one detail at a time until homes appear,
    // and say which ones. The tenant's own requirements stay as they said them.
    let relaxed: Relaxed[] = [];
    if (result.ranked.length === 0) {
      // One wide load serves every attempt: the widest ladder step is a superset
      // of all the others, and rankCandidates re-applies each attempt's hard
      // filters in memory. This used to be one query per attempt — up to 13
      // searches (plus 13 broker-answer reads) on a single zero-match turn.
      // Only a pool that hit its cap can be missing rows; then the old way runs.
      const attempts = relaxations(query);
      const widest = attempts.reduce((w, a) => (a.steps.length > w.steps.length ? a : w), attempts[0]!);
      const [relaxId, tried] = await Promise.all([
        trace.start("relaxed"),
        attempts.length === 0
          ? Promise.resolve([])
          : searchKigali(widest.requirements, { take: WIDE_POOL, excludeIds, ...only }).then(async (pool) =>
              pool.truncated
                ? Promise.all(
                    attempts.map(async (attempt) => {
                      const found = await searchKigali(attempt.requirements, { excludeIds, ...only });
                      return { attempt, ranked: rankCandidates(found.candidates, attempt.requirements) };
                    }),
                  )
                : attempts.map((attempt) => ({ attempt, ranked: rankCandidates(pool.candidates, attempt.requirements) })),
            ),
      ]);
      const best = tried
        .filter((t) => t.ranked.ranked.length > 0)
        .sort((x, y) => x.attempt.steps.length - y.attempt.steps.length)[0];
      if (best) {
        result = best.ranked;
        relaxed = best.attempt.steps;
      }
      await trace.finish(relaxId, relaxed.length ? "done" : "failed", { count: relaxed.length, keys: relaxed.map((s) => s.key), matching: result.matching });
    }
    mark("rank");
    if (result.ranked.length === 0) {
      // Nothing on Mkan fits: keep the demand (new homes are matched against it daily). Brokers are
      // asked around only when a WhatsApp tenant says yes to it (demand.ts askAround).
      await Promise.all([trace.record("ranked", "done", { top: 0 }), learn([])]);
      if (gate.abandoned) return;
      const demand = await openDemand(task.id, task.profileId, query, lang).catch((err) => {
        console.warn(`[agent] demand not opened: ${(err as Error).message}`);
        return null;
      });
      trace.resync(await lastSeq(task.id));
      await firstReply(
        {
          role: "agent",
          kind: "none",
          stay: query.stay ?? undefined,
          ...(demand ? { demand: true, asked: demand.asked } : {}),
          ...(lastUser?.pin ? { pin: { id: lastUser.pin, found: false } } : {}),
          at: now(),
        },
        { shortlist: json([]), status: "DONE" },
      );
      return;
    }

    // 5. The cards go up now. No broker is asked here: a tenant picks a home first (availability.ts).
    const [ranked] = await Promise.all([toShortlist(result.ranked, lang, query.near?.name), trace.record("ranked", "done", { top: result.ranked.length })]);
    // A ref ("K5808" from a TikTok post) leads with its home when it still fits; gone, it is said plainly.
    const pin = lastUser?.pin;
    const pinned = pin ? ranked.find((s) => s.id === pin) : undefined;
    const cards = pinned ? [pinned, ...ranked.filter((s) => s.id !== pin)] : ranked;
    // The very homes the last shortlist showed, in the same order: this message moved nothing. WhatsApp
    // tells the tenant so in one line rather than sending the same six again (10-26..11-01: "How are
    // you", "?" and "Can we meet now" each re-sent them); /find says it under the homes already up.
    const same = !pin && shown.length > 0 && shown.length === cards.length && shown.every((s, i) => s.id === cards[i]?.id);
    // The same homes keep what the tenant already saw on them: Claude's line, a broker already asked
    // (a new search reads only "confirmed" or "unconfirmed"). Nothing is written again.
    let shortlist = same
      ? cards.map((s, i) => {
          const was = shown[i]!;
          return { ...s, ...(was.why ? { why: was.why } : {}), ...(s.availability === "unconfirmed" && was.availability !== "confirmed" ? { availability: was.availability } : {}) };
        })
      : cards;
    const unconfirmed = shortlist.filter((s) => s.availability === "unconfirmed").length;
    // Claude writes the words when it can (language allowed, credits left); the cards never wait for it.
    const writeLang = (reading?.lang ?? lang) as WriterFacts["lang"];
    // On WhatsApp a coded home's reply drops the written text (whatsapp-format.ts), so nothing is written
    // for it; any other WhatsApp shortlist gets the reply sentence only — the homes list is WhatsApp's own.
    const onWhatsApp = !!lastUser?.wa;
    const willWrite = !same && !(onWhatsApp && pin) && (await canWrite(writeLang));
    // The budget, when the search ran without one; picking it also settles the stay as months.
    const refine = !requirements.maxPrice && !requirements.cheap ? ("maxPrice" as const) : undefined;
    const answer: Extract<AgentMessage, { kind: "shortlist" }> = {
      role: "agent",
      kind: "shortlist",
      count: shortlist.length,
      ...(relaxed.length ? { relaxed } : {}),
      ...(refine ? { refine } : {}),
      ...(willWrite ? { pendingText: true } : {}),
      ...(pin ? { pin: { id: pin, found: !!pinned } } : {}),
      ...(same ? { same: true } : {}),
      at: now(),
    };
    const [, shownCards] = await Promise.all([
      unconfirmed > 0 ? trace.record("needs_confirmation", "uncertain", { count: unconfirmed }) : null,
      firstReply(answer, { shortlist: json(shortlist) }),
      learn(shortlist.map((s) => s.id)),
    ]);
    mark("cards");
    // Past the deadline the tenant already has the error: no broker is asked, nothing more is written.
    if (!shownCards) return;
    const confirmedIds = willWrite ? (await brokerVerdicts(shortlist.map((s) => s.id))).fresh : undefined;
    const writing = willWrite
      ? writeReply(writerFacts({ lang: writeLang, requirements, relaxed, shortlist, refine, unplaced: reading?.unplaced, confirmedIds }), undefined, undefined, { replyOnly: onWhatsApp }).catch(() => null)
      : Promise.resolve(null);
    // Brokers hear about a home only after the tenant picks it (2026-11-01): every monthly
    // search used to ask the broker of each home it showed, test searches included.
    const asked = new Set<number>();
    // ...and "Check K1234 for me", sent from the tenant's own WhatsApp (/find's card prefills it), is
    // that pick: the broker is asked now, and the answer reaches this chat's phone (2026-11-05). Before,
    // the tenant got the home with "reply 1 to check" and had to answer once more.
    const check =
      lastUser?.wa && pinned?.lead && pinned.availability === "unconfirmed" && asksToCheck(latest)
        ? await import("./availability")
            .then(({ askBroker }) => askBroker(task.id, pinned, requirements, lang))
            .catch((err) => {
              console.warn(`[agent] pinned check: ${(err as Error).message}`);
              return null;
            })
        : null;
    // "slow": asked, of a broker silent on it before; "unreachable": nobody the line may ask — said so, never
    // "a person is checking" (2026-11-14). "handed" stays for paused sends and the team's own numbers.
    const checked = check ? (check.asked ? (check.slow ? "slow" : "asked") : check.why === "handed" ? "handed" : check.why === "unreachable" || check.why === "none" ? "unreachable" : undefined) : undefined;
    if (check?.asked) {
      asked.add(pinned!.id);
      // Marked asked at once, not after the writer: the WhatsApp reply formatted at 16 s, and a "1" sent
      // meanwhile, must see it asked — never "reply 1 to check" for a broker already asked (2026-11-06).
      shortlist = shortlist.map((s) => (s.id === pinned!.id ? { ...s, availability: "asked" as const } : s));
      await db.agentTask.update({ where: { id: task.id }, data: { shortlist: json(shortlist) } }).catch(() => {});
    }
    // Only widened homes fit: keep the real need as demand, matched against new homes daily.
    const demand = relaxed.length && !assumed
      ? await openDemand(task.id, task.profileId, requirements, lang).catch((err) => {
          console.warn(`[agent] demand not opened: ${(err as Error).message}`);
          return null;
        })
      : null;
    const written = await writing;
    // Kinyarwanda pieces, passed or not, wait for a native speaker's read (writer.ts noteRwSamples).
    void noteRwSamples(task.id, written?.samples);
    trace.resync(await lastSeq(task.id));
    // A broker's answer that landed while this turn ran (applyAnswer writes running chats too) is kept,
    // not overwritten by the shortlist this turn read at its start (2026-11-06).
    const onDisk = await db.agentTask.findUnique({ where: { id: task.id }, select: { shortlist: true } }).catch(() => null);
    const landed = new Map(((onDisk?.shortlist as unknown as ShortlistItem[] | null) ?? []).filter((s) => s.availability === "confirmed" || s.availability === "rented").map((s) => [s.id, s.availability]));
    if (landed.size) shortlist = shortlist.map((s) => (landed.has(s.id) ? { ...s, availability: landed.get(s.id)! } : s));
    if (asked.size > 0) {
      shortlist = shortlist.map((s) => (asked.has(s.id) ? { ...s, availability: "asked" as const } : s));
    }
    if (written?.why.size) shortlist = shortlist.map((s, i) => (written.why.has(`h${i + 1}`) ? { ...s, why: written.why.get(`h${i + 1}`) } : s));
    // The reply message, finished: the written text (when it passed the guard) replaces the pending mark.
    const finalAnswer: AgentMessage = {
      ...answer,
      pendingText: undefined,
      ...(written?.reply ? { text: written.reply } : {}),
      ...(demand ? { demand: true, asked: demand.asked } : {}),
      ...(checked ? { checked } : {}),
    };

    await trace.recordMany([
      ...(written?.reply || written?.why.size ? [["reply_written", "done", { lines: written.why.size }] as [EventKind, StepStatus, Record<string, unknown>]] : []),
      ["shortlist_ready", "done", { count: shortlist.length, ms }],
    ]);
    await db.agentTask.update({
      where: { id: task.id },
      data: {
        ...(asked.size > 0 || written?.why.size || landed.size ? { shortlist: json(shortlist) } : {}),
        ...(willWrite || demand || checked ? { messages: json([...messages, finalAnswer]) } : {}),
        // A broker asked about one of the same homes is still being waited on.
        status: asked.size > 0 || shortlist.some((s) => s.availability === "asked") ? "WAITING" : "DONE",
      },
    });
  } catch (err) {
    console.error("[agent] turn failed", err);
    if (gate.abandoned) return;
    await trace.record("failed", "failed", {}).catch(() => {});
    if (gate.claimed) {
      // The reply is up; a later step (the writer, a broker ask) failed. Keep what the tenant sees — and a
      // home a broker is asked about keeps the chat waiting for the answer.
      const onDisk = await db.agentTask.findUnique({ where: { id: task.id }, select: { shortlist: true } }).catch(() => null);
      await db.agentTask.update({ where: { id: task.id }, data: { status: restingStatus(onDisk?.shortlist) } }).catch(() => {});
    } else {
      const wrote = await firstReply({ role: "agent", kind: "error", at: now() }, { status: "FAILED" }).catch(() => false);
      if (wrote) await handOffFailedChat(task.id, "turn-failed");
    }
  }
}
