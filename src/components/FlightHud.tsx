import { useEffect, useRef, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { galaxyBus } from "../three/bus"
import { STAR_LANDMARKS, getLandmarkByHotkey, getLandmarkById } from "../three/starSystemLayout"
import type { PilotHudSnapshot, PilotSubMode } from "../three/flightPilot"
import { soundEngine } from "../audio/engine"
import { useAudio } from "../audio/useAudio"
import {
  canBeginCanvasDrag,
  clampMarkerPosition,
  formatBoostLabel,
  getLandmarkMarkerState,
  shouldInterceptFlightKey,
} from "../three/flightGuards"
import { FlightInspectCard } from "./FlightInspectCard"

type Props = {
  onExit: () => void
  onJumpSection: (sectionId: string) => void
}

const COMPASS_MARKS = [
  { deg: 0, label: "N" },
  { deg: 45, label: "045" },
  { deg: 90, label: "E" },
  { deg: 135, label: "135" },
  { deg: 180, label: "S" },
  { deg: 225, label: "225" },
  { deg: 270, label: "W" },
  { deg: 315, label: "315" },
]

const SUBMODE_LABEL: Record<PilotSubMode, string> = {
  cruise: "AUTO CRUISE",
  manual: "MANUAL PILOT",
  warp: "QUANTUM WARP",
  orbit: "ORBIT LOCK",
}

const PIXELS_PER_DEG = 2.4

export function FlightHud({ onExit, onJumpSection }: Props) {
  const { enabled: audioOn, toggle: toggleAudio } = useAudio()
  const [subMode, setSubMode] = useState<PilotSubMode>("cruise")
  const [lockedId, setLockedId] = useState<string | null>(null)
  const [candidateId, setCandidateId] = useState<string | null>(null)
  const [perimeterWarn, setPerimeterWarn] = useState(false)
  const [hasPiloted, setHasPiloted] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  // Direct DOM refs updated inside 60fps RAF callback (0 React rerenders during smooth flight)
  const canopyRef = useRef<HTMLDivElement>(null)
  const warpLinesRef = useRef<HTMLDivElement>(null)
  const speedTextRef = useRef<HTMLSpanElement>(null)
  const compassTrackRef = useRef<HTMLDivElement>(null)
  const reticleRollRef = useRef<SVGGElement>(null)
  const boostBarRef = useRef<HTMLDivElement>(null)
  const boostLabelRef = useRef<HTMLSpanElement>(null)
  const mobileBoostBarRef = useRef<HTMLSpanElement>(null)
  const bhVignetteRef = useRef<HTMLDivElement>(null)
  const markerRefs = useRef<(HTMLButtonElement | null)[]>([])
  const markerDistRefs = useRef<(HTMLSpanElement | null)[]>([])
  const chevronRef = useRef<HTMLDivElement>(null)
  const stickKnobRef = useRef<HTMLDivElement>(null)

  const keysRef = useRef(new Set<string>())
  const dragRef = useRef<{ active: boolean; pointerId: number; lastX: number; lastY: number; sx: number; sy: number }>({
    active: false,
    pointerId: -1,
    lastX: 0,
    lastY: 0,
    sx: 0,
    sy: 0,
  })
  const stickRef = useRef<{ active: boolean; pointerId: number; cx: number; cy: number; sx: number; sy: number }>({
    active: false,
    pointerId: -1,
    cx: 0,
    cy: 0,
    sx: 0,
    sy: 0,
  })
  const uiBoostRef = useRef(false)
  const prevDiscreteRef = useRef<{
    subMode: PilotSubMode
    lockedId: string | null
    candidateId: string | null
    perimeterWarn: boolean
  }>({ subMode: "cruise", lockedId: null, candidateId: null, perimeterWarn: false })

  const syncControlInput = () => {
    const keys = keysRef.current
    let throttle = 0
    if (keys.has("KeyW")) throttle += 1
    if (keys.has("KeyS")) throttle -= 1

    let strafe = 0
    if (keys.has("KeyD")) strafe += 1
    if (keys.has("KeyA")) strafe -= 1

    let roll = 0
    if (keys.has("KeyE")) roll += 1
    if (keys.has("KeyQ")) roll -= 1

    let keySteerX = 0
    let keySteerY = 0
    if (keys.has("ArrowRight")) keySteerX += 0.85
    if (keys.has("ArrowLeft")) keySteerX -= 0.85
    if (keys.has("ArrowUp")) keySteerY += 0.85
    if (keys.has("ArrowDown")) keySteerY -= 0.85

    const boost = keys.has("ShiftLeft") || keys.has("ShiftRight") || keys.has("Space") || uiBoostRef.current

    const dragActive = dragRef.current.active
    const stickActive = stickRef.current.active
    const keySteerActive = keySteerX !== 0 || keySteerY !== 0

    let steerX = keySteerX
    let steerY = keySteerY
    if (dragActive) {
      steerX = dragRef.current.sx
      steerY = dragRef.current.sy
    } else if (stickActive) {
      steerX = stickRef.current.sx
      steerY = stickRef.current.sy
      if (throttle === 0) throttle = 0.55
    }

    const activeSteering = dragActive || stickActive || keySteerActive
    if (activeSteering || throttle !== 0 || strafe !== 0 || roll !== 0 || boost) {
      setHasPiloted(true)
    }

    galaxyBus.pilot.setInput({
      throttle,
      strafe,
      roll,
      steerX,
      steerY,
      boost,
      activeSteering,
    })
  }

  // Subscribe to 60fps pilot HUD snapshot without triggering React re-renders per frame
  useEffect(() => {
    const onHud = (snap: PilotHudSnapshot) => {
      if (canopyRef.current) {
        canopyRef.current.style.transform = `translate3d(${snap.hudShiftX.toFixed(2)}px, ${snap.hudShiftY.toFixed(2)}px, 0)`
      }
      if (warpLinesRef.current) {
        const warpAlpha = snap.warping ? 0.82 : snap.boosting ? 0.58 : Math.max(0, (snap.speedNorm - 0.35) * 0.45)
        warpLinesRef.current.style.opacity = warpAlpha.toFixed(3)
      }
      if (speedTextRef.current) {
        speedTextRef.current.textContent = snap.warping ? `${snap.speedDisplay} WARP` : snap.speedDisplay
      }
      if (compassTrackRef.current) {
        // Center strip around headingDeg in a 3x tiled 360-deg tape
        const shiftPx = -(snap.headingDeg + 360) * PIXELS_PER_DEG
        compassTrackRef.current.style.transform = `translate3d(${shiftPx.toFixed(1)}px, 0, 0)`
      }
      if (reticleRollRef.current) {
        reticleRollRef.current.style.transform = `rotate(${(-snap.rollDeg).toFixed(2)}deg)`
      }
      if (boostBarRef.current) {
        boostBarRef.current.style.transform = `scaleX(${Math.max(0.02, snap.boostEnergy).toFixed(3)})`
        boostBarRef.current.style.opacity = snap.boosting ? "1" : "0.82"
      }
      if (mobileBoostBarRef.current) {
        mobileBoostBarRef.current.style.transform = `scaleX(${Math.max(0.02, snap.boostEnergy).toFixed(3)})`
      }
      if (boostLabelRef.current) {
        boostLabelRef.current.textContent = formatBoostLabel(snap.boosting, snap.boostEnergy)
      }
      if (bhVignetteRef.current) {
        bhVignetteRef.current.style.opacity = (snap.blackHolePull * 0.72).toFixed(3)
      }

      const w = window.innerWidth
      const h = window.innerHeight
      let chevronTarget: { x: number; y: number; accent: string } | null = null

      for (let i = 0; i < snap.landmarks.length; i++) {
        const lm = snap.landmarks[i]
        const el = markerRefs.current[i]
        if (!el) continue
        const isLocked = snap.lockedLandmarkId === lm.id
        const isCandidate = snap.lockCandidateId === lm.id && !isLocked
        const state = getLandmarkMarkerState({ visible: lm.visible, locked: isLocked, x: lm.x, y: lm.y })

        el.style.visibility = state.visibility
        el.tabIndex = state.tabIndex
        el.setAttribute("aria-hidden", state.ariaHidden)

        if (state.show) {
          const pos = clampMarkerPosition(lm.x, lm.y, w, h)
          el.style.opacity = isCandidate ? "1" : lm.dist < 45 ? "0.88" : "0.52"
          el.style.pointerEvents = "auto"
          el.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${isCandidate ? "1.06" : "0.94"})`
          const dEl = markerDistRefs.current[i]
          if (dEl) dEl.textContent = `${lm.dist.toFixed(1)} AU`
        } else {
          el.style.opacity = "0"
          el.style.pointerEvents = "none"
          if (!state.show && lm.id === snap.nearestLandmarkId && !isLocked) {
            chevronTarget = { x: lm.inFront ? lm.x : 1 - lm.x, y: lm.inFront ? lm.y : 1 - lm.y, accent: lm.accent }
          }
        }
      }

      if (chevronRef.current) {
        if (chevronTarget && snap.subMode !== "orbit") {
          const dx = chevronTarget.x - 0.5
          const dy = chevronTarget.y - 0.5
          const ang = Math.atan2(dy, dx)
          const rx = w * 0.42
          const ry = h * 0.36
          const cx = w * 0.5 + Math.cos(ang) * rx
          const cy = h * 0.5 + Math.sin(ang) * ry
          chevronRef.current.style.opacity = "0.75"
          chevronRef.current.style.color = chevronTarget.accent
          chevronRef.current.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0) translate(-50%, -50%) rotate(${((ang * 180) / Math.PI + 90).toFixed(1)}deg)`
        } else {
          chevronRef.current.style.opacity = "0"
        }
      }

      // Update React UI state only on discrete state changes
      const prev = prevDiscreteRef.current
      if (prev.subMode !== snap.subMode) {
        prev.subMode = snap.subMode
        setSubMode(snap.subMode)
      }
      if (prev.lockedId !== snap.lockedLandmarkId) {
        prev.lockedId = snap.lockedLandmarkId
        setLockedId(snap.lockedLandmarkId)
      }
      if (prev.candidateId !== snap.lockCandidateId) {
        prev.candidateId = snap.lockCandidateId
        setCandidateId(snap.lockCandidateId)
      }
      if (prev.perimeterWarn !== snap.perimeterWarning) {
        prev.perimeterWarn = snap.perimeterWarning
        setPerimeterWarn(snap.perimeterWarning)
      }
    }

    return galaxyBus.pilot.subscribeHud(onHud)
  }, [])

  // Keyboard flight controls + shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const targetEl = e.target as Element | null
      const isEditable = Boolean(targetEl?.closest?.("input, textarea, select, [contenteditable]"))
      const isInteractiveButton = Boolean(targetEl?.closest?.("button, a, [role='button']"))

      if (e.key === "Escape") {
        e.preventDefault()
        if (prevDiscreteRef.current.lockedId) {
          galaxyBus.pilot.breakOrbit()
        } else {
          soundEngine.playUiTick()
          onExit()
        }
        return
      }

      if (
        !shouldInterceptFlightKey({
          key: e.key,
          code: e.code,
          isEditable,
          isInteractiveButton,
          hasLockCandidate: Boolean(prevDiscreteRef.current.candidateId),
          hasLockedOrbit: Boolean(prevDiscreteRef.current.lockedId),
        })
      ) {
        return
      }

      if (e.repeat) return

      const lower = e.key.toLowerCase()
      if (lower === "m") {
        soundEngine.toggleFromNav()
        return
      }
      if (lower === "c") {
        soundEngine.playUiTick()
        galaxyBus.pilot.resumeCruise()
        return
      }
      if (lower === "f" || e.key === "Enter") {
        const cid = prevDiscreteRef.current.candidateId
        if (cid && !prevDiscreteRef.current.lockedId) {
          e.preventDefault()
          galaxyBus.pilot.lockOrbit(cid)
        }
        return
      }

      const byKey = getLandmarkByHotkey(e.key)
      if (byKey) {
        e.preventDefault()
        galaxyBus.pilot.warpTo(byKey.id)
        return
      }

      if (
        e.code === "KeyW" ||
        e.code === "KeyA" ||
        e.code === "KeyS" ||
        e.code === "KeyD" ||
        e.code === "KeyQ" ||
        e.code === "KeyE" ||
        e.code === "ArrowUp" ||
        e.code === "ArrowDown" ||
        e.code === "ArrowLeft" ||
        e.code === "ArrowRight" ||
        e.code === "ShiftLeft" ||
        e.code === "ShiftRight" ||
        e.code === "Space"
      ) {
        e.preventDefault()
        if (e.code === "ShiftLeft" || e.code === "ShiftRight" || e.code === "Space") {
          soundEngine.playPilotBoostIgnite()
        }
        keysRef.current.add(e.code)
        syncControlInput()
      }
    }

    const onKeyUp = (e: KeyboardEvent) => {
      if (keysRef.current.delete(e.code)) syncControlInput()
    }

    const clearAll = () => {
      keysRef.current.clear()
      dragRef.current.active = false
      dragRef.current.sx = 0
      dragRef.current.sy = 0
      stickRef.current.active = false
      stickRef.current.sx = 0
      stickRef.current.sy = 0
      if (stickKnobRef.current) stickKnobRef.current.style.transform = "translate3d(0, 0, 0)"
      uiBoostRef.current = false
      syncControlInput()
    }

    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("keyup", onKeyUp)
    window.addEventListener("blur", clearAll)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("keyup", onKeyUp)
      window.removeEventListener("blur", clearAll)
      clearAll()
    }
  }, [onExit])

  // Open-space passive head-look & primary-button click-drag flight stick
  const onSurfacePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const onInteractive = Boolean((e.target as Element | null)?.closest?.("button, a, [data-hud-interactive]"))
    if (!canBeginCanvasDrag({ pointerType: e.pointerType, button: e.button, onInteractive })) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      lastX: e.clientX,
      lastY: e.clientY,
      sx: 0,
      sy: 0,
    }
    syncControlInput()
  }

  const onSurfacePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") return
    const lookX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2
    const lookY = -(e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2
    galaxyBus.pilot.setInput({ lookX, lookY })

    if (dragRef.current.active && dragRef.current.pointerId === e.pointerId) {
      const dx = (e.clientX - dragRef.current.lastX) / 140
      const dy = -(e.clientY - dragRef.current.lastY) / 140
      dragRef.current.sx = Math.max(-1, Math.min(1, dx))
      dragRef.current.sy = Math.max(-1, Math.min(1, dy))
      syncControlInput()
    }
  }

  const onSurfacePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.active && dragRef.current.pointerId === e.pointerId) {
      dragRef.current.active = false
      dragRef.current.sx = 0
      dragRef.current.sy = 0
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
      syncControlInput()
    }
  }

  // Mobile virtual thumbstick handlers
  const onStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation()
    const rect = e.currentTarget.getBoundingClientRect()
    e.currentTarget.setPointerCapture(e.pointerId)
    stickRef.current = {
      active: true,
      pointerId: e.pointerId,
      cx: rect.left + rect.width / 2,
      cy: rect.top + rect.height / 2,
      sx: 0,
      sy: 0,
    }
    syncControlInput()
  }

  const onStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!stickRef.current.active || stickRef.current.pointerId !== e.pointerId) return
    e.stopPropagation()
    const maxR = 36
    const dx = e.clientX - stickRef.current.cx
    const dy = e.clientY - stickRef.current.cy
    const len = Math.hypot(dx, dy)
    const clampedLen = Math.min(maxR, len)
    const ang = Math.atan2(dy, dx)
    const ox = Math.cos(ang) * clampedLen
    const oy = Math.sin(ang) * clampedLen
    stickRef.current.sx = ox / maxR
    stickRef.current.sy = -oy / maxR
    if (stickKnobRef.current) {
      stickKnobRef.current.style.transform = `translate3d(${ox.toFixed(1)}px, ${oy.toFixed(1)}px, 0)`
    }
    syncControlInput()
  }

  const onStickUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!stickRef.current.active || stickRef.current.pointerId !== e.pointerId) return
    e.stopPropagation()
    stickRef.current.active = false
    stickRef.current.sx = 0
    stickRef.current.sy = 0
    if (stickKnobRef.current) stickKnobRef.current.style.transform = "translate3d(0, 0, 0)"
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    syncControlInput()
  }

  const setBoostHeld = (held: boolean) => {
    if (held && !uiBoostRef.current) soundEngine.playPilotBoostIgnite()
    uiBoostRef.current = held
    syncControlInput()
  }

  const lockedLandmark = lockedId ? getLandmarkById(lockedId) ?? null : null

  return (
    <motion.div
      role="region"
      aria-label="Cinematic Space Flight Cockpit"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      onPointerDown={onSurfacePointerDown}
      onPointerMove={onSurfacePointerMove}
      onPointerUp={onSurfacePointerUp}
      onPointerCancel={onSurfacePointerUp}
      className="fixed inset-0 z-50 cursor-crosshair select-none overflow-hidden touch-none"
    >
      {/* Gravitational tidal vignette near the Black Hole */}
      <div
        ref={bhVignetteRef}
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-150"
        style={{
          background:
            "radial-gradient(circle at 50% 50%, transparent 42%, rgba(124, 58, 237, 0.32) 78%, rgba(3, 4, 9, 0.85) 100%)",
        }}
      />

      {/* Hyperspace / Afterburner radial edge speedlines */}
      <div
        ref={warpLinesRef}
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-0"
        style={{
          background:
            "radial-gradient(ellipse 68% 62% at 50% 50%, transparent 58%, rgba(103, 232, 249, 0.14) 84%, rgba(167, 139, 250, 0.24) 100%)",
        }}
      />

      {/* Inertial Diegetic Cockpit Canopy & Center Reticle (moves with G-force lag) */}
      <div ref={canopyRef} aria-hidden className="pointer-events-none absolute inset-0 will-change-transform">
        {/* Subtle curved aerospace canopy hairlines */}
        <svg className="h-full w-full opacity-35" viewBox="0 0 1440 900" preserveAspectRatio="none" fill="none">
          <path d="M0 120 Q160 72 340 42" stroke="url(#canopyGrad)" strokeWidth="1.2" />
          <path d="M1440 120 Q1280 72 1100 42" stroke="url(#canopyGrad)" strokeWidth="1.2" />
          <path d="M0 780 Q180 835 380 865" stroke="url(#canopyGrad)" strokeWidth="1.2" />
          <path d="M1440 780 Q1260 835 1060 865" stroke="url(#canopyGrad)" strokeWidth="1.2" />
          <defs>
            <linearGradient id="canopyGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#67e8f9" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#a78bfa" stopOpacity="0.08" />
            </linearGradient>
          </defs>
        </svg>

        {/* Minimalist Center Boresight + Roll-Rotating Horizon Arc */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
          <svg width="144" height="144" viewBox="0 0 144 144" fill="none">
            <g ref={reticleRollRef} style={{ transformOrigin: "72px 72px" }}>
              <path d="M24 72a48 48 0 0 1 11-31" stroke="#67e8f9" strokeOpacity="0.32" strokeWidth="1.2" strokeLinecap="round" />
              <path d="M120 72a48 48 0 0 0-11-31" stroke="#67e8f9" strokeOpacity="0.32" strokeWidth="1.2" strokeLinecap="round" />
              <path d="M24 72a48 48 0 0 0 11 31" stroke="#a78bfa" strokeOpacity="0.24" strokeWidth="1.2" strokeLinecap="round" />
              <path d="M120 72a48 48 0 0 1-11 31" stroke="#a78bfa" strokeOpacity="0.24" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="16" y1="72" x2="28" y2="72" stroke="#67e8f9" strokeOpacity="0.55" strokeWidth="1.2" />
              <line x1="116" y1="72" x2="128" y2="72" stroke="#67e8f9" strokeOpacity="0.55" strokeWidth="1.2" />
            </g>
            <circle cx="72" cy="72" r="2.2" fill="#67e8f9" fillOpacity="0.85" />
            <circle cx="72" cy="72" r="10" stroke="#e2e8f0" strokeOpacity="0.22" strokeWidth="1" />
          </svg>
        </div>
      </div>

      {/* 3D World-Projected Target Brackets (direct RAF transform, 0 rerenders) */}
      <div className="pointer-events-none absolute inset-0">
        {STAR_LANDMARKS.map((lm, i) => {
          const isCandidate = candidateId === lm.id && lockedId !== lm.id
          return (
            <button
              key={lm.id}
              ref={(el) => {
                markerRefs.current[i] = el
              }}
              type="button"
              data-hud-interactive
              onClick={() => {
                if (isCandidate) galaxyBus.pilot.lockOrbit(lm.id)
                else galaxyBus.pilot.warpTo(lm.id)
              }}
              style={{ opacity: 0, visibility: "hidden", willChange: "transform, opacity" }}
              tabIndex={-1}
              aria-hidden="true"
              className="group absolute top-0 left-0 flex flex-col items-center gap-1 focus:outline-none"
            >
              <span
                className={`relative grid place-items-center transition-all duration-200 ${
                  isCandidate ? "size-11 rounded-lg border bg-void/70" : "size-5"
                }`}
                style={{
                  borderColor: isCandidate ? lm.accent : "transparent",
                  boxShadow: isCandidate ? `0 0 18px ${lm.accent}44` : "none",
                }}
              >
                <span
                  className="block size-2 rotate-45 border"
                  style={{
                    borderColor: lm.accent,
                    backgroundColor: isCandidate ? lm.accent : "transparent",
                  }}
                />
              </span>
              <span className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/15 bg-void/86 px-2.5 py-0.5 font-mono text-[10px] tracking-[0.14em] text-ink uppercase">
                <span style={{ color: lm.accent }}>[{lm.hotkey}]</span>
                <span>{lm.label}</span>
                <span
                  ref={(el) => {
                    markerDistRefs.current[i] = el
                  }}
                  className="text-dim"
                >
                  0.0 AU
                </span>
              </span>
              {isCandidate && (
                <span
                  className="rounded-full border px-2.5 py-0.5 font-mono text-[9px] tracking-[0.18em] text-ink uppercase"
                  style={{
                    borderColor: `${lm.accent}88`,
                    background: `linear-gradient(${lm.accent}28, ${lm.accent}28), rgb(3 4 9 / 0.86)`,
                  }}
                >
                  [F] Orbit &amp; Scan
                </span>
              )}
            </button>
          )
        })}

        {/* Off-screen nearest landmark directional chevron */}
        <div
          ref={chevronRef}
          aria-hidden
          className="pointer-events-none absolute top-0 left-0 opacity-0"
          style={{ willChange: "transform, opacity" }}
        >
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
            <path d="M9 2L15 13L9 10.5L3 13L9 2Z" fill="currentColor" fillOpacity="0.85" />
          </svg>
        </div>
      </div>

      {/* Top Aerospace Telemetry Bar */}
      <header
        data-hud-interactive
        className="pointer-events-auto fixed inset-x-0 top-0 z-50 flex items-center justify-between gap-2 px-3 py-3 sm:px-6 sm:py-4"
      >
        <div className="flex items-center gap-2">
          <div className="flex h-10 items-center gap-2 rounded-full border border-white/18 bg-void/68 px-3 font-mono text-[11px] tracking-[0.14em] text-ink backdrop-blur-md sm:px-3.5">
            <span className="hidden text-[9px] text-dim uppercase sm:inline">VEL</span>
            <span ref={speedTextRef} className="tabular-nums text-cyan">
              0.22c
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiTick()
              if (subMode !== "cruise") galaxyBus.pilot.resumeCruise()
            }}
            title={subMode === "cruise" ? "Scenic Autopilot active — drag or press WASD to take control" : "Click or press C to resume Autopilot Cruise"}
            className={`flex h-10 items-center gap-1.5 rounded-full border px-3 font-mono text-[10px] tracking-[0.14em] uppercase backdrop-blur-md transition-colors sm:gap-2 sm:px-3.5 sm:tracking-[0.16em] ${
              subMode === "cruise"
                ? "border-cyan/50 bg-cyan/12 text-ink"
                : subMode === "warp"
                  ? "border-violet/60 bg-violet/20 text-ink"
                  : "border-white/18 bg-void/68 text-dim hover:border-cyan/45 hover:text-ink"
            }`}
          >
            <span
              className={`size-1.5 rounded-full ${
                subMode === "cruise" ? "bg-cyan" : subMode === "warp" ? "bg-violet" : "bg-signal"
              }`}
            />
            <span className="sm:hidden">{subMode === "cruise" ? "Auto" : subMode === "warp" ? "Warp" : "Auto"}</span>
            <span className="hidden sm:inline">{SUBMODE_LABEL[subMode]}</span>
          </button>
        </div>

        {/* Live Sliding Heading Compass Tape */}
        <div
          aria-hidden
          className="relative hidden h-9 w-[240px] overflow-hidden rounded-full border border-white/15 bg-void/62 backdrop-blur-md md:block"
          style={{
            maskImage: "linear-gradient(to right, transparent, black 20%, black 80%, transparent)",
            WebkitMaskImage: "linear-gradient(to right, transparent, black 20%, black 80%, transparent)",
          }}
        >
          <div className="absolute top-0 left-1/2 z-10 h-2 w-0.5 -translate-x-1/2 bg-cyan" />
          <div
            ref={compassTrackRef}
            className="absolute top-0 left-1/2 flex h-full items-center will-change-transform"
          >
            {[0, 1, 2].map((tile) =>
              COMPASS_MARKS.map((m) => {
                const x = (tile * 360 + m.deg) * PIXELS_PER_DEG
                const cardinal = m.label.length === 1
                return (
                  <span
                    key={`${tile}-${m.deg}`}
                    style={{ left: `${x}px` }}
                    className={`absolute -translate-x-1/2 font-mono text-[10px] tracking-[0.12em] ${
                      cardinal ? "font-bold text-ink" : "text-dim/75"
                    }`}
                  >
                    {m.label}
                  </span>
                )
              }),
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleAudio}
            aria-label={audioOn ? "Mute audio" : "Enable audio"}
            aria-pressed={audioOn}
            className={`flex h-10 items-center gap-1.5 rounded-full border px-3 font-mono text-[10px] tracking-[0.16em] uppercase backdrop-blur-md transition-colors ${
              audioOn
                ? "border-cyan/45 bg-cyan/12 text-ink"
                : "border-white/18 bg-void/68 text-dim hover:border-white/35 hover:text-ink"
            }`}
          >
            <span>{audioOn ? "Audio" : "Muted"}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.playUiTick()
              onExit()
            }}
            className="flex h-10 items-center gap-2 rounded-full border border-white/25 bg-void/78 px-4 font-mono text-[10px] font-semibold tracking-[0.16em] text-ink uppercase backdrop-blur-md transition-colors hover:border-cyan/70 hover:bg-cyan/15"
          >
            <span>Exit Flight</span>
            <span className="hidden text-dim sm:inline">[ESC]</span>
          </button>
        </div>
      </header>

      {/* Sector Perimeter Auto-Return Alert */}
      <AnimatePresence>
        {perimeterWarn && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="pointer-events-none fixed top-16 left-1/2 z-50 -translate-x-1/2 rounded-full border border-amber-400/50 bg-void/80 px-4 py-1.5 font-mono text-[10px] tracking-[0.18em] text-amber-300 uppercase backdrop-blur-md"
          >
            Sector Perimeter — Auto-Return Engaged
          </motion.div>
        )}
      </AnimatePresence>

      {/* Orbital Lock Frosted Glass Telemetry Card */}
      <AnimatePresence>
        {lockedLandmark && (
          <FlightInspectCard
            landmark={lockedLandmark}
            onBreakOrbit={() => galaxyBus.pilot.breakOrbit()}
            onWarpNext={(id) => galaxyBus.pilot.warpTo(id)}
            onJumpSection={onJumpSection}
            onEnterSingularity={() => galaxyBus.pilot.triggerPlunge()}
          />
        )}
      </AnimatePresence>

      {/* Desktop Bottom Cockpit Console: Boost Capacitor + Waypoint Strip + Control Hint */}
      <div
        data-hud-interactive
        className="pointer-events-none fixed inset-x-0 bottom-0 z-50 hidden flex-col gap-2 px-6 pb-4 md:flex"
      >
        <div
          className={`self-center font-mono text-[10px] tracking-[0.16em] text-dim/85 uppercase transition-opacity duration-700 ${
            hasPiloted ? "opacity-35 hover:opacity-90" : "opacity-85"
          }`}
        >
          Drag / Arrows Steer · WASD Thrust · Q/E Roll · Shift Boost · C Auto · F Orbit
        </div>

        <div className="pointer-events-auto flex items-center justify-between gap-3">
          {/* Boost Capacitor */}
          <button
            type="button"
            onPointerDown={() => setBoostHeld(true)}
            onPointerUp={() => setBoostHeld(false)}
            onPointerLeave={() => setBoostHeld(false)}
            className="flex h-11 min-w-[172px] items-center gap-3 rounded-full border border-white/18 bg-void/72 px-4 backdrop-blur-md transition-colors hover:border-cyan/55"
          >
            <span className="font-mono text-[10px] tracking-[0.16em] text-cyan uppercase">Boost</span>
            <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-white/12">
              <span
                ref={boostBarRef}
                className="absolute inset-0 origin-left rounded-full bg-gradient-to-r from-cyan to-violet"
              />
            </span>
            <span ref={boostLabelRef} className="min-w-11 shrink-0 text-right font-mono text-[10px] tabular-nums text-dim">
              100%
            </span>
          </button>

          {/* Clickable 10-Landmark Quantum Warp Waypoint Strip */}
          <nav
            aria-label="Star system waypoints"
            className="flex max-w-[calc(100vw-240px)] items-center gap-1 overflow-x-auto rounded-full border border-white/16 bg-void/72 p-1 backdrop-blur-md"
          >
            {STAR_LANDMARKS.map((lm) => {
              const active = lockedId === lm.id
              return (
                <button
                  key={lm.id}
                  type="button"
                  onClick={() => galaxyBus.pilot.warpTo(lm.id)}
                  className={`flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 font-mono text-[10px] tracking-[0.12em] uppercase transition-colors ${
                    active ? "bg-white/14 text-ink" : "text-dim hover:bg-white/8 hover:text-ink"
                  }`}
                >
                  <span style={{ color: lm.accent }}>{lm.hotkey}</span>
                  <span>{lm.label}</span>
                </button>
              )
            })}
          </nav>
        </div>
      </div>

      {/* Mobile Touch Flight Controls (< 768px; tucks away cleanly while Orbital Inspect Drawer is open) */}
      {!lockedLandmark && (
      <div data-hud-interactive className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex items-end justify-between p-4 md:hidden">
        {/* Virtual Flight Thumbstick */}
        <div
          role="slider"
          aria-label="Virtual flight thumbstick"
          aria-valuenow={0}
          onPointerDown={onStickDown}
          onPointerMove={onStickMove}
          onPointerUp={onStickUp}
          onPointerCancel={onStickUp}
          className="pointer-events-auto relative grid size-24 place-items-center rounded-full border border-white/22 bg-void/65 backdrop-blur-md"
        >
          <div className="size-10 rounded-full border border-white/15" />
          <div
            ref={stickKnobRef}
            className="absolute size-9 rounded-full border border-cyan/70 bg-cyan/25 shadow-[0_0_14px_rgba(103,232,249,0.4)]"
          />
        </div>

        {/* Center Compact Waypoints Trigger */}
        <div className="pointer-events-auto relative flex flex-col items-center gap-2">
          <AnimatePresence>
            {mobileMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 12 }}
                className="panel mb-1 grid w-[220px] grid-cols-2 gap-1.5 rounded-2xl p-2.5"
              >
                {STAR_LANDMARKS.map((lm) => (
                  <button
                    key={lm.id}
                    type="button"
                    onClick={() => {
                      galaxyBus.pilot.warpTo(lm.id)
                      setMobileMenuOpen(false)
                    }}
                    className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-void/70 px-2.5 py-2 text-left font-mono text-[10px] tracking-[0.1em] text-ink uppercase"
                  >
                    <span style={{ color: lm.accent }}>{lm.hotkey}</span>
                    <span className="truncate">{lm.label}</span>
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((o) => !o)}
            className="h-10 rounded-full border border-white/22 bg-void/75 px-4 font-mono text-[10px] tracking-[0.16em] text-ink uppercase backdrop-blur-md"
          >
            {mobileMenuOpen ? "Close Map" : "Waypoints"}
          </button>
        </div>

        {/* Right Boost + Orbit Touch Pads */}
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          {candidateId && !lockedId && (
            <button
              type="button"
              onClick={() => galaxyBus.pilot.lockOrbit(candidateId)}
              className="h-10 rounded-full border border-cyan/60 bg-cyan/20 px-4 font-mono text-[10px] tracking-[0.14em] text-ink uppercase backdrop-blur-md"
            >
              Orbit
            </button>
          )}
          <button
            type="button"
            onPointerDown={() => setBoostHeld(true)}
            onPointerUp={() => setBoostHeld(false)}
            onPointerCancel={() => setBoostHeld(false)}
            className="flex size-16 flex-col items-center justify-center gap-1 rounded-full border border-violet/60 bg-violet/22 px-2 font-mono text-[10px] font-semibold tracking-[0.14em] text-ink uppercase backdrop-blur-md active:scale-95"
          >
            <span>Boost</span>
            <span className="relative h-1 w-9 overflow-hidden rounded-full bg-white/18">
              <span
                ref={mobileBoostBarRef}
                className="absolute inset-0 origin-left rounded-full bg-gradient-to-r from-cyan to-violet"
              />
            </span>
          </button>
        </div>
      </div>
      )}
    </motion.div>
  )
}
