/**
 * The filler Mkan never writes (2026-11-30): the stock phrases of a customer-service bot. One list, shared by the
 * driver's guard (driver-pure.ts), the notice guard (voice-pure.ts) and the writer's guard (writer.ts), so a wording
 * banned in one lane is banned in all of them. Warm is fine; padded is not.
 */
export const FILLER_RE =
  /\bgreat question\b|\b(?:i|we)(?:'d| would) be (?:happy|glad|delighted) to\b|\bfeel free\b|\bdon['’]t hesitate\b|\bdo not hesitate\b|\bcertainly[!.]|\babsolutely[!]|\bof course[!]|\bn['’]hésitez pas\b|\bexcellente question\b|\bbonne question\b|\bavec plaisir[!.]|\bje serais (?:ravi|ravie|heureux|heureuse)\b|\bbien sûr ?!|\bcertainement ?!|\bhappy to help\b|سؤال (?:رائع|ممتاز)|لا تتردد|بكل سرور/i;

/** A greeting that opens a message (hi, muraho, bonjour, مرحبا…): warm on the person's first turn, noise after it. */
export const GREETING_OPEN_RE =
  /^\s*(?:hi|hello|hey|hiya|good (?:morning|afternoon|evening)|muraho|mwiriwe|mwaramutse|bonjour|bonsoir|salut|salam|jambo|habari|مرحبا|مرحباً|أهلا|أهلاً|اهلا|السلام عليكم|صباح الخير|مساء الخير)\b/i;

/** A message that opens with a greeting although this is not the person's first turn (and they did not just greet us). */
export function greetsAfterFirstTurn(text: string, firstTurn: boolean, tenantText = ""): boolean {
  if (firstTurn) return false;
  if (GREETING_OPEN_RE.test(tenantText)) return false;
  return GREETING_OPEN_RE.test(text);
}

/** Question marks in a message, Latin and Arabic: a clarifying turn asks ONE. */
export const questionCount = (text: string): number => (text.match(/[?؟]/g) ?? []).length;
