import "server-only";

/**
 * A broker's WhatsApp reply to Mkan, turned into what it means. Kigali brokers
 * answer in free text and albums, not through links (Abdout's own chats, Oct
 * 2026), so the outbox (wa-outbox.ts) hands every reply here, read against the
 * last question that number got:
 *
 *   - a no-home ask (BROKER_ASK):
 *     - a home ("Kibagabaga / 2 bedrooms / Price: 300k" + photos) → a lead in
 *       the tenant's chat, same path as the /b/d form;
 *     - "How much?" / "Where?" / "Features&budget" → one answer with the need;
 *     - photos without a price → one "what's the rent, and where?";
 *   - "is this available?" (BROKER_REQUEST):
 *     - "yes" / "taken" anywhere in the reply, or "1" / "2" to an ask that
 *       offered them → the answer, as if tapped, and one short thanks;
 *     - "budget?" / "single or family?" → one answer with the need;
 *     - only a hello → one "is it still available?";
 *   - anything else → the caller posts it to #mkan for a person.
 *
 * Every word back is Mkan's (broker-message.ts) and goes out at most once per
 * ask — none at all while broker sends are off (wa-outbox.ts). "Are you a
 * bot?" is never answered here: a person does.
 */
import { db } from "@/lib/db";
import { askLinkFor } from "./home-path";
import { appendTaskEvent, applyAnswer, brokerAnswers } from "./broker";
import { createBrokerHome, keepOtherHome, type AskForHome } from "./broker-home";
import { aboutMeMessage, availableAckMessage, clarifyMessage, hasNoneMessage, noBudgetYetLine, visitFeeMessage, needLines, needReplyMessage, needSummary, offersReplyMenu, otherHomeKeptMessage, priceNotedMessage, priceQuestionMessage, questionReplyMessage, reAskMessage, reaskAboutMessage, reaskYesMessage, resendMessage, takenAckMessage, takenOtherAckMessage, tenantStatedBudget, timeAckMessage } from "./broker-message";
import { needsClassifier, storedLang, type BrokerRead } from "./broker-read-pure";
import { readBrokerMessage } from "./broker-read";
import { detectLang } from "./language";
import { isOffer, parseBrokerReply, readTakenWithOther, repostAnswer, type BrokerReply, type OtherHome } from "./broker-reply";
import { coerceRequirements, EMPTY_REQUIREMENTS, mergeRequirements } from "./requirements";
import { answerTerms, introBrokerUpdate, introReplyFor } from "./deal-intro";
import { readViewingTime, viewingLabel } from "./deal-pure";
import { answerCheckIn, answerConnect, answerExchange, answerFee, answerRelay } from "./connect";
import { noteAnger } from "./anger";
import { mapLinkIn, withoutMapLink } from "./meet-words-pure";
import { brokerViewingReply, noteMeetingPlace, type ViewingReply } from "./viewing-loop";
import { readState, writeState } from "./wa-state";
import { BRIEF_OFFER_KIND, brokerOfferLine, isBriefLabel, readsAsOffer, type BriefOfferPayload } from "./brief-pure";
import { readLooseOffer } from "./offer-capture-pure";
import { captureOffer, offerReplyText, offerToOpenTenants } from "./offer-capture";
import { sendMessages } from "./whatsapp";

/** An ask is still being answered this long after it went out. */
const ASK_WINDOW_MS = 72 * 3_600_000;
const REQUEST_WINDOW_MS = 48 * 3_600_000;

export type InboxAction =
  /** "May we share your numbers?" answered, or the day-after thumb (connect.ts). */
  | { kind: "connect"; listingId: number | null; outcome: "connected" | "declined" | "taken" | "explained" | "up" | "down" | "fee" | "free" | "noted" | "relayed"; reply: { text: string; outboundId: string } | null }
  /** A home the broker sent (or offered in words): a lead. `reply` is the answer to send them (two viewing times), when there is one. */
  | { kind: "home"; listingId: number; matched: boolean; reply?: { text: string; outboundId: string } | null }
  /** Send `text` now; `outboundId` is its row (already SENT) — mark it FAILED if the send fails. */
  | { kind: "reply"; text: string; why: "question" | "photos-need-price" | "about-me" | "greeting" | "answered" | "clarify"; outboundId: string; /** What Claude read, for the FYI card. */ read?: string }
  /**
   * The broker could not open our link ("The video is not available"): the home is NOT taken. `text` carries
   * Mkan's /k/K… page and re-asks; `photoUrl` is the home's first photo for the caller to send as native media
   * (wa-outbox → sendMedia), when it has one.
   */
  | { kind: "resend"; listingId: number; text: string; photoUrl: string | null; outboundId: string }
  /** `applied` — the answer was news to Mkan; `reply` — the thanks to send, as above. */
  | { kind: "availability"; listingId: number; answer: "AVAILABLE" | "RENTED"; applied: boolean; reply: { text: string; outboundId: string } | null; /** The viewing time they named, kept for the booking. */ time?: Date | null; /** Another home they offered, kept as a lead. */ otherHome?: { listingId: number | null } | null }
  /** The answer to the TikTok repost ask (null: unclear, a person reads it). The Mac records it in the CRM. */
  | { kind: "repost"; answer: "YES" | "NO" | null }
  /** The answer to Mkan's terms before an intro (deal-intro.ts); null: unclear, a person reads it. */
  | { kind: "terms"; answer: "yes" | "no" | null; listingId: number; tenants: number; reply: { text: string; outboundId: string } | null }
  /** The answer to a viewing time, or where to meet (viewing-loop.ts): booked, another time relayed, asked when, taken. */
  | { kind: "viewing"; listingId: number; outcome: ViewingReply["outcome"]; reply: { text: string; outboundId: string } | null }
  /** About an intro: did the tenant sign, and how good a fit (deal-intro.ts introBrokerUpdate). */
  | { kind: "intro"; listingId: number; outcome: string | null; rating: number | null; reply: { text: string; outboundId: string } | null }
  | { kind: "none" };

/** A repost ask is still being answered this long after the phone sent it. */
const REPOST_WINDOW_MS = 7 * 86_400_000;
/** Where the line keeps the phone's repost ask (wa-outbox.ts) and the broker's answer (read by tt:run on the Mac). */
export const repostAskKey = (phone: string) => `repost-ask:${phone.replace(/\D/g, "")}`;
export const repostAnswerKey = (phone: string) => `repost-answer:${phone.replace(/\D/g, "")}`;
export type RepostAnswer = { answer: "YES" | "NO" | null; text: string; at: string };

/** Phones are stored "+250…"; numbers from WhatsApp come as digits. */
const phoneVariants = (phone: string) => [`+${phone.replace(/^\+/, "")}`, phone.replace(/^\+/, "")];

type Ask = { id: string; kind: "BROKER_ASK" | "BROKER_REQUEST" | "TENANT_ALERT"; to: string; sentAt: Date | null; brokerRequestIds: string[]; body?: string };

/** Where the outbox notes which ask a sent WhatsApp message carried (wa-outbox.ts), for a broker's quoted reply. */
export const askMsgKey = (waMessageId: string) => `ask-msg:${waMessageId}`;

/** The ask a broker quoted (WhatsApp's reply-to): that exact question, when it went to this number. */
async function quotedAsk(phone: string, waMessageId: string | null | undefined): Promise<Ask | null> {
  if (!waMessageId) return null;
  const { outboundId } = await readState<{ outboundId?: string }>(askMsgKey(waMessageId), {});
  if (!outboundId) return null;
  const ask = await db.outboundMessage.findUnique({ where: { id: outboundId }, select: { id: true, kind: true, to: true, sentAt: true, brokerRequestIds: true, body: true } });
  return ask && phoneVariants(phone).includes(ask.to) && ask.kind !== "TENANT_ALERT" ? ask : null;
}

/** The last question this number got from Mkan before `at`: a no-home ask, or "is this available?" with its requests. */
async function lastAsk(phone: string, at: Date): Promise<Ask | null> {
  return db.outboundMessage.findFirst({
    where: {
      to: { in: phoneVariants(phone) },
      status: "SENT",
      sentAt: { lte: at, gte: new Date(at.getTime() - ASK_WINDOW_MS) },
      OR: [{ kind: "BROKER_ASK" }, { kind: "BROKER_REQUEST", brokerRequestIds: { isEmpty: false } }],
    },
    orderBy: { sentAt: "desc" },
    select: { id: true, kind: true, to: true, sentAt: true, brokerRequestIds: true, body: true },
  });
}

/**
 * The homes an availability ask covers. "Yes" is about one home: the one still
 * open, or the only one asked about — several open homes need a person to say
 * which one the broker means.
 */
async function askedHomes(requestIds: string[]) {
  const requests = await db.brokerRequest.findMany({ where: { id: { in: requestIds } }, select: { listingId: true, status: true, need: true, taskId: true } });
  const all = [...new Set(requests.map((q) => q.listingId))];
  const open = [...new Set(requests.filter((q) => q.status === "PENDING" || q.status === "NO_REPLY").map((q) => q.listingId))];
  const home = open.length === 1 ? open[0]! : open.length === 0 && all.length === 1 ? all[0]! : null;
  const wanted = mergeRequirements(EMPTY_REQUIREMENTS, coerceRequirements((requests[0]?.need as { requirements?: unknown } | null)?.requirements));
  // The tenant's own words, so a budget they never said is never repeated to a broker (broker-message.ts tenantStatedBudget).
  const taskId = requests.find((q) => q.taskId)?.taskId;
  const task = taskId ? await db.agentTask.findUnique({ where: { id: taskId }, select: { messages: true } }).catch(() => null) : null;
  const stated = tenantStatedBudget(task?.messages, wanted.maxPrice);
  const told = stated ? wanted : { ...wanted, maxPrice: null };
  // An ask with no tenant behind it (tiktok-reask.ts): a yes must not say one is being told.
  const noTenant = requests.length > 0 && requests.every((q) => !q.taskId && (q.need as { reask?: boolean } | null)?.reask === true);
  return { noTenant, home, isNews: open.length === 1, many: all.length > 1, need: needSummary(told), wanted: told, messages: task?.messages ?? [] };
}

/**
 * What a reply to "is this available?" says, with nothing written — the
 * outbox and scripts/wa/replay-answers.ts read it the same way. Null when the
 * number's last question was not an availability ask, or is past answering.
 */
export async function readAvailabilityReply(phone: string, text: string, at: Date, known?: Ask | null) {
  const ask = known === undefined ? await lastAsk(phone, at) : known;
  if (ask?.kind !== "BROKER_REQUEST" || !ask.sentAt || at.getTime() - ask.sentAt.getTime() > REQUEST_WINDOW_MS) return null;
  const homes = await askedHomes(ask.brokerRequestIds);
  // "1" / "2" answer only an ask about one home that offered them (broker-message.ts REPLY_MENU).
  const r = parseBrokerReply(text, { menu: !homes.many && offersReplyMenu(ask.body) });
  // "Taken, but I have another one in Gikondo, 2 bedrooms 200k": parseBrokerReply reads that as an offer and
  // no answer at all, and the line said nothing (…180, 11-2x). The home is taken, and the other is inventory.
  const tw = r.asksIfBot ? { taken: false, other: null } : readTakenWithOther(text);
  const answer: "AVAILABLE" | "RENTED" | null = r.asksIfBot || homes.home == null ? null : r.gone ? "RENTED" : r.yes ? "AVAILABLE" : tw.taken && tw.other ? "RENTED" : null;
  // The same answer already on record (the form, another broker who posted it) is not news: tenants heard it.
  const onRecord = answer && homes.home != null ? (await brokerAnswers([homes.home])).get(homes.home)?.status : undefined;
  // A "taken" after another broker's "available" is news too: the home is gone, and the tenants must hear it.
  const takenAfterYes = answer === "RENTED" && onRecord === "AVAILABLE";
  return { ask, r, answer, other: answer === "RENTED" ? tw.other : null, ...homes, isNews: (homes.isNews && onRecord !== answer) || takenAfterYes };
}

/**
 * A typed answer, kept like a tap on the form: on the ask's own requests (a
 * late one too — an ask that expired unanswered is still asking), then on every
 * task waiting on the home (broker.ts applyAnswer). `phone` is the number the
 * answer came from — the tenant gets it with a yes.
 */
export async function recordTypedAnswer(requestIds: string[], listingId: number, answer: "AVAILABLE" | "RENTED", phone: string) {
  await db.brokerRequest.updateMany({
    // A "taken" also overrides an earlier "available" on the same ask.
    where: { id: { in: requestIds }, listingId, status: { in: answer === "RENTED" ? ["PENDING", "NO_REPLY", "AVAILABLE"] : ["PENDING", "NO_REPLY"] } },
    data: { status: answer, respondedAt: new Date() },
  });
  await applyAnswer(listingId, answer, phone, "typed");
  // The directory's own record of who answers (0 on every broker until 11-01).
  await db.broker.updateMany({
    where: { phones: { hasSome: phoneVariants(phone) } },
    data: { answers: { increment: 1 }, ...(answer === "AVAILABLE" ? { availableAnswers: { increment: 1 } } : {}) },
  });
}

/**
 * A home a broker offered while saying another one is taken: one AgentEvent on each chat that asked about the
 * taken home (`broker_replied`, `offered`), so the tenant's trace and the team's weekly read carry the lead.
 * The broker's own words are kept (≤ 300 chars); a listing is only made once they send photos and a price
 * (broker-home.ts), never from a sentence.
 */
export async function recordOtherHome(requestIds: string[], takenListingId: number, other: OtherHome, phone: string): Promise<void> {
  const rows = await db.brokerRequest.findMany({ where: { id: { in: requestIds } }, select: { taskId: true } });
  const taskIds = [...new Set(rows.map((r) => r.taskId).filter((id): id is string => !!id))];
  await Promise.all(
    taskIds.map((taskId) =>
      appendTaskEvent(taskId, "broker_replied", "done", {
        listingId: takenListingId,
        answer: "rented",
        via: "whatsapp",
        offered: { place: other.place, bedrooms: other.bedrooms, priceMonth: other.price, furnished: other.furnished, text: other.text, broker: `+${phone.replace(/\D/g, "")}` },
      }),
    ),
  );
}

/** The time a broker named beside their yes: one `viewing_proposed` event on each chat that asked (via: broker). */
async function recordBrokerTime(requestIds: string[], listingId: number, at: Date, phone: string): Promise<void> {
  const rows = await db.brokerRequest.findMany({ where: { id: { in: requestIds } }, select: { taskId: true } });
  const taskIds = [...new Set(rows.map((r) => r.taskId).filter((id): id is string => !!id))];
  await Promise.all(taskIds.map((taskId) => appendTaskEvent(taskId, "viewing_proposed", "uncertain", { listingId, at: at.toISOString(), by: "broker", broker: `+${phone.replace(/\D/g, "")}` })));
}

/** Write a word back to the broker — once per ask and label — for the caller to send. Null when it already went. */
async function replyOnce(ask: Ask, label: string, text: string): Promise<{ text: string; outboundId: string } | null> {
  const already = await db.outboundMessage.count({ where: { to: ask.to, label, createdAt: { gte: ask.sentAt ?? new Date(0) } } });
  if (already > 0) return null;
  const { id } = await db.outboundMessage.create({
    data: { kind: "BROKER_REQUEST", to: ask.to, body: text, label, status: "SENT", sentAt: new Date() },
    select: { id: true },
  });
  return { text, outboundId: id };
}

/** A word back to the broker outside an ask (an intro's thanks): written as sent, for the caller to send. */
async function replyTo(phone: string, label: string, text: string, brokerId: string): Promise<{ text: string; outboundId: string }> {
  const { id } = await db.outboundMessage.create({ data: { kind: "BROKER_REQUEST", to: `+${phone.replace(/^\+/, "")}`, body: text, label, status: "SENT", sentAt: new Date(), brokerId }, select: { id: true } });
  return { text, outboundId: id };
}

/** Learn how fast the broker answers: a running blend that favours their usual pace over one slow day. */
async function stampReply(brokerId: string, at: Date) {
  const [broker, last] = await Promise.all([
    db.broker.findUnique({ where: { id: brokerId }, select: { replyMinutes: true } }),
    db.outboundMessage.findFirst({ where: { brokerId, status: "SENT", sentAt: { lte: at, gte: new Date(at.getTime() - 3 * 86_400_000) } }, orderBy: { sentAt: "desc" }, select: { sentAt: true } }),
  ]);
  const minutes = last?.sentAt ? Math.max(0, Math.round((at.getTime() - last.sentAt.getTime()) / 60_000)) : null;
  const blended = minutes == null ? undefined : broker?.replyMinutes == null ? minutes : Math.round((broker.replyMinutes * 2 + minutes) / 3);
  await db.broker.update({ where: { id: brokerId }, data: { lastReplyAt: at, lastSeenAt: at, ...(blended != null ? { replyMinutes: blended } : {}) } });
  // They wrote back: Mkan and this broker are talking.
  await db.broker.updateMany({ where: { id: brokerId, relationship: { in: ["NEW", "INTRODUCED"] } }, data: { relationship: "ACTIVE" } });
}

export async function handleBrokerReply(input: { brokerId: string; phone: string; text: string; photoUrls: string[]; at: Date; quotedId?: string | null }): Promise<InboxAction> {
  // A location or a map link is a place and nothing else: its digits read as a "1 = yes" (2026-12-15). It is noted first, and
  // only the words around it are read as a reply.
  if (mapLinkIn(input.text)) {
    const placed = await noteMeetingPlace(input.brokerId, input.text, input.at).catch(() => null);
    const words = withoutMapLink(input.text);
    if (words) {
      const action = await handleBrokerReply({ ...input, text: words });
      if (action.kind !== "none" || placed == null) return action;
    } else await stampReply(input.brokerId, input.at);
    if (placed == null) return { kind: "none" };
    return { kind: "viewing", listingId: placed, outcome: "place", reply: await replyTo(input.phone, "auto-viewing-place", "Thank you, noted.", input.brokerId) };
  }
  const { brokerId, phone, text, photoUrls, at } = input;
  await stampReply(brokerId, at);
  await learnLanguage(brokerId, text);
  await noteAnger("broker", phone, text, at);
  // A person answers "are you a bot?" (wa-outbox flags it in #mkan); the inbox stays quiet.
  if (parseBrokerReply(text).asksIfBot) return { kind: "none" };
  // The broker answers the ask they quoted (2026-11-06: a reply to Monday's ask used to mark Tuesday's
  // home), else the last question this number got; an older no-home ask never takes the reply.
  const last = (await quotedAsk(phone, input.quotedId)) ?? (await lastAsk(phone, at));
  // The TikTok repost ask from the phone is a question too. When it is the latest one, a
  // "yes" answers it — never an older "is this available?".
  const { at: repostAt } = await readState<{ at: string | null }>(repostAskKey(phone), { at: null });
  const asked = repostAt ? new Date(repostAt) : null;
  if (asked && asked <= at && at.getTime() - asked.getTime() < REPOST_WINDOW_MS && (!last?.sentAt || asked > last.sentAt)) {
    const answer = repostAnswer(text);
    await writeState(repostAnswerKey(phone), { answer, text: text.slice(0, 300), at: at.toISOString() } satisfies RepostAnswer);
    // A plain answer closes the ask; an unclear one leaves it open for the next message.
    if (answer) await writeState(repostAskKey(phone), { at: null });
    return { kind: "repost", answer };
  }
  const newestAsk = last?.kind === "BROKER_REQUEST" && last.brokerRequestIds.length > 0 ? last.sentAt : null;
  // A message of the line's own that they quoted (the terms, a viewing time): it carries no requests.
  const quotedOwn = !!input.quotedId && last?.kind === "BROKER_REQUEST" && last.brokerRequestIds.length === 0;
  // "May we share your numbers?" (connect.ts), when it is the last thing this number was asked; then the day-after 👍 / 👎.
  if (photoUrls.length === 0) {
    const met = await answerConnect(phone, text, at).catch((err) => {
      console.warn(`[agent] connect: ${(err as Error).message}`);
      return null;
    });
    if (met) return { kind: "connect", listingId: met.listingId, outcome: met.outcome, reply: await replyTo(phone, met.outcome === "explained" ? `auto-connect-ask:${met.listingId}` : "auto-connected", met.reply ?? (met.outcome === "taken" ? takenAckMessage(brokerId, await replyLanguage(brokerId, text)) : "Okay, thank you for telling us."), brokerId) };
    // After an exchange (#175): "taken" / "still free" about that home, or the answer to words we passed on.
    const swapped = await answerExchange(phone, text, at).catch(() => null);
    if (swapped) return { kind: "connect", listingId: swapped.listingId, outcome: swapped.outcome, reply: swapped.outcome === "taken" ? await replyTo(phone, "auto-connect-thanks", takenAckMessage(brokerId, await replyLanguage(brokerId, text)), brokerId) : null };
    const passed = await answerRelay(phone, text, at).catch(() => null);
    if (passed) return { kind: "connect", listingId: passed.listingId, outcome: "relayed", reply: null };
    const lang = (await replyLanguage(brokerId, text)).toLowerCase() as "en" | "fr" | "rw";
    const fee = await answerFee(phone, text, at).catch(() => null);
    if (fee != null) return { kind: "connect", listingId: null, outcome: "fee", reply: await replyTo(phone, "auto-connect-fee", lang === "rw" ? "Murakoze, twabyanditse." : lang === "fr" ? "Merci, c'est noté." : "Thank you, noted.", brokerId) };
    const thumb = await answerCheckIn(phone, text, lang, at).catch(() => null);
    if (thumb) return { kind: "connect", listingId: null, outcome: thumb.up ? "up" : "down", reply: await replyTo(phone, "auto-connect-thanks", thumb.reply, brokerId) };
  }
  // A viewing time on the table (viewing-loop.ts): their yes books it, another time goes to the tenant,
  // "taken" ends it. Read before the terms: the terms are only asked once the viewing is booked.
  if (photoUrls.length === 0) {
    const viewing = await brokerViewingReply(phone, text, at, { newestAvailabilityAskAt: newestAsk, quoted: quotedOwn }).catch((err) => {
      console.warn(`[agent] viewing reply: ${(err as Error).message}`);
      return null;
    });
    if (viewing) return { kind: "viewing", listingId: viewing.listingId, outcome: viewing.outcome, reply: viewing.reply ? await replyTo(phone, `auto-viewing-${viewing.outcome}`, viewing.reply, brokerId) : null };
  }
  // Where to meet, said after the booking: kept on the visit and sent on; the message is still read for the rest.
  const placed = photoUrls.length === 0 ? await noteMeetingPlace(brokerId, text, at).catch(() => null) : null;
  const action = await readReply(input, last, newestAsk, quotedOwn);
  if (action.kind === "none" && placed != null) return { kind: "viewing", listingId: placed, outcome: "place", reply: await replyTo(phone, "auto-viewing-place", "Thank you, noted.", brokerId) };
  // Nothing above placed it: a home offered in words is still a home (2026-11-29), whatever it came after.
  if (action.kind === "none") {
    const liveAsk = last?.kind === "BROKER_REQUEST" && !!last.sentAt && at.getTime() - last.sentAt.getTime() <= REQUEST_WINDOW_MS;
    const offered = await offerOnItsOwn(input, liveAsk).catch((err) => {
      console.warn(`[agent] broker offer not kept: ${(err as Error).message}`);
      return null;
    });
    if (offered) return offered;
  }
  return action;
}

/**
 * A reply no ask place took that offers a home — a rent beside a place or a size, or with photos: kept as a lead,
 * offered to the open tenants it fits, and answered with two viewing times (offer-capture.ts). Said again, it is the
 * same lead (keepOtherHome) and the broker is thanked once. Null when it offers nothing.
 */
async function offerOnItsOwn(input: { brokerId: string; phone: string; text: string; photoUrls: string[]; at: Date }, liveAsk: boolean): Promise<InboxAction | null> {
  const { brokerId, phone, text, photoUrls, at } = input;
  const o = readLooseOffer(text, photoUrls.length, { liveAsk });
  if (!o) return null;
  const kept = await captureOffer(brokerId, o, photoUrls, at);
  if (!kept.ok) return null;
  const label = `auto-offer:${kept.listingId}`;
  const said = await db.outboundMessage.count({ where: { to: { in: phoneVariants(phone) }, label } });
  const reply = said > 0 ? null : await replyTo(phone, label, await offerReplyText(`${brokerId}:${kept.listingId}`, await replyLanguage(brokerId, text), { tenants: kept.tenants, area: o.area }, at), brokerId);
  return { kind: "home", listingId: kept.listingId, matched: kept.tenants > 0, reply };
}

/** The rest of a broker's reply: Mkan's terms, an intro's follow-up, a no-home ask, "is this available?". */
async function readReply(
  input: { brokerId: string; phone: string; text: string; photoUrls: string[]; at: Date; quotedId?: string | null },
  last: Ask | null,
  newestAsk: Date | null,
  quotedTerms: boolean,
): Promise<InboxAction> {
  const { brokerId, phone, text, photoUrls, at } = input;
  // Mkan's terms before an intro (asked as the reply to their yes): the YES gets them the tenant's number.
  const terms = photoUrls.length === 0 ? await answerTerms(phone, text, at, { newestAvailabilityAskAt: newestAsk, quotedTerms }) : null;
  if (terms) {
    const reply = terms.reply && last ? await replyOnce(last, terms.answer === "yes" ? "auto-intro" : "auto-terms-no", terms.reply) : terms.reply ? await replyTo(phone, "auto-intro", terms.reply, brokerId) : null;
    return { kind: "terms", answer: terms.answer, listingId: terms.listingId, tenants: terms.tenants, reply };
  }
  // An intro's follow-up ("did they sign?"), or "signed" said on their own.
  const intro = await introBrokerUpdate(brokerId, phone, text, at);
  if (intro) return { kind: "intro", listingId: intro.listingId, outcome: intro.outcome, rating: intro.rating, reply: await replyTo(phone, "auto-intro-thanks", intro.reply, brokerId) };
  if (last?.kind !== "BROKER_REQUEST") return answerDemandAsk(brokerId, text, photoUrls, at);
  const read = await readAvailabilityReply(phone, text, at, last);
  if (!read) return { kind: "none" };
  // Anything wordier than a digit, a plain yes or a plain "taken" is read by Claude (broker-read.ts); null is the rules.
  const smart = await classify(read, text, at);
  if (smart?.lang && detectLang(text).neutral) await learnLanguage(brokerId, text, smart.lang);
  return answerAvailabilityAsk(read, phone, text, photoUrls.length > 0, { brokerId, lang: await replyLanguage(brokerId, text, smart?.lang), smart, now: at });
}

/** Mkan's page for the home + its first photo, in the broker's language, once per ask. Null when it already went. */
async function resendReply(ask: Ask, listingId: number, phone: string): Promise<{ text: string; photoUrl: string | null; outboundId: string } | null> {
  const [home, broker] = await Promise.all([
    db.listing.findUnique({ where: { id: listingId }, select: { photoUrls: true } }),
    db.broker.findFirst({ where: { phones: { hasSome: phoneVariants(phone) } }, select: { preferredLanguage: true } }),
  ]);
  const link = askLinkFor(listingId);
  const reply = await replyOnce(ask, "auto-resend", resendMessage(link, ask.id, broker?.preferredLanguage));
  return reply ? { ...reply, photoUrl: home?.photoUrls?.[0] ?? null } : null;
}

type Read = NonNullable<Awaited<ReturnType<typeof readAvailabilityReply>>>;
type Voice = { brokerId: string; lang: "EN" | "FR" | "RW"; smart: BrokerRead | null; now: Date };

/** The viewing labels an ask offered ("Mon 23 Nov, 09:00"), so the classifier can tell which one "the second" is. */
const SLOT_LABEL = /(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat|Cyumweru|Mbere|Kabiri|Gatatu|Kane|Gatanu|Gatandatu) \d{1,2} [A-Z][a-z]{2}, \d{2}:\d{2}/g;

/** The language to answer in: what they just wrote in, else what we know they read. EN when nothing says. */
async function replyLanguage(brokerId: string, text: string, smartLang?: string | null): Promise<"EN" | "FR" | "RW"> {
  const now = detectLang(text);
  const fromText = now.neutral ? null : storedLang(now.lang);
  if (fromText) return fromText;
  const known = (await db.broker.findUnique({ where: { id: brokerId }, select: { preferredLanguage: true } }).catch(() => null))?.preferredLanguage;
  const stored = known === "FR" || known === "RW" || known === "EN" ? known : null;
  return stored ?? storedLang(smartLang === "en" || smartLang === "fr" || smartLang === "rw" ? smartLang : null) ?? "EN";
}

/** A clear language in their own words becomes what we write to them in (Broker.preferredLanguage). */
async function learnLanguage(brokerId: string, text: string, smartLang?: string | null): Promise<void> {
  const d = detectLang(text);
  const l = !d.neutral && !d.mixed ? storedLang(d.lang) : storedLang(smartLang === "en" || smartLang === "fr" || smartLang === "rw" ? smartLang : null);
  if (!l) return;
  await db.broker.updateMany({ where: { id: brokerId, OR: [{ preferredLanguage: null }, { preferredLanguage: { not: l } }] }, data: { preferredLanguage: l } }).catch(() => {});
}

/** Claude's read of a reply the rules cannot settle, with the home's facts and the times we offered. Null: use the rules. */
async function classify(read: Read, text: string, now: Date): Promise<BrokerRead | null> {
  if (!needsClassifier(text, read.r, now)) return null;
  const home = read.home != null ? await db.listing.findUnique({ where: { id: read.home }, select: { bedrooms: true, priceMonth: true, location: { select: { neighbourhood: true, address: true } } } }).catch(() => null) : null;
  return readBrokerMessage({
    text,
    now,
    home: home ? { area: home.location?.neighbourhood ?? home.location?.address ?? null, bedrooms: home.bedrooms, rent: home.priceMonth != null ? Number(home.priceMonth) : null } : null,
    offeredSlots: read.ask.body ? [...new Set(read.ask.body.match(SLOT_LABEL) ?? [])].slice(0, 2) : [],
  });
}

/**
 * A viewing time a broker named, kept for the tenant's chats and handed to the viewing loop (viewing-loop.ts
 * settleViewingTime), which books it when a tenant is waiting on that home and the slot fits. Its reply, when it
 * has one ("booked for Thu 16:00…"), is the broker's answer; null leaves the caller's own acknowledgement.
 */
async function handTime(requestIds: string[], listingId: number, at: Date, phone: string): Promise<string | null> {
  await recordBrokerTime(requestIds, listingId, at, phone).catch(() => {});
  const { settleViewingTime } = await import("./viewing-loop");
  const res = await settleViewingTime({ by: "broker", phone, slot: at, at: new Date(), listingId }).catch((err: unknown) => {
    console.warn(`[agent] viewing settle: ${(err as Error).message}`);
    return null;
  });
  return res?.reply ?? null;
}

/** What a broker offered while the asked home is gone or beside it: kept as an event on the asking chats and as a lead. */
async function keepOffered(read: Read, voice: Voice, other: { area: string | null; bedrooms: number | null; rent: number | null; furnished: boolean | null; text: string }, phone: string, home: number): Promise<{ ok: true; listingId: number; tenants?: number } | { ok: false } | null> {
  await recordOtherHome(read.ask.brokerRequestIds, home, { text: other.text, price: other.rent, bedrooms: other.bedrooms, place: other.area, furnished: other.furnished }, phone).catch((err) => console.warn(`[agent] broker's other home not kept: ${(err as Error).message}`));
  // Offered at once to every open tenant it fits (offer-capture.ts), not only the ones who asked about the taken home.
  const lead = other.rent != null ? { area: other.area, bedrooms: other.bedrooms, rent: other.rent, furnished: other.furnished, text: other.text } : null;
  if (lead) {
    return captureOffer(voice.brokerId, lead, [], voice.now).catch((err) => {
      console.warn(`[agent] broker's other home lead: ${(err as Error).message}`);
      return null;
    });
  }
  return keepOtherHome(voice.brokerId, { area: other.area, bedrooms: other.bedrooms, rent: other.rent, furnished: other.furnished, note: other.text }).catch((err) => {
    console.warn(`[agent] broker's other home lead: ${(err as Error).message}`);
    return null;
  });
}

/** The reply to "is this available?". */
async function answerAvailabilityAsk(read: Read, phone: string, text: string, hasPhotos: boolean, voice: Voice): Promise<InboxAction> {
  const { ask, r, home, isNews, many, need, other } = read;
  const { smart, lang } = voice;
  if (r.visitFee != null) await db.broker.update({ where: { id: voice.brokerId }, data: { visitFee: r.visitFee } }).catch(() => {});
  if (r.feeTalk && !r.yes && !r.gone) {
    const reply = await replyOnce(ask, `auto-visit-fee${r.visitFee == null ? "-ask" : ""}`, visitFeeMessage(ask.id, lang, r.visitFee, home != null && isNews));
    return reply ? { kind: "reply", ...reply, why: "answered" } : { kind: "none" };
  }
  if (r.hasNone) {
    const reply = await replyOnce(ask, "auto-has-none", hasNoneMessage(ask.id, lang));
    return reply ? { kind: "reply", ...reply, why: "answered" } : { kind: "none" };
  }
  // Claude's read, folded into the answer the rules would have given; the rules stand when it says nothing new.
  let answer = read.answer;
  let time: Date | null = null;
  let offered = other ? { area: other.place, bedrooms: other.bedrooms, rent: other.price, furnished: other.furnished, text: other.text } : null;
  if (smart && !r.asksIfBot) {
    if (smart.answer === "available" || smart.answer === "time") answer = home == null ? null : "AVAILABLE";
    else if (smart.answer === "taken") answer = home == null ? null : "RENTED";
    else if (smart.answer === "other_home") answer = null;
    if (smart.time && (smart.answer === "available" || smart.answer === "time")) time = smart.time;
    if (smart.otherHome && (smart.answer === "taken" || smart.answer === "other_home")) offered = { ...smart.otherHome, text: text.slice(0, 300) };
  }
  const resend = r.resend || smart?.answer === "resend";
  const seed = ask.id;
  // "The video is not available" / "send the link again": our link failed, the broker is willing. Nothing is
  // marked; they get Mkan's own page and the question again, once per ask.
  if (resend) {
    if (home == null) return { kind: "none" };
    const sent = await resendReply(ask, home, phone);
    return sent ? { kind: "resend", listingId: home, ...sent } : { kind: "none" };
  }
  const say = (label: string, body: string) => replyOnce(ask, label, body);
  const fyi = smart ? smart.answer : undefined;

  // Another home beside "taken", or on its own: kept on every chat that asked and as a lead of its own, and the
  // broker is thanked in their language — never "Okay, thank you".
  if (offered && home != null && (answer === "RENTED" || smart?.answer === "other_home")) {
    if (answer === "RENTED" && isNews) await recordTypedAnswer(ask.brokerRequestIds, home, "RENTED", phone);
    const kept = await keepOffered(read, voice, offered, phone, home);
    const complete = kept?.ok === true;
    // Complete: "Great, we have a tenant for that. Can we come <time> or <time>?" (the old thanks dropped the offer).
    const tenants = (kept?.ok && kept.tenants) || 0;
    const body = complete
      ? answer === "RENTED"
        ? await offerReplyText(seed, lang, { tenants, area: offered.area }, voice.now)
        : otherHomeKeptMessage(seed, lang, false)
      : takenOtherAckMessage(seed, lang);
    const reply = await say("auto-ack", body);
    if (answer === "RENTED") return { kind: "availability", listingId: home, answer: "RENTED", applied: isNews, reply, otherHome: { listingId: kept?.ok ? kept.listingId : null } };
    return reply ? { kind: "reply", ...reply, why: "answered", read: fyi } : { kind: "none" };
  }

  if (answer && home != null) {
    if (isNews) await recordTypedAnswer(ask.brokerRequestIds, home, answer, phone);
    // A yes that started an intro (deal-intro.ts) is answered with Mkan's terms, or — terms on record —
    // the tenant's number: one message, not a thanks and then another.
    const intro = answer === "AVAILABLE" && isNews ? await introReplyFor(phone, home).catch(() => null) : null;
    // A yes that carries a time ("yes, Thursday 10am works" to an ask that proposed two): kept on the chats that
    // asked and handed to the viewing loop, so the viewing is offered at that time instead of a blank "when can you come?".
    if (answer === "AVAILABLE" && !read.noTenant) {
      let when = time;
      if (!when && isNews) {
        const rule = readViewingTime(text, new Date());
        if (rule && "at" in rule) when = rule.at;
      }
      if (when) {
        const settled = await handTime(ask.brokerRequestIds, home, when, phone);
        if (intro) return { kind: "availability", listingId: home, answer, applied: isNews, time: when, reply: await say("auto-terms", intro) };
        const label = when.toISOString();
        return { kind: "availability", listingId: home, answer, applied: isNews, time: when, reply: await say(`auto-time:${label}`, settled ?? timeAckMessage(seed, lang, viewingLabel(when, lang === "RW" ? "rw" : lang === "FR" ? "fr" : "en"))) };
      }
    }
    if (intro) return { kind: "availability", listingId: home, answer, applied: isNews, reply: await say("auto-terms", intro) };
    // "Budget?" next to the yes gets its answer in the same message; "when do you want to visit?" waits for the tenant.
    const aboutTenant = r.question && !/visit|view|come|see/i.test(text);
    const needText = needLines(read.wanted)[lang] || need.they;
    const ack = answer === "RENTED" ? takenAckMessage(seed, lang) : read.noTenant ? reaskYesMessage(seed, lang) : availableAckMessage(seed, lang);
    return { kind: "availability", listingId: home, answer, applied: isNews, reply: await say("auto-ack", aboutTenant && answer === "AVAILABLE" && !read.noTenant ? `${ack} ${needText}` : ack) };
  }

  // The classifier read a question or a price with no answer in it, or the rules found a question.
  const asked = smart?.answer === "question" || (!smart && r.question);
  if (asked && read.noTenant) {
    const reply = await say("auto-about", reaskAboutMessage(seed, lang));
    return reply ? { kind: "reply", ...reply, why: "about-me", read: fyi } : { kind: "none" };
  }
  if (asked) {
    const stated = tenantStatedBudget(read.messages, read.wanted.maxPrice);
    const told = stated ? read.wanted : { ...read.wanted, maxPrice: null };
    const about = needLines(told)[lang] || (lang === "EN" ? need.they : "");
    // "Budget?" is never answered with the same line and no budget: the truth, and the rent they asked about.
    const noBudget = /budget|how much|angahe|combien/i.test(text) && !told.maxPrice;
    const rent = noBudget && home != null ? await db.listing.findUnique({ where: { id: home }, select: { priceMonth: true } }).then((l) => (l?.priceMonth != null ? Number(l.priceMonth) : null)).catch(() => null) : null;
    const line = noBudget ? [about, noBudgetYetLine(lang, rent)].filter(Boolean).join(" ") : about;
    const reply = await say("auto-about", smart || noBudget ? questionReplyMessage(seed, lang, line, many) : aboutMeMessage(need, seed, many));
    return reply ? { kind: "reply", ...reply, why: "about-me", read: fyi } : { kind: "none" };
  }
  if (smart?.answer === "price") {
    const reply = await say("auto-price", priceNotedMessage(seed, lang, home != null && read.isNews));
    return reply ? { kind: "reply", ...reply, why: "answered", read: fyi } : { kind: "none" };
  }
  if (r.greeting && !hasPhotos) {
    const reply = await say("auto-greet", reAskMessage(text, seed, many));
    return reply ? { kind: "reply", ...reply, why: "greeting" } : { kind: "none" };
  }
  // Nothing the line can place, and the home still open: one short question, never silence.
  if (smart?.answer === "unclear" && home != null && read.isNews && !hasPhotos) {
    const reply = await say("auto-clarify", clarifyMessage(seed, lang, many));
    return reply ? { kind: "reply", ...reply, why: "clarify", read: fyi } : { kind: "none" };
  }
  return { kind: "none" };
}

/**
 * A broker offered a home to a brief (brief-pure.ts): one AgentEvent on the tenant's chat — what /monetize counts as
 * `briefsWithOffer` — and one line to the tenant, labelled as the broker's word and never as verified Mkan data. A broker's
 * second message about the same brief adds nothing: one line per broker per brief.
 */
async function offerToTenant(
  ask: { tenantRequestId: string | null; broker: { id: string } | null; tenantRequest: { taskId: string; phone: string | null; locale: string } | null },
  offered: BriefOfferPayload["offered"],
): Promise<void> {
  if (!ask.tenantRequest || !ask.broker || !ask.tenantRequestId) return;
  const { taskId, phone, locale } = ask.tenantRequest;
  const label = `brief-offer:${ask.broker.id}`;
  const told = await db.outboundMessage.count({ where: { tenantRequestId: ask.tenantRequestId, label } });
  if (told > 0) return;
  const payload: BriefOfferPayload = { brief: true, briefId: ask.tenantRequestId, brokerId: ask.broker.id, offered: { ...offered, text: offered.text.slice(0, 300) } };
  await appendTaskEvent(taskId, BRIEF_OFFER_KIND, "done", payload as unknown as Record<string, unknown>);
  if (!phone) return;
  const lang = locale === "ar" || locale === "rw" || locale === "fr" ? locale : "en";
  await sendMessages([{ kind: "TENANT_ALERT", to: phone, body: brokerOfferLine(lang, offered), label, tenantRequestId: ask.tenantRequestId }], "Brief → a broker offered a home");
}

/** The reply to a no-home ask: a home, a question back, or photos still missing their price. */
async function answerDemandAsk(brokerId: string, text: string, photoUrls: string[], at: Date): Promise<InboxAction> {
  const r: BrokerReply = parseBrokerReply(text);
  const ask = (await db.outboundMessage.findFirst({
    where: {
      brokerId,
      kind: "BROKER_ASK",
      status: "SENT",
      sentAt: { gte: new Date(at.getTime() - ASK_WINDOW_MS) },
      tenantRequest: { status: { in: ["OPEN", "MATCHED"] }, expiresAt: { gte: at } },
    },
    orderBy: { sentAt: "desc" },
    select: {
      id: true,
      label: true,
      sentAt: true,
      tenantRequestId: true,
      broker: { select: { id: true, name: true, userId: true, phones: true, visitFee: true } },
      tenantRequest: { select: { id: true, taskId: true, requirements: true, locale: true, phone: true, matchedListingIds: true, status: true, expiresAt: true } },
    },
  })) as (AskForHome & { label: string | null; sentAt: Date | null; tenantRequestId: string | null; broker: AskForHome["broker"] & { visitFee: number | null } }) | null;

  if (ask?.broker && r.visitFee != null) await db.broker.update({ where: { id: brokerId }, data: { visitFee: r.visitFee } }).catch(() => {});
  if (ask && ((r.feeTalk && !isOffer(r)) || r.hasNone)) {
    const label = r.hasNone ? "auto-has-none" : `auto-visit-fee${r.visitFee == null ? "-ask" : ""}`;
    if ((await db.outboundMessage.count({ where: { brokerId, label, createdAt: { gte: ask.sentAt ?? new Date(at.getTime() - ASK_WINDOW_MS) } } })) > 0) return { kind: "none" };
    const lang = await replyLanguage(brokerId, text);
    const reply = await replyTo(ask.broker.phones[0]!, label, r.hasNone ? hasNoneMessage(ask.id, lang) : visitFeeMessage(ask.id, lang, r.visitFee, false), brokerId);
    return { kind: "reply", ...reply, why: "answered" };
  }

  if (ask?.tenantRequest && ask.broker) {
    const wanted = mergeRequirements(EMPTY_REQUIREMENTS, coerceRequirements(ask.tenantRequest.requirements));
    const price = r.price;
    if (price != null && (isOffer(r) || photoUrls.length > 0)) {
      const place = r.place ?? wanted.neighbourhood ?? (wanted.district ? wanted.district.charAt(0) + wanted.district.slice(1).toLowerCase() : "Kigali");
      const brief = isBriefLabel(ask.label);
      const res = await createBrokerHome(ask, {
        priceMonth: price,
        bedrooms: r.bedrooms ?? wanted.bedrooms ?? 1,
        bathrooms: r.bathrooms ?? undefined,
        place,
        furnished: r.furnished ?? undefined,
        note: text.slice(0, 500),
        homeType: wanted.homeType ?? undefined,
        viewingFee: r.visitFee ?? ask.broker.visitFee ?? undefined,
        photoUrls,
      }, { quiet: brief });
      if (res.ok) {
        const bedrooms = r.bedrooms ?? wanted.bedrooms ?? null;
        if (brief) await offerToTenant(ask, { place, bedrooms, priceMonth: price, link: null, text }).catch((err) => console.warn(`[agent] brief offer: ${(err as Error).message}`));
        // Every other open tenant it fits hears of it too, and the broker gets two times to come (offer-capture.ts).
        const others = await offerToOpenTenants(res.listingId, { area: place, bedrooms, rent: price }, at, ask.tenantRequestId).catch(() => 0);
        const label = `auto-offer:${res.listingId}`;
        const lang = await replyLanguage(brokerId, text);
        const reply = await replyTo(ask.broker.phones[0]!, label, await offerReplyText(ask.id, lang, { tenants: others + (res.matched ? 1 : 0), area: place }, at), brokerId).catch(() => null);
        return { kind: "home", listingId: res.listingId, matched: res.matched || others > 0, reply };
      }
      return { kind: "none" };
    }
    // A brief's answer that is only a link, a video or photos (no rent yet): counted as an offer and put to the tenant as
    // the broker's word; the one "what's the rent, and where?" below still asks for the rest.
    if (isBriefLabel(ask.label)) {
      const offer = readsAsOffer(text, photoUrls.length, r);
      if (offer) await offerToTenant(ask, { place: r.place, bedrooms: r.bedrooms, priceMonth: r.price, link: offer.link, text }).catch((err) => console.warn(`[agent] brief offer: ${(err as Error).message}`));
    }
    const label = r.question ? "auto-answer" : photoUrls.length ? "auto-photos" : null;
    if (label) {
      const already = await db.outboundMessage.count({ where: { tenantRequestId: ask.tenantRequestId, brokerId, label } });
      if (already === 0) {
        const need = needSummary(wanted);
        let body: string;
        let outboundId: string;
        if (label === "auto-answer") {
          body = needReplyMessage(need, ask.id);
          ({ id: outboundId } = await db.outboundMessage.create({
            data: { kind: "BROKER_ASK", to: ask.broker.phones[0]!, body, label, status: "SENT", sentAt: new Date(), brokerId, tenantRequestId: ask.tenantRequestId },
            select: { id: true },
          }));
        } else {
          body = priceQuestionMessage(ask.id);
          ({ id: outboundId } = await db.outboundMessage.create({
            data: { kind: "BROKER_ASK", to: ask.broker.phones[0]!, body, label, status: "SENT", sentAt: new Date(), brokerId, tenantRequestId: ask.tenantRequestId },
            select: { id: true },
          }));
        }
        return { kind: "reply", text: body, why: label === "auto-answer" ? "question" : "photos-need-price", outboundId };
      }
    }
  }

  return { kind: "none" };
}
