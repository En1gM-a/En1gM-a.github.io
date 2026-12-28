import { useEffect, useRef, useState } from "react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { SectionHeading, reveal } from "./SectionHeading"
import { CheckIcon, CopyIcon, FacebookIcon, GitHubIcon, MailIcon } from "./icons"
import { Magnetic } from "./fx/Magnetic"
import { DepthLayer } from "./fx/DepthLayer"
import { galaxyBus } from "../three/bus"
import { soundEngine } from "../audio/engine"
import type { DioramaFinish, OutpostDiorama } from "../three/diorama"
import { profile } from "../data/content"
import { hiringDraft } from "../hiring"

const FINISHES: { id: DioramaFinish; label: string }[] = [
  { id: "miniature", label: "Miniature" },
  { id: "blueprint", label: "Blueprint" },
  { id: "pixel", label: "Pixel" },
]

function HiringForm() {
  const input = "mt-1.5 block min-h-11 w-full rounded-xl border border-line bg-void/65 px-3 py-2 text-base text-ink focus:border-cyan"
  return (
    <details className="group mt-5 rounded-2xl border border-cyan/25 bg-cyan/5">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-5 text-sm font-semibold text-cyan [&::-webkit-details-marker]:hidden">
        I’m hiring
        <span aria-hidden className="text-xl font-normal group-open:rotate-45">+</span>
      </summary>
      <form
        className="grid gap-4 px-5 pb-5 text-sm text-dim sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault()
          window.location.href = hiringDraft(profile.email, new FormData(event.currentTarget))
        }}
      >
        <label>
          Your name
          <input className={input} name="name" autoComplete="name" required pattern=".*\S.*" maxLength={60} />
        </label>
        <label>
          Company
          <input className={input} name="company" autoComplete="organization" required pattern=".*\S.*" maxLength={80} />
        </label>
        <label className="sm:col-span-2">
          Open role
          <input className={input} name="role" required pattern=".*\S.*" maxLength={100} />
        </label>
        <label className="sm:col-span-2">
          Message (optional)
          <textarea className={input} name="note" rows={3} maxLength={450} />
        </label>
        <p className="text-xs leading-relaxed sm:col-span-2">
          This opens a draft in your email app. I only receive it if you send it. If it doesn’t open, use Copy email above.{" "}
          <a href="/privacy.html" target="_blank" rel="noreferrer" className="text-cyan underline underline-offset-2">
            Privacy details<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
        <button type="submit" className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-cyan px-5 font-semibold text-void hover:bg-ink sm:col-span-2 sm:justify-self-start">
          <MailIcon /> Open email draft
        </button>
      </form>
    </details>
  )
}

export function Contact() {
  const [copied, setCopied] = useState(false)
  const [finish, setFinish] = useState<DioramaFinish>("miniature")
  const [fallback, setFallback] = useState(false)
  const [pings, setPings] = useState(0)
  const dioramaHost = useRef<HTMLDivElement>(null)
  const dioramaRef = useRef<OutpostDiorama | null>(null)
  const [near, setNear] = useState(false)
  const reduce = useReducedMotion()

  // Mount the Contact WebGL diorama lazily when scrolling near it so boot/intro keep full GPU headroom
  useEffect(() => {
    const el = dioramaHost.current
    if (!el || near) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true)
          io.disconnect()
        }
      },
      { rootMargin: "900px 0px" },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [near])

  useEffect(() => {
    if (!near) return
    let cancelled = false
    let mounted: OutpostDiorama | null = null
    import("../three/diorama")
      .then(({ mountOutpostDiorama }) => {
        if (cancelled || !dioramaHost.current) return
        mounted = mountOutpostDiorama(dioramaHost.current, { reduce: !!reduce, initialFinish: finish })
        if (!mounted) {
          setFallback(true)
          return
        }
        dioramaRef.current = mounted
      })
      .catch(() => {
        if (!cancelled) setFallback(true)
      })
    return () => {
      cancelled = true
      dioramaRef.current = null
      mounted?.dispose()
    }
    // Mount once per reduced-motion preference once near; finish updates live without rebuilding WebGL
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce, near])

  useEffect(() => {
    dioramaRef.current?.setFinish(finish)
  }, [finish])

  const triggerUplink = () => {
    dioramaRef.current?.transmit()
    soundEngine.playOutpostTx()
    setPings((n) => n + 1)
  }

  const copy = async () => {
    triggerUplink()
    try {
      await navigator.clipboard.writeText(profile.email)
      soundEngine.playUiConfirm()
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      window.location.href = `mailto:${profile.email}`
    }
  }

  return (
    <section id="contact" className="gutter relative scroll-mt-16 py-20 sm:py-26">
      <SectionHeading title="Contact" note="Email is the best way to reach me. GitHub and Facebook are below." />

      <div className="grid items-stretch gap-6 lg:grid-cols-12">
        <DepthLayer offset={12} className="flex lg:col-span-7">
          <motion.div {...reveal} className="panel panel-interactive brackets relative flex flex-1 flex-col justify-between overflow-hidden rounded-2xl">
          <div className="flex items-center gap-2.5 border-b border-line px-6 py-4 text-[13px] text-dim sm:px-9">
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-signal" />
            <span>Open to internships, freelance and full-time roles</span>
          </div>

          <div className="flex flex-1 flex-col justify-between p-6 sm:p-9">
            <div>
              <p className="max-w-2xl text-2xl leading-snug font-semibold tracking-tight text-balance sm:text-4xl">
                Have a project or an opportunity in mind? <span className="text-dim">I'd be glad to hear about it.</span>
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Magnetic className="min-w-0">
                  <a
                    href={`mailto:${profile.email}`}
                    onClick={triggerUplink}
                    onPointerEnter={() => {
                      galaxyBus.warp(0.55)
                      dioramaRef.current?.transmit()
                    }}
                    onPointerLeave={() => galaxyBus.warp(0)}
                    onFocus={() => {
                      galaxyBus.warp(0.55)
                      dioramaRef.current?.transmit()
                    }}
                    onBlur={() => galaxyBus.warp(0)}
                    className="flex min-h-12 min-w-0 items-center gap-3 rounded-full bg-ink px-6 font-semibold text-void shadow-[0_10px_28px_-8px_rgba(103,232,249,0.36),0_4px_12px_rgba(3,4,9,0.65)] transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-[0_14px_34px_-8px_rgba(103,232,249,0.5),0_6px_16px_rgba(3,4,9,0.75)]"
                  >
                    <MailIcon className="shrink-0" />
                    <span className="truncate max-sm:hidden">{profile.email}</span>
                    <span className="sm:hidden">Email me</span>
                  </a>
                </Magnetic>
                <button
                  type="button"
                  onClick={copy}
                  className="flex min-h-12 items-center justify-center gap-2 rounded-full border border-white/20 bg-void/40 px-5 text-sm transition-colors hover:border-cyan/50 hover:bg-white/5"
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={copied ? "done" : "copy"}
                      className="flex items-center gap-2"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.15 }}
                    >
                      {copied ? <CheckIcon className="text-signal" /> : <CopyIcon />}
                      {copied ? "Copied" : "Copy email"}
                    </motion.span>
                  </AnimatePresence>
                </button>
                <span role="status" className="sr-only">
                  {copied ? "Email address copied to clipboard" : ""}
                </span>
                <p className="font-mono text-[13px] break-all text-dim sm:hidden">{profile.email}</p>
              </div>
              <HiringForm />
            </div>

            <div className="mt-8 flex flex-wrap gap-3 border-t border-line pt-6">
              <a
                href={profile.facebook}
                target="_blank"
                rel="noreferrer"
                className="flex min-h-11 items-center gap-2 rounded-full border border-line px-5 text-sm transition-colors hover:border-white/30 hover:bg-white/5"
              >
                <FacebookIcon width={16} height={16} /> Facebook
                <span className="sr-only"> (opens in new tab)</span>
              </a>
              <a
                href={profile.github}
                target="_blank"
                rel="noreferrer"
                className="flex min-h-11 items-center gap-2 rounded-full border border-line px-5 text-sm transition-colors hover:border-white/30 hover:bg-white/5"
              >
                <GitHubIcon width={16} height={16} /> GitHub
                <span className="sr-only"> (opens in new tab)</span>
              </a>
            </div>
          </div>
          </motion.div>
        </DepthLayer>

        {/* Interactive 3D Miniature Diorama — Orbital Uplink Outpost */}
        <DepthLayer offset={22} className="flex lg:col-span-5">
          <motion.div
            {...reveal}
            transition={{ ...reveal.transition, delay: 0.08 }}
            className="panel panel-interactive brackets relative flex flex-1 flex-col overflow-hidden rounded-2xl"
          >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
            <p className="label flex items-center gap-2 text-[10px]">
              <span className="size-1.5 rounded-full bg-cyan" />
              Orbital Outpost
              {pings > 0 && <span className="text-cyan tabular-nums">· TX #{String(pings).padStart(2, "0")}</span>}
            </p>
            <div role="group" aria-label="Diorama finish" className="flex items-center gap-1 rounded-full border border-line bg-void/70 p-0.5">
              {FINISHES.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    if (finish !== f.id) soundEngine.playUiTick()
                    setFinish(f.id)
                  }}
                  aria-pressed={finish === f.id}
                  className={`min-h-11 rounded-full border px-2.5 font-mono text-[10px] tracking-[0.14em] uppercase transition-colors sm:px-3 ${
                    finish === f.id ? "border-cyan/45 bg-cyan/20 text-ink" : "border-transparent text-dim hover:text-ink"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div
            role="button"
            tabIndex={0}
            aria-label="Trigger orbital uplink transmission in the 3D miniature diorama"
            onClick={triggerUplink}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                triggerUplink()
              }
            }}
            className="relative aspect-[4/3] w-full flex-1 cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan focus-visible:ring-inset lg:min-h-[300px]"
          >
            {/* Soft radial vignette keeps the sunlit miniature outpost legible while letting cosmic glass breathe */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_74%_72%_at_50%_54%,rgb(4_7_18/0.62)_0%,rgb(6_10_24/0.32)_62%,transparent_100%)]"
            />
            <div ref={dioramaHost} className="absolute inset-0" />
            {fallback && (
              <div className="grid h-full place-items-center p-6 text-center font-mono text-xs text-dim">
                Orbital Uplink Outpost · WebGL preview unavailable
              </div>
            )}
          </div>
          </motion.div>
        </DepthLayer>
      </div>
    </section>
  )
}
