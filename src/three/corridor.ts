import * as THREE from "three"
import { sampleCorridorFrames } from "./flightPath"
import { generateCorridorLayout } from "./corridorLayout"
import { bakeNebulae, nebulaMaterial } from "./nebula"

export type Corridor = {
  root: THREE.Group
  /** Modular world-space landmark anchor (currently holds the procedural Orbital Relay Beacon) */
  landmarkMount: THREE.Group
  /** Resolves once the world-space Hubble nebula textures finish baking */
  ready: Promise<void>
  update: (
    time: number,
    dt: number,
    dim: number,
    arrive: number,
    u: number,
    pilotRelayPos?: readonly [number, number, number],
  ) => void
  dispose: () => void
}

const spikeVertex = /* glsl */ `
  uniform float uTime;
  uniform float uPx;
  uniform float uFade;
  attribute float aScale;
  attribute float aSeed;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float depth = -mv.z;
    float nearFade = smoothstep(2.4, 8.5, depth);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(uPx * aScale * (24.0 / max(6.0, depth)), 2.0, uPx * 2.2);
    vColor = aColor;
    vAlpha = uFade * nearFade * (0.76 + 0.24 * sin(uTime * (0.9 + aSeed * 1.4) + aSeed * 50.0));
  }
`

const spikeFragment = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    if (vAlpha <= 0.01) discard;
    vec2 p = gl_PointCoord - 0.5;
    float r = length(p);
    float core = exp(-r * r * 220.0);
    float halo = exp(-r * r * 28.0) * 0.22;
    float spikes = (exp(-abs(p.x) * 70.0) * exp(-abs(p.y) * 5.5) + exp(-abs(p.y) * 70.0) * exp(-abs(p.x) * 5.5)) * 0.78;
    float a = (core + halo + spikes) * (1.0 - smoothstep(0.32, 0.5, r));
    gl_FragColor = vec4(mix(vColor, vec3(1.0), core * 0.82), a * vAlpha);
  }
`

const smooth = (k: number) => k * k * (3 - 2 * k)

function createRng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Deterministic cratered-basalt asteroid built on an INDEXED SphereGeometry so computeVertexNormals()
 * produces smooth sculptural rock curvature instead of flat non-indexed polyhedron facets.
 */
function createAsteroidGeometry(seed: number): THREE.BufferGeometry {
  const rand = createRng(seed)
  const geo = new THREE.SphereGeometry(1, 24, 18)
  const pos = geo.attributes.position as THREE.BufferAttribute
  const colors = new Float32Array(pos.count * 3)

  const waves = Array.from({ length: 6 }, () => {
    const dir = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize()
    return { dir, f: 1.5 + rand() * 4.2, ph: rand() * Math.PI * 2, amp: 0.04 + rand() * 0.09 }
  })
  const craters = Array.from({ length: 5 }, () => {
    const dir = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize()
    return { dir, r: 0.24 + rand() * 0.24, depth: 0.08 + rand() * 0.08 }
  })
  const stretch = new THREE.Vector3(1.0 + (rand() - 0.5) * 0.24, 0.72 + rand() * 0.26, 0.8 + rand() * 0.24)
  const v = new THREE.Vector3()
  // Moody obsidian-basalt palette so peripheral rocks silhouette cinematically without chalky glare
  const baseDark = new THREE.Color(0x0f0e17)
  const baseMid = new THREE.Color(0x211e2e)
  const baseRim = new THREE.Color(0x3a354d)
  const tmp = new THREE.Color()

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize()
    let rad = 1.0
    for (const w of waves) rad += Math.sin(v.dot(w.dir) * w.f + w.ph) * w.amp

    let ao = 0.52
    for (const c of craters) {
      const ang = Math.acos(THREE.MathUtils.clamp(v.dot(c.dir), -1, 1))
      if (ang < c.r) {
        const k = ang / c.r
        rad -= (1 - k * k) * c.depth
        ao -= (1 - k) * 0.34
      } else if (ang < c.r * 1.32) {
        const k = (ang - c.r) / (c.r * 0.32)
        const rim = Math.sin(k * Math.PI)
        rad += rim * c.depth * 0.24
        ao += rim * 0.22
      }
    }

    ao = THREE.MathUtils.clamp(ao + (rad - 1.0) * 0.75, 0.08, 1.0)
    if (ao < 0.5) tmp.copy(baseDark).lerp(baseMid, ao * 2)
    else tmp.copy(baseMid).lerp(baseRim, (ao - 0.5) * 2)

    v.multiplyScalar(Math.max(0.55, rad)).multiply(stretch)
    pos.setXYZ(i, v.x, v.y, v.z)
    colors[i * 3] = tmp.r
    colors[i * 3 + 1] = tmp.g
    colors[i * 3 + 2] = tmp.b
  }

  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  return geo
}

/** Compact frosted-meteorite / interstellar ice-chip rocklet catching crisp cool glints */
function createIceChipGeometry(): THREE.BufferGeometry {
  const rand = createRng(0x41ce99)
  const geo = new THREE.SphereGeometry(1, 12, 10)
  const pos = geo.attributes.position as THREE.BufferAttribute
  const colors = new Float32Array(pos.count * 3)
  const waves = Array.from({ length: 4 }, () => {
    const dir = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize()
    return { dir, f: 2.2 + rand() * 3.0, ph: rand() * Math.PI * 2, amp: 0.1 + rand() * 0.12 }
  })
  const cDark = new THREE.Color(0x28435e)
  const cFrost = new THREE.Color(0x7cc8e6)
  const tmp = new THREE.Color()
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize()
    let r = 1.0
    for (const w of waves) r += Math.sin(v.dot(w.dir) * w.f + w.ph) * w.amp
    tmp.copy(cDark).lerp(cFrost, THREE.MathUtils.clamp((r - 0.82) * 2.4, 0.15, 0.95))
    v.multiplyScalar(Math.max(0.5, r))
    v.set(v.x * 1.25, v.y * 0.72, v.z * 0.85)
    pos.setXYZ(i, v.x, v.y, v.z)
    colors[i * 3] = tmp.r
    colors[i * 3 + 1] = tmp.g
    colors[i * 3 + 2] = tmp.b
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  return geo
}

/**
 * Patches an OPAQUE MeshStandardMaterial (transparent: false, depthWrite: true) so instanced rocks:
 * 1. Tumble entirely on the GPU via per-instance `aSpin` (axis + angular speed).
 * 2. Render in the opaque pass ahead of additive stars/nebulae/dust (zero depth-cutout silhouettes).
 * 3. Dissolve smoothly via a 4x4 ordered Bayer screen-door pattern both near the lens (2.0..4.8u)
 *    and far down the spiral arm (18..29u) so distant corridor rocks never pile over the Hero galaxy.
 */
function patchInstancedCorridorMaterial(
  mat: THREE.MeshStandardMaterial,
  timeUniform: { value: number },
  fadeUniform: { value: number },
  cacheKey: string,
) {
  mat.transparent = false
  mat.depthWrite = true
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCorridorTime = timeUniform
    shader.uniforms.uCorridorFade = fadeUniform

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec4 aSpin;
        uniform float uCorridorTime;
        varying float vCorridorDepth;
        vec3 corridorRot(vec3 v, vec3 axis, float ang) {
          float c = cos(ang);
          float s = sin(ang);
          return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
        }`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
        float spinAng = uCorridorTime * aSpin.w;
        objectNormal = corridorRot(objectNormal, aSpin.xyz, spinAng);`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        transformed = corridorRot(transformed, aSpin.xyz, spinAng);`,
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vCorridorDepth = -mvPosition.z;`,
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uCorridorFade;
        varying float vCorridorDepth;
        float bayer4(vec2 p) {
          vec2 c = mod(floor(p), 4.0);
          int x = int(c.x);
          int y = int(c.y);
          int idx = y * 4 + x;
          float m = 0.0;
          if (idx == 0) m = 0.0; else if (idx == 1) m = 8.0; else if (idx == 2) m = 2.0; else if (idx == 3) m = 10.0;
          else if (idx == 4) m = 12.0; else if (idx == 5) m = 4.0; else if (idx == 6) m = 14.0; else if (idx == 7) m = 6.0;
          else if (idx == 8) m = 3.0; else if (idx == 9) m = 11.0; else if (idx == 10) m = 1.0; else if (idx == 11) m = 9.0;
          else if (idx == 12) m = 15.0; else if (idx == 13) m = 7.0; else if (idx == 14) m = 13.0; else m = 5.0;
          return (m + 0.5) / 16.0;
        }`,
      )
      .replace(
        "#include <dithering_fragment>",
        `float nearFade = smoothstep(2.0, 4.8, vCorridorDepth);
        float farFade = 1.0 - smoothstep(18.0, 29.0, vCorridorDepth);
        float vis = nearFade * farFade * uCorridorFade;
        if (vis < 0.02 || (vis < 0.99 && vis < bayer4(gl_FragCoord.xy))) discard;
        #include <dithering_fragment>`,
      )
  }
  mat.customProgramCacheKey = () => cacheKey
}

function createSolarTexture() {
  const c = document.createElement("canvas")
  c.width = 256
  c.height = 96
  const x = c.getContext("2d")!
  x.fillStyle = "#08163a"
  x.fillRect(0, 0, 256, 96)
  for (let i = 0; i < 16; i++) {
    for (let j = 0; j < 6; j++) {
      const g = x.createLinearGradient(i * 16, j * 16, i * 16 + 16, j * 16 + 16)
      g.addColorStop(0, "#1d3b8a")
      g.addColorStop(1, "#38bdf8")
      x.fillStyle = g
      x.fillRect(i * 16 + 1, j * 16 + 1, 14, 14)
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** Multi-part procedural PBR Orbital Relay Beacon moored in world space along the outer rim */
function createOrbitalRelay() {
  const group = new THREE.Group()
  const solarTex = createSolarTexture()

  const goldFoil = new THREE.MeshStandardMaterial({ color: 0xd4a44c, metalness: 0.9, roughness: 0.32, envMapIntensity: 1.25 })
  const titanium = new THREE.MeshStandardMaterial({ color: 0xd8e0ee, metalness: 0.55, roughness: 0.38, envMapIntensity: 0.9 })
  const darkAlloy = new THREE.MeshStandardMaterial({ color: 0x2a3145, metalness: 0.72, roughness: 0.45, envMapIntensity: 0.8 })
  const solarMat = new THREE.MeshStandardMaterial({ map: solarTex, metalness: 0.62, roughness: 0.24, envMapIntensity: 1.25 })
  const dishMat = new THREE.MeshStandardMaterial({ color: 0xe6ecf5, metalness: 0.3, roughness: 0.42, envMapIntensity: 0.85, side: THREE.DoubleSide })

  const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 1.05, 8), goldFoil)
  group.add(bus)
  for (const y of [-0.54, 0.54]) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.08, 8), darkAlloy)
    cap.position.y = y
    group.add(cap)
  }

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 1.25, 6), titanium)
  mast.position.y = -1.12
  group.add(mast)
  const coreNode = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), darkAlloy)
  coreNode.position.y = -1.78
  group.add(coreNode)

  for (const side of [-1, 1]) {
    const yoke = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.75, 6), titanium)
    yoke.rotation.z = Math.PI / 2
    yoke.position.x = side * 0.74
    group.add(yoke)

    const panelFrame = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.04, 0.78), darkAlloy)
    panelFrame.position.x = side * 2.12
    panelFrame.rotation.x = 0.22
    group.add(panelFrame)

    const panelCells = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.048, 0.7), solarMat)
    panelCells.position.x = side * 2.12
    panelCells.rotation.x = 0.22
    group.add(panelCells)
  }

  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.62, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.34), dishMat)
  dish.rotation.x = Math.PI
  dish.position.y = 1.02
  group.add(dish)
  const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.036, 0.56, 6), titanium)
  feed.position.y = 0.84
  group.add(feed)
  const feedTip = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), goldFoil)
  feedTip.position.y = 1.12
  group.add(feedTip)

  const pulseMat = new THREE.MeshBasicMaterial({
    color: 0x67e8f9,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  })
  const pulseRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.62, 48), pulseMat)
  pulseRing.rotation.x = Math.PI / 2
  pulseRing.position.y = 1.04
  group.add(pulseRing)

  const strobeMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e, toneMapped: false })
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), strobeMat)
  strobe.position.set(0, -1.94, 0)
  group.add(strobe)

  group.scale.setScalar(0.72)
  return { group, pulseRing, pulseMat, strobe, solarTex }
}

/**
 * Builds the world-space 3D flight corridor along the outer spiral rim:
 * 4 GPU-tumbled opaque InstancedMesh rock/ice batches with Bayer near/far dissolve,
 * world-space Hubble nebulae, perspective diffraction-spike jewel stars, procedural
 * Orbital Relay Beacon, and balanced world-space galactic lighting.
 */
export function createCorridor(
  renderer: THREE.WebGLRenderer,
  curve: THREE.CatmullRomCurve3,
  { mobile, reduce, dpr, lookCurve }: { mobile: boolean; reduce: boolean; dpr: number; lookCurve?: THREE.CatmullRomCurve3 },
): Corridor {
  const root = new THREE.Group()
  const frames = sampleCorridorFrames(curve, 120, lookCurve)
  const layout = generateCorridorLayout(frames, mobile)
  let disposed = false

  // Balanced world-space lighting: warm core rim glow + moody cyan/indigo fill (no chalky blowout)
  const coreLight = new THREE.PointLight(0xffe6c2, 56, 85, 1.35)
  coreLight.position.set(0, 1.8, 0)
  const hemiLight = new THREE.HemisphereLight(0x4cb8cc, 0x1a0e29, 0.56)
  const rimLight = new THREE.DirectionalLight(0x67e8f9, 0.58)
  rimLight.position.set(-18, 12, -24)
  root.add(coreLight, hemiLight, rimLight)

  const timeUniform = { value: 0 }
  const fadeUniform = { value: 0 }

  // 3 smooth cratered-basalt geometries + 1 compact frosted ice-rocklet -> 4 opaque InstancedMesh draw calls
  const rockGeos = [
    createAsteroidGeometry(0x1041a1),
    createAsteroidGeometry(0x2082b2),
    createAsteroidGeometry(0x30c3c3),
    createIceChipGeometry(),
  ]
  const basaltMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.06,
    envMapIntensity: 0.35,
  })
  patchInstancedCorridorMaterial(basaltMat, timeUniform, fadeUniform, "corridor-basalt-v2")

  const iceMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.24,
    metalness: 0.32,
    envMapIntensity: 1.05,
  })
  patchInstancedCorridorMaterial(iceMat, timeUniform, fadeUniform, "corridor-ice-v2")

  const buckets: typeof layout.rocks[] = [[], [], [], []]
  for (const r of layout.rocks) buckets[r.variant].push(r)

  const dummy = new THREE.Object3D()
  const instancedMeshes: THREE.InstancedMesh[] = []
  for (let v = 0; v < 4; v++) {
    const items = buckets[v]
    if (!items.length) continue
    const mat = v === 3 ? iceMat : basaltMat
    const geo = rockGeos[v]
    const mesh = new THREE.InstancedMesh(geo, mat, items.length)
    const spins = new Float32Array(items.length * 4)
    for (let i = 0; i < items.length; i++) {
      const r = items[i]
      dummy.position.set(r.pos[0], r.pos[1], r.pos[2])
      dummy.rotation.set(r.rot[0], r.rot[1], r.rot[2])
      dummy.scale.setScalar(r.scale)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      spins.set([r.spinAxis[0], r.spinAxis[1], r.spinAxis[2], r.spinSpeed], i * 4)
    }
    mesh.instanceMatrix.needsUpdate = true
    geo.setAttribute("aSpin", new THREE.InstancedBufferAttribute(spins, 4))
    mesh.frustumCulled = false
    root.add(mesh)
    instancedMeshes.push(mesh)
  }

  // World-space volumetric Hubble/JWST nebula curtains
  let baked: THREE.WebGLRenderTarget[] = []
  const cloudGeo = new THREE.PlaneGeometry(1, 1)
  const clouds = layout.nebulae.map((spec) => {
    const mat = nebulaMaterial(null, { worldSpace: true })
    const m = new THREE.Mesh(cloudGeo, mat)
    m.position.set(spec.pos[0], spec.pos[1], spec.pos[2])
    m.lookAt(spec.lookAt[0], spec.lookAt[1], spec.lookAt[2])
    m.scale.set(spec.size, spec.size, 1)
    m.renderOrder = -2
    root.add(m)
    return { m, mat, spec }
  })

  const ready = bakeNebulae(
    renderer,
    [
      [0x14b8a6, 0xf59e0b, 0x4a1d6b, 0xffe8c2, 0xe879f9], // Carina
      [0x2563eb, 0xf43f5e, 0x3b1764, 0xdbeafe, 0x22d3ee], // Orion
      [0x06b6d4, 0xfb923c, 0x1e1b4b, 0xfef08a, 0xa855f7], // Eagle
      [0x7c3aed, 0xec4899, 0x172554, 0xa5f3fc, 0x38bdf8], // Rosette
    ],
    mobile ? 512 : 768,
    () => disposed,
  )
    .then((targets) => {
      if (disposed) {
        targets.forEach((rt) => rt.dispose())
        return
      }
      baked = targets
      for (const c of clouds) c.mat.uniforms.uMap.value = targets[c.spec.tint]?.texture ?? null
    })
    .catch(() => {})

  // World-space diffraction-spike jewel stars flanking the spiral rim
  const starRand = createRng(0x9a1e57)
  const spikeCount = layout.spikeCount
  const spikePos = new Float32Array(spikeCount * 3)
  const spikeScale = new Float32Array(spikeCount)
  const spikeSeed = new Float32Array(spikeCount)
  const spikeColor = new Float32Array(spikeCount * 3)
  const tints = [0x9ec5ff, 0xcfe6ff, 0xffffff, 0xffe2a8, 0xff9a7a, 0xe9d5ff]
  const tmpCol = new THREE.Color()

  for (let i = 0; i < spikeCount; i++) {
    const u = (i + starRand()) / spikeCount
    const f = frames[Math.min(frames.length - 1, Math.floor(u * (frames.length - 1)))]
    const side = starRand() < 0.5 ? -1 : 1
    const lat = side * (5.5 + starRand() * 22.0)
    const vert = (starRand() * 2 - 1) * 14.0
    const fwd = 4.0 + starRand() * 14.0
    spikePos[i * 3] = f.pos.x + f.right.x * lat + f.up.x * vert + f.tangent.x * fwd
    spikePos[i * 3 + 1] = f.pos.y + f.right.y * lat + f.up.y * vert + f.tangent.y * fwd
    spikePos[i * 3 + 2] = f.pos.z + f.right.z * lat + f.up.z * vert + f.tangent.z * fwd
    spikeScale[i] = 0.4 + Math.pow(starRand(), 2.0) * 1.15
    spikeSeed[i] = starRand()
    tmpCol.setHex(tints[Math.floor(starRand() * tints.length)])
    spikeColor.set([tmpCol.r, tmpCol.g, tmpCol.b], i * 3)
  }

  const spikeGeo = new THREE.BufferGeometry()
  spikeGeo.setAttribute("position", new THREE.BufferAttribute(spikePos, 3))
  spikeGeo.setAttribute("aScale", new THREE.BufferAttribute(spikeScale, 1))
  spikeGeo.setAttribute("aSeed", new THREE.BufferAttribute(spikeSeed, 1))
  spikeGeo.setAttribute("aColor", new THREE.BufferAttribute(spikeColor, 3))

  const spikeMat = new THREE.ShaderMaterial({
    vertexShader: spikeVertex,
    fragmentShader: spikeFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPx: { value: 36 * dpr },
      uFade: { value: 0 },
    },
  })
  const spikeStars = new THREE.Points(spikeGeo, spikeMat)
  spikeStars.frustumCulled = false
  root.add(spikeStars)

  // Modular world-space landmark slot on the left flank (currently procedural Orbital Relay Beacon)
  const landmarkMount = new THREE.Group()
  landmarkMount.position.set(layout.beaconPos[0], layout.beaconPos[1], layout.beaconPos[2])
  landmarkMount.lookAt(layout.beaconLookAt[0], layout.beaconLookAt[1], layout.beaconLookAt[2])
  const relay = createOrbitalRelay()
  landmarkMount.add(relay.group)
  root.add(landmarkMount)

  return {
    root,
    landmarkMount,
    ready,
    update: (time, dt, dim, arrive, u, pilotRelayPos) => {
      const fade = smooth(Math.min(1, Math.max(0, (arrive - 0.3) / 0.7)))
      timeUniform.value = reduce ? 0 : time
      fadeUniform.value = fade

      for (let i = 0; i < clouds.length; i++) {
        const c = clouds[i]
        c.mat.uniforms.uTime.value += dt
        c.mat.uniforms.uOpacity.value = c.spec.alpha * fade
        c.mat.uniforms.uDim.value = 0.58 + 0.42 * dim
      }

      spikeMat.uniforms.uTime.value = time
      spikeMat.uniforms.uFade.value = fade * (0.65 + 0.35 * dim)

      let beaconVis: number
      if (pilotRelayPos) {
        // Space Flight mode: relocate the exact same 3D tower to the outer rim at full visibility
        landmarkMount.position.set(pilotRelayPos[0], pilotRelayPos[1], pilotRelayPos[2])
        landmarkMount.lookAt(0, 0, 0)
        beaconVis = fade
      } else {
        landmarkMount.position.set(layout.beaconPos[0], layout.beaconPos[1], layout.beaconPos[2])
        landmarkMount.lookAt(layout.beaconLookAt[0], layout.beaconLookAt[1], layout.beaconLookAt[2])
        // Reveal the Orbital Relay Beacon only across the About -> Skills fly-by window so Hero stays crisp
        const beaconIn = smooth(Math.min(1, Math.max(0, (u - 0.24) / 0.14)))
        const beaconOut = 1 - smooth(Math.min(1, Math.max(0, (u - 0.6) / 0.12)))
        beaconVis = fade * beaconIn * beaconOut
      }
      landmarkMount.visible = beaconVis > 0.02
      landmarkMount.scale.setScalar(0.3 + 0.7 * beaconVis)
      if (!reduce) {
        relay.group.rotation.y = Math.sin(time * 0.25) * 0.16
        relay.group.rotation.z = Math.cos(time * 0.19) * 0.08
        const p = (time * 0.45) % 1
        relay.pulseRing.scale.setScalar(0.6 + p * 2.2)
        relay.pulseMat.opacity = (1 - p) * 0.48 * beaconVis
        relay.strobe.visible = time % 1.4 < 0.14
      } else {
        relay.pulseRing.scale.setScalar(1.0)
        relay.pulseMat.opacity = 0.28 * beaconVis
        relay.strobe.visible = true
      }
    },
    dispose: () => {
      disposed = true
      baked.forEach((rt) => rt.dispose())
      baked = []
      cloudGeo.dispose()
      for (const c of clouds) c.mat.dispose()
      for (const g of rockGeos) g.dispose()
      basaltMat.dispose()
      iceMat.dispose()
      for (const m of instancedMeshes) m.dispose()
      spikeGeo.dispose()
      spikeMat.dispose()
      relay.solarTex.dispose()
      landmarkMount.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.geometry) m.geometry.dispose()
        const mat = m.material as THREE.Material | THREE.Material[] | undefined
        for (const x of Array.isArray(mat) ? mat : mat ? [mat] : []) x.dispose()
      })
      root.clear()
    },
  }
}
