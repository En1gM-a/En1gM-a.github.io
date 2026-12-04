import * as THREE from "three"

export type SectionAnchors = {
  aboutTop: number
  skillsTop: number
  projectsStart: number
  projectsEnd: number
  maxScroll: number
}

export type FlightCurves = {
  flightCurve: THREE.CatmullRomCurve3
  lookCurve: THREE.CatmullRomCurve3
  away: THREE.Vector3
  awayLook: THREE.Vector3
}

export type CorridorFrame = {
  u: number
  pos: THREE.Vector3
  tangent: THREE.Vector3
  right: THREE.Vector3
  up: THREE.Vector3
}

/** Flight spline parameter breakpoints so ~94% of the 3D path plays while the galaxy is actually visible */
export const FLIGHT_STOPS = {
  heroEnd: 0.18,
  aboutEnd: 0.5,
  skillsEnd: 0.78,
  projectsEnd: 0.84,
} as const

const U_STOPS = [0, FLIGHT_STOPS.heroEnd, FLIGHT_STOPS.aboutEnd, FLIGHT_STOPS.skillsEnd, FLIGHT_STOPS.projectsEnd, 1] as const

/**
 * Pure piecewise-monotonic mapping from page scrollY to spline parameter u in [0, 1].
 * Resilient to degenerate, collapsed, negative, or out-of-order anchors (e.g. before layout settles
 * or when reduced motion replaces the sticky Voyage track with ProjectList).
 */
export function mapScrollToFlightU(scrollY: number, anchors: SectionAnchors): number {
  const max = Number.isFinite(anchors.maxScroll) ? Math.max(0, anchors.maxScroll) : 0
  if (max <= 0) return 0
  const y = Math.min(max, Math.max(0, Number.isFinite(scrollY) ? scrollY : 0))

  // Sanitize breakpoints into a strictly clamped, non-decreasing ladder [0, s1, s2, s3, s4, max]
  const raw = [anchors.aboutTop, anchors.skillsTop, anchors.projectsStart, anchors.projectsEnd]
  const ys = [0, 0, 0, 0, 0, max]
  let floor = 0
  for (let i = 0; i < 4; i++) {
    const v = Number.isFinite(raw[i]) ? Math.min(max, Math.max(floor, raw[i])) : floor
    ys[i + 1] = v
    floor = v
  }
  ys[5] = max

  if (y <= 0) return 0
  if (y >= max) return 1

  for (let i = 0; i < 5; i++) {
    const y0 = ys[i]
    const y1 = ys[i + 1]
    if (y <= y1) {
      const span = y1 - y0
      if (span <= 1e-6) return U_STOPS[i + 1]
      const t = (y - y0) / span
      return U_STOPS[i] + (U_STOPS[i + 1] - U_STOPS[i]) * t
    }
  }
  return 1
}

/** Measures live DOM section scroll offsets and stays synced via resize + ResizeObserver */
export function createSectionAnchors() {
  let current: SectionAnchors = {
    aboutTop: 900,
    skillsTop: 2100,
    projectsStart: 3600,
    projectsEnd: 9200,
    maxScroll: 10200,
  }

  const measure = () => {
    if (typeof window === "undefined" || typeof document === "undefined") return
    const vh = Math.max(1, window.innerHeight)
    const sy = window.scrollY
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - vh)

    const topOf = (id: string, fallbackFrac: number) => {
      const el = document.getElementById(id)
      if (!el) return maxScroll * fallbackFrac
      return el.getBoundingClientRect().top + sy
    }

    const aboutTop = Math.max(0, topOf("about", 0.14) - vh * 0.25)
    const skillsTop = Math.max(aboutTop, topOf("skills", 0.34) - vh * 0.25)

    const projectsEl = document.getElementById("projects")
    let projectsStart = Math.max(skillsTop, topOf("projects", 0.52))
    let projectsEnd = Math.max(projectsStart, topOf("contact", 0.88) - vh * 0.2)

    if (projectsEl) {
      // Detect the sticky Voyage track (height >= 2.5 * vh) when active; fall back cleanly on reduced motion
      const children = projectsEl.children
      for (let i = 0; i < children.length; i++) {
        const rect = children[i].getBoundingClientRect()
        if (rect.height >= vh * 2.5) {
          projectsStart = Math.max(skillsTop, rect.top + sy)
          projectsEnd = Math.max(projectsStart, rect.bottom + sy - vh)
          break
        }
      }
    }

    current = {
      aboutTop,
      skillsTop,
      projectsStart,
      projectsEnd: Math.min(maxScroll, projectsEnd),
      maxScroll,
    }
  }

  measure()

  let ro: ResizeObserver | null = null
  if (typeof window !== "undefined") {
    window.addEventListener("resize", measure, { passive: true })
    if (typeof ResizeObserver !== "undefined" && document.body) {
      ro = new ResizeObserver(measure)
      ro.observe(document.body)
    }
  }

  return {
    read: () => current,
    measure,
    dispose: () => {
      if (typeof window !== "undefined") window.removeEventListener("resize", measure)
      ro?.disconnect()
      ro = null
    },
  }
}

/**
 * Curated ~210° sweeping flight path skimming the outer spiral rim of the enlarged (radius 11.5) galaxy.
 * Look targets deliberately keep the bright galactic bulge off-center behind content sections.
 */
export function createFlightCurves(): FlightCurves {
  const flightPoints = [
    new THREE.Vector3(1.1, 4.4, 17.6), // 0.00 Hero overlook above outer rim
    new THREE.Vector3(8.2, 3.0, 13.8), // 0.14 Pitching down toward spiral arm
    new THREE.Vector3(12.6, 1.9, 8.2), // 0.28 About: skimming outer spiral edge
    new THREE.Vector3(13.8, 1.6, 0.2), // 0.44 About->Skills: closest rim graze & beacon pass
    new THREE.Vector3(11.8, 4.8, -8.2), // 0.56 Skills: banked climb over luminous ridge
    new THREE.Vector3(4.4, 6.8, -13.2), // 0.68 Skills: sweeping high crest view across spiral disc
    new THREE.Vector3(-5.6, 3.8, -12.6), // 0.78 Projects entry: ionized nebula veil dive
    new THREE.Vector3(-11.8, 2.6, -7.2), // 0.84 Projects exit bridge (hidden during Voyage)
    new THREE.Vector3(-11.2, 2.8, 5.2), // 0.92 Far rim sweep emerging toward Contact
    new THREE.Vector3(-3.2, 2.9, 13.2), // 1.00 Contact / Footer: calm core horizon
  ]

  const lookPoints = [
    new THREE.Vector3(8.4, -2.9, 0.0), // Hero: core tucked softly upper-left, clear of right portrait
    new THREE.Vector3(6.2, -1.2, -3.5), // Hero->About departure
    new THREE.Vector3(3.2, 0.2, -7.8), // About: glancing forward along glowing arm & core to left
    new THREE.Vector3(1.5, 0.5, -10.5), // About->Skills: looking down rim corridor past beacon
    new THREE.Vector3(-3.5, -0.4, -3.0), // Skills rise: sweeping across spiral arm
    new THREE.Vector3(-5.2, -0.8, 1.5), // Skills crest: dramatic tilted galaxy below
    new THREE.Vector3(-8.0, 1.2, -2.5), // Projects veil dive
    new THREE.Vector3(-4.0, 0.8, 3.5), // Projects exit bridge
    new THREE.Vector3(2.8, 0.4, 3.2), // Emerging onto far rim
    new THREE.Vector3(2.6, -0.2, 0.0), // Contact: warm core balanced softly off-center
  ]

  return {
    flightCurve: new THREE.CatmullRomCurve3(flightPoints, false, "centripetal"),
    lookCurve: new THREE.CatmullRomCurve3(lookPoints, false, "centripetal"),
    away: new THREE.Vector3(-10.5, 27, 76),
    awayLook: new THREE.Vector3(-19, -10, 0),
  }
}

/**
 * Rotation-minimizing parallel-transport frames along the flight curve.
 * When `lookCurve` is provided, frames align to the camera's real sightline at each `u`
 * so lateral offsets map directly to the left/right edges of the visitor's viewport.
 */
export function sampleCorridorFrames(
  curve: THREE.CatmullRomCurve3,
  samples: number,
  lookCurve?: THREE.CatmullRomCurve3,
): CorridorFrame[] {
  const count = Math.max(2, samples)
  const worldUp = new THREE.Vector3(0, 1, 0)
  const frames: CorridorFrame[] = []
  const q = new THREE.Quaternion()
  const lookTarget = new THREE.Vector3()
  const lookAhead = new THREE.Vector3()

  const forwardAt = (u: number, pos: THREE.Vector3) => {
    if (!lookCurve) return curve.getTangentAt(u).normalize()
    lookCurve.getPointAt(u, lookTarget)
    curve.getPointAt(Math.min(1, u + 0.05), lookAhead)
    lookTarget.lerp(lookAhead, 0.25 * (1 - u * 0.25))
    const f = lookTarget.clone().sub(pos)
    return f.lengthSq() > 1e-6 ? f.normalize() : curve.getTangentAt(u).normalize()
  }

  const firstPos = curve.getPointAt(0)
  let prevTangent = forwardAt(0, firstPos)
  let prevUp = new THREE.Vector3()
  const firstRight = new THREE.Vector3().crossVectors(prevTangent, worldUp)
  if (firstRight.lengthSq() < 1e-6) firstRight.set(1, 0, 0)
  firstRight.normalize()
  prevUp.crossVectors(firstRight, prevTangent).normalize()

  for (let i = 0; i < count; i++) {
    const u = i / (count - 1)
    const pos = curve.getPointAt(u)
    const tangent = forwardAt(u, pos)
    let up: THREE.Vector3
    if (i === 0) {
      up = prevUp.clone()
    } else {
      q.setFromUnitVectors(prevTangent, tangent)
      up = prevUp.clone().applyQuaternion(q).lerp(worldUp, 0.14).normalize()
    }
    const right = new THREE.Vector3().crossVectors(tangent, up)
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0)
    right.normalize()
    up.crossVectors(right, tangent).normalize()

    frames.push({ u, pos, tangent, right, up })
    prevTangent = tangent
    prevUp = up
  }

  return frames
}
