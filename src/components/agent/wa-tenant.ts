import "server-only";

/**
 * Tenants on WhatsApp → the rental agent, inside the container.
 *
 * The webhook (instant) and the outbox poll (every 2 min, the fallback) both
 * call `answerTenant`: it applies the guardrails (scripts/wa/tenant-pure.ts),
 * shows "typing…", runs the turn in-process (whatsapp-chat.ts) and sends the
 * reply. The turn dedupes by message id, so the two paths answer once.
 */
import { addressList, botSentTo, homesListed, humanAtAny, humanChatBeforeBot, joinBurst, planBurst, stoppedAt, type BurstLine, langOfWords, LATE_AFTER_MS, MAX_AGE_MS, mediaEnabled, MEDIA_NUDGE_MS, REPEAT_WINDOW_MS, repeatsLast, saidJustNow, showsAHome, tenantDecision, textHash, type Sent, type TenantDecision } from "../../../scripts/wa/tenant-pure";
import { db } from "@/lib/db";
import { sendMedia, sendPresence, sendText } from "@/lib/whatsapp/evolution";
import { contactKind, kindAct } from "./contact-kind";
import { isPersonal, markPersonal } from "./personal";
import { readRepWord, repDigits } from "./rep-word-pure";
import { testPhones } from "./broker-sends";
import { addToList, CLAIM_STALE_MS, claimMessage, holdReply, lidOfPhone, MAX_ANSWER_TRIES, mutateState, readClaims, readState, releaseMessage, removeFromList, settleMessage, writeState } from "./wa-state";
import { handleTenantWhatsApp, silenceTenant } from "./whatsapp-chat";
import { sameHomesText } from "./whatsapp-format";
import { phrase } from "./phrasebook-pure";
import { noteSentLine } from "./notice";
import { langFor } from "./prefer-lang";
import type { Lang } from "./language";
import { followTikTokLine, lateLine, startLine, typePleaseLine } from "./tenant-lines-pure";
import { BUBBLE_GAP_MS, humanDelayOn, typingDelayMs } from "./typing-pure";
import { pickHomeMedia } from "./wa-media-pure";
import { postSlackCard } from "./whatsapp";

const SENT_KEEP = 2000;

/** An echo of the same words this soon after sending is the agent's own, not a person typing. */
const ECHO_WINDOW_MS = 120_000;

/**
 * The agent's own message ids — so the echo of a reply is not mistaken for a person typing. Called
 * with the text before a send (no id yet) and with the id after: a slow send's echo used to arrive
 * first, look like a person taking over, and mute the agent in that chat for 12 h (2026-11-06).
 */
export async function recordSent(phone: string, id: string | undefined, text?: string, media = false): Promise<void> {
  if (!id && !text) return;
  // The words themselves, a few per number, so the next notice is written knowing what was said (notice.ts).
  if (text && !media) await noteSentLine(phone, text);
  const entry = { id: id ?? "", phone, at: new Date().toISOString(), ...(text ? { h: textHash(text) } : {}), ...(media ? { m: true as const } : {}) };
  await mutateState<Sent>("tenant-sent", [], (sent) => [...sent, entry].slice(-SENT_KEEP));
}

/** A fromMe message in a tenant chat: ours, or a person at Mkan taking over. */
export async function noteFromMe(phone: string, id: string | undefined, at: Date, text?: string, lid?: string | null): Promise<void> {
  const sent = await readState<Sent>("tenant-sent", []);
  if (!id || sent.some((s) => s.id === id)) return;
  if (text) {
    const h = textHash(text);
    const mine = addressList({ phone, lid });
    if (sent.some((s) => mine.includes(s.phone) && s.h === h && Math.abs(new Date(s.at).getTime() - at.getTime()) < ECHO_WINDOW_MS)) return;
  }
  await mutateState<Record<string, string>>("tenant-human", {}, (human) =>
    !human[phone] || new Date(human[phone]!).getTime() < at.getTime() ? { ...human, [phone]: at.toISOString() } : human,
  );
}

/** One phone's messages run in order: a second message waits for the first reply. */
const chains = new Map<string, Promise<unknown>>();

/** The language to answer a guardrail in: what the tenant just wrote says it, else the chat's last turn. */
async function chatLocale(phone: string, text: string): Promise<Lang> {
  const said = langOfWords(text);
  if (said) return said;
  const task = await db.agentTask.findFirst({ where: { profile: { waPhone: `+${phone}` } }, orderBy: { updatedAt: "desc" }, select: { locale: true } }).catch(() => null);
  // The person's stored language first (prefer-lang.ts), then what the words say, then the chat's own.
  return langFor({ address: phone, text, task });
}

/** One line from the line itself (not a turn): held first so a failed send is re-sent, never lost. */
async function sendLine(m: TenantMessage, text: string, tries: number): Promise<void> {
  await holdReply(m.msgId, text, tries);
  await recordSent(m.phone, undefined, text);
  const out = await sendText(m.phone, text);
  await recordSent(m.phone, out?.key?.id, text);
}

export interface TenantMessage {
  phone: string;
  text: string;
  msgId: string;
  sentAt: Date;
  /** A voice note, photo, location… (outbox-pure.ts isMedia): no words to read. */
  media?: boolean;
  /** The person's other address (`<id>@lid`), when the message carried it: STOP / human / personal checks read both. */
  lid?: string | null;
  /**
   * A burst (tenant-pure.ts joinBurst): `text` is every line joined, `msgId` the newest line (it carries the
   * claim) and these are the earlier lines' ids, settled with it.
   */
  folded?: string[];
}

/** A few seconds between photos: three images at once from a number this young reads as spam to WhatsApp. */
const PHOTO_GAP_MS = 2_500;

/**
 * The home's video or photos, sent the way a broker would, before the words. A caption only when the media has one
 * (a Phase 1 list); the driver's media has none, its message carries the facts. One that fails is skipped, never retried,
 * never the reason a reply is not sent.
 */
async function sendHomeMedia(phone: string, media: { url: string; caption: string; kind?: "image" | "video" }[]): Promise<number> {
  let sent = 0;
  for (const [i, item] of media.entries()) {
    try {
      if (i > 0) await new Promise((r) => setTimeout(r, PHOTO_GAP_MS));
      await recordSent(phone, undefined, item.caption, true);
      const out = await sendMedia(phone, { url: item.url, caption: item.caption, mediatype: item.kind === "video" ? "video" : "image" });
      await recordSent(phone, out?.key?.id, item.caption, true);
      sent += 1;
    } catch (err) {
      console.warn(`[wa] media to +${phone} not sent: ${(err as Error).message}`);
    }
  }
  return sent;
}

const log = (msg: string) => console.log(`[wa] ${msg}`);

export type TenantOutcome = TenantDecision | "error" | "sent" | "nothing" | "busy" | "held" | "duplicate";

/** A reply that could not be sent this long after it was written is handed to a person instead. */
const RESEND_WITHIN_MS = MAX_AGE_MS;

/**
 * Another run holds this message, or its own turn is still writing: the claim stays, and a pass looks
 * again once it can be taken over. Dynamic: wa-outbox imports this module.
 */
const lookAgainSoon = () => void import("./wa-outbox").then((o) => o.kickOutbox("held", CLAIM_STALE_MS + 15_000)).catch(() => {});
/** The next message from the same phone waits for this turn's tail (the writer, the broker ask) at most this long. */
const CHAIN_HOLD_MS = 60_000;

/**
 * Answer one tenant message (or skip it, saying why). Never throws.
 *
 * Each message is claimed once (wa-state.ts claimMessage): the webhook and the poll can both bring it,
 * and only one answers. A busy turn gives the claim back so the poll answers it a pass later; a run
 * that dies leaves it to be retried (MAX_ANSWER_TRIES, then a person); a reply that was written but
 * not sent is sent again — never lost, never twice. "busy", "held" and "error" are not final: the poll
 * must not mark that message seen (wa-outbox.ts).
 */
export function answerTenant(m: TenantMessage): Promise<TenantOutcome> {
  let hold: Promise<unknown> = Promise.resolve();
  /** Settle the claim — and the earlier lines of a burst, which no pass may answer again. */
  const settle = async () => {
    await settleMessage(m.msgId);
    for (const id of m.folded ?? []) await settleMessage(id).catch(() => {});
  };
  const run = async (): Promise<TenantOutcome> => {
    try {
      const claim = await claimMessage(m.msgId);
      if (!claim) return "duplicate";
      if (claim.mode === "held") {
        lookAgainSoon();
        return "held";
      }
      if (claim.mode === "resend") {
        if (Date.now() - new Date(claim.at).getTime() > RESEND_WITHIN_MS) {
          await settle();
          await postSlackCard(`⚠️ A reply to +${m.phone} could not be sent for ${Math.round(RESEND_WITHIN_MS / 3_600_000)} h — answer by hand:\n> ${claim.text.slice(0, 500).replace(/\n/g, "\n> ")}`).catch(() => {});
          log(`tenant +${m.phone} reply handed to a person after failed sends`);
          return "error";
        }
        await recordSent(m.phone, undefined, claim.text);
        const out = await sendText(m.phone, claim.text);
        await recordSent(m.phone, out?.key?.id, claim.text);
        await settle();
        log(`tenant +${m.phone} answered on a re-send (${claim.text.length} chars)`);
        return "sent";
      }
      if (claim.tries > MAX_ANSWER_TRIES) {
        await settle();
        await postSlackCard(`⚠️ The agent failed ${MAX_ANSWER_TRIES} times on a message from +${m.phone} — answer by hand:\n> ${m.text.slice(0, 500).replace(/\n/g, "\n> ")}`).catch(() => {});
        log(`tenant +${m.phone} handed to a person after ${MAX_ANSWER_TRIES} failed tries`);
        return "error";
      }
      // Mkan's person closing a step from their phone ("signed K5811", rep-word.ts): theirs, not a tenant's.
      // Only from the number in MKAN_REP_WHATSAPP; anything else they write goes the usual way, except a bare
      // "ok" to one of the line's own notices, which needs no answer. Read before anything that looks at who
      // the number is — so a number that is BOTH the rep's and on the team's test list still gets its words
      // (the test list only gates what reaches a broker, broker-sends.ts; nothing here reads it).
      const rep = repDigits();
      if (rep && m.phone === rep && !m.media) {
        const word = readRepWord(m.text);
        if (word) {
          const { applyRepWord } = await import("./rep-word");
          const text = await applyRepWord(word);
          await sendLine(m, text, claim.tries);
          await settle();
          log(`rep word: ${word.kind === "status" ? `${word.status} K${word.listingId}` : word.kind}`);
          return "sent";
        }
        if (/^(?:ok(?:ay)?|thanks|thank you|noted|👍|تمام|شكرا|شكراً)[\s.!]*$/iu.test(m.text.trim())) {
          await settle();
          return "nothing";
        }
      }
      const now = new Date();
      // Abdout's own contacts (personal.ts) never get a line from the agent: no "please type", no STOP
      // confirmation, no card. A text still reaches the handler, which answers only one about a home.
      // One person has two addresses (a phone and an @lid): the history is read under both (2026-11-22).
      const lid = m.lid ?? (await lidOfPhone(m.phone));
      const addrs = addressList({ phone: m.phone, lid });
      const [stopped, human, sent, personal] = await Promise.all([
        readState<string[]>("tenant-stop", []),
        readState<Record<string, string>>("tenant-human", {}),
        readState<Sent>("tenant-sent", []),
        isPersonal(m.phone, lid ? [lid] : []),
      ]);
      const hourAgo = now.getTime() - 3_600_000;
      // Mkan's own person writing from their phone is not a tenant: anything beyond a word the loop reads
      // (above) is theirs, never the agent's. A number on the team's test list still gets the agent, for the phone test.
      if (rep && m.phone === rep && !m.media && !(await testPhones().catch(() => new Set<string>())).has(m.phone)) {
        await settle();
        log(`tenant +${m.phone} is Mkan's own person — no agent reply`);
        return "skip-personal";
      }
      // A chat the line owner already lived in: a person talked there, long ago, and the agent never did.
      const humanAtPhone = humanAtAny(human, addrs);
      const personalChat =
        !personal &&
        humanChatBeforeBot({
          humanAt: humanAtPhone,
          now,
          botSentToPhone: botSentTo(sent, addrs),
          hasAgentChat: humanAtPhone ? (await db.agentTask.count({ where: { profile: { waPhone: `+${m.phone}` } } }).catch(() => 1)) > 0 : false,
        });
      if (personalChat) await markPersonal(m.phone, "a person talked in this chat before the agent did", lid ? [lid] : []);
      // Sent replies only (they carry an id): the pre-send echo marks would count every reply twice.
      const recent = sent.filter((s) => s.id && new Date(s.at).getTime() > hourAgo);
      const decisionInput = {
        text: m.text,
        sentAt: m.sentAt,
        now,
        stopped: stoppedAt(stopped, addrs),
        humanAt: humanAtPhone,
        phoneRepliesLastHour: recent.filter((s) => addrs.includes(s.phone)).length,
        lineRepliesLastHour: recent.length,
        media: m.media,
        personalChat: personalChat || undefined,
      };
      const decision = tenantDecision(decisionInput);
      // Who is this? The bot speaks only to someone about housing (contact-kind.ts, 2026-11-22): a friend, a vendor
      // and a bare greeter get no reply, no "please type", no card. Asked only when the turn would otherwise say
      // something; STOP and START (anyone may say them) were judged above and are untouched.
      if (!personal && (decision === "answer" || decision === "media" || decision === "skip-old")) {
        const read = await contactKind(m.phone, lid, m.text.split("\n"), { excludeIds: [m.msgId, ...(m.folded ?? [])] });
        const act = kindAct(read);
        if (act !== "answer") {
          await settle();
          log(`tenant +${m.phone} ${read.kind} (${read.why}) — silent`);
          if (act === "broker") void import("./wa-outbox").then((o) => o.kickOutbox("broker-message", 8_000)).catch(() => {});
          return "skip-kind";
        }
      }
      if (decision === "stop") {
        await addToList("tenant-stop", m.phone);
        await silenceTenant(m.phone);
        // One reply, so the tenant knows it worked and how to come back; then nothing until START.
        if (!personal) {
          await sendLine(m, phrase("stopConfirm", await chatLocale(m.phone, m.text)), claim.tries);
          await postSlackCard(`🛑 +${m.phone} said STOP — no replies or alerts until they send START:\n> ${m.text.slice(0, 200)}`).catch(() => {});
        }
        await settle();
        log(`tenant +${m.phone} said STOP — silenced`);
        return decision;
      }
      if (decision === "media") {
        const nudgeKey = `tmedia:${m.phone}`;
        const last = personal ? null : await readState<{ at?: string }>(nudgeKey, {});
        if (!last || (last.at && Date.now() - new Date(last.at).getTime() < MEDIA_NUDGE_MS)) {
          await settle();
          return "nothing";
        }
        // Once an hour per chat: "please type", in the language the chat was last in.
        await sendLine(m, typePleaseLine(await chatLocale(m.phone, m.text)), claim.tries);
        await writeState(nudgeKey, { at: new Date().toISOString() });
        await settle();
        log(`tenant +${m.phone} sent media — asked to type`);
        return "sent";
      }
      if (decision === "start") {
        // Back after a STOP: a welcome line, not a turn on the bare word (it read as "not about a home").
        await removeFromList("tenant-stop", m.phone);
        if (!personal) await sendLine(m, startLine(await chatLocale(m.phone, m.text)), claim.tries);
        await settle();
        log(`tenant +${m.phone} said START`);
        return personal ? "start" : "sent";
      }
      if (decision === "skip-old") {
        // Older than MAX_AGE_MS (an outage longer than that): a person answers, never silence.
        await settle();
        const hours = Math.round((now.getTime() - m.sentAt.getTime()) / 3_600_000);
        if (!personal && m.text.trim()) await postSlackCard(`⏳ +${m.phone} wrote ${hours} h ago and the line never answered — answer by hand:\n> ${m.text.slice(0, 400).replace(/\n/g, "\n> ")}`).catch(() => {});
        log(`tenant +${m.phone} skip-old (${hours} h)`);
        return decision;
      }
      if (decision !== "answer") {
        await settle();
        log(`tenant +${m.phone} ${decision}`);
        return decision;
      }
      const res = await handleTenantWhatsApp({ phone: m.phone, text: m.text, msgId: m.msgId, retry: claim.mode === "retry", onAnswering: () => void sendPresence(m.phone, 4_000).catch(() => {}) });
      if ("done" in res && res.done) hold = res.done;
      const media = "media" in res && res.media ? res.media : [];
      if (!res.reply) {
        const why = "why" in res ? res.why : "none";
        if (why === "busy") {
          // Not appended: the poll answers it once the last turn is done.
          await releaseMessage(m.msgId);
          log(`tenant +${m.phone} busy — left for the next pass`);
          return "busy";
        }
        if (why === "held") {
          // Taken in, its turn still writing: keep the claim; a pass sends this turn's reply.
          lookAgainSoon();
          log(`tenant +${m.phone} held — its turn is still writing`);
          return "held";
        }
        await settle();
        log(`tenant +${m.phone} no reply (${why})`);
        return "nothing";
      }
      // A message the line took long to reach (the webhook missed it, a restart): say sorry first.
      const late = now.getTime() - m.sentAt.getTime() > LATE_AFTER_MS;
      // "Sorry, just saw this." opens the same message as the answer (Track E), not a heading of its own.
      const body = late ? `${lateLine(await chatLocale(m.phone, m.text), m.phone)} ${res.reply}` : res.reply;
      // The first reply that shows homes points to the TikTok page, once per phone, ever; never to Abdout's own contacts.
      const followKey = `tfollow:${m.phone}`;
      const askFollow = !personal && (showsAHome(body) || (media.length > 0 && mediaEnabled())) && !(await readState<{ at?: string }>(followKey, {})).at;
      let plugged = askFollow;
      // A "same homes" line shows nothing new: no photo goes with it.
      let sameAsBefore = false;
      let reply = askFollow ? `${body}\n\n${followTikTokLine(await chatLocale(m.phone, m.text))}` : body;
      // The same words twice in a row read as a machine: an "Okay" after a status line got that line again
      // (11-07 and 11-12, three times in one chat). Said once; the second message needs no answer.
      const sentNow = await readState<Sent>("tenant-sent", []);
      if (saidJustNow(sentNow, m.phone, reply, Date.now())) {
        await settle();
        log(`tenant +${m.phone} not answered: the same reply went out under ${Math.round(REPEAT_WINDOW_MS / 60_000)} min ago`);
        return "nothing";
      }
      // The same words as the last message sent, at any gap in the chat's day: a list becomes the one-line
      // "same homes" answer, anything else stays unsent (…077: seven identical lists; …612: four "Happy to help").
      if (repeatsLast(sentNow, m.phone, reply, Date.now())) {
        const n = homesListed(reply);
        const loc = await chatLocale(m.phone, m.text);
        const alt = n > 0 ? sameHomesText(loc, n) : null;
        if (!alt || repeatsLast(sentNow, m.phone, alt, Date.now())) {
          await settle();
          log(`tenant +${m.phone} not answered: the last message sent was the same words`);
          return "nothing";
        }
        reply = alt;
        plugged = false;
        sameAsBefore = true;
      }
      await holdReply(m.msgId, reply, claim.tries);
      // Marked with the held reply: a failed send is re-sent with the line already in it.
      if (plugged) await writeState(followKey, { at: new Date().toISOString() });
      // The video or photos go first, like a broker sending the clip and then the words (MKAN_WA_MEDIA, on unless set
      // off); a media that fails to send costs nothing, the words still go. A Phase 1 list keeps its photos after it.
      const toSend = media.length && mediaEnabled() && !personal && !sameAsBefore ? pickHomeMedia(media, m.text) : [];
      const mediaFirst = toSend.length > 0 && toSend.every((x) => (x as { ready?: boolean }).ready);
      if (mediaFirst) {
        await sendHomeMedia(m.phone, toSend);
        await new Promise((r) => setTimeout(r, BUBBLE_GAP_MS));
      }
      // "typing…" for a moment scaled to the reply (about 1.5 to 6 s), counting what the turn already took.
      // Never for a late reply: it was already slow, and never minutes.
      if (humanDelayOn() && !late) {
        const wait = typingDelayMs(reply.length, Date.now() - now.getTime());
        if (wait > 0) {
          void sendPresence(m.phone, wait).catch(() => {});
          await new Promise((r) => setTimeout(r, wait));
        }
      }
      await recordSent(m.phone, undefined, reply);
      const out = await sendText(m.phone, reply);
      await recordSent(m.phone, out?.key?.id, reply);
      await settle();
      if (toSend.length && !mediaFirst) await sendHomeMedia(m.phone, toSend);
      log(`tenant +${m.phone} answered${late ? " late" : ""}${plugged ? " + TikTok follow line" : ""} (${reply.length} chars)`);
      return "sent";
    } catch (err) {
      // The claim stays: "working" goes stale and is retried, "reply" is re-sent.
      log(`tenant +${m.phone} failed: ${(err as Error).message}`);
      return "error";
    }
  };
  const next = (chains.get(m.phone) ?? Promise.resolve()).then(run, run);
  // The phone's next message waits for this turn to finish, not just for its first reply.
  const held = next.then(() => Promise.race([hold.catch(() => {}), new Promise((r) => setTimeout(r, CHAIN_HOLD_MS))]));
  chains.set(m.phone, held);
  void held.finally(() => {
    if (chains.get(m.phone) === held) chains.delete(m.phone);
  });
  return next;
}

/**
 * Answer a tenant's burst of lines with ONE turn (2026-11-22). The lines are whatever the webhook collected
 * (wa-state.ts addBurstLine) or the poll found unseen; ones an earlier turn already settled are dropped, the
 * rest are joined in order and the newest carries the claim — so each line is answered once, never lost, and
 * never twice (claimMessage). A run another turn is still on is "held"; the poll looks again.
 */
export async function answerTenantBurst(phone: string, lines: BurstLine[], extra: { lid?: string | null } = {}): Promise<TenantOutcome> {
  if (lines.length === 0) return "duplicate";
  const claims = await readClaims(lines.map((l) => l.id));
  const plan = planBurst(lines, claims, new Date(), CLAIM_STALE_MS);
  if (plan.kind === "none") return "duplicate";
  if (plan.kind === "held") {
    lookAgainSoon();
    return "held";
  }
  if (plan.kind === "resend-first") {
    // Its written reply goes out first, alone; the other lines are read on the next pass.
    const out = await answerTenant({ phone, text: plan.line.text, msgId: plan.line.id, sentAt: plan.line.sentAt, media: plan.line.media, lid: extra.lid });
    lookAgainSoon();
    return out;
  }
  const joined = joinBurst(plan.lines)!;
  return answerTenant({ phone, text: joined.text, msgId: joined.primary.id, sentAt: joined.sentAt, media: joined.text ? undefined : joined.media, lid: extra.lid, folded: joined.folded });
}
