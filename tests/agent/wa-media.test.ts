/**
 * The home's photo after a tenant's WhatsApp reply (2026-11-29): "could you send photos", "can I see the video".
 * The top home's cover goes as a native image with a three-line caption (title, rent · area · code, why it fits)
 * AFTER the text; a photo that fails to send never costs the text. The line and the agent are mocked.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const sendText = vi.fn<(to: string, text: string) => Promise<{ key: { id: string } }>>(async () => ({ key: { id: "out-1" } }));
const sendMedia = vi.fn<(to: string, m: { url: string; caption?: string }) => Promise<{ key: { id: string } }>>(async () => ({ key: { id: "media-1" } }));
vi.mock("@/lib/whatsapp/evolution", () => ({ sendText: (to: string, text: string) => sendText(to, text), sendMedia: (to: string, m: { url: string; caption?: string }) => sendMedia(to, m), sendPresence: vi.fn(async () => {}) }));
vi.mock("@/lib/db", () => ({ db: { agentTask: { findFirst: vi.fn(async () => ({ locale: "en" })) } } }));
vi.mock("@/components/agent/personal", () => ({ isPersonal: async () => false, markPersonal: vi.fn(async () => {}) }));
vi.mock("@/components/agent/whatsapp", () => ({ postSlackCard: vi.fn(async () => {}) }));
const handle = vi.fn();
vi.mock("@/components/agent/whatsapp-chat", () => ({ handleTenantWhatsApp: (a: unknown) => handle(a), silenceTenant: vi.fn(async () => {}) }));
vi.mock("@/components/agent/contact-kind", async () => {
  const pure = await import("@/components/agent/contact-kind-pure");
  return { ...pure, contactKind: async () => ({ kind: "tenant", why: "housing-words", source: "rule" }) };
});
const state = {
  claimMessage: vi.fn(async () => ({ mode: "fresh" as const, tries: 1 })),
  holdReply: vi.fn(async () => {}),
  settleMessage: vi.fn(async () => {}),
  releaseMessage: vi.fn(async () => {}),
  addToList: vi.fn(async () => {}),
  removeFromList: vi.fn(async () => {}),
  readState: vi.fn(async (_k: string, fallback: unknown) => fallback),
  writeState: vi.fn(async () => {}),
  mutateState: vi.fn(async () => {}),
  lidOfPhone: vi.fn(async () => null),
  readClaims: vi.fn(async () => new Map()),
};
vi.mock("@/components/agent/wa-state", () => ({ ...state, MAX_ANSWER_TRIES: 3, CLAIM_STALE_MS: 120_000 }));
vi.mock("@/components/agent/wa-outbox", () => ({ kickOutbox: vi.fn() }));

const { answerTenant } = await import("@/components/agent/wa-tenant");
const { pickHomeMedia, captionWithCode } = await import("@/components/agent/wa-media-pure");

const homes = [
  { id: 6603, url: "https://cdn.mkan.sd/a.jpg", caption: "*1-bedroom in Kabeza*\nRWF 150,000/month · Kabeza\nWithin your budget" },
  { id: 6823, url: "https://cdn.mkan.sd/b.jpg", caption: "*Studio in Remera*\nRWF 120,000/month · Remera\nOne of the lowest prices" },
];
let n = 0;
const msg = (phone: string, text: string) => ({ phone, text, msgId: `m-${++n}`, sentAt: new Date() });

beforeEach(() => {
  for (const f of [sendText, sendMedia, handle]) f.mockClear();
  sendMedia.mockResolvedValue({ key: { id: "media-1" } });
  handle.mockResolvedValue({ reply: "Here are homes", taskId: "t1", media: homes });
});

describe("pickHomeMedia", () => {
  it("is the top home, with its code on the second caption line", () => {
    const [m, ...rest] = pickHomeMedia(homes, "2 bedroom in Remera");
    expect(rest).toHaveLength(0);
    expect(m!.url).toBe(homes[0]!.url);
    expect(m!.caption.split("\n")).toEqual(["*1-bedroom in Kabeza*", "RWF 150,000/month · Kabeza", "Within your budget"]);
  });
  it("is two homes at most, and only when the tenant asked to see them", () => {
    expect(pickHomeMedia(homes, "Could you send photos?")).toHaveLength(2);
    expect(pickHomeMedia([...homes, homes[0]!], "Can I see the video")).toHaveLength(2);
    expect(pickHomeMedia([], "photos")).toEqual([]);
  });
  it("never doubles a code already in the caption", () => {
    expect(captionWithCode({ id: 6603, caption: "*Home K6603*\n150k" })).toBe("*Home K6603*\n150k");
  });
});

describe("the reply, then the photo", () => {
  it("sends the text first, then the top home's photo with its caption", async () => {
    expect(await answerTenant(msg("250720000031", "2 bedroom in Remera"))).toBe("sent");
    expect(sendText).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(sendMedia).toHaveBeenCalledTimes(1));
    expect(sendMedia.mock.calls[0]![1]).toMatchObject({ url: homes[0]!.url });
    expect(sendMedia.mock.calls[0]![1].caption).not.toContain("K6603"); // the code is an id, not a caption
    expect(sendText.mock.invocationCallOrder[0]!).toBeLessThan(sendMedia.mock.invocationCallOrder[0]!);
  });

  it("a photo that fails to send never blocks the text", async () => {
    sendMedia.mockRejectedValue(new Error("bridge 404"));
    expect(await answerTenant(msg("250720000032", "Could you send photos"))).toBe("sent");
    expect(sendText).toHaveBeenCalledTimes(1);
    expect(sendText.mock.calls[0]![1]).toMatch(/^Here are homes/);
    expect(sendMedia).toHaveBeenCalled();
  }, 15_000);

  it("no photo goes with a reply that carries none", async () => {
    handle.mockResolvedValue({ reply: "Okay", taskId: "t1" });
    expect(await answerTenant(msg("250720000033", "thanks"))).toBe("sent");
    expect(sendMedia).not.toHaveBeenCalled();
  });
});
