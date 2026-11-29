import * as THREE from "three"
import { animate } from "animejs"
import { createProps } from "./props"

export type Galaxy = {
  /** 0..1 — how far the camera has flown in from deep space */
  arrive: (on: boolean) => void
  setWarp: (amount: number) => void
  /** Skip rendering (the last frame stays on screen), e.g. while another scene owns the screen */
  setPaused: (paused: boolean) => void
  /** Shaders compiled and clouds baked: the first frames won't stall */
  ready: Promise<void>
  dispose: () => void
}

type Options = { reduce: boolean; mobile: boolean; /** The astronaut's suit has arrived (or failed to) */ onSuit?: () => void }

// Deep-cosmos sky dome: sweeping Milky Way band, dark Great Rift dust lanes, and rich Hubble/JWST gas color
const skyDomeVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const skyDomeFragment = /* glsl */ `
  uniform float uTime;
  uniform float uDim;
  uniform float uBloom;
  varying vec3 vDir;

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
    vec3 d = normalize(vDir);
    // Tilt the Milky Way plane diagonally across the viewport
    vec3 galNormal = normalize(vec3(0.42, 0.84, -0.34));
    float lat = dot(d, galNormal);
    float band = exp(-lat * lat * 10.5);
    float broad = exp(-lat * lat * 2.8);

    vec3 flow = d * 2.5 + vec3(uTime * 0.004, -uTime * 0.0025, 0.0);
    float n1 = fbm3(flow);
    float n2 = fbm3(flow * 1.9 + vec3(n1 * 1.45, -n1 * 1.15, 4.2));
    float n3 = fbm3(flow * 3.2 + vec3(7.3, n2 * 1.6, 2.1));

    // Dark Great Rift absorption lane carving deep black space down the galactic equator
    float rift = smoothstep(0.40, 0.70, n3) * exp(-lat * lat * 18.0);

    // Rich deep-space jewel regions contrasted against pitch-dark intergalactic voids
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

    // Fine luminous star-cloud filaments along the galactic ridge
    float ridge = pow(smoothstep(0.38, 0.88, n2), 2.2) * band;
    col += vec3(0.38, 0.56, 0.86) * ridge * 0.32;
    col *= 1.0 - rift * 0.82;

    // Keep voids velvety black so stars, galaxies, and UI copy stay high-contrast
    float gain = (0.28 + 0.24 * uDim) * (1.0 + uBloom * 0.45);
    vec3 lit = (col / (1.0 + col * 0.45)) * gain;
    float alpha = clamp(max(lit.r, max(lit.g, lit.b)) * 1.4, 0.0, 1.0);
    gl_FragColor = vec4(lit, alpha);
  }
`

// Distant "galaxies far, far away": procedural tilted spirals & edge-on dust-lane galaxies
const distantGalaxyVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const distantGalaxyFragment = /* glsl */ `
  uniform vec3 uCore;
  uniform vec3 uArm;
  uniform vec3 uKnot;
  uniform float uTilt;
  uniform float uArms;
  uniform float uSpin;
  uniform float uDust;
  uniform float uTime;
  uniform float uOpacity;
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
    // Project onto an inclined galactic disc
    vec2 p = vec2(uv.x, uv.y / max(0.14, uTilt));
    float r = length(p);
    float diskEdge = 1.0 - smoothstep(0.32, 0.96, length(uv));
    if (diskEdge <= 0.001) discard;

    float ang = atan(p.y, p.x) + uTime * 0.025;
    float logR = log(max(r, 0.025));
    float turb = fbm2(p * 4.2 + vec2(uSpin * 1.7, 2.3));
    float spiralWave = 0.5 + 0.5 * cos(ang * uArms - logR * uSpin + (turb - 0.5) * 2.6);
    float arms = pow(spiralWave, 2.1) * exp(-r * 2.35) * smoothstep(0.05, 0.24, r);

    // Compact glowing bulge + soft elliptical halo
    float core = exp(-r * r * 18.0) * 1.35 + exp(-length(uv * vec2(1.0, 1.5)) * 4.5) * 0.55;
    float halo = exp(-r * 2.6) * 0.34;

    // Star-forming H-II pink/cyan knots dotted along the spiral ridges
    float clumpy = smoothstep(0.56, 0.86, fbm2(p * 11.5 + vec2(ang * 0.6, r * 3.0)));
    float knots = arms * clumpy * 1.25;

    // Optional dark equatorial dust lane (classic Sombrero / Andromeda silhouette)
    float lane = exp(-pow((uv.y + 0.035) * 13.0, 2.0)) * smoothstep(0.95, 0.15, abs(uv.x)) * (0.65 + 0.35 * turb);

    vec3 col = uCore * core + mix(uCore, uArm, smoothstep(0.1, 0.65, r)) * (arms * 1.15 + halo);
    col += uKnot * knots;
    col *= 1.0 - lane * uDust * 0.72;

    vec3 lit = col * diskEdge * uOpacity;
    float alpha = clamp(max(lit.r, max(lit.g, lit.b)), 0.0, 1.0);
    gl_FragColor = vec4(lit, alpha);
  }
`

const galaxyVertex = /* glsl */ `
  uniform float uTime;
  uniform float uSize;
  uniform float uWarp;
  uniform float uDim;
  attribute float aScale;
  attribute float aSeed;
  varying vec3 vColor;
  varying float vTwinkle;

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    // Differential rotation: inner stars orbit faster than the arms
    float r = length(world.xz);
    float angle = atan(world.x, world.z) + uTime * (0.9 / (r + 0.8)) * 0.18;
    world.x = sin(angle) * r;
    world.z = cos(angle) * r;
    vec4 view = viewMatrix * world;
    gl_Position = projectionMatrix * view;
    gl_PointSize = uSize * aScale * (1.0 + uWarp * 1.6) / -view.z;
    vColor = color;
    vTwinkle = (0.65 + 0.35 * sin(uTime * (1.5 + aSeed * 3.0) + aSeed * 40.0)) * uDim;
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
    gl_PointSize = uSize * aScale * (310.0 / -view.z);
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

// Space dust in a tunnel around the viewer, DEPTH units long. It drifts toward them as the page scrolls and
// wraps round to the far end, so scrolling reads as flying through space: the near-field parallax
// emotion-agency.com gets from its rocks and grass. Each speck is a line, a dot at rest, a streak in a hurry
const DEPTH = 40
const dustVertex = /* glsl */ `
  uniform float uTravel; // how far the viewer has flown, in units
  uniform float uStreak; // trail length, from how fast they are flying
  attribute float aEnd;  // 0 the speck, 1 the far end of its trail
  varying float vFade;
  void main() {
    vec3 p = position;
    p.z = mod(p.z + uTravel, ${DEPTH}.0) - ${DEPTH}.0 - aEnd * uStreak;
    // Faint far off, brightest close by, gone before it reaches the lens; the trail fades behind it
    vFade = smoothstep(-${DEPTH}.0, -${DEPTH * 0.55}.0, p.z) * (1.0 - smoothstep(-2.5, -0.6, p.z)) * (1.0 - aEnd * 0.85);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`
const dustFragment = /* glsl */ `
  uniform float uOpacity;
  varying float vFade;
  void main() {
    gl_FragColor = vec4(vec3(0.78, 0.86, 1.0), vFade * uOpacity);
  }
`
// Units flown per px scrolled: about half the tunnel per screen
const FLIGHT = 0.022

/** Soft radial blob drawn on a canvas, used for the core glow and nebula clouds */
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
    // Wispy structure: dim random blobs knocked out of the gradient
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

function buildGalaxy(count: number) {
  const params = { radius: 6.4, branches: 4, spin: 1.08, randomness: 0.34, power: 2.7 }
  const positions = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  const scales = new Float32Array(count)
  const seeds = new Float32Array(count)
  const coreWarm = new THREE.Color("#fff1d6")
  const innerGold = new THREE.Color("#f6ad55")
  const midViolet = new THREE.Color("#a78bfa")
  const armCyan = new THREE.Color("#38bdf8")
  const h2Rose = new THREE.Color("#f472b6")
  const tmp = new THREE.Color()

  for (let i = 0; i < count; i++) {
    const i3 = i * 3
    const radius = Math.pow(Math.random(), 1.38) * params.radius
    const branch = ((i % params.branches) / params.branches) * Math.PI * 2
    const spin = radius * params.spin
    const rand = () => Math.pow(Math.random(), params.power) * (Math.random() < 0.5 ? 1 : -1) * params.randomness * (radius + 0.4)
    const rx = rand()
    const rz = rand()
    positions[i3] = Math.cos(branch + spin) * radius + rx
    positions[i3 + 1] = rand() * (0.42 + 0.18 * Math.exp(-radius * 0.7))
    positions[i3 + 2] = Math.sin(branch + spin) * radius + rz

    const t = radius / params.radius
    const knotRoll = Math.random()
    if (t < 0.18) {
      tmp.copy(coreWarm).lerp(innerGold, t / 0.18)
    } else if (t > 0.18 && t < 0.82 && knotRoll < 0.11) {
      // H-II star-forming pink/magenta emission knots tucked along the spiral arms
      tmp.copy(h2Rose).lerp(coreWarm, Math.random() * 0.32)
    } else if (t < 0.48) {
      tmp.copy(innerGold).lerp(midViolet, (t - 0.18) / 0.3)
    } else {
      tmp.copy(midViolet).lerp(armCyan, (t - 0.48) / 0.52)
    }
    colors[i3] = tmp.r
    colors[i3 + 1] = tmp.g
    colors[i3 + 2] = tmp.b
    scales[i] = knotRoll < 0.06 ? 1.15 + Math.random() * 0.85 : 0.38 + Math.random() * 1.05
    seeds[i] = Math.random()
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3))
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3))
  geo.setAttribute("aScale", new THREE.BufferAttribute(scales, 1))
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1))
  return geo
}

// Harvard spectral palette: blue-white O/B, white A/F, pale gold G, warm amber K, soft coral M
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

  // Orthonormal basis for the diagonal Milky Way plane so ~35% of stars concentrate in the galactic band
  const galN = new THREE.Vector3(0.42, 0.84, -0.34).normalize()
  const galU = new THREE.Vector3().crossVectors(galN, new THREE.Vector3(0, 1, 0)).normalize()
  const galV = new THREE.Vector3().crossVectors(galN, galU).normalize()
  const dir = new THREE.Vector3()

  for (let i = 0; i < count; i++) {
    const r = 42 + Math.random() * 52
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

    // Realistic distribution: mostly crisp blue-white & white, accented with warm gold/amber/coral giants
    const pick = Math.random()
    const sp =
      pick < 0.24 ? STAR_SPECTRA[0] : pick < 0.48 ? STAR_SPECTRA[1] : pick < 0.68 ? STAR_SPECTRA[2] : pick < 0.84 ? STAR_SPECTRA[3] : pick < 0.94 ? STAR_SPECTRA[4] : STAR_SPECTRA[5]
    colors[i * 3] = sp.r
    colors[i * 3 + 1] = sp.g
    colors[i * 3 + 2] = sp.b

    // Power-law magnitudes: many fine pinpoints, occasional bright jewel stars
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
    // Andromeda-style tilted grand spiral perched in open upper-mid-right sky (clear of left headings)
    pos: [14, 13, -58],
    scale: 19,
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
    // Sombrero-style edge-on golden galaxy with a dark absorption lane in far upper-center-right space
    pos: [-4, 17, -66],
    scale: 17,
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
    // Distant teal-violet whirlpool nestled deep in lower-left space below the headings
    pos: [-24, -14, -46],
    scale: 16,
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

// Camera path keyed to page scroll: hero → about → skills (top-down) → projects → contact (dive to the core)
// Each look target sits beside the core so the galaxy stays off to one side of the content
const PATH = [
  new THREE.Vector3(0.5, 2.6, 10.5),
  new THREE.Vector3(7.5, 3.2, 7.5),
  new THREE.Vector3(2.5, 12, 4.5),
  new THREE.Vector3(-9, 1.6, 7),
  new THREE.Vector3(-4.5, 4.5, 10),
  new THREE.Vector3(0.6, 2.2, 7.5),
]
const LOOK = [
  new THREE.Vector3(5.2, -1.9, 0),
  new THREE.Vector3(1.5, 0.4, -5.5),
  new THREE.Vector3(-4.5, 0, -1.5),
  new THREE.Vector3(1.5, 1.2, -6),
  new THREE.Vector3(2.5, 1.5, -3),
  new THREE.Vector3(0, -0.2, 0),
]

export function createGalaxy(canvas: HTMLCanvasElement, { reduce, mobile, onSuit }: Options): Galaxy | null {
  const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 1.75)
  let renderer: THREE.WebGLRenderer
  try {
    // Smooth the astronaut's edges on low-density screens, where it is cheap
    renderer = new THREE.WebGLRenderer({ canvas, antialias: dpr < 1.5, alpha: true, powerPreference: "high-performance" })
  } catch {
    return null
  }
  renderer.setPixelRatio(dpr)
  renderer.setClearColor(0x000000, 0)
  // Filmic response and soft shadows for the lit props; the shader-drawn galaxy is unaffected
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.shadowMap.enabled = !mobile

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 260)
  // The props ride on the camera, so it has to be in the scene graph
  scene.add(camera)
  const path = new THREE.CatmullRomCurve3(PATH, false, "centripetal")
  const lookPath = new THREE.CatmullRomCurve3(LOOK, false, "centripetal")

  // Deep-cosmos procedural Milky Way & colorful ionized gas sky dome (1 draw call, zero seams)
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
    uniforms: { uTime: { value: 0 }, uDim: { value: 1 }, uBloom: { value: 0 } },
  })
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(145, 32, 24), skyDomeMat)
  skyDome.renderOrder = -10
  scene.add(skyDome)

  // Distant procedural galaxies far, far away floating in deep 3D parallax
  const distantGalaxies: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; alpha: number }[] = []
  const distantGeo = new THREE.PlaneGeometry(1, 1)
  const pathCenter = new THREE.Vector3(0, 3, 8)
  for (const spec of mobile ? DISTANT_GALAXIES.slice(0, 2) : DISTANT_GALAXIES) {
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
        uCore: { value: new THREE.Color(spec.core) },
        uArm: { value: new THREE.Color(spec.arm) },
        uKnot: { value: new THREE.Color(spec.knot) },
        uTilt: { value: spec.tilt },
        uArms: { value: spec.arms },
        uSpin: { value: spec.spin },
        uDust: { value: spec.dust },
        uTime: { value: 0 },
        uOpacity: { value: spec.alpha },
      },
    })
    const mesh = new THREE.Mesh(distantGeo, mat)
    mesh.position.set(...spec.pos)
    mesh.scale.setScalar(spec.scale)
    mesh.lookAt(pathCenter)
    mesh.rotateZ(spec.roll)
    mesh.renderOrder = -5
    scene.add(mesh)
    distantGalaxies.push({ mesh, mat, alpha: spec.alpha })
  }

  const galaxyMat = new THREE.ShaderMaterial({
    vertexShader: galaxyVertex,
    fragmentShader: galaxyFragment,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uSize: { value: 26 * dpr }, uWarp: { value: 0 }, uDim: { value: 1 } },
  })
  const galaxy = new THREE.Points(buildGalaxy(mobile ? 30000 : 76000), galaxyMat)
  galaxy.rotation.z = 0.12
  scene.add(galaxy)

  const starsMat = new THREE.ShaderMaterial({
    vertexShader: starsVertex,
    fragmentShader: starsFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uSize: { value: 1.85 * dpr }, uDim: { value: 1 } },
  })
  const stars = new THREE.Points(buildStars(mobile ? 2600 : 6200), starsMat)
  scene.add(stars)

  // Warm champagne galactic bulge glow + rose-violet inner halo
  const coreMat = new THREE.SpriteMaterial({
    map: cloudTexture("rgba(255,244,224,0.96)", "rgba(232,140,210,0.38)"),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    toneMapped: false,
  })
  const core = new THREE.Sprite(coreMat)
  core.scale.set(3.8, 3.8, 1)
  scene.add(core)

  // Richer multi-hue nebula puffs woven around the spiral disc
  const nebulae: THREE.Sprite[] = []
  const tints: [string, string][] = [
    ["rgba(167,139,250,0.58)", "rgba(88,28,135,0.24)"],
    ["rgba(34,211,238,0.52)", "rgba(14,116,144,0.22)"],
    ["rgba(244,114,182,0.50)", "rgba(157,23,77,0.20)"],
    ["rgba(251,191,36,0.38)", "rgba(146,64,14,0.16)"],
    ["rgba(59,130,246,0.48)", "rgba(30,58,138,0.20)"],
  ]
  const discClouds = mobile ? 6 : 11
  for (let i = 0; i < discClouds; i++) {
    const [a, b] = tints[i % tints.length]
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: cloudTexture(a, b, 28),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        opacity: 0.58,
        toneMapped: false,
        rotation: Math.random() * Math.PI,
      }),
    )
    const ang = (i / discClouds) * Math.PI * 2 + Math.random() * 0.6
    const rad = 1.9 + Math.random() * 4.8
    s.position.set(Math.cos(ang) * rad, (Math.random() - 0.5) * 1.15, Math.sin(ang) * rad)
    const sc = 4.2 + Math.random() * 5.2
    s.scale.set(sc, sc, 1)
    nebulae.push(s)
    scene.add(s)
  }

  // Cyber layer: a faint polar targeting grid and a radar pulse ring under the disc
  const grid = new THREE.PolarGridHelper(9, 12, 8, 96, 0x22d3ee, 0x22d3ee)
  const gridMat = grid.material as THREE.LineBasicMaterial
  gridMat.transparent = true
  gridMat.opacity = 0.065
  gridMat.depthWrite = false
  gridMat.toneMapped = false
  grid.position.y = -0.9
  scene.add(grid)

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
  pulse.position.y = -0.88
  scene.add(pulse)

  // The dust rides with the camera, so it is always around the viewer, whichever way the path turns
  const specks = mobile ? 700 : 1600
  const dustAt = new Float32Array(specks * 6)
  const dustEnd = new Float32Array(specks * 2)
  for (let i = 0; i < specks; i++) {
    const x = (Math.random() - 0.5) * 30
    const y = (Math.random() - 0.5) * 18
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
  // A still page (reduced motion) doesn't travel
  dust.visible = !reduce
  camera.add(dust)
  let flown = 0
  let flying = 0
  let rushed = 0

  // A static (reduced-motion) page redraws when the suit lands
  const props = createProps(renderer, scene, camera, { mobile, reduce, invalidate: () => reduce && started && render(performance.now()), onSuit })

  // State + anime.js v4 arrival/warp choreography
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 }
  const motionState = { arrive: reduce ? 1 : 0, warp: 0, bloom: 0 }
  let arriveAnim: ReturnType<typeof animate> | null = null
  let warpAnim: ReturnType<typeof animate> | null = null
  let bloomAnim: ReturnType<typeof animate> | null = null
  let progress = 0
  let time = 0
  let last = performance.now()
  let raf = 0
  const camPos = new THREE.Vector3()
  const camLook = new THREE.Vector3()
  const away = new THREE.Vector3(-6, 16, 46)
  // From deep space the galaxy hangs in the upper corner, clear of the intro's star
  const awayLook = new THREE.Vector3(-11, -6, 0)

  const resize = () => {
    const w = window.innerWidth
    const h = window.innerHeight
    renderer.setSize(w, h, false)
    canvas.style.width = `${w}px`
    canvas.style.height = `${h}px`
    camera.aspect = w / h
    // Keep the disc framed on tall phone screens
    camera.fov = w < h ? 72 : 55
    camera.updateProjectionMatrix()
  }

  const scrollProgress = () => {
    const max = document.documentElement.scrollHeight - window.innerHeight
    return max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0
  }

  const render = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    const warp = motionState.warp

    if (!reduce) {
      time += dt * (1 + warp * 7)
      // The camera keeps up with the (already smoothed) scroll, so the sky moves with the page
      progress += (scrollProgress() - progress) * Math.min(1, dt * 10)
      pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 3)
      pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 3)
    }

    const h = window.innerHeight
    const dim = 1 - Math.min(1, Math.max(0, (window.scrollY - h * 0.3) / (h * 0.7))) * 0.44
    const e = motionState.arrive

    skyDomeMat.uniforms.uTime.value = time
    skyDomeMat.uniforms.uDim.value = dim * e
    skyDomeMat.uniforms.uBloom.value = motionState.bloom
    skyDome.rotation.y = time * 0.0022

    for (let i = 0; i < distantGalaxies.length; i++) {
      const dg = distantGalaxies[i]
      dg.mat.uniforms.uTime.value = time
      dg.mat.uniforms.uOpacity.value = dg.alpha * (0.62 + 0.38 * dim) * e
    }

    galaxyMat.uniforms.uTime.value = time
    galaxyMat.uniforms.uWarp.value = warp
    starsMat.uniforms.uTime.value = time
    galaxyMat.uniforms.uDim.value = dim
    starsMat.uniforms.uDim.value = 0.72 + 0.28 * dim
    coreMat.opacity = dim * (1 + motionState.bloom * 0.2)

    path.getPointAt(progress, camPos)
    lookPath.getPointAt(progress, camLook)
    camPos.lerpVectors(away, camPos, e)
    camLook.lerpVectors(awayLook, camLook, e)
    camPos.x += pointer.x * 0.55
    camPos.y += pointer.y * 0.35
    camera.position.copy(camPos)
    camera.lookAt(camLook)
    camera.fov += ((window.innerWidth < window.innerHeight ? 72 : 55) + warp * 18 - camera.fov) * 0.1
    camera.updateProjectionMatrix()

    for (let i = 0; i < nebulae.length; i++) {
      nebulae[i].material.rotation += dt * 0.02 * (i % 2 ? 1 : -1)
      nebulae[i].material.opacity = 0.58 * dim
    }
    const cycle = (time * 0.18) % 1
    pulse.scale.setScalar(0.5 + cycle * 8.5)
    pulseMat.opacity = (1 - cycle) * 0.2 * dim
    gridMat.opacity = 0.065 * dim
    stars.rotation.y = time * 0.004

    // Distance scrolled drives gentle near-field flight; clamp instant jump spikes so hash jumps never smear dust over text
    const scrolled = progress * Math.max(0, document.documentElement.scrollHeight - h)
    rushed += warp * dt * 60
    const next = scrolled * FLIGHT + rushed
    const delta = Math.min(Math.abs(next - flown), 1.4)
    flying += (delta / Math.max(dt, 1e-3) - flying) * Math.min(1, dt * 6)
    flown = next
    dustMat.uniforms.uTravel.value = flown
    dustMat.uniforms.uStreak.value = 0.02 + Math.min(5.5, flying * 0.045 + warp * 5)
    dustMat.uniforms.uOpacity.value = (0.22 + 0.58 * Math.min(1, scrolled / (h * 0.6))) * e

    props.update(reduce ? 0 : dt, e)

    renderer.render(scene, camera)
  }

  let paused = false
  const loop = (now: number) => {
    if (paused) last = now
    else render(now)
    raf = requestAnimationFrame(loop)
  }

  const onPointer = (e: PointerEvent) => {
    pointer.tx = (e.clientX / window.innerWidth - 0.5) * 2
    pointer.ty = -(e.clientY / window.innerHeight - 0.5) * 2
  }
  // Nothing renders until every shader has compiled (off the main thread)
  let started = false
  let live = true
  const onVisibility = () => {
    cancelAnimationFrame(raf)
    if (started && !document.hidden && !reduce) {
      last = performance.now()
      raf = requestAnimationFrame(loop)
    }
  }
  const onResize = () => {
    resize()
    if (reduce && started) render(performance.now())
  }
  const onScroll = () => reduce && started && ((progress = scrollProgress()), render(performance.now()))

  resize()
  window.addEventListener("resize", onResize)
  window.addEventListener("scroll", onScroll, { passive: true })
  window.addEventListener("pointermove", onPointer, { passive: true })
  document.addEventListener("visibilitychange", onVisibility)
  // Direct3D's shader compiler is slow: compile everything in the background, then start drawing
  const ready = Promise.all([renderer.compileAsync(scene, camera).catch(() => {}), props.ready]).then(() => {
    if (!live) return
    started = true
    if (reduce) render(performance.now())
    else raf = requestAnimationFrame(loop)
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
      // Fly in smoothly from deep space with an outExpo arrival and a brief cosmic bloom
      arriveAnim = animate(motionState, { arrive: 1, duration: 2400, ease: "outExpo" })
      warpAnim?.cancel()
      motionState.warp = 1
      warpAnim = animate(motionState, { warp: 0, duration: 1150, ease: "outExpo" })
      motionState.bloom = 0.85
      bloomAnim = animate(motionState, { bloom: 0, duration: 1650, ease: "outExpo" })
    },
    setPaused: (p) => {
      paused = p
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
      cancelAnimationFrame(raf)
      arriveAnim?.cancel()
      warpAnim?.cancel()
      bloomAnim?.cancel()
      props.dispose()
      window.removeEventListener("resize", onResize)
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("pointermove", onPointer)
      document.removeEventListener("visibilitychange", onVisibility)
      scene.traverse((o) => {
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
    },
  }
}
