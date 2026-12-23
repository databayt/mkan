#!/usr/bin/env bash
# The TikTok lane's tick (06:00 and 15:00), run by the Hermes gateway's cron (no agent, no model).
# Installed to ~/.hermes/scripts/mkan-tiktok-sweep.sh by scripts/crm/install-tiktok-sweep.sh.
#
# Two halves (2026-11-01). The tick takes the lock and starts the run detached from the
# gateway (detached.sh): a gateway restart used to kill the run mid-way (07:48 on 11-01,
# during the mirror). The run itself (`--run`) does the work and posts its own failure to
# #mkan; the sweep's --notify posts the day's counts. Hermes delivers this script's stdout
# to #mkan — so the tick prints only when the previous run still holds the lock.
# Full output goes to .data/tiktok/sweep.log as it did under launchd.
set -uo pipefail
REPO="${MKAN_REPO:-/Users/abdout/mkan}"
LOGDIR="$REPO/scripts/crm/.data/tiktok"
LOCK="$LOGDIR/.sweep.lock"
FETCH_LIMIT="${TIKTOK_DAILY_LIMIT:-40}"
READ_LIMIT="${TIKTOK_READ_LIMIT:-80}"
# A run past this is stuck (10-27's evening run took 15 h and ate the next morning's slot).
MAX_MINUTES="${TIKTOK_MAX_MINUTES:-150}"
export PATH="/opt/homebrew/bin:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin"
# The gateway's SLACK_HOME_CHANNEL is Hermes' own home; the sweep's summary belongs in #mkan.
unset SLACK_HOME_CHANNEL
mkdir -p "$LOGDIR"
# lane.sh: who holds the lock, and waiting for the internet (the Mac sleeps with its lid shut).
. "$REPO/scripts/crm/hermes/lane.sh"
LANE_JOB=hermes:mkan-tiktok-sweep

if [ "${1:-}" != "--run" ]; then
  # A live run holds the lock — paused by sleep, or waiting for the network: let it be.
  lane_tick "$LOCK" 'tiktok-sweep\.sh' || exit 0
  if ! /bin/bash "$REPO/scripts/crm/hermes/detached.sh" /bin/bash "$0" --run; then
    rm -rf "$LOCK"
    echo "⚠️ TikTok sweep could not start detached from the gateway"
  fi
  exit 0
fi

# ── the run, outside the gateway ────────────────────────────────────────────
lane_own "$LOCK"
cd "$REPO" || exit 0
# The tick may have fired in a short maintenance wake (lid shut, network off): wait for the
# internet — wall clock, up to 10 h — instead of failing every stage. A run that finds it
# never comes back exits quietly; the next tick tries again.
wait_ready 600 || { lane_end defer "$(lane_not_ready)"; exit 0; }
tiktok_ready || { lane_end fail "the TikTok Chrome (:9223) hangs every CDP attach, even after a restart"; echo "⚠️ The TikTok Chrome is stuck — restart it: launchctl kickstart -k gui/$(id -u)/com.databayt.tiktok-chrome"; exit 0; }
started=$(date +%s)
echo "── $(date '+%Y-%m-%d %H:%M:%S') hermes cron (detached) ──" >>"$LOGDIR/sweep.log"
# Job control: each background job gets its own process group, so the cap can stop the whole run.
set -m
# More searches and more candidate accounts vetted per run: the directory's goal is 1,000
# brokers and agencies (2026-11-05); each run used 1 TikTok + 3 web searches and vetted 12.
/usr/bin/caffeinate -i pnpm -s crm:tiktok --apply --notify \
  --fetch-limit="$FETCH_LIMIT" --read-limit="$READ_LIMIT" \
  --queries="${TIKTOK_SEARCH_QUERIES:-6}" --tiktok-queries="${TIKTOK_SEARCH_TT:-3}" --vet="${TIKTOK_VET:-30}" \
  >>"$LOGDIR/sweep.log" 2>>"$LOGDIR/sweep.err.log" &
pid=$!
# The cap: a run still going after MAX_MINUTES is stopped, so the next tick finds the lane free.
( sleep $((MAX_MINUTES * 60)); kill -TERM -- "-$pid" 2>/dev/null && echo "  ! stopped after ${MAX_MINUTES} min" >>"$LOGDIR/sweep.log" ) &
watchdog=$!
wait "$pid"
code=$?
kill -- "-$watchdog" 2>/dev/null
mins=$(( ($(date +%s) - started) / 60 ))

if [ "$code" -eq 0 ]; then
  # The photos other homes came with, without people and phone numbers. The last days' homes only: cleaning the older ones
  # hides about 140 of them, and that is Abdout's call. It runs the gate itself.
  # First of all: the steps below take an hour or more, and a broker's face must not stay up that long.
  /usr/bin/timeout 15m pnpm -s exec tsx scripts/crm/home-stills.ts --apply --days=3 >>"$LOGDIR/sweep.log" 2>>"$LOGDIR/sweep.err.log" || true
  # The day's new homes get their video on mkan web (Abdout, 2026-11-15): the clean + the ffmpeg enhance
  # (--fast: the AI upscale is ~20 min a home), newest first, from the files the intake just kept.
  # A failure here never fails the sweep; tt:web records its own run (tiktok-web).
  /usr/bin/caffeinate -i /usr/bin/timeout "${TIKTOK_WEB_MAX_MINUTES:-60}m" \
    pnpm -s tt:web --fast --apply --limit="${TIKTOK_WEB_LIMIT:-40}" >>"$LOGDIR/sweep.log" 2>>"$LOGDIR/sweep.err.log" || true
  # Photos, title and description made from each home's own video (Abdout, 2026-12-18: automatic, no approval).
  # It holds its own lock, so a run started from the Kun app is never doubled; its own limit ends it between homes,
  # the outer timeout only stops a stuck one. It records its own run (tiktok-photos) and never fails the sweep.
  # On mains power and with memory to spare only: it keeps the graphics chip busy, and the next sweep catches up.
  if [ "${TIKTOK_PHOTOS:-1}" = 1 ] && pmset -g batt | head -n 1 | grep -q "AC Power" && [ "$(sysctl -n kern.memorystatus_vm_pressure_level)" -le 2 ]; then
    /usr/bin/caffeinate -i /usr/bin/timeout "$((${TIKTOK_PHOTOS_MINUTES:-45} + 20))m" \
      pnpm -s tt:photos --apply --limit="${TIKTOK_PHOTOS_LIMIT:-60}" --minutes="${TIKTOK_PHOTOS_MINUTES:-45}" \
      >>"$LOGDIR/sweep.log" 2>>"$LOGDIR/sweep.err.log" || true
  else
    echo "home photos skipped: on battery, short of memory, or switched off" >>"$LOGDIR/sweep.log"
  fi
  # Then the trust gate again: a home held only by "photo-phone" passes once its video is up. Counts only.
  /usr/bin/timeout 10m pnpm -s listings:gate --source=TIKTOK --apply >>"$LOGDIR/sweep.log" 2>>"$LOGDIR/sweep.err.log" || true
  lane_end ok
else
  lane_end fail "TikTok sweep exit $code after ${mins} min: $(grep -v '^[[:space:]]*$' "$LOGDIR/sweep.err.log" | tail -n 1 | cut -c1-160)"
  {
    echo "⚠️ TikTok sweep failed (exit $code after ${mins} min). Last errors:"
    tail -n 8 "$LOGDIR/sweep.err.log" | cut -c1-240
    echo "Log: $LOGDIR/sweep.log"
  } | lane_alert
fi
exit 0
