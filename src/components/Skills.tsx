import { useEffect, useRef, useState, type MutableRefObject, type PointerEvent } from "react"
import { motion, useAnimationFrame, useReducedMotion } from "motion/react"
import { animate, createScope, stagger } from "animejs"
import { SectionHeading, reveal } from "./SectionHeading"
import { DepthLayer } from "./fx/DepthLayer"
import { skillGroups } from "../data/content"
import { soundEngine } from "../audio/engine"
import type { CorePlanet } from "../three/corePlanet"

// Orbit radius (fraction of half the stage width) and angular speed per group
const ORBITS = [
  { r: 0.3, speed: 0.32 },
  { r: 0.48, speed: -0.22 },
  { r: 0.66, speed: 0.16 },
  { r: 0.86, speed: -0.11 },
]
const TINTS = ["#67e8f9", "#a78bfa", "#f472b6", "#4ade80"]

/** Three.js 3D core planet inside OrbitSystem with graceful CSS fallback */
function CorePlanetOrb({
  active,
  steer,
}: {
  active: number | null
  steer: MutableRefObject<{ speed: number; tilt: number; targetSpeed: number; targetTilt: number }>
}) {
  const host = useRef<HTMLDivElement>(null)
  const orb = useRef<CorePlanet | null>(null)
  const reduce = useReducedMotion()
  const [fallback, setFallback] = useState(false)

  useEffect(() => {
    let cancelled = false
    let mounted: CorePlanet | null = null
    import("../three/corePlanet")
      .then(({ mountCorePlanet }) => {
        if (cancelled || !host.current) return
        mounted = mountCorePlanet(host.current, { reduce: !!reduce })
        if (!mounted) {
          setFallback(true)
          return
        }
        orb.current = mounted
      })
      .catch(() => {
        if (!cancelled) setFallback(true)
      })
    return () => {
      cancelled = true
      orb.current = null
      mounted?.dispose()
    }
  }, [reduce])

  useEffect(() => {
    orb.current?.setAccent(active !== null ? TINTS[active] : null)
  }, [active])

  useAnimationFrame(() => {
    orb.current?.setSteer(steer.current.speed, steer.current.tilt)
  })

  return (
    <div ref={host} className="pointer-events-none absolute top-1/2 left-1/2 z-[2] size-[clamp(146px,20vw,248px)] -translate-1/2">
      {fallback && (
        <div className="absolute inset-[20%] overflow-hidden rounded-full bg-[radial-gradient(circle_at_32%_28%,#e9e3ff_0%,#a78bfa_22%,#4c1d95_58%,#120a2e_100%)] shadow-[inset_-14px_-18px_32px_rgba(3,4,9,0.85),0_0_60px_rgba(167,139,250,0.35)]">
          <div className="absolute inset-0 animate-[planet-drift_18s_linear_infinite] bg-[repeating-linear-gradient(-18deg,transparent_0px,transparent_9px,rgb(255_255_255/0.07)_10px,transparent_14px)] bg-[length:200%_100%] mix-blend-screen" />
        </div>
      )}
      <span className="label absolute inset-0 grid place-items-center text-[10px] text-white/85 drop-shadow-[0_1px_8px_rgba(3,4,9,0.9)]">
        KAB
      </span>
    </div>
  )
}

/** Planet with skill chips on tilted elliptical orbits; depth-sorted every frame without React renders */
function OrbitSystem({ active }: { active: number | null }) {
  const stage = useRef<HTMLDivElement>(null)
  const nodes = useRef<(HTMLSpanElement | null)[]>([])
  const rings = useRef<(SVGEllipseElement | null)[]>([])
  const reduce = useReducedMotion()
  const t = useRef(0)
  // Narrow screens get three chips per orbit on tighter, steeper orbits; the full lists are in the cards below
  const [compact, setCompact] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches)
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)")
    const on = () => setCompact(mq.matches)
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [])
  const baseTilt = compact ? 0.85 : 0.34
  const reach = compact ? 0.8 : 1
  const steer = useRef({ speed: 1, tilt: baseTilt, targetSpeed: 1, targetTilt: baseTilt })
  useEffect(() => {
    steer.current.targetTilt = baseTilt
  }, [baseTilt])

  const flat = skillGroups.flatMap((g, gi) => {
    const items = compact ? g.items.slice(0, 2) : g.items
    return items.map((item, ii) => ({ item, gi, phase: (ii / items.length) * Math.PI * 2 + gi }))
  })

  useAnimationFrame((_, delta) => {
    const el = stage.current
    if (!el) return
    const s = steer.current
    s.speed += (s.targetSpeed - s.speed) * 0.06
    s.tilt += (s.targetTilt - s.tilt) * 0.06
    if (!reduce) t.current += (delta / 1000) * s.speed
    const half = el.clientWidth / 2
    // The dotted paths are drawn in pixels, so they match the chips whatever the stage's shape
    for (let o = 0; o < ORBITS.length; o++) {
      const ring = rings.current[o]
      if (!ring) continue
      ring.setAttribute("rx", (ORBITS[o].r * reach * half).toFixed(1))
      ring.setAttribute("ry", (ORBITS[o].r * reach * half * s.tilt).toFixed(1))
    }
    for (let i = 0; i < flat.length; i++) {
      const n = nodes.current[i]
      if (!n) continue
      const { gi, phase } = flat[i]
      const o = ORBITS[gi]
      const a = phase + t.current * o.speed
      const x = Math.cos(a) * o.r * reach * half
      const y = Math.sin(a) * o.r * reach * half * s.tilt
      const depth = (Math.sin(a) + 1) / 2 // 0 = behind the planet, 1 = in front
      const dimmed = active !== null && active !== gi
      n.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px) scale(${0.72 + depth * 0.36})`
      n.style.zIndex = depth > 0.5 ? "3" : "1"
      n.style.opacity = String((dimmed ? 0.2 : 0.52 + depth * 0.48).toFixed(3))
    }
  })

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const px = (e.clientX - r.left) / r.width - 0.5
    const py = (e.clientY - r.top) / r.height - 0.5
    steer.current.targetSpeed = 1 + px * 3.2
    steer.current.targetTilt = baseTilt + py * 0.3
  }
  const onPointerLeave = () => {
    steer.current.targetSpeed = 1
    steer.current.targetTilt = baseTilt
  }

  return (
    <div
      ref={stage}
      aria-hidden
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      className="relative mx-auto h-[clamp(300px,42vw,500px)] w-full max-w-5xl select-none"
    >
      {/* A darker field behind the system keeps the chips readable over bright parts of the galaxy */}
      <div className="pointer-events-none absolute -inset-x-[6%] -inset-y-[14%] bg-[radial-gradient(ellipse_closest-side,rgb(3_4_9/0.78),rgb(3_4_9/0.6)_70%,transparent)]" />

      {/* Orbit paths */}
      <svg className="absolute inset-0 h-full w-full overflow-visible">
        {ORBITS.map((_, i) => (
          <ellipse
            key={i}
            ref={(el) => {
              rings.current[i] = el
            }}
            cx="50%"
            cy="50%"
            rx="0"
            ry="0"
            fill="none"
            stroke={TINTS[i]}
            strokeOpacity={active === null || active === i ? 0.32 : 0.08}
            strokeDasharray="3 4"
            className="transition-[stroke-opacity] duration-300"
          />
        ))}
      </svg>

      {/* 3D Three.js core planet */}
      <CorePlanetOrb active={active} steer={steer} />

      {flat.map(({ item, gi }, i) => (
        <span
          key={item}
          ref={(el) => {
            nodes.current[i] = el
          }}
          className={`chip absolute top-1/2 left-1/2 bg-void/68 backdrop-blur-md transition-[border-color] duration-300 will-change-transform ${compact ? "px-2 py-1.5 text-[10px]" : ""}`}
          style={{ borderColor: active === gi ? TINTS[gi] : undefined, color: active === gi ? "#eef1f8" : undefined }}
        >
          {item}
        </span>
      ))}
    </div>
  )
}

function Marquee({ items, reverse = false }: { items: string[]; reverse?: boolean }) {
  return (
    <div className="group flex overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_12%,#000_88%,transparent)]">
      {[0, 1].map((copy) => (
        <ul
          key={copy}
          aria-hidden={copy === 1}
          className={`flex shrink-0 items-center gap-8 pr-8 motion-safe:animate-[marquee_42s_linear_infinite] group-hover:[animation-play-state:paused] ${
            reverse ? "[animation-direction:reverse]" : ""
          }`}
        >
          {items.map((s) => (
            <li key={s} className="display flex items-center gap-8 text-[clamp(28px,4vw,54px)] whitespace-nowrap text-[#7580a3]">
              {s}
              <span aria-hidden className="size-2 shrink-0 rotate-45 bg-cyan/55" />
            </li>
          ))}
        </ul>
      ))}
    </div>
  )
}

export function Skills() {
  const [active, setActive] = useState<number | null>(null)
  const cardsRef = useRef<HTMLDivElement>(null)
  // Steering follows a mouse; on touch screens the group cards light up their orbit instead
  const [touch] = useState(() => typeof window !== "undefined" && window.matchMedia("(hover: none)").matches)
  const all = skillGroups.flatMap((g) => g.items)

  // anime.js v4 crisp skill-chip pulse + consonant orbital harmonic when highlighting a skill orbit
  useEffect(() => {
    if (active === null || !cardsRef.current) return
    soundEngine.playOrbitTone(active)
    const scope = createScope({
      root: cardsRef,
      mediaQueries: { reduce: "(prefers-reduced-motion: reduce)" },
    }).add((self) => {
      if (self?.matches.reduce) return
      const chips = cardsRef.current?.querySelectorAll(`[data-group="${active}"] .chip`)
      if (!chips?.length) return
      animate(chips, {
        y: [0, -4, 0],
        duration: 420,
        delay: stagger(28),
        ease: "outBack(1.5)",
      })
    })
    return () => scope.revert()
  }, [active])

  return (
    <section id="skills" className="relative scroll-mt-16 py-20 sm:py-28">
      <div className="gutter">
        <SectionHeading title="Skills" note={`${all.length} tools I've shipped with, across ${skillGroups.length} areas: frontend, backend and data, mobile and desktop, and automation.`} />
        <DepthLayer offset={18} scaleRange={[0.95, 1, 0.98]}>
          <motion.div {...reveal}>
            <OrbitSystem active={active} />
            <p className="label mt-2 text-center">{touch ? "Tap a group below to light up its orbit" : "Move across the system to steer the orbits"}</p>
          </motion.div>
        </DepthLayer>

        <div ref={cardsRef} className="mt-12 grid gap-4 sm:grid-cols-2 sm:gap-5">
          {skillGroups.map((g, i) => (
            <DepthLayer key={g.id} offset={i % 2 === 0 ? 10 : 20} className="flex">
              <motion.article
                data-group={i}
                tabIndex={0}
                {...reveal}
                transition={{ ...reveal.transition, delay: 0.06 * i }}
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                onClick={() => touch && setActive((cur) => (cur === i ? null : i))}
                className="panel panel-interactive group relative flex-1 rounded-2xl p-6 hover:-translate-y-0.5 sm:p-7"
                style={{ borderColor: active === i ? `${TINTS[i]}88` : undefined }}
              >
                <div className="flex items-center justify-between">
                  <span className="label" style={{ color: TINTS[i] }}>
                    {g.id}
                  </span>
                  <span className="label flex items-center gap-2">
                    <span className="size-1.5 rounded-full" style={{ background: TINTS[i] }} /> Orbit {i + 1}
                  </span>
                </div>
                <h3 className="mt-4 text-2xl font-bold tracking-tight sm:text-[28px]">{g.title}</h3>
                <ul className="mt-5 flex flex-wrap gap-2" aria-label={`${g.title} skills`}>
                  {g.items.map((s) => (
                    <li key={s} className="chip transition-colors group-hover:border-white/20">
                      {s}
                    </li>
                  ))}
                </ul>
              </motion.article>
            </DepthLayer>
          ))}
        </div>
      </div>

      <div className="mt-20 space-y-4">
        <Marquee items={all.slice(0, 12)} />
        <Marquee items={all.slice(12)} reverse />
      </div>
    </section>
  )
}
