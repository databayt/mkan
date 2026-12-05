"use client"

/**
 * The report block's UI: a trigger (footer link, icon or button) that opens a
 * dialog (>= 768px) or a full-height bottom sheet (< 768px) with the report form
 * and a "My reports" tab. Thin client over services/report: the form never sees
 * a key; `submitReport` / `myReports` run on the server.
 *
 * Language comes from the `lang` prop, else the `[lang]` route param, never from
 * `document` at render time (that mis-hydrated the Arabic dialog). Direction is
 * set on the portal content because the portal mounts outside the page's `dir`.
 */
import * as React from "react"
import { useParams } from "next/navigation"
import {
  Bug,
  Camera,
  Check,
  ChevronDown,
  Copy,
  Loader2,
  Mic,
  Square,
  Trash2,
  X,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"

import { myReports, submitReport } from "../../lib/report-client/actions"
import {
  getConsoleErrors,
  installConsoleBuffer,
} from "../../lib/report-client/console-buffer"
import {
  buildReportPayload,
  collectContext,
  floorFor,
  meetsFloor,
} from "../../lib/report-client/payload"
import {
  REPORT_CATEGORIES,
  REPORT_LIMITS,
  REPORT_SEVERITIES,
  type MineResult,
  type ReportCategory,
  type ReportError,
  type ReportSeverity,
  type SubmitResult,
} from "../../lib/report-client/schema"
import { uploadReportFile } from "../../lib/report-client/upload-client"
import {
  REPORT_CATEGORY_LABELS,
  format,
  resolveDictionary,
  type ReportDict,
  type ReportDictKey,
  type ReportLang,
} from "./dictionary"
import { MyReports } from "./my-reports"
import { captureScreenshot, type Screenshot } from "./screenshot"
import { useVoiceRecorder } from "./voice"

const COOLDOWN_MS = 60_000
const DESKTOP_QUERY = "(min-width: 768px)"

export interface ReportIssueProps {
  /** "text" = underlined footer link, "icon" = bug icon button, "button" = outline button. Default "text". */
  variant?: "text" | "icon" | "button"
  /** Active language. Defaults to the `[lang]` route param, then "en". */
  lang?: ReportLang
  /** True when the visitor is signed in: sets the intake floor (10 chars vs 30) and hides the captcha. */
  signedIn?: boolean
  /** Use the lowest floor (10 chars), for pages people reach because they cannot sign in. */
  lowFloor?: boolean
  /** Sent with every report so a fix can be tied to a release. */
  appVersion?: string
  /** The app's codebase.lock.json version of this block. */
  lockVersion?: string
  /** Per-key overrides for the built-in dictionary. */
  strings?: Partial<ReportDict>
  /** Where the screenshot and voice note are uploaded (`createReportUploadRoute()`). */
  uploadUrl?: string
  /** Feature switches. All on by default; voice also hides itself where MediaRecorder is missing. */
  screenshot?: boolean
  voice?: boolean
  mine?: boolean
  /** Cloudflare Turnstile site key. Shown to anonymous reporters only; absent = no captcha. */
  turnstileSiteKey?: string
  signInHref?: string
  /** Replace the server actions (tests, demos, custom transport). */
  onSubmit?: (payload: ReturnType<typeof buildReportPayload>) => Promise<SubmitResult>
  loadMine?: () => Promise<MineResult>
  /** Controlled open state. The block also opens on `window.dispatchEvent(new CustomEvent("open-report-issue", { detail: { description } }))`. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  className?: string
  iconClassName?: string
}

export function ReportIssue({
  variant = "text",
  lang,
  signedIn = false,
  lowFloor = false,
  appVersion,
  lockVersion,
  strings,
  uploadUrl = "/api/report/upload",
  screenshot: screenshotEnabled = true,
  voice: voiceEnabled = true,
  mine: mineEnabled = true,
  turnstileSiteKey,
  signInHref = "/login",
  onSubmit = submitReport,
  loadMine = myReports,
  open: openProp,
  onOpenChange,
  className,
  iconClassName,
}: ReportIssueProps) {
  const params = useParams<{ lang?: string }>()
  const activeLang: ReportLang = lang ?? (params?.lang === "ar" ? "ar" : "en")
  const dir = activeLang === "ar" ? "rtl" : "ltr"
  const t = React.useMemo(
    () => resolveDictionary(activeLang, strings),
    [activeLang, strings]
  )
  const isDesktop = useMediaQuery(DESKTOP_QUERY)

  const [openState, setOpenState] = React.useState(false)
  const open = openProp ?? openState
  const setOpen = React.useCallback(
    (next: boolean) => {
      setOpenState(next)
      onOpenChange?.(next)
    },
    [onOpenChange]
  )
  const [seed, setSeed] = React.useState<string | undefined>()

  // Keep the last console errors from the moment the page loads, not the moment the dialog opens.
  React.useEffect(() => {
    installConsoleBuffer()
  }, [])

  // The chatbot's "Report a problem" opens this with the member's own text to edit.
  React.useEffect(() => {
    const onEvent = (event: Event) => {
      const text = (event as CustomEvent<{ description?: string }>).detail
        ?.description
      setSeed(typeof text === "string" ? text.slice(0, REPORT_LIMITS.maxChars) : undefined)
      setOpen(true)
    }
    window.addEventListener("open-report-issue", onEvent)
    return () => window.removeEventListener("open-report-issue", onEvent)
  }, [setOpen])

  const panel = (
    <ReportPanel
      t={t}
      lang={activeLang}
      signedIn={signedIn}
      lowFloor={lowFloor}
      appVersion={appVersion}
      lockVersion={lockVersion}
      uploadUrl={uploadUrl}
      screenshotEnabled={screenshotEnabled}
      voiceEnabled={voiceEnabled}
      mineEnabled={mineEnabled}
      turnstileSiteKey={turnstileSiteKey}
      signInHref={signInHref}
      onSubmit={onSubmit}
      loadMine={loadMine}
      seed={seed}
      onClose={() => setOpen(false)}
    />
  )

  return (
    <>
      <ReportTrigger
        variant={variant}
        label={t.triggerText}
        ariaLabel={t.triggerAriaLabel}
        onClick={() => {
          setSeed(undefined)
          setOpen(true)
        }}
        className={className}
        iconClassName={iconClassName}
      />

      {isDesktop ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent
            dir={dir}
            data-report-ignore=""
            className="max-h-[90dvh] gap-4 overflow-y-auto sm:max-w-lg"
          >
            <DialogHeader className="text-start">
              <DialogTitle>{t.title}</DialogTitle>
              <DialogDescription>{t.description}</DialogDescription>
            </DialogHeader>
            {open && panel}
          </DialogContent>
        </Dialog>
      ) : (
        <MobileSheet open={open} onOpenChange={setOpen} dir={dir} t={t}>
          {open && panel}
        </MobileSheet>
      )}
    </>
  )
}

// ─── panel: form, success, my reports ─────────────────────────────────────

type Phase =
  | { name: "form" }
  | { name: "sending" }
  | { name: "success"; result: Extract<SubmitResult, { ok: true }>; attachmentFailed: boolean }

const ERROR_KEY: Record<ReportError, ReportDictKey> = {
  invalid: "errorInvalid",
  unavailable: "errorUnavailable",
  config: "errorConfig",
  unauthorized: "errorGeneric",
}

interface PanelProps {
  t: ReportDict
  lang: ReportLang
  signedIn: boolean
  lowFloor: boolean
  appVersion?: string
  lockVersion?: string
  uploadUrl: string
  screenshotEnabled: boolean
  voiceEnabled: boolean
  mineEnabled: boolean
  turnstileSiteKey?: string
  signInHref: string
  onSubmit: NonNullable<ReportIssueProps["onSubmit"]>
  loadMine: NonNullable<ReportIssueProps["loadMine"]>
  seed?: string
  onClose: () => void
}

function ReportPanel(props: PanelProps) {
  const { t, lang, signedIn, lowFloor } = props
  const [tab, setTab] = React.useState<"new" | "mine">("new")
  const [phase, setPhase] = React.useState<Phase>({ name: "form" })
  const [error, setError] = React.useState<string | null>(null)

  const [description, setDescription] = React.useState(props.seed ?? "")
  const [category, setCategory] = React.useState<ReportCategory>("other")
  const [steps, setSteps] = React.useState("")
  const [expected, setExpected] = React.useState("")
  const [actual, setActual] = React.useState("")
  const [severity, setSeverity] = React.useState<ReportSeverity | "">("")
  const [captchaToken, setCaptchaToken] = React.useState<string | null>(null)

  const [wantShot, setWantShot] = React.useState(false)
  const [shot, setShot] = React.useState<{
    state: "working" | "ready" | "failed"
    image?: Screenshot
  } | null>(null)
  const voice = useVoiceRecorder()

  const [cooldownUntil, setCooldownUntil] = React.useState<number | null>(null)
  const cooldownActive = useCooldown(cooldownUntil)

  const floor = floorFor({ signedIn, lowFloor })
  const trimmed = description.trim()
  const ok = meetsFloor(description, floor)
  const needsCaptcha = !signedIn && Boolean(props.turnstileSiteKey)
  const canSend =
    ok &&
    phase.name === "form" &&
    !cooldownActive &&
    (!needsCaptcha || Boolean(captchaToken)) &&
    shot?.state !== "working" &&
    voice.phase !== "recording"

  // Object URLs are revoked when the screenshot goes or the panel closes.
  const shotUrl = shot?.image?.url
  React.useEffect(() => () => (shotUrl ? URL.revokeObjectURL(shotUrl) : undefined), [shotUrl])

  async function toggleScreenshot(next: boolean) {
    setWantShot(next)
    if (!next) return setShot(null)
    setShot({ state: "working" })
    try {
      // One frame so the checkbox state paints before the (heavy) capture.
      await new Promise((r) => requestAnimationFrame(() => r(null)))
      setShot({ state: "ready", image: await captureScreenshot() })
    } catch {
      setShot({ state: "failed" })
    }
  }

  async function send() {
    if (!canSend) return
    setPhase({ name: "sending" })
    setError(null)

    let attachmentFailed = false
    let screenshotKey: string | undefined
    let voiceKey: string | undefined
    if (shot?.image) {
      screenshotKey =
        (await uploadReportFile(props.uploadUrl, shot.image.blob, "screenshot.jpg")) ?? undefined
      attachmentFailed ||= !screenshotKey
    }
    if (voice.note) {
      const ext = voice.note.blob.type.includes("mp4") ? "m4a" : "webm"
      voiceKey =
        (await uploadReportFile(props.uploadUrl, voice.note.blob, `voice.${ext}`)) ?? undefined
      attachmentFailed ||= !voiceKey
    }

    const payload = buildReportPayload({
      description,
      category,
      steps,
      expected,
      actual,
      severityHint: severity || undefined,
      context: collectContext(window, lang),
      consoleErrors: getConsoleErrors(),
      appVersion: props.appVersion,
      lockVersion: props.lockVersion,
      screenshotKey,
      voiceKey,
      turnstileToken: captchaToken ?? undefined,
    })

    let result: SubmitResult
    try {
      result = await props.onSubmit(payload)
    } catch {
      result = { ok: false, error: "unavailable" }
    }

    if (result.ok) {
      setCooldownUntil(Date.now() + COOLDOWN_MS)
      setPhase({ name: "success", result, attachmentFailed })
    } else {
      setError(t[ERROR_KEY[result.error]])
      setPhase({ name: "form" })
    }
  }

  function reset() {
    setDescription("")
    setCategory("other")
    setSteps("")
    setExpected("")
    setActual("")
    setSeverity("")
    setCaptchaToken(null)
    setWantShot(false)
    setShot(null)
    voice.remove()
    setError(null)
    setPhase({ name: "form" })
  }

  const showTabs = props.mineEnabled

  return (
    <div className="flex min-h-0 flex-col gap-4">
      {showTabs && (
        <Tabs value={tab} onValueChange={(v) => setTab(v as "new" | "mine")}>
          <TabsList className="w-full">
            <TabsTrigger value="new">{t.tabNew}</TabsTrigger>
            <TabsTrigger value="mine">{t.tabMine}</TabsTrigger>
          </TabsList>
        </Tabs>
      )}

      {tab === "mine" && showTabs ? (
        <MyReports
          t={t}
          locale={lang}
          load={props.loadMine}
          signInHref={props.signInHref}
        />
      ) : phase.name === "success" ? (
        <SuccessView
          t={t}
          result={phase.result}
          attachmentFailed={phase.attachmentFailed}
          onAnother={reset}
          onClose={props.onClose}
          onMine={showTabs ? () => setTab("mine") : undefined}
        />
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <div className="flex flex-col gap-2">
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault()
                  void send()
                }
              }}
              placeholder={t.descriptionPlaceholder}
              maxLength={REPORT_LIMITS.maxChars}
              className="min-h-28"
              autoFocus
              aria-label={t.title}
              enterKeyHint="enter"
            />
            <p className="text-muted-foreground text-xs" aria-live="polite">
              {!ok
                ? trimmed.length < floor.minChars
                  ? format(t.descriptionHint, { count: trimmed.length, min: floor.minChars })
                  : format(t.minHint, { min: floor.minChars })
                : t.readyHint}
            </p>
          </div>

          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t.categoryLabel}
            <NativeSelect
              className="w-full font-normal"
              value={category}
              onChange={(e) => setCategory(e.target.value as ReportCategory)}
            >
              {REPORT_CATEGORIES.map((c) => (
                <NativeSelectOption key={c} value={c}>
                  {REPORT_CATEGORY_LABELS[lang][c]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>

          <Collapsible>
            <CollapsibleTrigger className="text-muted-foreground hover:text-foreground group/details flex w-full items-center justify-between gap-2 text-start text-sm">
              {t.addDetails}
              <ChevronDown
                className="size-4 transition-transform group-data-panel-open/details:rotate-180"
                aria-hidden
              />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="mt-3 flex flex-col gap-3">
                <Textarea
                  value={steps}
                  onChange={(e) => setSteps(e.target.value)}
                  maxLength={REPORT_LIMITS.steps}
                  placeholder={`${t.reproLabel}: ${t.reproPlaceholder}`}
                  aria-label={t.reproLabel}
                />
                <Textarea
                  value={expected}
                  onChange={(e) => setExpected(e.target.value)}
                  maxLength={REPORT_LIMITS.expected}
                  placeholder={t.expectedLabel}
                  aria-label={t.expectedLabel}
                />
                <Textarea
                  value={actual}
                  onChange={(e) => setActual(e.target.value)}
                  maxLength={REPORT_LIMITS.actual}
                  placeholder={t.actualLabel}
                  aria-label={t.actualLabel}
                />
                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  {t.severityLabel}
                  <NativeSelect
                    className="w-full font-normal"
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as ReportSeverity | "")}
                  >
                    <NativeSelectOption value="">{t.severityNone}</NativeSelectOption>
                    {REPORT_SEVERITIES.map((s) => (
                      <NativeSelectOption key={s} value={s}>
                        {/* i18n-exempt: builds a dictionary key, not a shown string */}
                        {t[`severity${s[0]!.toUpperCase()}${s.slice(1)}` as ReportDictKey]}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </label>
              </div>
            </CollapsibleContent>
          </Collapsible>

          {(props.screenshotEnabled || (props.voiceEnabled && voice.supported)) && (
            <div className="flex flex-col gap-3 rounded-lg border p-3">
              {props.screenshotEnabled && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="report-shot"
                      checked={wantShot}
                      onCheckedChange={(v) => void toggleScreenshot(Boolean(v))}
                    />
                    <label htmlFor="report-shot" className="flex items-center gap-1.5 text-sm">
                      <Camera className="size-4" aria-hidden />
                      {t.attachScreenshot}
                    </label>
                  </div>
                  {shot?.state === "working" && (
                    <p className="text-muted-foreground flex items-center gap-2 text-xs">
                      <Loader2 className="size-3.5 animate-spin" aria-hidden />
                      {t.screenshotWorking}
                    </p>
                  )}
                  {shot?.state === "failed" && (
                    <p className="text-muted-foreground text-xs" role="status">
                      {t.screenshotFailed}
                    </p>
                  )}
                  {shot?.state === "ready" && shot.image && (
                    <div className="flex flex-col gap-1.5">
                      <div className="relative w-40 overflow-hidden rounded-md border">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={shot.image.url} alt={t.screenshotAlt} className="block w-full" />
                        <button
                          type="button"
                          onClick={() => void toggleScreenshot(false)}
                          aria-label={t.removeScreenshot}
                          className="bg-background/90 hover:bg-background absolute end-1 top-1 inline-flex size-6 items-center justify-center rounded-full border"
                        >
                          <X className="size-3.5" aria-hidden />
                        </button>
                      </div>
                      <p className="text-muted-foreground text-xs">{t.screenshotNote}</p>
                    </div>
                  )}
                </div>
              )}

              {props.voiceEnabled && voice.supported && (
                <div className="flex flex-wrap items-center gap-2">
                  {voice.phase === "recording" ? (
                    <>
                      <Button type="button" variant="destructive" size="sm" onClick={voice.stop}>
                        <Square className="size-3.5" aria-hidden />
                        {t.voiceStop}
                      </Button>
                      <span className="text-muted-foreground text-xs tabular-nums" aria-live="off">
                        {format(t.voiceRecording, {
                          seconds: voice.elapsed,
                          max: REPORT_LIMITS.audio.maxSeconds,
                        })}
                      </span>
                    </>
                  ) : voice.note ? (
                    <>
                      <audio src={voice.note.url} controls className="h-9 max-w-full" />
                      <span className="text-muted-foreground text-xs">
                        {format(t.voiceReady, { seconds: voice.note.seconds })}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={voice.remove}
                        aria-label={t.voiceRemove}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </>
                  ) : (
                    <Button type="button" variant="outline" size="sm" onClick={() => void voice.start()}>
                      <Mic className="size-3.5" aria-hidden />
                      {t.voiceRecord}
                    </Button>
                  )}
                  {voice.phase === "denied" && (
                    <p className="text-destructive w-full text-xs" role="alert">
                      {t.voiceDenied}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {needsCaptcha && (
            <TurnstileSlot
              siteKey={props.turnstileSiteKey as string}
              onSuccess={setCaptchaToken}
              hint={t.captchaHint}
              linkText={t.captchaLink}
              linkHref={props.signInHref}
            />
          )}

          {error && (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          )}
          {cooldownActive && (
            <p className="text-muted-foreground text-xs">{t.cooldown}</p>
          )}

          <Button type="submit" disabled={!canSend}>
            {phase.name === "sending" ? (
              <>
                <Loader2 className="animate-spin" aria-hidden />
                {t.submitting}
              </>
            ) : (
              t.send
            )}
          </Button>
        </form>
      )}
    </div>
  )
}

function SuccessView({
  t,
  result,
  attachmentFailed,
  onAnother,
  onClose,
  onMine,
}: {
  t: ReportDict
  result: Extract<SubmitResult, { ok: true }>
  attachmentFailed: boolean
  onAnother: () => void
  onClose: () => void
  onMine?: () => void
}) {
  const [copied, setCopied] = React.useState(false)
  return (
    <div className="flex flex-col items-center gap-3 py-4 text-center" role="status">
      <span className="bg-primary/10 text-primary inline-flex size-12 items-center justify-center rounded-full">
        <Check className="size-6" aria-hidden />
      </span>
      {/* Honest: a number only when a GitHub issue exists. */}
      <p className="text-base font-medium">
        {result.status === "filed" && result.issue
          ? format(t.successFiled, { id: result.issue.number })
          : t.successReceived}
      </p>
      <p className="text-muted-foreground flex items-center gap-2 text-sm">
        {t.refLabel}
        <bdi className="text-foreground font-mono">{result.ref}</bdi>
        <button
          type="button"
          aria-label={t.copyRef}
          onClick={() => {
            void navigator.clipboard?.writeText(result.ref).then(() => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            })
          }}
          className="hover:bg-accent inline-flex size-7 items-center justify-center rounded-md"
        >
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
        </button>
        {copied && <span className="sr-only">{t.copied}</span>}
      </p>
      {attachmentFailed && (
        <p className="text-muted-foreground text-xs">{t.attachmentFailed}</p>
      )}
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        {onMine && (
          <Button type="button" variant="outline" size="sm" onClick={onMine}>
            {t.viewMine}
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" onClick={onAnother}>
          {t.sendAnother}
        </Button>
        <Button type="button" size="sm" onClick={onClose}>
          {t.close}
        </Button>
      </div>
    </div>
  )
}

// ─── surfaces + trigger ───────────────────────────────────────────────────

function MobileSheet({
  open,
  onOpenChange,
  dir,
  t,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  dir: "ltr" | "rtl"
  t: ReportDict
  children: React.ReactNode
}) {
  const frame = useVisualViewportFrame(open)
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        dir={dir}
        data-report-ignore=""
        className="h-[calc(100dvh-2.5rem)] gap-0 rounded-t-3xl border-0 p-0"
        // Pinned to what is visible: iOS scrolls the layout viewport when the
        // keyboard opens, so a sheet anchored to its bottom lost its first line (#415).
        style={
          frame
            ? { top: frame.top + 40, bottom: "auto", height: frame.height - 40 }
            : undefined
        }
      >
        <div className="flex h-full min-h-0 flex-col">
          <div className="shrink-0 px-5 pt-5 pe-14 text-start">
            <SheetTitle className="text-base font-semibold">{t.title}</SheetTitle>
            <SheetDescription className="text-muted-foreground mt-1 text-sm">
              {t.description}
            </SheetDescription>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {children}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}

function ReportTrigger({
  variant,
  label,
  ariaLabel,
  onClick,
  className,
  iconClassName,
}: {
  variant: "text" | "icon" | "button"
  label: string
  ariaLabel: string
  onClick: () => void
  className?: string
  iconClassName?: string
}) {
  if (variant === "icon") {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className={cn(
          "hover:bg-accent inline-flex size-9 items-center justify-center rounded-md",
          className
        )}
      >
        <Bug className={cn("size-4", iconClassName)} aria-hidden />
      </button>
    )
  }
  if (variant === "button") {
    return (
      <Button type="button" variant="outline" onClick={onClick} className={className}>
        <Bug aria-hidden />
        {label}
      </Button>
    )
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline cursor-pointer font-medium underline underline-offset-4",
        className
      )}
    >
      {label}
    </button>
  )
}

// ─── internals ────────────────────────────────────────────────────────────

/** Lazy at module scope: a component created in render remounts the widget every render. */
const Turnstile = React.lazy(async () => {
  const mod = await import("@marsidev/react-turnstile")
  return { default: mod.Turnstile }
})

function TurnstileSlot({
  siteKey,
  onSuccess,
  hint,
  linkText,
  linkHref,
}: {
  siteKey: string
  onSuccess: (token: string) => void
  hint: string
  linkText: string
  linkHref: string
}) {
  return (
    <div className="flex flex-col gap-2">
      <React.Suspense fallback={<div className="h-16" />}>
        <Turnstile siteKey={siteKey} onSuccess={onSuccess} options={{ size: "flexible", theme: "auto" }} />
      </React.Suspense>
      <p className="text-muted-foreground text-xs">
        {hint}{" "}
        <a className="underline underline-offset-4" href={linkHref}>
          {linkText}
        </a>
      </p>
    </div>
  )
}

/** SSR-safe media query: false on the server and first paint, then the real value. */
function useMediaQuery(query: string): boolean {
  return React.useSyncExternalStore(
    (notify) => {
      const mql = window.matchMedia(query)
      mql.addEventListener("change", notify)
      return () => mql.removeEventListener("change", notify)
    },
    () => window.matchMedia(query).matches,
    () => true
  )
}

/** True while the cooldown `until` (epoch ms) is running; the timer records the lapse so Send comes back by itself. */
function useCooldown(until: number | null): boolean {
  const [lapsed, setLapsed] = React.useState<number | null>(null)
  React.useEffect(() => {
    if (until === null) return
    const id = setTimeout(
      () => setLapsed(until),
      Math.max(0, until - Date.now()) + 50
    )
    return () => clearTimeout(id)
  }, [until])
  return until !== null && lapsed !== until
}

/** The visible part of the screen in layout-viewport coordinates (above the keyboard). */
function useVisualViewportFrame(active: boolean): { top: number; height: number } | null {
  const [frame, setFrame] = React.useState<{ top: number; height: number } | null>(null)
  React.useEffect(() => {
    if (!active) return
    const vv = window.visualViewport
    if (!vv) return
    const update = () =>
      setFrame({ top: Math.round(vv.offsetTop), height: Math.round(vv.height) })
    update()
    vv.addEventListener("resize", update)
    vv.addEventListener("scroll", update)
    return () => {
      vv.removeEventListener("resize", update)
      vv.removeEventListener("scroll", update)
      setFrame(null)
    }
  }, [active])
  return active ? frame : null
}

