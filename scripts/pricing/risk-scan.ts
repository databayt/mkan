/**
 * pnpm pricing:risk [--apply] [--no-hash] — the scam and bait scan over every live monthly home.
 *
 * Read-only by default: scores each home (src/lib/pricing/risk-pure.ts, signals in docs/scam.md) and writes
 * scripts/crm/.data/pricing/risk.csv + risk.md. Cover-photo dHashes are fetched once and cached in
 * scripts/crm/.data/pricing/dhash-cache.json (--no-hash skips the downloads and uses the cache only).
 *
 * --apply (Abdout runs it, never an agent):
 *   score >= 70   isPublished=false, lostReason="RISK:<top reason>" (no lostAt: reversible), removed from today's
 *                 TikTok queue; listings:gate keeps it hidden (reason scam-risk).
 *   40..69        listed in WaState `listing-risk:v1` as unverified: the TikTok pick never takes it
 *                 (tiktok-post-pure ineligibleReason); the chat shows it only after a broker yes (hook, see docs/scam.md).
 *   A home that fell back under 40 is released: its RISK: lostReason is cleared and it is left to listings:gate.
 */
import { config } from "dotenv";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import type { PriceModel } from "../../src/lib/pricing/predict-pure";
import { PRICE_MODEL_KEY } from "../../src/lib/pricing/price-check";
import { RISK_KEY, asJson, scanRisk, type RiskRow, type StoredRisk } from "../../src/lib/pricing/risk";
import {
  MIN_LABELS, PULL_AT, SIGNAL_ORDER, UNVERIFIED_AT, dHashFromGrey, fitLogistic, precisionRecall, predictLogistic, signalVector,
} from "../../src/lib/pricing/risk-pure";

config({ quiet: true });
const DIR = path.resolve(__dirname, "../crm/.data/pricing");
const CACHE = path.join(DIR, "dhash-cache.json");
const APPLY = process.argv.includes("--apply");
const NO_HASH = process.argv.includes("--no-hash");

async function hashUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const { data } = await sharp(buf).greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
    return dHashFromGrey(data);
  } catch {
    return null;
  }
}

async function hashes(homes: Array<{ id: number; cover: string | null }>): Promise<Map<number, string>> {
  const cache: Record<string, string | null> = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : {};
  const todo = homes.filter((h) => h.cover && !(h.cover in cache));
  if (!NO_HASH && todo.length) {
    console.log(`  hashing ${todo.length} cover photos (${homes.length - todo.length} cached)…`);
    let i = 0;
    const t0 = Date.now();
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (i < todo.length && Date.now() - t0 < 180_000) { // overall cap: 3 min, the rest is skipped (cache keeps what it got)
        const h = todo[i++];
        cache[h.cover as string] = await hashUrl(h.cover as string);
      }
    }));
    writeFileSync(CACHE, JSON.stringify(cache));
  }
  const out = new Map<number, string>();
  for (const h of homes) { const x = h.cover ? cache[h.cover] : null; if (x) out.set(h.id, x); }
  return out;
}

const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

async function main() {
  mkdirSync(DIR, { recursive: true });
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }), log: ["error"] });
  try {
    let model: PriceModel | null = null;
    const row = await db.waState.findUnique({ where: { key: PRICE_MODEL_KEY } });
    if (row) model = row.value as unknown as PriceModel;
    else if (existsSync(path.join(DIR, "model.json"))) model = JSON.parse(readFileSync(path.join(DIR, "model.json"), "utf8")) as PriceModel;
    console.log(`[pricing:risk] price model: ${model ? (row ? "WaState" : "local model.json") : "NONE — price signals off"}`);

    const { liveHomes } = await import("../../src/lib/pricing/risk");
    const homes = await liveHomes(db);
    const h = await hashes(homes.map((x) => ({ id: x.id, cover: x.cover })));
    console.log(`  ${homes.length} live monthly homes, ${h.size} cover hashes`);

    // z and estimate per home from the last `pricing:report` run (scored.csv); homes it lacks are priced live (slow: ~2 s each)
    const known = new Map<number, { z: number; estimate: number }>();
    const sc = path.join(DIR, "scored.csv");
    if (existsSync(sc)) {
      const [head, ...lines] = readFileSync(sc, "utf8").trim().split("\n");
      const cols = (head ?? "").split(",");
      const iId = cols.indexOf("id"), iZ = cols.indexOf("z"), iEst = cols.indexOf("est");
      for (const ln of lines) {
        const f = ln.replace(/"[^"]*"/g, "x").split(",");
        const z = Number(f[iZ]), est = Number(f[iEst]);
        if (Number.isFinite(z) && Number.isFinite(est) && f[iZ] !== "") known.set(Number(f[iId]), { z, estimate: est });
      }
      console.log(`  price z from scored.csv for ${known.size} homes`);
    }
    const { rows, placeholders, baseline, bait } = await scanRisk(db, model, h, Date.now(), known);
    rows.sort((a, b) => b.risk.score - a.risk.score);

    // outputs
    const csv = ["ref,id,score,action,top,price,priceZ,estimate,views,likes,published,source,district,title,reasons"]
      .concat(rows.map((r) => [r.ref, r.id, r.risk.score, r.risk.action, r.risk.reasons[0]?.code ?? "", r.price, r.priceZ?.toFixed(2) ?? "", r.estimate ? Math.round(r.estimate) : "", r.views ?? "", r.likes ?? "", r.isPublished, r.source, r.district ?? "", csvCell(r.title), csvCell(r.risk.reasons.map((x) => `${x.code}+${x.points}: ${x.detail}`).join(" | "))].join(",")));
    writeFileSync(path.join(DIR, "risk.csv"), csv.join("\n") + "\n");

    const pull = rows.filter((r) => r.risk.score >= PULL_AT);
    const unv = rows.filter((r) => r.risk.score >= UNVERIFIED_AT && r.risk.score < PULL_AT);
    const md = [
      `# Risk scan ${new Date().toISOString().slice(0, 10)} — ${rows.length} live monthly homes`,
      ``,
      `pull (>= ${PULL_AT}): ${pull.length} · unverified (${UNVERIFIED_AT}-${PULL_AT - 1}): ${unv.length} · ok: ${rows.length - pull.length - unv.length}`,
      `placeholder prices: ${placeholders.join(", ") || "none"} · page baseline posts: ${baseline?.n ?? 0}`,
      ``,
      `| ref | score | price | title | reasons |`,
      `|---|---|---|---|---|`,
      ...rows.slice(0, 40).map((r) => `| ${r.ref} | ${r.risk.score} | ${r.price.toLocaleString("en")} | ${r.title.replace(/\|/g, "/")} | ${r.risk.reasons.map((x) => `${x.code}+${x.points}`).join(", ")} |`),
    ].join("\n");
    writeFileSync(path.join(DIR, "risk.md"), md + "\n");

    // report
    const dist = (lo: number, hi: number) => rows.filter((r) => r.risk.score >= lo && r.risk.score < hi).length;
    console.log(`\nscore distribution: 0=${dist(0, 1)} 1-19=${dist(1, 20)} 20-39=${dist(20, 40)} 40-69=${dist(40, 70)} 70+=${dist(70, 101)}`);
    const codes: Record<string, number> = {};
    for (const r of rows) for (const x of r.risk.reasons) codes[x.code] = (codes[x.code] ?? 0) + 1;
    console.log("signals fired:", JSON.stringify(codes));
    console.log("placeholder prices:", placeholders.join(", ") || "none");
    console.log("brokers with a bait sample (>=3 yeses):", JSON.stringify(bait.filter((b) => b.yeses >= 3)));
    console.log("\ntop 15:");
    for (const r of rows.slice(0, 15)) console.log(`  ${r.ref.padEnd(7)} ${String(r.risk.score).padStart(3)}  ${r.price.toLocaleString("en").padStart(10)}  ${r.title.slice(0, 48).padEnd(48)}  ${r.risk.reasons.map((x) => `${x.code}+${x.points}`).join(" ")}`);
    const k = rows.find((r) => r.id === 6972);
    if (k) console.log(`\nK6972: score ${k.risk.score}, z ${k.priceZ?.toFixed(2)}, views ${k.views}, likes ${k.likes}\n  ${k.risk.reasons.map((x) => `${x.code}+${x.points} (${x.detail})`).join("\n  ") || "no signal"}`);

    // labels → logistic regression (only with >= MIN_LABELS)
    const labelsFile = path.join(DIR, "risk-labels.json");
    const labels: Record<string, boolean> = existsSync(labelsFile) ? JSON.parse(readFileSync(labelsFile, "utf8")) : {};
    const byId = new Map(rows.map((r) => [String(r.id), r]));
    const labelled = Object.entries(labels).filter(([id]) => byId.has(id));
    console.log(`\nlabels: ${labelled.length} (need ${MIN_LABELS} to fit)`);
    if (labelled.length >= MIN_LABELS) {
      const X = labelled.map(([id]) => signalVector((byId.get(id) as RiskRow).risk.reasons));
      const y = labelled.map(([, v]) => (v ? 1 : 0));
      const w = fitLogistic(X, y);
      const truth = y.map(Boolean);
      const rules = precisionRecall(labelled.map(([id]) => (byId.get(id) as RiskRow).risk.score >= UNVERIFIED_AT), truth);
      const fit = precisionRecall(X.map((x) => predictLogistic(w, x) >= 0.5), truth);
      console.log("  weights:", SIGNAL_ORDER.map((c, i) => `${c}=${w[i + 1].toFixed(2)}`).join(" "), `bias=${w[0].toFixed(2)}`);
      console.log(`  rules(>=40) precision ${rules.precision?.toFixed(2)} recall ${rules.recall?.toFixed(2)} | logistic precision ${fit.precision?.toFixed(2)} recall ${fit.recall?.toFixed(2)} (in-sample)`);
    }

    // what --apply would change
    const stored = (await db.waState.findUnique({ where: { key: RISK_KEY } }))?.value as unknown as StoredRisk | undefined;
    const releasing = stored ? Object.keys(stored.scores).filter((id) => (byId.get(id)?.risk.score ?? 0) < UNVERIFIED_AT) : [];
    const hideNow = pull.filter((r) => r.isPublished);
    console.log(`\n--apply would: hide ${hideNow.length} published homes (of ${pull.length} at >= ${PULL_AT}), mark ${unv.length} unverified, ${stored ? `release ${releasing.length} stored scores that fell under ${UNVERIFIED_AT}` : "first write of the score store"}`);

    if (!APPLY) { console.log("read-only: nothing written to the database (add --apply)"); return; }

    const scores: StoredRisk["scores"] = {};
    for (const r of rows) if (r.risk.score >= UNVERIFIED_AT) scores[String(r.id)] = { s: r.risk.score, top: r.risk.reasons[0]?.code ?? "" };
    const value = asJson({ at: new Date().toISOString(), scores });
    await db.waState.upsert({ where: { key: RISK_KEY }, create: { key: RISK_KEY, value }, update: { value } });
    for (const r of pull) {
      await db.listing.update({ where: { id: r.id }, data: { isPublished: false, lostReason: `RISK:${r.risk.reasons[0]?.code ?? "score"}` } });
    }
    const freed = rows.filter((r) => r.risk.score < PULL_AT).map((r) => r.id);
    await db.listing.updateMany({ where: { id: { in: freed }, lostReason: { startsWith: "RISK:" }, lostAt: null }, data: { lostReason: null } });
    // today's TikTok queue (and the day before): drop the held homes so no render or upload picks them up
    const held = new Set(rows.filter((r) => r.risk.score >= UNVERIFIED_AT).map((r) => r.id));
    for (const day of [0, 1].map((d) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10))) {
      const f = path.resolve(DIR, "../tiktok-post", day, "queue.json");
      if (!existsSync(f)) continue;
      const q = JSON.parse(readFileSync(f, "utf8")) as Array<{ id: number }>;
      const kept = q.filter((x) => !held.has(x.id));
      if (kept.length !== q.length) { writeFileSync(f, JSON.stringify(kept, null, 2)); console.log(`  queue ${day}: removed ${q.length - kept.length}`); }
    }
    console.log(`applied: ${pull.length} hidden, ${Object.keys(scores).length - pull.length} unverified, score store written`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
