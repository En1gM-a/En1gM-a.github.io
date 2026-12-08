import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { AnimatePresence, motion, useReducedMotion, useScroll, useTransform } from "motion/react"
import { animate, createScope, createTimeline, stagger } from "animejs"
import { BigBang } from "./BigBang"
import { Plasma } from "./Plasma"
import { makeClumps } from "./cosmos"
import { ParticlePortrait } from "./ParticlePortrait"
import { ArrowDown } from "./icons"
import { BANG_AT, STAGE } from "../hooks/useIntro"
import { filmUrl, filmVideo } from "../boot"
import { useScramble } from "../hooks/useScramble"
import { mountFilmStage, type FilmStage } from "../three/filmStage"
import { profile } from "../data/content"
import { soundEngine } from "../audio/engine"
import { galaxyBus } from "../three/bus"

const NAME = "KARL'S"
const WORD = "PORTFOLIO"

// The name glitch-decrypts in the way PORTFOLIO does, a letter about every 90 ms, then holds clean long
// enough to read before PORTFOLIO takes over
const NAME_IN = 550 // ms

const LOG: [number, string, string][] = [
  [STAGE.spark, "singularity", "detected"],
  [STAGE.bang, "inflation", "t = 0"],
  [STAGE.letters, "first light", "380 kyr"],
  [STAGE.decrypt, "identity", "decrypting"],
  [STAGE.settle, "access", "granted"],
]

// Cosmic time and temperature as the intro plays, by seconds after the bang: [s, log10 seconds, log10 kelvin].
// The Planck epoch, inflation, the fog clearing (380 000 years), the first galaxies (a billion years), today
const CLOCK: [number, number, number][] = [
  [-0.9, -43, 32],
  [0, -36, 28],
  [0.3, -32, 27],
  [0.9, 13.08, 3.48],
  [1.6, 16.5, 1.29],
  [2.8, 17.64, 0.435],
]
const YEAR = 3.156e7
const SUPER = "⁰¹²³⁴⁵⁶⁷⁸⁹"
const power = (n: number) => `10${String(n).replace("-", "⁻").replace(/\d/g, (d) => SUPER[Number(d)])}`

function cosmicClock(t: number): [number, number] {
  let i = 0
  while (i < CLOCK.length - 2 && t > CLOCK[i + 1][0]) i++
  const [t0, s0, k0] = CLOCK[i]
  const [t1, s1, k1] = CLOCK[i + 1]
  const f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)))
  return [s0 + (s1 - s0) * f, k0 + (k1 - k0) * f]
}

function formatTime(logS: number) {
  const years = 10 ** logS / YEAR
  if (years < 1) return `${power(Math.round(logS))} s`
  if (years < 1e3) return `${Math.round(years)} yr`
  if (years < 1e6) return `${Math.round(years / 1e3)} 000 yr`
  if (years < 1e9) return `${Math.round(years / 1e6)} million yr`
  return `${(years / 1e9).toFixed(1)} billion yr`
}

function formatTemp(logK: number) {
  const k = 10 ** logK
  if (k >= 1e4) return `${power(Math.round(logK))} K`
  if (k >= 9.95) return `${Number(k.toPrecision(2))} K`
  return `${k.toFixed(1)} K`
}

function IntroStage({ stage, hasFilm, onSkip }: { stage: number; hasFilm: boolean; onSkip: () => void }) {
  const banged = stage >= STAGE.bang
  const rootRef = useRef<HTMLDivElement>(null)
  // Where the first stars will ignite: the shader clears the fog there, the particles light the stars
  const [clumps] = useState(() => makeClumps(window.innerWidth, window.innerHeight))
  const name = useScramble("", NAME, stage >= STAGE.letters, NAME_IN)
  const clockRef = useRef<HTMLSpanElement>(null)
  const heatRef = useRef<HTMLSpanElement>(null)
  // The clock keeps time with the bang itself, as the shader and the particles do
  const bangedAt = useRef(0)
  useEffect(() => {
    if (banged && !bangedAt.current) bangedAt.current = performance.now()
  }, [banged])

  // Optical shockwave flash when inflation fires (subtle ring pulse synchronized to the bang beat)
  useEffect(() => {
    if (!banged || !rootRef.current) return
    const scope = createScope({
      root: rootRef,
      mediaQueries: { reduce: "(prefers-reduced-motion: reduce)" },
    }).add((self) => {
      if (self?.matches.reduce) return
      animate("[data-bang-ring]", {
        scale: [0.25, 2.4],
        opacity: [0.85, 0],
        duration: 850,
        ease: "outExpo",
      })
    })
    return () => scope.revert()
  }, [banged])

  // The cosmic clock, written straight to the page, so it costs no renders
  useEffect(() => {
    const start = performance.now()
    let raf = 0
    let shown = ""
    const tick = (now: number) => {
      // Before the bang it counts towards it, but never past it
      const t = bangedAt.current ? (now - bangedAt.current) / 1000 : Math.min(0, (now - start - BANG_AT) / 1000)
      const [logS, logK] = cosmicClock(t)
      const time = formatTime(logS)
      const temp = formatTemp(logK)
      if (time + temp !== shown && clockRef.current && heatRef.current) {
        clockRef.current.textContent = time
        heatRef.current.textContent = temp
        shown = time + temp
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  return (
    <motion.div
      ref={rootRef}
      className="fixed inset-0 z-40 flex items-center justify-center"
      onPointerDown={onSkip}
      // Fades away smoothly as the shockwave portal parts into the hero
      exit={{ opacity: 0, y: 10, transition: { duration: 0.45, ease: [0.16, 1, 0.3, 1] } }}
    >
      {/* Drawn live if the film could not load or stalled (the film plays in its own Three.js cinema stage, IntroFilm) */}
      {!hasFilm && (
        <>
          <Plasma bang={banged} clumps={clumps} />
          <BigBang bang={banged} clumps={clumps} />
        </>
      )}

      {/* Subtle radial inflation pulse synchronized to the Big Bang bloom */}
      <span
        aria-hidden
        data-bang-ring
        className="pointer-events-none absolute top-1/2 left-1/2 size-44 -translate-x-1/2 -translate-y-1/2 rounded-full border border-cyan/55 opacity-0 shadow-[0_0_60px_14px_rgba(103,232,249,0.28),inset_0_0_40px_6px_rgba(167,139,250,0.3)]"
      />

      {/* The singularity: a violet point of light gathering calmly, then blooming into the glow that fills everything (the film has its own) */}
      {!hasFilm && (
        <motion.span
          aria-hidden
          className="absolute top-1/2 left-1/2 -mt-[5px] -ml-[5px] size-[10px] rounded-full bg-white shadow-[0_0_12px_4px_rgba(214,196,255,0.9),0_0_48px_16px_rgba(150,110,255,0.45),0_0_110px_36px_rgba(110,70,220,0.25)]"
          initial={{ scale: 0, opacity: 0 }}
          animate={
            banged
              ? { scale: 4, opacity: 0, transition: { duration: 0.22, ease: "easeIn" } }
              : { scale: [0, 0.7, 1, 1.3], opacity: [0, 0.75, 0.9, 1], transition: { duration: 1.05, times: [0, 0.35, 0.7, 1], ease: "easeInOut" } }
          }
        />
      )}

      {stage < STAGE.decrypt && (
        // Same PORTFOLIO-wide box and the same glitching text as the decrypting word, so KARL'S stays put
        // when PORTFOLIO's glyphs take over
        <div className="display hero-word grid" aria-hidden>
          <span className="invisible col-start-1 row-start-1 whitespace-nowrap">{WORD}</span>
          <span
            className="silver glitch col-start-1 row-start-1 whitespace-nowrap [contain:inline-size]"
            data-text={name}
            data-glitch={name && name !== NAME ? "on" : "off"}
          >
            {name}
          </span>
        </div>
      )}

      {/* Mission log, typed in as each beat lands; every line keeps its slot so nothing shifts */}
      {/* On phones it sits above the skip button, which would otherwise cut into its right-hand column */}
      <ul aria-hidden className="label absolute bottom-20 left-[var(--gutter)] space-y-1.5 text-[10px] sm:bottom-7 sm:text-[11px]">
        <li className="flex gap-3">
          <span className="w-28 shrink-0 whitespace-nowrap text-faint">cosmic time</span>
          <span ref={clockRef} className="text-ink normal-case tabular-nums" />
        </li>
        <li className="flex gap-3 pb-1.5">
          <span className="w-28 shrink-0 whitespace-nowrap text-faint">temperature</span>
          <span ref={heatRef} className="text-ink normal-case tabular-nums" />
        </li>
        {LOG.map(([at, k, v]) => (
          <motion.li
            key={k}
            className="flex gap-3"
            initial={{ opacity: 0, x: -10 }}
            animate={stage >= at ? { opacity: 1, x: 0 } : undefined}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          >
            <span className="w-28 shrink-0 whitespace-nowrap text-faint">{k}</span>
            <span className={v === "granted" ? "text-signal" : "text-cyan"}>{v}</span>
          </motion.li>
        ))}
      </ul>

      <button
        type="button"
        onClick={onSkip}
        className="label absolute right-[var(--gutter)] bottom-6 flex min-h-11 items-center gap-2 rounded-full border border-line bg-void/70 px-4 text-dim backdrop-blur-sm transition-colors hover:border-cyan/50 hover:text-ink"
      >
        Skip intro <kbd className="rounded border border-line px-1.5 py-0.5 text-[10px]">esc</kbd>
      </button>
    </motion.div>
  )
}

/**
 * The Big Bang film rendered on a Three.js cinema stage (CAS sharpening, debanding, 3D starlight)
 * and choreographed with anime.js v4. At STAGE.settle a radial shockwave portal tears open from
 * the center to hand off directly into the 3D GalaxyBackground and ParticlePortrait.
 */
function IntroFilm({
  film,
  stage,
  skipped,
  onDone,
  onFail,
}: {
  film: string
  stage: number
  skipped: boolean
  onDone: () => void
  onFail: () => void
}) {
  const reduce = useReducedMotion()
  const hostRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<FilmStage | null>(null)
  const scopeRef = useRef<ReturnType<typeof createScope> | null>(null)
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone
  const onFailRef = useRef(onFail)
  onFailRef.current = onFail
  const [fallback, setFallback] = useState(false)
  const dissolved = useRef(false)

  // Mount Three.js cinema film stage and one persistent anime.js scope per intro run
  useEffect(() => {
    if (!film || !hostRef.current) return
    const s = mountFilmStage(hostRef.current, film, "intro", {
      reduce: !!reduce,
      video: filmVideo,
      // Starts fully opaque at zoom 1.04 so #boot's violet dot & BlackHole's singularity hand off with zero dip
      initial: { opacity: 1, zoom: 1.04, particles: 0.35 },
      onFail: () => onFailRef.current(),
    })
    if (!s) {
      setFallback(true)
      return
    }
    stageRef.current = s
    const scope = createScope({ root: hostRef }).add(() => {
      animate(s.params, { zoom: 1, particles: 0.55, duration: 950, ease: "outQuad" })
    })
    scopeRef.current = scope
    return () => {
      scope.revert()
      scopeRef.current = null
      s.dispose()
      stageRef.current = null
    }
  }, [film, reduce])

  // Synchronize optical energy pulses & the shockwave portal dissolve via the single persistent scope
  useEffect(() => {
    const s = stageRef.current
    const scope = scopeRef.current
    if (!s || !scope) {
      if (fallback && stage >= STAGE.settle) {
        const id = window.setTimeout(() => onDoneRef.current(), skipped ? 300 : 1000)
        return () => window.clearTimeout(id)
      }
      return
    }
    scope.add(() => {
      if (stage === STAGE.bang) {
        createTimeline()
          .add(s.params, { chroma: 0.42, zoom: 1.032, particles: 0.85, duration: 200, ease: "outQuad" }, 0)
          .add(s.params, { chroma: 0, zoom: 1, duration: 680, ease: "outExpo" }, 200)
      } else if (stage === STAGE.decrypt) {
        createTimeline()
          .add(s.params, { chroma: 0.28, duration: 140, ease: "outQuad" }, 0)
          .add(s.params, { chroma: 0, duration: 480, ease: "outExpo" }, 140)
      } else if (stage >= STAGE.settle && !dissolved.current) {
        dissolved.current = true
        if (skipped) {
          animate(s.params, {
            dissolve: 1,
            wave: 1.55,
            opacity: 0,
            duration: 340,
            ease: "outQuad",
            onComplete: () => onDoneRef.current(),
          })
        } else {
          // ATMOS-style radial-blur + Perlin match-cut melts the 1080p60 spiral galaxy directly into the live 3D GalaxyBackground
          const tl = createTimeline({ onComplete: () => onDoneRef.current() })
          tl.add(s.params, { dissolve: 1, duration: 1550, ease: "inOutCubic" }, 0)
            .add(s.params, { wave: 1.45, duration: 1550, ease: "inOutCubic" }, 0)
            .add(s.params, { zoom: 1.08, duration: 1550, ease: "inOutQuad" }, 0)
            .add(s.params, { chroma: 0.32, duration: 340, ease: "outQuad" }, 0)
            .add(s.params, { chroma: 0, duration: 1210, ease: "outExpo" }, 340)
            .add(s.params, { particles: 0, duration: 1250, ease: "inCubic" }, 160)
            .add(s.video, { playbackRate: 0.65, duration: 1300, ease: "outQuad" }, 0)
        }
      }
    })
  }, [stage, skipped, fallback])

  if (!film) return null

  // Part of the hero rather than fixed, so scrolling away takes it with the hero instead of covering About
  return (
    <div ref={hostRef} aria-hidden className="pointer-events-none absolute inset-0 z-[31] overflow-hidden">
      {fallback && (
        <video
          src={film}
          autoPlay
          muted
          playsInline
          onError={() => onFailRef.current()}
          className="h-full w-full object-cover transition-opacity duration-700"
          style={{ opacity: stage >= STAGE.settle ? 0 : 1 }}
        />
      )}
    </div>
  )
}

export function Hero({ stage, run = 0, skipped, onSkip }: { stage: number; run?: number; skipped: boolean; onSkip: () => void }) {
  const ref = useRef<HTMLElement>(null)
  const reduce = useReducedMotion()
  const webgl = useSyncExternalStore(
    galaxyBus.subscribeWebGLAvailable,
    galaxyBus.isWebGLAvailable,
    galaxyBus.isWebGLAvailable,
  )
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] })
  const y = useTransform(scrollYProgress, [0, 1], [0, -140])
  const opacity = useTransform(scrollYProgress, [0, 0.75], [1, 0])
  const scale = useTransform(scrollYProgress, [0, 1], [1, 1.04])
  const online = stage >= STAGE.done
  const settled = stage >= STAGE.settle
  const text = useScramble(NAME, WORD, stage >= STAGE.decrypt, 900)
  const shown = settled ? WORD : text
  const [blip, setBlip] = useState(false)
  const [doneRun, setDoneRun] = useState(-1)
  const [filmFailedRun, setFilmFailedRun] = useState(-1)
  const activeFilm = stage >= STAGE.spark && filmFailedRun !== run ? filmUrl : ""
  const hasFilm = !!activeFilm
  const showFilm = hasFilm && doneRun !== run

  // Drive synchronized Big Bang → Hero settle → deep-space ambient bed audio cues
  useEffect(() => {
    if (stage >= STAGE.spark) soundEngine.onIntroStage(stage)
  }, [stage, run])

  // Choreographed arrival of Hero subtitle, CTAs, and top HUD via anime.js v4 when the shockwave settles
  useEffect(() => {
    if (!online || !ref.current) return
    const scope = createScope({
      root: ref,
      mediaQueries: { reduce: "(prefers-reduced-motion: reduce)" },
    }).add((self) => {
      if (self?.matches.reduce) {
        animate("[data-hero-in]", { opacity: 1, y: 0, duration: 0 })
        return
      }
      animate("[data-hero-in]", {
        opacity: [0, 1],
        y: [18, 0],
        duration: 720,
        delay: stagger(80),
        ease: "outExpo",
      })
    })
    return () => scope.revert()
  }, [online, run])

  // An occasional signal glitch on the title once the hero is live (paused offscreen)
  useEffect(() => {
    if (!online || reduce) return
    let inView = true
    const el = ref.current
    const io = el
      ? new IntersectionObserver(([entry]) => {
          inView = entry.isIntersecting
          if (!inView) setBlip(false)
        })
      : null
    if (el && io) io.observe(el)
    let off = 0
    const id = window.setInterval(() => {
      if (!inView || document.hidden) return
      setBlip(true)
      off = window.setTimeout(() => setBlip(false), 280)
    }, 6500)
    return () => {
      io?.disconnect()
      window.clearInterval(id)
      window.clearTimeout(off)
    }
  }, [online, reduce])

  const glitching = (stage === STAGE.decrypt || blip) && !reduce

  return (
    <section ref={ref} id="home" className="relative h-svh min-h-[620px] overflow-hidden">
      <h1 className="sr-only">
        {profile.name} — {profile.role} portfolio
      </h1>

      <AnimatePresence>
        {stage < STAGE.settle && (
          <motion.div
            key="vignette"
            aria-hidden
            className="vignette fixed inset-0 z-30"
            exit={{ opacity: 0 }}
            transition={{ duration: 0.9, ease: "easeOut" }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {stage >= STAGE.spark && stage < STAGE.settle && <IntroStage key={`intro-${run}`} stage={stage} hasFilm={hasFilm} onSkip={onSkip} />}
      </AnimatePresence>
      {showFilm && (
        <IntroFilm
          key={`film-${run}`}
          film={activeFilm}
          stage={stage}
          skipped={skipped}
          onDone={() => setDoneRun(run)}
          onFail={() => setFilmFailedRun(run)}
        />
      )}

      <ParticlePortrait src="/karl-grad.webp" active={settled} instant={skipped} />

      <motion.div
        style={reduce ? { opacity } : { y, opacity, scale }}
        className={`gutter pointer-events-none absolute inset-0 z-40 flex origin-bottom-left flex-col ${
          settled ? "items-start justify-end pb-[clamp(28px,7vh,84px)]" : "items-center justify-center"
        }`}
      >
        {/* Sized by the word, so the subtitle row spans exactly PORTFOLIO and never reaches the photo.
            The whole block glides from centre to bottom-left as one layout animation (no layout shift). */}
        <motion.div
          layout="position"
          layoutDependency={settled}
          transition={{ type: "spring", bounce: 0.18, visualDuration: 0.85 }}
          className="flex flex-col"
        >
          {stage >= STAGE.decrypt && (
            <motion.div
              className="display hero-word grid whitespace-nowrap"
              aria-hidden
              initial={skipped ? { opacity: 0, y: 40 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: "spring", bounce: 0.18, visualDuration: 0.85 }}
            >
              {/* The box is always PORTFOLIO-wide and the text grows left to right, so decrypting never shifts layout */}
              <span className="invisible col-start-1 row-start-1">{WORD}</span>
              {/* inline-size containment: wide scramble glyphs can't grow the box past PORTFOLIO */}
              <span
                className="silver glitch col-start-1 row-start-1 [contain:inline-size]"
                data-text={shown}
                data-glitch={glitching ? "on" : "off"}
              >
                {shown}
              </span>
            </motion.div>
          )}

          {settled && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-4 sm:mt-5">
              <div data-hero-in style={{ opacity: online ? undefined : 0 }}>
                <p className="text-xl leading-tight sm:text-3xl">
                  <span className="font-bold">Full Stack</span>{" "}
                  <span className="font-light text-dim italic">Developer</span>
                </p>
                <p className="label mt-2">
                  {profile.education} <span className="text-cyan">·</span> Open to opportunities
                </p>
              </div>

              <div data-hero-in style={{ opacity: online ? undefined : 0 }} className="pointer-events-auto flex flex-wrap items-center gap-3">
                <a
                  href="#about"
                  aria-label="Scroll to About"
                  className="grid size-11 place-items-center rounded-full border border-white/20 bg-void/65 text-dim backdrop-blur-md transition-[border-color,color,background-color] hover:border-cyan/60 hover:bg-white/10 hover:text-ink"
                >
                  <ArrowDown width={16} height={16} />
                </a>
                <a
                  href="#contact"
                  className="flex h-11 items-center rounded-full border border-white/25 bg-void/70 px-6 text-sm font-medium text-ink italic backdrop-blur-md transition-[border-color,background-color] hover:border-cyan/70 hover:bg-cyan/15"
                >
                  Contact
                </a>
                {!reduce && webgl && (
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiConfirm()
                      galaxyBus.setExperienceMode("pilot")
                    }}
                    className="group flex h-11 items-center gap-2 rounded-full border border-violet/50 bg-violet/14 px-5 font-mono text-[11px] tracking-[0.14em] text-ink uppercase backdrop-blur-md transition-[border-color,background-color,box-shadow] hover:border-cyan/70 hover:bg-cyan/16 hover:shadow-[0_0_24px_rgba(103,232,249,0.22)]"
                  >
                    <svg aria-hidden width="13" height="13" viewBox="0 0 16 16" fill="none" className="shrink-0 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">
                      <path d="M13.5 2.5L7.6 14L6.2 9.4L1.6 8L13.5 2.5Z" stroke="#67e8f9" strokeWidth="1.5" strokeLinejoin="round" />
                    </svg>
                    Explore in 3D
                  </button>
                )}
              </div>
            </div>
          )}
        </motion.div>
      </motion.div>
    </section>
  )
}
