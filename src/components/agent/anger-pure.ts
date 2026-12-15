/**
 * A message from someone Mkan is annoying or has let down (databayt/mkan#153): what it is about, or null. Read from their words
 * only, pure. It answers nothing and changes nothing in the chat; it puts the chat in front of a person (anger.ts) and into
 * the "calm" numbers on /monetize. Careful by design: a price complaint or a plain "no" is not anger at us.
 */
export type Anger = "repeated" | "waiting" | "lost" | "trust" | "bothered" | "upset";

const RULES: [Anger, RegExp][] = [
  // "stop by tomorrow" / "bus stop" are not this: the outbox's own opt-out reader handles a real STOP.
  ["bothered", /\b(?:stop (?:sending|messaging|texting|asking|disturbing|bothering)|(?:don'?t|do not) (?:disturb|bother|text|message) me|you keep (?:on )?(?:asking|sending|texting|messaging)|too many (?:messages|texts)|leave me alone|every ?day you (?:ask|text|send)|arr[êe]tez de|vous me d[ée]rangez|mu(?:ra)?mbuza amahoro|murandushya)\b|أزعجتم|تزعجون|كفاية رسائل/iu],
  ["trust", /\b(?:scam(?:mers?|ming)?|fraud|thieves|thief|liars?|you(?:'re| are) lying|you lied|cheat(?:ers?|ing)? (?:me|us|people)|arnaque|menteurs?|voleurs?|murabeshya|mwambeshye|murambeshya|abatekamutwe|matapeli|waongo)\b|نصاب|احتيال|كذاب|تكذبون/iu],
  ["lost", /\bwrong (?:pin|place|location|address|house|direction)s?\b|\b(?:location|pin|address) (?:is|was) (?:wrong|not correct|incorrect|fake)\b|\bnobody (?:is|was|came|showed)\b|\bno ?one (?:is here|was there|came|showed up)\b|\b(?:mauvaise adresse|personne n'est venu)\b/iu],
  ["repeated", /\b(?:i|we) (?:have )?(?:already|just) (?:told|said|answered|sent|gave|replied|explained)\b|\b(?:i|we) told you\b|\byou (?:already )?asked (?:me )?(?:this|that|already|before)\b|\b(?:asking|ask) (?:me )?(?:the )?same (?:thing|question)\b|\bsame question\b|\bje vous ai d[ée]j[àa] (?:dit|r[ée]pondu)\b|\bna(?:bi)?ba(?:bwiye|shubije)\b|قلت لك|قلت لكم|سبق (?:أن|وقلت)/iu],
  ["waiting", /\b(?:i(?:'m| am)|we(?:'re| are)) still waiting\b|\bstill waiting\b|\bwaiting (?:for (?:hours|days|long)|since)\b|\bwhy (?:aren'?t|are) you (?:not )?(?:answering|replying|responding)\b|\bno ?(?:one|body) (?:answers|replies|is replying|is answering)\b|\btoujours en attente\b|\bndacyategereje\b|لا أحد يرد|ما زلت أنتظر|لسه مستني/iu],
  ["upset", /\b(?:wast(?:e|ing|ed) (?:of )?(?:my|our) time|waste of time|not serious|unserious|very bad service|bad service|useless|disappointed|this is (?:ridiculous|nonsense)|i give up|fed up|perte de temps|pas s[ée]rieux|ntimuri serious|muntesha igihe|mnapoteza muda)\b|تضييع وقت|مو جادين|زهقت/iu],
];

export function readAnger(text: string | null | undefined): Anger | null {
  const t = (text ?? "").replace(/[’`]/g, "'").trim();
  if (t.length < 4 || t.length > 600) return null;
  for (const [kind, re] of RULES) if (re.test(t)) return kind;
  return null;
}

/** What a person should know and do, for the #mkan card. */
export const ANGER_WORDS: Record<Anger, string> = {
  bothered: "feels we write too much",
  trust: "doubts we are honest",
  lost: "was sent to a wrong place, or found nobody there",
  repeated: "had to say the same thing twice",
  waiting: "is still waiting for an answer",
  upset: "is unhappy with us",
};
