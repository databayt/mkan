import "server-only";

import { Prisma } from "@prisma/client";

import { viewingTimeKey, type ViewingTimeAsk } from "@/components/agent/viewing-loop-pure";
import { db } from "@/lib/db";

import { ALERT_LABEL } from "../../../scripts/wa/outbox-pure";
import { REAL_PERSON } from "./team";
import { ASK_WINDOW_MS, buildAskBoard, type AskBoard, type AskChat, type AskHome, type AskSignal, type LineSend } from "./viewing-asks-pure";
import { followUpLang } from "./viewing-followup";

const iso = (v: unknown): string | null => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null);
const digits = (p: string) => p.replace(/\D/g, "");
const TIME_PREFIX = viewingTimeKey("");
/** viewing-loop.ts brokerLabel: the lines that put a time to the broker, the first ask and its chase. */
const TIME_ASK_LABELS = ["auto-viewing-ask:", "auto-viewing-chase:"];

/** Reads only, for an admin (page.tsx): the rows carry phone numbers and are never cached. */
export async function loadViewingAsks(now = new Date()): Promise<AskBoard> {
  const from = new Date(now.getTime() - ASK_WINDOW_MS);
  const [events, states, yes, sends] = await Promise.all([
    db.agentEvent.findMany({ where: { kind: "viewing_proposed", createdAt: { gte: from } }, select: { taskId: true, createdAt: true, payload: true } }),
    db.waState.findMany({
      where: { OR: [{ key: { startsWith: "viewing-ask:" } }, { key: { startsWith: TIME_PREFIX } }, { key: { startsWith: "decision:" } }, { key: "tenant-stop" }] },
      select: { key: true, value: true },
    }),
    // A tenant who joined another's ask has no respondedAt of their own: their yes is the row's.
    db.brokerRequest.findMany({
      where: { status: "AVAILABLE", taskId: { not: null }, OR: [{ respondedAt: { gte: from } }, { respondedAt: null, createdAt: { gte: from } }] },
      select: { taskId: true, listingId: true, respondedAt: true, createdAt: true },
    }),
    db.outboundMessage.findMany({
      where: { createdAt: { gte: from }, OR: [{ label: ALERT_LABEL.dealSheet }, ...TIME_ASK_LABELS.map((l) => ({ label: { startsWith: l } }))] },
      select: { to: true, label: true, body: true, status: true, createdAt: true },
    }),
  ]);
  const signals: AskSignal[] = [];
  for (const e of events) {
    const p = e.payload as { listingId?: number; at?: unknown } | null;
    // An offer of two slots carries no `at`: only a time the tenant named is a pick.
    const time = iso(p?.at);
    if (p?.listingId && time) signals.push({ source: "pick", taskId: e.taskId, listingId: p.listingId, heardAt: e.createdAt.toISOString(), time, by: "tenant" });
  }
  for (const y of yes) signals.push({ source: "broker-yes", taskId: y.taskId!, listingId: y.listingId, heardAt: (y.respondedAt ?? y.createdAt).toISOString(), time: null });
  const stopped = new Set<string>();
  for (const s of states) {
    if (s.key === "tenant-stop") {
      for (const p of Array.isArray(s.value) ? s.value : []) if (typeof p === "string") stopped.add(digits(p));
    } else if (s.key.startsWith("viewing-ask:")) {
      const v = s.value as { taskId?: string; listingId?: number; at?: unknown; proposedAt?: unknown; wanted?: unknown; offered?: unknown; offeredBy?: string } | null;
      const heardAt = iso(v?.at);
      if (!v?.taskId || !v.listingId || !heardAt || Date.parse(heardAt) < from.getTime()) continue;
      const named = iso(v.wanted) ?? iso(v.proposedAt);
      signals.push({ source: "tenant-ask", taskId: v.taskId, listingId: v.listingId, heardAt, time: named ?? iso(v.offered), by: named ? "tenant" : "offer", withTenant: !named && v.offeredBy === "broker" });
    } else if (s.key.startsWith(TIME_PREFIX)) {
      for (const a of (Array.isArray(s.value) ? s.value : []) as unknown as ViewingTimeAsk[]) {
        const heardAt = iso(a?.askedAt);
        if (!a?.taskId || !heardAt || Date.parse(heardAt) < from.getTime()) continue;
        const counter = a.stage === "tenant";
        signals.push({ source: "broker-time", taskId: a.taskId, listingId: a.listingId, heardAt, time: iso(a.at), by: counter ? "offer" : "tenant", withTenant: counter });
      }
    }
  }
  // Unanswered one-tap decisions, however old: the ones left behind are counted, not hidden.
  const decisions = states
    .filter((s) => s.key.startsWith("decision:"))
    .map((s) => s.value as { promptId?: string; kind?: string; createdAt?: string; decision?: string; consumedAt?: string; params?: { task?: string; listing?: number; at?: string } } | null)
    .filter((d) => d?.kind === "deal.book" && !d.decision && !d.consumedAt && d.params?.task && d.params.listing);
  const onPage = new Set(
    decisions.length
      ? (await db.sprintPrompt.findMany({ where: { id: { in: decisions.map((d) => d!.promptId!) }, status: "blocked", sprint: { status: { not: "closed" } } }, select: { id: true } })).map((p) => p.id)
      : [],
  );
  for (const d of decisions) {
    const p = d!.params!;
    // The action's time is Kigali wall-clock ("YYYY-MM-DD HH:MM").
    const t = p.at ? new Date(/Z$/.test(p.at) ? p.at : `${p.at.replace(" ", "T")}+02:00`) : null;
    signals.push({ source: onPage.has(d!.promptId!) ? "decision" : "tenant-ask", taskId: p.task!, listingId: p.listing!, heardAt: iso(d!.createdAt) ?? now.toISOString(), time: t && !Number.isNaN(t.getTime()) ? t.toISOString() : null, by: "tenant" });
  }

  const taskIds = [...new Set(signals.map((s) => s.taskId))];
  if (taskIds.length === 0) return { open: [], notReal: [] };
  const [tasks, real, requests, visits] = await Promise.all([
    db.agentTask.findMany({ where: { id: { in: taskIds } }, select: { id: true, locale: true, profileId: true, profile: { select: { waPhone: true } }, demand: { select: { phone: true } } } }),
    db.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT t.id FROM "AgentTask" t LEFT JOIN "AgentProfile" p ON p.id = t."profileId" WHERE t.id IN (${Prisma.join(taskIds)}) AND ${REAL_PERSON}`),
    db.brokerRequest.findMany({ where: { taskId: { in: taskIds } }, orderBy: { createdAt: "asc" }, select: { taskId: true, listingId: true, status: true } }),
    db.listingVisit.findMany({ where: { taskId: { in: taskIds }, outcome: { in: ["Scheduled", "Completed"] } }, select: { taskId: true, listingId: true } }),
  ]);
  const isReal = new Set(real.map((r) => r.id));
  const chats = new Map<string, AskChat>(
    tasks.map((t) => {
      const phone = t.profile?.waPhone ?? t.demand?.phone ?? null;
      return [t.id, { person: phone ? digits(phone) : (t.profileId ?? t.id), real: isReal.has(t.id), phone, lang: followUpLang(t.locale), stopped: !!phone && stopped.has(digits(phone)) }];
    }),
  );
  const homes = new Map<string, AskHome>();
  const home = (taskId: string, listingId: number) => {
    const k = `${taskId}:${listingId}`;
    const h = homes.get(k) ?? { taskId, listingId, broker: null, booked: false };
    homes.set(k, h);
    return h;
  };
  // Oldest first, so the newest broker answer for a chat and home is the one kept.
  for (const r of requests) home(r.taskId!, r.listingId).broker = r.status;
  for (const v of visits) home(v.taskId!, v.listingId).booked = true;
  // A time ask names its home in the label ("auto-viewing-ask:7266"), a deal sheet in its words ("(K7266)").
  const lineSends: LineSend[] = sends.flatMap((m) => {
    const sheet = m.label === ALERT_LABEL.dealSheet;
    const id = Number(sheet ? m.body.match(/\(K(\d+)\)/)?.[1] : m.label?.split(":")[1]);
    return id ? [{ listingId: id, to: sheet ? digits(m.to) : null, at: m.createdAt.toISOString(), sent: m.status === "SENT" || m.status === "QUEUED" }] : [];
  });
  return buildAskBoard(signals, chats, [...homes.values()], now, lineSends);
}
