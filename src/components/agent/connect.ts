import "server-only";

/**
 * The free matchmaker (databayt/mkan#152, #175). Since 2026-12-21: a tenant likes a home → each gets the other's number at once
 * → one 👍 / 👎 the day after. State lives in WaState: `connected:<task>:<listing>` (done, with each side's thumb),
 * `connect-check:<digits>` (a check-in waiting for its thumb), `relay:<broker digits>` (words passed on, waiting for the
 * broker's). `connect-ask:<broker digits>` is only the questions still open from before. Nothing here asks for money or terms.
 */
import { db } from "@/lib/db";
import { scrubTitle } from "@/lib/redact";
import { inSendWindow, phoneKey } from "../../../scripts/wa/outbox-pure";
import { appendTaskEvent, applyAnswer, brokerVerdicts, markIntroduced, wasIntroduced } from "./broker";
import { gateForTask } from "./broker-sends";
import { greetName, needLines, tenantStatedBudget } from "./broker-message";
import { parseBrokerReply } from "./broker-reply";
import { checkInBroker, checkInTenant, checkInThanks, connectedBrokerMessage, connectedTenantMessage, connectExplainMessage, connectGoneText, connectNoText, connectWhichText, exchangedBrokerMessage, exchangedFreeText, exchangedTenantMessage, exchangeLimitText, EXCHANGES_PER_DAY, feeQuestion, isRealPhone, readFeeAnswer, readThumb, relayBrokerMessage, relayTenantMessage } from "./connect-pure";
import { visitFeeSaid } from "./deal";
import { readTermsReply } from "./intro-pure";
import { toLang, type Lang } from "./language";
import { coerceRequirements, EMPTY_REQUIREMENTS, mergeRequirements } from "./requirements";
import { isTtPhone } from "./tiktok-channel-pure";
import { viewingMode } from "./viewing-loop-pure";
import { inLanguage } from "./relay-words";
import { readState, writeState } from "./wa-state";
import { postSlackCard, sendMessages } from "./whatsapp";

const HOUR = 3_600_000;
/** A broker who has not answered by then will not: the tenant is told and offered another home. */
const ASK_TTL_MS = 48 * HOUR;
const CHECK_AFTER_MS = 20 * HOUR;
const CHECK_TTL_MS = 72 * HOUR;

type Waiting = { taskId: string; tenant: string; lang: Lang; at: string };
type ConnectAsk = { listingId: number; brokerId: string; title: string; waiting: Waiting[]; at: string; need?: string | null; lang?: string; explained?: boolean };
type Connected = { at: string; title: string; listingId: number; brokerId: string; broker: string; tenant: string; lang: Lang; checkedAt?: string; tenantThumb?: "up" | "down"; brokerThumb?: "up" | "down" };
type Check = { key: string; side: "tenant" | "broker"; at: string };

const askKey = (phone: string) => `connect-ask:${phoneKey(phone)}`;
const doneKey = (taskId: string, listingId: number) => `connected:${taskId}:${listingId}`;
const checkKey = (phone: string) => `connect-check:${phoneKey(phone)}`;
/** The line's own words back (broker-inbox.ts), which ask nothing. */
const isWordBack = (label: string | null) => /^auto-(?:ack|about|price|greet|answer|photos|resend|connect-fee|connect-thanks|connected)/.test(label ?? "");
/** The broker's half of an exchange; `auto-connected` keeps it out of the one-a-day and rest rules (outbox-pure.ts isNeeded). */
const EXCHANGE_LABEL = "auto-connected:";
const plus = (phone: string) => `+${phoneKey(phone)}`;
const wantKey = (phone: string) => `connect-want:${phoneKey(phone)}`;
const feeKey = (phone: string) => `connect-fee:${phoneKey(phone)}`;
const drop = (key: string) => db.waState.deleteMany({ where: { key } }).catch(() => {});

/** The broker to connect with: the one who said this home is free, else the one who posted it. */
async function brokerOf(listingId: number) {
  const select = { broker: { select: { id: true, name: true, contactName: true, phones: true, whatsapp: true, optOut: true, preferredLanguage: true, lastReplyAt: true } } } as const;
  const yes = await db.brokerRequest.findFirst({ where: { listingId, status: "AVAILABLE", respondedAt: { not: null } }, orderBy: { respondedAt: "desc" }, select: { brokerUserId: true } });
  const link =
    (yes ? await db.listingBroker.findFirst({ where: { listingId, userId: yes.brokerUserId, brokerId: { not: null } }, select }) : null) ??
    (await db.listingBroker.findFirst({ where: { listingId, brokerId: { not: null } }, orderBy: [{ role: "desc" }, { createdAt: "asc" }], select }));
  const b = link?.broker;
  const phone = b?.whatsapp ?? b?.phones[0] ?? null;
  return b && !b.optOut && phone ? { ...b, phone: plus(phone) } : null;
}
const nameOf = (b: { contactName: string | null; name: string }) => (b.contactName?.trim() || b.name).split(/\s+/).slice(0, 2).join(" ");

type Plan = { v: ExchangeInput; now: Date; title: string; broker: NonNullable<Awaited<ReturnType<typeof brokerOf>>>; confirmed: boolean; done: Connected | null };
export interface ExchangeInput {
  taskId: string;
  listingId: number;
  tenant: string;
  lang: Lang;
  now?: Date;
}

/** This tenant's exchanges in the last day (never the same home twice). */
async function exchangedToday(tenant: string, now: Date): Promise<number> {
  const rows = await db.waState.findMany({ where: { key: { startsWith: "connected:" }, updatedAt: { gte: new Date(now.getTime() - 24 * HOUR) } }, select: { value: true }, take: 500 });
  const homes = new Set<number>();
  for (const r of rows) {
    const c = r.value as unknown as Connected | null;
    if (c && phoneKey(c.tenant ?? "") === phoneKey(tenant) && now.getTime() - Date.parse(c.at) < 24 * HOUR) homes.add(c.listingId);
  }
  return homes.size;
}

/**
 * Whether these two can be put in touch now, writing nothing: a real phone, a home still on the market, a broker with a number
 * who never said stop, broker sends on and not a team number. Null = no, and the caller answers as before.
 */
export async function planExchange(v: ExchangeInput): Promise<Plan | "limit" | null> {
  if (viewingMode() !== "free" || isTtPhone(v.tenant) || !isRealPhone(v.tenant)) return null;
  const now = v.now ?? new Date();
  const home = await db.listing.findUnique({ where: { id: v.listingId }, select: { title: true, lostAt: true } });
  if (!home || home.lostAt) return null;
  const verdict = await brokerVerdicts([v.listingId]);
  if (verdict.taken.has(v.listingId)) return null;
  const title = scrubTitle(home.title) || `K${v.listingId}`;
  const broker = await brokerOf(v.listingId);
  if (!broker || !isRealPhone(broker.phone)) return null;
  // The same gate as every message to a broker: sends on, and never for a team or test number (broker-sends.ts).
  if (!(await gateForTask(v.taskId)).ok) return null;
  // A broker reached on the tenant's own number (a team test) is never connected to themselves.
  if (phoneKey(broker.phone) === phoneKey(v.tenant)) return null;
  const done = await readState<Connected | null>(doneKey(v.taskId, v.listingId), null);
  if (!done && (await exchangedToday(v.tenant, now)) >= EXCHANGES_PER_DAY) return "limit";
  return { v, now, title, broker, confirmed: verdict.fresh.has(v.listingId), done };
}

/** Each side gets the other's number: the tenant's text is returned for the chat, the broker's one message is queued. Said again, nothing goes twice. */
export async function commitExchange(plan: Plan): Promise<string> {
  const { v, now, title, broker, confirmed, done } = plan;
  const text = exchangedTenantMessage(v.lang, { title, broker: nameOf(broker), phone: broker.phone, confirmed, feeLine: await visitFeeSaid(v.listingId, v.lang) });
  if (done) return text;
  const task = await db.agentTask.findUnique({ where: { id: v.taskId }, select: { requirements: true, messages: true } });
  const need = mergeRequirements(EMPTY_REQUIREMENTS, coerceRequirements(task?.requirements));
  const told = { ...need, maxPrice: tenantStatedBudget(task?.messages, need.maxPrice) ? need.maxPrice : null };
  const bl = (broker.preferredLanguage ?? "EN").toUpperCase();
  const introduce = !(await wasIntroduced(broker.phone));
  const body = exchangedBrokerMessage({ lang: bl, name: greetName(broker.contactName), title, need: needLines(told)[bl === "FR" || bl === "RW" ? bl : "EN"] || null, tenant: plus(v.tenant), introduce });
  await writeState(doneKey(v.taskId, v.listingId), { at: now.toISOString(), title, listingId: v.listingId, brokerId: broker.id, broker: broker.phone, tenant: plus(v.tenant), lang: v.lang } satisfies Connected);
  await sendMessages([{ kind: "BROKER_REQUEST", to: broker.phone, body, label: `${EXCHANGE_LABEL}${v.listingId}`, brokerId: broker.id, listingId: v.listingId }], `Client's number → broker (K${v.listingId})`);
  if (introduce) await markIntroduced(broker.phone, now);
  await appendTaskEvent(v.taskId, "availability_asked", "done", { listingId: v.listingId, connected: true }).catch(() => {});
  await postSlackCard(`🤝 *Connected* K${v.listingId} (${title}): tenant and broker have each other's number. Free, no terms. A 👍 / 👎 goes to each tomorrow.`).catch(() => {});
  return text;
}

/** Plan and commit in one step. Null when they cannot be connected; the limit is said in words. */
export async function exchangeNumbers(v: ExchangeInput): Promise<string | null> {
  const plan = await planExchange(v);
  return plan === "limit" ? exchangeLimitText(v.lang) : plan ? commitExchange(plan) : null;
}

/** Whether this chat and this home's broker already have each other's number. */
export const isConnected = async (taskId: string, listingId: number): Promise<boolean> => !!(await readState<Connected | null>(doneKey(taskId, listingId), null).catch(() => null));

/** A broker's yes to tenants who already have their number: one line each. */
export async function tellConnectedFree(taskIds: string[], listingId: number): Promise<void> {
  const rows = (await Promise.all(taskIds.map((id) => readState<Connected | null>(doneKey(id, listingId), null)))).filter((c): c is Connected => !!c);
  if (rows.length) await sendMessages(rows.map((c) => ({ kind: "TENANT_ALERT" as const, to: c.tenant, body: exchangedFreeText(toLang(c.lang), c.title), label: "connected-free" })), `Still free → tenant (K${listingId})`);
}

/** The homes this chat was connected on, for the model: it may pass words on for these only. */
export async function connectionsOf(taskId: string): Promise<{ listingId: number; title: string; brokerLang: string }[]> {
  const rows = await db.waState.findMany({ where: { key: { startsWith: `connected:${taskId}:` } }, select: { value: true }, take: 10 });
  return Promise.all(
    rows.map(async (r) => {
      const c = r.value as unknown as Connected;
      const b = await db.broker.findUnique({ where: { id: c.brokerId }, select: { preferredLanguage: true } }).catch(() => null);
      return { listingId: c.listingId, title: c.title, brokerLang: (b?.preferredLanguage ?? "EN").toUpperCase() };
    }),
  );
}

/**
 * The broker's word after the exchange, when that message is the newest thing they got from us or the one they quoted: "taken"
 * takes the home down and tells the tenants who have the number; "still free" is passed on. Null for anything else.
 */
export async function answerExchange(phone: string, text: string, at: Date): Promise<{ outcome: "taken" | "free" | "noted"; listingId: number } | null> {
  const last = await db.outboundMessage.findFirst({
    where: { to: { in: [plus(phone), phoneKey(phone)] }, status: "SENT", kind: { in: ["BROKER_REQUEST", "BROKER_ASK"] }, sentAt: { lte: at, gte: new Date(at.getTime() - 7 * 24 * HOUR) } },
    orderBy: { sentAt: "desc" },
    select: { label: true },
  });
  const listingId = Number(last?.label?.startsWith(EXCHANGE_LABEL) ? last.label.slice(EXCHANGE_LABEL.length) : NaN);
  if (!Number.isInteger(listingId)) return null;
  const r = parseBrokerReply(text);
  // "Yes" to a message that asks nothing is an "okay", not "it's free": only the word itself counts, and a bare yes must not
  // answer an older "is it free?" about another home either.
  if (!r.gone && !(r.yes && FREE_RE.test(text))) return r.yes && text.trim().length <= 20 ? { outcome: "noted", listingId } : null;
  const rows = await db.waState.findMany({ where: { key: { startsWith: "connected:" }, updatedAt: { gte: new Date(at.getTime() - 7 * 24 * HOUR) } }, select: { key: true, value: true }, take: 500 });
  const pairs = rows.map((x) => ({ taskId: x.key.split(":")[1] ?? "", c: x.value as unknown as Connected })).filter((x) => x.c.listingId === listingId && phoneKey(x.c.broker) === phoneKey(phone));
  if (r.gone) {
    const asked = new Set((await db.brokerRequest.findMany({ where: { listingId, taskId: { in: pairs.map((p) => p.taskId) } }, select: { taskId: true } })).map((x) => x.taskId));
    await applyAnswer(listingId, "RENTED", phone, "typed");
    const untold = pairs.filter((p) => !asked.has(p.taskId));
    if (untold.length) await sendMessages(untold.map(({ c }) => ({ kind: "TENANT_ALERT" as const, to: c.tenant, body: connectGoneText(toLang(c.lang), c.title), label: "connect-no" })), `Connected home taken → tenant (K${listingId})`);
    return { outcome: "taken", listingId };
  }
  await db.listing.update({ where: { id: listingId }, data: { lastAvailabilityConfirmedAt: at } }).catch(() => {});
  if (pairs.length) await sendMessages(pairs.map(({ c }) => ({ kind: "TENANT_ALERT" as const, to: c.tenant, body: exchangedFreeText(toLang(c.lang), c.title), label: "connected-free" })), `Still free → tenant (K${listingId})`);
  return { outcome: "free", listingId };
}
const FREE_RE = /\b(?:available|free|vacant|still there|ira(?:cya)?hari|igihari|iracyahari|libre|disponible)\b/i;

// ── passing words on, for two people who share no language ──────────────────────────────────────

type Relay = { taskId: string; tenant: string; lang: Lang; listingId: number; title: string; at: string };
const relayKey = (phone: string) => `relay:${phoneKey(phone)}`;
const RELAY_LABEL = "auto-relay:";
const RELAY_TTL_MS = 48 * HOUR;

/** The tenant's words to a broker they are connected with, already in the broker's language (the driver writes them). */
export async function tellBroker(v: { taskId: string; listingId: number; words: string; now?: Date }): Promise<"sent" | "not-connected" | "busy"> {
  const now = v.now ?? new Date();
  const c = await readState<Connected | null>(doneKey(v.taskId, v.listingId), null);
  if (!c || !(await gateForTask(v.taskId)).ok) return "not-connected";
  const broker = await db.broker.findUnique({ where: { id: c.brokerId }, select: { preferredLanguage: true, optOut: true } });
  if (!broker || broker.optOut) return "not-connected";
  // One tenant at a time per broker: their answer has to find its way back to the right person.
  const open = await readState<Relay | null>(relayKey(c.broker), null);
  if (open && open.taskId !== v.taskId && now.getTime() - Date.parse(open.at) < RELAY_TTL_MS) return "busy";
  await writeState(relayKey(c.broker), { taskId: v.taskId, tenant: c.tenant, lang: c.lang, listingId: c.listingId, title: c.title, at: now.toISOString() } satisfies Relay);
  await sendMessages([{ kind: "BROKER_REQUEST", to: c.broker, body: relayBrokerMessage({ lang: broker.preferredLanguage, title: c.title, words: v.words.trim().slice(0, 300) }), label: `${RELAY_LABEL}${c.listingId}`, brokerId: c.brokerId, listingId: c.listingId }], `Passed on → broker (K${c.listingId})`);
  return "sent";
}

/** The broker's answer to words passed on, back to the tenant in their language. Null when nothing passed on is waiting, or something newer was asked. */
export async function answerRelay(phone: string, text: string, at: Date): Promise<{ listingId: number } | null> {
  const r = await readState<Relay | null>(relayKey(phone), null);
  if (!r || !text.trim() || at.getTime() - Date.parse(r.at) > RELAY_TTL_MS) return null;
  const last = await db.outboundMessage.findFirst({ where: { to: { in: [plus(phone), phoneKey(phone)] }, status: "SENT", sentAt: { lte: at } }, orderBy: { sentAt: "desc" }, select: { label: true } });
  if (last?.label !== `${RELAY_LABEL}${r.listingId}`) return null;
  const words = await inLanguage(text.trim().slice(0, 500), r.lang);
  await sendMessages([{ kind: "TENANT_ALERT", to: r.tenant, body: relayTenantMessage(toLang(r.lang), r.title, words), label: "relay-answer" }], `Broker's answer → tenant (K${r.listingId})`);
  return { listingId: r.listingId };
}

/**
 * The broker's answer to "may we share your numbers?": null when that was not the last thing we asked them, or the words are
 * neither yes nor no (the other readers get them). Taken is taken: the home leaves and the tenant is shown the next.
 */
export async function answerConnect(phone: string, text: string, at: Date, quotedLabel?: string | null): Promise<{ outcome: "connected" | "declined" | "taken" | "explained"; listingId: number; reply: string | null } | null> {
  const ask = await readState<ConnectAsk | null>(askKey(phone), null);
  if (!ask || at.getTime() - Date.parse(ask.at) > ASK_TTL_MS + 24 * HOUR) return null;
  const recent = await db.outboundMessage.findMany({
    where: { to: { in: [plus(phone), phoneKey(phone)] }, status: "SENT", kind: { in: ["BROKER_REQUEST", "BROKER_ASK"] }, sentAt: { lte: at, gte: new Date(Date.parse(ask.at) - HOUR) } },
    orderBy: { sentAt: "desc" },
    take: 10,
    select: { label: true },
  });
  // Our own short answers in between ("Budget?" → a word back) ask nothing: the newest real question is what a yes answers.
  const question = quotedLabel ?? recent.find((m) => !isWordBack(m.label))?.label ?? "";
  if (!question.includes("connect-ask:")) return null;
  const r = parseBrokerReply(text);
  const bareNo = readTermsReply(text) === "no";
  if (r.gone && !bareNo) {
    await drop(askKey(phone));
    // A chat that also checked this home hears "taken" from applyAnswer; the others hear it here, once.
    const asked = new Set((await db.brokerRequest.findMany({ where: { listingId: ask.listingId, taskId: { in: ask.waiting.map((w) => w.taskId) } }, select: { taskId: true } })).map((r) => r.taskId));
    await applyAnswer(ask.listingId, "RENTED", phone, "typed");
    const untold = ask.waiting.filter((w) => !asked.has(w.taskId));
    if (untold.length) await sendMessages(untold.map((w) => ({ kind: "TENANT_ALERT" as const, to: w.tenant, body: connectGoneText(w.lang, ask.title), label: "connect-no" })), `Connect: home taken → tenant (K${ask.listingId})`);
    return { outcome: "taken", listingId: ask.listingId, reply: null };
  }
  const said = readTermsReply(text) ?? (r.yes ? "yes" : null);
  if (!said) {
    // "Budget?", "For how many people?": what the tenant told us, and the same question, once.
    if (!r.question || ask.explained || !ask.need) return null;
    await writeState(askKey(phone), { ...ask, explained: true });
    return { outcome: "explained", listingId: ask.listingId, reply: connectExplainMessage({ lang: ask.lang, need: ask.need }) };
  }
  await drop(askKey(phone));
  if (said === "no") {
    await sendMessages(ask.waiting.map((w) => ({ kind: "TENANT_ALERT" as const, to: w.tenant, body: connectNoText(w.lang, ask.title, false), label: "connect-no" })), `Connect declined → tenant (K${ask.listingId})`);
    return { outcome: "declined", listingId: ask.listingId, reply: null };
  }
  const broker = await db.broker.findUnique({ where: { id: ask.brokerId }, select: { name: true, contactName: true, preferredLanguage: true, visitFee: true } });
  await db.listing.update({ where: { id: ask.listingId }, data: { lastAvailabilityConfirmedAt: at } }).catch(() => {});
  for (const w of ask.waiting) {
    const body = connectedTenantMessage(w.lang, { title: ask.title, broker: broker ? nameOf(broker) : null, phone: plus(phone), feeLine: await visitFeeSaid(ask.listingId, w.lang) });
    await sendMessages([{ kind: "TENANT_ALERT", to: w.tenant, body, label: "connected" }], `Connected → tenant (K${ask.listingId})`);
    await writeState(doneKey(w.taskId, ask.listingId), { at: at.toISOString(), title: ask.title, listingId: ask.listingId, brokerId: ask.brokerId, broker: plus(phone), tenant: w.tenant, lang: w.lang } satisfies Connected);
    await appendTaskEvent(w.taskId, "broker_replied", "done", { listingId: ask.listingId, connected: true }).catch(() => {});
  }
  await postSlackCard(`🤝 *Connected* K${ask.listingId} (${ask.title}): the broker and ${ask.waiting.length} tenant${ask.waiting.length === 1 ? "" : "s"} have each other's number. Free, no terms. A 👍 / 👎 goes to each tomorrow.`).catch(() => {});
  const given = connectedBrokerMessage({ lang: broker?.preferredLanguage, title: ask.title, tenants: ask.waiting.map((w) => w.tenant) });
  // Their visit fee, asked once ever: the key stays (answered or not), so it is never a second question.
  const asksFee = broker != null && broker.visitFee == null && !(await readState<{ at?: string }>(feeKey(phone), {})).at;
  if (asksFee) await writeState(feeKey(phone), { at: at.toISOString(), brokerId: ask.brokerId, open: true });
  return { outcome: "connected", listingId: ask.listingId, reply: asksFee ? `${given}\n\n${feeQuestion(broker?.preferredLanguage)}` : given };
}

/** The broker's answer to "do you ask a visit fee?": kept for every later tenant. Null when it was not asked, or is not the answer. */
export async function answerFee(phone: string, text: string, at: Date): Promise<number | null> {
  const s = await readState<{ at?: string; brokerId?: string; open?: boolean }>(feeKey(phone), {});
  if (!s.open || !s.at || !s.brokerId || at.getTime() - Date.parse(s.at) > CHECK_TTL_MS) return null;
  // Only while it is the last question they got: a later "still free?" owns a bare "no".
  const newer = await db.outboundMessage.count({ where: { to: { in: [plus(phone), phoneKey(phone)] }, kind: { in: ["BROKER_REQUEST", "BROKER_ASK"] }, status: "SENT", sentAt: { gt: new Date(Date.parse(s.at) + 10 * 60_000), lte: at } } });
  if (newer > 0) return null;
  const fee = readFeeAnswer(text);
  if (fee == null) return null;
  await db.broker.update({ where: { id: s.brokerId }, data: { visitFee: fee } });
  await writeState(feeKey(phone), { ...s, open: false });
  return fee;
}

/** Several homes were shown and none picked: ask whose broker, and read the next pick as the answer (an hour). */
export async function askWhichHome(tenant: string, taskId: string, lang: Lang, now = new Date()): Promise<string> {
  await writeState(wantKey(tenant), { taskId, at: now.toISOString() });
  return connectWhichText(lang);
}
export async function takeWhichHome(tenant: string, taskId: string, now = new Date()): Promise<boolean> {
  const w = await readState<{ taskId?: string; at?: string }>(wantKey(tenant), {});
  if (w.taskId !== taskId || !w.at) return false;
  await drop(wantKey(tenant));
  return now.getTime() - Date.parse(w.at) < HOUR;
}

/** 👍 / 👎 to a check-in, from either side. Null when none waits or the words are something else. */
export async function answerCheckIn(phone: string, text: string, lang: Lang, now = new Date()): Promise<{ reply: string; up: boolean } | null> {
  const check = await readState<Check | null>(checkKey(phone), null);
  if (!check || now.getTime() - Date.parse(check.at) > CHECK_TTL_MS) return null;
  // Only the first message after it, and only while it is the last thing we sent: a later "yes" is about a home or a time.
  const last = await db.outboundMessage.findFirst({ where: { to: { in: [plus(phone), phoneKey(phone)] }, status: "SENT", sentAt: { lte: now } }, orderBy: { sentAt: "desc" }, select: { label: true, sentAt: true } });
  if (!last?.label?.includes("connect-check")) return null;
  const thumb = readThumb(text);
  if (!thumb) {
    await drop(checkKey(phone));
    return null;
  }
  const c = await readState<Connected | null>(check.key, null);
  await drop(checkKey(phone));
  if (!c) return null;
  await writeState(check.key, { ...c, [check.side === "tenant" ? "tenantThumb" : "brokerThumb"]: thumb });
  const taskId = check.key.split(":")[1];
  if (taskId) await appendTaskEvent(taskId, "feedback", "done", { kind: thumb === "up" ? "good" : "bad", who: check.side, at: now.toISOString() }).catch(() => {});
  if (thumb === "down") await postSlackCard(`👎 K${c.listingId} (${c.title}): the ${check.side} says they did not get to talk. They were asked what went wrong; read their next message.`).catch(() => {});
  return { reply: checkInThanks(lang, thumb === "up"), up: thumb === "up" };
}

/** The quarter-hour sweep: asks nobody answered are closed with the tenant, and each new pair gets its one check-in. */
export async function connectSweep(now = new Date()): Promise<{ closed: number; checked: number }> {
  if (!inSendWindow(now)) return { closed: 0, checked: 0 };
  let closed = 0;
  let checked = 0;
  for (const row of await db.waState.findMany({ where: { key: { startsWith: "connect-ask:" } }, select: { key: true, value: true }, take: 100 })) {
    const ask = row.value as unknown as ConnectAsk;
    if (!ask?.at || now.getTime() - Date.parse(ask.at) < ASK_TTL_MS) continue;
    await drop(row.key);
    await sendMessages(ask.waiting.map((w) => ({ kind: "TENANT_ALERT" as const, to: w.tenant, body: connectNoText(w.lang, ask.title, true), label: "connect-no" })), `Connect unanswered → tenant (K${ask.listingId})`);
    closed += 1;
  }
  for (const row of await db.waState.findMany({ where: { key: { startsWith: "connected:" }, updatedAt: { gte: new Date(now.getTime() - CHECK_TTL_MS) } }, select: { key: true, value: true }, take: 200 })) {
    const c = row.value as unknown as Connected;
    const age = now.getTime() - Date.parse(c?.at ?? "");
    if (!c || c.checkedAt || !(age >= CHECK_AFTER_MS && age < CHECK_TTL_MS)) continue;
    await writeState(row.key, { ...c, checkedAt: now.toISOString() });
    const broker = await db.broker.findUnique({ where: { id: c.brokerId }, select: { preferredLanguage: true, optOut: true } });
    const at = now.toISOString();
    await writeState(checkKey(c.tenant), { key: row.key, side: "tenant", at } satisfies Check);
    await sendMessages([{ kind: "TENANT_ALERT", to: c.tenant, body: checkInTenant(toLang(c.lang), c.title), label: "connect-check" }], "Did you talk? → tenant");
    if (broker && !broker.optOut) {
      await writeState(checkKey(c.broker), { key: row.key, side: "broker", at } satisfies Check);
      await sendMessages([{ kind: "BROKER_REQUEST", to: c.broker, body: checkInBroker(broker.preferredLanguage, c.title), label: "auto-connect-check", brokerId: c.brokerId, listingId: c.listingId }], "Did you talk? → broker");
    }
    checked += 1;
  }
  return { closed, checked };
}
