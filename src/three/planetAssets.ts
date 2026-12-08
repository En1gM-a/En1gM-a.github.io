export const PLANET_SLUGS = ["sugbo", "volta", "calendra", "echo", "ignis", "medica"] as const

export type PlanetSlug = (typeof PLANET_SLUGS)[number]
export type MoonStyle = "rocky" | "icy"

export type PlanetTextureUrls = {
  slug: PlanetSlug
  albedo: string
  normal: string
  clouds: string | null
  hasAlbedoMask: boolean
  moonStyle: MoonStyle
}

type PlanetAssetMeta = {
  hasClouds: boolean
  hasAlbedoMask: boolean
  moonStyle: MoonStyle
}

const PLANET_META: Record<PlanetSlug, PlanetAssetMeta> = {
  sugbo: { hasClouds: true, hasAlbedoMask: true, moonStyle: "rocky" },
  volta: { hasClouds: false, hasAlbedoMask: false, moonStyle: "rocky" },
  calendra: { hasClouds: false, hasAlbedoMask: false, moonStyle: "icy" },
  echo: { hasClouds: false, hasAlbedoMask: false, moonStyle: "icy" },
  ignis: { hasClouds: false, hasAlbedoMask: true, moonStyle: "rocky" },
  medica: { hasClouds: true, hasAlbedoMask: true, moonStyle: "icy" },
}

export function getPlanetTextureUrls(index: number, mobile: boolean): PlanetTextureUrls {
  const n = PLANET_SLUGS.length
  const safe = ((Math.trunc(index) % n) + n) % n
  const slug = PLANET_SLUGS[safe]
  const meta = PLANET_META[slug]
  const suffix = mobile ? "-m.webp" : ".webp"
  const base = `/textures/planets/${slug}`
  return {
    slug,
    albedo: `${base}/albedo${suffix}`,
    normal: `${base}/normal${suffix}`,
    clouds: meta.hasClouds ? `${base}/clouds${suffix}` : null,
    hasAlbedoMask: meta.hasAlbedoMask,
    moonStyle: meta.moonStyle,
  }
}

/** Inverts the 0.02..1.0 safe alpha packing that prevents RGB zeroing on HTMLImageElement fallback. */
export function decodePackedAlpha(rawAlpha: number): number {
  if (!Number.isFinite(rawAlpha)) return 0
  return Math.max(0, Math.min(1, (rawAlpha - 0.02) / 0.98))
}

/** Defers WebP fetching past frame-0 shader warm-up so Steady landing boot downloads 0 KB. */
export function shouldStartDeferredLoad(time: number, queued: boolean, started: boolean): boolean {
  return queued && !started && Number.isFinite(time) && time > 0.05
}

export type OrbitProximityStep = {
  near: boolean
  entered: boolean
  exited: boolean
}

/** Hysteresis proximity gate for Explore Space anime.js orbital approach pulses. */
export function stepOrbitProximity(
  wasNear: boolean,
  dist: number,
  triggerDist: number,
  releaseDist: number,
): OrbitProximityStep {
  if (!Number.isFinite(dist)) return { near: wasNear, entered: false, exited: false }
  if (!wasNear && dist <= triggerDist) return { near: true, entered: true, exited: false }
  if (wasNear && dist >= releaseDist) return { near: false, entered: false, exited: true }
  return { near: wasNear, entered: false, exited: false }
}
