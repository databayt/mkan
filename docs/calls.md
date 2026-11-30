# Calls to the Mkan line become a chat

Someone rings +250 780 984 777. The phone keeps ringing (it is the owner's own phone). If the call is missed or
declined, the caller gets **one** short WhatsApp message in their language, asking area and budget. It never promises
a call back. Why: 0 viewings and 0 deals so far; the chat is where the shortlist, the broker ask and the booking live.

## How it works

- Evolution API v2 (Baileys) emits the `call` event. Webhook event name: **`CALL`** (lowercase `call` in the payload).
  Source: `EvolutionAPI/evolution-api` `whatsapp.baileys.service.ts` (`events.call` → `sendDataWebhook(Events.CALL, call)`).
- Payload: `{ "event": "call", "instance": "mkan", "data": { "chatId", "from", "id", "date", "offline", "status", "isVideo", "isGroup" } }`.
  `status`: `offer` (ringing) · `ringing` · `timeout` (missed) · `reject` · `accept` · `terminate`. `from` can be an `@lid`.
- The hook (`src/app/api/whatsapp/hook/[token]/route.ts`, same token check) passes calls to `src/components/agent/call-nudge.ts`
  (rules in `call-nudge-pure.ts`):
  - `offer`: wait 25 s; an `accept` in that time cancels it. `timeout` / `reject`: send at once. Groups, replays older than 10 min: ignored.
  - Not sent to: the line itself, test phones, STOP-ers, brokers, the personal list, contacts labelled personal/vendor/broker/landlord,
    anyone we messaged in the last hour, anyone nudged in the last 24 h (atomic claim: WaState `call-nudge:<phone>`).
  - Language: the caller's stored preference (`prefer-lang.ts`), else a guess from the country code, else English.
- **Count for /monetize ("calls → chat")**: WaState rows `call-log:<callId>` with `value.kind = "call_nudge"`
  (value: `phone, lang, status, isVideo, at`). Skipped calls are `kind = "call_skip"` with a `why`.
  When the caller already has a chat task, an `AgentEvent` of kind `call_nudge` is also written on it.

## What the owner must switch on (Evolution instance `mkan`)

Add `CALL` to the instance webhook's events. Exact setting (one of):

1. `pnpm wa:pair --webhook-only` — `setWebhook` now sends `events: ["MESSAGES_UPSERT", "CALL"]`.
2. Or by hand: `POST {EVOLUTION}/webhook/set/mkan` with
   `{"webhook":{"enabled":true,"url":"<the hook url>","byEvents":false,"base64":false,"events":["MESSAGES_UPSERT","CALL"]}}`.

Leave **Reject Calls** (`rejectCall`) and **Call message** (`msgCall`) in the instance Settings **off**: the first hangs up on
people, and the second sends a canned text to everyone including a friend. Our nudge is the filtered version of that.
Nothing was changed on the instance by this work.

## The normal phone call (GSM) side

WhatsApp calls are covered above. A plain mobile call to the same SIM is not seen by Evolution. Text to use everywhere:

> Mkan here — chat with us on WhatsApp: wa.me/250780984777

**Android** (on the phone that holds the SIM):
- Samsung: Phone → Settings → Quick decline messages (edit one to the text above; the caller gets it when you decline with a message). For true auto-reply on missed calls use a Routine in Bixby Routines, or an app below.
- Google Phone: Settings → Quick responses (same effect, manual per decline).
- Apps that auto-SMS missed calls: **Missed Call SMS / "Auto SMS Reply"-class apps are unreliable on newer Android** (background limits); the two to try are **Tasker** (profile: Event → Phone Missed Call, Task → Send SMS) and **MacroDroid** (Trigger: Call Ended/Missed, Action: Send SMS). Both need the SMS permission and battery-optimisation off for the app; test with a second phone.

**iPhone**:
- iOS cannot send an automatic SMS for a missed call. What works: **voicemail greeting** (Phone → Voicemail → Greeting → Custom: say "chat with us on WhatsApp, wa.me/250780984777"; carrier voicemail must be active).
- **Focus → Auto-Reply** only answers *messages* (iMessage/SMS) and, for calls, only the "Decline with message" you do by hand ("Message" button on the incoming call, editable in Settings → Phone → Respond with Text). It does not fire on missed calls. Limits: Focus auto-reply reaches contacts you allow, not unknown numbers.
