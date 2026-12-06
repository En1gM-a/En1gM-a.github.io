import * as THREE from "three"
import type { FlightCurves } from "./flightPath"

export type FlightMode = "steady" | "cinematic"

export type ComposerInput = {
  dt: number
  time: number
  targetU: number
  arrive: number
  warp: number
  speed: number
  direction: number
  pointerX: number
  pointerY: number
  aspect: number
  teleported: boolean
  mode?: FlightMode
}

export type ComposerState = {
  u: number
  roll: number
  speed: number
  direction: number
  fov: number
}

export type CameraComposer = {
  update: (camera: THREE.PerspectiveCamera, input: ComposerInput) => ComposerState
  snap: (camera: THREE.PerspectiveCamera, u: number, arrive: number, aspect: number) => ComposerState
}

export const CAMERA_LIMITS = {
  desktopMaxBankRad: (5.5 * Math.PI) / 180,
  mobileMaxBankRad: (2.5 * Math.PI) / 180,
  desktopMaxFovPush: 5.5,
  mobileMaxFovPush: 3.0,
  warpFovPush: 18,
  maxTremor: 0.024,
  tremorThreshold: 0.42,
} as const

const YAW_RANGE_CINEMATIC = (3.6 * Math.PI) / 180
const PITCH_RANGE_CINEMATIC = (2.0 * Math.PI) / 180
const YAW_RANGE_STEADY = (1.5 * Math.PI) / 180
const PITCH_RANGE_STEADY = (0.85 * Math.PI) / 180
const ORGANIC_YAW = (0.45 * Math.PI) / 180
const ORGANIC_ROLL = 0.006 // ~0.34 deg
const WORLD_UP = new THREE.Vector3(0, 1, 0)

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * Zero-allocation layered camera composer:
 * base outer-rim spline + forward look-ahead blend + intro arrival + pivot-around-target mouse look
 * + curvature banking (camera.up) + velocity FOV surge + gated high-speed micro-tremor.
 */
export function createCameraComposer(
  curves: FlightCurves,
  { mobile, reduce, coarsePointer = mobile }: { mobile: boolean; reduce: boolean; coarsePointer?: boolean },
): CameraComposer {
  let u = 0
  let roll = 0
  let smoothSpeed = 0
  let smoothDir = 0
  let fov = mobile ? 70 : 55
  let px = 0
  let py = 0

  // Scratch objects pre-allocated once to keep RAF garbage-free
  const camPos = new THREE.Vector3()
  const camLook = new THREE.Vector3()
  const lookAhead = new THREE.Vector3()
  const offset = new THREE.Vector3()
  const forward = new THREE.Vector3()
  const right = new THREE.Vector3()
  const tPrev = new THREE.Vector3()
  const tNext = new THREE.Vector3()
  const dT = new THREE.Vector3()
  const qYaw = new THREE.Quaternion()
  const qPitch = new THREE.Quaternion()
  const qRoll = new THREE.Quaternion()

  const applyPose = (
    camera: THREE.PerspectiveCamera,
    nextU: number,
    arrive: number,
    aspect: number,
    time: number,
    activeRoll: number,
    activeFov: number,
    enableOrbit: boolean,
    tremorAmp: number,
    cinematic: boolean,
  ) => {
    const clampedU = Math.min(1, Math.max(0, nextU))
    curves.flightCurve.getPointAt(clampedU, camPos)
    curves.lookCurve.getPointAt(clampedU, camLook)
    curves.flightCurve.getPointAt(Math.min(1, clampedU + 0.05), lookAhead)

    // In steady mode keep framing ultra-calm; in cinematic mode lead further into turns at speed
    const aheadWeight = (reduce || !cinematic ? 0.2 : 0.25 + 0.15 * smoothSpeed) * (1 - clampedU * 0.25)
    camLook.lerp(lookAhead, aheadWeight)

    camPos.lerpVectors(curves.away, camPos, arrive)
    camLook.lerpVectors(curves.awayLook, camLook, arrive)

    // Pivot-around-target 3D mouse look (restrained in steady recruiter mode, expansive in cinematic)
    const yawRange = cinematic ? YAW_RANGE_CINEMATIC : YAW_RANGE_STEADY
    const pitchRange = cinematic ? PITCH_RANGE_CINEMATIC : PITCH_RANGE_STEADY
    const yawAngle = (enableOrbit ? -px * yawRange : 0) + (!reduce && cinematic ? Math.sin(time * 0.31) * ORGANIC_YAW * arrive : 0)
    const pitchAngle = enableOrbit ? py * pitchRange : 0
    if (Math.abs(yawAngle) > 1e-6 || Math.abs(pitchAngle) > 1e-6) {
      offset.subVectors(camPos, camLook)
      if (Math.abs(yawAngle) > 1e-6) {
        qYaw.setFromAxisAngle(WORLD_UP, yawAngle)
        offset.applyQuaternion(qYaw)
      }
      if (Math.abs(pitchAngle) > 1e-6) {
        forward.copy(offset).negate().normalize()
        right.crossVectors(forward, WORLD_UP)
        if (right.lengthSq() > 1e-6) {
          right.normalize()
          qPitch.setFromAxisAngle(right, pitchAngle)
          offset.applyQuaternion(qPitch)
        }
      }
      camPos.copy(camLook).add(offset)
    }

    forward.subVectors(camLook, camPos)
    if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1)
    else forward.normalize()

    right.crossVectors(forward, WORLD_UP)
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0)
    else right.normalize()

    // Apply banking roll via camera.up rotation around the view forward vector
    camera.up.copy(WORLD_UP)
    if (Math.abs(activeRoll) > 1e-6) {
      qRoll.setFromAxisAngle(forward, activeRoll)
      camera.up.applyQuaternion(qRoll).normalize()
    }

    // Subtle high-speed micro-tremor (strictly 0 when resting or reduced motion)
    if (tremorAmp > 0) {
      const tx = (Math.sin(time * 13.7) * 0.65 + Math.cos(time * 21.3) * 0.35) * tremorAmp
      const ty = (Math.cos(time * 16.1) * 0.65 + Math.sin(time * 24.9) * 0.35) * tremorAmp
      camPos.addScaledVector(right, tx).addScaledVector(camera.up, ty)
    }

    camera.position.copy(camPos)
    camera.lookAt(camLook)
    camera.aspect = aspect
    camera.fov = activeFov
    camera.updateProjectionMatrix()
  }

  return {
    snap: (camera, nextU, arrive, aspect) => {
      u = Math.min(1, Math.max(0, nextU))
      roll = 0
      smoothSpeed = 0
      smoothDir = 0
      px = 0
      py = 0
      fov = aspect < 1 ? 70 : 55
      applyPose(camera, u, arrive, aspect, 0, 0, fov, false, 0, false)
      return { u, roll: 0, speed: 0, direction: 0, fov }
    },
    update: (camera, input) => {
      const { dt, time, targetU, arrive, warp, speed, direction, pointerX, pointerY, aspect, teleported } = input
      const cinematic = input.mode === "cinematic"
      const baseFov = aspect < 1 ? 70 : 55

      if (reduce) {
        u = Math.min(1, Math.max(0, targetU))
        roll = 0
        smoothSpeed = 0
        smoothDir = 0
        fov = baseFov
        applyPose(camera, u, arrive, aspect, 0, 0, fov, false, 0, false)
        return { u, roll: 0, speed: 0, direction: 0, fov }
      }

      if (teleported) {
        u = Math.min(1, Math.max(0, targetU))
        roll = 0
        smoothSpeed = 0
        smoothDir = 0
        fov = baseFov
        applyPose(camera, u, arrive, aspect, time, 0, fov, !coarsePointer, 0, cinematic)
        return { u, roll: 0, speed: 0, direction: 0, fov }
      }

      const stepDt = Math.min(0.05, Math.max(0, dt))
      u += (Math.min(1, Math.max(0, targetU)) - u) * Math.min(1, stepDt * (cinematic ? 10 : 7))
      smoothSpeed += (Math.min(1, Math.max(0, speed)) - smoothSpeed) * Math.min(1, stepDt * 8)
      smoothDir += (direction - smoothDir) * Math.min(1, stepDt * 8)

      if (!coarsePointer) {
        px += (pointerX - px) * Math.min(1, stepDt * 3.5)
        py += (pointerY - py) * Math.min(1, stepDt * 3.5)
      } else {
        px = 0
        py = 0
      }

      if (cinematic) {
        // Curvature-driven aircraft banking into turns; levels back to flat when resting
        const uPrev = Math.max(0, u - 0.018)
        const uNext = Math.min(1, u + 0.018)
        curves.flightCurve.getTangentAt(uPrev, tPrev)
        curves.flightCurve.getTangentAt(uNext, tNext)
        dT.subVectors(tNext, tPrev)

        curves.flightCurve.getPointAt(u, camPos)
        curves.lookCurve.getPointAt(u, camLook)
        forward.subVectors(camLook, camPos).normalize()
        right.crossVectors(forward, WORLD_UP)
        if (right.lengthSq() > 1e-6) right.normalize()
        else right.set(1, 0, 0)

        const kappa = dT.dot(right) / Math.max(0.01, uNext - uPrev)
        const speedGate = smoothstep(0.02, 0.22, smoothSpeed)
        const maxBank = mobile ? CAMERA_LIMITS.mobileMaxBankRad : CAMERA_LIMITS.desktopMaxBankRad
        const bankTarget = -kappa * 0.18 * speedGate * smoothDir * arrive
        const organicRoll = Math.sin(time * 0.42) * ORGANIC_ROLL * arrive
        const totalRollTarget = THREE.MathUtils.clamp(bankTarget + organicRoll, -maxBank, maxBank)
        roll = THREE.MathUtils.clamp(roll + (totalRollTarget - roll) * Math.min(1, stepDt * 4.5), -maxBank, maxBank)
      } else {
        // Steady gimbal mode (recruiter default): smoothly level any prior roll to exact 0
        roll *= Math.max(0, 1 - Math.min(1, stepDt * 8))
        if (Math.abs(roll) < 1e-4) roll = 0
      }

      const maxFovPush = cinematic ? (mobile ? CAMERA_LIMITS.mobileMaxFovPush : CAMERA_LIMITS.desktopMaxFovPush) : 0
      const targetFov = baseFov + smoothSpeed * maxFovPush * arrive + warp * CAMERA_LIMITS.warpFovPush
      fov += (targetFov - fov) * Math.min(1, stepDt * 6)
      if (!cinematic && warp < 1e-4 && Math.abs(fov - baseFov) < 1e-3) fov = baseFov

      const tremorSpeed = cinematic ? smoothstep(CAMERA_LIMITS.tremorThreshold, 1, smoothSpeed) : 0
      const tremorAmp = Math.min(1, tremorSpeed + warp * 0.8) * CAMERA_LIMITS.maxTremor * arrive

      applyPose(camera, u, arrive, aspect, time, roll, fov, !coarsePointer, tremorAmp, cinematic)
      return { u, roll, speed: smoothSpeed, direction: smoothDir, fov }
    },
  }
}
