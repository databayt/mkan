import "server-only";

/**
 * The free matchmaker (databayt/mkan#152): tenant asks for the broker → the broker is asked once → a yes gives each the
 * other's number → one 👍 / 👎 the day after. State lives in WaState: `connect-ask:<broker digits>` (who waits),
 * `connected:<task>:<listing>` (done, with each side's thumb), `connect-check:<digits>` (a check-in waiting for its thumb).
 * Only in free mode; nothing here asks for money or terms.
 */
import { db } from "@/lib/db";
import { scrubTitle } from "@/lib/redact";
import { inSendWindow, phoneKey } from "../../../scripts/wa/outbox-pure";
import { appendTaskEvent, applyAnswer } from "./broker";
import { gateForTask } from "./broker-sends";
import { needLines, tenantStatedBudget } from "./broker-message";
import { parseBrokerReply } from "./broker-reply";
import { checkInBroker, checkInTenant, checkInThanks, connectAskMessage, connectedBrokerMessage, connectedTenantMessage, connectExplainMessage, connectGoneText, connectNoText, connectPendingText, connectStillText, connectWhichText, feeQuestion, isRealPhone, readFeeAnswer, readThumb } from "./connect-pure";
import { visitFeeSaid } from "./deal";
import { readTermsReply } from "./intro-pure";
import { toLang, type Lang } from "./language";
import { coerceRequirements, EMPTY_REQUIREMENTS, mergeRequirements } from "./requirements";
import { viewingMode } from "./viewing-loop-pure";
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

/**
 * A tenant asked for the broker of this home. The reply for the chat, or null when no broker can be asked (the caller
 * answers as before). Asking again repeats nothing to the broker.
 */
export async function askConnect(v: { taskId: string; listingId: number; tenant: string; lang: Lang; now?: Date }): Promise<string | null> {
  if (viewingMode() !== "free" || !isRealPhone(v.tenant)) return null;
  const now = v.now ?? new Date();
  const home = await db.listing.findUnique({ where: { id: v.listingId }, select: { title: true, lostAt: true } });
  if (!home || home.lostAt) return null;
  const title = scrubTitle(home.title) || `K${v.listingId}`;
  const done = await readState<Connected | null>(doneKey(v.taskId, v.listingId), null);
  if (done) return connectedTenantMessage(v.lang, { title, broker: null, phone: done.broker, feeLine: await visitFeeSaid(v.listingId, v.lang) });
  const broker = await brokerOf(v.listingId);
  if (!broker) return null;
  // The same gate as every ask to a broker: sends on, and never for a team or test number (broker-sends.ts).
  if (!(await gateForTask(v.taskId)).ok) return null;
  // A broker reached on the tenant's own number (a team test) is never asked about themselves.
  if (phoneKey(broker.phone) === phoneKey(v.tenant)) return null;
  const me: Waiting = { taskId: v.taskId, tenant: plus(v.tenant), lang: v.lang, at: now.toISOString() };
  const open = await readState<ConnectAsk | null>(askKey(broker.phone), null);
  const live = open && now.getTime() - Date.parse(open.at) < ASK_TTL_MS ? open : null;
  if (live) {
    if (live.listingId === v.listingId) {
      const known = live.waiting.some((w) => w.tenant === me.tenant);
      if (!known) await writeState(askKey(broker.phone), { ...live, waiting: [...live.waiting, me] });
      return known ? connectStillText(v.lang) : connectPendingText(v.lang, title);
    }
    // One question at a time to a broker: another home of theirs is already being asked about.
    return null;
  }
  const task = await db.agentTask.findUnique({ where: { id: v.taskId }, select: { requirements: true, messages: true } });
  const need = mergeRequirements(EMPTY_REQUIREMENTS, coerceRequirements(task?.requirements));
  const told = { ...need, maxPrice: tenantStatedBudget(task?.messages, need.maxPrice) ? need.maxPrice : null };
  const bl = (broker.preferredLanguage ?? "EN").toUpperCase();
  const needSaid = needLines(told)[bl === "FR" || bl === "RW" ? bl : "EN"] ?? null;
  const body = connectAskMessage({ lang: bl, title, need: needSaid });
  await writeState(askKey(broker.phone), { listingId: v.listingId, brokerId: broker.id, title, waiting: [me], at: now.toISOString(), need: needSaid, lang: bl } satisfies ConnectAsk);
  // In a conversation with us today it is the next line of it; else it is an ask like any other and waits its turn (one a day).
  const talking = !!broker.lastReplyAt && now.getTime() - broker.lastReplyAt.getTime() < 12 * HOUR;
  await sendMessages([{ kind: "BROKER_REQUEST", to: broker.phone, body, label: `${talking ? "auto-" : ""}connect-ask:${v.listingId}`, brokerId: broker.id, listingId: v.listingId }], `Connect with a tenant? → broker (K${v.listingId})`);
  await appendTaskEvent(v.taskId, "availability_asked", "waiting_person", { listingId: v.listingId, connect: true }).catch(() => {});
  return connectPendingText(v.lang, title);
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
