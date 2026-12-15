import "server-only";

/**
 * Outbound WhatsApp for the rental agent.
 *
 * With `MKAN_WA_OUTBOX=1` every message is a row in `OutboundMessage`, which
 * the 2-minute cron drains through the shared bridge (wa-outbox.ts) under its
 * caps — a daily total, one message per broker per day, quiet hours — falling
 * back to a #mkan wa.me card after three failed tries.
 *
 * Without it (the line is not paired yet) a #mkan Slack card with a one-tap
 * wa.me link goes out at once, and outbox rows are still written as SKIPPED so
 * the funnel counts every ask.
 * Slack: SLACK_BOT_TOKEN + SLACK_HOME_CHANNEL (default #mkan).
 */
import type { OutboundKind } from "@prisma/client";
import { db } from "@/lib/db";
import { waLink } from "../../../scripts/crm/public-links";
import { isTtPhone } from "./tiktok-channel-pure";
import { queueTikTok } from "./tiktok-channel";

const DEFAULT_SLACK_CHANNEL = "C0BS2NZE2AY";

/** "queued": the Mac sends it; "manual": a person taps the wa.me link in #mkan. */
export type SendChannel = "queued" | "manual";

const outboxOn = () => process.env.MKAN_WA_OUTBOX?.trim() === "1";

export async function postSlackCard(text: string): Promise<void> {
  const token = process.env.SLACK_BOT_TOKEN?.trim();
  if (!token) {
    console.warn(`[agent] no SLACK_BOT_TOKEN — manual send not posted:\n${text}`);
    return;
  }
  // These cards are how a person learns a tenant needs them (a hand-off, a hidden number, a failed
  // reply): one retry, then a durable record (WaState slack-failed) instead of a lost line (2026-11-06).
  let error = "unreachable";
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1_500));
    const res = await fetch("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ channel: process.env.SLACK_HOME_CHANNEL?.trim() || DEFAULT_SLACK_CHANNEL, text, unfurl_links: false }),
    }).catch(() => null);
    const json = (await res?.json().catch(() => ({}))) as { ok?: boolean; error?: string } | undefined;
    if (json?.ok) return;
    error = json?.error ?? "unreachable";
  }
  console.error(`[agent] slack card lost after a retry: ${error}`);
  await import("./wa-state")
    .then(({ mutateState }) => mutateState<{ count?: number }>("slack-failed", {}, (v) => ({ count: (v.count ?? 0) + 1, at: new Date().toISOString(), error, text: text.slice(0, 300) })))
    .catch(() => {});
}

export interface Outgoing {
  kind: OutboundKind;
  to: string;
  body: string;
  /** Who it is for, on the Slack card: "@handle", an agency name, "tenant". */
  label: string;
  brokerId?: string | null;
  listingId?: number | null;
  tenantRequestId?: string | null;
  brokerRequestIds?: string[];
  tokenHash?: string | null;
}

/**
 * Send several messages. Queued for the Mac when the outbox is on; otherwise
 * one #mkan card carries every wa.me link, under `heading`.
 */
export async function sendMessages(all: Outgoing[], heading: string): Promise<SendChannel> {
  // A TikTok tenant (tiktok-channel-pure.ts: a pseudo number) is reached in the DM, never on WhatsApp: the
  // message waits in WaState `tt-outbox` for the Mac's `pnpm tt:inbox`. The one branch every later message
  // to a tenant passes — broker answers, viewings, deal sheets, follow-ups.
  const toTikTok = all.filter((m) => isTtPhone(m.to));
  if (toTikTok.length) await queueTikTok(toTikTok).catch((err) => console.warn(`[tiktok] outbox write failed: ${(err as Error).message}`));
  let messages = toTikTok.length ? all.filter((m) => !isTtPhone(m.to)) : all;
  if (messages.length === 0) return toTikTok.length || outboxOn() ? "queued" : "manual";
  const on = outboxOn();
  // The same words to the same person within a day are sent once (2026-12-15: "Viewing confirmed" went out twice in two
  // minutes, "still waiting" twice in one). A failed look-up never stops a message.
  const before = await db.outboundMessage
    .findMany({ where: { to: { in: messages.map((m) => m.to) }, status: { in: ["QUEUED", "SENT"] }, createdAt: { gte: new Date(Date.now() - 86_400_000) } }, select: { id: true, to: true, body: true } })
    .catch(() => [] as { id: string; to: string; body: string }[]);
  const sentAlready = new Set((before ?? []).map((r) => `${r.to}\n${r.body}`));
  const isNew = (m: Outgoing) => !sentAlready.has(`${m.to}\n${m.body}`);
  // A question left out still belongs to its requests: the one already sent carries them, so the answer finds them.
  for (const m of messages) {
    const same = !isNew(m) && m.brokerRequestIds?.length ? (before ?? []).find((r) => r.to === m.to && r.body === m.body) : null;
    if (same) await db.outboundMessage.update({ where: { id: same.id }, data: { brokerRequestIds: { push: m.brokerRequestIds } } }).catch(() => {});
  }
  messages = messages.filter(isNew);
  if (messages.length === 0) return on ? "queued" : "manual";
  await db.outboundMessage.createMany({
    data: messages.map((m) => ({
      kind: m.kind,
      to: m.to,
      body: m.body,
      label: m.label,
      brokerId: m.brokerId ?? null,
      ...(m.listingId ? { listingId: m.listingId } : {}),
      tenantRequestId: m.tenantRequestId ?? null,
      brokerRequestIds: m.brokerRequestIds ?? [],
      tokenHash: m.tokenHash ?? null,
      ...(on ? {} : { status: "SKIPPED" as const, error: "manual: slack card" }),
    })),
  });
  if (on) {
    // Sent in seconds by a pass in this process (the container), not at the next backstop tick. Imported
    // when needed: wa-outbox imports this file.
    void import("./wa-outbox").then((m) => m.kickOutbox("queued")).catch(() => {});
    return "queued";
  }
  const lines = messages.map((m) => `• *${m.label}* — ${waLink(m.to, m.body)}`);
  await postSlackCard(`:house: *${heading}* — tap to send on WhatsApp:\n${lines.join("\n")}`);
  return "manual";
}

/**
 * Send one message to a broker about homes already on Mkan (availability, a
 * chosen viewing time). Returns the lane it went through.
 */
export async function sendToBroker(phone: string, text: string, label: string, brokerRequestIds: string[] = []): Promise<SendChannel> {
  return sendMessages([{ kind: "BROKER_REQUEST", to: phone, body: text, label, brokerRequestIds }], `Rental agent → ${label}`);
}
