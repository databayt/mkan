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

**Stop inviting calls.** TikTok captions, the end card and comment replies no longer print the bare number: they say
"WhatsApp chat only" with `wa.me/250780984777?text=send <code> s:tiktok` (the ` s:<marker>` tail is how the chat reads
where a person came from, `src/lib/analytics/source.ts`). Only the wa.me link goes out in public text.

**Missed GSM calls → one WhatsApp message** (`pnpm calls:missed`, issue #129). The iPhone mirrors its call list to this
Mac when *Calls on Other Devices* is on; the job reads `~/Library/Application Support/CallHistoryDB/CallHistory.storedata`
read-only (copied to a temp dir first) and, for each missed incoming normal call (`ZORIGINATED=0 AND ZANSWERED=0`,
`ZSERVICE_PROVIDER=com.apple.Telephony`) of the last 2 h, queues the same localized message as the WhatsApp call-nudge
(`OutboundMessage` TENANT_ALERT, label `call-gsm:<phone>:<day>`, sent by the outbox in its 08:00-20:00 Kigali window).
Same rules as the nudge: skips the line, test phones, STOP-ers, brokers, the personal list, anyone messaged in the last
hour, and shares the 24 h claim `call-nudge:<phone>`. Each send writes a `call-log:gsm:<phone>:<at>` row and an
`AgentEvent` kind `call_nudge` with payload `{source:"gsm"}` when the caller has a chat. `--dry-run` prints and writes
nothing. If no call row is newer than 3 days it prints "Call history isn't syncing to this Mac…" and exits 0.
Run it every 5 minutes with `scripts/calls/com.databayt.mkan-missed-calls.plist` (template, not loaded; copy to
`~/Library/LaunchAgents/` and `launchctl load` it; the shell needs Full Disk Access).

**iPhone steps (the owner, on the phone that holds the SIM):**
1. Settings → Phone → **Calls on Other Devices** → On, and allow this Mac. (Needs the same Apple ID on both, and the Mac
   signed in to FaceTime.) Without it the Mac sees no GSM calls; the last row on this Mac is 2026-07-02.
2. Phone → Voicemail → Greeting → Custom: *"This is Mkan. We don't take calls — message us on WhatsApp on this number."*
   (carrier voicemail must be active).
3. Optional: Settings → Phone → **Silence Unknown Callers** — unknown numbers go to voicemail without ringing; they still
   show in the call list, so the nudge still reaches them.

WhatsApp calls are covered above. A plain mobile call to the same SIM is not seen by Evolution. Text to use everywhere:

> Mkan here — chat with us on WhatsApp: wa.me/250780984777

**Android** (on the phone that holds the SIM):
- Samsung: Phone → Settings → Quick decline messages (edit one to the text above; the caller gets it when you decline with a message). For true auto-reply on missed calls use a Routine in Bixby Routines, or an app below.
- Google Phone: Settings → Quick responses (same effect, manual per decline).
- Apps that auto-SMS missed calls: **Missed Call SMS / "Auto SMS Reply"-class apps are unreliable on newer Android** (background limits); the two to try are **Tasker** (profile: Event → Phone Missed Call, Task → Send SMS) and **MacroDroid** (Trigger: Call Ended/Missed, Action: Send SMS). Both need the SMS permission and battery-optimisation off for the app; test with a second phone.

**iPhone**:
- iOS cannot send an automatic SMS for a missed call. What works: **voicemail greeting** (Phone → Voicemail → Greeting → Custom: say "chat with us on WhatsApp, wa.me/250780984777"; carrier voicemail must be active).
- **Focus → Auto-Reply** only answers *messages* (iMessage/SMS) and, for calls, only the "Decline with message" you do by hand ("Message" button on the incoming call, editable in Settings → Phone → Respond with Text). It does not fire on missed calls. Limits: Focus auto-reply reaches contacts you allow, not unknown numbers.
