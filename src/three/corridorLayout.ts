import type { CorridorFrame } from "./flightPath"

export type RockPlacement = {
  u: number
  lateral: number
  vertical: number
  scale: number
  variant: 0 | 1 | 2 | 3
  pos: [number, number, number]
  rot: [number, number, number]
  spinAxis: [number, number, number]
  spinSpeed: number
}

export type NebulaPlacement = {
  u: number
  pos: [number, number, number]
  lookAt: [number, number, number]
  size: number
  tint: number
  alpha: number
}

export type CorridorLayout = {
  rocks: RockPlacement[]
  nebulae: NebulaPlacement[]
  spikeCount: number
  beaconU: number
  beaconPos: [number, number, number]
  beaconLookAt: [number, number, number]
  beaconLateral: number
}

export const CORRIDOR_LIMITS = {
  minDesktopLateral: 3.3,
  maxMobileRocks: 55,
  maxDesktopRocks: 160,
  maxMobileNebulae: 8,
  maxDesktopNebulae: 16,
  maxMobileSpikes: 35,
  maxDesktopSpikes: 75,
} as const

type Vec3Tuple = [number, number, number]

/** Deterministic Mulberry32 PRNG so corridor framing is identical across sessions and testable */
function createRng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function sampleFrame(frames: CorridorFrame[], u: number) {
  const clamped = Math.min(1, Math.max(0, u))
  const fIdx = clamped * (frames.length - 1)
  const i0 = Math.floor(fIdx)
  const i1 = Math.min(frames.length - 1, i0 + 1)
  const t = fIdx - i0
  const a = frames[i0]
  const b = frames[i1]
  const lerp3 = (va: { x: number; y: number; z: number }, vb: { x: number; y: number; z: number }): Vec3Tuple => [
    va.x + (vb.x - va.x) * t,
    va.y + (vb.y - va.y) * t,
    va.z + (vb.z - va.z) * t,
  ]
  const norm3 = (v: Vec3Tuple): Vec3Tuple => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1
    return [v[0] / l, v[1] / l, v[2] / l]
  }
  return {
    pos: lerp3(a.pos, b.pos),
    tangent: norm3(lerp3(a.tangent, b.tangent)),
    right: norm3(lerp3(a.right, b.right)),
    up: norm3(lerp3(a.up, b.up)),
  }
}

function offsetPos(
  frame: ReturnType<typeof sampleFrame>,
  lateral: number,
  vertical: number,
  forward = 0,
): Vec3Tuple {
  return [
    frame.pos[0] + frame.right[0] * lateral + frame.up[0] * vertical + frame.tangent[0] * forward,
    frame.pos[1] + frame.right[1] * lateral + frame.up[1] * vertical + frame.tangent[1] * forward,
    frame.pos[2] + frame.right[2] * lateral + frame.up[2] * vertical + frame.tangent[2] * forward,
  ]
}

/**
 * Generates deterministic world-space coordinates for asteroids, frosted ice chips, volumetric
 * nebula curtains, and the left-flank Orbital Relay Beacon along the camera sightline frames.
 * Hero (u < 0.105) stays wide open over the galactic core; peripheral debris enters as you fly.
 */
export function generateCorridorLayout(frames: CorridorFrame[], mobile: boolean): CorridorLayout {
  const rand = createRng(0x51a7c0de)
  const totalRocks = mobile ? 46 : 124
  const rocks: RockPlacement[] = []

  for (let i = 0; i < totalRocks; i++) {
    // Keep Hero overlook (u = 0..0.10) completely uncluttered; begin corridor flank rocks at u >= 0.105
    const baseU = 0.105 + ((i + 0.15 + rand() * 0.7) / totalRocks) * 0.85
    const u = Math.min(0.955, Math.max(0.105, baseU))
    const frame = sampleFrame(frames, u)

    const isForeground = i % 10 < 3 // ~30% peripheral foreground occluders skimming left/right viewport edges
    const side = i % 2 === 0 ? 1 : -1

    // Wide view-aligned flanks keep headings and central glass panels 100% clear
    const minLat = mobile ? 5.0 : 4.4
    const latMag = isForeground
      ? minLat + rand() * (mobile ? 2.4 : 3.2)
      : (mobile ? 8.0 : 7.8) + rand() * (mobile ? 8.5 : 10.5)
    const lateral = side * latMag
    const vertical = isForeground
      ? (rand() * 2 - 1) * (mobile ? 3.4 : 2.9)
      : (rand() * 2 - 1) * 5.4
    const forward = (rand() * 2 - 1) * 3.5

    // Realistic cinematic rock proportions (never oversized low-poly boulders)
    const isChip = rand() < 0.28
    const variant = (isChip ? 3 : Math.floor(rand() * 3)) as 0 | 1 | 2 | 3
    const scale = isChip
      ? 0.09 + Math.pow(rand(), 1.4) * 0.16
      : isForeground
        ? (mobile ? 0.16 : 0.18) + Math.pow(rand(), 1.6) * (mobile ? 0.28 : 0.34)
        : 0.2 + Math.pow(rand(), 1.6) * 0.52

    const theta = rand() * Math.PI * 2
    const z = rand() * 2 - 1
    const r = Math.sqrt(Math.max(0, 1 - z * z))
    const spinAxis: Vec3Tuple = [r * Math.cos(theta), z, r * Math.sin(theta)]
    const spinSpeed = (rand() < 0.5 ? -1 : 1) * (0.05 + rand() * 0.24)

    rocks.push({
      u,
      lateral,
      vertical,
      scale,
      variant,
      pos: offsetPos(frame, lateral, vertical, forward),
      rot: [rand() * Math.PI * 2, rand() * Math.PI * 2, rand() * Math.PI * 2],
      spinAxis,
      spinSpeed,
    })
  }

  // World-space volumetric nebula curtains flanking the spiral rim + ionized Skills->Projects dive veil
  const desktopCloudSpecs: { u: number; lat: number; vert: number; fwd: number; size: number; tint: number; alpha: number; lookAhead: number }[] = [
    { u: 0.08, lat: 14.5, vert: 3.4, fwd: 10, size: 22, tint: 0, alpha: 0.5, lookAhead: -0.06 }, // Hero top-right Carina
    { u: 0.14, lat: -14.0, vert: -3.2, fwd: 10, size: 20, tint: 1, alpha: 0.42, lookAhead: -0.05 }, // Hero lower-left Orion
    { u: 0.22, lat: 13.0, vert: 1.8, fwd: 8, size: 21, tint: 2, alpha: 0.46, lookAhead: -0.05 }, // About right Eagle
    { u: 0.28, lat: -12.8, vert: 2.6, fwd: 8, size: 19, tint: 3, alpha: 0.42, lookAhead: -0.04 }, // About left Rosette
    { u: 0.36, lat: 11.8, vert: -2.4, fwd: 8, size: 20, tint: 0, alpha: 0.44, lookAhead: -0.05 }, // Mid-About rim right
    { u: 0.42, lat: -13.2, vert: 1.4, fwd: 8, size: 22, tint: 1, alpha: 0.4, lookAhead: -0.05 }, // Behind Orbital Relay left
    { u: 0.50, lat: 12.6, vert: 3.2, fwd: 8, size: 23, tint: 2, alpha: 0.46, lookAhead: -0.05 }, // Skills climb right
    { u: 0.58, lat: -13.4, vert: -1.8, fwd: 8, size: 22, tint: 3, alpha: 0.42, lookAhead: -0.05 }, // Skills ridge left
    { u: 0.65, lat: 13.0, vert: 2.5, fwd: 8, size: 24, tint: 0, alpha: 0.44, lookAhead: -0.05 }, // Skills crest right
    // Signature 3-layer ionized teal/violet veil gate into Projects Voyage (camera glides right through)
    { u: 0.74, lat: -6.2, vert: 1.2, fwd: 6, size: 20, tint: 3, alpha: 0.54, lookAhead: -0.04 },
    { u: 0.77, lat: 5.4, vert: -0.8, fwd: 6, size: 22, tint: 2, alpha: 0.56, lookAhead: -0.04 },
    { u: 0.80, lat: -1.8, vert: 0.6, fwd: 6, size: 24, tint: 1, alpha: 0.52, lookAhead: -0.04 },
    // Far rim emerging into Contact
    { u: 0.88, lat: 13.5, vert: 2.4, fwd: 8, size: 22, tint: 1, alpha: 0.46, lookAhead: -0.05 },
    { u: 0.93, lat: -13.2, vert: -1.8, fwd: 8, size: 21, tint: 0, alpha: 0.44, lookAhead: -0.05 },
    { u: 0.96, lat: 12.2, vert: -2.8, fwd: 8, size: 19, tint: 3, alpha: 0.4, lookAhead: -0.05 },
  ]

  const mobileCloudSpecs = [
    desktopCloudSpecs[0],
    desktopCloudSpecs[2],
    desktopCloudSpecs[4],
    desktopCloudSpecs[6],
    desktopCloudSpecs[9],
    desktopCloudSpecs[10],
    desktopCloudSpecs[12],
    desktopCloudSpecs[13],
  ]

  const cloudList = mobile ? mobileCloudSpecs : desktopCloudSpecs
  const nebulae: NebulaPlacement[] = cloudList.map((c) => {
    const f = sampleFrame(frames, c.u)
    const lookF = sampleFrame(frames, Math.min(1, Math.max(0, c.u + c.lookAhead)))
    return {
      u: c.u,
      pos: offsetPos(f, c.lat, c.vert, c.fwd),
      lookAt: lookF.pos,
      size: mobile ? c.size * 0.85 : c.size,
      tint: c.tint,
      alpha: mobile ? c.alpha * 0.78 : c.alpha,
    }
  })

  // Left-flank Orbital Relay Beacon framed cleanly in upper-left open sky at About -> Skills (u = 0.46)
  const beaconU = 0.46
  const beaconLateral = -5.2
  const beaconFrame = sampleFrame(frames, beaconU)
  const beaconAhead = sampleFrame(frames, beaconU + 0.05)
  const beaconPos = offsetPos(beaconFrame, beaconLateral, 1.55, 9.5)
  const beaconLookAt = beaconAhead.pos

  return {
    rocks,
    nebulae,
    spikeCount: mobile ? CORRIDOR_LIMITS.maxMobileSpikes : CORRIDOR_LIMITS.maxDesktopSpikes,
    beaconU,
    beaconPos,
    beaconLookAt,
    beaconLateral,
  }
}
