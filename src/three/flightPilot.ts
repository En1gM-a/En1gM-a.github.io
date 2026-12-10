import * as THREE from "three"
import type { CruiseFocusConfig, CruiseFocusStop, LandmarkKind, StarLandmark } from "./starSystemLayout"

export type PilotSubMode = "cruise" | "manual" | "warp" | "orbit"

export type PilotControlInput = {
  /** Forward (+1) / reverse (-1) thrust */
  throttle: number
  /** Right (+1) / left (-1) lateral strafe */
  strafe: number
  /** Clockwise (+1) / counter-clockwise (-1) manual roll */
  roll: number
  /** Active pitch/yaw stick input (-1..1) from drag, arrow keys, or touch thumbstick */
  steerX: number
  steerY: number
  /** Passive cursor offset (-1..1) used only for subtle cockpit head-look peek */
  lookX: number
  lookY: number
  /** Hyperspace Boost (Shift / Space / mobile Boost button) */
  boost: boolean
  /** True while actively dragging canvas, holding arrow keys, or using mobile thumbstick */
  activeSteering: boolean
}

export type ProjectedLandmark = {
  id: string
  hotkey: string
  label: string
  subtitle: string
  kind: LandmarkKind
  accent: string
  /** Screen X in [0..1] (may exceed range when off-screen) */
  x: number
  /** Screen Y in [0..1] (0 = top, 1 = bottom) */
  y: number
  inFront: boolean
  visible: boolean
  dist: number
  lockable: boolean
}

export type PilotHudSnapshot = {
  subMode: PilotSubMode
  speedNorm: number
  speedUnits: number
  speedDisplay: string
  boostEnergy: number
  boosting: boolean
  warping: boolean
  headingDeg: number
  pitchDeg: number
  rollDeg: number
  hudShiftX: number
  hudShiftY: number
  perimeterWarning: boolean
  nearestLandmarkId: string | null
  nearestPlanetIndex: number
  nearestPlanetProx: number
  nearestPlanetPan: number
  lockCandidateId: string | null
  lockedLandmarkId: string | null
  blackHolePull: number
  blackHoleCaptured: boolean
  landmarks: ProjectedLandmark[]
}

export type FlightPilot = {
  enter: (camera: THREE.PerspectiveCamera) => void
  setInput: (partial: Partial<PilotControlInput>) => void
  warpTo: (landmarkId: string) => boolean
  lockOrbit: (landmarkId?: string) => boolean
  breakOrbit: () => void
  resumeCruise: () => void
  update: (camera: THREE.PerspectiveCamera, dt: number, aspect: number) => PilotHudSnapshot
  getSubMode: () => PilotSubMode
}

const SECTOR_RADIUS = 78
const MAX_PITCH = (72 * Math.PI) / 180
const MAX_ASSIST_BANK = (26 * Math.PI) / 180
const MAX_MANUAL_ROLL = (68 * Math.PI) / 180
const BASE_CRUISE_SPEED = 1.6
const MAX_NORMAL_SPEED = 12.0
const MAX_BOOST_SPEED = 28.0
const MAX_REVERSE_SPEED = 4.0
const BOOST_DRAIN_RATE = 1 / 3.2
const BOOST_RECHARGE_RATE = 1 / 4.5
const BOOST_COOLDOWN = 0.6
const PLANET_AUDIO_RANGE = 24.0
const WORLD_UP = new THREE.Vector3(0, 1, 0)

function finite(v: number | undefined, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

function smoothstep(a: number, b: number, x: number): number {
  if (Math.abs(b - a) < 1e-6) return x >= b ? 1 : 0
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a))
}

/**
 * Pure, zero-allocation 6-DOF assisted spacecraft controller + Autopilot Cruise + Quantum Warp + Orbital Lock.
 * Keeps no DOM or WebGL references so every physics invariant is directly unit-testable.
 */
export function createFlightPilot(
  landmarks: readonly StarLandmark[],
  cruiseWaypoints: readonly [number, number, number][],
  { mobile, tourStops }: { mobile: boolean; tourStops?: readonly CruiseFocusStop[] },
): FlightPilot {
  const cruisePts = cruiseWaypoints.map((p) => new THREE.Vector3(p[0], p[1], p[2]))
  const cruiseCurve = new THREE.CatmullRomCurve3(cruisePts, true, "centripetal")
  const cruiseLength = Math.max(1, cruiseCurve.getLength())
  const landmarkVecs = landmarks.map((l) => new THREE.Vector3(l.pos[0], l.pos[1], l.pos[2]))
  const stopMap = tourStops ? new Map<string, CruiseFocusStop>(tourStops.map((s) => [s.landmarkId, s])) : null
  const landmarkStops: readonly CruiseFocusConfig[] = landmarks.map(
    (lm) =>
      stopMap?.get(lm.id) ??
      lm.cruiseFocus ?? {
        focusRange: lm.kind === "blackhole" ? 28.0 : lm.kind === "core" ? 24.0 : lm.orbitRadius * 2.15,
        slowRange: lm.kind === "blackhole" ? 24.0 : lm.kind === "core" ? 20.0 : lm.orbitRadius * 1.55,
        gazeStrength: lm.kind === "blackhole" ? 0.95 : lm.kind === "core" ? 0.84 : 0.94,
      },
  )
  const bhIndex = landmarks.findIndex((l) => l.kind === "blackhole")

  const input: PilotControlInput = {
    throttle: 0,
    strafe: 0,
    roll: 0,
    steerX: 0,
    steerY: 0,
    lookX: 0,
    lookY: 0,
    boost: false,
    activeSteering: false,
  }

  let subMode: PilotSubMode = "cruise"
  let cruiseU = 0
  let cruiseBlend = 0
  let cruiseBlendDuration = 1.25
  let cruiseEntryClearedBh = true
  let cruiseSpeed = 6.5
  let cruiseBank = 0
  let yaw = 0
  let pitch = 0
  let roll = 0
  let yawRate = 0
  let pitchRate = 0
  let smoothLookX = 0
  let smoothLookY = 0
  let boostEnergy = 1
  let boostCooldown = 0
  let boostExhausted = false
  let fov = mobile ? 70 : 55
  let hudShiftX = 0
  let hudShiftY = 0
  let time = 0

  // Warp state
  let warpTargetIdx = -1
  let warpT = 0
  let warpDuration = 1.6
  const warpStartPos = new THREE.Vector3()
  const warpCtrlPos = new THREE.Vector3()
  const warpEndPos = new THREE.Vector3()
  const warpStartQuat = new THREE.Quaternion()

  // Orbit state
  let orbitIdx = -1
  let orbitAngle = 0
  let orbitBlend = 0
  const orbitEntryPos = new THREE.Vector3()

  // Core ship state
  const pos = new THREE.Vector3(1.1, 4.4, 17.6)
  const vel = new THREE.Vector3()
  const cruiseEntryPos = new THREE.Vector3()
  const cruiseEntryCtrl = new THREE.Vector3()

  // Scratch math objects (pre-allocated once for zero GC churn per frame)
  const fwd = new THREE.Vector3()
  const right = new THREE.Vector3()
  const up = new THREE.Vector3()
  const desiredVel = new THREE.Vector3()
  const tmpA = new THREE.Vector3()
  const tmpB = new THREE.Vector3()
  const tmpC = new THREE.Vector3()
  const cruiseTangent = new THREE.Vector3()
  const cruiseTangentAhead = new THREE.Vector3()
  const cruiseTanPrev = new THREE.Vector3()
  const cruiseTanNext = new THREE.Vector3()
  const cruiseGazeDir = new THREE.Vector3()
  const cruiseLookTarget = new THREE.Vector3()
  const projVec = new THREE.Vector3()
  const euler = new THREE.Euler(0, 0, 0, "YXZ")
  const quat = new THREE.Quaternion()
  const targetQuat = new THREE.Quaternion()
  const peekQuat = new THREE.Quaternion()
  const lookMat = new THREE.Matrix4()

  // Reusable projected landmarks array (mutated in place every frame)
  const projected: ProjectedLandmark[] = landmarks.map((l) => ({
    id: l.id,
    hotkey: l.hotkey,
    label: l.label,
    subtitle: l.subtitle,
    kind: l.kind,
    accent: l.accent,
    x: 0.5,
    y: 0.5,
    inFront: false,
    visible: false,
    dist: 0,
    lockable: false,
  }))

  const snapshot: PilotHudSnapshot = {
    subMode: "cruise",
    speedNorm: 0,
    speedUnits: 0,
    speedDisplay: "0.00c",
    boostEnergy: 1,
    boosting: false,
    warping: false,
    headingDeg: 0,
    pitchDeg: 0,
    rollDeg: 0,
    hudShiftX: 0,
    hudShiftY: 0,
    perimeterWarning: false,
    nearestLandmarkId: null,
    nearestPlanetIndex: -1,
    nearestPlanetProx: 0,
    nearestPlanetPan: 0,
    lockCandidateId: null,
    lockedLandmarkId: null,
    blackHolePull: 0,
    blackHoleCaptured: false,
    landmarks: projected,
  }

  const syncAnglesFromQuat = (q: THREE.Quaternion) => {
    fwd.set(0, 0, -1).applyQuaternion(q).normalize()
    yaw = Math.atan2(-fwd.x, -fwd.z)
    pitch = clamp(Math.asin(clamp(fwd.y, -0.98, 0.98)), -MAX_PITCH, MAX_PITCH)
    euler.setFromQuaternion(q, "YXZ")
    roll = clamp(euler.z, -MAX_MANUAL_ROLL, MAX_MANUAL_ROLL)
  }

  const findNearestCruiseU = (p: THREE.Vector3): number => {
    let bestU = 0
    let bestD = Infinity
    const samples = 120
    for (let i = 0; i < samples; i++) {
      const u = i / samples
      cruiseCurve.getPointAt(u, tmpA)
      const d = p.distanceToSquared(tmpA)
      if (d < bestD) {
        bestD = d
        bestU = u
      }
    }
    return bestU
  }

  // Zero-allocation unit tangent along closed Catmull-Rom spline (avoids Three.js Curve.getTangentAt allocations)
  const sampleCruiseTangent = (u: number, out: THREE.Vector3): THREE.Vector3 => {
    const eps = 0.002
    cruiseCurve.getPointAt((u - eps + 1) % 1, cruiseTanPrev)
    cruiseCurve.getPointAt((u + eps) % 1, cruiseTanNext)
    out.subVectors(cruiseTanNext, cruiseTanPrev)
    if (out.lengthSq() > 1e-8) out.normalize()
    else out.set(0, 0, -1)
    return out
  }

  // Builds a safe deflected quadratic Bezier midpoint so enter() / resumeCruise() never cuts through a planet or Black Hole
  const prepareCruiseEntry = (entryPos: THREE.Vector3, targetU: number) => {
    cruiseEntryPos.copy(entryPos)
    if (bhIndex >= 0) {
      const safeBhR = (landmarks[bhIndex].tidalRadius ?? 16) + 0.8
      cruiseEntryClearedBh = entryPos.distanceTo(landmarkVecs[bhIndex]) >= safeBhR
    } else {
      cruiseEntryClearedBh = false
    }

    cruiseCurve.getPointAt(targetU, tmpA)
    const chordDist = entryPos.distanceTo(tmpA)
    cruiseBlendDuration = 1.15 + clamp(chordDist / 38, 0, 1.35)
    cruiseEntryCtrl.addVectors(entryPos, tmpA).multiplyScalar(0.5)

    // Deflect control point around any landmark whose safety envelope intersects the straight chord
    tmpB.subVectors(tmpA, entryPos)
    const segLenSq = tmpB.lengthSq()
    if (segLenSq > 1e-4) {
      for (let i = 0; i < landmarks.length; i++) {
        const lm = landmarks[i]
        const lPos = landmarkVecs[i]
        const safeR =
          lm.kind === "blackhole"
            ? (lm.tidalRadius ?? 16) + 2.5
            : lm.kind === "core"
              ? 11.5
              : lm.radius * 2.5
        tmpC.subVectors(lPos, entryPos)
        const t = clamp(tmpC.dot(tmpB) / segLenSq, 0, 1)
        cruiseLookTarget.copy(entryPos).addScaledVector(tmpB, t)
        const dist = cruiseLookTarget.distanceTo(lPos)
        if (dist < safeR) {
          cruiseGazeDir.subVectors(cruiseLookTarget, lPos)
          if (cruiseGazeDir.lengthSq() < 1e-4) {
            // Chord passes right through landmark center: deflect perpendicular to chord + gently upward
            cruiseGazeDir.crossVectors(tmpB, WORLD_UP)
            if (cruiseGazeDir.lengthSq() < 1e-4) cruiseGazeDir.set(1, 0, 0)
          }
          cruiseGazeDir.normalize()
          // Quadratic Bezier midpoint sits halfway to ctrl -> push ctrl by 2.2x deficit + margin, matching vertical sign
          const push = (safeR - dist) * 2.2 + 4.5
          cruiseEntryCtrl.addScaledVector(cruiseGazeDir, push)
          cruiseEntryCtrl.y += (cruiseGazeDir.y >= 0 ? 1 : -1) * (lm.kind === "blackhole" ? 3.5 : 1.5)
        }
      }
    }
  }

  const computeOrbitStandoff = (idx: number, fromPos: THREE.Vector3, outPos: THREE.Vector3): number => {
    const lm = landmarks[idx]
    const center = landmarkVecs[idx]
    tmpA.subVectors(fromPos, center)
    tmpA.y = 0
    const horizLen = tmpA.length()
    const ang = horizLen > 0.2 ? Math.atan2(tmpA.z, tmpA.x) : 0.6
    outPos.set(
      center.x + Math.cos(ang) * lm.orbitRadius,
      center.y + lm.orbitElevation,
      center.z + Math.sin(ang) * lm.orbitRadius,
    )
    return ang
  }

  const hasManualTakeoverInput = (): boolean =>
    input.activeSteering ||
    Math.abs(input.throttle) > 0.05 ||
    Math.abs(input.strafe) > 0.05 ||
    Math.abs(input.roll) > 0.05 ||
    input.boost

  const enter = (camera: THREE.PerspectiveCamera) => {
    pos.copy(camera.position)
    vel.set(0, 0, 0)
    quat.copy(camera.quaternion)
    syncAnglesFromQuat(quat)
    yawRate = 0
    pitchRate = 0
    smoothLookX = 0
    smoothLookY = 0
    boostEnergy = 1
    boostCooldown = 0
    boostExhausted = false
    fov = camera.fov || (mobile ? 70 : 55)
    hudShiftX = 0
    hudShiftY = 0
    orbitIdx = -1
    warpTargetIdx = -1
    subMode = "cruise"
    cruiseU = findNearestCruiseU(pos)
    cruiseBlend = 0
    cruiseSpeed = 6.5
    cruiseBank = 0
    prepareCruiseEntry(pos, cruiseU)
    input.throttle = 0
    input.strafe = 0
    input.roll = 0
    input.steerX = 0
    input.steerY = 0
    input.boost = false
    input.activeSteering = false
  }

  const setInput = (partial: Partial<PilotControlInput>) => {
    if (partial.throttle !== undefined) input.throttle = clamp(finite(partial.throttle), -1, 1)
    if (partial.strafe !== undefined) input.strafe = clamp(finite(partial.strafe), -1, 1)
    if (partial.roll !== undefined) input.roll = clamp(finite(partial.roll), -1, 1)
    if (partial.steerX !== undefined) input.steerX = clamp(finite(partial.steerX), -1, 1)
    if (partial.steerY !== undefined) input.steerY = clamp(finite(partial.steerY), -1, 1)
    if (partial.lookX !== undefined) input.lookX = clamp(finite(partial.lookX), -1, 1)
    if (partial.lookY !== undefined) input.lookY = clamp(finite(partial.lookY), -1, 1)
    if (partial.boost !== undefined) input.boost = Boolean(partial.boost)
    if (partial.activeSteering !== undefined) input.activeSteering = Boolean(partial.activeSteering)
  }

  const warpTo = (landmarkId: string): boolean => {
    const idx = landmarks.findIndex((l) => l.id === landmarkId)
    if (idx < 0) return false
    warpTargetIdx = idx
    warpT = 0
    warpStartPos.copy(pos)
    warpStartQuat.copy(quat)
    orbitAngle = computeOrbitStandoff(idx, pos, warpEndPos)
    const dist = warpStartPos.distanceTo(warpEndPos)
    warpDuration = 1.25 + clamp(dist / 85, 0, 1) * 0.85

    // Slight elevated lateral arc so warp never slices awkwardly through the galactic core
    warpCtrlPos.addVectors(warpStartPos, warpEndPos).multiplyScalar(0.5)
    const midR = Math.hypot(warpCtrlPos.x, warpCtrlPos.z)
    if (midR < 16) {
      warpCtrlPos.y += 9.0
    } else {
      warpCtrlPos.y += 3.2
    }
    subMode = "warp"
    orbitIdx = -1
    return true
  }

  const lockOrbit = (landmarkId?: string): boolean => {
    const targetId = landmarkId ?? snapshot.lockCandidateId
    if (!targetId) return false
    const idx = landmarks.findIndex((l) => l.id === targetId)
    if (idx < 0) return false
    orbitIdx = idx
    orbitBlend = 0
    orbitEntryPos.copy(pos)
    orbitAngle = computeOrbitStandoff(idx, pos, tmpB)
    subMode = "orbit"
    vel.set(0, 0, 0)
    return true
  }

  const breakOrbit = () => {
    if (subMode === "orbit" || subMode === "warp") {
      syncAnglesFromQuat(quat)
      orbitIdx = -1
      warpTargetIdx = -1
      subMode = "manual"
    }
  }

  const resumeCruise = () => {
    orbitIdx = -1
    warpTargetIdx = -1
    yawRate = 0
    pitchRate = 0
    cruiseU = findNearestCruiseU(pos)
    cruiseBlend = 0
    cruiseSpeed = clamp(vel.length(), 4.5, 11.5)
    prepareCruiseEntry(pos, cruiseU)
    subMode = "cruise"
  }

  const update = (camera: THREE.PerspectiveCamera, rawDt: number, rawAspect: number): PilotHudSnapshot => {
    const dt = clamp(finite(rawDt, 0.016), 0, 0.05)
    const aspect = clamp(finite(rawAspect, 16 / 9), 0.35, 4)
    time += dt

    const baseFov = aspect < 1 ? 70 : 55
    const maxFovPush = mobile ? 10 : 16

    // Smooth passive head-look offset (gentle cockpit glance, never hijacks heading)
    smoothLookX += (input.lookX - smoothLookX) * Math.min(1, dt * 4.5)
    smoothLookY += (input.lookY - smoothLookY) * Math.min(1, dt * 4.5)

    // Sub-mode transitions driven by player input
    if (subMode === "cruise" && hasManualTakeoverInput()) {
      syncAnglesFromQuat(quat)
      yawRate = 0
      pitchRate = 0
      fwd.set(0, 0, -1).applyQuaternion(quat)
      vel.copy(fwd).multiplyScalar(clamp(cruiseSpeed, BASE_CRUISE_SPEED * 2.0, MAX_NORMAL_SPEED))
      subMode = "manual"
    } else if (subMode === "orbit" && (Math.abs(input.throttle) > 0.15 || Math.abs(input.strafe) > 0.15 || input.boost)) {
      syncAnglesFromQuat(quat)
      orbitIdx = -1
      subMode = "manual"
    }

    let boosting = false
    let warping = false
    let perimeterWarning = false
    let speedUnits = 0
    let targetFov = baseFov
    let tremor = 0
    let targetShiftX = 0
    let targetShiftY = 0
    let blackHolePull = 0
    let blackHoleCaptured = false

    if (subMode === "cruise") {
      // Oriented close-flyby Grand Tour: variable arc-length pacing + subject-locked gaze + curvature banking
      cruiseBlend = Math.min(1, cruiseBlend + dt / Math.max(0.4, cruiseBlendDuration))
      const b = smoothstep(0, 1, cruiseBlend)
      const invB = 1 - b
      // Damp spline advancement during initial re-entry blend so the Bezier endpoint stays anchored near entry
      const advanceScale = 0.25 + 0.75 * smoothstep(0.0, 0.55, cruiseBlend)
      cruiseU = (cruiseU + (cruiseSpeed * advanceScale * dt) / cruiseLength) % 1

      cruiseCurve.getPointAt(cruiseU, tmpA)
      sampleCruiseTangent(cruiseU, cruiseTangent)
      sampleCruiseTangent((cruiseU + 0.025) % 1, cruiseTangentAhead)
      cruiseCurve.getPointAt((cruiseU + 0.045) % 1, tmpB)

      // Smooth obstacle-clearing quadratic Bezier re-entry onto the Grand Tour spline
      pos
        .set(0, 0, 0)
        .addScaledVector(cruiseEntryPos, invB * invB)
        .addScaledVector(cruiseEntryCtrl, 2 * invB * b)
        .addScaledVector(tmpA, b * b)

      // Guarantee Black Hole tidal clearance throughout re-entry whenever cruise began outside the tidal sphere
      if (cruiseBlend < 1 && cruiseEntryClearedBh && bhIndex >= 0) {
        const bhPos = landmarkVecs[bhIndex]
        const safeBhR = (landmarks[bhIndex].tidalRadius ?? 16) + 0.8
        tmpC.subVectors(pos, bhPos)
        const dBh = tmpC.length()
        if (dBh < safeBhR) {
          if (dBh > 1e-4) tmpC.divideScalar(dBh)
          else tmpC.set(0, 1, 0)
          pos.copy(bhPos).addScaledVector(tmpC, safeBhR)
        }
      }

      // Smooth weighted multi-landmark gaze blend (single source of truth via CRUISE_TOUR_STOPS) + flyby pacing
      let totalFocusWeight = 0
      let maxFocusWeight = 0
      let slowProximity = 0
      cruiseLookTarget.set(0, 0, 0)
      for (let i = 0; i < landmarks.length; i++) {
        const lm = landmarks[i]
        const stop = landmarkStops[i]
        const lPos = landmarkVecs[i]
        const d = pos.distanceTo(lPos)
        const closePeak = lm.kind === "blackhole" ? 19.2 : lm.kind === "core" ? 15.8 : lm.orbitRadius * 1.1

        if (d < stop.slowRange) {
          const sp = 1 - smoothstep(closePeak, stop.slowRange, d)
          if (sp > slowProximity) slowProximity = sp
        }
        if (d < stop.focusRange) {
          tmpC.subVectors(lPos, pos)
          if (tmpC.lengthSq() > 1e-4) {
            tmpC.normalize()
            const along = tmpC.dot(cruiseTangent)
            // Keep full gaze lock all the way through dead abeam (along == 0), releasing gently once aft
            const dirFactor = smoothstep(-0.62, -0.05, along)
            const proxFactor = 1 - smoothstep(closePeak, stop.focusRange, d)
            const w = proxFactor * dirFactor * stop.gazeStrength
            if (w > 0.001) {
              const w2 = w * w
              cruiseLookTarget.addScaledVector(tmpC, w2)
              totalFocusWeight += w2
              if (w > maxFocusWeight) maxFocusWeight = w
            }
          }
        }
      }

      // Variable cinematic pacing: brisk deep-space transit (11.5 u/s) -> slow intimate flyby linger (3.6 u/s)
      const targetSpeed = 11.5 - slowProximity * 7.9
      cruiseSpeed += (targetSpeed - cruiseSpeed) * (1 - Math.exp(-dt * 2.8))

      // Blend open-space tangent look-ahead smoothly toward weighted landmark gaze (hero center-third framing)
      cruiseGazeDir.subVectors(tmpB, pos)
      if (cruiseGazeDir.lengthSq() > 1e-4) cruiseGazeDir.normalize()
      else cruiseGazeDir.copy(cruiseTangent)

      if (totalFocusWeight > 1e-5 && cruiseLookTarget.lengthSq() > 1e-5) {
        tmpC.copy(cruiseLookTarget).normalize()
        tmpC.addScaledVector(cruiseTangent, 0.025).normalize()
        cruiseGazeDir.lerp(tmpC, clamp(maxFocusWeight, 0, 0.95)).normalize()
      }

      // Guard against vertical zenith gimbal lock
      if (Math.abs(cruiseGazeDir.y) > 0.96) {
        cruiseGazeDir.y = Math.sign(cruiseGazeDir.y) * 0.96
        cruiseGazeDir.normalize()
      }

      cruiseLookTarget.copy(pos).addScaledVector(cruiseGazeDir, 20)
      lookMat.lookAt(pos, cruiseLookTarget, WORLD_UP)
      targetQuat.setFromRotationMatrix(lookMat)

      // Authentic horizontal spline curvature banking (clamped +-14 deg, calmed slightly during close-up gaze)
      const turnY = cruiseTangent.z * cruiseTangentAhead.x - cruiseTangent.x * cruiseTangentAhead.z
      const targetBank = clamp(turnY * 1.25, -0.24, 0.24) * (1 - maxFocusWeight * 0.45)
      cruiseBank += (targetBank - cruiseBank) * (1 - Math.exp(-dt * 3.5))
      euler.set(0, 0, cruiseBank, "YXZ")
      peekQuat.setFromEuler(euler)
      targetQuat.multiply(peekQuat)

      // Smooth exponential damping with calm 1.45 rad/s (~83 deg/s) angular slew cap prevents any whip-pan
      const orientAlpha = 1 - Math.exp(-dt * (cruiseBlend < 1 ? 3.2 : 3.8))
      const angDelta = quat.angleTo(targetQuat)
      const maxAngStep = dt * 1.45
      const stepFraction = angDelta > 1e-5 ? Math.min(orientAlpha, maxAngStep / angDelta) : orientAlpha
      quat.slerp(targetQuat, stepFraction)
      syncAnglesFromQuat(quat)

      // Apply gentle +-4 deg head-look peek in cockpit view without mutating heading
      euler.set(smoothLookY * 0.07, -smoothLookX * 0.07, 0, "YXZ")
      peekQuat.setFromEuler(euler)
      camera.quaternion.copy(quat).multiply(peekQuat)

      speedUnits = cruiseSpeed
      targetFov = baseFov + smoothstep(4.5, 11.5, cruiseSpeed) * 3.8
      targetShiftX = clamp(-cruiseBank * 28, -9, 9)
      targetShiftY = -smoothLookY * 3
      boostEnergy = Math.min(1, boostEnergy + dt * BOOST_RECHARGE_RATE)
    } else if (subMode === "warp" && warpTargetIdx >= 0) {
      warping = true
      warpT = Math.min(1, warpT + dt / Math.max(0.4, warpDuration))
      // Smooth ease-in-out curve with exhilarating mid-warp velocity bell
      const s = warpT < 0.5 ? 4 * warpT * warpT * warpT : 1 - Math.pow(-2 * warpT + 2, 3) / 2
      const inv = 1 - s
      // Quadratic Bezier interpolation: (1-s)^2 P0 + 2(1-s)s P1 + s^2 P2
      pos
        .set(0, 0, 0)
        .addScaledVector(warpStartPos, inv * inv)
        .addScaledVector(warpCtrlPos, 2 * inv * s)
        .addScaledVector(warpEndPos, s * s)

      const targetCenter = landmarkVecs[warpTargetIdx]
      lookMat.lookAt(pos, targetCenter, WORLD_UP)
      targetQuat.setFromRotationMatrix(lookMat)
      quat.slerp(targetQuat, Math.min(1, dt * 6.5))
      syncAnglesFromQuat(quat)
      camera.quaternion.copy(quat)

      const bell = Math.sin(warpT * Math.PI)
      speedUnits = 6 + bell * 34
      targetFov = baseFov + bell * (maxFovPush + 4)
      tremor = bell * 0.022
      targetShiftY = bell * 12
      boostEnergy = Math.min(1, boostEnergy + dt * BOOST_RECHARGE_RATE)

      if (warpT >= 1) {
        orbitIdx = warpTargetIdx
        orbitBlend = 1
        warpTargetIdx = -1
        subMode = "orbit"
      }
    } else if (subMode === "orbit" && orbitIdx >= 0) {
      const lm = landmarks[orbitIdx]
      const center = landmarkVecs[orbitIdx]
      orbitAngle += dt * 0.22
      orbitBlend = Math.min(1, orbitBlend + dt * 1.8)
      const b = smoothstep(0, 1, orbitBlend)

      tmpA.set(
        center.x + Math.cos(orbitAngle) * lm.orbitRadius,
        center.y + lm.orbitElevation + Math.sin(orbitAngle * 1.5) * 0.35,
        center.z + Math.sin(orbitAngle) * lm.orbitRadius,
      )
      pos.lerpVectors(orbitEntryPos, tmpA, b)

      // Frame landmark cleanly left-of-center on desktop so the right-side glass inspect drawer stays unobstructed
      tmpB.subVectors(center, pos).normalize()
      right.crossVectors(tmpB, WORLD_UP)
      if (right.lengthSq() > 1e-6) right.normalize()
      else right.set(1, 0, 0)
      tmpC.copy(center)
      if (!mobile && aspect > 1.15) {
        tmpC.addScaledVector(right, lm.orbitRadius * 0.22)
      }

      lookMat.lookAt(pos, tmpC, WORLD_UP)
      targetQuat.setFromRotationMatrix(lookMat)
      quat.slerp(targetQuat, Math.min(1, dt * 6.0))
      syncAnglesFromQuat(quat)

      euler.set(smoothLookY * 0.035, -smoothLookX * 0.035, 0, "YXZ")
      peekQuat.setFromEuler(euler)
      camera.quaternion.copy(quat).multiply(peekQuat)

      speedUnits = 2.1
      targetFov = baseFov
      targetShiftX = -3.5
      boostEnergy = Math.min(1, boostEnergy + dt * BOOST_RECHARGE_RATE)
    } else {
      // MANUAL ASSISTED 6-DOF FLIGHT
      const steerX = input.activeSteering ? input.steerX : 0
      const steerY = input.activeSteering ? input.steerY : 0

      const targetYawRate = -steerX * 1.45
      const targetPitchRate = steerY * 1.15
      yawRate += (targetYawRate - yawRate) * Math.min(1, dt * 8.0)
      pitchRate += (targetPitchRate - pitchRate) * Math.min(1, dt * 8.0)

      yaw = wrapAngle(yaw + yawRate * dt)
      pitch = clamp(pitch + pitchRate * dt, -MAX_PITCH, MAX_PITCH)

      // Assisted banking into turns + optional Q/E manual roll + gentle horizon auto-level
      if (Math.abs(input.roll) > 0.05) {
        roll = clamp(roll - input.roll * 1.55 * dt, -MAX_MANUAL_ROLL, MAX_MANUAL_ROLL)
      } else {
        const bankGoal = clamp(yawRate * 0.34 - input.strafe * 0.14, -MAX_ASSIST_BANK, MAX_ASSIST_BANK)
        const levelRate = Math.abs(bankGoal) > 0.01 ? 5.2 : 1.6
        roll += (bankGoal - roll) * Math.min(1, dt * levelRate)
      }

      // Soft outer sector perimeter steering back toward galactic center
      const radialDist = pos.length()
      if (radialDist > SECTOR_RADIUS) {
        perimeterWarning = true
        tmpA.copy(pos).negate().normalize() // inward direction
        const desiredYaw = Math.atan2(-tmpA.x, -tmpA.z)
        const desiredPitch = clamp(Math.asin(clamp(tmpA.y, -0.8, 0.8)), -MAX_PITCH * 0.7, MAX_PITCH * 0.7)
        const pullStrength = clamp((radialDist - SECTOR_RADIUS) / 14, 0.15, 1)
        yaw = wrapAngle(yaw + wrapAngle(desiredYaw - yaw) * Math.min(1, dt * (2.6 + pullStrength * 4.0)))
        pitch += (desiredPitch - pitch) * Math.min(1, dt * (2.2 + pullStrength * 3.0))
        // Gentle inward radial restoring velocity so even boosting outward cannot escape the star system
        vel.addScaledVector(tmpA, (10 + pullStrength * 28) * dt)
      }

      euler.set(pitch, yaw, roll, "YXZ")
      quat.setFromEuler(euler)
      fwd.set(0, 0, -1).applyQuaternion(quat).normalize()
      right.set(1, 0, 0).applyQuaternion(quat).normalize()
      up.set(0, 1, 0).applyQuaternion(quat).normalize()

      // Hyperspace Boost capacitor logic
      if (input.boost && !boostExhausted && boostEnergy > 0.01) {
        boosting = true
        boostEnergy = Math.max(0, boostEnergy - dt * BOOST_DRAIN_RATE)
        boostCooldown = BOOST_COOLDOWN
        if (boostEnergy <= 0.01) boostExhausted = true
      } else {
        if (boostCooldown > 0) boostCooldown = Math.max(0, boostCooldown - dt)
        else boostEnergy = Math.min(1, boostEnergy + dt * BOOST_RECHARGE_RATE)
        if (boostExhausted && boostEnergy >= 0.25) boostExhausted = false
      }

      const fwdSpeed = boosting
        ? MAX_BOOST_SPEED
        : input.throttle >= 0
          ? BASE_CRUISE_SPEED + input.throttle * (MAX_NORMAL_SPEED - BASE_CRUISE_SPEED)
          : BASE_CRUISE_SPEED + input.throttle * (BASE_CRUISE_SPEED + MAX_REVERSE_SPEED)

      desiredVel.copy(fwd).multiplyScalar(fwdSpeed).addScaledVector(right, input.strafe * 7.5)
      vel.lerp(desiredVel, Math.min(1, dt * (boosting ? 4.8 : 3.8)))

      // Black Hole tidal gravity pull & event-horizon capture (only during live free flight)
      if (bhIndex >= 0) {
        const bh = landmarks[bhIndex]
        const bhPos = landmarkVecs[bhIndex]
        const tidal = bh.tidalRadius ?? 16.0
        const capture = bh.captureRadius ?? 6.8
        const d = pos.distanceTo(bhPos)
        if (d < tidal) {
          blackHolePull = smoothstep(tidal, capture, d)
          tmpA.subVectors(bhPos, pos).normalize()
          vel.addScaledVector(tmpA, blackHolePull * 22.0 * dt)
          tremor = Math.max(tremor, blackHolePull * 0.028)
          if (d < capture) blackHoleCaptured = true
        }
      }

      pos.addScaledVector(vel, dt)
      speedUnits = vel.length()

      const speedFrac = clamp(speedUnits / MAX_BOOST_SPEED, 0, 1)
      targetFov = baseFov + speedFrac * maxFovPush
      tremor = Math.max(tremor, boosting ? 0.018 : speedFrac > 0.55 ? (speedFrac - 0.55) * 0.02 : 0)

      // Subtle cockpit head-look peek layered onto camera without altering flight vector
      euler.set(smoothLookY * 0.05, -smoothLookX * 0.05, 0, "YXZ")
      peekQuat.setFromEuler(euler)
      camera.quaternion.copy(quat).multiply(peekQuat)

      targetShiftX = clamp(-yawRate * 10 - input.strafe * 7, -18, 18)
      targetShiftY = clamp(pitchRate * 9 + (boosting ? 9 : 0), -18, 18)
    }

    // Apply pose + micro-vibration + smooth FOV
    camera.position.copy(pos)
    if (tremor > 0) {
      right.set(1, 0, 0).applyQuaternion(camera.quaternion)
      up.set(0, 1, 0).applyQuaternion(camera.quaternion)
      const tx = (Math.sin(time * 24.3) * 0.6 + Math.cos(time * 37.1) * 0.4) * tremor
      const ty = (Math.cos(time * 29.7) * 0.6 + Math.sin(time * 41.3) * 0.4) * tremor
      camera.position.addScaledVector(right, tx).addScaledVector(up, ty)
    }

    fov += (targetFov - fov) * Math.min(1, dt * 6.5)
    camera.aspect = aspect
    camera.fov = fov
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()

    // Inertial HUD G-force lag
    hudShiftX += (targetShiftX - hudShiftX) * Math.min(1, dt * 7.5)
    hudShiftY += (targetShiftY - hudShiftY) * Math.min(1, dt * 7.5)

    // Project all 10 landmarks to 2D viewport coordinates + find nearest / lock candidate / planet audio state
    fwd.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize()
    let nearestId: string | null = null
    let nearestDist = Infinity
    let lockCandidateId: string | null = null
    let bestLockScore = Infinity
    let nearestPlanetIndex = -1
    let nearestPlanetDist = Infinity
    let nearestPlanetPan = 0

    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i]
      const lPos = landmarkVecs[i]
      const dist = pos.distanceTo(lPos)
      tmpA.subVectors(lPos, pos)
      const inFront = tmpA.dot(fwd) > 0.1

      projVec.copy(lPos).project(camera)
      const sx = (projVec.x + 1) * 0.5
      const sy = (1 - projVec.y) * 0.5
      const visible = inFront && sx >= -0.05 && sx <= 1.05 && sy >= -0.05 && sy <= 1.05
      const lockable = inFront && dist <= lm.lockRange

      const out = projected[i]
      out.x = Number.isFinite(sx) ? sx : 0.5
      out.y = Number.isFinite(sy) ? sy : 0.5
      out.inFront = inFront
      out.visible = visible
      out.dist = dist
      out.lockable = lockable

      if (dist < nearestDist) {
        nearestDist = dist
        nearestId = lm.id
      }

      if (lockable && visible) {
        const centerDist = Math.hypot(sx - 0.5, sy - 0.5)
        if (centerDist < 0.28) {
          const score = centerDist * 20 + dist * 0.12
          if (score < bestLockScore) {
            bestLockScore = score
            lockCandidateId = lm.id
          }
        }
      }

      if (lm.kind === "planet" && lm.projectIndex !== undefined && dist < nearestPlanetDist) {
        nearestPlanetDist = dist
        nearestPlanetIndex = lm.projectIndex
        nearestPlanetPan = clamp(projVec.x * (inFront ? 0.65 : -0.65), -0.65, 0.65)
      }
    }

    const nearestPlanetProx =
      nearestPlanetIndex >= 0 ? 1 - smoothstep(4.5, PLANET_AUDIO_RANGE, nearestPlanetDist) : 0

    const headingDeg = ((Math.atan2(fwd.x, -fwd.z) * 180) / Math.PI + 360) % 360
    const pitchDeg = (Math.asin(clamp(fwd.y, -1, 1)) * 180) / Math.PI
    const rollDeg = (roll * 180) / Math.PI
    const speedNorm = clamp(speedUnits / MAX_BOOST_SPEED, 0, 1)

    snapshot.subMode = subMode
    snapshot.speedNorm = speedNorm
    snapshot.speedUnits = speedUnits
    snapshot.speedDisplay = `${(speedUnits * 0.048).toFixed(2)}c`
    snapshot.boostEnergy = boostEnergy
    snapshot.boosting = boosting
    snapshot.warping = warping
    snapshot.headingDeg = headingDeg
    snapshot.pitchDeg = pitchDeg
    snapshot.rollDeg = rollDeg
    snapshot.hudShiftX = hudShiftX
    snapshot.hudShiftY = hudShiftY
    snapshot.perimeterWarning = perimeterWarning
    snapshot.nearestLandmarkId = nearestId
    snapshot.nearestPlanetIndex = nearestPlanetIndex
    snapshot.nearestPlanetProx = nearestPlanetProx
    snapshot.nearestPlanetPan = nearestPlanetPan
    snapshot.lockCandidateId = subMode === "orbit" ? landmarks[orbitIdx]?.id ?? null : lockCandidateId
    snapshot.lockedLandmarkId = subMode === "orbit" && orbitIdx >= 0 ? landmarks[orbitIdx].id : null
    snapshot.blackHolePull = blackHolePull
    snapshot.blackHoleCaptured = blackHoleCaptured

    return snapshot
  }

  return {
    enter,
    setInput,
    warpTo,
    lockOrbit,
    breakOrbit,
    resumeCruise,
    update,
    getSubMode: () => subMode,
  }
}
