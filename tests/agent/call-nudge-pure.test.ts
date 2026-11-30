/**
 * A call to the Mkan line becomes one chat message (2026-11-30): the Evolution "call" payload is parsed, a missed call
 * is told from a ringing one, a caller is nudged at most once a day, and the words exist in five languages.
 */
import { describe, expect, it } from "vitest";
import {
  callsOf, langFromPhone, nudgeLangs, nudgeText, nudgeVerdict, NUDGE_GAP_MS, phoneOfJid, stepFor, STALE_CALL_MS,
  type NudgeFacts,
} from "@/components/agent/call-nudge-pure";

const NOW = Date.UTC(2026, 10, 30, 12, 0, 0);
const call = (o: Record<string, unknown> = {}) => ({
  event: "call",
  instance: "mkan",
  data: { chatId: "250788111222@s.whatsapp.net", from: "250788111222@s.whatsapp.net", id: "ABC123", date: new Date(NOW).toISOString(), offline: false, status: "offer", isVideo: false, isGroup: false, ...o },
});

describe("callsOf", () => {
  it("reads the Evolution v2 call payload", () => {
    expect(callsOf(call())).toEqual([{ id: "ABC123", from: "250788111222@s.whatsapp.net", chatId: "250788111222@s.whatsapp.net", status: "offer", isVideo: false, isGroup: false, at: NOW }]);
  });
  it("takes a list, and CALL in any case", () => {
    expect(callsOf({ ...call(), event: "CALL", data: [call().data, call({ id: "B" }).data] })).toHaveLength(2);
  });
  it("ignores other events and junk", () => {
    expect(callsOf({ event: "messages.upsert", data: call().data })).toEqual([]);
    expect(callsOf(null)).toEqual([]);
    expect(callsOf({ event: "call", data: { status: "offer" } })).toEqual([]);
  });
  it("flags groups and video, and an unknown status", () => {
    const [c] = callsOf(call({ isGroup: true, isVideo: true, status: "weird" }));
    expect(c).toMatchObject({ isGroup: true, isVideo: true, status: "unknown" });
    expect(callsOf(call({ from: "1203@g.us", chatId: "1203@g.us" }))[0]!.isGroup).toBe(true);
  });
});

describe("phoneOfJid", () => {
  it("returns digits for a phone jid, null for a lid or a group", () => {
    expect(phoneOfJid("250788111222@s.whatsapp.net")).toBe("250788111222");
    expect(phoneOfJid("250788111222:12@s.whatsapp.net")).toBe("250788111222");
    expect(phoneOfJid("1234@lid")).toBeNull();
    expect(phoneOfJid("1203@g.us")).toBeNull();
  });
});

describe("stepFor", () => {
  const at = NOW;
  it("waits on a ring, sends on missed or declined, remembers an answer", () => {
    expect(stepFor({ status: "offer", isGroup: false, at }, NOW)).toBe("wait");
    expect(stepFor({ status: "timeout", isGroup: false, at }, NOW)).toBe("send");
    expect(stepFor({ status: "reject", isGroup: false, at }, NOW)).toBe("send");
    expect(stepFor({ status: "accept", isGroup: false, at }, NOW)).toBe("mark-answered");
  });
  it("ignores groups, terminate, ringing and replays", () => {
    expect(stepFor({ status: "timeout", isGroup: true, at }, NOW)).toBe("ignore");
    expect(stepFor({ status: "terminate", isGroup: false, at }, NOW)).toBe("ignore");
    expect(stepFor({ status: "ringing", isGroup: false, at }, NOW)).toBe("ignore");
    expect(stepFor({ status: "timeout", isGroup: false, at: NOW - STALE_CALL_MS - 1 }, NOW)).toBe("ignore");
    expect(stepFor({ status: "timeout", isGroup: false, at: null }, NOW)).toBe("send");
  });
});

describe("nudgeVerdict", () => {
  const base: NudgeFacts = { phone: "250788111222", own: new Set(["250780984777"]), blocked: false, kind: null, lastNudgeAt: null, lastSentAt: null, answered: false, now: NOW };
  it("sends to a stranger", () => expect(nudgeVerdict(base)).toEqual({ send: true }));
  it("skips our own and team numbers, STOP-ers and brokers", () => {
    expect(nudgeVerdict({ ...base, own: new Set(["250788111222"]) })).toEqual({ send: false, why: "own" });
    expect(nudgeVerdict({ ...base, blocked: true })).toEqual({ send: false, why: "blocked" });
  });
  it("skips personal, vendor, broker and landlord contacts; keeps tenant and unknown", () => {
    for (const kind of ["personal", "vendor", "broker", "landlord"]) expect(nudgeVerdict({ ...base, kind })).toEqual({ send: false, why: "kind" });
    for (const kind of ["tenant", "unknown"]) expect(nudgeVerdict({ ...base, kind })).toEqual({ send: true });
  });
  it("is once per caller per 24h", () => {
    expect(nudgeVerdict({ ...base, lastNudgeAt: NOW - NUDGE_GAP_MS + 1000 })).toEqual({ send: false, why: "deduped" });
    expect(nudgeVerdict({ ...base, lastNudgeAt: NOW - NUDGE_GAP_MS - 1000 })).toEqual({ send: true });
  });
  it("stays quiet when a person answered or the chat is live", () => {
    expect(nudgeVerdict({ ...base, answered: true })).toEqual({ send: false, why: "answered" });
    expect(nudgeVerdict({ ...base, lastSentAt: NOW - 5 * 60_000 })).toEqual({ send: false, why: "mid-chat" });
    expect(nudgeVerdict({ ...base, phone: "" })).toEqual({ send: false, why: "no-phone" });
  });
});

describe("nudgeText", () => {
  it("exists in all five languages, asks area and budget, never promises a call", () => {
    expect(nudgeLangs().sort()).toEqual(["ar", "en", "fr", "rw", "sw"]);
    for (const l of nudgeLangs()) {
      const t = nudgeText(l);
      expect(t.length).toBeGreaterThan(30);
      expect(t.length).toBeLessThan(200);
      expect(t).not.toMatch(/call you|call back|rappel|tutakupigia|nzaguhamagara|سنتصل|نتصل بك|اتصل/i);
    }
    expect(nudgeText("en")).toContain("Mkan");
  });
  it("falls back to the country code, then English", () => {
    expect(langFromPhone("249912345678")).toBe("ar");
    expect(langFromPhone("254712345678")).toBe("sw");
    expect(nudgeText(null, "249912345678")).toBe(nudgeText("ar"));
    expect(nudgeText(undefined, "250788111222")).toBe(nudgeText("en"));
    expect(nudgeText("xx" as never)).toBe(nudgeText("en"));
  });
});
