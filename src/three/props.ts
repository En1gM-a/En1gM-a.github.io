import * as THREE from "three"
import { createAstronaut } from "./astronaut"
import { galaxyBus } from "./bus"
import { quadVertex } from "./nebula"

/**
 * Pass 2 — Foreground cockpit layer rendered after a depth clear on the shared WebGLRenderer.
 * Owns an isolated Scene + origin-fixed PerspectiveCamera + dedicated hero shadow/key/rim lights
 * so the NASA EVA astronaut keeps exact visor reflections and soft self-shadows without double-lighting
 * or colliding with the world-space asteroid/nebula corridor.
 */
export type FlightFeedback = {
  roll: number
  speed: number
  direction: number
  fov: number
  aspect: number
  near: number
  far: number
  teleported: boolean
  /** 1 in normal scroll mode, fades to 0 in Space Flight so Pass 2 never overlaps the world-space EVA station */
  pilotFade?: number
}

export type Props = {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  /** arrive: 0..1 eased fly-in of the camera; flight couples the astronaut's tether to banking & surge */
  update: (dt: number, arrive: number, flight: FlightFeedback) => void
  dispose: () => void
}

type Opts = { mobile: boolean; reduce: boolean; invalidate?: () => void; onSuit?: () => void }

// Astronaut placement per section: [x, y] as fractions of the half-viewport, depth in scene units
type Anchor = [number, number, number]
const WIDE: Anchor[] = [
  [0.84, 0.3, 16], // hero: right of the portrait
  [0.72, 0.3, 12], // about: the open right side
  [0.76, 0.45, 13.5], // skills: above the orbits
  [1.6, 0.3, 13.5], // projects: floats off before the voyage, which has its own astronaut
  [0.68, 0.45, 12], // contact: beside the heading
]
// On phones the text fills the width, so the astronaut keeps to the hero, then floats off to the right
const TALL: Anchor[] = [
  [0.6, 0.76, 22],
  [1.5, 0.6, 15],
  [1.5, 0.66, 15],
  [1.5, 0.6, 15],
  [1.5, 0.6, 15],
]
const SECTIONS = ["about", "skills", "projects", "contact"]
const INTERACTIVE = "a,button,input,textarea,select,label,[role='button']"

const streakFragment = /* glsl */ `
  uniform float uAlpha;
  varying vec2 vUv;
  void main() {
    float head = pow(vUv.x, 3.0);
    float across = pow(max(0.0, 1.0 - abs(vUv.y - 0.5) * 2.0), 2.0);
    float a = head * across * uAlpha;
    gl_FragColor = vec4(mix(vec3(0.55, 0.85, 1.0), vec3(1.0), head), a);
  }
`

const smooth = (k: number) => k * k * (3 - 2 * k)
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

export function createProps(
  renderer: THREE.WebGLRenderer,
  env: THREE.Texture,
  { mobile, reduce, invalidate, onSuit }: Opts,
): Props {
  const astroScene = new THREE.Scene()
  astroScene.environment = env
  const astroCamera = new THREE.PerspectiveCamera(55, 1, 0.1, 320)

  // Dedicated isolated hero light rig for the EVA suit (never leaks onto world-space rocks or Orbital Relay)
  const hemi = new THREE.HemisphereLight(0x6fa8c8, 0x3a2414, 0.45)
  const key = new THREE.DirectionalLight(0xfff3e6, 3.2)
  const KEY_DIR = new THREE.Vector3(-5, 6, 4).normalize()
  key.target.position.set(0, 0, -10)
  key.position.copy(KEY_DIR).multiplyScalar(10).add(key.target.position)
  const rim = new THREE.DirectionalLight(0x4fd1c5, 2.8)
  rim.position.set(6, 1, -12)
  rim.target.position.set(0, 0, -8)
  const shadows = !mobile
  if (shadows) {
    key.castShadow = true
    key.shadow.mapSize.set(1024, 1024)
    const sc = key.shadow.camera
    sc.left = -1.8
    sc.right = 1.8
    sc.top = 1.8
    sc.bottom = -1.8
    sc.near = 1
    sc.far = 25
    key.shadow.bias = -0.0005
    key.shadow.normalBias = 0.02
  }
  astroScene.add(hemi, key, key.target, rim, rim.target)

  // Shooting stars: occasional crisp foreground sky streaks
  const streaks = Array.from({ length: 2 }, () => {
    const mat = new THREE.ShaderMaterial({
      vertexShader: quadVertex,
      fragmentShader: streakFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uAlpha: { value: 0 } },
    })
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat)
    m.visible = false
    astroScene.add(m)
    return { m, mat, t: -1, dur: 1, x: 0, y: 0, dx: 1, dy: 0, len: 1 }
  })
  let nextStreak = 2.5

  let disposed = false
  const astro = createAstronaut({
    shadows,
    warm: (suit) => (disposed ? Promise.resolve() : renderer.compileAsync(suit, astroCamera, astroScene)),
    onReady: () => {
      if (disposed) return
      invalidate?.()
      onSuit?.()
    },
  })
  astroScene.add(astro.root)

  // Section stops: the scroll position at which each anchor applies
  let stops = [0, 1, 2, 3, 4]
  const measure = () => {
    const h = window.innerHeight
    let prev = 0
    stops = [
      0,
      ...SECTIONS.map((id) => {
        const el = document.getElementById(id)
        prev = Math.max(prev + 1, el ? el.getBoundingClientRect().top + window.scrollY - h * 0.4 : prev + h)
        return prev
      }),
    ]
  }
  measure()
  let ro: ResizeObserver | null = null
  if (typeof ResizeObserver !== "undefined" && document.body) {
    ro = new ResizeObserver(measure)
    ro.observe(document.body)
  }

  // Input. Mouse: grab him, drag, throw. Touch: tap to poke him spinning (dragging would fight the page scroll)
  const pointer = { x: -1, y: -1 }
  const look = { x: 0, y: 0 }
  const screen = new THREE.Vector3()
  const astroPx = { x: -999, y: -999, r: 0 }
  const hist: { x: number; y: number; t: number }[] = []
  let grab: { dx: number; dy: number; t: number; x: number; y: number } | null = null
  let tap: { t: number; x: number; y: number } | null = null
  let grabbable = false
  let unit = 0.01
  let view = { halfW: 1, halfH: 1 }
  let cursor = ""
  const off = new THREE.Vector2()
  const vel = new THREE.Vector2()
  let spin = 0
  let spinVel = 0
  let pitch = 0
  let pitchVel = 0
  let zDrift = 0
  const hit = (x: number, y: number) => grabbable && Math.hypot(x - astroPx.x, y - astroPx.y) < astroPx.r
  const onControl = (t: EventTarget | null) => !!(t as Element | null)?.closest?.(INTERACTIVE)
  const setCursor = (c: string) => {
    if (c === cursor) return
    cursor = c
    document.documentElement.style.cursor = c
  }
  const toView = (x: number, y: number) => ({
    x: ((x / window.innerWidth) * 2 - 1) * view.halfW,
    y: -((y / window.innerHeight) * 2 - 1) * view.halfH,
  })

  const onMove = (e: PointerEvent) => {
    pointer.x = e.clientX
    pointer.y = e.clientY
    if (grab) {
      hist.push({ x: e.clientX, y: e.clientY, t: performance.now() })
      if (hist.length > 8) hist.shift()
      return
    }
    if (e.pointerType === "mouse") setCursor(hit(e.clientX, e.clientY) && !onControl(e.target) ? "grab" : "")
  }
  const onDown = (e: PointerEvent) => {
    if (!hit(e.clientX, e.clientY) || onControl(e.target)) return
    if (e.pointerType === "touch") {
      tap = { t: performance.now(), x: e.clientX, y: e.clientY }
      return
    }
    const p = toView(e.clientX, e.clientY)
    grab = { dx: astro.root.position.x - p.x, dy: astro.root.position.y - p.y, t: performance.now(), x: e.clientX, y: e.clientY }
    hist.length = 0
    hist.push({ x: e.clientX, y: e.clientY, t: grab.t })
    document.body.style.userSelect = "none"
    setCursor("grabbing")
  }
  const onUp = (e: PointerEvent) => {
    const now = performance.now()
    if (tap) {
      if (now - tap.t < 350 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 12) {
        const a = Math.random() * Math.PI * 2
        vel.x += Math.cos(a) * 160 * unit
        vel.y += Math.sin(a) * 160 * unit
        spinVel += (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 2)
        astro.twirl()
      }
      tap = null
    }
    if (!grab) return
    const quick = now - grab.t < 250 && Math.hypot(e.clientX - grab.x, e.clientY - grab.y) < 8
    if (quick) astro.twirl()
    else {
      const recent = hist.filter((h) => now - h.t < 100)
      if (recent.length >= 2) {
        const a = recent[0]
        const b = recent[recent.length - 1]
        const s = Math.max(0.016, (b.t - a.t) / 1000)
        const vx = THREE.MathUtils.clamp((b.x - a.x) / s, -3000, 3000)
        const vy = THREE.MathUtils.clamp((b.y - a.y) / s, -3000, 3000)
        vel.set(vx * unit * 0.9, -vy * unit * 0.9)
        spinVel += -vel.x * 0.18
        pitchVel += -vel.y * 0.1
      }
    }
    grab = null
    document.body.style.userSelect = ""
    setCursor(hit(e.clientX, e.clientY) ? "grab" : "")
  }
  if (!reduce) {
    window.addEventListener("pointermove", onMove, { passive: true })
    window.addEventListener("pointerdown", onDown, { passive: true })
    window.addEventListener("pointerup", onUp, { passive: true })
    window.addEventListener("pointercancel", onUp, { passive: true })
  }
  window.addEventListener("resize", measure)

  let time = 0
  let lastScroll = window.scrollY
  let scrollVel = 0
  const pos = new THREE.Vector3()
  const target = new THREE.Vector3()
  let placed = false
  let loadedAt = -1

  return {
    scene: astroScene,
    camera: astroCamera,
    update: (dt, arrive, flight) => {
      time += dt

      // Mirror main camera projection so FOV surge and viewport aspect match Pass 1 exactly
      astroCamera.fov = flight.fov
      astroCamera.aspect = flight.aspect
      astroCamera.near = flight.near
      astroCamera.far = flight.far
      astroCamera.updateProjectionMatrix()

      const tan = Math.tan(THREE.MathUtils.degToRad(astroCamera.fov / 2))
      const aspect = astroCamera.aspect
      const vh = Math.max(1, window.innerHeight)
      const sy = window.scrollY
      const jumped = flight.teleported || Math.abs(sy - lastScroll) > vh * 2
      scrollVel = jumped ? 0 : scrollVel + ((dt > 0 ? (sy - lastScroll) / dt : 0) - scrollVel) * Math.min(1, dt * 6)
      lastScroll = sy
      if (dt === 0) measure()
      const fade = smooth(Math.min(1, Math.max(0, (arrive - 0.35) / 0.65)))

      // Astronaut: pick the anchor for this scroll position, then float toward it
      const anchors = aspect < 1 ? TALL : WIDE
      let i = 0
      while (i < stops.length - 2 && sy >= stops[i + 1]) i++
      const span = Math.min((stops[i + 1] - stops[i]) * 0.65, vh * 1.1)
      const k = smooth(Math.min(1, Math.max(0, 1 - (stops[i + 1] - sy) / span)))
      const a0 = anchors[i]
      const a1 = anchors[Math.min(anchors.length - 1, i + 1)]
      const d = THREE.MathUtils.lerp(a0[2], a1[2], k)
      const halfH = tan * d
      const halfW = halfH * aspect
      view = { halfW, halfH }
      const edge = aspect >= 1 && aspect < 1.45 ? 0.1 : 0
      target.set(
        (THREE.MathUtils.lerp(a0[0], a1[0], k) + edge) * halfW,
        THREE.MathUtils.lerp(a0[1], a1[1], k) * halfH,
        -d,
      )
      if (astro.loaded() && loadedAt < 0) loadedAt = time
      const pilotFade = flight.pilotFade ?? 1
      const enter = loadedAt < 0 ? 0 : reduce ? 1 : smooth(Math.min(1, (time - loadedAt) / 1.8))
      const visScale = fade * enter * pilotFade
      astro.root.visible = visScale > 0.02
      target.x += (1 - visScale) * halfW * 0.9
      if (!placed || reduce || jumped) {
        pos.copy(target)
        placed = true
        if (jumped) {
          off.set(0, 0)
          vel.set(0, 0)
          spin = 0
          spinVel = 0
          pitch = 0
          pitchVel = 0
          zDrift = 0
        }
      } else pos.lerp(target, Math.min(1, dt * 1.6))

      // Physics: held, he follows the cursor; free-floating, he rides the camera's bank & surge wake
      unit = (2 * halfH) / vh
      if (grab) {
        const p = toView(pointer.x, pointer.y)
        const gx = p.x + grab.dx - pos.x
        const gy = p.y + grab.dy - pos.y
        const f = 1 - Math.exp(-dt * 18)
        const nx = off.x + (gx - off.x) * f
        const ny = off.y + (gy - off.y) * f
        if (dt > 0) vel.set((nx - off.x) / dt, (ny - off.y) / dt)
        off.set(nx, ny)
        spinVel += ((THREE.MathUtils.clamp(-vel.x * 0.05, -0.7, 0.7) - spin) * 8 - spinVel * 3) * dt
        zDrift += (0 - zDrift) * Math.min(1, dt * 6)
      } else {
        const lag = THREE.MathUtils.clamp(scrollVel * 0.12, -120, 120) * unit
        const bankShiftX = reduce ? 0 : THREE.MathUtils.clamp(-flight.roll * 2.1, -0.35, 0.35)
        const bankLean = reduce ? 0 : THREE.MathUtils.clamp(-flight.roll * 1.4, -0.18, 0.18)
        const targetZ = reduce ? 0 : THREE.MathUtils.clamp(-flight.speed * flight.direction * 0.45, -0.45, 0.45)

        vel.x += ((bankShiftX - off.x) * 2 - vel.x * 1.4) * dt
        vel.y += ((lag - off.y) * 2 - vel.y * 1.4) * dt
        off.addScaledVector(vel, dt)
        off.x = THREE.MathUtils.clamp(off.x, -halfW * 1.6, halfW * 1.6)
        off.y = THREE.MathUtils.clamp(off.y, -halfH * 1.6, halfH * 1.6)
        spinVel += (-wrap(spin - bankLean) * 1.8 - spinVel * 1.2) * dt
        zDrift += (targetZ - zDrift) * Math.min(1, dt * 5)
      }
      spin += spinVel * dt
      pitchVel += (-wrap(pitch) * 1.6 - pitchVel * 1.1) * dt
      pitch += pitchVel * dt

      astro.root.position.set(
        pos.x + off.x + Math.cos(time * 0.45) * 0.1 * (d / 10),
        pos.y + off.y + Math.sin(time * 0.6) * 0.14 * (d / 10),
        pos.z + zDrift,
      )
      astro.root.rotation.set(pitch, 0, spin)

      // Project onto viewport for grab hit-testing and cursor head-tracking
      screen.copy(astro.root.position).applyMatrix4(astroCamera.projectionMatrix)
      astroPx.x = (screen.x * 0.5 + 0.5) * window.innerWidth
      astroPx.y = (-screen.y * 0.5 + 0.5) * vh
      astroPx.r = (1.25 / halfH) * vh * 0.5
      grabbable = !reduce && astro.loaded() && visScale > 0.9 && galaxyBus.dim.get() > 0.5
      if (!grabbable && !grab && cursor === "grab") setCursor("")
      if (pointer.x >= 0) {
        look.x = THREE.MathUtils.clamp((pointer.x - astroPx.x) / (window.innerWidth * 0.5), -1, 1)
        look.y = THREE.MathUtils.clamp(-(pointer.y - astroPx.y) / (vh * 0.5), -1, 1)
      }
      astro.update(time, dt, look)

      // The sun's shadow camera follows the suit inside astroScene
      if (shadows) {
        key.target.position.copy(astro.root.position)
        key.position.copy(KEY_DIR).multiplyScalar(10).add(astro.root.position)
      }

      // Occasional shooting stars streaking across upper foreground space
      if (!reduce) {
        nextStreak -= dt
        if (nextStreak <= 0 && fade > 0.9 && pilotFade > 0.8) {
          const s = streaks.find((x) => x.t < 0)
          if (s) {
            const h = tan * 50
            const right = Math.random() < 0.75
            const a = 0.3 + Math.random() * 0.35
            s.t = 0
            s.dur = 0.7 + Math.random() * 0.5
            s.len = (0.35 + Math.random() * 0.3) * h
            s.dx = Math.cos(a) * (right ? 1 : -1)
            s.dy = -Math.sin(a)
            s.x = ((right ? -0.9 : -0.3) + Math.random() * 1.2) * h * aspect
            s.y = (0.25 + Math.random() * 0.6) * h
            s.m.rotation.z = Math.atan2(s.dy, s.dx)
            s.m.visible = true
          }
          nextStreak = (mobile ? 5 : 3.5) + Math.random() * 5
        }
        for (const s of streaks) {
          if (s.t < 0) continue
          s.t += dt
          const p = s.t / s.dur
          if (p >= 1) {
            s.t = -1
            s.m.visible = false
            continue
          }
          const travel = p * s.len * 2.2
          s.m.position.set(s.x + s.dx * travel, s.y + s.dy * travel, -50)
          s.m.scale.set(s.len, s.len * 0.012 + 0.03, 1)
          s.mat.uniforms.uAlpha.value = Math.sin(Math.PI * p)
        }
      }
    },
    dispose: () => {
      disposed = true
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerdown", onDown)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", onUp)
      window.removeEventListener("resize", measure)
      ro?.disconnect()
      ro = null
      document.documentElement.style.cursor = ""
      document.body.style.userSelect = ""
      astroScene.environment = null
      astroScene.traverse((o) => {
        if (o.userData.sharedSuit) return
        const m = o as THREE.Mesh
        m.geometry?.dispose()
        const mat = m.material as THREE.Material | THREE.Material[] | undefined
        for (const x of Array.isArray(mat) ? mat : mat ? [mat] : []) {
          ;(x as THREE.MeshStandardMaterial).map?.dispose()
          x.dispose()
        }
      })
      astroScene.clear()
    },
  }
}
