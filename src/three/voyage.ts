import * as THREE from "three"
import { animate, createTimeline } from "animejs"
import { createAstronaut } from "./astronaut"
import { spaceEnvironment } from "./env"
import { bakeNebulae, nebulaMaterial } from "./nebula"
import { getPlanetTextureUrls } from "./planetAssets"
import {
  createPlanetBaker,
  createPlanetLook,
  createRingBeltMaterial,
  loadPlanetKit,
  type PlanetKit,
  type PlanetLook,
} from "./planets"

export type Palette = {
  /** Deep base, mid tone, band highlight, atmosphere glow */
  a: string
  b: string
  c: string
  atmo: string
  ring?: string
  /** Under construction: an amber holographic orbital scaffold */
  wip?: boolean
}

/** p: position along the route (0 … n-1, fractional while travelling); warp 0…1; entry 0…1 as the section arrives */
export type VoyageState = { p: number; warp: number; entry: number }

export type Voyage = {
  pulseArrival: (index: number) => void
  setInspect: (on: boolean) => void
  /** Externally pause/resume rendering (e.g. while Cinematic Space Flight owns the viewport) */
  setPaused: (paused: boolean) => void
  dispose: () => void
}

const SPACING = 74
const SIDE_X = 15

const pointsVertex = /* glsl */ `
  uniform float uSize;
  attribute float aScale;
  varying vec3 vColor;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * aScale / -mv.z;
    vColor = color;
  }
`

const pointsFragment = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;
  void main() {
    float d = distance(gl_PointCoord, vec2(0.5));
    float s = pow(max(0.0, 1.0 - d * 2.0), 2.4) * uOpacity;
    gl_FragColor = vec4(vColor * s, s);
  }
`

function cloudTexture(color: THREE.Color) {
  const size = 256
  const c = document.createElement("canvas")
  c.width = c.height = size
  const ctx = c.getContext("2d")!
  const rgb = `${Math.round(color.r * 255)},${Math.round(color.g * 255)},${Math.round(color.b * 255)}`
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  g.addColorStop(0, `rgba(${rgb},0.55)`)
  g.addColorStop(0.5, `rgba(${rgb},0.18)`)
  g.addColorStop(1, `rgba(${rgb},0)`)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  ctx.globalCompositeOperation = "destination-out"
  for (let i = 0; i < 30; i++) {
    const x = Math.random() * size
    const y = Math.random() * size
    const r = 12 + Math.random() * 46
    const h = ctx.createRadialGradient(x, y, 0, x, y, r)
    h.addColorStop(0, `rgba(0,0,0,${0.2 + Math.random() * 0.35})`)
    h.addColorStop(1, "rgba(0,0,0,0)")
    ctx.fillStyle = h
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** A small spiral galaxy for each destination's sky, with a warm bulge and pink star-forming knots */
function miniGalaxy(count: number, inner: THREE.Color, outer: THREE.Color, uSize: number) {
  const pos = new Float32Array(count * 3)
  const col = new Float32Array(count * 3)
  const scl = new Float32Array(count)
  const warm = new THREE.Color("#fff3dc")
  const knot = new THREE.Color("#f472b6")
  const tmp = new THREE.Color()
  for (let i = 0; i < count; i++) {
    const r = Math.pow(Math.random(), 1.4) * 9
    const branch = ((i % 3) / 3) * Math.PI * 2
    const spin = r * 0.92
    const jitter = () => Math.pow(Math.random(), 2.5) * (Math.random() < 0.5 ? 1 : -1) * 0.5 * (r + 0.4)
    pos[i * 3] = Math.cos(branch + spin) * r + jitter()
    pos[i * 3 + 1] = jitter() * 0.35
    pos[i * 3 + 2] = Math.sin(branch + spin) * r + jitter()
    const t = Math.min(1, r / 9)
    if (t < 0.16) tmp.copy(warm).lerp(inner, t / 0.16)
    else if (t < 0.8 && Math.random() < 0.1) tmp.copy(knot).lerp(inner, 0.35)
    else tmp.copy(inner).lerp(outer, (t - 0.16) / 0.84)
    col[i * 3] = tmp.r
    col[i * 3 + 1] = tmp.g
    col[i * 3 + 2] = tmp.b
    scl[i] = 0.5 + Math.random() * 1.15
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3))
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3))
  geo.setAttribute("aScale", new THREE.BufferAttribute(scl, 1))
  const mat = new THREE.ShaderMaterial({
    vertexShader: pointsVertex,
    fragmentShader: pointsFragment,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uSize: { value: uSize }, uOpacity: { value: 1 } },
  })
  return new THREE.Points(geo, mat)
}

export function createVoyage(
  canvas: HTMLCanvasElement,
  {
    palettes,
    read,
    mobile,
    tall,
    onReady,
    onDragVelocity,
  }: {
    palettes: Palette[]
    read: () => VoyageState
    mobile: boolean
    tall: boolean
    onReady?: () => void
    onDragVelocity?: (vel: number) => void
  },
): Voyage | null {
  let renderer: THREE.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, alpha: true, powerPreference: "high-performance" })
  } catch {
    return null
  }
  const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 1.75)
  renderer.setPixelRatio(dpr)
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = THREE.ACESFilmicToneMapping

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 900)
  const n = palettes.length

  // Shared geometries for moons & instanced ring shards / construction drones (minimal GPU footprint)
  const sharedShardGeo = new THREE.DodecahedronGeometry(1, 0)
  const sharedDroneGeo = new THREE.OctahedronGeometry(1, 0)
  const sharedMoonGeo = new THREE.SphereGeometry(1, mobile ? 24 : 36, mobile ? 18 : 26)
  const dummy = new THREE.Object3D()

  type PlanetEntry = {
    root: THREE.Group
    mesh: THREE.Mesh
    center: THREE.Vector3
    radius: number
    spin: number
    lightW: THREE.Vector3
    lightV: THREE.Vector3
    atmo: THREE.Color
    look: PlanetLook
    moonPivot: THREE.Group
    moonMesh: THREE.Mesh
    moonSpeed: number
    hasRing: boolean
    wip: boolean
    ringInner: number
    ringOuter: number
    ringQuat: THREE.Quaternion
    belts: THREE.InstancedMesh[]
    beltMat: THREE.MeshStandardMaterial | null
    beltShaderMat: THREE.ShaderMaterial | null
    beltSpeed: number
    boostState: { boost: number; spinKick: number }
  }

  const planets: PlanetEntry[] = []
  const galaxies: THREE.Points[] = []
  const nebulae: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial }[] = []

  const tanH = Math.tan(THREE.MathUtils.degToRad(24))
  const fromStation = (i: number, sx: number, sy: number, D: number) => {
    const side = i % 2 === 0 ? 1 : -1
    return new THREE.Vector3(-side * 2.5 + sx * D * tanH * 1.6, 1.2 + sy * D * tanH, -i * SPACING + 33 - D)
  }

  const segs: [number, number] = mobile ? [72, 52] : [128, 96]

  palettes.forEach((pal, i) => {
    const side = i % 2 === 0 ? 1 : -1
    const z = -i * SPACING
    const radius = 9.5 + (i % 3) * 0.85
    const center = tall ? new THREE.Vector3(side * 3.5, 7, z) : new THREE.Vector3(side * SIDE_X, i % 2 ? 1.4 : -1.1, z)

    const root = new THREE.Group()
    root.position.copy(center)
    scene.add(root)

    // Pre-compute exact world ring orientation so planet-on-ring & ring-on-planet shadows match pixel-for-pixel
    const hasRing = !!(pal.ring || pal.wip)
    const inner = radius * (pal.wip ? 1.26 : 1.36)
    const outer = radius * (pal.wip ? 1.56 : 2.22)
    const ringQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2 + 0.34, side * 0.28, 0))
    const ringNormal = new THREE.Vector3(0, 0, 1).applyQuaternion(ringQuat).normalize()

    const lightW = new THREE.Vector3(-side * 0.68, 0.42, 0.60).normalize()
    const lightV = lightW.clone()
    const look = createPlanetLook(pal, i, lightV, lightW, center, radius, hasRing ? { normal: ringNormal, inner, outer } : undefined)

    // Planet body + dual-layer cloud sphere + volumetric BackSide Fresnel atmosphere shell
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, ...segs), look.surface)
    mesh.rotation.z = (side * 0.32) / (1 + (i % 2))
    root.add(mesh)
    if (look.clouds) mesh.add(new THREE.Mesh(new THREE.SphereGeometry(radius * 1.014, ...segs), look.clouds))

    const atmoShell = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.155, mobile ? 48 : 72, mobile ? 36 : 52), look.atmo)
    atmoShell.renderOrder = 2
    root.add(atmoShell)

    // Analytical shadowed ring / WIP holographic orbital scaffold
    const belts: THREE.InstancedMesh[] = []
    let beltMat: THREE.MeshStandardMaterial | null = null
    let beltShaderMat: THREE.ShaderMaterial | null = null
    if (hasRing && look.ring) {
      const ringMesh = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 180, 1), look.ring)
      ringMesh.quaternion.copy(ringQuat)
      ringMesh.renderOrder = 1
      root.add(ringMesh)

      // 3D Instanced delicate ice-rock ring debris (shadowed custom shader) or sleek orbital relay beacons (WIP)
      const count = pal.wip ? (mobile ? 12 : 18) : mobile ? 84 : 216
      let instMat: THREE.Material
      if (pal.wip) {
        beltMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color("#fbbf24").lerp(new THREE.Color("#dbeafe"), 0.1),
          emissive: new THREE.Color("#f59e0b"),
          emissiveIntensity: 0.95,
          roughness: 0.35,
          metalness: 0.72,
          transparent: true,
          opacity: 0.88,
        })
        instMat = beltMat
      } else {
        beltShaderMat = createRingBeltMaterial(pal, center, radius, lightW)
        instMat = beltShaderMat
      }
      const fallbackBelt = new THREE.InstancedMesh(pal.wip ? sharedDroneGeo : sharedShardGeo, instMat, count)
      fallbackBelt.quaternion.copy(ringQuat)
      for (let k = 0; k < count; k++) {
        const ang = pal.wip ? (k / count) * Math.PI * 2 : Math.random() * Math.PI * 2
        let u = pal.wip ? (k % 2 === 0 ? 0.24 : 0.76) : Math.random()
        if (!pal.wip && Math.abs(u - 0.58) < 0.055) u = u < 0.58 ? 0.48 : 0.68
        const rr = inner + u * (outer - inner)
        const thickness = pal.wip ? (k % 2 === 0 ? 0.22 : -0.22) : (Math.random() - 0.5) * 0.38
        dummy.position.set(Math.cos(ang) * rr, Math.sin(ang) * rr, thickness)
        dummy.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6)
        const sc = pal.wip ? 0.09 + (k % 3) * 0.025 : 0.032 + Math.pow(Math.random(), 2.3) * 0.085
        dummy.scale.set(sc, sc * (pal.wip ? 1.55 : 0.7 + Math.random() * 0.5), sc * (0.75 + Math.random() * 0.5))
        dummy.updateMatrix()
        fallbackBelt.setMatrixAt(k, dummy.matrix)
      }
      fallbackBelt.instanceMatrix.needsUpdate = true
      root.add(fallbackBelt)
      belts.push(fallbackBelt)
    }

    // Orbiting 3D cratered moon (tilted naturally out of the equator)
    const moonPivot = new THREE.Group()
    moonPivot.rotation.set(0.28 * (i % 2 ? 1 : -1), i * 1.4, -side * 0.22)
    root.add(moonPivot)
    const moonR = radius * (0.125 + (i % 3) * 0.025)
    const moonDist = radius * (hasRing ? (pal.wip ? 1.78 : 2.38) : 1.68 + (i % 2) * 0.18)
    const moonMesh = new THREE.Mesh(sharedMoonGeo, look.moon)
    moonMesh.scale.setScalar(moonR)
    moonMesh.position.set(moonDist, 0, 0)
    moonPivot.add(moonMesh)

    planets.push({
      root,
      mesh,
      center,
      radius,
      spin: 0.042 + (i % 3) * 0.015,
      lightW,
      lightV,
      atmo: new THREE.Color(pal.atmo),
      look,
      moonPivot,
      moonMesh,
      moonSpeed: (0.16 + (i % 3) * 0.05) * (i % 2 ? -1 : 1),
      hasRing,
      wip: !!pal.wip,
      ringInner: inner,
      ringOuter: outer,
      ringQuat,
      belts,
      beltMat,
      beltShaderMat,
      beltSpeed: pal.wip ? 0.18 : 0.045,
      boostState: { boost: 0, spinKick: 0 },
    })

    // Destination's background galaxy & Hubble nebula
    const g = miniGalaxy(mobile ? 2200 : 5500, new THREE.Color(pal.c), new THREE.Color(pal.atmo), 220 * dpr)
    if (tall) g.position.set(-side * 26, 12, z - 80)
    else {
      g.position.copy(fromStation(i, -side * 0.12, 0.6, 120))
      g.scale.setScalar(1.5)
    }
    g.rotation.set(0.9, 0.3 * side, 0.4)
    scene.add(g)
    galaxies.push(g)

    const neb = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: cloudTexture(new THREE.Color(pal.b)),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0.48,
        toneMapped: false,
      }),
    )
    neb.position.set(-side * 12, 4, z - 60)
    neb.scale.setScalar(110)
    scene.add(neb)

    if (!tall) {
      const mat = nebulaMaterial()
      const nbMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat)
      nbMesh.position.copy(fromStation(i, side * 0.45, 0.25, 170))
      nbMesh.scale.setScalar(2 * 170 * tanH * 2)
      nbMesh.renderOrder = -1
      scene.add(nbMesh)
      nebulae.push({ mesh: nbMesh, mat })
    }
  })

  // Hyperspace warp streaks along the route
  const streakCount = mobile ? 450 : 1100
  const routeStart = 80
  const routeEnd = -(n - 1) * SPACING - 140
  const heads = new Float32Array(streakCount * 3)
  const linePos = new Float32Array(streakCount * 6)
  for (let i = 0; i < streakCount; i++) {
    const a = Math.random() * Math.PI * 2
    const r = 7 + Math.pow(Math.random(), 0.7) * 70
    heads[i * 3] = Math.cos(a) * r
    heads[i * 3 + 1] = Math.sin(a) * r * 0.7
    heads[i * 3 + 2] = routeStart + Math.random() * (routeEnd - routeStart)
  }
  const streakGeo = new THREE.BufferGeometry()
  streakGeo.setAttribute("position", new THREE.BufferAttribute(linePos, 3))
  const streakMat = new THREE.LineBasicMaterial({
    color: 0xd8f3ff,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  })
  const streaks = new THREE.LineSegments(streakGeo, streakMat)
  scene.add(streaks)

  // Crew astronaut riding on the camera rig
  const env = spaceEnvironment(renderer)
  scene.environment = env
  const astro = createAstronaut({
    tether: false,
    shadows: !mobile,
    warm: (suit) => renderer.compileAsync(suit, camera, scene),
  })
  scene.add(camera)
  camera.add(astro.root)
  const sun = new THREE.DirectionalLight(0xfff3e6, 3.2)
  if (!mobile) {
    renderer.shadowMap.enabled = true
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    const sc = sun.shadow.camera
    sc.left = -1.7
    sc.right = 1.7
    sc.top = 1.7
    sc.bottom = -1.7
    sc.near = 1
    sc.far = 50
    sun.shadow.bias = -0.0005
    sun.shadow.normalBias = 0.02
  }
  const rimLight = new THREE.DirectionalLight(0xffffff, 2.2)
  scene.add(sun, sun.target, rimLight, rimLight.target, new THREE.HemisphereLight(0x6fa8c8, 0x3a2414, 0.35))
  const astroWorld = new THREE.Vector3()
  const rimDir = new THREE.Vector3()

  // Progressive baking: bake Planet 0 immediately so boot finishes 3x faster, then lazily bake Planets 1..n-1
  const baker = createPlanetBaker(renderer, { mobile })
  // Give each planet's Hubble cloud a contrasting ionized filament hue so the voyage sky reads multi-banded
  const VOYAGE_ACCENTS = [0xa855f7, 0x38bdf8, 0xf472b6, 0x22d3ee, 0x6366f1, 0xfbbf24]
  const nebulaPalettes = palettes.map((pal, i) => {
    const h = (c: string) => parseInt(c.slice(1), 16)
    return [h(pal.atmo), h(pal.c), h(pal.b), h(pal.c), VOYAGE_ACCENTS[i % VOYAGE_ACCENTS.length]] as [
      number,
      number,
      number,
      number,
      number,
    ]
  })
  let nebulaTargets: THREE.WebGLRenderTarget[] = []
  let hurry = false
  let stopped = false
  const nextFrame = () => (hurry ? Promise.resolve() : new Promise<void>((r) => requestAnimationFrame(() => r())))
  const bakeAll = async () => {
    // Run sequentially so Direct3D11 never contends on multiple concurrent compileAsync passes on one WebGLRenderer
    if (palettes.length > 0 && !stopped) baker.bake(planets[0].look, palettes[0], 0)
    await nextFrame()
    if (stopped) return
    const targets = nebulae.length ? await bakeNebulae(renderer, nebulaPalettes, 512) : []
    if (stopped) return targets.forEach((t) => t.dispose())
    nebulaTargets = targets
    nebulae.forEach((nb, i) => (nb.mat.uniforms.uMap.value = targets[i].texture))

    // Warm-up render compiles Stop 0's shaders immediately and releases #boot fast
    render(performance.now())
    onReady?.()

    // Lazily bake remaining worlds one per idle frame (or immediately if user enters Projects)
    for (let i = 1; i < palettes.length; i++) {
      await nextFrame()
      if (stopped) return
      baker.bake(planets[i].look, palettes[i], i)
    }
  }
  const flushBakes = () => {
    hurry = true
  }
  const sideOf = (i: number) => (i % 2 === 0 ? 1 : -1)

  const station = (i: number, out: THREE.Vector3) => {
    const side = i % 2 === 0 ? 1 : -1
    return tall ? out.set(0, 0.5, -i * SPACING + 36) : out.set(-side * 2.5, 1.2, -i * SPACING + 33)
  }
  const target = (i: number, out: THREE.Vector3) => {
    const side = i % 2 === 0 ? 1 : -1
    return tall ? out.set(0, -1.5, -i * SPACING - 6) : out.set(-side * 2.5, 0.6, -i * SPACING - 7)
  }

  // anime.js v4 interactive inspection & arrival choreography state
  const inspectState = { amount: 0 }
  let inspecting = false
  const drag = { active: false, x: 0, y: 0, yaw: 0, pitch: 0, tyaw: 0, tpitch: 0 }
  const activeAnims = new Set<ReturnType<typeof animate> | ReturnType<typeof createTimeline>>()
  const trackAnim = <T extends ReturnType<typeof animate> | ReturnType<typeof createTimeline>>(a: T): T => {
    activeAnims.add(a)
    return a
  }

  const pulseArrival = (index: number) => {
    const pl = planets[index]
    if (!pl) return
    const tl = trackAnim(createTimeline())
    tl.add(pl.boostState, { boost: 0.95, spinKick: 0.42, duration: 320, ease: "outQuad" }, 0).add(
      pl.boostState,
      { boost: 0, spinKick: 0, duration: 920, ease: "outExpo" },
      320,
    )
  }

  const setInspect = (on: boolean) => {
    if (inspecting === on) return
    inspecting = on
    if (!on) {
      drag.tyaw = 0
      drag.tpitch = 0
    }
    trackAnim(
      animate(inspectState, {
        amount: on ? 1 : 0,
        duration: on ? 880 : 680,
        ease: "outExpo",
      }),
    )
  }

  const camPos = new THREE.Vector3()
  const camLook = new THREE.Vector3()
  const sA = new THREE.Vector3()
  const sB = new THREE.Vector3()
  const tA = new THREE.Vector3()
  const tB = new THREE.Vector3()
  const desiredPos = new THREE.Vector3()
  const desiredLook = new THREE.Vector3()
  const inspectPos = new THREE.Vector3()
  const inspectLook = new THREE.Vector3()
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 }

  let running = false
  let onScreen = false
  let last = performance.now()
  let time = 0
  let first = true

  const resize = () => {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }

  let lastDragVel = 0

  const render = (now: number) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
    last = now
    time += dt
    const { p, warp, entry } = read()
    const i0 = Math.max(0, Math.min(n - 1, Math.floor(p)))
    const i1 = Math.min(n - 1, i0 + 1)
    const f = p - i0

    desiredPos.lerpVectors(station(i0, sA), station(i1, sB), f)
    desiredPos.y += Math.sin(Math.PI * f) * 3.5
    desiredPos.z += Math.pow(1 - entry, 2) * 140
    desiredLook.lerpVectors(target(i0, tA), target(i1, tB), f)

    pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 3)
    pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 3)
    drag.yaw += (drag.tyaw - drag.yaw) * Math.min(1, dt * 7)
    drag.pitch += (drag.tpitch - drag.pitch) * Math.min(1, dt * 7)

    const insp = inspectState.amount
    if (onDragVelocity) {
      const vel = insp > 0.05 ? Math.min(1, Math.hypot(drag.tyaw - drag.yaw, drag.tpitch - drag.pitch) * 1.4) : 0
      const cleanVel = vel < 0.01 ? 0 : vel
      if (Math.abs(cleanVel - lastDragVel) > 0.015 || (cleanVel === 0 && lastDragVel !== 0)) {
        lastDragVel = cleanVel
        onDragVelocity(cleanVel)
      }
    }
    const focusIdx = Math.max(0, Math.min(n - 1, Math.round(p)))
    const focusPlanet = planets[focusIdx]
    if (insp > 0.001 && focusPlanet) {
      // Orbit smoothly right in front of the active planet so sphere, atmosphere, rings & moon frame cleanly
      const dist = focusPlanet.radius * (tall ? 3.9 : 3.25)
      inspectLook.copy(focusPlanet.center)
      inspectPos.set(
        focusPlanet.center.x + Math.sin(drag.yaw) * dist,
        focusPlanet.center.y + Math.sin(drag.pitch) * dist * 0.65,
        focusPlanet.center.z + Math.cos(drag.yaw) * Math.cos(drag.pitch) * dist,
      )
      desiredPos.lerp(inspectPos, insp)
      desiredLook.lerp(inspectLook, insp)
    } else {
      desiredPos.x += pointer.x * 1.2
      desiredPos.y += pointer.y * 0.8
    }

    if (first) {
      camPos.copy(desiredPos)
      camLook.copy(desiredLook)
      first = false
    } else {
      const k = Math.min(1, dt * (insp > 0.05 ? 8 : 6))
      camPos.lerp(desiredPos, k)
      camLook.lerp(desiredLook, k)
    }
    camera.position.copy(camPos)
    camera.lookAt(camLook)
    camera.fov = (tall ? 60 : 48) + warp * (tall ? 18 : 22) - insp * 4
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()

    for (let k = 0; k < n; k++) {
      const pl = planets[k]
      // Clean horizon distance fade: next planet stays 100% hidden while parked at Stop k, materializing during warp!
      const distIdx = Math.abs(p - k)
      const vis = 1 - THREE.MathUtils.smoothstep(distIdx, 0.45, 0.88)
      pl.root.visible = vis > 0.005
      if (pl.root.visible) {
        pl.mesh.rotation.y += dt * (pl.spin + pl.boostState.spinKick)
        pl.moonPivot.rotation.y += dt * pl.moonSpeed
        pl.moonMesh.rotation.y += dt * 0.25
        for (let b = 0; b < pl.belts.length; b++) {
          pl.belts[b].rotation.z += dt * pl.beltSpeed
        }
        if (pl.beltMat) pl.beltMat.opacity = vis
        if (pl.beltShaderMat) {
          pl.beltShaderMat.uniforms.uOpacity.value = vis
          pl.beltShaderMat.uniforms.uBoost.value = pl.boostState.boost
        }
        // Keep view-space sun vector synced with camera orbit (critical during Inspect mode!)
        pl.lightV.copy(pl.lightW).transformDirection(camera.matrixWorldInverse).normalize()
        pl.look.setTime(time)
        pl.look.setOpacity(vis)
        pl.look.setBoost(pl.boostState.boost)
      }

      const near = 1 - Math.min(1, distIdx / 0.75)
      ;(galaxies[k].material as THREE.ShaderMaterial).uniforms.uOpacity.value = near
      if (nebulae[k]) {
        nebulae[k].mat.uniforms.uOpacity.value = near * 0.9 * entry
        nebulae[k].mat.uniforms.uTime.value += dt
      }
    }

    // Astronaut steps smoothly out of the frame while inspecting a planet up close
    const cross = f * f * (3 - 2 * f)
    const sx = sideOf(i0) + (sideOf(i1) - sideOf(i0)) * cross
    const ad = tall ? 17 : 15
    const hh = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * ad
    const hw = hh * camera.aspect
    const ax = tall ? -sx * 0.5 : sx * 0.8
    const out = (1 - entry + insp * 1.1) * 0.9 * (ax < 0 ? -1 : 1)
    astro.root.position.set(
      (ax + out + Math.sin(time * 0.3) * 0.04) * hw,
      ((tall ? 0.47 : 0.45) + Math.sin(time * 0.41) * 0.04) * hh,
      -ad,
    )
    astro.root.rotation.set(Math.sin(time * 0.35) * 0.1, 0.5 - (ax / (tall ? 0.5 : 0.8)) * 0.5, Math.sin(time * 0.27) * 0.08)
    astro.update(time, dt, { x: 0, y: 0 })
    const at = planets[focusIdx]
    astro.root.getWorldPosition(astroWorld)
    sun.target.position.copy(astroWorld)
    sun.position.copy(astroWorld).addScaledVector(at.lightW, 20)
    rimLight.target.position.copy(astroWorld)
    rimLight.position.copy(astroWorld).addScaledVector(rimDir.set(-at.lightW.x, 0.25, -1).normalize(), 20)
    rimLight.color.copy(at.atmo)
    for (const g of galaxies) g.rotation.y += dt * 0.03

    const len = 0.15 + warp * 26
    for (let i = 0; i < streakCount; i++) {
      const hx = heads[i * 3]
      const hy = heads[i * 3 + 1]
      const hz = heads[i * 3 + 2]
      linePos[i * 6] = hx
      linePos[i * 6 + 1] = hy
      linePos[i * 6 + 2] = hz
      linePos[i * 6 + 3] = hx
      linePos[i * 6 + 4] = hy
      linePos[i * 6 + 5] = hz + len
    }
    streakGeo.attributes.position.needsUpdate = true
    streakMat.opacity = (0.35 + warp * 0.6) * (1 - insp * 0.45)

    renderer.render(scene, camera)
  }

  let externalPaused = false
  const play = () => {
    if (running || externalPaused || !onScreen || document.hidden) return
    running = true
    last = performance.now()
    renderer.setAnimationLoop(render)
  }
  const pause = () => {
    running = false
    renderer.setAnimationLoop(null)
  }
  const setPaused = (p: boolean) => {
    externalPaused = p
    if (p) {
      drag.active = false
      pause()
    } else {
      play()
    }
  }

  let kitRequested = false
  const attachPlanetKit = (kit: PlanetKit) => {
    if (stopped) return
    const perVariant = mobile ? 28 : 72
    planets.forEach((pl, idx) => {
      const meta = getPlanetTextureUrls(idx, mobile)
      pl.moonMesh.geometry = meta.moonStyle === "icy" ? kit.moonIcy : kit.moonRocky

      if (!pl.hasRing || pl.wip || !pl.beltShaderMat) return
      // Swap fallback dodecahedron belt cleanly for 3 sculpted icy shard variants
      for (const old of pl.belts) pl.root.remove(old)
      pl.belts.length = 0
      for (let v = 0; v < kit.ringShards.length; v++) {
        const inst = new THREE.InstancedMesh(kit.ringShards[v], pl.beltShaderMat, perVariant)
        inst.quaternion.copy(pl.ringQuat)
        for (let k = 0; k < perVariant; k++) {
          const ang = Math.random() * Math.PI * 2
          let u = Math.random()
          if (Math.abs(u - 0.58) < 0.055) u = u < 0.58 ? 0.48 : 0.68
          const rr = pl.ringInner + u * (pl.ringOuter - pl.ringInner)
          const thickness = (Math.random() - 0.5) * 0.38
          dummy.position.set(Math.cos(ang) * rr, Math.sin(ang) * rr, thickness)
          dummy.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28)
          const sc = 0.042 + Math.pow(Math.random(), 2.3) * 0.095
          dummy.scale.set(sc, sc * (0.7 + Math.random() * 0.5), sc * (0.75 + Math.random() * 0.5))
          dummy.updateMatrix()
          inst.setMatrixAt(k, dummy.matrix)
        }
        inst.instanceMatrix.needsUpdate = true
        pl.root.add(inst)
        pl.belts.push(inst)
      }
    })
  }

  const io = new IntersectionObserver(([e]) => {
    onScreen = e.isIntersecting
    if (onScreen) {
      flushBakes()
      if (!kitRequested) {
        kitRequested = true
        loadPlanetKit().then((kit) => {
          if (kit && !stopped) attachPlanetKit(kit)
        })
      }
      play()
    } else {
      pause()
    }
  })
  io.observe(canvas)
  const onVisibility = () => (document.hidden ? pause() : play())
  const onPointer = (e: PointerEvent) => {
    pointer.tx = (e.clientX / window.innerWidth - 0.5) * 2
    pointer.ty = -(e.clientY / window.innerHeight - 0.5) * 2
    if (drag.active && inspecting) {
      drag.tyaw = THREE.MathUtils.clamp(drag.tyaw - (e.clientX - drag.x) * 0.0085, -1.65, 1.65)
      drag.tpitch = THREE.MathUtils.clamp(drag.tpitch + (e.clientY - drag.y) * 0.0065, -0.85, 0.85)
      drag.x = e.clientX
      drag.y = e.clientY
    }
  }
  const onDown = (e: PointerEvent) => {
    if (!inspecting || externalPaused) return
    drag.active = true
    drag.x = e.clientX
    drag.y = e.clientY
  }
  const onUp = () => {
    drag.active = false
  }
  const ro = new ResizeObserver(resize)
  ro.observe(canvas)
  resize()
  bakeAll()
  document.addEventListener("visibilitychange", onVisibility)
  window.addEventListener("pointermove", onPointer, { passive: true })
  window.addEventListener("pointerdown", onDown, { passive: true })
  window.addEventListener("pointerup", onUp, { passive: true })
  window.addEventListener("pointercancel", onUp, { passive: true })

  return {
    pulseArrival,
    setInspect,
    setPaused,
    dispose: () => {
      pause()
      activeAnims.forEach((a) => a.pause())
      activeAnims.clear()
      io.disconnect()
      ro.disconnect()
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("pointermove", onPointer)
      window.removeEventListener("pointerdown", onDown)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", onUp)
      scene.traverse((o) => {
        if (o.userData.sharedSuit) return
        const m = o as THREE.Mesh
        if (
          m.geometry &&
          !m.geometry.userData.sharedPlanetKit &&
          m.geometry !== sharedShardGeo &&
          m.geometry !== sharedDroneGeo &&
          m.geometry !== sharedMoonGeo
        ) {
          m.geometry.dispose()
        }
        const mat = m.material as THREE.Material | THREE.Material[] | undefined
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
        else mat?.dispose()
      })
      sharedShardGeo.dispose()
      sharedDroneGeo.dispose()
      sharedMoonGeo.dispose()
      env.dispose()
      stopped = true
      baker.dispose()
      nebulaTargets.forEach((t) => t.dispose())
      planets.forEach((p) => p.look.dispose())
      renderer.dispose()
    },
  }
}
