import { readAgencyToken } from "./agency-pure";
import { agencyForHome, licensedBroker } from "./agency";
import "server-only";

/**
 * The rental agent on WhatsApp. A tenant messages Mkan's number; the bridge
 * posts it to /api/whatsapp/hook, and this runs the same turn `/find` runs and
 * returns the reply as one WhatsApp message (wa-tenant.ts sends it).
 *
 * A phone is a profile like a browser is: `AgentProfile.keyHash` is the sha256
 * of "wa:<digits>". A message continues the phone's latest chat while it is
 * under a day old ("new" starts another), a bare digit answers the last
 * numbered question, and `ref:<chat id>` from /find's "Continue on WhatsApp"
 * starts this phone's chat from the web one. The tenant never opts in for
 * alerts twice: a search kept open from WhatsApp alerts that same number.
 */
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getDictionary } from "@/components/internationalization/dictionaries";
import { rwandaAppUrl } from "../../../scripts/crm/public-links";
import { appendUserMessage, reopenForTurn, type CurrentTask } from "./append";
import { askAvailabilityFor, handPickToPerson, type AskOutcome } from "./availability";
import { askTimeAtPick, pickWaits } from "./pick-time";
import { scrubTitle } from "@/lib/redact";
import { appendTaskEvent, brokerVerdicts } from "./broker";
import { chatLink, optInDemand } from "./demand";
import { hashKey, type Viewer } from "./profile";
import { startTurn, TURN_DEADLINE_MS } from "./run";
import { loadTask, STUCK_AFTER_MS } from "./task-view";
import type { AgentMessage, AgentTaskView } from "./types";
import { busyText, checkText, formatWhatsApp, homeMedia, isFresh, panelLocale, readPick, readRef, retryPlan, takenIn, wantsViewing, type CheckOutcome, type HomeMedia, type WaDict, type WaLang } from "./whatsapp-format";
import { asksIfBot } from "./honesty-pure";
import { askAroundText, botText, firstMessageKind, isBareYes, isThanks, lastAgent, MAX_HOMES, personAfterHello, asksForHome, readHomeRef, refSourceOf, shownHomes, thanksText, asksToTalk, talkText, whichOneText, withoutShareMarker, type RefSource } from "./whatsapp-format";
import { afterHomesKind, chatText, helloText, notATenant, notTenantText, smallTalkText, unsureText, visitText } from "./whatsapp-format";
import { hintsFromWords, resolveTikTokAd } from "./ad-match";
import { notWithUsText } from "./ad-match-pure";
import { acceptOffered, offerSlots } from "./viewing-loop";
import { tiktokLink, withoutTikTokLink } from "./tiktok-link-pure";
import { EMPTY_REQUIREMENTS } from "./requirements";
import { canAnswer, noteRwSamples, writeHomeAnswer, writerFacts, type RwSample } from "./writer";
import { askAround } from "./demand";
import { viewingRep } from "./broker-message";
import { parseBrokerReply } from "./broker-reply";
import { homeForRef, homeForShortCode } from "./home-ref";
import { withoutListingBudget } from "./ref-budget-pure";
import { isPersonal } from "./personal";
import { noteAnger } from "./anger";
import { answerCheckIn, askWhichHome, exchangeNumbers, takeWhichHome } from "./connect";
import { wantsBroker } from "./connect-pure";
import { viewingMode } from "./viewing-loop-pure";
import { afterViewingFor, lostAnswer, openViewingAsk, prepareDealSheet, proposeViewing, readViewingAsk, recordAfterViewing, recordTookIt, tookItFor } from "./deal";
import { afterViewingHolds, askTimeMessage, dealLang, readAfterViewing, readViewingTime, viewingLabel } from "./deal-pure";
import { toLang } from "./language";
import { notePersonWords } from "./prefer-lang";
import { sentLinesFor, tenantNotice } from "./notice";
import { withFreeViewing } from "./phrasebook-pure";
import { isRepeat } from "./voice-pure";
import { introFollowUpFor, introMode, introTenantAnswer, startIntro } from "./deal-intro";
import { postSlackCard } from "./whatsapp";
import { cleanHandle, isTtPhone } from "./tiktok-channel-pure";
import { driveTurn } from "./driver";
import { driverEnabled, isSlotAgreement } from "./driver-pure";
import { CHAT_SOURCE, markedLink } from "@/lib/analytics/source";

const MAX_TEXT = 600;
/** A WhatsApp chat is one search while it stays this fresh. */
const CONTINUE_MS = 24 * 3_600_000;
/** Fewer than the web's 30: a phone loop costs Groq tokens the whole site shares. */
const MAX_TURNS_PER_HOUR = 20;
/**
 * How long the reply waits for the turn's first reply — past the turn's own deadline, whose error reply
 * also counts, so a slow database still answers this message rather than leaving it to the next pass.
 */
const TURN_WAIT_MS = TURN_DEADLINE_MS + 3_000;
/** A web chat a ref may carry over. */
const REF_MAX_AGE_MS = 30 * 24 * 3_600_000;

export type WaResult =
  /** `done`: the turn behind the reply, still writing its tail (the writer, the broker ask) — the phone's next message waits for it. */
  | { reply: string; taskId: string | null; done?: Promise<void>; media?: HomeMedia[] }
  /**
   * Nothing to send: a message already answered, the last turn still running ("busy": not taken in, the claim
   * is given back), or this message's own turn still running ("held": taken in, the claim is kept).
   */
  | { reply: null; why: "duplicate" | "busy" | "held" | "empty" | "personal"; done?: Promise<void> };

/** How long a message waits for the same phone's last turn to finish before it is left to the next poll. */
const BUSY_WAIT_MS = 20_000;

export const waDigits = (phone: string) => phone.replace(/[^\d]/g, "").replace(/^00/, "");

async function waDict(lang: WaLang): Promise<WaDict> {
  const a = (await getDictionary(panelLocale(lang))).agent as unknown as WaDict;
  return { reply: a.reply, ask: a.ask, demand: a.demand, refine: a.refine, clarify: a.clarify };
}

async function profileFor(digits: string, tiktok?: string | null) {
  // A TikTok DM is a profile like a WhatsApp number is: sha256("tt:<handle>"), its pseudo number in waPhone (tiktok-channel-pure.ts).
  const keyHash = hashKey(tiktok ? `tt:${tiktok}` : `wa:${digits}`);
  const select = { id: true, userId: true, memory: true, lastSearchAt: true, waPhone: true, firstSource: true } satisfies Prisma.AgentProfileSelect;
  const waPhone = `+${digits}`;
  const found = await db.agentProfile.findUnique({ where: { keyHash }, select });
  if (!found) return db.agentProfile.create({ data: { keyHash, waPhone }, select });
  // Profiles from before 10-25 learn their number on the next message.
  if (!found.waPhone) await db.agentProfile.update({ where: { id: found.id }, data: { waPhone } }).catch(() => {});
  return found;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * A message the agent left to a person (asked for one, asked if it's a bot, or wrote about
 * something other than a home): one WaState row per message, `handoff:<id>`, so /monetize can
 * count what lands on Abdout's desk instead of only posting a #mkan card.
 */
const noteHandoff = (msgId: string, why: string) =>
  db.waState
    .upsert({ where: { key: `handoff:${msgId}` }, create: { key: `handoff:${msgId}`, value: { why } }, update: {} })
    .catch(() => {});

/** "This is Mkan" goes to a number that wrote about something else once in this long (WaState `hello:<digits>`). */
const HELLO_GAP_MS = 7 * 86_400_000;
const helloKey = (digits: string) => `hello:${digits}`;
async function saidHelloLately(digits: string): Promise<boolean> {
  const row = await db.waState.findUnique({ where: { key: helloKey(digits) }, select: { updatedAt: true } }).catch(() => null);
  return !!row && Date.now() - row.updatedAt.getTime() < HELLO_GAP_MS;
}
const noteHello = (digits: string) => {
  const value = { at: new Date().toISOString() };
  return db.waState.upsert({ where: { key: helloKey(digits) }, create: { key: helloKey(digits), value }, update: { value } }).catch(() => {});
};

/**
 * How this person first reached Mkan (a TikTok post's code, the /k page, a web chat, or none) —
 * stamped once, on a profile made in the last hour, so older numbers are not re-attributed.
 */
const stampFirstSource = (profileId: string, source: RefSource, listingId: number | null) =>
  db.agentProfile
    .updateMany({
      where: { id: profileId, firstSource: null, createdAt: { gte: new Date(Date.now() - 3_600_000) } },
      data: { firstSource: source, firstRef: listingId },
    })
    .catch(() => {});

export async function handleTenantWhatsApp(input: {
  phone: string;
  text: string;
  msgId: string;
  /** A retry of a message whose last run died (wa-state.ts claimMessage): if it was already taken in, answer with where the chat stands. */
  retry?: boolean;
  /** A TikTok DM (tiktok-chat.ts): `phone` is the handle's pseudo number; the agent runs as for any tenant, minus WhatsApp-only checks. */
  tiktok?: string;
  /** Called once the agent will answer — the "typing…" presence, never shown before the personal / hand-off gates. */
  onAnswering?: () => void;
}): Promise<WaResult> {
  const digits = waDigits(input.phone);
  const raw = input.text.trim().slice(0, MAX_TEXT);
  if (!digits || !raw) return { reply: null, why: "empty" };
  // Abdout's own contacts on this number are read message by message below (personal.ts).
  const tiktok = input.tiktok && isTtPhone(input.phone) ? cleanHandle(input.tiktok) : null;
  const personal = tiktok ? false : await isPersonal(digits);
  const profile = await profileFor(digits, tiktok);
  const viewer: Viewer = { profile, ids: [profile.id], legacyKey: null };

  const since = new Date(Date.now() - 3_600_000);
  const [recent, [row]] = await Promise.all([
    db.agentTask.findMany({
      where: { profileId: profile.id },
      orderBy: { updatedAt: "desc" },
      take: 5,
      select: { id: true, status: true, messages: true, updatedAt: true, locale: true },
    }),
    db.$queryRaw<{ turns: number }[]>`
      SELECT COUNT(*)::int AS turns
      FROM "AgentTask" t, jsonb_array_elements(t.messages) m
      WHERE t."profileId" = ${profile.id} AND t."updatedAt" >= ${since}
        AND m->>'role' = 'user' AND m->>'at' >= ${since.toISOString()}`,
  ]);
  // The webhook and the fallback poll can both bring the same message, and a retry brings one whose last
  // run died before its reply went out (holdReply precedes every send). Where it stands in its chat decides
  // (whatsapp-format.ts retryPlan) — 2026-11-08: a retry of a turn a restart killed read RUNNING, was given
  // back as "busy", came back fresh as a duplicate and was never answered.
  const host = recent.find((t) => ((t.messages as unknown as AgentMessage[]) ?? []).some((m) => m.role === "user" && m.wa === input.msgId));
  if (host) {
    const plan = retryPlan(takenIn((host.messages as unknown as AgentMessage[]) ?? [], input.msgId), host, !!input.retry, Date.now(), STUCK_AFTER_MS);
    if (plan === "duplicate") return { reply: null, why: "duplicate" };
    if (plan === "held") return { reply: null, why: "held" };
    const rlang = toLang(host.locale);
    const rd = await waDict(rlang);
    if (plan === "resend") {
      const view = await loadTask(viewer, host.id);
      return view ? { reply: formatWhatsApp(view, rd, rlang, chatLink(host.id, rlang), rwandaAppUrl()), taskId: host.id } : { reply: null, why: "duplicate" };
    }
    // The turn died (a restart) or only its unsent error stands: run it once more on the same words.
    if (!(await reopenForTurn(host.id))) return { reply: null, why: "held" };
    input.onAnswering?.();
    return answerWithTurn({ taskId: host.id, viewer, msgId: input.msgId, digits, d: rd, lang: rlang });
  }
  // Answered without a turn (a pick, a thank-you, a viewing time): a trace row carries its id. A retry of
  // one answers it again — those answers are safe to repeat (a broker already asked is "already asked").
  if (!input.retry && recent.length > 0 && (await db.agentEvent.findFirst({ where: { taskId: { in: recent.map((t) => t.id) }, payload: { path: ["wa"], equals: input.msgId } }, select: { seq: true } }))) {
    return { reply: null, why: "duplicate" };
  }

  // An ` s:<marker>` the site appended is read for the source, then taken out: the agent reads only what the tenant needs (2026-11-16).
  const { ref, rest: restMarked } = readRef(raw);
  // An agency page's button ("agency:<broker id>", agency.ts) opens a chat scoped to that licensed broker's homes.
  const agencyTok = readAgencyToken(withoutShareMarker(restMarked));
  const tokenAgency = agencyTok ? await licensedBroker(agencyTok.id).catch(() => null) : null;
  const rest = agencyTok ? agencyTok.rest || "hello" : withoutShareMarker(restMarked);
  if (!profile.firstSource) await stampFirstSource(profile.id, refSourceOf(restMarked, ref), null);
  const latest = recent[0] && Date.now() - recent[0].updatedAt.getTime() < CONTINUE_MS ? recent[0] : null;
  // One of Abdout's own contacts: the agent answers only a message that asks for a home, or one that
  // carries on a home search it already started; everything else on this number stays his.
  const searching = !!latest && shownHomes(latest.messages as unknown as AgentMessage[]);
  if (personal && !asksForHome(rest) && !searching) return { reply: null, why: "personal" };
  if (personal && !searching) await postSlackCard(`🏠 ${profile.waPhone ?? "A contact"} from Abdout's personal list asked about a home — the agent is answering:\n> ${rest.slice(0, 300)}`).catch(() => {});
  const fresh = isFresh(rest) || !!ref || !!agencyTok;
  let current: (CurrentTask & { locale: string }) | null = fresh ? null : latest;
  // A digit, a price, a code or an "ok" keeps the chat's language (whatsapp-format.ts isLanguageNeutral).
  // The person's language, read once for this message (prefer-lang.ts): stored per address, moved only by clear evidence.
  const lang: WaLang = await notePersonWords(digits, rest || raw, (current ?? latest)?.locale);
  const d = await waDict(lang);
  if (!personal && !tiktok) await noteAnger("tenant", profile.waPhone ?? `+${digits}`, rest);
  if ((row?.turns ?? 0) >= MAX_TURNS_PER_HOUR) return { reply: busyText(d, "rate"), taskId: current?.id ?? null };

  // "Are you a bot?" gets the truth; the team hears it in #mkan.
  if (asksIfBot(rest) || parseBrokerReply(rest).asksIfBot) {
    await noteHandoff(input.msgId, "asked-bot");
    await postSlackCard(`🤖 A tenant asked if they're talking to a bot — ${profile.waPhone ?? "unknown number"}${current ? ` · chat ${current.id}` : ""}\n> ${rest.slice(0, 300)}`).catch(() => {});
    if (current) await stampSeen(current.id, input.msgId, 0);
    return { reply: botText(lang, viewingRep()), taskId: current?.id ?? null };
  }

  // "Need talk with a human", "can we talk", "can we meet and talk about the house", "call me": the chat stays
  // autonomous (Abdout, 2026-11-21) — no hand-off, no card, no promise that anyone will reply. It answers the
  // need behind the ask (talk, see it, trust it) and moves to a viewing of the home they are on, with two
  // times Mkan's person can be there; a Mkan person attends every viewing, so that is true.
  const talkOn = asksToTalk(rest) && !isFresh(rest);
  // "Can we meet now": about a viewing, so about Mkan — the driver answers it even where the not-about-a-home gate would stay quiet.
  const meetsOn = /\b(?:can|could|shall) we (?:meet|see|visit|view)\b|\b(?:let'?s|i want to|i'?d like to|i would like to) (?:meet|see|visit|view)\b/i.test(rest);
  const answerTalk = async (): Promise<WaResult> => {
    await noteHandoff(input.msgId, "asked-to-talk");
    let title: string | null = null;
    let slots: string[] = [];
    if (current) {
      const view = await loadTask(viewer, current.id);
      const focus = view?.shortlist[0];
      if (view && focus) {
        title = scrubTitle(focus.title) || null;
        const times = await offerSlots().catch(() => [] as Date[]);
        slots = times.map((t) => viewingLabel(t, lang));
        // The tenant's day and time, echoed back, is then read as the viewing's (readViewingAsk / proposeViewing).
        await openViewingAsk(profile.waPhone ?? `+${digits}`, current.id, focus.id).catch(() => {});
      }
      await stampSeen(current.id, input.msgId, focus?.id ?? 0);
    }
    const said = talkText(lang, { title, slots });
    // An offer to see a home carries "free for you" once per chat.
    return { reply: title ? withFreeViewing(said, lang, await sentLinesFor(digits, current?.id)) : said, taskId: current?.id ?? null };
  };
  // With the conversational driver on, the driver answers it (and offers the viewing); this stays its fallback.
  const driverOn = driverEnabled();
  if (talkOn && !driverOn && !(current && wantsBroker(rest))) return answerTalk();

  // On the way to a booked viewing and lost, or asking where it is: the place and the broker's number at once (deal.ts).
  const lost = !isFresh(rest) && !readHomeRef(rest) ? await lostAnswer(profile.waPhone, rest, lang).catch(() => null) : null;
  if (lost) {
    if (lost.taskId) await stampSeen(lost.taskId, input.msgId, lost.listingId);
    return { reply: lost.reply, taskId: lost.taskId };
  }

  // The day-after "did you talk?" thumb, then "give me his number" about the home they are on: both get each other's (connect.ts).
  const thumb = await answerCheckIn(profile.waPhone ?? `+${digits}`, rest, lang).catch(() => null);
  if (thumb) {
    if (current) await stampSeen(current.id, input.msgId, 0);
    return { reply: thumb.reply, taskId: current?.id ?? null };
  }
  const me = profile.waPhone ?? `+${digits}`;
  const wants = !!current && !tiktok && viewingMode() === "free" && wantsBroker(rest);
  if (current && !tiktok && (wants || (await takeWhichHome(me, current.id).catch(() => false)))) {
    // Which home: the code they wrote, the one they point at, the one a viewing is being agreed on, or the only one shown.
    const view = await loadTask(viewer, current.id);
    const pick = readPick(rest, view, d);
    const ask = await readViewingAsk(me).catch(() => null);
    // Only homes they really saw: the stored list also holds homes checked behind it, and those asked "which one?" for nothing.
    const seen = lastShownIds(current.messages as unknown as AgentMessage[]);
    const shown = (view?.shortlist ?? []).filter((s, i) => (seen.length ? seen.includes(s.id) : i < MAX_HOMES));
    const focus = readHomeRef(rest) ?? (pick?.kind === "check" ? pick.listingId : null) ?? (wants && ask?.taskId === current.id ? ask.listingId : null) ?? (wants && shown.length === 1 ? shown[0]!.id : null);
    const reply = focus
      ? await exchangeNumbers({ taskId: current.id, listingId: focus, tenant: me, lang }).catch((err) => {
          console.warn(`[agent] connect: ${(err as Error).message}`);
          return null;
        })
      : wants && shown.length > 1
        ? await askWhichHome(me, current.id, lang).catch(() => null)
        : null;
    if (reply) {
      await stampSeen(current.id, input.msgId, focus ?? 0);
      return { reply, taskId: current.id };
    }
    if (talkOn && !driverOn) return answerTalk();
  }

  // An intro's follow-up ("did you see it? 1 / 2 / 3", "did you take it? and 1–5"): the deal's next step,
  // not a pick of home #1 (deal-intro.ts). A new search or a home code still runs as one.
  const followUp = !isFresh(rest) && !readHomeRef(rest) ? await introFollowUpFor(profile.waPhone).catch(() => null) : null;
  if (followUp) {
    const reply = await introTenantAnswer(followUp, rest, dealLang(lang)).catch(() => null);
    if (reply) {
      if (followUp.deal.taskId) await stampSeen(followUp.deal.taskId, input.msgId, followUp.deal.listingId);
      return { reply, taskId: followUp.deal.taskId };
    }
  }

  // "How did the viewing go? Reply 1 / 2": the answer is the deal's next step, not a pick of home #1
  // (deal.ts recordAfterViewing). A new search or a home code still runs as one.
  const viewed = !isFresh(rest) && !readHomeRef(rest) ? await afterViewingFor(profile.waPhone).catch(() => null) : null;
  if (viewed && afterViewingHolds(viewed.deal?.status, rest)) {
    const verdict = readAfterViewing(rest);
    if (verdict || !asksForHome(rest)) {
      const reply = await recordAfterViewing(viewed, verdict, rest, profile.waPhone ?? `+${digits}`, dealLang(lang));
      if (viewed.taskId) await stampSeen(viewed.taskId, input.msgId, viewed.listingId);
      return { reply, taskId: viewed.taskId };
    }
  }

  // Day 7: "did you take it?" (deal.ts tookItAsks). Only a clear 1 / 2 answers it: the deal closes SIGNED / LOST.
  const tookAsk = !isFresh(rest) && !readHomeRef(rest) ? await tookItFor(profile.waPhone).catch(() => null) : null;
  const tookVerdict = tookAsk ? readAfterViewing(rest) : null;
  if (tookAsk && tookVerdict) {
    const reply = await recordTookIt(tookAsk, tookVerdict === "want", profile.waPhone ?? `+${digits}`, lang);
    if (tookAsk.taskId) await stampSeen(tookAsk.taskId, input.msgId, tookAsk.listingId);
    return { reply, taskId: tookAsk.taskId };
  }

  // The deal sheet asked "when can you come?": a day and a time go to the person who books the viewing.
  // A message about a home ("2 bedrooms, can I see one tomorrow?") is a search, not a time (2026-11-06).
  const viewingAsk = asksForHome(rest) ? null : await readViewingAsk(profile.waPhone);
  if (viewingAsk) {
    // A yes to a time on the table (viewing-loop.ts): the broker's other time is booked at once; the nearest
    // time Mkan's person can be there goes to the broker like any other.
    if (viewingAsk.offered && (isBareYes(rest) || isSlotAgreement(rest))) {
      const reply = await acceptOffered(viewingAsk, profile.waPhone ?? `+${digits}`, lang).catch((err) => {
        console.warn(`[agent] viewing yes: ${(err as Error).message}`);
        return null;
      });
      if (reply) {
        await stampSeen(viewingAsk.taskId, input.msgId, viewingAsk.listingId);
        return { reply, taskId: viewingAsk.taskId };
      }
    }
    const when = readViewingTime(rest, new Date());
    if (when && "at" in when) {
      const reply = await proposeViewing(viewingAsk, when.at, profile.waPhone!, lang);
      await stampSeen(viewingAsk.taskId, input.msgId, viewingAsk.listingId);
      return { reply, taskId: viewingAsk.taskId };
    }
    if (when) return { reply: askTimeMessage(lang), taskId: viewingAsk.taskId };
  }

  // A home's code ("K5808" from a TikTok post, or /find's "Check on WhatsApp"): a fresh chat that
  // searches like it, that home first. With a web ref too, the web chat's words come along.
  // A bare number answering the agent's own question ("budget?" → "6000") is that answer, not a home's
  // code; with a K, or in a chat with no question pending, it is the code (2026-11-06).
  const lastKind = current ? (((current.messages as unknown as AgentMessage[]) ?? []).findLast((m) => m.role === "agent") as { kind?: string } | undefined)?.kind : undefined;
  const bareNumber = /^#?\d{4,6}$/.test(rest.trim());
  const homeRef = bareNumber && (lastKind === "ask" || lastKind === "clarify") ? null : readHomeRef(rest);
  // A TikTok link names a home as a code does (tiktok-link.ts): Mkan's own post of it, or the broker's video.
  // 11-07: a viewer pasted one with "You posted this on ur TikTok" and got a generic search.
  const hasLink = homeRef == null && !!tiktokLink(rest);
  // By the post's id first, then by its account with the rent, size or area said beside it (ad-match.ts): a pasted ad
  // of another account that Mkan scraped is that home's pin (2026-11-29).
  const ad = hasLink ? await resolveTikTokAd(rest).catch(() => null) : null;
  const linkedHome = ad?.home ?? null;
  // The 2-digit code a TikTok card shows when TIKTOK_SHORT_CODE is on ("72", "no 72"): a live home, read only when the
  // whole message is that code, and never as the answer to the agent's own question (home-ref.ts, 2026-11-30).
  const shortHome = homeRef == null && !hasLink ? await homeForShortCode(rest, { answering: lastKind === "ask" || lastKind === "clarify" }) : null;
  const refHome = homeRef ? await homeForRef(homeRef) : shortHome ? shortHome : linkedHome ? await homeForRef(linkedHome) : null;
  // A link to no home Mkan knows: never "no code". It says the ad isn't ours yet, shows homes like it (the turn below,
  // with that line in front) and offers to ask that broker; with no area to search, it asks for the area and budget.
  const beside = hasLink && !refHome ? withoutTikTokLink(rest) : "";
  const notOursArea = hasLink && !refHome ? (hintsFromWords(beside).area ?? ad?.area ?? null) : null;
  if (hasLink && !refHome && !beside && !notOursArea) {
    if (current) await stampSeen(current.id, input.msgId, 0);
    return { reply: notWithUsText(lang), taskId: current?.id ?? null };
  }
  const adLead = hasLink && !refHome ? notWithUsText(lang, notOursArea) : null;
  const withLead = <T extends WaResult>(res: T): T => (adLead && "reply" in res && res.reply ? { ...res, reply: `${adLead}\n\n${res.reply}` } : res);
  if (refHome) current = null;
  // The chat's agency, set once on its first message: the licensed broker of the home named, or the page's own.
  const agency = tokenAgency ?? (refHome ? await agencyForHome(refHome.id).catch(() => null) : null);
  const refSource: RefSource | null = refHome ? (linkedHome ? "tiktok" : refSourceOf(restMarked, ref)) : null;
  if (refHome) await db.agentProfile.updateMany({ where: { id: profile.id, firstRef: null, firstSource: refSource }, data: { firstRef: refHome.id } }).catch(() => {});

  // A digit answers the last numbered question.
  // A ref's prefilled words are ours, not the tenant's: the web chat's own words run instead.
  let text = ref && !refHome ? "" : rest;
  // The turn reads words, not a URL: what was said beside the link, else the home's own code.
  // A short code reads as the home's own K code, so "72" is never taken for a budget.
  if (shortHome) text = `K${shortHome.id}`;
  if (hasLink) text = withoutTikTokLink(text) || (linkedHome ? `K${linkedHome}` : notOursArea ? `homes in ${notOursArea}` : text);
  // The conversational driver (driver.ts, MKAN_DRIVER=on): one Claude turn holds the chat. A web hand-off, a first
  // message that is not about a home and a driver that cannot run fall through to the Phase 1 path below, unchanged.
  // Not a tenant (selling, offering services, a landlord with a home to rent out): one polite line, no budget question, no search.
  // Not when homes were already shown to them: that is a tenant's chat.
  const notTenant = !ref && !refHome && !(current && shownHomes(current.messages as unknown as AgentMessage[])) ? notATenant(text) : null;
  if (notTenant) {
    const line = notTenantText(lang, notTenant);
    const lastSaid = current ? ([...(current.messages as unknown as AgentMessage[])].reverse().find((m) => m.role === "agent") ?? null) : null;
    await noteHandoff(input.msgId, "not-a-tenant");
    if (current) await stampSeen(current.id, input.msgId, 0);
    // One polite line, once: a second message from the same seller is not answered again this week.
    if ((lastSaid && (lastSaid as { text?: string }).text === line) || (!tiktok && (await saidHelloLately(digits)))) return { reply: null, why: "empty" };
    await noteHello(digits);
    return { reply: line, taskId: current?.id ?? null };
  }
  const strangerLike = !current && !ref && !refHome && firstMessageKind(text) === "other";
  const offTopicLike = !!current && !ref && !refHome && personAfterHello(text, current.messages as unknown as AgentMessage[]);
  if (driverOn && !ref && (talkOn || meetsOn || (!strangerLike && !offTopicLike))) {
    const res = await driveTurn({
      profile,
      viewer,
      digits,
      current,
      // The home's own rent is a yardstick, never the tenant's budget: it stays out of the brief (ref-budget-pure.ts).
      message: { role: "user", text, at: new Date().toISOString(), wa: input.msgId, ...(agency ? { agency } : {}), ...(refHome ? { filters: withoutListingBudget(refHome.filters), pin: refHome.id } : {}) },
      lang,
      refSource: refSource ?? refSourceOf(restMarked, ref),
      refHome,
      onAnswering: input.onAnswering,
    });
    if (res.kind === "busy") return { reply: null, why: "busy" };
    if (res.kind === "reply") {
      if (refHome) await db.agentTask.updateMany({ where: { id: res.taskId, refListingId: null }, data: { refListingId: refHome.id, refSource } }).catch(() => {});
      return withLead({ reply: res.reply, taskId: res.taskId, media: res.media });
    }
    console.log(`[wa] driver fell back to the pipeline: ${res.why}`);
    if (talkOn) return answerTalk();
  }
  if (current) {
    const view = await loadTask(viewer, current.id);
    const pick = readPick(rest, view, d);
    if (pick?.kind === "check") {
      const item = view!.shortlist.find((s) => s.id === pick.listingId)!;
      const taskId = current.id;
      input.onAnswering?.();
      // They like this home: each gets the other's number now (#175). Where that cannot be, the check below answers as before.
      const swapped = await exchangeNumbers({ taskId, listingId: pick.listingId, tenant: me, lang }).catch(() => null);
      if (swapped) {
        await stampSeen(taskId, input.msgId, pick.listingId);
        return { reply: swapped, taskId };
      }
      // A check that threw (a dropped connection, usually) is tried once more before the tenant hears of it.
      const ask = (): Promise<AskOutcome | null> => askAvailabilityFor(taskId, pick.listingId).catch(() => null);
      let res = await ask();
      if (!res) {
        await sleep(1_500);
        res = await ask();
      }
      // The turn that showed the homes is still writing: the next pass takes this pick (never refused).
      if (res?.why === "busy") return { reply: null, why: "busy" };
      await stampSeen(taskId, input.msgId, pick.listingId);
      const title = scrubTitle(item.title);
      // A broker already said yes: the pick is "I want to see it" — the deal sheet and "when can you come?".
      if (res?.why === "confirmed") {
        const sheet = await dealSheetFor(taskId, pick.listingId);
        if (sheet) return { reply: sheet, taskId };
        // No sheet to write (a tenant who said STOP, then picked a home): the question itself, and its window.
        await openViewingAsk(profile.waPhone ?? `+${digits}`, taskId, pick.listingId).catch(() => {});
        await handPickToPerson(taskId, item, "no-sheet").catch(() => {});
        return { reply: checkText(lang, "confirmed", title), taskId };
      }
      const why = res?.why;
      const outcome: CheckOutcome | null = res?.asked ? (res.slow ? "slow" : "asked") : why === "handed" || why === "already" || why === "taken" || why === "unreachable" || why === "host" ? why : null;
      // Two failed checks: the tenant is asked to send the number again — never a promise nobody keeps
      // (2026-11-08), and since 2026-11-14 never "a person will reply" either.
      if (!outcome) await handPickToPerson(taskId, item, "check-failed").catch(() => {});
      const said = checkText(lang, outcome ?? "retry", title, outcome === "host" ? markedLink(`${rwandaAppUrl()}${item.path}`, CHAT_SOURCE) : null);
      // While the broker is asked, the tenant is asked when: their silence holds nothing up (pick-time.ts).
      const when = pickWaits(outcome) ? await askTimeAtPick(profile.waPhone ?? `+${digits}`, taskId, item.id, lang).catch(() => null) : null;
      return { reply: when ? `${said}\n\n${when}` : said, taskId };
    }
    if (pick?.kind === "askAround") {
      const result = await askAround(current.id).catch(() => ({ asked: 0, handed: false }));
      await stampSeen(current.id, input.msgId, 0);
      return { reply: askAroundText(lang, result), taskId: current.id };
    }
    if (pick?.kind === "text") text = pick.text;
    // A bare yes / ok / 👍 under homes, with no question pending: which one? (It used to re-run the search.)
    if (!pick && !refHome && view && lastAgent(view)?.kind === "shortlist" && view.shortlist.length > 0 && isBareYes(rest)) {
      await stampSeen(current.id, input.msgId, 0);
      const sent = await sentLinesFor(digits, current.id);
      const which = whichOneText(lang, Math.min(MAX_HOMES, view.shortlist.length));
      // The same "which one?" twice reads as a machine: the second time it is a light follow-up, written for this chat.
      return { reply: isRepeat(which, sent) ? await tenantNotice("followUp", {}, { phone: digits, taskId: current.id, lang, lastMessage: rest, sent }) : which, taskId: current.id };
    }
  }

  // The web chat a ref names: its words and search come along to this phone's new chat.
  let seed: { messages: AgentMessage[]; requirements: Prisma.JsonValue } | undefined;
  if (ref) {
    const web = await db.agentTask.findUnique({ where: { id: ref }, select: { messages: true, requirements: true, updatedAt: true, profile: { select: { waPhone: true } } } });
    // Only a web chat (or this phone's own) carries over: another phone's WhatsApp chat never does, whoever
    // learns its id (2026-11-06).
    const ownChat = !web?.profile?.waPhone || web.profile.waPhone === `+${digits}`;
    if (web && ownChat && Date.now() - web.updatedAt.getTime() < REF_MAX_AGE_MS) {
      const words = ((web.messages as unknown as AgentMessage[]) ?? []).filter((m) => m.role === "user");
      seed = { messages: words.slice(0, -1), requirements: web.requirements };
      if (!text) text = (words.at(-1) as { text?: string } | undefined)?.text ?? "";
    }
  }
  if (!text) text = raw;

  // A new chat that is neither about a home nor a hello is likely someone who knew this number before it
  // was Mkan's: a person answers it, never the agent.
  // Since 2026-11-14 they hear who this is, once a week per number (`hello:<digits>`), instead of silence:
  // a tenant whose opener the rules could not place got nothing at all. A number on Abdout's own list
  // never reaches here (the `personal` gate above), and after that one line the agent stays quiet again.
  const stranger = !current && !ref && !refHome && firstMessageKind(text) === "other";
  const offTopic = !!current && !ref && !refHome && personAfterHello(text, current.messages as unknown as AgentMessage[]);
  if (stranger || offTopic) {
    await noteHandoff(input.msgId, stranger ? "not-about-a-home" : "after-hello");
    const who = profile.waPhone ?? "a number";
    const known = profile.waPhone ? `\nIf this is someone you know: \`pnpm wa:personal add ${profile.waPhone}\`` : "";
    // A TikTok DM always gets the line back: nobody at Mkan watches that inbox, so "stay quiet" would be silence.
    if (!personal && (tiktok || !(await saidHelloLately(digits)))) {
      await noteHello(digits);
      await postSlackCard(`💬 ${who} wrote, not about a home — the agent said who Mkan is and asked what they are looking for:\n> ${text.slice(0, 300)}${known}`).catch(() => {});
      if (current) await stampSeen(current.id, input.msgId, 0);
      return { reply: helloText(lang), taskId: current?.id ?? null };
    }
    // Said who Mkan is this week: small talk still gets a short human line that steers to a home, never silence.
    await postSlackCard(`💬 ${who} wrote again, not about a home — the agent answered with a short line; take over if it is for you:\n> ${text.slice(0, 300)}${known}`).catch(() => {});
    if (current) await stampSeen(current.id, input.msgId, 0);
    return { reply: smallTalkText(lang, text), taskId: current?.id ?? null };
  }
  // A thank-you after the homes went out gets a line back, not the same homes again (11-01: "Thank you" got six).
  if (current && !ref && !refHome && isThanks(text) && shownHomes(current.messages as unknown as AgentMessage[])) {
    await stampSeen(current.id, input.msgId, 0);
    return { reply: thanksText(lang), taskId: current.id };
  }
  // Under the homes, a message that moves nothing about the search gets what it asked for, never the
  // same homes again (2026-11-02): "How are you", "?", "What is this", "Can we meet now" and "Are you
  // still available?" each re-sent six (10-26..11-01). whatsapp-format.ts afterHomesKind.
  const said = current?.messages as unknown as AgentMessage[] | undefined;
  if (current && !ref && !refHome && shownHomes(said)) {
    const kind = afterHomesKind(text);
    if (kind !== "search") {
      await stampSeen(current.id, input.msgId, 0);
      const last = [...(said ?? [])].reverse().find((m): m is Extract<AgentMessage, { kind: "shortlist" }> => m.role === "agent" && m.kind === "shortlist");
      const n = Math.min(MAX_HOMES, last?.count ?? MAX_HOMES);
      if (kind === "person") {
        // Anything the rules cannot place ("does the first one have water?", "do you have a video?",
        // "sure, I will update you"): the writer answers it from the shown homes' facts (writer.ts
        // writeHomeAnswer). It was "Okay, I've asked {rep} to reply to you here" and a #mkan card — six in
        // nine days, none answered (2026-11-14).
        input.onAnswering?.();
        const view = await loadTask(viewer, current.id);
        const shown = (view?.shortlist ?? []).slice(0, MAX_HOMES);
        const facts = writerFacts({ lang: panelLocale(lang), requirements: EMPTY_REQUIREMENTS, relaxed: [], shortlist: shown, confirmedIds: (await brokerVerdicts(shown.map((s) => s.id))).fresh });
        const samples: RwSample[] = [];
        const written = shown.length > 0 && (await canAnswer(lang).catch(() => false)) ? await writeHomeAnswer(text, facts, undefined, undefined, (x) => samples.push(x)).catch(() => null) : null;
        void noteRwSamples(current.id, samples);
        if (!written) {
          // Counted, and #mkan hears what it was — a note for the weekly read, not a task: the tenant was answered.
          await noteHandoff(input.msgId, "under-homes-unsure");
          await postSlackCard(`💬 ${profile.waPhone ?? "a number"} wrote under their homes and the assistant could not place it; it asked them to pick a home or say what to change:\n> ${text.slice(0, 300)}`).catch(() => {});
        }
        return { reply: written ?? unsureText(lang), taskId: current.id };
      }
      const sent = await sentLinesFor(digits, current.id);
      let reply = kind === "check" ? whichOneText(lang, n) : kind === "visit" ? visitText(lang, n) : kind === "about" ? botText(lang, viewingRep()) : chatText(lang);
      if (kind === "visit") reply = withFreeViewing(reply, lang, sent);
      // Small talk and "which one?" never repeat a line already said in this chat: the follow-up is written fresh.
      if ((kind === "chat" || kind === "check") && isRepeat(reply, sent)) reply = await tenantNotice("followUp", {}, { phone: digits, taskId: current.id, lang, lastMessage: text, sent });
      return { reply, taskId: current.id };
    }
  }

  const message: Extract<AgentMessage, { role: "user" }> = {
    role: "user",
    text,
    at: new Date().toISOString(),
    wa: input.msgId,
    ...(agency ? { agency } : {}),
    ...(refHome ? { filters: refHome.filters, pin: refHome.id } : {}),
    // The web chat this one carries on: the broker's answer is marked there too (broker.ts applyAnswer).
    ...(seed && ref ? { origin: ref } : {}),
  };
  input.onAnswering?.();
  let appended = await appendUserMessage({ profileId: profile.id, userId: profile.userId, current, message, lang, seed, refSource: refSource ?? refSourceOf(restMarked, ref) });
  // The bridge sends one phone's messages in order, so "busy" is the tail of the last turn: wait for it,
  // then leave the message to the next poll (wa-tenant.ts gives its claim back) — never drop it.
  for (const until = Date.now() + BUSY_WAIT_MS; "busy" in appended && Date.now() < until; ) {
    await sleep(1_000);
    current = current ? await db.agentTask.findUnique({ where: { id: current.id }, select: { id: true, status: true, messages: true, updatedAt: true, locale: true } }) : null;
    appended = await appendUserMessage({ profileId: profile.id, userId: profile.userId, current, message, lang, seed, refSource: refSource ?? refSourceOf(restMarked, ref) });
  }
  if ("busy" in appended) return { reply: null, why: "busy" };
  const { taskId } = appended;
  // The chat a home code opened, and where the code came from: the first-share funnel's join to the post.
  if (refHome) await db.agentTask.updateMany({ where: { id: taskId, refListingId: null }, data: { refListingId: refHome.id, refSource } }).catch(() => {});

  return withLead(await answerWithTurn({ taskId, viewer, msgId: input.msgId, digits, d, lang, refHome, rest }));
}

/**
 * Run the turn on the message just taken in and say what it answered. Waits for the first reply — or the
 * deadline's error, which is an answer too — a little past the turn's deadline. Nothing written for THIS
 * message yet (a database slower than that) is "held": the chat's previous reply is never sent in its place
 * (2026-11-08); the claim stays and the next pass sends this turn's reply.
 */
async function answerWithTurn(a: {
  taskId: string;
  viewer: Viewer;
  msgId: string;
  digits: string;
  d: WaDict;
  lang: WaLang;
  refHome?: { id: number; taken?: boolean } | null;
  rest?: string;
}): Promise<WaResult> {
  const turn = startTurn(a.taskId);
  const done = turn.done.catch(() => {});
  await Promise.race([turn.shown, sleep(TURN_WAIT_MS)]);
  const view: AgentTaskView | null = await loadTask(a.viewer, a.taskId);
  if (!view) return { reply: a.d.reply.error ?? "", taskId: a.taskId };
  const stand = takenIn(view.messages, a.msgId);
  if (stand === "unanswered") return { reply: null, why: "held", done };
  if (stand !== "replied" && stand !== "errored") return { reply: null, why: "duplicate", done };
  if (view.demand && !view.demand.optedIn) await optInDemand(a.taskId, `+${a.digits}`).catch(() => {});
  // "I'd like to view K1234" (the /find card's "Book the viewing on WhatsApp") on a home a broker already
  // said yes to: straight to the viewing, not "reply 1 to check" (2026-11-06).
  const refHome = a.refHome;
  if (refHome && a.rest && wantsViewing(a.rest) && view.shortlist.find((s) => s.id === refHome.id)?.availability === "confirmed") {
    await done;
    const sheet = await dealSheetFor(a.taskId, refHome.id);
    if (sheet) return { reply: sheet, taskId: a.taskId };
  }
  const reply = formatWhatsApp(view, a.d, a.lang, chatLink(a.taskId, a.lang), rwandaAppUrl());
  // The home a code named is a like (#175): the same exchange the driver does, for a turn the driver could not run.
  if (refHome && !refHome.taken) {
    const swapped = await exchangeNumbers({ taskId: a.taskId, listingId: refHome.id, tenant: `+${a.digits}`, lang: a.lang }).catch(() => null);
    if (swapped) return { reply: swapped, taskId: a.taskId, done, media: homeMedia(view, a.lang, rwandaAppUrl()).slice(0, 1) };
  }
  // "Check K1234 for me" is a pick too (run.ts): the same time question rides on its answer.
  const last = view.messages.findLast((m) => m.role === "agent") as { checked?: string; pin?: { id: number } } | undefined;
  const when = last?.pin && pickWaits(last.checked) ? await askTimeAtPick(`+${a.digits}`, a.taskId, last.pin.id, a.lang).catch(() => null) : null;
  return { reply: when ? `${reply}\n\n${when}` : reply, taskId: a.taskId, done, media: homeMedia(view, a.lang, rwandaAppUrl()) };
}

/**
 * A pick of a home a broker already said yes to, as this message's reply: until 10 deals are paid, the
 * intro (the broker agrees Mkan's terms, then the numbers go — deal-intro.ts); after that, the deal
 * sheet (deal.ts prepareDealSheet opens the "when can you come?" window).
 */
async function dealSheetFor(taskId: string, listingId: number): Promise<string | null> {
  const task = await db.agentTask.findUnique({ where: { id: taskId }, select: { id: true, locale: true, shortlist: true, profile: { select: { waPhone: true } } } });
  if (!task) return null;
  if ((await introMode().catch(() => "relay" as const)) === "intro") {
    const res = await startIntro([task], listingId, null, { replyTo: task.id, typed: false }).catch(() => ({ started: false, reply: null }));
    if (res.started) return res.reply;
  }
  const sheet = await prepareDealSheet(task, listingId);
  return sheet?.body ?? null;
}

/** The homes of the last list the tenant was sent (the driver notes them on its message); [] in a chat from before that. */
function lastShownIds(messages: AgentMessage[]): number[] {
  const m = messages.findLast((x) => x.role === "agent" && "shownIds" in x && !!x.shownIds?.length);
  return m && "shownIds" in m ? m.shownIds ?? [] : [];
}

/** A digit that ran no turn is kept as a silent trace row, so a retried webhook does not ask the broker twice. */
const stampSeen = (taskId: string, msgId: string, listingId: number) => appendTaskEvent(taskId, "card_opened", "done", { listingId, wa: msgId });

/** STOP from a tenant: the bridge stops answering them, and no search alerts this number again. */
export async function silenceTenant(phone: string): Promise<void> {
  await db.tenantRequest.updateMany({ where: { phone: `+${waDigits(phone)}` }, data: { phone: null, optInAt: null } });
}
