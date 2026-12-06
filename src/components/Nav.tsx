import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { CloseIcon, MenuIcon } from "./icons"
import { profile } from "../data/content"
import { useAudio } from "../audio/useAudio"
import { soundEngine } from "../audio/engine"
import { galaxyBus } from "../three/bus"

const LINKS = [
  { id: "home", label: "Home" },
  { id: "about", label: "About" },
  { id: "skills", label: "Skills" },
  { id: "projects", label: "Projects" },
  { id: "contact", label: "Contact" },
]

const BAR_WEIGHTS = [0.65, 1.0, 0.82, 0.55]

/** Compact HUD button launching the non-scroll Cinematic Space Flight experience */
function SpaceFlightTrigger() {
  const reduce = useReducedMotion()
  const webgl = useSyncExternalStore(
    galaxyBus.subscribeWebGLAvailable,
    galaxyBus.isWebGLAvailable,
    galaxyBus.isWebGLAvailable,
  )
  if (reduce || !webgl) return null

  const launch = () => {
    soundEngine.playUiConfirm()
    galaxyBus.setExperienceMode("pilot")
  }

  return (
    <button
      type="button"
      onClick={launch}
      aria-label="Enter Cinematic Space Flight mode"
      title="Launch 3D Space Flight — pilot freely through the galaxy, planets & nebula"
      className="group flex min-h-10 items-center gap-2 rounded-full border border-violet/45 bg-violet/12 px-3 font-mono text-[10px] tracking-[0.16em] text-ink uppercase backdrop-blur-md transition-[border-color,background-color,box-shadow] hover:border-cyan/70 hover:bg-cyan/15 hover:shadow-[0_0_20px_rgba(103,232,249,0.22)]"
    >
      <svg aria-hidden width="14" height="14" viewBox="0 0 16 16" fill="none" className="shrink-0 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">
        <path d="M13.5 2.5L7.6 14L6.2 9.4L1.6 8L13.5 2.5Z" stroke="#67e8f9" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
      <span className="hidden sm:inline">Space Flight</span>
    </button>
  )
}

/** Compact live-reactive HUD audio toggle (0 CPU when muted) */
function AudioToggle() {
  const { enabled, toggle } = useAudio()
  const reduce = useReducedMotion()
  const bars = useRef<(HTMLSpanElement | null)[]>([])

  useEffect(() => {
    if (!enabled || reduce) return
    let raf = 0
    const tick = (now: number) => {
      const lvl = soundEngine.getLevel()
      const t = now * 0.0032
      for (let i = 0; i < BAR_WEIGHTS.length; i++) {
        const el = bars.current[i]
        if (!el) continue
        const breath = 0.28 + 0.18 * Math.sin(t * (1.2 + i * 0.35) + i * 1.4)
        const scale = Math.min(1, Math.max(0.2, (breath + lvl * 0.95) * BAR_WEIGHTS[i]))
        el.style.transform = `scaleY(${scale.toFixed(3)})`
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      for (const el of bars.current) if (el) el.style.transform = ""
    }
  }, [enabled, reduce])

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={enabled ? "Mute site audio" : "Enable site audio"}
      aria-pressed={enabled}
      aria-keyshortcuts="m"
      title={enabled ? "Sound on (M to mute)" : "Sound muted (M to enable)"}
      className={`group flex min-h-10 items-center gap-2 rounded-full border px-3 font-mono text-[10px] tracking-[0.16em] uppercase backdrop-blur-md transition-[border-color,background-color,color] ${
        enabled
          ? "border-cyan/45 bg-cyan/10 text-ink hover:border-cyan/80 hover:bg-cyan/18"
          : "border-white/20 bg-void/65 text-dim hover:border-white/35 hover:text-ink"
      }`}
    >
      <span aria-hidden className="flex h-3.5 items-center gap-[2.5px]">
        {BAR_WEIGHTS.map((w, i) => (
          <span
            key={i}
            ref={(el) => {
              bars.current[i] = el
            }}
            className={`block w-[2px] origin-center rounded-full transition-colors ${
              enabled ? "h-3.5 bg-gradient-to-t from-violet to-cyan" : "h-1 bg-dim/70 group-hover:bg-ink/80"
            }`}
            style={enabled && reduce ? { transform: `scaleY(${(w * 0.72).toFixed(2)})` } : undefined}
          />
        ))}
      </span>
      <span className="hidden sm:inline">{enabled ? "Audio" : "Muted"}</span>
    </button>
  )
}

export function Nav({ visible }: { visible: boolean }) {
  const [active, setActive] = useState("home")
  const [scrolled, setScrolled] = useState(false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(e.target.id)
      },
      { rootMargin: "-45% 0px -50% 0px" },
    )
    LINKS.forEach(({ id }) => {
      const el = document.getElementById(id)
      if (el) io.observe(el)
    })
    return () => {
      window.removeEventListener("scroll", onScroll)
      io.disconnect()
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false)
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open])

  // The number keys 1-5 go to the sections the way the links do, hyperspace jump and all; M toggles audio
  useEffect(() => {
    if (!visible) return
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
      if ((e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]")) return
      if (e.key === "m" || e.key === "M") {
        soundEngine.toggleFromNav()
        return
      }
      const link = LINKS[Number(e.key) - 1]
      if (!link) return
      document.querySelector<HTMLAnchorElement>(`header a[href="#${link.id}"]`)?.click()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [visible])

  return (
    <motion.header
      className={`fixed inset-x-0 top-0 z-50 transition-[background-color,border-color] duration-300 ${
        scrolled
          ? "border-b border-line bg-deep/52 backdrop-blur-xl backdrop-saturate-150"
          : "border-b border-transparent bg-gradient-to-b from-void/70 via-void/25 to-transparent"
      }`}
      initial={{ opacity: 0, y: -12 }}
      animate={visible ? { opacity: 1, y: 0 } : { opacity: 0, y: -12 }}
      transition={{ duration: visible ? 0.6 : 0.14, ease: "easeOut" }}
      inert={!visible}
    >
      <nav aria-label="Primary" className="gutter flex h-16 items-center justify-between gap-3">
        <a href="#home" className="flex min-h-11 items-center text-[13px] font-extrabold tracking-[0.18em] uppercase drop-shadow-[0_1px_10px_rgba(3,4,9,0.85)]">
          {profile.name}
        </a>

        <div className="flex items-center gap-2 md:gap-4">
          <ul className="hidden items-center gap-1 md:flex">
            {LINKS.map((l, i) => (
              <li key={l.id}>
                <a
                  href={`#${l.id}`}
                  aria-keyshortcuts={String(i + 1)}
                  aria-current={active === l.id ? "location" : undefined}
                  className={`relative block px-3 py-2 text-[11px] font-semibold tracking-[0.16em] uppercase drop-shadow-[0_1px_8px_rgba(3,4,9,0.85)] transition-colors ${
                    active === l.id ? "text-ink" : "text-dim hover:text-ink"
                  }`}
                >
                  {l.label}
                  {active === l.id && (
                    <motion.span
                      layoutId="nav-underline"
                      className="absolute inset-x-3 -bottom-0.5 h-px bg-cyan"
                      transition={{ type: "spring", bounce: 0.2, visualDuration: 0.35 }}
                    />
                  )}
                </a>
              </li>
            ))}
          </ul>

          <SpaceFlightTrigger />
          <AudioToggle />

          <button
            type="button"
            className="grid size-11 place-items-center rounded-full border border-white/20 bg-void/65 backdrop-blur-md transition-colors hover:border-cyan/50 md:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => {
              soundEngine.playUiTick()
              setOpen((o) => !o)
            }}
          >
            {open ? <CloseIcon /> : <MenuIcon />}
          </button>
        </div>
      </nav>

      <AnimatePresence>
        {open && (
          <motion.div
            id="mobile-menu"
            className="gutter fixed inset-x-0 top-16 bottom-0 bg-void/95 pt-6 backdrop-blur-xl md:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.15 } }}
          >
            <ul className="flex flex-col">
              {LINKS.map((l, i) => (
                <motion.li
                  key={l.id}
                  initial={{ opacity: 0, x: -16 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.04 * i, type: "spring", bounce: 0, visualDuration: 0.3 }}
                >
                  <a
                    href={`#${l.id}`}
                    aria-current={active === l.id ? "location" : undefined}
                    onClick={() => setOpen(false)}
                    className="display flex items-center justify-between border-b border-line py-5 text-4xl"
                  >
                    <span className={active === l.id ? "text-ink" : "text-dim"}>{l.label}</span>
                    {active === l.id && <span aria-hidden className="size-2 rounded-full bg-cyan" />}
                  </a>
                </motion.li>
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.header>
  )
}
