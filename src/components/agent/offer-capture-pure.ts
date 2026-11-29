/**
 * Every broker reply is read for an offer (2026-11-29) — pure half. Brokers offer homes in the middle of other
 * answers ("Not available — But we have another choice at KABEZA 2bedrooms for 350k", "This one is taken … I have 1
 * bedroom seating room price 200k, Kicukiro Kagarama Niboyi") and, before this, the line only read an offer when the
 * reply answered a demand brief. A priced offer (a rent beside a place or a size, or photos) is a lead; the broker's
 * answer back is "Great, we have a tenant for that. Can we come <slot>?" instead of "Thanks for letting us know".
 *
 * Nothing here touches the database: offer-capture.ts keeps the lead and offers it to open tenants.
 */
import { readsAsOffer } from "./brief-pure";
import { pickPhrase } from "./broker-message";
import { parseBrokerReply } from "./broker-reply";

/** "I have another one…": a reply that offers a home beside whatever it also answers. */
const OTHER_PHRASE = /\b(?:another|other (?:one|home|house|apartment|room|place)s?|one more|also (?:have|got)|(?:i|we) (?:do )?(?:have|got)|there(?:'s| is) (?:a|an|one)|nfite|dufite|ariko mfite|indi nzu|j'?ai|nous avons)\b/i;

export interface LooseOffer {
  area: string | null;
  bedrooms: number | null;
  /** RWF a month. */
  rent: number;
  furnished: boolean | null;
  /** The broker's own words, kept on the lead. */
  text: string;
  link: string | null;
}

/**
 * The home a reply offers, or null. `liveAsk`: the reply answers a live "is this available?" question, where a rent
 * and a place most likely describe THAT home — then only a reply that says "another / I have" is an offer. Needs a
 * rent beside a place, a size or photos: a link or photos with no rent are not a lead (a person reads them).
 */
export function readLooseOffer(text: string | null | undefined, photoCount: number, opts: { liveAsk?: boolean } = {}): LooseOffer | null {
  const raw = (text ?? "").trim();
  if (!raw && photoCount === 0) return null;
  const r = parseBrokerReply(raw);
  if (r.asksIfBot) return null;
  if (opts.liveAsk && !OTHER_PHRASE.test(raw)) return null;
  const o = readsAsOffer(raw, photoCount, r);
  if (!o?.priced) return null;
  const rent = r.price ?? null;
  // A rent in another currency is not a Kigali rent in francs.
  if (rent == null) return null;
  return { area: r.place ?? null, bedrooms: r.bedrooms ?? null, rent, furnished: r.furnished ?? null, text: raw.slice(0, 300), link: o.link };
}

type Lang = "EN" | "FR" | "RW";
const langOf = (l: string | null | undefined): Lang => (l === "FR" || l === "RW" ? l : "EN");

/**
 * The broker's answer to an offered home: a tenant waits (when one's brief fits it) and two times Mkan's person can
 * be at the house. `matched` false means no open tenant fits yet: the line says it will show it, and still asks to come.
 */
export function offerAckMessage(seed: string, lang: string | null | undefined, o: { slots: readonly string[]; matched: boolean; area?: string | null }): string {
  const l = langOf(lang);
  const join = l === "FR" ? " ou le " : l === "RW" ? " cyangwa " : " or ";
  const when = o.slots.slice(0, 2).join(join);
  const where = o.area ? ` (${o.area})` : "";
  if (l === "FR") {
    const head = o.matched ? ["Super, nous avons un locataire pour celle-là.", "Parfait, un locataire cherche justement ça."] : ["Merci, c'est noté. Nous la montrerons aux locataires qui cherchent" + where + "."];
    const ask = when ? ` Pouvons-nous passer le ${when} ?` : " Quel jour pouvons-nous passer ?";
    return `${pickPhrase(seed, head)}${ask} Des photos nous aideraient.`;
  }
  if (l === "RW") {
    const head = o.matched ? ["Murakoze, dufite umukiriya w'iyo nzu.", "Byiza, hari umukiriya ushaka nk'iyo."] : ["Murakoze, twabyanditse. Tuzayereka abakiriya" + where + "."];
    const ask = when ? ` Twaza ${when}?` : " Twaza umunsi uwuhe?";
    return `${pickPhrase(seed, head)}${ask} Amafoto yadufasha.`;
  }
  const head = o.matched ? ["Great, we have a tenant for that.", "Great, a tenant is looking for exactly that."] : [`Great, thank you, noted. We'll show it to tenants looking${where ? ` in ${o.area}` : ""}.`];
  const ask = when ? ` Can we come ${when}?` : " Which day can we come?";
  return `${pickPhrase(seed, head)}${ask} Photos, if you have them, would help.`;
}
