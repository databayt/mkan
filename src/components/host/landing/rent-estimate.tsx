"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { SearchGlyph } from "@/components/template/header/menu-glyphs";
import { useDictionary } from "@/components/internationalization/dictionary-context";
import { useLocale } from "@/components/internationalization/use-locale";
import { KIGALI_ZONE_BY_SLUG, zoneLabel } from "@/lib/geo/kigali-zones";
import { formatCurrency, formatNumber, intlLocale } from "@/lib/i18n/formatters";
import { BEDROOM_CHOICES, type AreaRents } from "@/lib/pricing/area-rents-pure";

const RentMap = dynamic(() => import("./rent-map"), { ssr: false });

const fill = (s: string | undefined, v: Record<string, string>) => (s ?? "").replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? "");

/** What homes like the visitor's ask in Kigali, by area and bedrooms: listed rents, not a promise. */
export function RentEstimate({ rents }: { rents: AreaRents }) {
  const { locale } = useLocale();
  const t = useDictionary().hostLanding?.estimate;
  const [bedrooms, setBedrooms] = useState<number>(2);
  const [zone, setZone] = useState("");

  const areas = useMemo(
    () => rents.areas.map((a) => ({ ...a, name: zoneLabel(a.zone, locale) ?? a.zone })).sort((a, b) => a.name.localeCompare(b.name, locale)),
    [rents.areas, locale],
  );
  const own = areas.find((a) => a.zone === zone);
  const range = own?.rents[bedrooms] ?? rents.all[bedrooms];
  /** Too few such homes in the chosen area: the figure is the whole city's, and the page says so. */
  const cityOnly = Boolean(own && !own.rents[bedrooms]);

  const pins = useMemo(() => {
    const short = new Intl.NumberFormat(intlLocale(locale), { notation: "compact" });
    return areas.flatMap((a) => {
      const at = KIGALI_ZONE_BY_SLUG.get(a.zone);
      const r = a.rents[bedrooms];
      return at && r ? [{ zone: a.zone, name: a.name, label: short.format(r.middle), lat: at.lat, lng: at.lng }] : [];
    });
  }, [areas, bedrooms, locale]);

  if (!range) return null;
  const money = (n: number) => formatCurrency(n, locale, "RWF");
  const rooms = bedrooms === 1 ? t?.oneBedroom : fill(t?.bedrooms, { count: formatNumber(bedrooms, locale) });
  const place = own && !cityOnly ? own.name : t?.kigali;
  const share = (bedrooms - 1) / (BEDROOM_CHOICES.length - 1);

  return (
    <section className="hl-hero">
      <div className="hl-hero-text">
        <h1 className="hl-h1" aria-live="polite">
          <span>{t?.before}</span>
          <span>{money(range.middle)}</span>
          <span>{t?.after}</span>
        </h1>
        <p className="hl-basis">
          {rooms} · {place} · {fill(t?.homes, { count: formatNumber(range.count, locale) })}
        </p>
        <p className="hl-note">{fill(t?.range, { low: money(range.low), high: money(range.high) })}</p>
        <input
          type="range"
          className="hl-slider"
          min={BEDROOM_CHOICES[0]}
          max={BEDROOM_CHOICES.at(-1)}
          step={1}
          value={bedrooms}
          onChange={(e) => setBedrooms(Number(e.target.value))}
          aria-label={t?.slider}
          aria-valuetext={rooms}
          style={{ "--at": `${share * 100}%` } as React.CSSProperties}
        />
        <label className="hl-place">
          <SearchGlyph size={16} strokeWidth={4} />
          <span className="hl-place-text">
            <b>{own?.name ?? t?.kigali}</b>
            <span>{rooms}</span>
          </span>
          <select value={zone} onChange={(e) => setZone(e.target.value)} aria-label={t?.area}>
            <option value="">{t?.kigali}</option>
            {areas.map((a) => (
              <option key={a.zone} value={a.zone}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        {cityOnly && <p className="hl-note">{fill(t?.cityOnly, { area: own?.name ?? "" })}</p>}
      </div>
      <div className="hl-hero-side">
        <RentMap pins={pins} picked={zone} onPick={setZone} />
      </div>
    </section>
  );
}
