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
  const finite = Number.isFinite(index) ? Math.trunc(index) : 0
  const safe = ((finite % n) + n) % n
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

/** Inverts the Safari/iOS-safe 0.50..1.0 alpha packing that preserves >=7-bit RGB under WebKit CGImage premultiply. */
export function decodePackedAlpha(rawAlpha: number): number {
  if (!Number.isFinite(rawAlpha)) return 0
  return Math.max(0, Math.min(1, (rawAlpha - 0.5) / 0.5))
}

/** Defers WebP fetching past frame-0 shader warm-up so Steady landing boot downloads 0 KB. */
export function shouldStartDeferredLoad(time: number, queued: boolean, started: boolean): boolean {
  return queued && !started && Number.isFinite(time) && time > 0.05
}

/** Throttles GPU texture binding/upload to strictly 1 ready planet pack per animation frame. */
export function claimFrameUploadSlot(lastUploadedTime: number, currentTime: number): boolean {
  if (!Number.isFinite(currentTime)) return false
  if (lastUploadedTime < 0) return true
  return Math.abs(currentTime - lastUploadedTime) > 1e-4
}

/** Bypasses createImageBitmap on Safari/iOS WebKit where premultiplyAlpha:"none" can be ignored during WebGL upload. */
export function shouldPreferImageBitmap(userAgent: string): boolean {
  if (!userAgent) return true
  const isAppleWebKit = /AppleWebKit/i.test(userAgent) && !/Chrome|Chromium|Edg|OPR|Android|Firefox|FxiOS/i.test(userAgent)
  const isIOS = /iPhone|iPad|iPod/i.test(userAgent)
  return !(isAppleWebKit || isIOS)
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
