import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { filterLabel } from "@/components/listings/filter-labels";
import { pickerText } from "@/components/template/search/picker-translations";

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === "generated" ? [] : files(join(dir, e.name))) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  );

describe("a French or Kinyarwanda visitor stays in their language", () => {
  it("no file outside the Sudan transport screens guesses the language as 'ar or else en' from the path", () => {
    const guess = /startsWith\(["']\/ar["']\)\s*\?\s*["']ar["']\s*:\s*["']en["']/;
    expect(files("src").filter((f) => guess.test(readFileSync(f, "utf8")))).toEqual([]);
  });

  it("names every filter and the date picker in both languages", () => {
    const src = readFileSync("src/components/listings/search-filters.tsx", "utf8").split("const T = {")[0] ?? "";
    const labels = [...src.matchAll(/(?:\ben|subEn): "([^"]+)"/g)].map((m) => m[1] ?? "");
    expect(labels.length).toBeGreaterThan(30);
    const same = new Set(["Villa", "Cottage", "Luxe"]);
    for (const en of labels) if (!same.has(en)) expect(filterLabel({ en, ar: "" }, "fr"), en).not.toBe(en);
    expect(pickerText("fr").week).toBe("Semaine");
    expect(pickerText("rw").week).toBe("Icyumweru");
    expect(pickerText("xx").week).toBe("Week");
  });
});
