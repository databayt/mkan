/** Every link the WhatsApp line sends carries a marker, so a visit from a reply is never "direct" (2026-12-14). */
import { describe, expect, it } from "vitest";
import en from "@/components/internationalization/en.json";
import { chatLink } from "@/components/agent/demand";
import { askLinkFor } from "@/components/agent/home-path";
import { formatWhatsApp, homeLines, refSourceOf, type WaDict } from "@/components/agent/whatsapp-format";
import { HOME_TOP_SOURCE, markedLink, sourceOfVisit, withSourceMarker } from "@/lib/analytics/source";
import { dmReply } from "@/components/agent/tiktok-channel-pure";
import type { AgentMessage, AgentTaskView, ShortlistItem } from "@/components/agent/types";

const APP = "https://mkan.sd";
const at = "2026-12-14T10:00:00Z";
const home = (id: number, path = `/en/k/K${id}`): ShortlistItem => ({
  id, path, title: `Home ${id}`, photo: null, district: "KICUKIRO", zone: null, bedrooms: 2, bathrooms: 1,
  rating: null, reviews: null, currency: "RWF", rentPeriod: "MONTHLY", score: 1, reasons: [],
  cost: { headline: 400_000, period: "month", lines: [], total: 0, totalHigh: 0 }, duplicates: 0, availability: "unconfirmed",
});
const list: AgentMessage = { role: "agent", kind: "shortlist", count: 2, at };
const view = (messages: AgentMessage[]): AgentTaskView => ({
  id: "task1", status: "DONE", locale: "en", messages, requirements: null, shortlist: [home(1), home(2)],
  events: [], startedAt: at, version: "v", demand: null,
});
const reply = (messages: AgentMessage[]) => formatWhatsApp(view(messages), en.agent as unknown as WaDict, "en", chatLink("task1"), APP);
const links = (text: string) => text.match(/https?:\/\/\S+/g) ?? [];
const visit = (link: string) => sourceOfVisit({ search: new URL(link).search, referrer: "" });

describe("links the line sends", () => {
  it("marks every link in a first list", () => {
    const sent = links(reply([list]));
    expect(sent.length).toBe(4); // two homes, the chat's page, today's homes to forward
    expect(sent.map(visit)).toEqual(["wa-chat", "wa-chat", "wa-chat", "wa-friend"]);
  });

  it("sends no forward line in a TikTok DM, and marks its links as the DM's", () => {
    const dm = dmReply(reply([list]));
    expect(dm).not.toContain("wa-friend");
    expect(links(dm).map(visit)).toEqual(["tt-dm", "tt-dm"]);
  });

  it("marks a broker's home link apart, so brokers do not read as direct visitors", () => {
    expect(visit(askLinkFor(7105))).toBe("broker");
  });

  it("asks to forward once: a later list has no forward line", () => {
    expect(reply([list, { role: "user", text: "cheaper", at }, list])).not.toContain("wa-friend");
  });

  it("marks the today list's link", () => {
    expect(reply([{ role: "agent", kind: "shortlist", count: 2, today: true, at } as AgentMessage])).toContain("/en/today?s=wa-chat");
  });

  it("leaves another site's address and an existing marker alone", () => {
    expect(homeLines([home(3, "/en/listings/1006-01")], "en", APP)[0]).toContain("/en/listings/1006-01?s=wa-chat");
    expect(markedLink(`${APP}/en/k/K1?s=ref-k`, "wa-chat")).toBe(`${APP}/en/k/K1?s=ref-k`);
  });

  it("reads a signed chat link's marker from m, never its signature", () => {
    expect(sourceOfVisit({ search: "?c=abc&s=deadbeef&m=wa-chat", referrer: "" })).toBe("wa-chat");
    expect(sourceOfVisit({ search: "?c=abc&s=deadbeef", referrer: "" })).toBe("direct");
  });

  it("counts a forwarded friend as wa-friend whichever page's button they tap", () => {
    const tap = (text: string) => decodeURIComponent(withSourceMarker(`https://wa.me/1?text=${encodeURIComponent(text)}`, "wa-friend").split("text=")[1]!);
    expect(refSourceOf(tap("Check K7105 for me mkan_today"), null)).toBe("wa-friend");
    expect(refSourceOf(tap("Check K7105 for me mkan.sd"), null)).toBe("wa-friend");
    // A reply's own link keeps the page's mark: that person is already counted.
    expect(refSourceOf("Check K7105 for me mkan.sd s:wa-chat", null)).toBe("k_page");
  });
});

/** E3 (2026-12-31): the buttons at the top of the home page. */
describe("the home page's top buttons", () => {
  it("count as home-top on WhatsApp", () => {
    const href = `https://wa.me/250780984777?text=${encodeURIComponent(`Hi Mkan, I'm looking for a home in Kigali. s:${HOME_TOP_SOURCE}`)}`;
    // A visitor's earlier source does not replace the button's own.
    expect(withSourceMarker(href, "facebook")).toBe(href);
    expect(refSourceOf(new URL(href).searchParams.get("text")!, null)).toBe("home-top");
  });

  it("count as home-top on the chat page", () => {
    expect(visit(markedLink(`${APP}/en/find`, HOME_TOP_SOURCE))).toBe("home-top");
  });
});
