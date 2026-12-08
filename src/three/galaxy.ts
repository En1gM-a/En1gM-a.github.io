import * as THREE from "three"
import { animate } from "animejs"
import { scrollKinematics } from "../scrollKinematics"
import { soundEngine } from "../audio/engine"
import { galaxyBus, type ExperienceMode } from "./bus"
import { spaceEnvironment } from "./env"
import { createFlightCurves, createSectionAnchors, mapScrollToFlightU } from "./flightPath"
import { createCameraComposer } from "./cameraComposer"
import { createFlightPilot, type PilotControlInput } from "./flightPilot"
import { CRUISE_WAYPOINTS, PILOT_RELAY_POS, STAR_LANDMARKS } from "./starSystemLayout"
import { createStarSystem, type StarSystem } from "./starSystem"
import { createCorridor } from "./corridor"
import { createProps } from "./props"

export type Galaxy = {
  /** 0..1 — how far the camera has flown in from deep space */
  arrive: (on: boolean) => void
  setWarp: (amount: number) => void
  /** Switch live between stabilized Steady portfolio scroll ("steady") and Cinematic Space Flight ("pilot") */
  setExperienceMode: (mode: ExperienceMode) => void
  /** Pilot flight commands when Space Flight mode is active */
  pilot: {
    setInput: (partial: Partial<PilotControlInput>) => void
    warpTo: (landmarkId: string) => boolean
    lockOrbit: (landmarkId?: string) => boolean
    breakOrbit: () => void
    resumeCruise: () => void
  }
  /** Skip rendering (the last frame stays on screen), e.g. while another scene owns the screen */
  setPaused: (paused: boolean) => void
  /** Shaders compiled and clouds baked: the first frames won't stall */
  ready: Promise<void>
  dispose: () => void
}

type Options = {
  reduce: boolean
  mobile: boolean
  /** The astronaut's suit has arrived (or failed to) */
  onSuit?: () => void
  /** Fired if the WebGL context is lost and fails to restore, so the host can remount or fall back */
  onContextLost?: () => void
}

// Equirectangular bake + 1-tap sample for the Milky Way sky dome (eliminates 128 live 3D hashes/px per frame)
const bakeQuadVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

const skyDomeVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const skyDomeBakeFragment = /* glsl */ `
  varying vec2 vUv;

  float hash3(vec3 p) {
    p = fract(p * vec3(443.897, 441.423, 437.195));
    p += dot(p, p.yzx + 19.19);
    return fract((p.x + p.y) * p.z);
  }
  float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash3(i);
    float n100 = hash3(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash3(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash3(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash3(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash3(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash3(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash3(i + vec3(1.0, 1.0, 1.0));
    return mix(
      mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
      mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
      f.z
    );
  }
  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise3(p);
      p = p * 2.07 + vec3(13.1, 7.7, 5.3);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float phi = vUv.x * 6.2831853;
    float theta = (1.0 - vUv.y) * 3.1415927;
    vec3 d = vec3(-cos(phi) * sin(theta), cos(theta), sin(phi) * sin(theta));
    vec3 galNormal = normalize(vec3(0.42, 0.84, -0.34));
    float lat = dot(d, galNormal);
    float band = exp(-lat * lat * 10.5);
    float broad = exp(-lat * lat * 2.8);

    vec3 flow = d * 2.5;
    float n1 = fbm3(flow);
    float n2 = fbm3(flow * 1.9 + vec3(n1 * 1.45, -n1 * 1.15, 4.2));
    float n3 = fbm3(flow * 3.2 + vec3(7.3, n2 * 1.6, 2.1));

    float rift = smoothstep(0.40, 0.70, n3) * exp(-lat * lat * 18.0);

    vec3 deepIndigo = vec3(0.025, 0.045, 0.14);
    vec3 tealGas    = vec3(0.04, 0.34, 0.46);
    vec3 violetGas  = vec3(0.22, 0.09, 0.46);
    vec3 roseGas    = vec3(0.54, 0.12, 0.34);
    vec3 goldCore   = vec3(0.72, 0.44, 0.18);

    float tealMask   = smoothstep(0.42, 0.78, n2) * smoothstep(-0.25, 0.65, d.x + n1 * 0.5);
    float roseMask   = smoothstep(0.48, 0.82, n1 * 0.55 + n3 * 0.55) * smoothstep(-0.2, 0.7, -d.x + d.y * 0.6);
    float violetMask = smoothstep(0.38, 0.76, fbm3(d * 1.7 + vec3(3.1, 8.4, 1.9)));
    float warmMask   = smoothstep(0.48, 0.84, n2) * band;

    vec3 col = deepIndigo * broad * 0.72;
    col += violetGas * violetMask * (0.12 + 0.55 * broad);
    col += tealGas * tealMask * (0.18 + 0.65 * band);
    col += roseGas * roseMask * (0.16 + 0.62 * band);
    col += goldCore * warmMask * 0.44;

    float ridge = pow(smoothstep(0.38, 0.88, n2), 2.2) * band;
    col += vec3(0.38, 0.56, 0.86) * ridge * 0.32;
    col *= 1.0 - rift * 0.82;

    gl_FragColor = vec4(col / (1.0 + col * 0.45), 1.0);
  }
`

const skyDomeFragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uDim;
  uniform float uBloom;
  varying vec2 vUv;
  void main() {
    vec3 base = texture2D(uMap, vUv).rgb;
    float gain = (0.28 + 0.24 * uDim) * (1.0 + uBloom * 0.45);
    vec3 lit = base * gain;
    float alpha = clamp(max(lit.r, max(lit.g, lit.b)) * 1.4, 0.0, 1.0);
    gl_FragColor = vec4(lit, alpha);
  }
`

// Distant "galaxies far, far away": baked once per spec into 256x256 textures, sampled cheaply at runtime
const distantGalaxyVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const distantGalaxyBakeFragment = /* glsl */ `
  uniform vec3 uCore;
  uniform vec3 uArm;
  uniform vec3 uKnot;
  uniform float uTilt;
  uniform float uArms;
  uniform float uSpin;
  uniform float uDust;
  varying vec2 vUv;

  float hash2(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
      mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  float fbm2(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
    for (int i = 0; i < 3; i++) {
      v += a * noise2(p);
      p = m * p;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 uv = (vUv - 0.5) * 2.0;
    vec2 p = vec2(uv.x, uv.y / max(0.14, uTilt));
    float r = length(p);
    float diskEdge = 1.0 - smoothstep(0.32, 0.96, length(uv));
    if (diskEdge <= 0.001) {
      gl_FragColor = vec4(0.0);
      return;
    }

    float ang = atan(p.y, p.x);
    float logR = log(max(r, 0.025));
    float turb = fbm2(p * 4.2 + vec2(uSpin * 1.7, 2.3));
    float spiralWave = 0.5 + 0.5 * cos(ang * uArms - logR * uSpin + (turb - 0.5) * 2.6);
    float arms = pow(spiralWave, 2.1) * exp(-r * 2.35) * smoothstep(0.05, 0.24, r);

    float core = exp(-r * r * 18.0) * 1.35 + exp(-length(uv * vec2(1.0, 1.5)) * 4.5) * 0.55;
    float halo = exp(-r * 2.6) * 0.34;

    float clumpy = smoothstep(0.56, 0.86, fbm2(p * 11.5 + vec2(ang * 0.6, r * 3.0)));
    float knots = arms * clumpy * 1.25;

    float lane = exp(-pow((uv.y + 0.035) * 13.0, 2.0)) * smoothstep(0.95, 0.15, abs(uv.x)) * (0.65 + 0.35 * turb);

    vec3 col = uCore * core + mix(uCore, uArm, smoothstep(0.1, 0.65, r)) * (arms * 1.15 + halo);
    col += uKnot * knots;
    col *= 1.0 - lane * uDust * 0.72;

    vec3 lit = col * diskEdge;
    float alpha = clamp(max(lit.r, max(lit.g, lit.b)), 0.0, 1.0);
    gl_FragColor = vec4(lit, alpha);
  }
`

const distantGalaxyFragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    vec4 t = texture2D(uMap, vUv);
    gl_FragColor = vec4(t.rgb * uOpacity, t.a * uOpacity);
  }
`

const galaxyVertex = /* glsl */ `
  uniform float uTime;
  uniform float uSize;
  uniform float uMaxSize;
  uniform float uWarp;
  uniform float uDim;
  attribute float aScale;
  attribute float aSeed;
  varying vec3 vColor;
  varying float vTwinkle;

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    // Differential rotation: inner stars orbit faster than the outer rim
    float r = length(world.xz);
    float angle = atan(world.x, world.z) + uTime * (1.2 / (r + 1.4)) * 0.16;
    world.x = sin(angle) * r;
    world.z = cos(angle) * r;
    vec4 view = viewMatrix * world;
    gl_Position = projectionMatrix * view;
    float depth = max(1.2, -view.z);
    float nearSoft = smoothstep(0.8, 3.2, -view.z);
    gl_PointSize = clamp(uSize * aScale * (1.0 + uWarp * 1.6) / depth, 1.1, uMaxSize);
    vColor = color;
    vTwinkle = (0.65 + 0.35 * sin(uTime * (1.5 + aSeed * 3.0) + aSeed * 40.0)) * uDim * nearSoft;
  }
`

const galaxyFragment = /* glsl */ `
  varying vec3 vColor;
  varying float vTwinkle;
  void main() {
    float d = distance(gl_PointCoord, vec2(0.5));
    float strength = pow(max(0.0, 1.0 - d * 2.0), 2.5);
    float core = exp(-d * d * 26.0) * 0.35;
    vec3 col = mix(vColor, vec3(1.0), core) * (strength + core * 0.45) * vTwinkle;
    gl_FragColor = vec4(col, strength);
  }
`

const starsVertex = /* glsl */ `
  uniform float uTime;
  uniform float uSize;
  uniform float uDim;
  attribute float aSeed;
  attribute float aScale;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * view;
    gl_PointSize = uSize * aScale * (340.0 / max(10.0, -view.z));
    vColor = aColor;
    vAlpha = (0.52 + 0.48 * sin(uTime * (0.65 + aSeed * 2.1) + aSeed * 90.0)) * uDim;
  }
`

const starsFragment = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = distance(gl_PointCoord, vec2(0.5));
    float core = exp(-d * d * 42.0);
    float halo = pow(max(0.0, 1.0 - d * 2.0), 2.8) * 0.72;
    float s = core + halo;
    vec3 col = mix(vColor, vec3(1.0), core * 0.65);
    gl_FragColor = vec4(col * s, s * vAlpha);
  }
`

// Bidirectional near-field space dust tunnel: streams forward on scroll down, reverses smoothly on scroll up
const DEPTH = 44
const DEPTH_F = DEPTH.toFixed(1)
const DEPTH_MID_F = (DEPTH * 0.55).toFixed(1)
const dustVertex = /* glsl */ `
  uniform float uTravel;
  uniform float uStreak;
  attribute float aEnd;
  varying float vFade;
  void main() {
    vec3 p = position;
    float wrapped = mod(mod(p.z + uTravel, ${DEPTH_F}) + ${DEPTH_F}, ${DEPTH_F});
    p.z = wrapped - ${DEPTH_F} - aEnd * uStreak;
    vFade = smoothstep(-${DEPTH_F}, -${DEPTH_MID_F}, p.z) * (1.0 - smoothstep(-2.6, -0.65, p.z)) * (1.0 - aEnd * 0.85);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`
const dustFragment = /* glsl */ `
  uniform float uOpacity;
  varying float vFade;
  void main() {
    gl_FragColor = vec4(vec3(0.78, 0.88, 1.0), vFade * uOpacity);
  }
`

const FLIGHT_VEL = 0.018

/** Soft radial blob drawn on a canvas, used for the core glow and disc nebula clouds */
function cloudTexture(inner: string, outer: string, noise = 0) {
  const size = 256
  const c = document.createElement("canvas")
  c.width = c.height = size
  const ctx = c.getContext("2d")!
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  g.addColorStop(0, inner)
  g.addColorStop(0.45, outer)
  g.addColorStop(1, "rgba(0,0,0,0)")
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  if (noise) {
    ctx.globalCompositeOperation = "destination-out"
    for (let i = 0; i < noise; i++) {
      const x = Math.random() * size
      const y = Math.random() * size
      const r = 10 + Math.random() * 40
      const h = ctx.createRadialGradient(x, y, 0, x, y, r)
      h.addColorStop(0, `rgba(0,0,0,${0.25 + Math.random() * 0.35})`)
      h.addColorStop(1, "rgba(0,0,0,0)")
      ctx.fillStyle = h
      ctx.fillRect(x - r, y - r, r * 2, r * 2)
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** Enlarged radius-11.5 spiral galaxy with enriched outer-rim star wisps and H-II emission knots */
function buildGalaxy(count: number) {
  const params = { radius: 11.5, branches: 4, spin: 0.62, randomness: 0.36, power: 2.6 }
  const positions = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  const scales = new Float32Array(count)
  const seeds = new Float32Array(count)
  const coreWarm = new THREE.Color("#fff1d6")
  const innerGold = new THREE.Color("#f6ad55")
  const midViolet = new THREE.Color("#a78bfa")
  const armCyan = new THREE.Color("#38bdf8")
  const rimIce = new THREE.Color("#7dd3fc")
  const h2Rose = new THREE.Color("#f472b6")
  const tmp = new THREE.Color()

  for (let i = 0; i < count; i++) {
    const i3 = i * 3
    // Subtle outer-rim boost so skimming along r = 10.5..13.5 feels lush and volumetric
    const isRimWisp = i % 7 === 0
    const radius = isRimWisp
      ? params.radius * (0.66 + Math.pow(Math.random(), 0.9) * 0.44)
      : Math.pow(Math.random(), 1.32) * params.radius
    const branch = ((i % params.branches) / params.branches) * Math.PI * 2
    const spin = radius * params.spin
    const spread = params.randomness * (isRimWisp ? 1.25 : 1.0)
    const rand = () => Math.pow(Math.random(), params.power) * (Math.random() < 0.5 ? 1 : -1) * spread * (radius + 0.6)
    const rx = rand()
    const rz = rand()
    positions[i3] = Math.cos(branch + spin) * radius + rx
    positions[i3 + 1] = rand() * (0.38 + 0.24 * Math.exp(-radius * 0.35))
    positions[i3 + 2] = Math.sin(branch + spin) * radius + rz

    const t = Math.min(1, radius / params.radius)
    const knotRoll = Math.random()
    if (t < 0.16) {
      tmp.copy(coreWarm).lerp(innerGold, t / 0.16)
    } else if (t > 0.18 && t < 0.94 && knotRoll < 0.12) {
      tmp.copy(h2Rose).lerp(coreWarm, Math.random() * 0.32)
    } else if (t < 0.48) {
      tmp.copy(innerGold).lerp(midViolet, (t - 0.16) / 0.32)
    } else if (t < 0.84) {
      tmp.copy(midViolet).lerp(armCyan, (t - 0.48) / 0.36)
    } else {
      tmp.copy(armCyan).lerp(rimIce, (t - 0.84) / 0.16)
    }
    colors[i3] = tmp.r
    colors[i3 + 1] = tmp.g
    colors[i3 + 2] = tmp.b
    scales[i] = knotRoll < 0.06 ? 1.15 + Math.random() * 0.85 : 0.4 + Math.random() * 1.05
    seeds[i] = Math.random()
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3))
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3))
  geo.setAttribute("aScale", new THREE.BufferAttribute(scales, 1))
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1))
  return geo
}

const STAR_SPECTRA = [
  new THREE.Color("#9ec5ff"),
  new THREE.Color("#cfe4ff"),
  new THREE.Color("#f5f7ff"),
  new THREE.Color("#fff1d6"),
  new THREE.Color("#ffd099"),
  new THREE.Color("#ff9a7a"),
]

function buildStars(count: number) {
  const positions = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  const scales = new Float32Array(count)
  const seeds = new Float32Array(count)

  const galN = new THREE.Vector3(0.42, 0.84, -0.34).normalize()
  const galU = new THREE.Vector3().crossVectors(galN, new THREE.Vector3(0, 1, 0)).normalize()
  const galV = new THREE.Vector3().crossVectors(galN, galU).normalize()
  const dir = new THREE.Vector3()

  for (let i = 0; i < count; i++) {
    const r = 58 + Math.random() * 62
    const inBand = Math.random() < 0.38
    if (inBand) {
      const lon = Math.random() * Math.PI * 2
      const lat = (Math.random() - 0.5 + (Math.random() - 0.5)) * 0.34
      const cLat = Math.cos(lat)
      dir
        .set(0, 0, 0)
        .addScaledVector(galU, Math.cos(lon) * cLat)
        .addScaledVector(galV, Math.sin(lon) * cLat)
        .addScaledVector(galN, Math.sin(lat))
        .normalize()
    } else {
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      dir.set(Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta))
    }
    positions[i * 3] = dir.x * r
    positions[i * 3 + 1] = dir.y * r
    positions[i * 3 + 2] = dir.z * r

    const pick = Math.random()
    const sp =
      pick < 0.24 ? STAR_SPECTRA[0] : pick < 0.48 ? STAR_SPECTRA[1] : pick < 0.68 ? STAR_SPECTRA[2] : pick < 0.84 ? STAR_SPECTRA[3] : pick < 0.94 ? STAR_SPECTRA[4] : STAR_SPECTRA[5]
    colors[i * 3] = sp.r
    colors[i * 3 + 1] = sp.g
    colors[i * 3 + 2] = sp.b

    scales[i] = 0.42 + Math.pow(Math.random(), 2.4) * 1.75
    seeds[i] = Math.random()
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3))
  geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3))
  geo.setAttribute("aScale", new THREE.BufferAttribute(scales, 1))
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1))
  return geo
}

type DistantGalaxySpec = {
  pos: [number, number, number]
  scale: number
  roll: number
  core: string
  arm: string
  knot: string
  tilt: number
  arms: number
  spin: number
  dust: number
  alpha: number
}

const DISTANT_GALAXIES: DistantGalaxySpec[] = [
  {
    pos: [24, 19, -76],
    scale: 24,
    roll: 0.34,
    core: "#fff1d0",
    arm: "#60a5fa",
    knot: "#f472b6",
    tilt: 0.42,
    arms: 2,
    spin: 5.4,
    dust: 0.48,
    alpha: 0.82,
  },
  {
    pos: [-8, 25, -86],
    scale: 22,
    roll: -0.22,
    core: "#ffe7b3",
    arm: "#f59e0b",
    knot: "#fb7185",
    tilt: 0.2,
    arms: 2,
    spin: 6.2,
    dust: 0.92,
    alpha: 0.76,
  },
  {
    pos: [-36, -18, -68],
    scale: 20,
    roll: -0.48,
    core: "#f3e8ff",
    arm: "#2dd4bf",
    knot: "#e879f9",
    tilt: 0.58,
    arms: 3,
    spin: 4.8,
    dust: 0.35,
    alpha: 0.72,
  },
]

export function createGalaxy(host: HTMLElement, { reduce, mobile, onSuit, onContextLost }: Options): Galaxy | null {
  const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 1.75)
  let renderer: THREE.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({ antialias: dpr < 1.5, alpha: true, powerPreference: "high-performance" })
  } catch {
    return null
  }
  const canvas = renderer.domElement
  canvas.className = "absolute inset-0 h-full w-full"
  host.replaceChildren(canvas)
  renderer.setPixelRatio(dpr)
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.shadowMap.enabled = !mobile
  // Two-pass rendering: Pass 1 clears color+depth for worldScene; Pass 2 clears depth only for astroScene
  renderer.autoClear = false

  const env = spaceEnvironment(renderer)
  const worldScene = new THREE.Scene()
  worldScene.environment = env
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 320)
  // The bidirectional dust tunnel rides on the camera inside worldScene
  worldScene.add(camera)

  const anchors = createSectionAnchors()
  const curves = createFlightCurves()
  const coarsePointer = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches
  const composer = createCameraComposer(curves, { mobile, reduce, coarsePointer })

  // Bake Milky Way sky dome & distant galaxies once into render targets so steady playback uses 1 texture fetch/px
  const distantSpecs = mobile ? DISTANT_GALAXIES.slice(0, 2) : DISTANT_GALAXIES
  const skyBakeRT = new THREE.WebGLRenderTarget(mobile ? 512 : 1024, mobile ? 256 : 512, {
    depthBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
  })
  const distantBakeRTs = distantSpecs.map(
    () =>
      new THREE.WebGLRenderTarget(256, 256, {
        depthBuffer: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      }),
  )
  const bakeBackdrop = () => {
    const prev = renderer.getRenderTarget()
    const bakeScene = new THREE.Scene()
    const bakeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const bakeGeo = new THREE.PlaneGeometry(2, 2)
    const skyBakeMat = new THREE.ShaderMaterial({ vertexShader: bakeQuadVertex, fragmentShader: skyDomeBakeFragment })
    const bakeQuad = new THREE.Mesh(bakeGeo, skyBakeMat)
    bakeScene.add(bakeQuad)

    renderer.setRenderTarget(skyBakeRT)
    renderer.clear(true, false, false)
    renderer.render(bakeScene, bakeCam)

    const dgBakeMat = new THREE.ShaderMaterial({
      vertexShader: bakeQuadVertex,
      fragmentShader: distantGalaxyBakeFragment,
      uniforms: {
        uCore: { value: new THREE.Color() },
        uArm: { value: new THREE.Color() },
        uKnot: { value: new THREE.Color() },
        uTilt: { value: 0.4 },
        uArms: { value: 2 },
        uSpin: { value: 5 },
        uDust: { value: 0.5 },
      },
    })
    bakeQuad.material = dgBakeMat
    for (let i = 0; i < distantSpecs.length; i++) {
      const spec = distantSpecs[i]
      dgBakeMat.uniforms.uCore.value.set(spec.core)
      dgBakeMat.uniforms.uArm.value.set(spec.arm)
      dgBakeMat.uniforms.uKnot.value.set(spec.knot)
      dgBakeMat.uniforms.uTilt.value = spec.tilt
      dgBakeMat.uniforms.uArms.value = spec.arms
      dgBakeMat.uniforms.uSpin.value = spec.spin
      dgBakeMat.uniforms.uDust.value = spec.dust
      renderer.setRenderTarget(distantBakeRTs[i])
      renderer.clear(true, false, false)
      renderer.render(bakeScene, bakeCam)
    }

    renderer.setRenderTarget(prev)
    bakeGeo.dispose()
    skyBakeMat.dispose()
    dgBakeMat.dispose()
  }
  bakeBackdrop()

  // Deep-cosmos baked Milky Way sky dome (1 draw call, 1 texture tap/px)
  const skyDomeMat = new THREE.ShaderMaterial({
    vertexShader: skyDomeVertex,
    fragmentShader: skyDomeFragment,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uMap: { value: skyBakeRT.texture }, uDim: { value: 1 }, uBloom: { value: 0 } },
  })
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(185, 32, 24), skyDomeMat)
  skyDome.renderOrder = -10
  worldScene.add(skyDome)

  // Distant baked spiral galaxies floating in deep 3D parallax beyond the outer rim
  const distantGalaxies: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; alpha: number }[] = []
  const distantGeo = new THREE.PlaneGeometry(1, 1)
  const pathCenter = new THREE.Vector3(0, 4, 4)
  for (let i = 0; i < distantSpecs.length; i++) {
    const spec = distantSpecs[i]
    const mat = new THREE.ShaderMaterial({
      vertexShader: distantGalaxyVertex,
      fragmentShader: distantGalaxyFragment,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      uniforms: {
        uMap: { value: distantBakeRTs[i].texture },
        uOpacity: { value: spec.alpha },
      },
    })
    const mesh = new THREE.Mesh(distantGeo, mat)
    mesh.position.set(...spec.pos)
    mesh.scale.setScalar(spec.scale)
    mesh.lookAt(pathCenter)
    mesh.rotateZ(spec.roll)
    mesh.renderOrder = -5
    worldScene.add(mesh)
    distantGalaxies.push({ mesh, mat, alpha: spec.alpha })
  }

  const galaxyMat = new THREE.ShaderMaterial({
    vertexShader: galaxyVertex,
    fragmentShader: galaxyFragment,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uSize: { value: 36 * dpr },
      uMaxSize: { value: 18 * dpr },
      uWarp: { value: 0 },
      uDim: { value: 1 },
    },
  })
  const galaxy = new THREE.Points(buildGalaxy(mobile ? 22000 : 48000), galaxyMat)
  galaxy.rotation.z = 0.12
  worldScene.add(galaxy)

  const starsMat = new THREE.ShaderMaterial({
    vertexShader: starsVertex,
    fragmentShader: starsFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uSize: { value: 1.9 * dpr }, uDim: { value: 1 } },
  })
  const stars = new THREE.Points(buildStars(mobile ? 2600 : 6200), starsMat)
  worldScene.add(stars)

  // Warm champagne galactic bulge glow + rose-violet inner halo
  const coreMat = new THREE.SpriteMaterial({
    map: cloudTexture("rgba(255,244,224,0.96)", "rgba(232,140,210,0.38)"),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    toneMapped: false,
  })
  const core = new THREE.Sprite(coreMat)
  core.scale.set(6.2, 6.2, 1)
  worldScene.add(core)

  // Multi-hue nebula puffs woven through the enlarged spiral disc and outer rim
  const nebulae: THREE.Sprite[] = []
  const tints: [string, string][] = [
    ["rgba(167,139,250,0.56)", "rgba(88,28,135,0.22)"],
    ["rgba(34,211,238,0.50)", "rgba(14,116,144,0.20)"],
    ["rgba(244,114,182,0.48)", "rgba(157,23,77,0.18)"],
    ["rgba(251,191,36,0.36)", "rgba(146,64,14,0.14)"],
    ["rgba(59,130,246,0.46)", "rgba(30,58,138,0.18)"],
  ]
  const discClouds = mobile ? 7 : 13
  for (let i = 0; i < discClouds; i++) {
    const [a, b] = tints[i % tints.length]
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: cloudTexture(a, b, 28),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        opacity: 0.54,
        toneMapped: false,
        rotation: Math.random() * Math.PI,
      }),
    )
    const ang = (i / discClouds) * Math.PI * 2 + Math.random() * 0.6
    const rad = 3.2 + Math.random() * 7.8
    s.position.set(Math.cos(ang) * rad, (Math.random() - 0.5) * 1.6, Math.sin(ang) * rad)
    const sc = 6.2 + Math.random() * 7.4
    s.scale.set(sc, sc, 1)
    nebulae.push(s)
    worldScene.add(s)
  }

  // Cyber layer: faint polar targeting grid and radar pulse ring under the enlarged disc
  const grid = new THREE.PolarGridHelper(16, 12, 8, 96, 0x22d3ee, 0x22d3ee)
  const gridMat = grid.material as THREE.LineBasicMaterial
  gridMat.transparent = true
  gridMat.opacity = 0.06
  gridMat.depthWrite = false
  gridMat.toneMapped = false
  grid.position.y = -1.35
  worldScene.add(grid)

  const pulseMat = new THREE.MeshBasicMaterial({
    color: 0x67e8f9,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  })
  const pulse = new THREE.Mesh(new THREE.RingGeometry(0.98, 1, 128), pulseMat)
  pulse.rotation.x = -Math.PI / 2
  pulse.position.y = -1.32
  worldScene.add(pulse)

  // Bidirectional near-field dust & star-stream tunnel riding with the camera
  const specks = mobile ? 700 : 1600
  const dustAt = new Float32Array(specks * 6)
  const dustEnd = new Float32Array(specks * 2)
  for (let i = 0; i < specks; i++) {
    const x = (Math.random() - 0.5) * 34
    const y = (Math.random() - 0.5) * 20
    const z = -Math.random() * DEPTH
    dustAt.set([x, y, z, x, y, z], i * 6)
    dustEnd.set([0, 1], i * 2)
  }
  const dustGeo = new THREE.BufferGeometry()
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustAt, 3))
  dustGeo.setAttribute("aEnd", new THREE.BufferAttribute(dustEnd, 1))
  const dustMat = new THREE.ShaderMaterial({
    uniforms: { uTravel: { value: 0 }, uStreak: { value: 0.02 }, uOpacity: { value: 0 } },
    vertexShader: dustVertex,
    fragmentShader: dustFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const dust = new THREE.LineSegments(dustGeo, dustMat)
  dust.frustumCulled = false
  dust.visible = !reduce
  camera.add(dust)

  // World-space asteroid/ice corridor, volumetric nebulae, jewel stars, and left-flank Orbital Relay
  const corridor = createCorridor(renderer, curves.flightCurve, { mobile, reduce, dpr, lookCurve: curves.lookCurve })
  worldScene.add(corridor.root)

  // Pass 2: isolated cockpit scene for the interactive EVA astronaut
  const props = createProps(renderer, env, {
    mobile,
    reduce,
    invalidate: () => reduce && started && render(performance.now()),
    onSuit,
  })

  const stopScrollFallback = scrollKinematics.startWindowFallback()

  const pilotEngine = createFlightPilot(STAR_LANDMARKS, CRUISE_WAYPOINTS, { mobile })
  let starSystem: StarSystem | null = null
  let experienceMode: ExperienceMode = "steady"
  let pilotVis = 0
  let propsFade = 1
  let exitBlend = 0
  const exitFromPos = new THREE.Vector3()
  const exitFromQuat = new THREE.Quaternion()
  let lastLockCandidate: string | null = null
  let blackHoleFired = false

  const pointer = { tx: 0, ty: 0 }
  const motionState = { arrive: reduce ? 1 : 0, warp: 0, bloom: 0 }
  let arriveAnim: ReturnType<typeof animate> | null = null
  let warpAnim: ReturnType<typeof animate> | null = null
  let bloomAnim: ReturnType<typeof animate> | null = null
  let flown = 0
  let streakSmooth = 0.02
  let lastTeleport = scrollKinematics.sample(0).teleportCount
  let time = 0
  let last = performance.now()
  let raf = 0

  const resize = () => {
    const w = Math.max(1, window.innerWidth)
    const h = Math.max(1, window.innerHeight)
    renderer.setSize(w, h, false)
    canvas.style.width = `${w}px`
    canvas.style.height = `${h}px`
    camera.aspect = w / h
    camera.fov = w < h ? 70 : 55
    camera.updateProjectionMatrix()
    anchors.measure()
  }

  const render = (now: number) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
    last = now
    const warp = motionState.warp

    if (!reduce) {
      time += dt * (1 + warp * 7)
    }

    const inPilot = experienceMode === "pilot" && !reduce
    const kin = scrollKinematics.sample(reduce ? 0 : dt)
    const teleported = kin.teleportCount !== lastTeleport
    if (teleported) lastTeleport = kin.teleportCount

    const targetU = mapScrollToFlightU(window.scrollY, anchors.read())
    const h = Math.max(1, window.innerHeight)
    const dim = inPilot ? 1 : 1 - Math.min(1, Math.max(0, (window.scrollY - h * 0.3) / (h * 0.7))) * 0.44
    const e = motionState.arrive

    let camRoll = 0
    let camSpeed = 0
    let camDir = 1
    let camU = targetU

    if (inPilot) {
      pilotVis = Math.min(1, pilotVis + dt * 2.4)
      propsFade = Math.max(0, propsFade - dt * 3.5)
      const snap = pilotEngine.update(camera, dt, camera.aspect)
      camRoll = (snap.rollDeg * Math.PI) / 180
      camSpeed = snap.speedNorm
      camDir = 1
      camU = 0.45

      if (starSystem) starSystem.update(camera, time, dt, pilotVis, true)
      galaxyBus.pilot.emitHud(snap)

      if (snap.lockCandidateId && snap.lockCandidateId !== lastLockCandidate && snap.subMode !== "orbit") {
        soundEngine.playPilotTargetLock()
      }
      lastLockCandidate = snap.lockCandidateId

      soundEngine.setPilotAudio({
        speed: snap.speedNorm,
        boosting: snap.boosting,
        warping: snap.warping,
        nearestPlanetIndex: snap.nearestPlanetIndex,
        planetProx: snap.nearestPlanetProx,
        planetPan: snap.nearestPlanetPan,
        inspecting: snap.subMode === "orbit",
        blackHolePull: snap.blackHolePull,
      })

      if (snap.blackHoleCaptured && !blackHoleFired) {
        blackHoleFired = true
        galaxyBus.pilot.triggerPlunge()
      }

      // Dramatic bidirectional / hyperspace starlight dust stream driven by spacecraft speed + boost/warp
      const pilotFlow = snap.speedUnits * (snap.warping ? 1.45 : snap.boosting ? 1.15 : 0.72) * dt
      flown += pilotFlow
      const targetStreak = 0.08 + snap.speedNorm * 2.6 + (snap.boosting ? 3.2 : 0) + (snap.warping ? 4.6 : 0)
      streakSmooth += (targetStreak - streakSmooth) * Math.min(1, dt * 8)
      dustMat.uniforms.uTravel.value = flown
      dustMat.uniforms.uStreak.value = streakSmooth
      dustMat.uniforms.uOpacity.value = (0.34 + snap.speedNorm * 0.46 + (snap.boosting || snap.warping ? 0.2 : 0)) * e
    } else {
      pilotVis = Math.max(0, pilotVis - dt * 3.2)
      propsFade = Math.min(1, propsFade + dt * 2.8)
      if (starSystem && pilotVis > 0) starSystem.update(camera, time, dt, pilotVis, false)
      else if (starSystem) starSystem.root.visible = false

      const camState = composer.update(camera, {
        dt: reduce ? 0 : dt,
        time,
        targetU,
        arrive: e,
        warp,
        speed: kin.speed,
        direction: kin.direction,
        pointerX: pointer.tx,
        pointerY: pointer.ty,
        aspect: camera.aspect,
        teleported,
        mode: "steady",
      })
      camRoll = camState.roll
      camSpeed = camState.speed
      camDir = camState.direction
      camU = camState.u

      if (exitBlend > 0 && !reduce) {
        exitBlend = Math.max(0, exitBlend - dt / 0.55)
        const k = exitBlend * exitBlend * (3 - 2 * exitBlend)
        camera.position.lerp(exitFromPos, k)
        camera.quaternion.slerp(exitFromQuat, k)
      }

      if (!reduce) {
        if (teleported) {
          streakSmooth = 0.02
        } else {
          const deltaTravel = THREE.MathUtils.clamp(kin.velocityPxPerSec * FLIGHT_VEL * dt, -1.6, 1.6) + warp * dt * 58
          flown += deltaTravel
          const flowSign = warp > 0.12 ? 1 : camDir < -0.15 ? -1 : 1
          const targetStreak = (0.02 + Math.min(5.4, camSpeed * 1.05 + warp * 5.0)) * flowSign
          streakSmooth += (targetStreak - streakSmooth) * Math.min(1, dt * 8)
        }
        dustMat.uniforms.uTravel.value = flown
        dustMat.uniforms.uStreak.value = streakSmooth
        dustMat.uniforms.uOpacity.value = (0.24 + 0.56 * Math.min(1, window.scrollY / (h * 0.55) + camSpeed * 0.35)) * e
      }
    }

    skyDomeMat.uniforms.uDim.value = dim * e
    skyDomeMat.uniforms.uBloom.value = motionState.bloom
    skyDome.rotation.y = time * 0.0022

    for (let i = 0; i < distantGalaxies.length; i++) {
      const dg = distantGalaxies[i]
      dg.mat.uniforms.uOpacity.value = dg.alpha * (0.62 + 0.38 * dim) * e
    }

    galaxyMat.uniforms.uTime.value = time
    galaxyMat.uniforms.uWarp.value = warp
    starsMat.uniforms.uTime.value = time
    galaxyMat.uniforms.uDim.value = dim
    starsMat.uniforms.uDim.value = 0.72 + 0.28 * dim
    coreMat.opacity = dim * (1 + motionState.bloom * 0.2)

    for (let i = 0; i < nebulae.length; i++) {
      nebulae[i].material.rotation += (reduce ? 0 : dt) * 0.018 * (i % 2 ? 1 : -1)
      nebulae[i].material.opacity = 0.54 * dim
    }
    const cycle = (time * 0.18) % 1
    pulse.scale.setScalar(0.8 + cycle * 15)
    pulseMat.opacity = (1 - cycle) * 0.18 * dim
    gridMat.opacity = 0.06 * dim
    stars.rotation.y = time * 0.004

    corridor.update(time, reduce ? 0 : dt, dim, e, camU, inPilot || pilotVis > 0.05 ? PILOT_RELAY_POS : undefined)
    props.update(reduce ? 0 : dt, e, {
      roll: camRoll,
      speed: camSpeed,
      direction: camDir,
      fov: camera.fov,
      aspect: camera.aspect,
      near: camera.near,
      far: camera.far,
      teleported,
      pilotFade: propsFade,
    })

    // Two-pass render: Pass 1 world space -> depth clear -> Pass 2 foreground EVA astronaut
    renderer.clear(true, true, false)
    renderer.render(worldScene, camera)
    if (propsFade > 0.02) {
      renderer.clearDepth()
      renderer.render(props.scene, props.camera)
    }
  }

  let paused = false
  let started = false
  let live = true
  let contextLost = false
  let lostTimer = 0

  const shouldRun = () =>
    live && started && !contextLost && !document.hidden && !reduce && (!paused || experienceMode === "pilot")

  const loop = (now: number) => {
    raf = 0
    if (!shouldRun()) return
    render(now)
    if (shouldRun()) raf = requestAnimationFrame(loop)
  }

  const syncLoop = () => {
    if (shouldRun()) {
      if (!raf) {
        last = performance.now()
        raf = requestAnimationFrame(loop)
      }
    } else if (raf) {
      cancelAnimationFrame(raf)
      raf = 0
    }
  }

  const onPointer = (e: PointerEvent) => {
    pointer.tx = (e.clientX / window.innerWidth - 0.5) * 2
    pointer.ty = -(e.clientY / window.innerHeight - 0.5) * 2
  }

  const onVisibility = () => syncLoop()
  const onResize = () => {
    resize()
    if (reduce && started && !contextLost) render(performance.now())
  }
  const onScroll = () => reduce && started && !contextLost && render(performance.now())
  const onLost = (e: Event) => {
    e.preventDefault()
    contextLost = true
    syncLoop()
    window.clearTimeout(lostTimer)
    lostTimer = window.setTimeout(() => {
      if (live && contextLost) onContextLost?.()
    }, 1500)
  }
  const onRestored = () => {
    contextLost = false
    window.clearTimeout(lostTimer)
    if (!live) return
    bakeBackdrop()
    resize()
    render(performance.now())
    syncLoop()
  }

  resize()
  window.addEventListener("resize", onResize)
  window.addEventListener("scroll", onScroll, { passive: true })
  window.addEventListener("pointermove", onPointer, { passive: true })
  document.addEventListener("visibilitychange", onVisibility)
  canvas.addEventListener("webglcontextlost", onLost)
  canvas.addEventListener("webglcontextrestored", onRestored)

  // Warm both Pass 1 & Pass 2 shaders off the main thread, capped at 4.5s so a slow/flaky GPU driver
  // can never stall the galaxy from starting its render loop
  const warmup = Promise.all([
    renderer.compileAsync(worldScene, camera).catch(() => {}),
    renderer.compileAsync(props.scene, props.camera).catch(() => {}),
    corridor.ready,
  ])
  let readyTimer = 0
  const ready = Promise.race([
    warmup,
    new Promise<void>((resolve) => {
      readyTimer = window.setTimeout(resolve, 4500)
    }),
  ]).then(() => {
    window.clearTimeout(readyTimer)
    if (!live || contextLost) return
    started = true
    last = performance.now()
    render(last)
    syncLoop()
  })

  return {
    ready,
    arrive: (on) => {
      arriveAnim?.cancel()
      bloomAnim?.cancel()
      if (reduce) {
        motionState.arrive = 1
        return
      }
      if (!on) {
        motionState.arrive = 0
        motionState.warp = 0
        motionState.bloom = 0
        return
      }
      arriveAnim = animate(motionState, { arrive: 1, duration: 2400, ease: "outExpo" })
      warpAnim?.cancel()
      motionState.warp = 1
      warpAnim = animate(motionState, { warp: 0, duration: 1150, ease: "outExpo" })
      motionState.bloom = 0.85
      bloomAnim = animate(motionState, { bloom: 0, duration: 1650, ease: "outExpo" })
    },
    setExperienceMode: (next) => {
      if (next === experienceMode) return
      experienceMode = next
      if (next === "pilot" && !reduce) {
        if (!starSystem) {
          starSystem = createStarSystem(renderer, { mobile, reduce })
          worldScene.add(starSystem.root)
        }
        blackHoleFired = false
        lastLockCandidate = null
        exitBlend = 0
        pilotEngine.enter(camera)
        // Brief warp ignition bloom when launching into Space Flight
        bloomAnim?.cancel()
        motionState.bloom = 0.55
        bloomAnim = animate(motionState, { bloom: 0, duration: 950, ease: "outExpo" })
      } else {
        exitFromPos.copy(camera.position)
        exitFromQuat.copy(camera.quaternion)
        exitBlend = 1
        blackHoleFired = false
        lastLockCandidate = null
        soundEngine.stopPilotAudio()
      }
      syncLoop()
    },
    pilot: {
      setInput: (partial) => pilotEngine.setInput(partial),
      warpTo: (id) => {
        const ok = pilotEngine.warpTo(id)
        if (ok) soundEngine.playPilotBoostIgnite()
        return ok
      },
      lockOrbit: (id) => {
        const ok = pilotEngine.lockOrbit(id)
        if (ok) soundEngine.playInspect(true)
        return ok
      },
      breakOrbit: () => {
        pilotEngine.breakOrbit()
        soundEngine.playInspect(false)
      },
      resumeCruise: () => pilotEngine.resumeCruise(),
    },
    setPaused: (p) => {
      paused = p
      syncLoop()
    },
    setWarp: (amount) => {
      if (reduce) return
      warpAnim?.cancel()
      warpAnim = animate(motionState, {
        warp: amount,
        duration: amount > motionState.warp ? 380 : 620,
        ease: "outExpo",
      })
      if (amount > 0.25) {
        bloomAnim?.cancel()
        bloomAnim = animate(motionState, { bloom: amount * 0.65, duration: 360, ease: "outQuad" })
      } else {
        bloomAnim?.cancel()
        bloomAnim = animate(motionState, { bloom: 0, duration: 640, ease: "outExpo" })
      }
    },
    dispose: () => {
      live = false
      started = false
      window.clearTimeout(readyTimer)
      window.clearTimeout(lostTimer)
      syncLoop()
      arriveAnim?.cancel()
      warpAnim?.cancel()
      bloomAnim?.cancel()
      stopScrollFallback()
      anchors.dispose()
      corridor.dispose()
      starSystem?.dispose()
      starSystem = null
      props.dispose()
      skyBakeRT.dispose()
      distantBakeRTs.forEach((rt) => rt.dispose())
      worldScene.environment = null
      env.dispose()
      window.removeEventListener("resize", onResize)
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("pointermove", onPointer)
      document.removeEventListener("visibilitychange", onVisibility)
      canvas.removeEventListener("webglcontextlost", onLost)
      canvas.removeEventListener("webglcontextrestored", onRestored)
      worldScene.traverse((o) => {
        if (o.userData.sharedSuit) return
        const m = o as THREE.Mesh
        if (m.geometry && m.geometry !== distantGeo) m.geometry.dispose()
        const mat = m.material as THREE.Material | THREE.Material[] | undefined
        const mats = Array.isArray(mat) ? mat : mat ? [mat] : []
        for (const x of mats) {
          ;(x as THREE.SpriteMaterial).map?.dispose()
          x.dispose()
        }
      })
      distantGeo.dispose()
      renderer.dispose()
      canvas.remove()
    },
  }
}
