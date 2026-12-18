import { describe, expect, it } from "vitest";
import { movePhotoRoom, parsePhotoRooms, tourLines, tourSections } from "@/lib/photo-rooms";

const land = (url: string) => ({ url, portrait: false });
const port = (url: string) => ({ url, portrait: true });

describe("photo rooms (mkan#169)", () => {
  it("ignores malformed entries", () => {
    expect(parsePhotoRooms(null)).toEqual({});
    expect(parsePhotoRooms([1])).toEqual({});
    expect(parsePhotoRooms({ a: { room: "garage" }, b: null, c: { room: "kitchen", n: 0 } })).toEqual({ c: { room: "kitchen" } });
  });

  it("groups by room in first-appearance order and puts unlabelled photos last", () => {
    const s = tourSections(["x", "k", "b2", "b1", "k2"], {
      k: { room: "kitchen" },
      k2: { room: "kitchen" },
      b1: { room: "bedroom", n: 1 },
      b2: { room: "bedroom", n: 2, portrait: true },
    });
    expect(s.map((x) => [x.id, x.photos.map((p) => p.url)])).toEqual([
      ["room-kitchen", ["k", "k2"]],
      ["room-bedroom-2", ["b2"]],
      ["room-bedroom-1", ["b1"]],
      ["room-all", ["x"]],
    ]);
  });

  it("shows every photo of an unlabelled home once, in order", () => {
    const s = tourSections(["a", "b"], null);
    expect(s).toHaveLength(1);
    expect(s[0]!.room).toBeNull();
    expect(s[0]!.photos.map((p) => p.url)).toEqual(["a", "b"]);
  });

  it("alternates wide and pair, and never widens a portrait", () => {
    expect(tourLines([land("1"), land("2"), land("3"), land("4")]).map((l) => l.kind)).toEqual(["full", "pair", "full"]);
    expect(tourLines([port("1"), port("2"), port("3")]).map((l) => [l.kind, l.portrait])).toEqual([["pair", true], ["half", true]]);
    expect(tourLines([land("1"), port("2"), land("3")]).map((l) => [l.kind, l.portrait])).toEqual([["full", false], ["pair", false]]);
    const many = Array.from({ length: 11 }, (_, i) => (i % 3 ? land(String(i)) : port(String(i))));
    expect(tourLines(many).flatMap((l) => l.photos)).toEqual(many);
  });

  it("moves a label with its photo and leaves the rest", () => {
    const rooms = { a: { room: "kitchen" }, b: { room: "bedroom", n: 1 } };
    expect(movePhotoRoom(rooms, "a", "a2")).toEqual({ a2: { room: "kitchen" }, b: { room: "bedroom", n: 1 } });
    expect(movePhotoRoom(rooms, "zzz", "a2")).toBeNull();
    expect(movePhotoRoom(null, "a", "b")).toBeNull();
  });
});
