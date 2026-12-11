/**
 * Mkan on kun's unified social queue — Facebook + Instagram, three homes a week (kun#363, epic #357).
 *
 *   pnpm social:queue --plan [--count=3]   pick the homes, print the media plan, the captions (ar + en) and the craft lint; writes NOTHING
 *   pnpm social:queue --dry  [--count=3]   the same, plus the exact kun commands a real run executes; uploads and writes NOTHING
 *   pnpm social:queue        [--count=3]   the real run: upload the media to the CDN, file each draft in kun's review queue, write the ledger
 *   --include-airbnb                       also consider Airbnb-imported homes (hidden by default: the trust gate's "nobody to ask" lane)
 *   --frames                               let a broker lead's photo FRAMES make a carousel when the TikTok ledger's OCR found no text on any frame
 *                                          (off by default: frames still carry the agency's faint logo/watermark that OCR cannot see; the reel render wipes them)
 *
 * How a home reaches the page. A human approves the draft in the Kun app's review queue; approval schedules it and kun fans it out to the
 * brand's channels (Mkan = Facebook + Instagram, products.ts). This script only FEEDS that queue, through kun's own door — every kun write is a
 * `node ~/kun/scripts/social-drafts.mjs` subprocess (seed → answer), never kun code imported here:
 *
 *   seed   --brand mkan --brief "<facts + shape + planned slot>" --by mkan:social-queue     → "seeded <id>: …"
 *   answer <id> --ar <file> --en <file> --media "<url>,<url>" --note "<ref · shape · planned …>"   → the draft shows in review, answered
 *
 * The daily TikTok house lane (tiktok-post.ts / tiktok-upload.ts) is NOT touched: this lane only READS its renders (`<ref>.mp4` + `<ref>.meta.json`
 * in `.data/tiktok-post/<day>/`), and the same homes are eligible for both.
 *
 * Which homes (all of it, or the home is not offered):
 *   1. Kigali monthly rentals that are public now (isPublished, not draft) and pass the TRUST GATE — `gateOf` in src/lib/listing-gate-pure.ts, the one
 *      `pnpm listings:gate` applies: a contactable broker/owner, a price, a place, real photos with no broker number on them, not taken.
 *      A reel uses the gate with its rendered video standing in for photos (hasVideo); a carousel is gated on its photos.
 *   2. The TikTok lane's own pick rules (`ineligibleReason`, tiktok-post-pure.ts): fresh ad, confirmed free lately, scam risk under 40, and for a
 *      broker lead that broker's repost YES in Twenty (CRM down → broker leads held back, fail closed).
 *   3. Not Airbnb-imported, and not queued here in the last 45 days (scripts/crm/.data/social-queue.json).
 *
 * One piece = one reel (the home's v4 card video, 1080x1920, already rendered by tt:render) OR one photo carousel (3-8 JPEGs, 4:5). The week is
 * reel · carousel · reel; a carousel needs real photos (owner / field-agent homes, source MANUAL), so with none the carousel's slot takes a reel. Media goes to cdn.databayt.org/mkan/social/<yyyy-mm>/<ref>/ (S3 databayt-cdn). Slots: Mon, Wed, Sat 19:00 CAT (Kigali and
 * Khartoum share UTC+2); the slot goes on the draft as plannedFor (kun social-drafts answer --planned), and in the brief, the note and the ledger.
 *
 * Copy: Arabic first, English mirrored, facts only from the listing (kind, bedrooms, area, rent, code). No link and no number in the body: kun
 * appends the Mkan WhatsApp line on Facebook and Instagram. A broker is never named beyond the public TikTok credit the repost agreement allows.
 */
import { config } from 'dotenv';
import { join } from 'node:path';

config({ path: join(process.cwd(), '.env'), quiet: true });

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import sharp from 'sharp';
import { gateOf, type GateContact } from '../../src/lib/listing-gate-pure';
import { zoneNamed } from '../../src/lib/geo/kigali-zones';
import { brokerHandle, formatRwf, ineligibleReason, kindEn, refOf, type PostRow } from './tiktok-post-pure';
import { frameHasPhone } from './tiktok-pure';
import { twentyClient } from './twenty-rest';

// ── flags ────────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const flag = (name: string): boolean => argv.includes(`--${name}`);
const value = (name: string, fallback: string): string => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;

const PLAN = flag('plan');
const DRY = flag('dry') || PLAN;
const COUNT = Math.max(1, Math.min(7, Number.parseInt(value('count', '3'), 10) || 3));
const INCLUDE_AIRBNB = flag('include-airbnb');
const FRAMES = flag('frames');

// ── constants ────────────────────────────────────────────────────────────────
const HERE = __dirname;
const DATA = join(HERE, '.data');
const RENDERS = join(DATA, 'tiktok-post');
const LEDGER_FILE = join(DATA, 'social-queue.json');
const TIKTOK_LEDGER = join(DATA, 'tiktok', 'videos.json');
const KUN_DIR = (process.env.KUN_DIR?.trim() || join(homedir(), 'kun')).replace(/\/+$/, '');
const SOCIAL_DRAFTS = join(KUN_DIR, 'scripts', 'social-drafts.mjs');
const CDN = (process.env.NEXT_PUBLIC_CDN_DOMAIN?.trim() || 'cdn.databayt.org').replace(/^https?:\/\//, '').replace(/\/+$/, '');
const NS = 'mkan';
const BRAND = 'mkan';
const BY = 'mkan:social-queue';
const BUCKET = process.env.AWS_S3_BUCKET?.trim() || 'databayt-cdn';

const REST_DAYS = 45; // a queued home rests this long before it can be offered again
const RENDER_DAYS = 7; // renders older than this have been pruned or are stale
const SLOT_WEEKDAYS = [1, 3, 6]; // Mon, Wed, Sat (0 = Sunday)
const SLOT_HOUR = 19; // 19:00 CAT = Kigali time = Khartoum time (UTC+2)
const SLOT_HORIZON_DAYS = 21;
const MAX_PHOTOS = 8;
const MIN_PHOTOS = 3;
const FEED_W = 1080;
const FEED_H = 1350; // 4:5, the feed placement (kun content/social/platform-specs.json)
const MAX_REEL_MB = 100;
const SHAPES = ['reel', 'carousel', 'reel'] as const; // the week: 2 reels + 1 carousel

type Shape = 'reel' | 'carousel';

// ── types ────────────────────────────────────────────────────────────────────
interface Render {
  ref: string;
  mp4: string;
  day: string;
  format: string; // card format from meta.json ('v4' preferred)
  mtimeMs: number;
  mb: number;
  /** The 2-digit code burned onto the card ("No. 58"); a viewer may send it instead of the K code. */
  short: number | null;
}

interface Cand {
  row: PostRow;
  ref: string;
  gateReel: boolean;
  gateCarousel: boolean;
  photos: string[];
  render: Render | null;
}

interface Piece {
  cand: Cand;
  shape: Shape;
  slot: string; // ISO with +02:00
  slotLabel: string;
  keys: string[]; // S3 keys it would write
  urls: string[]; // the CDN urls the draft carries
  ar: string;
  en: string;
  brief: string;
  lint: { channel: string; ok: boolean; text: string }[];
}

interface LedgerEntry {
  listingId: number;
  ref: string;
  shape: Shape;
  plannedFor: string;
  queuedAt: string;
  draftId: string;
  media: string[];
}

// ── the ledger ───────────────────────────────────────────────────────────────
function readLedger(): LedgerEntry[] {
  if (!existsSync(LEDGER_FILE)) return [];
  try {
    const raw = JSON.parse(readFileSync(LEDGER_FILE, 'utf8')) as { entries?: LedgerEntry[] };
    return Array.isArray(raw.entries) ? raw.entries : [];
  } catch {
    throw new Error(`${LEDGER_FILE} is not valid JSON — fix or remove it (it is the only record of what is queued).`);
  }
}

function writeLedger(entries: LedgerEntry[]): void {
  mkdirSync(DATA, { recursive: true });
  writeFileSync(LEDGER_FILE, JSON.stringify({ entries }, null, 2));
}

// ── slots ────────────────────────────────────────────────────────────────────
/** The date in Africa/Khartoum (= Kigali, UTC+2, no DST) as yyyy-mm-dd and its weekday. */
function cat(now: number): { ymd: string; weekday: number } {
  const d = new Date(now + 2 * 3_600_000);
  return { ymd: d.toISOString().slice(0, 10), weekday: d.getUTCDay() };
}

/** The next free slots, from tomorrow on: Mon, Wed, Sat at 19:00 CAT that the ledger has not taken. */
function freeSlots(taken: ReadonlySet<string>, n: number, now = Date.now()): { iso: string; label: string }[] {
  const out: { iso: string; label: string }[] = [];
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  for (let i = 1; i <= SLOT_HORIZON_DAYS && out.length < n; i++) {
    const { ymd, weekday } = cat(now + i * 86_400_000);
    if (!SLOT_WEEKDAYS.includes(weekday)) continue;
    const iso = `${ymd}T${String(SLOT_HOUR).padStart(2, '0')}:00:00+02:00`;
    if (taken.has(iso)) continue;
    out.push({ iso, label: `${names[weekday]} ${ymd} ${String(SLOT_HOUR).padStart(2, '0')}:00 CAT` });
  }
  return out;
}

// ── renders: the TikTok lane's day folders, read only ───────────────────────
function findRenders(now = Date.now()): Map<string, Render> {
  const out = new Map<string, Render>();
  if (!existsSync(RENDERS)) return out;
  const days = readdirSync(RENDERS)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort()
    .reverse();
  for (const day of days) {
    if (now - Date.parse(`${day}T00:00:00Z`) > (RENDER_DAYS + 1) * 86_400_000) continue;
    const dir = join(RENDERS, day);
    for (const f of readdirSync(dir)) {
      const m = f.match(/^(.+)\.meta\.json$/);
      if (!m) continue;
      const ref = m[1]!;
      if (out.has(ref)) continue; // newest day wins
      const mp4 = join(dir, `${ref}.mp4`);
      if (!existsSync(mp4) || existsSync(join(dir, `${ref}.rejected`)) || existsSync(join(dir, `${ref}.error`))) continue;
      let format = '?';
      let short: number | null = null;
      try {
        const meta = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { card?: { format?: string; short?: number }; format?: string };
        format = meta.card?.format ?? meta.format ?? '?';
        short = typeof meta.card?.short === 'number' ? meta.card.short : null;
      } catch {
        continue; // a half-written meta: the render is not finished
      }
      const st = statSync(mp4);
      out.set(ref, { ref, mp4, day, format, mtimeMs: st.mtimeMs, mb: st.size / 1_048_576, short });
    }
  }
  return out;
}

// ── what the TikTok ledger's frame OCR says about a broker lead's photos ────
// `phone`: a picked frame shows a broker's number (the trust gate's photo-phone rule, as in listings-gate-run.ts).
// `text`: ANY frame carries burned-in words (the broker's own caption, logo or price overlay). A reel is rendered with that text wiped; a
// carousel would post the raw frames, so a broker lead only gets one when no frame has text at all.
type OcrRow = { videoId?: string; ocr?: string[]; read?: { propertyFrames?: number[] } };
function frameFacts(): Map<string, { phone: boolean; text: boolean }> {
  const out = new Map<string, { phone: boolean; text: boolean }>();
  if (!existsSync(TIKTOK_LEDGER)) return out;
  const raw = JSON.parse(readFileSync(TIKTOK_LEDGER, 'utf8')) as OcrRow[] | Record<string, OcrRow>;
  for (const r of Array.isArray(raw) ? raw : Object.values(raw)) {
    if (!r.videoId || !r.ocr?.length) continue;
    const ocr = r.ocr;
    const picks = r.read?.propertyFrames?.length ? r.read.propertyFrames : ocr.map((_, i) => i + 1);
    out.set(`tiktok:${r.videoId}`, { phone: picks.some((p) => frameHasPhone(ocr, p)), text: ocr.some((t) => t.replace(/[^\p{L}\p{N}]/gu, '').length >= 4) });
  }
  return out;
}

/** Handles of brokers who said YES to reposts. Twenty down → nobody (fail closed), and the run says so. */
async function consentedHandles(): Promise<{ set: Set<string>; down: string | null }> {
  try {
    const hosts = await twentyClient().all('hosts', 0);
    return {
      set: new Set(hosts.filter((h) => h.repostConsent === 'YES').map((h) => String(h.tiktokHandle ?? '').replace(/^@/, '').trim().toLowerCase()).filter(Boolean)),
      down: null,
    };
  } catch (e) {
    return { set: new Set(), down: (e as Error).message.slice(0, 80) };
  }
}

// ── the candidates ───────────────────────────────────────────────────────────
async function loadCandidates(renders: Map<string, Render>, queued: ReadonlySet<number>): Promise<{ cands: Cand[]; held: Map<string, number>; crmDown: string | null }> {
  const { db } = await import('../../src/lib/db');
  const answers = await db.brokerRequest
    .groupBy({ by: ['listingId', 'status'], where: { status: { in: ['AVAILABLE', 'RENTED'] }, respondedAt: { not: null } }, _max: { respondedAt: true } })
    .catch(() => null);
  const newest = (status: string) => new Map((answers ?? []).filter((a) => a.status === status && a._max.respondedAt).map((a) => [a.listingId, a._max.respondedAt!.toISOString()]));
  const yes = newest('AVAILABLE');
  const gone = newest('RENTED');
  const riskRow = await db.waState.findUnique({ where: { key: 'listing-risk:v1' } }).catch(() => null);
  const risk = (riskRow?.value as { scores?: Record<string, { s: number }> } | null)?.scores ?? null;
  const frames = frameFacts();
  const { set: consented, down } = await consentedHandles();

  const rows = await db.listing.findMany({
    // Public now is the trust gate's output: `pnpm listings:gate --apply` publishes what passes. gateOf below re-checks the same rules.
    where: { rentPeriod: 'MONTHLY', location: { country: 'Rwanda' }, isPublished: true, draft: false, lostAt: null },
    select: {
      id: true, code: true, source: true, sourceListingId: true, priceMonth: true, pricePerNight: true, rentPeriod: true, bedrooms: true, bathrooms: true, propertyType: true,
      photoUrls: true, videoUrl: true, amenities: true, postedDate: true, createdAt: true, lostAt: true, claimedAt: true,
      location: { select: { address: true, state: true, sector: true, neighbourhood: true, latitude: true, longitude: true } },
      host: { select: { sourceHostId: true, phoneNumber: true } },
      brokers: { select: { user: { select: { phoneNumber: true } }, broker: { select: { phones: true, whatsapp: true, optOut: true, mergedIntoId: true } } } },
    },
  });

  const held = new Map<string, number>();
  const hold = (why: string): void => void held.set(why, (held.get(why) ?? 0) + 1);
  const cands: Cand[] = [];
  for (const r of rows) {
    if (r.source === 'AIRBNB' && !INCLUDE_AIRBNB) {
      hold('airbnb-imported (hidden lane)');
      continue;
    }
    const row: PostRow = {
      id: r.id,
      code: r.code,
      source: r.source,
      priceMonth: r.priceMonth,
      bedrooms: r.bedrooms,
      bathrooms: r.bathrooms,
      propertyType: r.propertyType,
      photoUrls: r.photoUrls,
      kitchen: r.amenities.includes('Kitchen'),
      area: r.location?.address ?? null,
      district: r.location?.state || null,
      hostSourceId: r.host?.sourceHostId ?? null,
      postedAt: (r.postedDate ?? r.createdAt).toISOString(),
      lostAt: r.lostAt?.toISOString() ?? null,
      ...(risk ? { risk: risk[String(r.id)]?.s ?? 0 } : {}),
      ...(answers ? { confirmedAt: yes.get(r.id) ?? null, rentedAt: gone.get(r.id) ?? null } : {}),
    };
    if (queued.has(r.id)) {
      hold('queued here in the last 45 days');
      continue;
    }
    // 2. the TikTok lane's own pick rules: fresh, confirmed free, not scam-risky, a consenting broker.
    const why = ineligibleReason(row, consented);
    if (why) {
      hold(why.replace(/\d+/g, 'N').replace(/ — .*/, ''));
      continue;
    }
    // 1. the trust gate: carousels on their photos, reels on their rendered video.
    const loc = r.location;
    const contacts: GateContact[] = r.brokers.map((b) => b.broker ?? { phones: b.user?.phoneNumber ? [b.user.phoneNumber] : [] });
    const base = {
      rentPeriod: r.rentPeriod,
      priceMonth: r.priceMonth,
      pricePerNight: r.pricePerNight,
      photoUrls: r.photoUrls,
      lostAt: r.lostAt,
      claimedAt: r.claimedAt,
      hostPhone: r.host?.phoneNumber ?? null,
      contacts,
      hasPlace: !!loc && (!!(loc.state || loc.sector || loc.neighbourhood || loc.address) || (loc.latitude != null && loc.longitude != null)),
      photosShowPhone: frames.get(r.sourceListingId ?? '')?.phone ?? false,
      riskScore: risk?.[String(r.id)]?.s ?? null,
    };
    const ref = refOf(row);
    const render = renders.get(ref) ?? null;
    const gateReel = !!render && gateOf({ ...base, hasVideo: true }).ok;
    const gateCarousel = gateOf({ ...base, hasVideo: false }).ok;
    if (!gateReel && !gateCarousel) {
      hold(`trust gate: ${gateOf({ ...base, hasVideo: !!render }).reasons.join('+') || 'no media'}`);
      continue;
    }
    const photos = [...new Set(r.photoUrls.filter((u) => /^https:\/\//.test(u?.trim() ?? '')))].slice(0, MAX_PHOTOS);
    // A broker lead's photos are frames cut from its video: only when the ledger read them and found no burned-in text on any frame.
    const frameFact = frames.get(r.sourceListingId ?? '');
    const photosClean = r.source !== 'TIKTOK' || (FRAMES && !!frameFact && !frameFact.text);
    if (!gateReel && !photosClean) {
      hold('no reel render, and a broker lead\'s photos are video frames (use --frames to allow clean ones)');
      continue;
    }
    cands.push({ row, ref, gateReel, gateCarousel: gateCarousel && photosClean && photos.length >= MIN_PHOTOS, photos, render });
  }
  return { cands, held, crmDown: down };
}

// ── picking: reel · carousel · reel, spread over districts ──────────────────
const freshnessDays = (c: Cand, now = Date.now()): number => Math.max(0, (now - Date.parse(c.row.postedAt ?? '')) / 86_400_000) || 0;

function reelScore(c: Cand): number {
  const r = c.render!;
  return (r.format === 'v4' ? 100 : r.format === 'v3' ? 60 : 30) + r.mtimeMs / 1e11 - freshnessDays(c) * 2;
}

/** Owners' and field agents' photos are the real ones; a broker lead's "photos" are frames cut from its video. */
function carouselScore(c: Cand): number {
  const own = c.row.source === 'TIKTOK' ? 0 : 40;
  return own + Math.min(c.photos.length, MAX_PHOTOS) * 6 - freshnessDays(c) * 2 + (c.render ? 3 : 0);
}

function pick(cands: Cand[], n: number): { cand: Cand; shape: Shape }[] {
  const out: { cand: Cand; shape: Shape }[] = [];
  const used = new Set<number>();
  const districts = new Set<string>();
  const best = (shape: Shape, spread: boolean): Cand | null => {
    const pool = cands
      .filter((c) => !used.has(c.row.id) && (shape === 'reel' ? c.gateReel && c.render && c.render.mb <= MAX_REEL_MB : c.gateCarousel))
      .filter((c) => !spread || !districts.has(c.row.district ?? c.row.area ?? ''))
      .sort((a, b) => (shape === 'reel' ? reelScore(b) - reelScore(a) : carouselScore(b) - carouselScore(a)));
    return pool[0] ?? null;
  };
  for (let i = 0; i < n; i++) {
    const want = SHAPES[i % SHAPES.length]!;
    const order: Shape[] = want === 'reel' ? ['reel', 'carousel'] : ['carousel', 'reel'];
    let chosen: { cand: Cand; shape: Shape } | null = null;
    for (const spread of [true, false]) {
      for (const shape of order) {
        const c = best(shape, spread);
        if (c) {
          chosen = { cand: c, shape };
          break;
        }
      }
      if (chosen) break;
    }
    if (!chosen) break;
    used.add(chosen.cand.row.id);
    districts.add(chosen.cand.row.district ?? chosen.cand.row.area ?? '');
    out.push(chosen);
  }
  return out;
}

// ── copy: facts from the listing only ────────────────────────────────────────
/** Arabic kind: indefinite, definite, and whether it is feminine (agreement of "ما زالت"). */
const KIND_AR: Record<string, { a: string; the: string; f: boolean }> = {
  apartment: { a: 'شقة', the: 'الشقة', f: true },
  villa: { a: 'فيلا', the: 'الفيلا', f: true },
  townhouse: { a: 'بيت متلاصق', the: 'البيت', f: false },
  cottage: { a: 'بيت صغير', the: 'البيت', f: false },
  room: { a: 'غرفة', the: 'الغرفة', f: true },
  studio: { a: 'استوديو', the: 'الاستوديو', f: false },
  house: { a: 'بيت', the: 'البيت', f: false },
};

function bedsAr(n: number): string {
  if (n === 1) return 'بغرفة نوم واحدة';
  if (n === 2) return 'بغرفتين';
  if (n <= 10) return `من ${n} غرف نوم`;
  return `من ${n} غرفة نوم`;
}

/** Arabic name of the home's area (Kigali gazetteer), else its district's, else the city. Never a Latin name in Arabic copy. */
function placeAr(r: PostRow): string {
  return zoneNamed(r.area)?.nameAr || zoneNamed(r.district)?.nameAr || 'كيغالي';
}

const placeEn = (r: PostRow): string => r.area?.trim() || r.district?.trim() || 'Kigali';

function copyFor(c: Cand, shape: Shape): { ar: string; en: string; credit: string | null } {
  const r = c.row;
  const kind = kindEn(r);
  const whole = kind === 'room' || kind === 'studio';
  const handle = shape === 'reel' && r.source === 'TIKTOK' ? brokerHandle(r.hostSourceId) : null;
  const beds = r.bedrooms && !whole ? r.bedrooms : 0;
  const k = KIND_AR[kind] ?? KIND_AR.house!;
  const price = Math.round(r.priceMonth ?? 0).toLocaleString('en-US');
  const arHead = `${k.a}${beds ? ` ${bedsAr(beds)}` : ''}${r.kitchen ? ' ومطبخ' : ''} للإيجار في ${placeAr(r)}، كيغالي.`;
  const enRaw = `${beds ? `${beds}-bedroom ` : ''}${kind}${r.kitchen ? ' with a kitchen' : ''} for rent in ${placeEn(r)}, Kigali.`;
  const enHead = `${enRaw[0]!.toUpperCase()}${enRaw.slice(1)}`;
  const ar = [
    arHead,
    `الإيجار ${price} فرنك رواندي في الشهر.`,
    `راسلنا على واتساب بالرمز ${c.ref}، نؤكد لك أن ${k.the} ${k.f ? 'ما زالت متاحة' : 'ما زال متاحاً'} ونرتب المعاينة.`,
    ...(handle ? [`الفيديو: ${handle} على تيك توك`] : []),
  ].join('\n');
  const en = [
    enHead,
    `${formatRwf(r.priceMonth ?? 0)} a month.`,
    `Message us on WhatsApp with the code ${c.ref}: we confirm it is still free and set up the viewing.`,
    ...(handle ? [`Video: ${handle} on TikTok`] : []),
  ].join('\n');
  return { ar, en, credit: handle };
}

function briefFor(c: Cand, shape: Shape, slotLabel: string, nMedia: number, credit: string | null): string {
  const r = c.row;
  const facts = [
    `home ${c.ref}`,
    `${kindEn(r)}${r.bedrooms ? `, ${r.bedrooms} bedrooms` : ''}`,
    `${placeEn(r)}, Kigali`,
    `${formatRwf(r.priceMonth ?? 0)} a month`,
  ].join(' · ');
  return [
    `Mkan Kigali monthly rental — ${facts}.`,
    `Shape: ${shape === 'reel' ? 'one reel (the home\'s card video)' : `photo carousel, ${nMedia} photos`}. Channels: Facebook + Instagram. Planned: ${slotLabel}.`,
    'CTA: send the home code on WhatsApp (the line is appended by kun; no link, no number in the body).',
    `Constraint: facts from the listing only; monthly rent; Mkan confirms it is free and arranges the viewing; the broker's phone number is never shown${credit ? `; credit "${credit} on TikTok" stays` : ''}.`,
    'Source: mkan scripts/crm/social-queue.ts (ledger scripts/crm/.data/social-queue.json).',
  ].join(' ');
}

// ── kun subprocess: a clean env so kun reads ITS .env, never mkan's DATABASE_URL ─
function kunEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) if (/^(DATABASE_URL|DIRECT_URL|DATABASE_|POSTGRES_|NEON_|PG)/i.test(k)) delete env[k];
  return env;
}

function runKun(args: string[]): { ok: boolean; out: string } {
  try {
    const out = execFileSync('node', [SOCIAL_DRAFTS, ...args], { cwd: KUN_DIR, env: kunEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 });
    return { ok: true, out: out.trim() };
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message: string };
    return { ok: false, out: `${err.stdout ?? ''}${err.stderr ?? ''}`.trim() || err.message };
  }
}

/** The craft lint (`social-drafts.mjs check`) for one channel — local, reads no database row. */
function lint(dir: string, ref: string, ar: string, en: string, brief: string, channel: string): { channel: string; ok: boolean; text: string } {
  const f = (n: string, body: string): string => {
    const p = join(dir, `${ref}-${n}.txt`);
    writeFileSync(p, body);
    return p;
  };
  if (!existsSync(SOCIAL_DRAFTS)) return { channel, ok: false, text: `kun not found at ${KUN_DIR} (set KUN_DIR)` };
  const r = runKun(['check', '--ar', f('ar', ar), '--en', f('en', en), '--brief', f('brief', brief), '--brand', BRAND, '--channel', channel]);
  // Advice only, none of it a refusal (kun's craft gate is off). Two findings are known and expected here, so they are not repeated per piece:
  // length-short (the Arabic floor is 400 chars, the Facebook/Instagram feed cap this lane follows is 300) and the broker's Latin TikTok handle in the credit.
  const text = r.out
    .split('\n')
    .filter((l) => l.trim() && !l.startsWith('note: no brief') && !/length-short/.test(l) && !/latin-token-in-arabic/.test(l))
    .join(' | ')
    .slice(0, 400);
  return { channel, ok: r.ok, text };
}

// ── media ────────────────────────────────────────────────────────────────────
const monthOf = (now: number): string => cat(now).ymd.slice(0, 7);
const urlFor = (key: string): string => `https://${CDN}/${key}`;

function plannedKeys(c: Cand, shape: Shape, now: number): string[] {
  const base = `${NS}/social/${monthOf(now)}/${c.ref}`;
  return shape === 'reel' ? [`${base}/reel.mp4`] : c.photos.slice(0, MAX_PHOTOS).map((_, i) => `${base}/${String(i + 1).padStart(2, '0')}.jpg`);
}

async function upload(piece: Piece): Promise<string[]> {
  const s3 = await import('../../src/lib/s3');
  if (!s3.isS3Configured()) throw new Error('S3 is not configured (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_S3_BUCKET)');
  const cache = 'public, max-age=31536000, immutable';
  const urls: string[] = [];
  if (piece.shape === 'reel') {
    const url = await s3.putObject({ key: piece.keys[0]!, body: readFileSync(piece.cand.render!.mp4), contentType: 'video/mp4', cacheControl: cache });
    if (!url) throw new Error('reel upload returned no url');
    urls.push(url);
  } else {
    // Instagram takes JPEG only: every photo is re-encoded, cropped to 4:5 around what the eye lands on.
    let n = 0;
    for (const src of piece.cand.photos) {
      if (n >= MAX_PHOTOS) break;
      try {
        const res = await fetch(src, { signal: AbortSignal.timeout(30_000) });
        if (!res.ok) continue;
        const input = Buffer.from(await res.arrayBuffer());
        const meta = await sharp(input).metadata();
        if ((meta.width ?? 0) < 600 || (meta.height ?? 0) < 600) continue; // too small to hold 1080 wide without blur
        const jpeg = await sharp(input).rotate().resize(FEED_W, FEED_H, { fit: 'cover', position: sharp.strategy.attention }).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
        const key = piece.keys[n]!;
        const url = await s3.putObject({ key, body: jpeg, contentType: 'image/jpeg', cacheControl: cache });
        if (url) {
          urls.push(url);
          n++;
        }
      } catch {
        /* a photo that will not load is skipped; the count check below decides */
      }
    }
    if (urls.length < MIN_PHOTOS) throw new Error(`only ${urls.length} usable photo(s) (need ${MIN_PHOTOS})`);
  }
  // The draft must carry URLs a public reader gets: HEAD each from the CDN before kun is told about them.
  for (const u of urls) {
    const head = await fetch(u, { method: 'HEAD', signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!head?.ok) throw new Error(`${u} is not public on the CDN yet (HTTP ${head?.status ?? 'none'})`);
  }
  return urls;
}

// ── main ─────────────────────────────────────────────────────────────────────
async function main(): Promise<void> {
  const now = Date.now();
  const ledger = readLedger();
  const resting = new Set(ledger.filter((e) => now - Date.parse(e.queuedAt) < REST_DAYS * 86_400_000).map((e) => e.listingId));
  const taken = new Set(ledger.map((e) => e.plannedFor));
  const slots = freeSlots(taken, COUNT, now);
  const renders = findRenders(now);

  const mode = PLAN ? 'plan' : DRY ? 'dry' : 'LIVE';
  console.log(`Mkan → kun social queue [${mode}] — ${COUNT} piece(s) · Facebook + Instagram · slots ${SLOT_WEEKDAYS.map((d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join('/')} ${SLOT_HOUR}:00 CAT`);
  console.log(`renders on disk (last ${RENDER_DAYS} days): ${renders.size} · ledger: ${ledger.length} queued, ${resting.size} resting · free slots: ${slots.map((s) => s.label).join(', ') || 'none within 21 days'}\n`);
  if (slots.length === 0) {
    console.log('No free slot: everything in the next 21 days is already queued. Nothing to do.');
    return;
  }

  const { cands, held, crmDown } = await loadCandidates(renders, resting);
  if (crmDown) console.log(`! Twenty CRM unreachable (${crmDown}) — broker-lead homes are held back (no consent can be read).\n`);
  const reels = cands.filter((c) => c.gateReel && c.render).length;
  const carousels = cands.filter((c) => c.gateCarousel).length;
  console.log(`eligible homes: ${cands.length} (${reels} with a reel render, ${carousels} with a photo carousel)`);
  const why = [...held].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${n} ${k}`);
  console.log(`held back: ${why.join(' · ') || 'none'}\n`);

  const picks = pick(cands, slots.length);
  if (picks.length === 0) {
    console.log('No home passes every gate right now. Nothing to queue.');
    return;
  }

  const dir = mkdtempSync(join(tmpdir(), 'mkan-social-queue-'));
  const pieces: Piece[] = [];
  try {
    for (const [i, p] of picks.entries()) {
      const slot = slots[i]!;
      const keys = plannedKeys(p.cand, p.shape, now);
      const copy = copyFor(p.cand, p.shape);
      const brief = briefFor(p.cand, p.shape, slot.label, keys.length, copy.credit);
      const channels = ['facebook', 'instagram'];
      const checks = channels.map((ch) => lint(dir, p.cand.ref, copy.ar, copy.en, brief, ch));
      pieces.push({ cand: p.cand, shape: p.shape, slot: slot.iso, slotLabel: slot.label, keys, urls: keys.map(urlFor), ar: copy.ar, en: copy.en, brief, lint: checks });
    }

    for (const [i, p] of pieces.entries()) {
      const r = p.cand.row;
      console.log(`#${i + 1} ${p.shape.toUpperCase().padEnd(8)} ${p.cand.ref} (listing ${r.id}, ${r.source}) · ${kindEn(r)}${r.bedrooms ? ` ${r.bedrooms}bd` : ''} · ${placeEn(r)} · ${formatRwf(r.priceMonth ?? 0)}/mo · ${p.slotLabel}`);
      if (p.shape === 'reel') {
        const rd = p.cand.render!;
        console.log(`   media : reel ${rd.day}/${p.cand.ref}.mp4 (card ${rd.format}${rd.short ? `, burned-in "No. ${rd.short}"` : ''}, ${rd.mb.toFixed(1)} MB, 1080x1920)`);
      } else {
        console.log(`   media : carousel, ${p.keys.length} photo(s) → 1080x1350 JPEG`);
      }
      for (const k of p.keys) console.log(`           s3://${BUCKET}/${k}  →  ${urlFor(k)}`);
      console.log('   ar    : ' + p.ar.split('\n').join('\n           '));
      console.log('   en    : ' + p.en.split('\n').join('\n           '));
      console.log(`   lint  : ${p.lint.map((l) => `${l.channel} ${l.ok ? 'ok' : 'FAIL'}${l.text ? ` (${l.text.slice(0, 160)})` : ''}`).join(' · ')}`);
      console.log('');
    }

    const failed = pieces.filter((p) => p.lint.some((l) => !l.ok));
    if (DRY) {
      console.log('— commands a live run executes, per piece (cwd ' + KUN_DIR + ', mkan DATABASE_URL stripped from the env):');
      for (const p of pieces) {
        console.log(`  node ${SOCIAL_DRAFTS} seed --brand ${BRAND} --brief "<brief ${p.cand.ref}>" --by ${BY}`);
        console.log(`  node ${SOCIAL_DRAFTS} answer <id> --ar <${p.cand.ref}-ar.txt> --en <${p.cand.ref}-en.txt> --media "${p.urls.join(',')}" --planned ${p.slot} --note "${BY} ${p.cand.ref} ${p.shape} planned ${p.slot}"`);
      }
      console.log(`\nnothing uploaded, nothing filed, no ledger written (${mode}).${failed.length ? ` ${failed.length} piece(s) fail the craft lint and would be skipped live.` : ''}`);
      return;
    }

    // ── live ─────────────────────────────────────────────────────────────────
    const added: LedgerEntry[] = [];
    for (const p of pieces) {
      const tag = `${p.cand.ref} (${p.shape})`;
      if (p.lint.some((l) => !l.ok)) {
        console.log(`skip ${tag}: fails the craft lint — ${p.lint.filter((l) => !l.ok).map((l) => l.text).join(' / ')}`);
        continue;
      }
      let urls: string[];
      try {
        urls = await upload(p);
      } catch (e) {
        console.log(`skip ${tag}: upload failed — ${(e as Error).message}`);
        continue;
      }
      const arF = join(dir, `${p.cand.ref}-ar.txt`);
      const enF = join(dir, `${p.cand.ref}-en.txt`);
      writeFileSync(arF, p.ar);
      writeFileSync(enF, p.en);
      const seeded = runKun(['seed', '--brand', BRAND, '--brief', p.brief, '--by', BY]);
      const id = seeded.out.match(/^seeded (\S+):/m)?.[1];
      if (!seeded.ok || !id) {
        console.log(`skip ${tag}: ${seeded.out.includes('skip (asked within 14d)') ? 'kun already has this ask (14-day dedupe)' : `seed failed — ${seeded.out.slice(0, 200)}`}`);
        continue;
      }
      const answered = runKun(['answer', id, '--ar', arF, '--en', enF, '--media', urls.join(','), '--planned', p.slot, '--note', `${BY} ${p.cand.ref} ${p.shape} planned ${p.slot}`]);
      if (!answered.ok) {
        runKun(['fail', id, '--note', `${BY}: answer refused — ${answered.out.slice(0, 160)}`]);
        console.log(`skip ${tag}: answer refused (ask ${id} failed so it does not linger) — ${answered.out.slice(0, 200)}`);
        continue;
      }
      added.push({ listingId: p.cand.row.id, ref: p.cand.ref, shape: p.shape, plannedFor: p.slot, queuedAt: new Date().toISOString(), draftId: id, media: urls });
      writeLedger([...ledger, ...added]); // after every piece: a crash loses nothing already filed
      console.log(`queued ${tag} → draft ${id} · ${p.slotLabel} · ${urls.length} media`);
    }
    console.log(`\n${added.length}/${pieces.length} draft(s) in kun's review queue: ${added.map((a) => a.draftId).join(', ') || 'none'}`);
    if (added.length < pieces.length) process.exitCode = 1;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

main()
  .then(async () => {
    try {
      await (await import('../../src/lib/db')).db.$disconnect();
    } catch {
      /* the connection may never have opened */
    }
  })
  .catch((e) => {
    console.error(`\n❌ ${(e as Error).message}\n`);
    process.exit(1);
  });
