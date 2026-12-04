import { animate, createTimeline } from "animejs"

/**
 * Dual-buffer (color + additive light) miniature pixel-art rocket launchpad
 * diorama for the portfolio's boot loader. Uses pixelfx rendering principles
 * (crisp 180x150 logical pixels, 4x4 Bayer dithering, stepped directional
 * palette ramps, 1-2 frame hero ignition flash, varied smoke/vapor/sparks)
 * with anime.js v4 choreographing fueling, gantry retract, ignition, and liftoff.
 * Zero WebGL context so Three.js galaxy & voyage shader compiles run uncontended.
 */

export type BootPreviewMode = "idle" | "audio" | "silent"

export type BootLaunch = {
  /** Update target load progress (0..1) */
  setProgress: (p: number) => void
  /** Hover/focus feedback while poised in Armed Standby ("audio" warms trench glow; "silent" calms to cryo vapor) */
  setPreviewMode: (mode: BootPreviewMode) => void
  /** Trigger hold-down release + roaring rocket liftoff; resolves once the rocket clears the frame */
  liftoff: () => Promise<void>
  dispose: () => void
}

const W = 180
const H = 150
const PAD_Y = 114
const ROCKET_X = 88

// 4x4 Bayer ordered dither matrix (0..15) for clean retro glow/nebula falloff
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]

type RGB = readonly [number, number, number]

const PAL = {
  outline: [11, 16, 34] as RGB,
  slateDark: [41, 53, 77] as RGB,
  slateMid: [86, 101, 130] as RGB,
  slateLit: [138, 150, 173] as RGB,
  slateTop: [180, 191, 214] as RGB,
  towerDark: [30, 62, 82] as RGB,
  towerMid: [59, 118, 143] as RGB,
  towerLit: [108, 176, 200] as RGB,
  ivoryHi: [248, 250, 252] as RGB,
  ivoryMid: [236, 232, 222] as RGB,
  ivoryShd: [164, 176, 198] as RGB,
  ivoryDeep: [100, 114, 142] as RGB,
  orangeHi: [253, 186, 116] as RGB,
  orangeMid: [249, 115, 22] as RGB,
  orangeShd: [184, 62, 14] as RGB,
  brassHi: [251, 206, 104] as RGB,
  brassMid: [227, 168, 65] as RGB,
  brassShd: [148, 96, 28] as RGB,
  cyanHi: [207, 250, 254] as RGB,
  cyanMid: [103, 232, 249] as RGB,
  cyanShd: [22, 140, 168] as RGB,
  violetMid: [167, 139, 250] as RGB,
  crimson: [244, 63, 94] as RGB,
  signal: [74, 222, 128] as RGB,
  flameCore: [255, 253, 240] as RGB,
  flameYel: [254, 232, 112] as RGB,
  flameOrg: [251, 146, 60] as RGB,
  flameRed: [220, 56, 36] as RGB,
  smokeHi: [232, 238, 248] as RGB,
  smokeMid: [158, 170, 194] as RGB,
  smokeShd: [88, 100, 126] as RGB,
  smokeDeep: [44, 52, 74] as RGB,
} as const

function mulberry32(seed: number) {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Particle = {
  kind: "vapor" | "smoke" | "spark" | "rcs"
  x: number
  y: number
  vx: number
  vy: number
  r: number
  life: number
  maxLife: number
  heat: number
}

type Star = { x: number; y: number; color: RGB; phase: number; speed: number; big: boolean }

export function mountBootLaunch(canvas: HTMLCanvasElement, { reduce }: { reduce: boolean }): BootLaunch | null {
  const ctx = canvas.getContext("2d", { alpha: true })
  if (!ctx) return null
  canvas.width = W
  canvas.height = H
  ctx.imageSmoothingEnabled = false

  // Dual pixel buffers (pixelfx style): crisp RGBA color buffer + additive RGB light buffer
  const img = ctx.createImageData(W, H)
  const color = img.data
  const light = new Float32Array(W * H * 3)

  const rng = mulberry32(19690720)

  // Deep-space starfield pinned behind the launchpad diorama
  const starPalette: RGB[] = [
    [255, 255, 255],
    [186, 222, 255],
    [255, 226, 174],
    [221, 206, 255],
    [255, 174, 146],
  ]
  const stars: Star[] = Array.from({ length: 54 }, () => ({
    x: Math.floor(rng() * (W - 8)) + 4,
    y: Math.floor(rng() * (PAD_Y - 12)) + 4,
    color: starPalette[Math.floor(rng() * starPalette.length)],
    phase: rng() * Math.PI * 2,
    speed: 1.4 + rng() * 2.8,
    big: rng() < 0.2,
  }))

  const particles: Particle[] = []
  let vaporTimer = 0
  let smokeTimer = 0
  let sparkTimer = 0
  let rcsTimer = 0

  // Animated choreography state driven by anime.js v4
  const state = {
    progress: reduce ? 1 : 0,
    armRetract: reduce ? 1 : 0,
    clampOpen: 0,
    rocketY: 0,
    thrust: 0,
    anticipation: 0,
    flash: 0,
    shake: 0,
  }
  const activeAnims = new Set<ReturnType<typeof animate> | ReturnType<typeof createTimeline>>()
  const track = <T extends ReturnType<typeof animate> | ReturnType<typeof createTimeline>>(a: T): T => {
    activeAnims.add(a)
    return a
  }

  let targetProgress = state.progress
  let previewMode: BootPreviewMode = "idle"
  let liftedOff = false
  let stopped = false
  let raf = 0
  let time = 0
  let last = performance.now()

  // ---------------- Pixel Buffer Primitives ----------------

  const setPx = (x: number, y: number, c: RGB, a = 255) => {
    const ix = Math.round(x)
    const iy = Math.round(y)
    if (ix < 0 || ix >= W || iy < 0 || iy >= H) return
    const idx = (iy * W + ix) * 4
    if (a >= 255 || color[idx + 3] === 0) {
      color[idx] = c[0]
      color[idx + 1] = c[1]
      color[idx + 2] = c[2]
      color[idx + 3] = a
      return
    }
    const fa = a / 255
    const inv = 1 - fa
    color[idx] = Math.round(c[0] * fa + color[idx] * inv)
    color[idx + 1] = Math.round(c[1] * fa + color[idx + 1] * inv)
    color[idx + 2] = Math.round(c[2] * fa + color[idx + 2] * inv)
    color[idx + 3] = Math.min(255, Math.round(a + color[idx + 3] * inv))
  }

  const ditherPx = (x: number, y: number, c: RGB, strength: number, alpha = 255) => {
    const ix = Math.round(x)
    const iy = Math.round(y)
    if (ix < 0 || ix >= W || iy < 0 || iy >= H) return
    const threshold = (BAYER4[(iy & 3) * 4 + (ix & 3)] + 0.5) / 16
    if (strength > threshold) setPx(ix, iy, c, alpha)
  }

  const addLight = (x: number, y: number, c: RGB, k: number) => {
    const ix = Math.round(x)
    const iy = Math.round(y)
    if (ix < 0 || ix >= W || iy < 0 || iy >= H) return
    const idx = (iy * W + ix) * 3
    light[idx] += c[0] * k
    light[idx + 1] += c[1] * k
    light[idx + 2] += c[2] * k
  }

  const lightGlow = (cx: number, cy: number, r: number, c: RGB, intensity: number) => {
    const x0 = Math.max(0, Math.floor(cx - r))
    const x1 = Math.min(W - 1, Math.ceil(cx + r))
    const y0 = Math.max(0, Math.floor(cy - r))
    const y1 = Math.min(H - 1, Math.ceil(cy + r))
    const r2 = r * r
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx
        const d2 = dx * dx + dy * dy
        if (d2 >= r2) continue
        const fall = 1 - Math.sqrt(d2) / r
        const k = fall * fall * intensity
        const idx = (y * W + x) * 3
        light[idx] += c[0] * k
        light[idx + 1] += c[1] * k
        light[idx + 2] += c[2] * k
      }
    }
  }

  const fillRect = (x: number, y: number, w: number, h: number, c: RGB, a = 255) => {
    const x0 = Math.round(x)
    const y0 = Math.round(y)
    for (let py = y0; py < y0 + h; py++) {
      for (let px = x0; px < x0 + w; px++) setPx(px, py, c, a)
    }
  }

  const drawLine = (x0: number, y0: number, x1: number, y1: number, c: RGB, a = 255) => {
    let ix0 = Math.round(x0)
    let iy0 = Math.round(y0)
    const ix1 = Math.round(x1)
    const iy1 = Math.round(y1)
    const dx = Math.abs(ix1 - ix0)
    const dy = -Math.abs(iy1 - iy0)
    const sx = ix0 < ix1 ? 1 : -1
    const sy = iy0 < iy1 ? 1 : -1
    let err = dx + dy
    while (true) {
      setPx(ix0, iy0, c, a)
      if (ix0 === ix1 && iy0 === iy1) break
      const e2 = 2 * err
      if (e2 >= dy) {
        err += dy
        ix0 += sx
      }
      if (e2 <= dx) {
        err += dx
        iy0 += sy
      }
    }
  }

  const fillDisc = (cx: number, cy: number, r: number, c: RGB, a = 255) => {
    const x0 = Math.floor(cx - r)
    const x1 = Math.ceil(cx + r)
    const y0 = Math.floor(cy - r)
    const y1 = Math.ceil(cy + r)
    const r2 = r * r
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx
        if (dx * dx + dy * dy <= r2) setPx(x, y, c, a)
      }
    }
  }

  /** Lit volumetric smoke/vapor puff: top-left lit rim, cool underside, soft alpha (never checkerboard) */
  const drawPuff = (p: Particle, ox: number, oy: number) => {
    const t = p.life / p.maxLife
    const fade = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85
    const r = Math.max(1.2, p.r * (0.75 + t * 0.65))
    const cx = p.x + ox
    const cy = p.y + oy
    const x0 = Math.max(0, Math.floor(cx - r))
    const x1 = Math.min(W - 1, Math.ceil(cx + r))
    const y0 = Math.max(0, Math.floor(cy - r))
    const y1 = Math.min(H - 1, Math.ceil(cy + r))
    const r2 = r * r
    const alpha = Math.round(Math.min(1, fade) * (p.kind === "vapor" ? 165 : p.kind === "rcs" ? 190 : 230))
    if (alpha <= 6) return

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx
        const d2 = dx * dx + dy * dy
        if (d2 > r2) continue
        const nd = Math.sqrt(d2) / r
        // Directional top-left lighting (-0.6, -0.8) + warm underside bounce during ignition
        const lit = (-dx * 0.6 - dy * 0.8) / Math.max(1, r)
        let col: RGB
        if (p.kind === "vapor" || p.kind === "rcs") {
          col = lit > 0.2 ? PAL.cyanHi : lit > -0.25 ? PAL.cyanMid : PAL.cyanShd
        } else if (p.heat > 0.35 && dy > 0 && nd < 0.85) {
          col = p.heat > 0.65 ? PAL.flameOrg : PAL.orangeHi
        } else {
          col = lit > 0.25 ? PAL.smokeHi : lit > -0.18 ? PAL.smokeMid : lit > -0.52 ? PAL.smokeShd : PAL.smokeDeep
        }
        setPx(x, y, col, nd > 0.78 ? Math.round(alpha * 0.55) : alpha)
      }
    }
    if (p.heat > 0.35) lightGlow(cx, cy, r * 1.4, PAL.flameOrg, 0.16 * p.heat * fade)
  }

  // ---------------- Scene Layer Drawing ----------------

  const drawSky = () => {
    // Organic squared-falloff dithered deep-space nebula mist (no hard circular edge)
    for (let y = 14; y < PAD_Y + 4; y++) {
      for (let x = 10; x < W - 10; x++) {
        const nx = (x - W * 0.5) / (W * 0.45)
        const ny = (y - 68) / 54
        const dist = Math.sqrt(nx * nx + ny * ny)
        if (dist >= 1.0) continue
        const fall = (1 - dist) * (1 - dist)
        const wave = Math.sin(x * 0.05 + y * 0.035) * 0.5 + 0.5
        const strength = fall * (0.24 + 0.24 * wave)
        const bandCol: RGB = x + y * 0.45 > 122 ? [30, 22, 68] : [14, 46, 72]
        ditherPx(x, y, bandCol, strength, 165)
      }
    }

    // Crisp multi-colored twinkling stars
    for (const s of stars) {
      const tw = reduce ? 0.85 : 0.45 + 0.55 * Math.sin(time * s.speed + s.phase)
      const a = Math.round(115 + 140 * tw)
      setPx(s.x, s.y, s.color, a)
      if (s.big && tw > 0.65) {
        const dimA = Math.round(a * 0.55)
        setPx(s.x - 1, s.y, s.color, dimA)
        setPx(s.x + 1, s.y, s.color, dimA)
        setPx(s.x, s.y - 1, s.color, dimA)
        setPx(s.x, s.y + 1, s.color, dimA)
        addLight(s.x, s.y, s.color, 0.32 * tw)
      }
    }

    // Miniature ringed planet top-right with true curved elliptical pixel ring
    const mx = 148
    const my = 26
    const tiltCos = Math.cos(-0.28)
    const tiltSin = Math.sin(-0.28)
    const plotRing = (front: boolean) => {
      for (let step = 0; step < 56; step++) {
        const a = (step / 56) * Math.PI * 2
        if (front ? Math.sin(a) < 0 : Math.sin(a) >= 0) continue
        const ex = Math.cos(a) * 12.5
        const ey = Math.sin(a) * 3.4
        const rx = mx + ex * tiltCos - ey * tiltSin
        const ry = my + ex * tiltSin + ey * tiltCos
        const col = front ? (step % 4 === 0 ? PAL.cyanHi : PAL.cyanMid) : PAL.violetMid
        setPx(rx, ry, col, front ? 220 : 155)
      }
    }
    plotRing(false)
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -6; dx <= 6; dx++) {
        if (dx * dx + dy * dy > 36) continue
        const shade = -dx * 0.65 - dy * 0.55
        const col = shade > 2.4 ? PAL.ivoryHi : shade > 0.1 ? PAL.slateTop : shade > -2.2 ? PAL.slateMid : PAL.slateDark
        setPx(mx + dx, my + dy, col)
      }
    }
    plotRing(true)
    lightGlow(mx, my, 11, PAL.violetMid, 0.12)
  }

  const drawLaunchpad = (ox: number, oy: number) => {
    const px = ox
    const py = oy

    // Floating sculpted lunar slate pad cutout (irregular chamfered island, matching Orbital Outpost deck)
    for (let row = 0; row < 20; row++) {
      const y = PAD_Y + row + py
      const inset = row < 3 ? (3 - row) * 4 : row > 12 ? (row - 12) * 5 : 0
      const x0 = 20 + inset + px
      const x1 = W - 20 - inset + px
      const isTrench = row >= 1 && row <= 11
      for (let x = x0; x <= x1; x++) {
        // Recessed blast trench under the rocket engine
        if (isTrench && x >= ROCKET_X - 15 + px && x <= ROCKET_X + 15 + px) {
          const trenchCol = row < 4 ? PAL.outline : row < 8 ? [20, 26, 44] as RGB : PAL.slateDark
          setPx(x, y, trenchCol)
          continue
        }
        let col: RGB
        if (row === 0 || x === x0 || x === x1 || row === 19) col = PAL.outline
        else if (row <= 2) col = PAL.slateTop
        else if (row <= 9) col = (x - px) % 18 === 0 || row === 5 ? PAL.slateDark : PAL.slateLit
        else if (row <= 14) col = PAL.slateMid
        else col = PAL.slateDark
        setPx(x, y, col)
      }
    }

    // Crisp amber/navy caution hazard stripes flanking the blast trench
    for (let i = 0; i < 16; i++) {
      const stripe = ((i >> 1) & 1) === 0 ? PAL.brassMid : PAL.outline
      setPx(ROCKET_X - 33 + i + px, PAD_Y + 3 + py, stripe)
      setPx(ROCKET_X - 33 + i + px, PAD_Y + 4 + py, stripe)
      setPx(ROCKET_X + 18 + i + px, PAD_Y + 3 + py, stripe)
      setPx(ROCKET_X + 18 + i + px, PAD_Y + 4 + py, stripe)
    }

    // Concrete blast deflector wedges inside the trench
    for (let r = 0; r < 6; r++) {
      drawLine(ROCKET_X - 14 + px, PAD_Y + 11 - r + py, ROCKET_X - 4 - r + px, PAD_Y + 11 + py, PAL.slateMid)
      drawLine(ROCKET_X + 14 + px, PAD_Y + 11 - r + py, ROCKET_X + 4 + r + px, PAD_Y + 11 + py, PAL.slateMid)
    }

    // Left cryo LOX spherical storage tank cleanly separated from the floodlight pylon
    const tx = 34 + px
    const ty = PAD_Y - 7 + py
    drawLine(tx - 4, ty + 4, tx - 6, PAD_Y + 2 + py, PAL.slateDark)
    drawLine(tx + 4, ty + 4, tx + 6, PAD_Y + 2 + py, PAL.slateDark)
    drawLine(tx, ty + 5, tx, PAD_Y + 2 + py, PAL.slateMid)
    // Cryo feed pipe across pad deck
    fillRect(tx + 6, PAD_Y - 2 + py, ROCKET_X - 24 - (tx + 6), 2, PAL.slateLit)
    fillRect(tx + 6, PAD_Y + py, ROCKET_X - 24 - (tx + 6), 1, PAL.outline)
    // Tank sphere with crisp top-left highlight & cyan frost stripe
    for (let dy = -7; dy <= 7; dy++) {
      for (let dx = -7; dx <= 7; dx++) {
        const d2 = dx * dx + dy * dy
        if (d2 > 52) continue
        if (d2 > 39) {
          setPx(tx + dx, ty + dy, PAL.outline)
        } else if (dy === 0 || dy === 1) {
          setPx(tx + dx, ty + dy, dx < 2 ? PAL.cyanHi : PAL.cyanMid)
        } else {
          const lit = -dx * 0.65 - dy * 0.75
          setPx(tx + dx, ty + dy, lit > 3.0 ? PAL.ivoryHi : lit > 0.2 ? PAL.slateTop : lit > -2.6 ? PAL.slateLit : PAL.slateMid)
        }
      }
    }

    // Twin launchpad floodlight pylons (positioned clear of the cryo tank & gantry) + dithered light cones
    const floodOn = 0.35 + Math.min(1, state.progress * 1.6) * 0.65
    for (const [fxOffset, dir] of [
      [-37, -1],
      [51, 1],
    ] as const) {
      const fx = ROCKET_X + fxOffset + px
      const fy = PAD_Y - 19 + py
      fillRect(fx - 1, fy, 2, 21, dir < 0 ? PAL.slateLit : PAL.slateMid)
      fillRect(fx - 2, fy - 2, 4, 3, PAL.outline)
      fillRect(fx - 1, fy - 1, 2, 1, PAL.cyanHi)
      lightGlow(fx, fy - 1, 7, PAL.cyanMid, 0.32 * floodOn)
      for (let step = 2; step < 30; step += 2) {
        const bx = fx - dir * step
        const by = fy - step * 0.82
        const spread = 1 + step * 0.14
        for (let s = -spread; s <= spread; s++) {
          ditherPx(bx, by + s, PAL.cyanHi, (1 - step / 32) * 0.2 * floodOn, 90)
        }
      }
    }

    // Steel launch table pedestals under the rocket
    fillRect(ROCKET_X - 18 + px, PAD_Y - 4 + py, 6, 8, PAL.towerDark)
    fillRect(ROCKET_X - 17 + px, PAD_Y - 4 + py, 2, 7, PAL.towerLit)
    fillRect(ROCKET_X + 12 + px, PAD_Y - 4 + py, 6, 8, PAL.towerDark)
    fillRect(ROCKET_X + 13 + px, PAD_Y - 4 + py, 2, 7, PAL.towerMid)

    // Hold-down clamps (hinge open outward on liftoff!)
    const swing = state.clampOpen * 1.15
    for (const side of [-1, 1]) {
      const hx = ROCKET_X + side * 14 + px
      const hy = PAD_Y - 4 + py
      const ang = side < 0 ? -0.45 - swing : Math.PI + 0.45 + swing
      const tipX = hx + Math.cos(ang) * 7
      const tipY = hy + Math.sin(ang) * 7
      drawLine(hx, hy, tipX, tipY, PAL.brassHi)
      drawLine(hx, hy + 1, tipX, tipY + 1, PAL.brassShd)
    }
  }

  const drawGantry = (ox: number, oy: number) => {
    const gx = 113 + ox
    const topY = 34 + oy
    const botY = PAD_Y + 2 + oy
    const gw = 17

    // Base plinth
    fillRect(gx - 2, botY - 4, gw + 4, 6, PAL.outline)
    fillRect(gx - 1, botY - 3, gw + 2, 4, PAL.towerDark)
    fillRect(gx - 1, botY - 3, 5, 4, PAL.towerMid)

    // Vertical main steel columns (directional top-left lighting)
    fillRect(gx - 1, topY, 4, botY - topY, PAL.outline)
    fillRect(gx, topY + 1, 2, botY - topY - 2, PAL.towerLit)
    fillRect(gx + gw - 3, topY, 4, botY - topY, PAL.outline)
    fillRect(gx + gw - 2, topY + 1, 2, botY - topY - 2, PAL.towerMid)

    // Horizontal decks & X-truss cross-bracing
    const bayH = 13
    for (let y = topY; y < botY - 6; y += bayH) {
      fillRect(gx, y, gw, 2, PAL.towerLit)
      fillRect(gx, y + 2, gw, 1, PAL.outline)
      drawLine(gx + 2, y + 2, gx + gw - 3, Math.min(botY - 4, y + bayH), PAL.towerMid)
      drawLine(gx + gw - 3, y + 2, gx + 2, Math.min(botY - 4, y + bayH), PAL.towerDark)
    }

    // Lightning mast & blinking crimson aviation beacon on top
    const mastX = gx + Math.floor(gw / 2)
    fillRect(mastX - 1, topY - 15, 2, 15, PAL.slateLit)
    setPx(mastX, topY - 16, PAL.ivoryHi)
    const beaconOn = reduce ? true : liftedOff ? true : Math.sin(time * 5.2) > -0.15
    const beaconCol = liftedOff ? PAL.signal : PAL.crimson
    if (beaconOn) {
      fillRect(mastX - 1, topY - 17, 2, 2, PAL.ivoryHi)
      lightGlow(mastX, topY - 16, 10, beaconCol, 0.55)
    } else {
      setPx(mastX, topY - 16, PAL.slateMid)
    }

    // Articulated umbilical swing arms (retract smoothly as progress climbs 35% -> 72%)
    const retract = state.armRetract
    const arms = [
      { y: 58 + oy, len: 18, padCol: PAL.cyanMid }, // Upper avionics/crew access arm
      { y: 84 + oy, len: 16, padCol: PAL.orangeMid }, // Lower cryo fuel umbilical arm
    ]
    for (const arm of arms) {
      const ang = retract * 1.18 // swings upward toward tower
      const ex = gx - Math.cos(ang) * arm.len
      const ey = arm.y - Math.sin(ang) * arm.len
      drawLine(gx, arm.y - 1, ex, ey - 1, PAL.outline)
      drawLine(gx, arm.y, ex, ey, PAL.towerLit)
      drawLine(gx, arm.y + 1, ex, ey + 1, PAL.towerDark)
      fillRect(ex - 1, ey - 1, 3, 3, arm.padCol)
      // Tiny status indicator LED at arm joint
      setPx(gx + 1, arm.y, retract > 0.75 ? PAL.signal : PAL.brassHi)
    }
  }

  const drawRocket = (ox: number, oy: number) => {
    // Crisp 1px micro-vibration during main engine ignition & hold-down
    const vib = !reduce && state.thrust > 0.25 && !liftedOff ? (Math.sin(time * 75) > 0 ? 1 : -1) : 0
    const cx = ROCKET_X + ox + vib
    const baseY = Math.round(PAD_Y - 4 + state.rocketY + oy)
    if (baseY < -20) return

    // 1. Swept stabilizing fins (left lit, right shaded, mission-orange wingtips)
    for (let i = 0; i < 14; i++) {
      const y = baseY - 17 + i
      const spread = Math.floor(i * 0.68) + 1
      // Left fin
      setPx(cx - 8 - spread, y, PAL.outline)
      for (let k = 1; k < spread; k++) {
        setPx(cx - 8 - k, y, k > spread - 3 ? PAL.orangeHi : k > spread - 5 ? PAL.orangeMid : PAL.slateTop)
      }
      // Right fin
      setPx(cx + 8 + spread, y, PAL.outline)
      for (let k = 1; k < spread; k++) {
        setPx(cx + 8 + k, y, k > spread - 3 ? PAL.orangeMid : k > spread - 5 ? PAL.orangeShd : PAL.slateMid)
      }
    }

    // 2. Main rocket fuselage (height ~74px: nose cone + crew fairing + core booster)
    const topY = baseY - 76
    // Nose spire
    for (let y = topY - 7; y < topY; y++) setPx(cx, y, PAL.ivoryHi)
    setPx(cx, topY - 8, PAL.cyanHi)

    for (let dy = 0; dy <= 72; dy++) {
      const y = topY + dy
      if (y < -4 || y >= H) continue
      // Tapered ogive nosecone (dy 0..17), sleek cylindrical body (dy 18..72)
      let halfW: number
      if (dy < 18) halfW = Math.max(1, Math.round(Math.pow(dy / 18, 0.72) * 7.5))
      else halfW = 8

      // Left and right 1px silhouette outlines
      setPx(cx - halfW - 1, y, PAL.outline)
      setPx(cx + halfW + 1, y, PAL.outline)

      // Determine horizontal fuselage band material
      const isNoseTip = dy < 8
      const isOrangeStripe = (dy >= 24 && dy <= 28) || (dy >= 63 && dy <= 66)
      const isInterstage = dy >= 36 && dy <= 39
      const isSkirt = dy >= 69

      for (let dx = -halfW; dx <= halfW; dx++) {
        const u = halfW > 0 ? dx / halfW : 0 // -1 left (lit) .. +1 right (shadow)
        let col: RGB
        if (isNoseTip || isOrangeStripe) {
          col = u < -0.35 ? PAL.orangeHi : u < 0.38 ? PAL.orangeMid : PAL.orangeShd
        } else if (isInterstage || isSkirt) {
          col = u < -0.35 ? PAL.slateLit : u < 0.35 ? PAL.slateMid : PAL.slateDark
        } else {
          col = u < -0.52 ? PAL.ivoryHi : u < 0.18 ? PAL.ivoryMid : u < 0.62 ? PAL.ivoryShd : PAL.ivoryDeep
        }
        // Subtle vertical structural seam
        if (!isNoseTip && !isInterstage && !isSkirt && dx === 2 && dy > 20 && dy < 68 && dy % 3 !== 0) {
          col = PAL.ivoryShd
        }
        setPx(cx + dx, y, col)
      }
    }

    // 3. Center stabilizing fin ridge
    fillRect(cx - 1, baseY - 14, 2, 12, PAL.slateDark)
    fillRect(cx - 1, baseY - 14, 1, 11, PAL.slateTop)

    // 4. Glowing cyan crew capsule porthole window
    const wy = topY + 20
    if (wy > 2 && wy < H - 4) {
      fillDisc(cx, wy, 3.2, PAL.outline)
      fillDisc(cx, wy, 2.2, PAL.cyanShd)
      setPx(cx - 1, wy - 1, PAL.ivoryHi)
      setPx(cx, wy - 1, PAL.cyanHi)
      setPx(cx - 1, wy, PAL.cyanMid)
      setPx(cx, wy, PAL.cyanMid)
      lightGlow(cx, wy, 7, PAL.cyanMid, 0.28)
    }

    // 5. Gimballed rocket engine bell below the skirt
    for (let r = 0; r < 6; r++) {
      const y = baseY - 2 + r
      const hw = 3 + Math.floor(r * 0.65)
      setPx(cx - hw - 1, y, PAL.outline)
      setPx(cx + hw + 1, y, PAL.outline)
      for (let dx = -hw; dx <= hw; dx++) {
        const col = r === 5 && state.thrust > 0.1 ? PAL.flameOrg : dx < -1 ? PAL.slateLit : dx < 2 ? PAL.slateMid : PAL.slateDark
        setPx(cx + dx, y, col)
      }
    }
  }

  /** Multi-tiered pixel-art rocket exhaust plume (hard stepped flame ramps + additive engine glow) */
  const drawPlume = (ox: number, oy: number) => {
    const cx = ROCKET_X + ox
    const nozzleY = Math.round(PAD_Y + state.rocketY + oy)
    const floorY = PAD_Y + 9 + oy

    // Subtle pre-ignition trench glow & acoustic pulse when hovering "Launch with Audio" in Armed Standby
    if (!liftedOff && state.anticipation > 0.04) {
      const pulse = 0.72 + 0.28 * Math.sin(time * 5.2)
      const a = state.anticipation * pulse
      lightGlow(cx, nozzleY + 4, 15 + a * 12, PAL.flameOrg, 0.24 * a)
      lightGlow(cx, nozzleY + 2, 9 + a * 6, PAL.flameYel, 0.2 * a)
      if (previewMode === "audio") {
        // Gentle expanding cyan-violet acoustic wave ring echoing silently around the pad
        const wave = (time * 0.9) % 1
        const ringR = 14 + wave * 34
        const fade = (1 - wave) * (1 - wave) * state.anticipation
        for (let k = 0; k < 28; k++) {
          const ang = (k / 28) * Math.PI * 2
          const px = cx + Math.cos(ang) * ringR
          const py = nozzleY - 22 + Math.sin(ang) * ringR * 0.55
          if (py < PAD_Y + 2) addLight(px, py, k % 2 === 0 ? PAL.cyanMid : PAL.violetMid, 0.42 * fade)
        }
      }
    } else if (!liftedOff && previewMode === "silent" && state.progress > 0.9) {
      lightGlow(cx, nozzleY + 3, 18, PAL.cyanMid, 0.14)
    }

    if (state.thrust <= 0.04) return
    const power = state.thrust
    const flicker = reduce ? 0 : Math.sin(time * 42) * 3.5 + Math.cos(time * 67) * 2
    const maxLen = Math.round((16 + power * 42 + flicker) * (liftedOff ? 1.45 : 1))

    for (let dy = 0; dy < maxLen; dy++) {
      const y = nozzleY + dy
      if (y < 0 || y >= H) continue
      // Confine flame above trench floor while clamped on pad; stretch freely during liftoff!
      if (!liftedOff && y > floorY) break
      const t = dy / Math.max(1, maxLen)
      const mach = Math.sin(dy * 0.55 - time * 32) * (1 - t) * 1.4
      const halfW = Math.max(1, Math.round((5.2 + power * 2.8) * (1 - t * 0.65) + mach))

      for (let dx = -halfW; dx <= halfW; dx++) {
        const u = Math.abs(dx) / Math.max(1, halfW)
        const heat = (1 - t * 0.85) * (1 - u * 0.72)
        if (heat < 0.12) continue
        const col =
          heat > 0.72
            ? PAL.flameCore
            : heat > 0.5
              ? PAL.flameYel
              : heat > 0.3
                ? PAL.flameOrg
                : PAL.flameRed
        setPx(cx + dx, y, col)
      }
    }

    // Additive light illumination under the rocket & inside the flame trench
    lightGlow(cx, Math.min(floorY, nozzleY + 7), 22 + power * 18, PAL.flameOrg, 0.36 * power)
    lightGlow(cx, Math.min(floorY, nozzleY + 4), 12 + power * 8, PAL.flameYel, 0.3 * power)
    if (liftedOff) {
      // Subtle cyan-violet Mach shock diamonds / plasma ionization halo during high-thrust liftoff
      lightGlow(cx, nozzleY + 14, 18, PAL.cyanMid, 0.24 * power)
    }
  }

  const spawnParticles = (dt: number) => {
    const rocketBaseY = PAD_Y - 4 + state.rocketY

    // 1. Cryo LOX vapor venting continuously before liftoff (keeps Armed Standby vividly alive)
    if (!liftedOff) {
      vaporTimer += dt
      const rate = previewMode === "silent" ? 0.075 : 0.095
      while (vaporTimer >= rate) {
        vaporTimer -= rate
        const ventX = ROCKET_X + 9
        const ventY = 83
        particles.push({
          kind: "vapor",
          x: ventX + (rng() - 0.5) * 2,
          y: ventY + (rng() - 0.5) * 2,
          vx: 8 + rng() * 14,
          vy: -4 - rng() * 9,
          r: 2.2 + rng() * 2.2,
          life: 0,
          maxLife: 0.7 + rng() * 0.65,
          heat: 0,
        })
      }
    }

    // 1b. Occasional warm pre-ignition spark wisps when hovering "Launch with Audio"
    if (!liftedOff && state.anticipation > 0.45) {
      sparkTimer += dt * state.anticipation * 0.95
      while (sparkTimer >= 0.085) {
        sparkTimer -= 0.085
        const side = rng() < 0.5 ? -1 : 1
        particles.push({
          kind: "spark",
          x: ROCKET_X + (rng() - 0.5) * 8,
          y: PAD_Y + 4,
          vx: side * (12 + rng() * 24),
          vy: -14 - rng() * 24,
          r: 1,
          life: 0,
          maxLife: 0.25 + rng() * 0.28,
          heat: 1,
        })
      }
    }

    // 2. Brief crisp RCS cold-gas thruster puffs during guidance check (38% -> 72%)
    if (!liftedOff && state.progress > 0.38 && state.progress < 0.74) {
      rcsTimer += dt
      if (rcsTimer > 0.42) {
        rcsTimer = 0
        const side = rng() < 0.5 ? -1 : 1
        for (let i = 0; i < 4; i++) {
          particles.push({
            kind: "rcs",
            x: ROCKET_X + side * 8,
            y: rocketBaseY - 54 + (rng() - 0.5) * 2,
            vx: side * (22 + rng() * 20),
            vy: (rng() - 0.5) * 7,
            r: 1.5 + rng() * 1.4,
            life: 0,
            maxLife: 0.22 + rng() * 0.16,
            heat: 0,
          })
        }
      }
    }

    // 3. Rolling blast-trench smoke billows & sparks once main engine ignites
    if (state.thrust > 0.12) {
      smokeTimer += dt * (0.75 + state.thrust * 3.1)
      while (smokeTimer >= 0.036) {
        smokeTimer -= 0.036
        const side = rng() < 0.5 ? -1 : 1
        const onPad = rocketBaseY > PAD_Y - 52
        // Wide billowing trench clouds shooting symmetrically left/right + swirling turbulent launch wake
        particles.push({
          kind: "smoke",
          x: ROCKET_X + (onPad ? side * (4 + rng() * 14) : (rng() - 0.5) * 16),
          y: onPad ? PAD_Y + 4 + (rng() - 0.5) * 5 : Math.min(PAD_Y + 6, rocketBaseY + 18 + rng() * 22),
          vx: onPad ? side * (24 + rng() * 40) : (rng() - 0.5) * 34,
          vy: onPad ? -2 - rng() * 15 : 8 + rng() * 20,
          r: onPad ? 4.4 + rng() * 4.8 : 3.2 + rng() * 3.6,
          life: 0,
          maxLife: 0.72 + rng() * 0.65,
          heat: 0.5 + rng() * 0.48,
        })
      }

      sparkTimer += dt * (0.65 + state.thrust * 3.4)
      while (sparkTimer >= 0.024) {
        sparkTimer -= 0.024
        const side = rng() < 0.5 ? -1 : 1
        particles.push({
          kind: "spark",
          x: ROCKET_X + (rng() - 0.5) * 12,
          y: Math.min(PAD_Y + 6, rocketBaseY + 8),
          vx: side * (28 + rng() * 64),
          vy: -18 - rng() * 52,
          r: 1,
          life: 0,
          maxLife: 0.3 + rng() * 0.38,
          heat: 1,
        })
      }
    }
  }

  const stepParticles = (dt: number) => {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]
      p.life += dt
      if (p.life >= p.maxLife) {
        particles.splice(i, 1)
        continue
      }
      p.x += p.vx * dt
      p.y += p.vy * dt
      if (p.kind === "smoke") {
        p.vx *= 1 - Math.min(1, dt * 1.9)
        p.vy -= 14 * dt // buoyant smoke curls gently upward as it clears the pad
        p.heat = Math.max(0, p.heat - dt * 1.15)
      } else if (p.kind === "vapor") {
        p.vx *= 1 - Math.min(1, dt * 1.2)
        p.vy -= 5 * dt
      } else if (p.kind === "spark") {
        p.vy += 88 * dt // ballistic ember arc
      }
    }
  }

  const renderFrame = (dt: number) => {
    // Clear both buffers
    color.fill(0)
    light.fill(0)

    if (!reduce) {
      // Smoothly converge progress & drive gantry arm retraction; main-engine ignition waits for the Launch click
      state.progress += (targetProgress - state.progress) * Math.min(1, dt * 7)
      const targetArm = Math.min(1, Math.max(0, (state.progress - 0.32) / 0.38))
      state.armRetract += (targetArm - state.armRetract) * Math.min(1, dt * 6)

      if (!liftedOff) {
        const targetAnticipation =
          state.progress < 0.92 ? 0 : previewMode === "audio" ? 1 : previewMode === "silent" ? 0 : 0.16
        state.anticipation += (targetAnticipation - state.anticipation) * Math.min(1, dt * 7)
        // Subtle tactile micro-shimmer only while hovering Launch with Audio
        const hoverShake = previewMode === "audio" && state.progress >= 0.92 ? 0.32 : 0
        state.shake += (hoverShake - state.shake) * Math.min(1, dt * 8)
      }
      spawnParticles(dt)
      stepParticles(dt)
    }

    // Crisp integer pixel camera shake on ignition & liftoff
    const shakeX = !reduce && state.shake > 0.05 ? Math.round((Math.sin(time * 95) * 0.7 + (rng() - 0.5) * 0.6) * state.shake) : 0
    const shakeY = !reduce && state.shake > 0.05 ? Math.round(Math.cos(time * 82) * state.shake * 0.75) : 0

    // Layer order: sky -> back smoke -> pad -> gantry -> plume -> rocket -> front sparks & vapor -> hero flash
    drawSky()
    for (const p of particles) {
      if (p.kind === "smoke" && p.y > PAD_Y - 2) drawPuff(p, shakeX, shakeY)
    }
    drawLaunchpad(shakeX, shakeY)
    drawGantry(shakeX, shakeY)
    drawPlume(shakeX, shakeY)
    drawRocket(shakeX, shakeY)

    for (const p of particles) {
      if (p.kind === "smoke" && p.y <= PAD_Y - 2) drawPuff(p, shakeX, shakeY)
      else if (p.kind === "vapor" || p.kind === "rcs") drawPuff(p, shakeX, shakeY)
      else if (p.kind === "spark") {
        const hot = p.life / p.maxLife < 0.45
        const col = hot ? PAL.flameCore : PAL.flameOrg
        setPx(p.x + shakeX, p.y + shakeY, col)
        addLight(p.x + shakeX, p.y + shakeY, PAL.flameYel, 0.55)
      }
    }

    // 1-2 frame white-gold hero ignition flash burst inside the trench
    if (state.flash > 0.02) {
      const fx = ROCKET_X + shakeX
      const fy = PAD_Y + 1 + shakeY
      if (state.flash > 0.5) fillDisc(fx, fy, 8 * state.flash, PAL.flameCore, 235)
      lightGlow(fx, fy, 36 * state.flash, PAL.flameYel, 0.75 * state.flash)
      lightGlow(fx, fy, 54 * state.flash, PAL.cyanHi, 0.25 * state.flash)
    }

    // Composite additive light buffer over crisp color buffer (pixelfx dual-buffer composite)
    for (let i = 0, p4 = 0, p3 = 0; i < W * H; i++, p4 += 4, p3 += 3) {
      const lr = light[p3]
      const lg = light[p3 + 1]
      const lb = light[p3 + 2]
      if (lr === 0 && lg === 0 && lb === 0) continue
      const a = color[p4 + 3]
      if (a > 0) {
        color[p4] = Math.min(255, Math.round(color[p4] + lr))
        color[p4 + 1] = Math.min(255, Math.round(color[p4 + 1] + lg))
        color[p4 + 2] = Math.min(255, Math.round(color[p4 + 2] + lb))
      } else {
        // Luminous glow hovering cleanly over transparent void space
        const peak = Math.max(lr, lg, lb)
        if (peak > 2) {
          const ga = Math.min(255, Math.round(peak))
          color[p4] = Math.min(255, Math.round((lr / peak) * 255))
          color[p4 + 1] = Math.min(255, Math.round((lg / peak) * 255))
          color[p4 + 2] = Math.min(255, Math.round((lb / peak) * 255))
          color[p4 + 3] = ga
        }
      }
    }

    ctx.putImageData(img, 0, 0)
  }

  // Paint initial static frame immediately (and pre-seed a couple of subtle cryo puffs in reduced motion)
  if (reduce) {
    particles.push(
      { kind: "vapor", x: ROCKET_X + 13, y: 81, vx: 0, vy: 0, r: 3.1, life: 0.25, maxLife: 1, heat: 0 },
      { kind: "vapor", x: ROCKET_X + 19, y: 78, vx: 0, vy: 0, r: 2.6, life: 0.48, maxLife: 1, heat: 0 },
      { kind: "smoke", x: ROCKET_X - 18, y: PAD_Y + 3, vx: 0, vy: 0, r: 4.5, life: 0.2, maxLife: 1, heat: 0.5 },
      { kind: "smoke", x: ROCKET_X + 18, y: PAD_Y + 3, vx: 0, vy: 0, r: 4.5, life: 0.2, maxLife: 1, heat: 0.5 },
    )
    renderFrame(0)
  } else {
    renderFrame(0)
    const loop = (now: number) => {
      if (stopped) return
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000))
      last = now
      time += dt
      renderFrame(dt)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
  }

  return {
    setProgress: (p) => {
      targetProgress = Math.max(0, Math.min(1, p))
    },
    setPreviewMode: (mode) => {
      previewMode = mode
    },
    liftoff: () => {
      if (liftedOff) return Promise.resolve()
      liftedOff = true
      if (reduce) return Promise.resolve()

      // Seed a lush symmetrical burst of rolling launchpad blast clouds & sparks
      for (let i = 0; i < 20; i++) {
        const side = i % 2 === 0 ? -1 : 1
        particles.push({
          kind: "smoke",
          x: ROCKET_X + side * (2 + rng() * 18),
          y: PAD_Y + 3 + (rng() - 0.5) * 6,
          vx: side * (28 + rng() * 52),
          vy: -4 - rng() * 20,
          r: 4.5 + rng() * 5.2,
          life: 0,
          maxLife: 0.78 + rng() * 0.6,
          heat: 0.85,
        })
      }

      return new Promise<void>((resolve) => {
        const tl = track(createTimeline({ onComplete: () => resolve() }))
        // Cold-start hero ignition flash + pad shockwave + plume surge -> clamp release -> accelerating climb past tower
        tl.add(state, { armRetract: 1, duration: 100, ease: "outQuad" }, 0)
          .add(state, { flash: [1, 0], duration: 180, ease: "outExpo" }, 0)
          .add(state, { shake: [2.8, 0], duration: 400, ease: "outQuad" }, 0)
          .add(state, { thrust: [0.55, 1.5], duration: 160, ease: "outQuad" }, 0)
          .add(state, { clampOpen: 1, duration: 150, ease: "outBack(1.8)" }, 70)
          .add(state, { rocketY: -158, duration: 720, ease: "inExpo" }, 90)
      })
    },
    dispose: () => {
      stopped = true
      cancelAnimationFrame(raf)
      activeAnims.forEach((a) => a.cancel())
      activeAnims.clear()
    },
  }
}
