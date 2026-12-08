import * as THREE from "three"
import { createTimeline } from "animejs"

export type CorePlanet = {
  setAccent: (hex: string | null) => void
  setSteer: (speed: number, tilt: number) => void
  dispose: () => void
}

const DEFAULT_HEX = "#a78bfa"

const sphereVertex = /* glsl */ `
  varying vec3 vNormalV;
  varying vec3 vLocalPos;
  varying vec3 vViewPos;
  void main() {
    vLocalPos = position;
    vNormalV = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`

const sphereFragment = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform vec3 uAccent;
  uniform float uPulse;
  varying vec3 vNormalV;
  varying vec3 vLocalPos;
  varying vec3 vViewPos;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
      mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
      f.z
    );
  }
  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * noise(p);
      p = p * 2.04 + vec3(1.7, 9.2, 3.1);
      a *= 0.5;
    }
    return v / 0.875;
  }
  float fbm2(vec3 p) {
    return (noise(p) * 0.67 + noise(p * 2.08 + vec3(3.1, 7.4, 1.9)) * 0.33);
  }

  void main() {
    vec3 p = normalize(vLocalPos);
    float w = fbm3(p * 2.8 + vec3(uTime * 0.14, 0.0, -uTime * 0.1));
    float lat = p.y * 5.2 + (w - 0.5) * 1.65;
    float band = 0.5 + 0.5 * sin(lat * 2.4 + w * 3.0);
    float fine = fbm2(vec3(p.x * 3.2, p.y * 10.0, p.z * 3.2) + w * 2.2 - vec3(uTime * 0.18, 0.0, 0.0));
    float vein = smoothstep(0.64, 0.88, fine);

    vec3 deep = vec3(0.055, 0.032, 0.14);
    vec3 mid = mix(vec3(0.26, 0.12, 0.54), uAccent * 0.65, 0.52);
    vec3 bright = mix(vec3(0.92, 0.90, 1.0), uAccent * 1.25, 0.62);
    vec3 albedo = mix(deep, mid, smoothstep(0.18, 0.84, band * 0.65 + fine * 0.35));
    albedo = mix(albedo, bright, vein * 0.72);

    vec3 n = normalize(vNormalV);
    vec3 L = normalize(vec3(-0.55, 0.48, 0.68));
    vec3 V = normalize(-vViewPos);
    float ndl = dot(n, L);
    float day = smoothstep(-0.18, 0.72, ndl);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(n, H), 0.0), 42.0) * day;

    vec3 col = albedo * (0.14 + day * 1.15);
    col += uAccent * vein * (0.25 + uPulse * 0.85);
    col += vec3(0.95, 0.97, 1.0) * spec * 0.42;

    // Fresnel cyan/accent atmospheric limb glow
    float rim = pow(1.0 - max(dot(n, V), 0.0), 2.5);
    col += uAccent * rim * (0.85 + 0.55 * smoothstep(-0.2, 0.6, ndl) + uPulse * 0.9);
    gl_FragColor = vec4(col, 1.0);
  }
`

const atmoFragment = /* glsl */ `
  precision highp float;
  uniform vec3 uAccent;
  uniform float uPulse;
  varying vec3 vNormalV;
  varying vec3 vViewPos;
  void main() {
    vec3 n = normalize(-vNormalV);
    vec3 V = normalize(-vViewPos);
    float ndv = clamp(dot(n, V), 0.0, 1.0);
    float shell = pow(ndv, 3.0) * smoothstep(0.0, 0.25, ndv);
    vec3 col = mix(uAccent, vec3(1.0), pow(ndv, 5.0) * 0.35) * (1.25 + uPulse * 1.0);
    float a = clamp(shell * (0.88 + uPulse * 0.4), 0.0, 1.0);
    gl_FragColor = vec4(col * a, a);
  }
`

const ringFragment = /* glsl */ `
  precision highp float;
  uniform vec3 uAccent;
  uniform float uTime;
  uniform float uPulse;
  varying vec3 vLocalPos;
  void main() {
    float r = length(vLocalPos.xy);
    float u = clamp((r - 1.32) / (1.84 - 1.32), 0.0, 1.0);
    float ang = atan(vLocalPos.y, vLocalPos.x);
    float bands = 0.55 + 0.45 * sin(u * 38.0) * cos(u * 11.0);
    float gap = 1.0 - exp(-pow((u - 0.56) / 0.05, 2.0)) * 0.85;
    float edge = smoothstep(0.0, 0.12, u) * (1.0 - smoothstep(0.84, 1.0, u));
    float sweep = 0.72 + 0.28 * sin(ang * 3.0 - uTime * 1.6);
    float a = bands * gap * edge * sweep * (0.48 + uPulse * 0.35);
    vec3 col = mix(uAccent, vec3(0.95, 0.98, 1.0), 0.22 + uPulse * 0.3);
    gl_FragColor = vec4(col * a, a);
  }
`

/**
 * Miniature 3D Three.js core planet for the Skills OrbitSystem:
 * procedural banded plasma globe, BackSide Fresnel atmosphere, tilted energy ring,
 * instanced orbiting star motes, and anime.js v4 color & impulse choreography.
 */
export function mountCorePlanet(container: HTMLElement, { reduce }: { reduce: boolean }): CorePlanet | null {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
  let renderer: THREE.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({ antialias: dpr < 1.5, alpha: true, powerPreference: "high-performance" })
  } catch {
    return null
  }
  renderer.setPixelRatio(dpr)
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.domElement.className = "pointer-events-none absolute inset-0 h-full w-full"
  renderer.domElement.setAttribute("aria-hidden", "true")
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 30)
  camera.position.set(0, 0.14, 6.2)

  const root = new THREE.Group()
  scene.add(root)

  const accent = new THREE.Color(DEFAULT_HEX)
  const fx = { r: accent.r, g: accent.g, b: accent.b, pulse: 0, spinKick: 0 }

  const planetGeo = new THREE.SphereGeometry(1, 56, 42)
  const planetMat = new THREE.ShaderMaterial({
    vertexShader: sphereVertex,
    fragmentShader: sphereFragment,
    uniforms: {
      uTime: { value: 0 },
      uAccent: { value: accent.clone() },
      uPulse: { value: 0 },
    },
  })
  const planet = new THREE.Mesh(planetGeo, planetMat)
  root.add(planet)

  const atmoGeo = new THREE.SphereGeometry(1.22, 42, 32)
  const atmoMat = new THREE.ShaderMaterial({
    vertexShader: sphereVertex,
    fragmentShader: atmoFragment,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uAccent: { value: accent.clone() },
      uPulse: { value: 0 },
    },
  })
  root.add(new THREE.Mesh(atmoGeo, atmoMat))

  // Tilted 3D energy ring
  const ringGeo = new THREE.RingGeometry(1.32, 1.84, 96, 1)
  const ringMat = new THREE.ShaderMaterial({
    vertexShader: sphereVertex,
    fragmentShader: ringFragment,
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
      uAccent: { value: accent.clone() },
      uTime: { value: 0 },
      uPulse: { value: 0 },
    },
  })
  const ring = new THREE.Mesh(ringGeo, ringMat)
  ring.rotation.set(Math.PI / 2 - 0.34, 0.24, 0)
  root.add(ring)

  // 110 instanced sparkling micro-satellites / orbital ice motes (1 draw call)
  const moteCount = 110
  const moteGeo = new THREE.OctahedronGeometry(0.022, 0)
  const moteMat = new THREE.MeshBasicMaterial({ color: accent.clone(), transparent: true, opacity: 0.78 })
  const motes = new THREE.InstancedMesh(moteGeo, moteMat, moteCount)
  const dummy = new THREE.Object3D()
  for (let i = 0; i < moteCount; i++) {
    const a = (i / moteCount) * Math.PI * 2 + Math.random() * 0.2
    const rad = 1.36 + Math.random() * 0.5
    dummy.position.set(Math.cos(a) * rad, Math.sin(a) * rad, (Math.random() - 0.5) * 0.08)
    const sc = 0.5 + Math.random() * 1.1
    dummy.scale.setScalar(sc)
    dummy.updateMatrix()
    motes.setMatrixAt(i, dummy.matrix)
  }
  motes.instanceMatrix.needsUpdate = true
  motes.quaternion.copy(ring.quaternion)
  root.add(motes)

  const steer = { speed: 1, tilt: 0.34 }
  let activeAnim: ReturnType<typeof createTimeline> | null = null

  const setAccent = (hex: string | null) => {
    const target = new THREE.Color(hex ?? DEFAULT_HEX)
    activeAnim?.pause()
    if (reduce) {
      fx.r = target.r
      fx.g = target.g
      fx.b = target.b
      fx.pulse = 0
      syncColors()
      renderer.render(scene, camera)
      return
    }
    activeAnim = createTimeline()
    activeAnim
      .add(fx, { r: target.r, g: target.g, b: target.b, duration: 480, ease: "outExpo" }, 0)
      .add(fx, { pulse: hex ? 1 : 0.35, spinKick: hex ? 2.4 : 0.6, duration: 220, ease: "outQuad" }, 0)
      .add(fx, { pulse: 0, spinKick: 0, duration: 760, ease: "outExpo" }, 220)
  }

  const white = new THREE.Color("#ffffff")
  const syncColors = () => {
    planetMat.uniforms.uAccent.value.setRGB(fx.r, fx.g, fx.b)
    atmoMat.uniforms.uAccent.value.setRGB(fx.r, fx.g, fx.b)
    ringMat.uniforms.uAccent.value.setRGB(fx.r, fx.g, fx.b)
    moteMat.color.setRGB(fx.r, fx.g, fx.b).lerp(white, 0.3)
    planetMat.uniforms.uPulse.value = fx.pulse
    atmoMat.uniforms.uPulse.value = fx.pulse
    ringMat.uniforms.uPulse.value = fx.pulse
  }

  let elapsed = 0
  let last = performance.now()
  let running = false
  let onScreen = false
  let disposed = false

  const resize = () => {
    const w = Math.max(1, container.clientWidth)
    const h = Math.max(1, container.clientHeight)
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    // Re-paint immediately when idle/paused so a viewport resize while offscreen never leaves a cleared blank buffer
    if (!running && !disposed) {
      syncColors()
      renderer.render(scene, camera)
    }
  }
  const ro = new ResizeObserver(resize)
  ro.observe(container)
  resize()

  const frame = (now: number) => {
    if (disposed) return
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
    last = now
    elapsed += dt

    const spinRate = 0.28 * steer.speed + fx.spinKick
    planet.rotation.y += dt * spinRate
    motes.rotation.z += dt * (0.22 * steer.speed + fx.spinKick * 0.45)
    root.rotation.x += (steer.tilt * 0.55 - 0.16 - root.rotation.x) * Math.min(1, dt * 6)
    root.rotation.z = -0.18

    planetMat.uniforms.uTime.value = elapsed
    ringMat.uniforms.uTime.value = elapsed
    syncColors()
    renderer.render(scene, camera)
  }

  const play = () => {
    if (reduce || running || !onScreen || document.hidden || disposed) return
    running = true
    last = performance.now()
    renderer.setAnimationLoop(frame)
  }
  const pause = () => {
    running = false
    renderer.setAnimationLoop(null)
  }

  const io = new IntersectionObserver(([e]) => {
    onScreen = e.isIntersecting
    if (onScreen) play()
    else pause()
  })
  io.observe(container)
  const onVisibility = () => (document.hidden ? pause() : play())
  document.addEventListener("visibilitychange", onVisibility)

  // Paint a clean initial frame (also serves as the reduced-motion still)
  syncColors()
  renderer.render(scene, camera)

  return {
    setAccent,
    setSteer: (speed, tilt) => {
      steer.speed = speed
      steer.tilt = tilt
    },
    dispose: () => {
      disposed = true
      pause()
      activeAnim?.pause()
      io.disconnect()
      ro.disconnect()
      document.removeEventListener("visibilitychange", onVisibility)
      planetGeo.dispose()
      planetMat.dispose()
      atmoGeo.dispose()
      atmoMat.dispose()
      ringGeo.dispose()
      ringMat.dispose()
      moteGeo.dispose()
      moteMat.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
