/**
 * Text as outlines, for card v3. sharp's text input cannot be trusted with a custom font on this Mac: libvips' pango
 * ignores `fontfile` here and silently draws a system face (the v2 card's "Geist" is Helvetica in every render so far:
 * same width for a real family and for "Zzzfake"). So card v3 reads the TTFs in scripts/crm/assets/fonts itself and
 * draws every glyph as an SVG path — the same pixels on any machine, and a missing font fails the render loudly.
 * Scope: TrueType outlines (glyf), Basic Multilingual Plane, advance widths without kerning — Latin place names and numbers.
 */
import { existsSync, readFileSync } from 'node:fs';

export interface OutlineFont {
  file: string;
  upem: number;
  /** Ascent and descent in font units (descent positive). */
  ascent: number;
  descent: number;
  /** Height of the capitals (the 'H'), font units. */
  cap: number;
  /** The glyph for a character, as an SVG path in font units (y up), and its advance. */
  glyph(ch: string): { d: string; advance: number };
}

const cache = new Map<string, OutlineFont>();

export function loadFont(file: string): OutlineFont {
  const hit = cache.get(file);
  if (hit) return hit;
  if (!existsSync(file)) throw new Error(`card font missing: ${file}`);
  const buf = readFileSync(file);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tables = new Map<string, number>();
  for (let i = 0; i < dv.getUint16(4); i++) tables.set(buf.toString('latin1', 12 + 16 * i, 16 + 16 * i), dv.getUint32(12 + 16 * i + 8));
  const need = (t: string): number => {
    const o = tables.get(t);
    if (o == null) throw new Error(`${file}: no '${t}' table (a TrueType-outline static font is needed)`);
    return o;
  };
  const head = need('head');
  const upem = dv.getUint16(head + 18);
  const longLoca = dv.getInt16(head + 50) === 1;
  const hhea = need('hhea');
  const ascent = dv.getInt16(hhea + 4);
  const descent = -dv.getInt16(hhea + 6);
  const nHMetrics = dv.getUint16(hhea + 34);
  const hmtx = need('hmtx');
  const loca = need('loca');
  const glyf = need('glyf');

  // cmap: format 12 (any plane) or format 4 (BMP), Windows or Unicode subtables.
  const cmap = need('cmap');
  const subs: { off: number; fmt: number }[] = [];
  for (let i = 0; i < dv.getUint16(cmap + 2); i++) {
    const plat = dv.getUint16(cmap + 4 + 8 * i);
    const enc = dv.getUint16(cmap + 6 + 8 * i);
    const off = cmap + dv.getUint32(cmap + 8 + 8 * i);
    if ((plat === 3 && (enc === 1 || enc === 10)) || plat === 0) subs.push({ off, fmt: dv.getUint16(off) });
  }
  const sub = subs.find((s) => s.fmt === 12) ?? subs.find((s) => s.fmt === 4);
  if (!sub) throw new Error(`${file}: no usable cmap`);
  const gidOf = (cp: number): number => {
    if (sub.fmt === 12) {
      for (let g = 0, n = dv.getUint32(sub.off + 12); g < n; g++) {
        const o = sub.off + 16 + 12 * g;
        if (cp >= dv.getUint32(o) && cp <= dv.getUint32(o + 4)) return dv.getUint32(o + 8) + (cp - dv.getUint32(o));
      }
      return 0;
    }
    const segX2 = dv.getUint16(sub.off + 6);
    const ends = sub.off + 14;
    const starts = ends + segX2 + 2;
    const deltas = starts + segX2;
    const ranges = deltas + segX2;
    for (let s = 0; s < segX2; s += 2) {
      if (cp > dv.getUint16(ends + s)) continue;
      if (cp < dv.getUint16(starts + s)) return 0;
      const ro = dv.getUint16(ranges + s);
      if (ro === 0) return (cp + dv.getInt16(deltas + s)) & 0xffff;
      const g = dv.getUint16(ranges + s + ro + 2 * (cp - dv.getUint16(starts + s)));
      return g === 0 ? 0 : (g + dv.getInt16(deltas + s)) & 0xffff;
    }
    return 0;
  };

  const advanceOf = (gid: number): number => dv.getUint16(hmtx + 4 * Math.min(gid, nHMetrics - 1));
  const range = (gid: number): [number, number] =>
    longLoca ? [dv.getUint32(loca + 4 * gid), dv.getUint32(loca + 4 * gid + 4)] : [dv.getUint16(loca + 2 * gid) * 2, dv.getUint16(loca + 2 * gid + 2) * 2];

  type Pt = { x: number; y: number; on: boolean };
  /** A glyph's contours as point lists, composites resolved (scale and offset; no point matching). */
  const contours = (gid: number, depth = 0): Pt[][] => {
    const [a, b] = range(gid);
    if (b <= a || depth > 4) return [];
    const g = glyf + a;
    const nc = dv.getInt16(g);
    if (nc >= 0) {
      const ends: number[] = [];
      for (let i = 0; i < nc; i++) ends.push(dv.getUint16(g + 10 + 2 * i));
      const nPts = nc ? ends[nc - 1]! + 1 : 0;
      let p = g + 10 + 2 * nc;
      p += 2 + dv.getUint16(p); // instructions
      const flags: number[] = [];
      while (flags.length < nPts) {
        const f = dv.getUint8(p++);
        flags.push(f);
        if (f & 8) for (let r = dv.getUint8(p++); r > 0; r--) flags.push(f);
      }
      const coord = (short: number, same: number): number[] => {
        const out: number[] = [];
        let v = 0;
        for (const f of flags) {
          if (f & short) {
            const d = dv.getUint8(p++);
            v += f & same ? d : -d;
          } else if (!(f & same)) {
            v += dv.getInt16(p);
            p += 2;
          }
          out.push(v);
        }
        return out;
      };
      const xs = coord(2, 16);
      const ys = coord(4, 32);
      const out: Pt[][] = [];
      let from = 0;
      for (const e of ends) {
        const c: Pt[] = [];
        for (let i = from; i <= e; i++) c.push({ x: xs[i]!, y: ys[i]!, on: !!(flags[i]! & 1) });
        out.push(c);
        from = e + 1;
      }
      return out;
    }
    const out: Pt[][] = [];
    let p = g + 10;
    for (let more = true; more; ) {
      const f = dv.getUint16(p);
      const sub = dv.getUint16(p + 2);
      p += 4;
      let dx: number;
      let dy: number;
      if (f & 1) {
        dx = dv.getInt16(p);
        dy = dv.getInt16(p + 2);
        p += 4;
      } else {
        dx = dv.getInt8(p);
        dy = dv.getInt8(p + 1);
        p += 2;
      }
      if (!(f & 2)) {
        dx = 0;
        dy = 0; // point-matching components are not supported: placed at the origin
      }
      let [m00, m01, m10, m11] = [1, 0, 0, 1];
      const f2 = (o: number): number => dv.getInt16(p + o) / 16384;
      if (f & 8) {
        m00 = m11 = f2(0);
        p += 2;
      } else if (f & 0x40) {
        m00 = f2(0);
        m11 = f2(2);
        p += 4;
      } else if (f & 0x80) {
        [m00, m01, m10, m11] = [f2(0), f2(2), f2(4), f2(6)];
        p += 8;
      }
      for (const c of contours(sub, depth + 1)) out.push(c.map((q) => ({ x: m00 * q.x + m10 * q.y + dx, y: m01 * q.x + m11 * q.y + dy, on: q.on })));
      more = !!(f & 0x20);
    }
    return out;
  };

  const round = (n: number): string => String(Math.round(n * 10) / 10);
  /** Quadratic contour → path: implied on-curve points sit between two off-curve ones. */
  const pathOf = (cs: Pt[][]): string => {
    let d = '';
    for (const c of cs) {
      if (c.length < 2) continue;
      const first = c.findIndex((q) => q.on);
      const pts = first < 0 ? [{ x: (c[0]!.x + c[c.length - 1]!.x) / 2, y: (c[0]!.y + c[c.length - 1]!.y) / 2, on: true }, ...c] : [...c.slice(first), ...c.slice(0, first)];
      d += `M${round(pts[0]!.x)} ${round(pts[0]!.y)}`;
      for (let i = 1; i <= pts.length; i++) {
        const cur = pts[i % pts.length]!;
        if (cur.on) {
          d += `L${round(cur.x)} ${round(cur.y)}`;
          continue;
        }
        const next = pts[(i + 1) % pts.length]!;
        const end = next.on ? next : { x: (cur.x + next.x) / 2, y: (cur.y + next.y) / 2 };
        d += `Q${round(cur.x)} ${round(cur.y)} ${round(end.x)} ${round(end.y)}`;
        if (next.on) i++;
      }
      d += 'Z';
    }
    return d;
  };

  const glyphs = new Map<string, { d: string; advance: number }>();
  const font: OutlineFont = {
    file,
    upem,
    ascent,
    descent,
    cap: 0,
    glyph(ch) {
      const hit2 = glyphs.get(ch);
      if (hit2) return hit2;
      let gid = gidOf(ch.codePointAt(0)!);
      if (!gid && ch !== '?') gid = gidOf(63); // an unmapped character shows as '?', never a box
      const g = { d: pathOf(contours(gid)), advance: advanceOf(gid) };
      glyphs.set(ch, g);
      return g;
    },
  };
  // Cap height from the 'H' outline's top.
  const h = contours(gidOf(72));
  font.cap = h.length ? Math.max(...h.flat().map((q) => q.y)) : Math.round(upem * 0.7);
  cache.set(file, font);
  return font;
}

export interface TextShape {
  /** An SVG document of the line, `w` × `h` px, transparent. */
  svg: string;
  w: number;
  h: number;
  /** Baseline's distance from the top, and the capitals' height, px. */
  baseline: number;
  cap: number;
  size: number;
}

/** One line of text at `size` px as an SVG of outlines in `fill` (opacity `alpha`), shrunk 2 px at a time until it is at most `maxW` wide. */
export function textShape(font: OutlineFont, text: string, opts: { size: number; fill: string; alpha?: number; maxW?: number }): TextShape {
  for (let size = opts.size; ; size -= 2) {
    const k = size / font.upem;
    let x = 0;
    let d = '';
    for (const ch of text) {
      const g = font.glyph(ch);
      if (g.d) d += `<path transform="translate(${x.toFixed(2)} 0) scale(${k.toFixed(5)} ${(-k).toFixed(5)})" d="${g.d}"/>`;
      x += g.advance * k;
    }
    const w = Math.ceil(x) + 2;
    const tooWide = opts.maxW != null && w > opts.maxW && size > 20;
    if (!tooWide) {
      const baseline = Math.ceil(font.ascent * k) + 1;
      const h = baseline + Math.ceil(font.descent * k) + 1;
      // Paths are drawn in a group translated to the baseline (the glyph's y is flipped by its own scale).
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><g transform="translate(1 ${baseline})" fill="${opts.fill}" fill-opacity="${opts.alpha ?? 1}">${d}</g></svg>`;
      return { svg, w, h, baseline, cap: Math.round(font.cap * k), size };
    }
  }
}
