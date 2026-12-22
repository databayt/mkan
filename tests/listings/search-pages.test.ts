import { describe, expect, it } from "vitest";
import { pageList } from "@/components/listings/search-pages";

const show = (page: number, count: number) => pageList(page, count).map((p) => (p === null ? "…" : p + 1)).join(" ");

describe("pageList", () => {
  it("lists every page when there are few", () => {
    expect(show(0, 2)).toBe("1 2");
    expect(show(3, 7)).toBe("1 2 3 4 5 6 7");
  });
  it("keeps the first and last page and the neighbours of the current one", () => {
    expect(show(0, 47)).toBe("1 2 3 4 … 47");
    expect(show(2, 47)).toBe("1 2 3 4 … 47");
    expect(show(3, 47)).toBe("1 … 3 4 5 … 47");
    expect(show(45, 47)).toBe("1 … 45 46 47");
    expect(show(46, 47)).toBe("1 … 46 47");
  });
  it("never repeats a page and always holds the current one", () => {
    for (let count = 2; count < 30; count++)
      for (let page = 0; page < count; page++) {
        const pages = pageList(page, count).filter((p): p is number => p !== null);
        expect(new Set(pages).size).toBe(pages.length);
        expect(pages).toContain(page);
        expect([...pages].sort((a, b) => a - b)).toEqual(pages);
      }
  });
});
