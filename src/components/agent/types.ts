import type { CostEstimate } from "./cost";
import type { AgentMemory } from "./memory";
import type { ClarifyField } from "./fields";
import type { AskKey, ReasonKey } from "./rank";
import type { HardField, MustHave, Requirements } from "./requirements";
import type { Relaxed } from "./relax";

export type AgentStatus = "RUNNING" | "WAITING" | "DONE" | "FAILED";

/**
 * What a message under the homes asked for, when it moved nothing about the search:
 * check — is it still free? · visit — to see one or meet · about — what is this? · chat — small talk ·
 * thanks · person — none of these: a person answers, on WhatsApp.
 */
export type FollowUpKind = "check" | "visit" | "about" | "chat" | "thanks" | "person";

/** Lines whose next step happens on WhatsApp (a broker check, a viewing, a person): the reply carries the chat there. */
export const handsToWhatsApp = (say: FollowUpKind) => say === "check" || say === "visit" || say === "about" || say === "person";

/**
 * The turn the homes on screen came with (-1 for none). They stay under it, so a line after them
 * ("How are you", "?", the same homes again) never moves them down the chat (2026-11-03).
 */
export function homesTurn(messages: AgentMessage[]): number {
  const i = messages.findLastIndex((m) => m.role === "agent" && m.kind === "shortlist" && !m.same);
  return i >= 0 ? i : messages.findLastIndex((m) => m.role === "agent" && m.kind === "shortlist");
}

/** done · running · waiting on a person · failed · result not certain. */
export type StepStatus = "done" | "running" | "waiting_person" | "failed" | "uncertain";

export type EventKind =
  | "requirements_extracted"
  | "asked"
  | "search_done"
  | "dedup_grouped"
  | "filtered"
  | "relaxed"
  | "ranked"
  | "needs_confirmation"
  | "shortlist_ready"
  | "broker_contact_started"
  | "broker_replied"
  | "viewing_proposed"
  | "viewing_confirmed"
  | "outcome_recorded"
  | "memory_used"
  | "memory_updated"
  | "reply_written"
  | "availability_asked"
  | "failed"
  // Silent: what the tenant did, kept for counting — never drawn as a step.
  | "feedback"
  | "card_opened"
  | "home_saved"
  | "home_dismissed";

/** Rows the steps panel never shows: the tenant's own taps, not the agent's work. */
export const SILENT_EVENTS: readonly EventKind[] = ["feedback", "card_opened", "home_saved", "home_dismissed"];

export interface AgentEventView {
  seq: number;
  kind: EventKind;
  status: StepStatus;
  payload: Record<string, unknown>;
  at: string;
}

/**
 * One answer from the question card: `q` the question (questions.ts `QUESTION_IDS`), `a` the picked
 * option's key, or `text` typed under "Other". Labels come from the dictionary when drawn.
 */
export interface QuestionAnswer {
  q: string;
  a?: string;
  text?: string;
}

/**
 * What the conversational driver (driver.ts, WhatsApp) keeps on the messages it writes: `said` the message as
 * sent (the model reads its own earlier words back), `shownIds` the homes that message put in front of the tenant,
 * `offered` the viewing times (ISO) it offered for a home, so a later "the second one" can be booked.
 */
export interface DriverNote {
  said?: string;
  shownIds?: number[];
  offered?: { id: number; at: string[] };
  driver?: true;
  /** This reply said nothing fits the tenant's price (driver.ts lowBudgetPlan): the next one must not ask the same thing again. */
  noMatch?: true;
}

export type AgentMessage =
  /** `filters` are the badges the tenant picked; they win over the text. `clear` empties fields (a refine chip). */
  /** `wa`: the WhatsApp message id it came in as — a retried webhook or the fallback poll is answered once. */
  /** `pin`: the home a ref named ("K5808" from a TikTok post) — it leads the shortlist when it still fits. */
  /** `origin`: the web chat a WhatsApp chat was started from (`ref:`) — a broker's answer is marked there too. */
  /** `answers`: the question card it was sent from (question-card.tsx) — the turn is drawn as its answered card. */
  | { role: "user"; text: string; at: string; filters?: Record<string, unknown>; clear?: string[]; wa?: string; pin?: number; agency?: string; origin?: string; answers?: QuestionAnswer[] }
  | { role: "agent"; kind: "ask"; field: HardField; at: string }
  /**
   * A vague first message missing several things at once: one stepper card asks
   * them all (`fields`, most result-changing first); its Submit sends one message.
   */
  | { role: "agent"; kind: "clarify"; fields: ClarifyField[]; at: string }
  /**
   * `relaxed`: details widened to find these; `refine`: a field offered as a follow-up question.
   * `text`: the reply Claude wrote (guarded) — else the template; `pendingText` while it is being written.
   */
  /** `pin`: the home the tenant's ref named — `found` false when it is gone (rented, or its ad was taken down). */
  /** `checked`: the message asked for the pinned home's check itself ("Check K1234 for me" from /find's card) and it ran (availability.ts askBroker). */
  /** `today`: the homes @mkan.rw posted on the Kigali `day` (today-pure.ts, today.ts) — WhatsApp ends the list on the /today link; `earlier` when today had none yet (2026-11-15). */
  /** `same`: exactly the homes the last shortlist showed, in the same order — the message moved nothing ("How are you", "?"); WhatsApp says so instead of sending them again (2026-11-02). */
  | ({ role: "agent"; kind: "shortlist"; count: number; relaxed?: Relaxed[]; refine?: HardField; text?: string; pendingText?: boolean; demand?: boolean; asked?: number; pin?: { id: number; found: boolean }; same?: boolean; checked?: "asked" | "slow" | "handed" | "none" | "unreachable"; today?: { day: string; earlier?: boolean }; at: string } & DriverNote)
  /** A question about renting, answered from knowledge.ts, or a greeting; no search ran. */
  | ({ role: "agent"; kind: "answer"; topic: "question" | "other"; text?: string; at: string } & DriverNote)
  /**
   * Under the homes on /find, a message that moved nothing ("How are you", "?", "Can we meet now",
   * "thanks"): one line back, no search ran, and the homes stay where they were (2026-11-03).
   * WhatsApp answers the same messages before a turn starts (whatsapp-chat.ts). `listingId`: a "check"
   * that named its home by number, an unconfirmed broker home — its broker's answer is fetched on WhatsApp.
   */
  | { role: "agent"; kind: "followUp"; say: FollowUpKind; listingId?: number; at: string }
  /** `demand`: the search was kept as a TenantRequest; `asked`: brokers messaged for it now. */
  | { role: "agent"; kind: "none"; stay?: "short" | "long"; demand?: boolean; asked?: number; pin?: { id: number; found: boolean }; at: string }
  /** The tenant asked for a few nights: the agent covers monthly rentals only, so no search ran (2026-10-24). */
  | { role: "agent"; kind: "monthlyOnly"; at: string }
  | { role: "agent"; kind: "error"; at: string };

export interface ShortlistItem {
  id: number;
  path: string;
  title: string;
  photo: string | null;
  district: string | null;
  /** Kigali zone slug (neighbourhood, else sector) — the card names it in the reader's language. */
  zone?: string | null;
  /** The listing's type in the tenant's words; null when the ad does not say. */
  homeType?: "apartment" | "house" | "room" | null;
  /** Known furnishing; null when the ad does not say. */
  furnished?: boolean | null;
  bedrooms: number | null;
  bathrooms: number | null;
  rating: number | null;
  reviews: number | null;
  currency: string;
  rentPeriod: "NIGHTLY" | "MONTHLY";
  score: number;
  reasons: ReasonKey[];
  cost: CostEstimate;
  duplicates: number;
  /** unconfirmed → asked (a broker was messaged) → confirmed | rented | no_reply. */
  availability: "unconfirmed" | "asked" | "confirmed" | "rented" | "no_reply";
  /** Set for a broker lead (an unpublished TikTok home): where the ad lives. */
  lead?: { handle: string | null; sourceUrl: string | null };
  /** Once a broker says the home is available: their number, for the tenant to call or WhatsApp. */
  brokerPhone?: string | null;
  /** Phase 3 — the viewing being arranged for this home. */
  viewing?: ViewingView;
  /** The tenant's must-haves this home has, and the ones only the broker can answer. */
  mustHaves?: { matched: MustHave[]; unknown: MustHave[] };
  /** Details the tenant asked for that the ad does not state — "ask the broker". */
  ask?: AskKey[];
  /** Distance from the place the tenant wants to be near. */
  place?: { name: string; km: number };
  /** One line, written by Claude from this card's facts: why it fits. */
  why?: string;
  /** When the ad was posted (ISO): the TikTok post date, else when Mkan first saw it. */
  adAt?: string | null;
}

export interface ViewingView {
  requestId: string;
  slots: string[];
  chosen: string | null;
  confirmed: boolean;
  scheduledFor: string | null;
  outcome: string | null;
}

export interface AgentTaskView {
  id: string;
  status: AgentStatus;
  locale: string;
  messages: AgentMessage[];
  requirements: Requirements | null;
  shortlist: ShortlistItem[];
  events: AgentEventView[];
  startedAt: string;
  /** Status, updatedAt and last event seq — the poll answers 204 while it holds. */
  version: string;
  /** The unmet demand kept for this chat, if any: whether the tenant left a number. */
  demand: { optedIn: boolean; status: string } | null;
}

/** One row of the ☰ chat list (`GET /api/agent/chats`). */
export interface AgentChatRow {
  id: string;
  /** The tenant's first words; the row prefers a title built from `requirements`. */
  title: string | null;
  requirements: Requirements | null;
  updatedAt: string;
  status: AgentStatus;
  homes: number;
  /** A broker confirmed one of its homes is available. */
  confirmed: boolean;
}

export interface AgentChatsView {
  chats: AgentChatRow[];
  /** Pass as `?before=` for the next page; null at the end. */
  next: string | null;
  signedIn: boolean;
  memory: AgentMemory | null;
}

/** The empty /find for a returning tenant (`GET /api/agent/welcome`). */
export interface AgentWelcomeView {
  /** The remembered search, as requirements — what "Continue" sends. Null for a first visit. */
  search: Partial<Requirements> | null;
  /** Homes listed since the last search that fit it, best first. */
  homes: ShortlistItem[];
  since: string | null;
  /** How many homes @mkan.rw posted today (Kigali day) — the welcome's "N homes posted today"; 0 or missing for none. */
  today?: number;
}
