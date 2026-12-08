import { useEffect, useRef, useState, type MutableRefObject, type PointerEvent } from "react"
import { motion, useAnimationFrame, useReducedMotion } from "motion/react"
import { animate, createScope, stagger } from "animejs"
import { SectionHeading, reveal } from "./SectionHeading"
import { DepthLayer } from "./fx/DepthLayer"
import { SkillIcon } from "./SkillIcon"
import { skillGroups } from "../data/content"
import { soundEngine } from "../audio/engine"
import { isOrbitNodeOccluded } from "../uiGuards"
import type { CorePlanet } from "../three/corePlanet"

// Orbit radius (fraction of half the stage width) and angular speed per group
const ORBITS = [
  { r: 0.3, speed: 0.3 },
  { r: 0.48, speed: -0.21 },
  { r: 0.66, speed: 0.15 },
  { r: 0.86, speed: -0.1 },
]
const TINTS = ["#67e8f9", "#a78bfa", "#f472b6", "#4ade80"]

/** Three.js 3D core planet inside OrbitSystem with graceful CSS fallback */
function CorePlanetOrb({
  active,
  steer,
  inViewRef,
}: {
  active: number | null
  steer: MutableRefObject<{ speed: number; tilt: number; targetSpeed: number; targetTilt: number }>
  inViewRef: MutableRefObject<boolean>
}) {
  const host = useRef<HTMLDivElement>(null)
  const orb = useRef<CorePlanet | null>(null)
  const reduce = useReducedMotion()
  const [fallback, setFallback] = useState(false)
  const [near, setNear] = useState(false)

  // Mount WebGL lazily when approaching Skills so offscreen canvases don't compete for GPU contexts during boot/intro
  useEffect(() => {
    const el = host.current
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
  }, [reduce, near])

  useEffect(() => {
    orb.current?.setAccent(active !== null ? TINTS[active] : null)
  }, [active])

  useAnimationFrame(() => {
    if (!inViewRef.current) return
    orb.current?.setSteer(steer.current.speed, steer.current.tilt)
  })

  return (
    <div ref={host} className="pointer-events-none absolute top-1/2 left-1/2 z-[2] size-[clamp(146px,20vw,248px)] -translate-1/2">
      {fallback && (
        <div className="absolute inset-[20%] overflow-hidden rounded-full bg-[radial-gradient(circle_at_32%_28%,#e9e3ff_0%,#a78bfa_22%,#4c1d95_58%,#120a2e_100%)] shadow-[inset_-14px_-18px_32px_rgba(3,4,9,0.85),0_0_60px_rgba(167,139,250,0.35)]">
          <div className="absolute inset-0 animate-[planet-drift_18s_linear_infinite] bg-[repeating-linear-gradient(-18deg,transparent_0px,transparent_9px,rgb(255_255_255/0.07)_10px,transparent_14px)] bg-[length:200%_100%] mix-blend-screen" />
        </div>
      )}
      <span className="label absolute inset-0 grid place-items-center text-[10px] text-white/85 [text-shadow:0_1px_8px_rgba(3,4,9,0.9)]">
        KAB
      </span>
    </div>
  )
}

/**
 * 3D Core Planet encircled by authentic brand-logo satellite pods on tilted elliptical orbits.
 * Depth-sorted every frame without React re-renders; pauses completely when scrolled offscreen.
 */
function OrbitSystem({
  active,
  onHoverGroup,
  inViewRef,
}: {
  active: number | null
  onHoverGroup: (gi: number | null) => void
  inViewRef: MutableRefObject<boolean>
}) {
  const stage = useRef<HTMLDivElement>(null)
  const nodes = useRef<(HTMLButtonElement | null)[]>([])
  const rings = useRef<(SVGEllipseElement | null)[]>([])
  const reduce = useReducedMotion()
  const t = useRef(0)
  const halfRef = useRef(0)
  const stageRectRef = useRef({ left: 0, top: 0, width: 0, height: 0 })
  const rectDirtyRef = useRef(true)
  const lastRingRef = useRef({ half: -1, tilt: -1 })
  const lastZRef = useRef<string[]>([])
  const lastBlockedRef = useRef<boolean[]>([])
  const laidOutRef = useRef(false)
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)
  const hoveredRef = useRef<number | null>(null)
  hoveredRef.current = hoveredIdx

  // Narrow screens show 3 satellite pods per orbit on steeper tracks; full tool rosters sit cleanly in the cards below
  const [compact, setCompact] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches)
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)")
    const on = () => setCompact(mq.matches)
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [])
  const baseTilt = compact ? 0.82 : 0.34
  const reach = compact ? 0.82 : 1
  const steer = useRef({ speed: 1, tilt: baseTilt, targetSpeed: 1, targetTilt: baseTilt })
  useEffect(() => {
    steer.current.targetTilt = baseTilt
    lastZRef.current = []
    lastBlockedRef.current = []
    lastRingRef.current.half = -1
    laidOutRef.current = false
  }, [baseTilt, compact])

  // Cache stage metrics via ResizeObserver + passive scroll dirty flag so rAF and pointermove never force reflows
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const syncWidth = () => {
      halfRef.current = el.clientWidth / 2
      rectDirtyRef.current = true
      laidOutRef.current = false
    }
    const onScroll = () => {
      if (inViewRef.current) rectDirtyRef.current = true
    }
    syncWidth()
    const ro = new ResizeObserver(syncWidth)
    ro.observe(el)
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      ro.disconnect()
      window.removeEventListener("scroll", onScroll)
    }
  }, [inViewRef])

  const flat = skillGroups.flatMap((g, gi) => {
    const items = compact ? g.items.slice(0, 3) : g.items
    return items.map((item, ii) => ({ item, gi, groupTitle: g.title, phase: (ii / items.length) * Math.PI * 2 + gi * 0.85 }))
  })

  useAnimationFrame((_, delta) => {
    // Paint once so nodes sit on their orbits before scroll arrival, then pause completely while offscreen
    if (!inViewRef.current && laidOutRef.current) return
    const half = halfRef.current || (stage.current?.clientWidth ?? 0) / 2
    if (half <= 0) return
    halfRef.current = half
    laidOutRef.current = true

    const s = steer.current
    const inspectingOne = hoveredRef.current !== null
    const desiredSpeed = inspectingOne ? 0.16 : s.targetSpeed
    s.speed += (desiredSpeed - s.speed) * 0.08
    s.tilt += (s.targetTilt - s.tilt) * 0.06
    if (!reduce && inViewRef.current) t.current += (Math.min(delta, 50) / 1000) * s.speed

    if (Math.abs(half - lastRingRef.current.half) > 0.25 || Math.abs(s.tilt - lastRingRef.current.tilt) > 0.001) {
      lastRingRef.current.half = half
      lastRingRef.current.tilt = s.tilt
      for (let o = 0; o < ORBITS.length; o++) {
        const ring = rings.current[o]
        if (!ring) continue
        ring.setAttribute("rx", (ORBITS[o].r * reach * half).toFixed(1))
        ring.setAttribute("ry", (ORBITS[o].r * reach * half * s.tilt).toFixed(1))
      }
    }

    for (let i = 0; i < flat.length; i++) {
      const n = nodes.current[i]
      if (!n) continue
      const { gi, phase } = flat[i]
      const o = ORBITS[gi]
      const a = phase + t.current * o.speed
      const x = Math.cos(a) * o.r * reach * half
      const y = Math.sin(a) * o.r * reach * half * s.tilt
      const depth = (Math.sin(a) + 1) / 2 // 0 = behind planet, 1 = foreground
      const isHovered = hoveredRef.current === i
      const dimmed = active !== null && active !== gi && !isHovered
      const scale = isHovered ? 1.32 : 0.78 + depth * 0.36
      n.style.transform = `translate(-50%, -50%) translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`
      const nextZ = isHovered ? "20" : depth > 0.5 ? "4" : "1"
      if (lastZRef.current[i] !== nextZ) {
        lastZRef.current[i] = nextZ
        n.style.zIndex = nextZ
      }
      const blocked = !isHovered && isOrbitNodeOccluded(depth, x, half)
      if (lastBlockedRef.current[i] !== blocked) {
        lastBlockedRef.current[i] = blocked
        n.style.pointerEvents = blocked ? "none" : "auto"
      }
      n.style.opacity = (isHovered ? 1 : dimmed ? 0.28 : 0.74 + depth * 0.26).toFixed(3)
    }
  })

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    let r = stageRectRef.current
    if (rectDirtyRef.current || r.width <= 0 || r.height <= 0) {
      const box = e.currentTarget.getBoundingClientRect()
      r = { left: box.left, top: box.top, width: box.width, height: box.height }
      stageRectRef.current = r
      rectDirtyRef.current = false
    }
    if (r.width <= 0 || r.height <= 0) return
    const px = (e.clientX - r.left) / r.width - 0.5
    const py = (e.clientY - r.top) / r.height - 0.5
    steer.current.targetSpeed = 1 + px * 2.8
    steer.current.targetTilt = baseTilt + py * 0.28
  }
  const onPointerLeave = () => {
    steer.current.targetSpeed = 1
    steer.current.targetTilt = baseTilt
    setHoveredIdx(null)
    onHoverGroup(null)
  }

  return (
    <div
      ref={stage}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      className="relative mx-auto h-[clamp(300px,42vw,500px)] w-full max-w-5xl select-none"
    >
      {/* Ultra-soft feathered atmospheric depth behind the planet without creating a dark box over the live galaxy */}
      <div className="pointer-events-none absolute -inset-x-[6%] -inset-y-[12%] bg-[radial-gradient(ellipse_closest-side,rgb(3_4_9/0.38),rgb(3_4_9/0.16)_58%,transparent_100%)]" />

      {/* Dashed orbital trajectories */}
      <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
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
            strokeOpacity={active === null || active === i ? 0.34 : 0.08}
            strokeDasharray="3 5"
            className="transition-[stroke-opacity] duration-300"
          />
        ))}
      </svg>

      {/* 3D Three.js core planet */}
      <CorePlanetOrb active={active} steer={steer} inViewRef={inViewRef} />

      {/* Pure Floating Brand Logos in 3D Orbit (zero circle borders or idle blur filters) */}
      {flat.map(({ item, gi, groupTitle }, i) => {
        const tint = TINTS[gi]
        const lit = active === gi || hoveredIdx === i
        return (
          <button
            key={item}
            ref={(el) => {
              nodes.current[i] = el
            }}
            type="button"
            aria-label={`${item} — ${groupTitle}`}
            onPointerEnter={() => {
              setHoveredIdx(i)
              onHoverGroup(gi)
            }}
            onPointerLeave={() => {
              setHoveredIdx((cur) => (cur === i ? null : cur))
              onHoverGroup(null)
            }}
            onFocus={() => {
              setHoveredIdx(i)
              onHoverGroup(gi)
            }}
            onBlur={() => {
              setHoveredIdx((cur) => (cur === i ? null : cur))
              onHoverGroup(null)
            }}
            className="group absolute top-1/2 left-1/2 flex min-h-11 min-w-11 items-center justify-center rounded-full p-2 will-change-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
          >
            <SkillIcon
              name={item}
              size={compact ? 23 : 30}
              orbit
              glowColor={lit ? `${tint}cc` : undefined}
              className="text-ink"
            />

            {/* Single tooltip mounted only for the actively hovered/focused icon (no 24x backdrop-blur overhead) */}
            {hoveredIdx === i && (
              <span
                role="tooltip"
                className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border bg-void/95 px-2.5 py-1 font-mono text-[10px] tracking-[0.12em] text-ink uppercase shadow-lg"
                style={{ borderColor: `${tint}88` }}
              >
                {item}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

export function Skills() {
  const [active, setActive] = useState<number | null>(null)
  const sectionRef = useRef<HTMLElement>(null)
  const inViewRef = useRef(false)
  const cardsRef = useRef<HTMLDivElement>(null)
  const [touch] = useState(() => typeof window !== "undefined" && window.matchMedia("(hover: none)").matches)
  const all = skillGroups.flatMap((g) => g.items)

  useEffect(() => {
    const el = sectionRef.current
    if (!el) return
    const io = new IntersectionObserver(
      ([entry]) => {
        inViewRef.current = entry.isIntersecting
      },
      { rootMargin: "120px 0px" },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  // Subtle skill-chip ripple + consonant orbital harmonic when highlighting a skill orbit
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
        y: [0, -3, 0],
        duration: 380,
        delay: stagger(24),
        ease: "outBack(1.4)",
      })
    })
    return () => scope.revert()
  }, [active])

  return (
    <section ref={sectionRef} id="skills" className="relative scroll-mt-16 py-20 sm:py-28">
      <div className="gutter">
        <SectionHeading
          title="Skills"
          note={`${all.length} tools I've shipped with, across ${skillGroups.length} areas: frontend, backend and data, mobile and desktop, and automation.`}
        />
        <DepthLayer offset={16} scaleRange={[0.96, 1, 0.99]}>
          <motion.div {...reveal}>
            <OrbitSystem active={active} onHoverGroup={setActive} inViewRef={inViewRef} />
          </motion.div>
        </DepthLayer>

        <div ref={cardsRef} className="mt-10 grid gap-4 sm:grid-cols-2 sm:gap-5">
          {skillGroups.map((g, i) => (
            <DepthLayer key={g.id} offset={i % 2 === 0 ? 10 : 18} className="flex">
              <motion.article
                data-group={i}
                tabIndex={0}
                {...reveal}
                transition={{ ...reveal.transition, delay: 0.05 * i }}
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                onClick={() => touch && setActive((cur) => (cur === i ? null : i))}
                className="panel panel-interactive group relative flex-1 rounded-2xl p-6 hover:-translate-y-0.5 sm:p-7"
                style={{ borderColor: active === i ? `${TINTS[i]}88` : undefined }}
              >
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-2xl font-bold tracking-tight sm:text-[26px]">{g.title}</h3>
                  <span
                    aria-hidden
                    className="size-2 shrink-0 rounded-full transition-transform duration-300 group-hover:scale-125"
                    style={{ background: TINTS[i], boxShadow: active === i ? `0 0 12px ${TINTS[i]}` : "none" }}
                  />
                </div>
                <ul className="mt-5 flex flex-wrap gap-2" aria-label={`${g.title} skills`}>
                  {g.items.map((s) => (
                    <li
                      key={s}
                      className="chip inline-flex items-center gap-2 transition-colors group-hover:border-white/22 group-hover:text-ink"
                    >
                      <SkillIcon name={s} size={14} className="text-cyan" />
                      <span>{s}</span>
                    </li>
                  ))}
                </ul>
              </motion.article>
            </DepthLayer>
          ))}
        </div>
      </div>
    </section>
  )
}
