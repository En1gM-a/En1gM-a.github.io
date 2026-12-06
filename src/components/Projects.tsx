import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import {
  motion,
  useInView,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from "motion/react"
import { animate, createScope, stagger } from "animejs"
import { SectionHeading, reveal } from "./SectionHeading"
import { ArrowUpRight, ChevronRight, GitHubIcon } from "./icons"
import { ProjectPreview } from "./previews"
import { useTilt } from "./fx/useTilt"
import { galaxyBus } from "../three/bus"
import { bootDone } from "../boot"
import { soundEngine } from "../audio/engine"
import type { Voyage as VoyageScene } from "../three/voyage"
import { archive, profile, projects, type Project } from "../data/content"

// Scroll choreography: each destination gets one screen of scroll — hold to read, then travel
const DWELL = 0.55 // share of each screen spent parked at the planet
const TAIL = 0.5 // extra hold at the final destination before the section scrolls on

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/** Scroll progress (0…1) → position along the route (0…n-1) and warp intensity (0…1) */
function routeAt(q: number, n: number) {
  const u = q * (n - 1 + TAIL)
  const i = Math.floor(u)
  if (i >= n - 1) return { p: n - 1, warp: 0 }
  const f = u - i
  if (f <= DWELL) return { p: i, warp: 0 }
  const t = (f - DWELL) / (1 - DWELL)
  return { p: i + easeInOutCubic(t), warp: Math.sin(Math.PI * t) }
}

function useDesktop() {
  const query = "(min-width: 1024px)"
  const [desktop, setDesktop] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setDesktop(mq.matches)
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [])
  return desktop
}

function StatusBadge({ status }: { status: Project["status"] }) {
  if (status === "live")
    return (
      <span className="label flex items-center gap-2 text-signal">
        <span className="size-1.5 rounded-full bg-signal" /> Live
      </span>
    )
  if (status === "offline")
    return (
      <span className="label flex items-center gap-2 rounded-full border border-line bg-white/5 px-2.5 py-1 text-dim">
        <span className="size-1.5 rounded-full bg-faint" /> Backend paused
      </span>
    )
  if (status === "wip")
    return (
      <span className="label flex items-center gap-2 rounded-full border border-amber-300/40 bg-amber-300/10 px-2.5 py-1 text-amber-200">
        <span className="size-1.5 rounded-full bg-amber-300" /> In development
      </span>
    )
  return null
}

// The mockups are laid out for a frame at least this wide; a narrower frame shows the same layout scaled down, never cropped
const MOCKUP_WIDTH = 460

function Fit({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setWidth(el.offsetWidth)
    const ro = new ResizeObserver(() => setWidth(el.offsetWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const s = width > 0 && width < MOCKUP_WIDTH ? width / MOCKUP_WIDTH : 1
  return (
    <div ref={ref} className="absolute inset-0">
      <div
        className="h-full w-full origin-top-left"
        style={s < 1 ? { width: MOCKUP_WIDTH, height: (MOCKUP_WIDTH * 10) / 16, transform: `scale(${s})` } : undefined}
      >
        {children}
      </div>
    </div>
  )
}

/** `live`: whether this is the stop the voyage is at; its stops are stacked, so being in view isn't enough */
function Preview({ project, live = true }: { project: Project; live?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const play = useInView(ref, { amount: 0.35 }) && live
  const { bind, rotate, glare } = useTilt(8)
  return (
    <div ref={ref} className="@container [perspective:1200px]" {...bind}>
      <motion.div className="relative aspect-[16/10] w-full" style={{ ...rotate, transformStyle: "preserve-3d" }}>
        <Fit>
          <ProjectPreview kind={project.preview} play={play} />
        </Fit>
        <motion.div aria-hidden className="pointer-events-none absolute inset-0 rounded-xl" style={{ background: glare }} />
        <span
          className="label absolute -bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-line bg-void/90 px-3 py-1.5 text-[10px] whitespace-nowrap @max-[22rem]:px-2 @max-[22rem]:py-1 @max-[22rem]:text-[8px] @max-[22rem]:tracking-[0.16em] @max-[15rem]:-bottom-2 @max-[15rem]:px-2 @max-[15rem]:py-1 @max-[15rem]:text-[8px]"
          style={{ transform: "translateZ(50px)" }}
        >
          {project.live ? "Live app preview" : "Recreated preview"}
        </span>
      </motion.div>
    </div>
  )
}

function Details({ project }: { project: Project }) {
  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="label">
          <span className="text-cyan">{project.code}</span> · {project.kind}
        </p>
        <StatusBadge status={project.status} />
      </div>
      <h3 className="display mt-4 text-[clamp(30px,3.1vw,48px)]">{project.name}</h3>
      <p className="mt-4 max-w-xl text-dim sm:text-lg">{project.summary}</p>
      <ul className="mt-5 space-y-1.5 font-mono text-[13px] text-dim">
        {project.highlights.map((h) => (
          <li key={h} data-planet-item className="flex items-center gap-2">
            <ChevronRight width={13} height={13} className="shrink-0 text-cyan" />
            {h}
          </li>
        ))}
      </ul>
      <ul className="mt-6 flex flex-wrap gap-2" aria-label="Tech stack">
        {project.stack.map((s) => (
          <li key={s} data-planet-item className="chip">
            {s}
          </li>
        ))}
      </ul>
      <Links project={project} className="mt-7" />
    </div>
  )
}

function Links({ project, className = "" }: { project: Project; className?: string }) {
  return (
    <div className={`flex flex-wrap gap-3 ${className}`}>
      <a
        href={project.repo}
        target="_blank"
        rel="noreferrer"
        className="flex h-11 items-center gap-2 rounded-full border border-line bg-void/40 px-5 text-sm backdrop-blur transition-colors hover:border-white/30 hover:bg-white/5"
      >
        <GitHubIcon width={16} height={16} /> Source
        <span className="sr-only"> code for {project.name} (opens in new tab)</span>
      </a>
      {project.live && (
        <a
          href={project.live}
          target="_blank"
          rel="noreferrer"
          className="flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-void transition-opacity hover:opacity-85"
        >
          Live site <ArrowUpRight width={16} height={16} />
          <span className="sr-only"> for {project.name} (opens in new tab)</span>
        </a>
      )}
    </div>
  )
}

/** Phone version: what fits under the planet on a tall screen (tighter on short ones, so the preview still fits) */
function CompactDetails({ project, live }: { project: Project; live: boolean }) {
  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="label text-[10px]">
          <span className="text-cyan">{project.code}</span> · {project.kind}
        </p>
        <StatusBadge status={project.status} />
      </div>
      <h3 className="display mt-3 text-[clamp(30px,9vw,44px)] short:mt-2 short:text-[clamp(26px,8vw,36px)]">{project.name}</h3>
      <p className="mt-3 line-clamp-4 text-[15px] leading-relaxed text-dim short:mt-2 short:line-clamp-2 short:text-[14px]">{project.summary}</p>
      {/* On short screens the preview takes the height left under the planet; with too little, it steps aside */}
      <div className="mt-5 w-[86%] max-w-sm short:mt-3 short:w-[min(86%,calc((100svh_-_446px)_*_1.6))] [@media(max-height:535px)]:hidden">
        <Preview project={project} live={live} />
      </div>
      <Links project={project} className="mt-6 short:mt-4" />
    </div>
  )
}

/* ------------------------------------------------------------------ Voyage */

/** One destination's content: drifts in from the distance on arrival, rushes past and blurs on departure */
function Destination({
  project,
  index,
  route,
  entry,
  onFocusTravel,
  wide,
}: {
  project: Project
  index: number
  route: MotionValue<number>
  entry: MotionValue<number>
  onFocusTravel: (i: number) => void
  wide: boolean
}) {
  const planetRight = index % 2 === 0
  const d = useTransform(route, (v) => v - index)
  const opacity = useTransform(() => {
    const v = d.get()
    const base = v < 0 ? smoothstep(-0.55, -0.12, v) : 1 - smoothstep(0.04, 0.38, v)
    return index === 0 ? base * smoothstep(0.55, 1, entry.get()) : base
  })
  const scale = useTransform(d, (v) => (v < 0 ? 0.86 + 0.14 * smoothstep(-1, 0, v) : 1 + 0.2 * smoothstep(0, 0.7, v)))
  const y = useTransform(d, (v) => (v < 0 ? (1 - smoothstep(-1, 0, v)) * 40 : 0))
  const filter = useTransform(d, (v) => {
    const blur = v < 0 ? 1 - smoothstep(-0.5, -0.06, v) : smoothstep(0.03, 0.35, v)
    return `blur(${(blur * 14).toFixed(2)}px)`
  })
  const pointerEvents = useTransform(d, (v) => (Math.abs(v) < 0.25 ? "auto" : "none"))
  // Only the stop on screen (and the next while travelling to it) plays its demo, so one clip loads at a time
  const [near, setNear] = useState(() => Math.abs(d.get()) < 0.6)
  useMotionValueEvent(d, "change", (v) => setNear(Math.abs(v) < 0.6))

  if (!wide)
    return (
      <motion.article
        aria-labelledby={`planet-${index}`}
        onFocusCapture={() => onFocusTravel(index)}
        style={{ opacity, scale, y, filter, pointerEvents }}
        className="gutter absolute inset-x-0 bottom-20 flex flex-col"
      >
        <p id={`planet-${index}`} className="label mb-2 text-cyan">
          Planet {project.planet.name}
        </p>
        <CompactDetails project={project} live={near} />
      </motion.article>
    )

  return (
    <motion.article
      aria-labelledby={`planet-${index}`}
      onFocusCapture={() => onFocusTravel(index)}
      style={{ opacity, scale, y, filter, pointerEvents }}
      className="gutter absolute inset-0 grid grid-cols-12 items-center gap-8 pt-28 pb-24 xl:gap-10"
    >
      {/* The planet owns a third of the screen on its side; details and preview share the rest */}
      <div className={`row-start-1 col-span-4 ${planetRight ? "col-start-1" : "col-start-9"}`}>
        <p id={`planet-${index}`} className="label mb-3 text-cyan">
          Planet {project.planet.name}
        </p>
        <Details project={project} />
      </div>
      <div className={`row-start-1 col-span-5 ${planetRight ? "col-start-5" : "col-start-4"}`}>
        <Preview project={project} live={near} />
      </div>
    </motion.article>
  )
}

function Voyage({ wide }: { wide: boolean }) {
  const track = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const n = projects.length

  const { scrollYProgress } = useScroll({ target: track, offset: ["start start", "end end"] })
  // Spring-smoothed scroll (Motion's recommended scroll-linked smoothing) so the travel glides
  const smooth = useSpring(scrollYProgress, { stiffness: 100, damping: 30, restDelta: 0.001 })
  const route = useTransform(smooth, (q) => routeAt(q, n).p)
  const warp = useTransform(smooth, (q) => routeAt(q, n).warp)
  const { scrollYProgress: entryRaw } = useScroll({ target: track, offset: ["start end", "start start"] })
  const entry = useSpring(entryRaw, { stiffness: 100, damping: 30, restDelta: 0.001 })
  const { scrollYProgress: exit } = useScroll({ target: track, offset: ["end end", "end start"] })
  const fill = useTransform(route, (v) => v / (n - 1))
  const warpLabel = useTransform(warp, (v) => smoothstep(0.25, 0.65, v))
  const [active, setActive] = useState(0)
  const [next, setNext] = useState(1)
  const [inspecting, setInspecting] = useState(false)
  const sceneRef = useRef<VoyageScene | null>(null)

  const prevInspectRef = useRef(inspecting)

  useMotionValueEvent(route, "change", (v) => {
    const idx = Math.round(v)
    setActive((prev) => {
      if (prev !== idx) {
        setInspecting(false)
        sceneRef.current?.setInspect(false)
        sceneRef.current?.pulseArrival(idx)
        soundEngine.playPlanetLock()
      }
      return idx
    })
    setNext(Math.min(n - 1, Math.floor(v) + 1))
    soundEngine.setVoyageState({ route: v, wide })
  })
  // The background galaxy steps back and joins the jump while the voyage owns the screen
  useMotionValueEvent(warp, "change", (v) => {
    galaxyBus.warp(v * 0.5)
    soundEngine.setVoyageState({ warp: v, wide })
  })
  useEffect(() => {
    const update = () => {
      if (galaxyBus.getExperienceMode() === "pilot") return
      // Near the top of the page (boot, Hero, replay), never let stale scroll progress hide/pause the galaxy
      const inside = window.scrollY < 100 ? 0 : entryRaw.get() * (1 - exit.get())
      // The voyage has its own sky; the backdrop fades out so its frozen frame never shows through
      galaxyBus.dim.set(1 - inside)
      // Only one 3D scene renders at a time once the voyage fills the screen
      galaxyBus.pause(inside > 0.97)
      soundEngine.setVoyageState({ inside, route: route.get(), warp: warp.get(), wide })
    }
    const onExperience = () => {
      const inPilot = galaxyBus.getExperienceMode() === "pilot"
      if (inPilot) {
        sceneRef.current?.setPaused(true)
        sceneRef.current?.setInspect(false)
        setInspecting(false)
      } else {
        sceneRef.current?.setPaused(false)
        update()
      }
    }
    const a = entryRaw.on("change", update)
    const b = exit.on("change", update)
    const c = galaxyBus.subscribeExperienceMode(onExperience)
    onExperience()
    return () => {
      a()
      b()
      c()
      galaxyBus.dim.set(1)
      galaxyBus.warp(0)
      galaxyBus.pause(false)
      soundEngine.setVoyageState({ inside: 0, warp: 0, inspecting: false, dragVel: 0 })
    }
  }, [entryRaw, exit, route, warp, wide])

  useEffect(() => {
    let scene: VoyageScene | null = null
    let cancelled = false
    import("../three/voyage")
      .then(({ createVoyage }) => {
        if (cancelled || !canvasRef.current) return
        scene = createVoyage(canvasRef.current, {
          palettes: projects.map((p) => p.planet.palette),
          mobile: !wide,
          tall: !wide,
          read: () => ({ p: route.get(), warp: warp.get(), entry: entry.get() }),
          onReady: () => bootDone("voyage"),
          onDragVelocity: (dragVel) => soundEngine.setVoyageState({ dragVel }),
        })
        sceneRef.current = scene
        if (scene && galaxyBus.getExperienceMode() === "pilot") scene.setPaused(true)
        // Without WebGL there is nothing to wait for
        if (!scene) bootDone("voyage")
      })
      .catch(() => bootDone("voyage"))
    return () => {
      cancelled = true
      sceneRef.current = null
      scene?.dispose()
    }
  }, [route, warp, entry, wide])

  // Sync interactive close-up planet inspection & Esc shortcut
  useEffect(() => {
    sceneRef.current?.setInspect(inspecting)
    soundEngine.setVoyageState({ inspecting, dragVel: 0, wide })
    if (prevInspectRef.current !== inspecting) {
      prevInspectRef.current = inspecting
      soundEngine.playInspect(inspecting)
    }
    if (!inspecting) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setInspecting(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [inspecting, wide])

  // anime.js v4 staggered telemetry arrival whenever a new planet destination locks in
  useEffect(() => {
    const el = stage.current
    if (!el || inspecting) return
    const scope = createScope({
      root: stage,
      mediaQueries: { reduce: "(prefers-reduced-motion: reduce)" },
    }).add((self) => {
      if (self?.matches.reduce) return
      const activeCard = el.querySelector<HTMLElement>(`[data-dest="${active}"]`)
      if (!activeCard) return
      const items = activeCard.querySelectorAll("[data-planet-item]")
      if (!items.length) return
      animate(items, {
        opacity: [0.35, 1],
        y: [10, 0],
        duration: 420,
        delay: stagger(32),
        ease: "outExpo",
      })
    })
    return () => scope.revert()
  }, [active, inspecting])

  const travelTo = (i: number) => {
    const el = track.current
    if (!el) return
    const top = el.getBoundingClientRect().top + window.scrollY
    const screen = stage.current?.offsetHeight ?? window.innerHeight
    // Land a little into the destination's hold, so it is fully arrived
    window.scrollTo({ top: top + i * screen + 8, behavior: "smooth" })
  }
  const onFocusTravel = (i: number) => {
    if (Math.round(route.get()) !== i) travelTo(i)
  }

  const current = projects[Math.min(n - 1, Math.max(0, active))]

  return (
    <div ref={track} className="relative" style={{ height: `${(n + TAIL) * 100}svh` }}>
      {/* svh: the small viewport, so phone address bars never hide the rail */}
      <div ref={stage} className="sticky top-0 h-svh overflow-hidden">
        <canvas
          ref={canvasRef}
          aria-hidden
          className={`absolute inset-0 h-full w-full ${inspecting ? "cursor-grab active:cursor-grabbing" : ""}`}
        />
        {/* On tall screens the project sits under the planet; darken that half for reading */}
        {!wide && !inspecting && (
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[72%] bg-gradient-to-t from-void via-void/85 to-transparent" />
        )}
        {/* Edge falloff keeps text readable against bright planets */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_70%_at_50%_50%,transparent_40%,rgb(3_4_9/0.55)_100%)] transition-opacity duration-500"
          style={{ opacity: inspecting ? 0.25 : 1 }}
        />

        <div className="transition-opacity duration-500" style={{ opacity: inspecting ? 0 : 1, pointerEvents: inspecting ? "none" : undefined }}>
          {projects.map((p, i) => (
            <div key={p.code} data-dest={i}>
              <Destination project={p} index={i} route={route} entry={entry} onFocusTravel={onFocusTravel} wide={wide} />
            </div>
          ))}
        </div>

        {/* HUD */}
        <div className="gutter pointer-events-none absolute inset-x-0 top-20 flex items-center justify-between gap-3">
          <p aria-hidden className="label">
            <span className="hidden sm:inline">
              Voyage <span className="text-cyan">//</span>{" "}
            </span>
            Destination{" "}
            <span className="text-ink tabular-nums">
              {String(active + 1).padStart(2, "0")} / {String(n).padStart(2, "0")}
            </span>
          </p>
          <div className="pointer-events-auto flex items-center gap-3">
            <p aria-hidden className="label hidden sm:block">
              Planet <span className="text-ink">{current.planet.name}</span>
            </p>
            <button
              type="button"
              onClick={() => setInspecting((v) => !v)}
              aria-pressed={inspecting}
              className={`label flex min-h-9 items-center gap-2 rounded-full border px-3.5 text-[10px] backdrop-blur-md transition-colors ${
                inspecting
                  ? "border-cyan/70 bg-cyan/15 text-ink"
                  : "border-white/20 bg-void/70 text-dim hover:border-cyan/55 hover:text-ink"
              }`}
            >
              <span className={`size-1.5 rounded-full ${inspecting ? "bg-cyan" : "bg-white/50"}`} />
              {inspecting ? "Exit orbit · drag to spin" : "Inspect planet"}
            </button>
          </div>
        </div>

        <motion.p
          aria-hidden
          className="label pointer-events-none absolute top-[30%] left-1/2 flex -translate-1/2 items-center gap-1.5 text-[12px] whitespace-nowrap text-cyan lg:top-1/2"
          style={{ opacity: warpLabel }}
        >
          Warp <ChevronRight width={13} height={13} /> Planet {projects[next].planet.name}
        </motion.p>

        <nav aria-label="Project destinations" className="gutter absolute inset-x-0 bottom-7">
          <div className="relative mx-auto max-w-3xl">
            <div className="absolute top-[22px] right-[22px] left-[22px] h-px bg-line" />
            <motion.div className="absolute top-[22px] left-[22px] h-px w-[calc(100%-44px)] origin-left bg-cyan/70" style={{ scaleX: fill }} />
            <ol className="relative flex justify-between">
              {projects.map((p, i) => (
                <li key={p.code}>
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playUiTick()
                      travelTo(i)
                    }}
                    aria-current={active === i ? "step" : undefined}
                    className="group flex size-11 flex-col items-center justify-center"
                  >
                    <span
                      className={`size-2.5 rounded-full border transition-[transform,background-color,border-color] duration-300 ${
                        active === i ? "scale-125 border-cyan bg-cyan" : "border-white/40 bg-void group-hover:border-cyan/70"
                      }`}
                    />
                    <span className={`label mt-2 hidden text-[9px] whitespace-nowrap lg:block ${active === i ? "text-ink" : ""}`}>{p.planet.name}</span>
                    <span className="sr-only"> — travel to {p.name}</span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        </nav>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ List (mobile, reduced motion) */

function PlanetBadge({ project }: { project: Project }) {
  const { a, b, c, atmo } = project.planet.palette
  return (
    <span className="flex items-center gap-3">
      <span
        aria-hidden
        className="size-9 shrink-0 rounded-full"
        style={{
          background: `radial-gradient(circle at 32% 30%, ${c}, ${b} 42%, ${a} 82%)`,
          boxShadow: `0 0 24px ${atmo}66, inset -6px -8px 14px rgba(0,0,0,0.55)`,
        }}
      />
      <span className="label text-cyan">Planet {project.planet.name}</span>
    </span>
  )
}

function ProjectList() {
  return (
    <div className="gutter flex flex-col gap-6">
      {projects.map((p) => (
        <motion.article key={p.code} {...reveal} className="panel brackets relative overflow-hidden rounded-3xl p-6 sm:p-8">
          <PlanetBadge project={p} />
          <div className="mt-5 grid items-center gap-8 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <Details project={p} />
            </div>
            <div className="lg:col-span-7">
              <Preview project={p} />
            </div>
          </div>
        </motion.article>
      ))}
    </div>
  )
}

export function Projects() {
  const reduce = useReducedMotion()
  const desktop = useDesktop()
  const voyage = !reduce
  // The plain list has no shaders for the loader to wait on
  useEffect(() => {
    if (!voyage) bootDone("voyage")
  }, [voyage])
  // Only the states some project is in: "6 projects, 1 in development and 1 offline."
  const states = (
    [
      ["live", "live"],
      ["wip", "in development"],
      ["offline", "offline"],
    ] as const
  )
    .map(([status, word]) => [projects.filter((p) => p.status === status).length, word] as const)
    .filter(([n]) => n > 0)
    .map(([n, word]) => `${n} ${word}`)

  return (
    <motion.section
      id="projects"
      onViewportEnter={() => soundEngine.preloadPlanets()}
      viewport={{ once: true, margin: "1600px" }}
      className="relative scroll-mt-16 pt-24 sm:pt-32"
    >
      <div className="gutter">
        <SectionHeading
          title="Projects"
          note={`${projects.length} projects${states.length ? `, ${states.join(" and ")}` : ""}.${voyage ? " Scroll to travel between them." : ""}`}
        />
      </div>

      {voyage ? <Voyage key={desktop ? "wide" : "tall"} wide={desktop} /> : <ProjectList />}

      <div className="gutter pt-8 pb-24 sm:pb-32">
        <motion.aside
          {...reveal}
          className="panel panel-interactive brackets relative flex flex-col justify-between gap-6 rounded-3xl p-6 sm:flex-row sm:items-center sm:p-8"
          aria-label="More projects"
        >
          <div>
            <p className="label">Archive · smaller builds</p>
            <ul className="mt-4 flex flex-wrap gap-2">
              {archive.map((a) => (
                <li key={a.name}>
                  <a
                    href={a.repo}
                    target="_blank"
                    rel="noreferrer"
                    className="chip flex min-h-11 items-center gap-2 px-4 transition-colors hover:border-white/30 hover:text-ink"
                  >
                    {a.name} <span className="text-faint">{a.lang}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <a href={profile.github} target="_blank" rel="noreferrer" className="group flex items-center gap-4">
            <span>
              <span className="block text-lg font-semibold">See everything on GitHub</span>
              <span className="font-mono text-sm text-faint">github.com/{profile.githubHandle}</span>
            </span>
            <span className="grid size-11 shrink-0 place-items-center rounded-full border border-line transition-colors group-hover:border-cyan/50 group-hover:text-cyan">
              <ArrowUpRight />
            </span>
          </a>
        </motion.aside>
      </div>
    </motion.section>
  )
}
