import * as THREE from "three"
import { createTimeline } from "animejs"

export type DioramaFinish = "miniature" | "blueprint" | "pixel"

export type OutpostDiorama = {
  setFinish: (finish: DioramaFinish) => void
  transmit: () => void
  dispose: () => void
}

/** Procedural mottled lunar slate & panel-seam texture for the floating deck */
function deckTexture() {
  const s = 512
  const c = document.createElement("canvas")
  c.width = c.height = s
  const ctx = c.getContext("2d")!
  ctx.fillStyle = "#182036"
  ctx.fillRect(0, 0, s, s)
  // Subtle concrete/slate mottling (restrained, never noisy)
  for (let i = 0; i < 650; i++) {
    const x = Math.random() * s
    const y = Math.random() * s
    const r = 4 + Math.random() * 18
    ctx.fillStyle = Math.random() < 0.5 ? "rgba(148,163,210,0.035)" : "rgba(3,4,9,0.08)"
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  // Clean architectural deck plate seams & subtle landing pad ring
  ctx.strokeStyle = "rgba(103,232,249,0.14)"
  ctx.lineWidth = 2
  for (let p = 64; p < s; p += 64) {
    ctx.beginPath()
    ctx.moveTo(p, 0)
    ctx.lineTo(p, s)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(0, p)
    ctx.lineTo(s, p)
    ctx.stroke()
  }
  // Yellow-amber technical edge stripe accent
  ctx.strokeStyle = "rgba(251,191,36,0.28)"
  ctx.lineWidth = 5
  ctx.setLineDash([14, 10])
  ctx.strokeRect(52, 52, s - 104, s - 104)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** Crisp procedural dual-screen code / telemetry texture */
function screenTexture(mode: "code" | "wave") {
  const c = document.createElement("canvas")
  c.width = 256
  c.height = 160
  const ctx = c.getContext("2d")!
  ctx.fillStyle = "#060b18"
  ctx.fillRect(0, 0, 256, 160)
  // Subtle header bar
  ctx.fillStyle = "#101b33"
  ctx.fillRect(0, 0, 256, 20)
  ctx.fillStyle = "#67e8f9"
  ctx.fillRect(10, 8, 28, 4)
  if (mode === "code") {
    const colors = ["#67e8f9", "#a78bfa", "#4ade80", "#cbd5e1", "#fbbf24"]
    for (let row = 0; row < 10; row++) {
      const y = 32 + row * 12
      const indent = (row % 3) * 14 + 12
      ctx.fillStyle = colors[row % colors.length]
      ctx.fillRect(indent, y, 28 + ((row * 37) % 68), 5)
      ctx.fillStyle = "rgba(203,213,225,0.45)"
      ctx.fillRect(indent + 34 + ((row * 37) % 68), y, 22 + ((row * 19) % 45), 5)
    }
  } else {
    ctx.strokeStyle = "rgba(103,232,249,0.2)"
    ctx.lineWidth = 1
    for (let y = 40; y < 150; y += 22) {
      ctx.beginPath()
      ctx.moveTo(12, y)
      ctx.lineTo(244, y)
      ctx.stroke()
    }
    ctx.strokeStyle = "#4ade80"
    ctx.lineWidth = 3
    ctx.beginPath()
    for (let x = 12; x <= 244; x += 6) {
      const u = (x - 12) / 232
      const y = 92 + Math.sin(u * Math.PI * 6) * 24 * Math.sin(u * Math.PI)
      if (x === 12) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// Post-process pass supporting Miniature (clean passthrough), Blueprint (Sobel edge + cobalt ink + grid),
// and Pixel (crisp nearest-neighbour quantization + 4x4 ordered Bayer dithering)
const postVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

const postFragment = /* glsl */ `
  precision highp float;
  uniform sampler2D tColor;
  uniform vec2 uTexel;
  uniform vec2 uRes;
  uniform int uMode; // 0 = miniature, 1 = blueprint, 2 = pixel
  varying vec2 vUv;

  float bayer4(vec2 pos) {
    int x = int(mod(pos.x, 4.0));
    int y = int(mod(pos.y, 4.0));
    int idx = y * 4 + x;
    float m = 0.0;
    if (idx == 0) m = 0.0;  else if (idx == 1) m = 8.0;  else if (idx == 2) m = 2.0;  else if (idx == 3) m = 10.0;
    else if (idx == 4) m = 12.0; else if (idx == 5) m = 4.0;  else if (idx == 6) m = 14.0; else if (idx == 7) m = 6.0;
    else if (idx == 8) m = 3.0;  else if (idx == 9) m = 11.0; else if (idx == 10) m = 1.0; else if (idx == 11) m = 9.0;
    else if (idx == 12) m = 15.0; else if (idx == 13) m = 7.0; else if (idx == 14) m = 13.0; else m = 5.0;
    return (m + 0.5) / 16.0 - 0.5;
  }

  float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

  void main() {
    vec4 src = texture2D(tColor, vUv);
    if (uMode == 0) {
      gl_FragColor = src;
      return;
    }

    if (uMode == 1) {
      // Blueprint finish: architectural cobalt tonal fills, crisp pale cyan Sobel edges, hairline grid inside geometry
      if (src.a < 0.02) {
        // Subtle technical blueprint grid outside silhouette too
        vec2 g = abs(fract(gl_FragCoord.xy / 28.0 - 0.5) - 0.5) / fwidth(gl_FragCoord.xy / 28.0);
        float line = 1.0 - min(min(g.x, g.y), 1.0);
        gl_FragColor = vec4(vec3(0.06, 0.22, 0.42) * line * 0.28, line * 0.28);
        return;
      }
      float l = lum(src.rgb);
      vec2 t = uTexel * 1.35;
      float tl = lum(texture2D(tColor, vUv + vec2(-t.x,  t.y)).rgb);
      float tm = lum(texture2D(tColor, vUv + vec2( 0.0,  t.y)).rgb);
      float tr = lum(texture2D(tColor, vUv + vec2( t.x,  t.y)).rgb);
      float ml = lum(texture2D(tColor, vUv + vec2(-t.x,  0.0)).rgb);
      float mr = lum(texture2D(tColor, vUv + vec2( t.x,  0.0)).rgb);
      float bl = lum(texture2D(tColor, vUv + vec2(-t.x, -t.y)).rgb);
      float bm = lum(texture2D(tColor, vUv + vec2( 0.0, -t.y)).rgb);
      float br = lum(texture2D(tColor, vUv + vec2( t.x, -t.y)).rgb);
      float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
      float gy = -tl - 2.0 * tm - tr + bl + 2.0 * bm + br;
      float edge = smoothstep(0.14, 0.42, length(vec2(gx, gy)));

      // Silhouette edge from alpha gradient
      float al = texture2D(tColor, vUv + vec2(-t.x, 0.0)).a;
      float ar = texture2D(tColor, vUv + vec2( t.x, 0.0)).a;
      float at = texture2D(tColor, vUv + vec2( 0.0, t.y)).a;
      float ab = texture2D(tColor, vUv + vec2( 0.0,-t.y)).a;
      float sil = smoothstep(0.25, 0.75, abs(ar - al) + abs(at - ab));

      vec3 fill = mix(vec3(0.035, 0.11, 0.26), vec3(0.14, 0.42, 0.76), smoothstep(0.05, 0.85, l));
      vec2 g = abs(fract(gl_FragCoord.xy / 20.0 - 0.5) - 0.5) / fwidth(gl_FragCoord.xy / 20.0);
      float grid = (1.0 - min(min(g.x, g.y), 1.0)) * 0.16;
      vec3 col = fill + vec3(0.32, 0.78, 0.96) * grid;
      col = mix(col, vec3(0.76, 0.96, 1.0), clamp(max(edge * 0.85, sil), 0.0, 1.0));
      gl_FragColor = vec4(col, src.a);
      return;
    }

    // Pixel finish (diorama-worlds style): 3 CSS px logical pixel grid, ordered 4x4 Bayer dither & quantization
    vec2 cell = floor(vUv * uRes);
    float d = bayer4(cell);
    vec3 q = floor((src.rgb + d * 0.085) * 8.0 + 0.5) / 8.0;
    gl_FragColor = vec4(clamp(q, 0.0, 1.0), step(0.18, src.a));
  }
`

/**
 * Interactive 3D Miniature Diorama — "Orbital Uplink Outpost"
 * Fixed isometric orthographic camera, irregular floating lunar deck, articulated
 * low-poly space engineer at a dual-monitor & hardware breadboard workstation,
 * rotating observatory dome, holographic mini-planet, and anime.js-driven uplink dish
 * firing telemetry rings into orbit on tap/click or Contact hover.
 */
export function mountOutpostDiorama(
  container: HTMLElement,
  { reduce, initialFinish = "miniature" }: { reduce: boolean; initialFinish?: DioramaFinish },
): OutpostDiorama | null {
  let renderer: THREE.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" })
  } catch {
    return null
  }
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  renderer.setPixelRatio(dpr)
  renderer.setClearColor(0x000000, 0)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.domElement.className = "block h-full w-full"
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  // Fixed diagonal orthographic camera (diorama-worlds art direction)
  const frustum = 4.15
  const camera = new THREE.OrthographicCamera(-frustum, frustum, frustum, -frustum, 0.1, 60)
  camera.position.set(11.5, 9.8, 11.5)
  camera.lookAt(0, 0.95, 0)

  // Owned resources tracked for guaranteed teardown disposal
  const geometries: THREE.BufferGeometry[] = []
  const materials: THREE.Material[] = []
  const textures: THREE.Texture[] = []
  const ownGeo = <T extends THREE.BufferGeometry>(g: T) => (geometries.push(g), g)
  const ownMat = <T extends THREE.Material>(m: T) => (materials.push(m), m)
  const ownTex = <T extends THREE.Texture>(t: T) => (textures.push(t), t)

  // Shared restrained miniature palette (matte low-poly look)
  const matDeck = ownMat(new THREE.MeshStandardMaterial({ map: ownTex(deckTexture()), roughness: 0.88, metalness: 0.12 }))
  const matRock = ownMat(new THREE.MeshStandardMaterial({ color: 0x1e263b, roughness: 0.94, metalness: 0.06, flatShading: true }))
  const matMetal = ownMat(new THREE.MeshStandardMaterial({ color: 0x33415d, roughness: 0.52, metalness: 0.45 }))
  const matWhite = ownMat(new THREE.MeshStandardMaterial({ color: 0xdce4f4, roughness: 0.62, metalness: 0.12 }))
  const matDark = ownMat(new THREE.MeshStandardMaterial({ color: 0x0e1424, roughness: 0.72, metalness: 0.25 }))
  const matGold = ownMat(new THREE.MeshStandardMaterial({ color: 0xd9a13b, roughness: 0.34, metalness: 0.78 }))
  const matCyanGlow = ownMat(new THREE.MeshStandardMaterial({ color: 0x67e8f9, emissive: 0x22d3ee, emissiveIntensity: 1.5, roughness: 0.3 }))
  const matAmberGlow = ownMat(new THREE.MeshStandardMaterial({ color: 0xfde68a, emissive: 0xf59e0b, emissiveIntensity: 1.8, roughness: 0.3 }))
  const matGreenLed = ownMat(new THREE.MeshStandardMaterial({ color: 0x4ade80, emissive: 0x22c55e, emissiveIntensity: 1.6, roughness: 0.3 }))
  const matPcb = ownMat(new THREE.MeshStandardMaterial({ color: 0x134e3a, roughness: 0.65, metalness: 0.2 }))
  const matSuit = ownMat(new THREE.MeshStandardMaterial({ color: 0xe6ecf8, roughness: 0.68, metalness: 0.08 }))
  const matSuitAccent = ownMat(new THREE.MeshStandardMaterial({ color: 0x2a3959, roughness: 0.78, metalness: 0.1 }))

  const addMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, shadow = true) => {
    const m = new THREE.Mesh(geo, mat)
    m.castShadow = shadow
    m.receiveShadow = shadow
    parent.add(m)
    return m
  }

  // Lighting: warm desk key + cool cyan monitor fill + crisp top-left moon/starlight + shadow catcher
  scene.add(new THREE.HemisphereLight(0x88b8e6, 0x1a1e33, 0.75))

  const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.35)
  keyLight.position.set(8.5, 13, 6.5)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(1024, 1024)
  keyLight.shadow.camera.left = -6
  keyLight.shadow.camera.right = 6
  keyLight.shadow.camera.top = 6
  keyLight.shadow.camera.bottom = -6
  keyLight.shadow.camera.near = 2
  keyLight.shadow.camera.far = 30
  keyLight.shadow.bias = -0.0008
  keyLight.shadow.normalBias = 0.03
  scene.add(keyLight)

  const rimLight = new THREE.DirectionalLight(0x67e8f9, 1.05)
  rimLight.position.set(-9, 6, -7)
  scene.add(rimLight)

  const deskLampLight = new THREE.PointLight(0xffb85c, 2.6, 5.5, 1.7)
  deskLampLight.position.set(-1.35, 1.95, 0.35)
  scene.add(deskLampLight)

  const holoLight = new THREE.PointLight(0x67e8f9, 1.8, 4.5, 1.8)
  holoLight.position.set(1.55, 1.35, 1.25)
  scene.add(holoLight)

  const root = new THREE.Group()
  scene.add(root)

  // -------------------------------------------------------------------------
  // 1. IRREGULAR FLAT SCULPTED FLOATING ORBITAL DECK (no thick block plinth!)
  // -------------------------------------------------------------------------
  const deckShape = new THREE.Shape()
  const deckPts: [number, number][] = [
    [-3.1, -1.6],
    [-1.4, -3.05],
    [1.7, -2.9],
    [3.2, -1.2],
    [2.95, 1.65],
    [1.1, 2.95],
    [-1.85, 2.75],
    [-3.25, 0.85],
  ]
  deckShape.moveTo(deckPts[0][0], deckPts[0][1])
  for (let i = 1; i < deckPts.length; i++) deckShape.lineTo(deckPts[i][0], deckPts[i][1])
  deckShape.closePath()
  const deckGeo = ownGeo(
    new THREE.ExtrudeGeometry(deckShape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.08,
      bevelThickness: 0.07,
    }),
  )
  deckGeo.rotateX(Math.PI / 2)
  const deckMesh = addMesh(deckGeo, matDeck, root, true)
  deckMesh.position.y = 0.02

  // Scattered organic regolith rocks & asteroid fringe around the deck cutout
  const rockGeo = ownGeo(new THREE.DodecahedronGeometry(1, 0))
  const rockSpecs: [number, number, number, number, number][] = [
    [-2.75, -0.05, 1.55, 0.48, 0.55],
    [-2.15, -0.06, -2.05, 0.52, 0.5],
    [2.45, -0.04, 1.95, 0.42, 0.48],
    [2.65, -0.06, -1.95, 0.56, 0.42],
    [-0.25, -0.05, 2.55, 0.36, 0.4],
    [0.45, -0.05, -2.65, 0.44, 0.45],
    [-3.45, -0.25, -0.35, 0.32, 0.8],
    [3.35, -0.3, 0.45, 0.28, 0.75],
  ]
  const rockInst = new THREE.InstancedMesh(rockGeo, matRock, rockSpecs.length)
  rockInst.castShadow = true
  rockInst.receiveShadow = true
  const dummy = new THREE.Object3D()
  rockSpecs.forEach(([x, y, z, s, sy], idx) => {
    dummy.position.set(x, y, z)
    dummy.rotation.set(idx * 0.7, idx * 1.3, idx * 0.5)
    dummy.scale.set(s, s * sy, s * 0.9)
    dummy.updateMatrix()
    rockInst.setMatrixAt(idx, dummy.matrix)
  })
  rockInst.instanceMatrix.needsUpdate = true
  root.add(rockInst)

  // Subtle glowing floor cable running from workstation bench -> uplink dish pylon
  const cableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.35, 0.07, 0.1),
    new THREE.Vector3(0.45, 0.07, -0.3),
    new THREE.Vector3(1.2, 0.07, -1.0),
    new THREE.Vector3(1.72, 0.07, -1.55),
  ])
  const cableMat = ownMat(new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x0ea5e9, emissiveIntensity: 0.75, roughness: 0.4 }))
  addMesh(ownGeo(new THREE.TubeGeometry(cableCurve, 28, 0.035, 6, false)), cableMat, root, false)

  // -------------------------------------------------------------------------
  // 2. DUAL-MONITOR FULL-STACK WORKSTATION + HARDWARE BREADBOARD BENCH
  // -------------------------------------------------------------------------
  const desk = new THREE.Group()
  desk.position.set(-0.65, 0, 0.55)
  desk.rotation.y = 0.28
  root.add(desk)

  // Tabletop + grounded sturdy legs
  const topGeo = ownGeo(new THREE.BoxGeometry(2.15, 0.1, 1.0))
  const deskTop = addMesh(topGeo, matMetal, desk)
  deskTop.position.y = 0.94
  const legGeo = ownGeo(new THREE.BoxGeometry(0.09, 0.92, 0.09))
  for (const lx of [-0.94, 0.94]) {
    for (const lz of [-0.38, 0.38]) {
      const leg = addMesh(legGeo, matDark, desk)
      leg.position.set(lx, 0.46, lz)
    }
  }

  // Left Ultrawide Code Monitor + Right Telemetry Oscilloscope Screen
  const matCode = ownMat(
    new THREE.MeshStandardMaterial({
      map: ownTex(screenTexture("code")),
      emissiveMap: textures[textures.length - 1],
      emissive: new THREE.Color(0x9beeff),
      emissiveIntensity: 0.95,
      roughness: 0.25,
    }),
  )
  const matWave = ownMat(
    new THREE.MeshStandardMaterial({
      map: ownTex(screenTexture("wave")),
      emissiveMap: textures[textures.length - 1],
      emissive: new THREE.Color(0x7ef7b2),
      emissiveIntensity: 0.95,
      roughness: 0.25,
    }),
  )
  const bezelGeo = ownGeo(new THREE.BoxGeometry(0.92, 0.56, 0.05))
  const screenGeo = ownGeo(new THREE.PlaneGeometry(0.84, 0.48))
  const standGeo = ownGeo(new THREE.BoxGeometry(0.1, 0.26, 0.08))

  const monL = new THREE.Group()
  monL.position.set(-0.32, 1.38, -0.22)
  monL.rotation.y = 0.14
  desk.add(monL)
  addMesh(bezelGeo, matDark, monL)
  const scrL = addMesh(screenGeo, matCode, monL, false)
  scrL.position.z = 0.028
  const stL = addMesh(standGeo, matMetal, monL)
  stL.position.set(0, -0.32, -0.02)

  const monR = new THREE.Group()
  monR.position.set(0.56, 1.36, -0.14)
  monR.rotation.y = -0.24
  desk.add(monR)
  const bezelR = addMesh(ownGeo(new THREE.BoxGeometry(0.72, 0.5, 0.05)), matDark, monR)
  bezelR.castShadow = true
  const scrR = addMesh(ownGeo(new THREE.PlaneGeometry(0.64, 0.42)), matWave, monR, false)
  scrR.position.z = 0.028
  const stR = addMesh(standGeo, matMetal, monR)
  stR.position.set(0, -0.3, -0.02)

  // Mechanical Keyboard + Tactile Glowing Cyan Uplink Transmit Key!
  const kb = addMesh(ownGeo(new THREE.BoxGeometry(0.68, 0.04, 0.24)), matDark, desk)
  kb.position.set(-0.08, 1.01, 0.22)
  const txKey = addMesh(ownGeo(new THREE.BoxGeometry(0.11, 0.045, 0.09)), matCyanGlow, desk, false)
  txKey.position.set(0.18, 1.045, 0.22)

  // Hardware Microcontroller Breadboard Bench (CpE signature!)
  const pcb = addMesh(ownGeo(new THREE.BoxGeometry(0.42, 0.035, 0.28)), matPcb, desk)
  pcb.position.set(-0.68, 1.005, 0.2)
  const mcu = addMesh(ownGeo(new THREE.BoxGeometry(0.14, 0.03, 0.12)), matDark, desk)
  mcu.position.set(-0.68, 1.035, 0.2)
  const pcbLed = addMesh(ownGeo(new THREE.SphereGeometry(0.024, 10, 8)), matGreenLed, desk, false)
  pcbLed.position.set(-0.54, 1.038, 0.14)

  // Articulated Warm Amber Architectural Desk Lamp
  const lampBase = addMesh(ownGeo(new THREE.CylinderGeometry(0.11, 0.14, 0.05, 12)), matMetal, desk)
  lampBase.position.set(-0.9, 1.01, -0.26)
  const lampArm = addMesh(ownGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.72, 8)), matMetal, desk)
  lampArm.position.set(-0.88, 1.34, -0.24)
  lampArm.rotation.z = -0.22
  const lampShade = addMesh(ownGeo(new THREE.ConeGeometry(0.18, 0.22, 12)), matWhite, desk)
  lampShade.position.set(-0.75, 1.66, -0.18)
  lampShade.rotation.z = -0.58
  const lampBulb = addMesh(ownGeo(new THREE.SphereGeometry(0.065, 10, 8)), matAmberGlow, desk, false)
  lampBulb.position.set(-0.72, 1.60, -0.18)

  // -------------------------------------------------------------------------
  // 3. ARTICULATED LOW-POLY SPACE ENGINEER (Grounded feet, shoulders, elbows!)
  // -------------------------------------------------------------------------
  const seat = addMesh(ownGeo(new THREE.CylinderGeometry(0.28, 0.24, 0.08, 14)), matDark, desk)
  seat.position.set(0.04, 0.56, 0.88)
  const seatPost = addMesh(ownGeo(new THREE.CylinderGeometry(0.05, 0.08, 0.54, 10)), matMetal, desk)
  seatPost.position.set(0.04, 0.27, 0.88)

  const engRoot = new THREE.Group()
  engRoot.position.set(0.04, 0.60, 0.88)
  engRoot.rotation.y = Math.PI // Facing monitors
  desk.add(engRoot)

  // Grounded legs + planted boots resting firmly on the deck (y = -0.60 in engRoot space)
  const thighGeo = ownGeo(new THREE.CapsuleGeometry(0.085, 0.34, 6, 10))
  const shinGeo = ownGeo(new THREE.CapsuleGeometry(0.072, 0.36, 6, 10))
  const bootGeo = ownGeo(new THREE.BoxGeometry(0.14, 0.11, 0.24))
  for (const side of [-1, 1]) {
    const thigh = addMesh(thighGeo, matSuitAccent, engRoot)
    thigh.position.set(side * 0.13, 0.02, 0.22)
    thigh.rotation.x = Math.PI / 2 - 0.1
    const shin = addMesh(shinGeo, matSuit, engRoot)
    shin.position.set(side * 0.13, -0.28, 0.40)
    shin.rotation.x = 0.08
    const boot = addMesh(bootGeo, matDark, engRoot)
    boot.position.set(side * 0.13, -0.53, 0.44)
  }

  // Articulated Torso pivot (leans forward cleanly during anticipation & transmit!)
  const torsoPivot = new THREE.Group()
  torsoPivot.position.set(0, 0.08, -0.02)
  engRoot.add(torsoPivot)

  const hips = addMesh(ownGeo(new THREE.CylinderGeometry(0.18, 0.19, 0.16, 10)), matSuitAccent, torsoPivot)
  hips.position.y = 0.06
  const chest = addMesh(ownGeo(new THREE.CylinderGeometry(0.21, 0.17, 0.48, 10)), matSuit, torsoPivot)
  chest.position.y = 0.38
  const pack = addMesh(ownGeo(new THREE.BoxGeometry(0.28, 0.36, 0.16)), matWhite, torsoPivot)
  pack.position.set(0, 0.40, -0.19)
  const packStrip = addMesh(ownGeo(new THREE.BoxGeometry(0.16, 0.05, 0.03)), matCyanGlow, torsoPivot, false)
  packStrip.position.set(0, 0.48, -0.275)

  // Head + Gold-visor space helmet (proportionate ~7 head heights!)
  const headPivot = new THREE.Group()
  headPivot.position.set(0, 0.72, 0.02)
  torsoPivot.add(headPivot)
  const helmet = addMesh(ownGeo(new THREE.SphereGeometry(0.175, 16, 12)), matWhite, headPivot)
  helmet.position.y = 0.08
  const visor = addMesh(ownGeo(new THREE.SphereGeometry(0.15, 14, 10, -Math.PI * 0.35, Math.PI * 0.7, Math.PI * 0.25, Math.PI * 0.42)), matGold, headPivot)
  visor.position.set(0, 0.08, 0.055)

  // Articulated Right Arm (reaches & taps the glowing transmit key!)
  const upperArmGeo = ownGeo(new THREE.CapsuleGeometry(0.058, 0.26, 6, 8))
  const foreArmGeo = ownGeo(new THREE.CapsuleGeometry(0.05, 0.26, 6, 8))
  const handGeo = ownGeo(new THREE.SphereGeometry(0.058, 10, 8))

  const rShoulder = new THREE.Group()
  rShoulder.position.set(-0.24, 0.56, 0.02) // Right arm in engineer's facing frame (facing +Z locally)
  torsoPivot.add(rShoulder)
  const rUpper = addMesh(upperArmGeo, matSuit, rShoulder)
  rUpper.position.set(0, -0.15, 0.06)
  rUpper.rotation.x = -0.38
  const rElbow = new THREE.Group()
  rElbow.position.set(0, -0.28, 0.15)
  rShoulder.add(rElbow)
  const rFore = addMesh(foreArmGeo, matSuit, rElbow)
  rFore.position.set(0.04, -0.02, 0.16)
  rFore.rotation.x = Math.PI / 2 - 0.15
  rFore.rotation.z = -0.16
  const rHand = addMesh(handGeo, matDark, rElbow)
  rHand.position.set(0.07, -0.04, 0.32)

  // Articulated Left Arm resting by the hardware breadboard
  const lShoulder = new THREE.Group()
  lShoulder.position.set(0.24, 0.56, 0.02)
  torsoPivot.add(lShoulder)
  const lUpper = addMesh(upperArmGeo, matSuit, lShoulder)
  lUpper.position.set(0, -0.15, 0.08)
  lUpper.rotation.x = -0.45
  const lFore = addMesh(foreArmGeo, matSuit, lShoulder)
  lFore.position.set(-0.04, -0.29, 0.28)
  lFore.rotation.x = Math.PI / 2 - 0.1
  const lHand = addMesh(handGeo, matDark, lShoulder)
  lHand.position.set(-0.06, -0.30, 0.44)

  // -------------------------------------------------------------------------
  // 4. MINIATURE ROTATING OBSERVATORY DOME & TELESCOPE (Back-Left Ridge)
  // -------------------------------------------------------------------------
  const obsBase = new THREE.Group()
  obsBase.position.set(-1.35, 0.02, -1.45)
  root.add(obsBase)
  const obsWall = addMesh(ownGeo(new THREE.CylinderGeometry(0.82, 0.88, 0.72, 18)), matMetal, obsBase)
  obsWall.position.y = 0.36
  const obsTrim = addMesh(ownGeo(new THREE.TorusGeometry(0.84, 0.04, 8, 24)), matGold, obsBase)
  obsTrim.rotation.x = Math.PI / 2
  obsTrim.position.y = 0.72

  const obsDomePivot = new THREE.Group()
  obsDomePivot.position.y = 0.72
  obsBase.add(obsDomePivot)
  const dome = addMesh(ownGeo(new THREE.SphereGeometry(0.82, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.52)), matWhite, obsDomePivot)
  dome.castShadow = true
  const slit = addMesh(ownGeo(new THREE.BoxGeometry(0.26, 0.66, 0.42)), matDark, obsDomePivot)
  slit.position.set(0, 0.44, 0.58)
  slit.rotation.x = -0.42
  const scope = addMesh(ownGeo(new THREE.CylinderGeometry(0.085, 0.11, 0.95, 14)), matGold, obsDomePivot)
  scope.position.set(0, 0.62, 0.76)
  scope.rotation.x = 0.82
  const scopeLens = addMesh(ownGeo(new THREE.CylinderGeometry(0.075, 0.075, 0.04, 14)), matCyanGlow, obsDomePivot, false)
  scopeLens.position.set(0, 0.94, 1.11)
  scopeLens.rotation.x = 0.82

  // -------------------------------------------------------------------------
  // 5. HOLOGRAPHIC ORBITING MINI-PLANET PROJECTOR (Front-Right Pad)
  // -------------------------------------------------------------------------
  const holoPad = new THREE.Group()
  holoPad.position.set(1.55, 0.02, 1.25)
  root.add(holoPad)
  const padBase = addMesh(ownGeo(new THREE.CylinderGeometry(0.52, 0.62, 0.14, 16)), matMetal, holoPad)
  padBase.position.y = 0.07
  const padRing = addMesh(ownGeo(new THREE.TorusGeometry(0.42, 0.028, 8, 24)), matCyanGlow, holoPad, false)
  padRing.rotation.x = Math.PI / 2
  padRing.position.y = 0.15

  const holoConeMat = ownMat(
    new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  const holoCone = new THREE.Mesh(ownGeo(new THREE.ConeGeometry(0.55, 1.05, 18, 1, true)), holoConeMat)
  holoCone.rotation.x = Math.PI
  holoCone.position.y = 0.68
  holoPad.add(holoCone)

  const holoGroup = new THREE.Group()
  holoGroup.position.y = 1.12
  holoPad.add(holoGroup)
  const holoMat = ownMat(
    new THREE.MeshStandardMaterial({
      color: 0xa78bfa,
      emissive: 0x67e8f9,
      emissiveIntensity: 0.85,
      roughness: 0.35,
      wireframe: false,
    }),
  )
  const holoPlanet = new THREE.Mesh(ownGeo(new THREE.IcosahedronGeometry(0.32, 2)), holoMat)
  holoGroup.add(holoPlanet)
  const holoRingMat = ownMat(
    new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  )
  const holoRing = new THREE.Mesh(ownGeo(new THREE.RingGeometry(0.44, 0.60, 48)), holoRingMat)
  holoRing.rotation.set(Math.PI / 2 - 0.35, 0.25, 0)
  holoGroup.add(holoRing)

  // -------------------------------------------------------------------------
  // 6. ARTICULATED UPLINK COMMS DISH + 3 ANIMATED SIGNAL PULSE RINGS (Back-Right)
  // -------------------------------------------------------------------------
  const dishBase = new THREE.Group()
  dishBase.position.set(1.75, 0.02, -1.55)
  root.add(dishBase)
  const pylon = addMesh(ownGeo(new THREE.CylinderGeometry(0.22, 0.34, 1.25, 10)), matMetal, dishBase)
  pylon.position.y = 0.625
  const collar = addMesh(ownGeo(new THREE.TorusGeometry(0.26, 0.045, 8, 16)), matGold, dishBase)
  collar.rotation.x = Math.PI / 2
  collar.position.y = 1.18

  const dishAzimuth = new THREE.Group()
  dishAzimuth.position.y = 1.28
  dishAzimuth.rotation.y = -0.55
  dishBase.add(dishAzimuth)

  const dishTilt = new THREE.Group()
  dishTilt.rotation.x = -0.52 // Pointing upward/outward into orbit
  dishAzimuth.add(dishTilt)

  const dishCup = addMesh(ownGeo(new THREE.SphereGeometry(0.76, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.42)), matWhite, dishTilt)
  dishCup.rotation.x = Math.PI
  dishCup.position.y = 0.68
  const dishRim = addMesh(ownGeo(new THREE.TorusGeometry(0.74, 0.032, 8, 28)), matGold, dishTilt)
  dishRim.rotation.x = Math.PI / 2
  dishRim.position.y = 0.49
  const feedRod = addMesh(ownGeo(new THREE.CylinderGeometry(0.025, 0.032, 0.56, 8)), matMetal, dishTilt)
  feedRod.position.y = 0.54
  const feedTip = addMesh(ownGeo(new THREE.SphereGeometry(0.085, 12, 10)), matCyanGlow, dishTilt, false)
  feedTip.position.y = 0.84

  // 3 Expanding Glowing Telemetry Signal Rings firing straight along the dish axis
  const ringGeo = ownGeo(new THREE.TorusGeometry(0.26, 0.028, 8, 32))
  const pulseRings = Array.from({ length: 3 }, () => {
    const mat = ownMat(
      new THREE.MeshBasicMaterial({
        color: 0x67e8f9,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    const mesh = new THREE.Mesh(ringGeo, mat)
    mesh.rotation.x = Math.PI / 2
    mesh.position.y = 0.86
    dishTilt.add(mesh)
    return { mesh, mat, state: { u: 0, alpha: 0 } }
  })

  // -------------------------------------------------------------------------
  // POST-PROCESSING RENDER TARGETS (Miniature / Blueprint / Pixel finishes)
  // -------------------------------------------------------------------------
  let finish: DioramaFinish = initialFinish
  const rtFull = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
  const rtPixel = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  const postScene = new THREE.Scene()
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const postQuadGeo = ownGeo(new THREE.PlaneGeometry(2, 2))
  const postMat = ownMat(
    new THREE.ShaderMaterial({
      vertexShader: postVertex,
      fragmentShader: postFragment,
      transparent: true,
      uniforms: {
        tColor: { value: rtFull.texture },
        uTexel: { value: new THREE.Vector2(1 / 640, 1 / 480) },
        uRes: { value: new THREE.Vector2(180, 135) },
        uMode: { value: 0 },
      },
    }),
  )
  postScene.add(new THREE.Mesh(postQuadGeo, postMat))

  // -------------------------------------------------------------------------
  // COORDINATED ANIME.JS v4 STORY ACTION (Anticipation -> Tap -> Transmit -> Recovery)
  // -------------------------------------------------------------------------
  const rig = {
    lean: 0,
    armRaise: 0,
    keyPress: 0,
    dishBoost: 0,
    holoFlare: 0,
    screenBoost: 0,
  }
  let txTimeline: ReturnType<typeof createTimeline> | null = null
  let autoTimer = 0
  let transmitting = false

  const transmit = () => {
    if (reduce) return
    txTimeline?.pause()
    transmitting = true
    autoTimer = 0
    for (const pr of pulseRings) {
      pr.state.u = 0
      pr.state.alpha = 0
    }
    const tl = createTimeline({
      onComplete: () => {
        transmitting = false
      },
    })
    // 1. Anticipation: engineer leans in & raises right forearm over transmit key; dish elevates
    tl.add(rig, { lean: 0.24, armRaise: 0.28, dishBoost: 0.26, duration: 280, ease: "outQuad" }, 0)
      // 2. Contact: forearm snaps down onto the glowing cyan console key; monitors & PCB flash!
      .add(rig, { armRaise: -0.18, keyPress: 1, screenBoost: 1, holoFlare: 1, duration: 150, ease: "inOutQuad" }, 280)
      .add(rig, { keyPress: 0, armRaise: 0.06, duration: 240, ease: "outBack(1.4)" }, 440)
      // 3. Flight: 3 staggered telemetry signal rings soar out along the uplink dish axis!
      .add(pulseRings[0].state, { u: [0, 1], alpha: [0.95, 0], duration: 1050, ease: "outCubic" }, 380)
      .add(pulseRings[1].state, { u: [0, 1], alpha: [0.85, 0], duration: 1050, ease: "outCubic" }, 560)
      .add(pulseRings[2].state, { u: [0, 1], alpha: [0.75, 0], duration: 1050, ease: "outCubic" }, 740)
      // 4. Recovery: engineer settles back cleanly, dish eases to standby, monitors calm
      .add(rig, { lean: 0, armRaise: 0, dishBoost: 0, screenBoost: 0, holoFlare: 0, duration: 920, ease: "outExpo" }, 960)
    txTimeline = tl
  }

  let viewW = 1
  let viewH = 1
  const resize = () => {
    viewW = Math.max(1, container.clientWidth)
    viewH = Math.max(1, container.clientHeight)
    renderer.setSize(viewW, viewH, false)
    const aspect = viewW / viewH
    camera.left = -frustum * aspect
    camera.right = frustum * aspect
    camera.top = frustum
    camera.bottom = -frustum
    camera.updateProjectionMatrix()

    const rw = Math.max(1, Math.round(viewW * dpr))
    const rh = Math.max(1, Math.round(viewH * dpr))
    rtFull.setSize(rw, rh)
    // Logical pixel size: ~3 CSS px on desktop, ~2 CSS px on compact viewports (diorama-worlds rule)
    const pxScale = viewW < 420 ? 2 : 3
    const pw = Math.max(64, Math.round(viewW / pxScale))
    const ph = Math.max(48, Math.round(viewH / pxScale))
    rtPixel.setSize(pw, ph)
    postMat.uniforms.uTexel.value.set(1 / rw, 1 / rh)
    postMat.uniforms.uRes.value.set(pw, ph)
    if (reduce) drawFrame(0)
  }
  const ro = new ResizeObserver(resize)
  ro.observe(container)

  let elapsed = 0
  let last = performance.now()
  let running = false
  let onScreen = false
  let disposed = false

  const drawFrame = (dt: number) => {
    elapsed += dt
    // Periodic autonomous uplink story beat every 5.6s so the diorama stays vividly alive
    if (!reduce && !transmitting) {
      autoTimer += dt
      if (autoTimer > 5.2) transmit()
    }

    // Apply coordinated story transforms (all driven deterministically from rig + elapsed)
    torsoPivot.rotation.x = 0.08 + rig.lean
    headPivot.rotation.x = -0.14 - rig.lean * 0.45
    headPivot.rotation.y = Math.sin(elapsed * 0.55) * 0.14
    rShoulder.rotation.x = -rig.armRaise * 0.55
    rElbow.rotation.x = rig.armRaise * 0.95
    txKey.position.y = 1.045 - rig.keyPress * 0.028

    matCode.emissiveIntensity = 0.95 + rig.screenBoost * 1.15
    matWave.emissiveIntensity = 0.95 + rig.screenBoost * 1.35
    matGreenLed.emissiveIntensity = 1.1 + 0.9 * (0.5 + 0.5 * Math.sin(elapsed * 5.2)) + rig.screenBoost * 1.4
    cableMat.emissiveIntensity = 0.55 + rig.screenBoost * 1.8

    // Observatory dome tracks the sky slowly; holo-planet orbits smoothly
    obsDomePivot.rotation.y = -0.45 + Math.sin(elapsed * 0.34) * 0.65
    holoGroup.position.y = 1.12 + Math.sin(elapsed * 1.4) * 0.045 + rig.holoFlare * 0.14
    holoPlanet.rotation.y += dt * (0.55 + rig.holoFlare * 3.2)
    holoRing.rotation.z += dt * (0.35 + rig.holoFlare * 2.2)
    holoMat.emissiveIntensity = 0.85 + rig.holoFlare * 1.1
    holoLight.intensity = 1.8 + rig.holoFlare * 2.2

    // Dish azimuth sweep + elevation boost on transmit
    dishAzimuth.rotation.y = -0.55 + Math.sin(elapsed * 0.42) * 0.32
    dishTilt.rotation.x = -0.48 + rig.dishBoost * 0.34
    matCyanGlow.emissiveIntensity = 1.45 + rig.screenBoost * 1.3

    for (const pr of pulseRings) {
      pr.mesh.visible = pr.state.alpha > 0.01
      pr.mesh.position.y = 0.86 + pr.state.u * 2.45
      const sc = 0.6 + pr.state.u * 2.85
      pr.mesh.scale.setScalar(sc)
      pr.mat.opacity = pr.state.alpha
    }

    if (finish === "miniature") {
      renderer.setRenderTarget(null)
      renderer.render(scene, camera)
    } else if (finish === "blueprint") {
      renderer.setRenderTarget(rtFull)
      renderer.clear()
      renderer.render(scene, camera)
      postMat.uniforms.tColor.value = rtFull.texture
      postMat.uniforms.uMode.value = 1
      renderer.setRenderTarget(null)
      renderer.render(postScene, postCam)
    } else {
      renderer.setRenderTarget(rtPixel)
      renderer.clear()
      renderer.render(scene, camera)
      postMat.uniforms.tColor.value = rtPixel.texture
      postMat.uniforms.uMode.value = 2
      renderer.setRenderTarget(null)
      renderer.render(postScene, postCam)
    }
  }

  const loop = (now: number) => {
    if (disposed) return
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
    last = now
    drawFrame(dt)
  }
  const play = () => {
    if (reduce || running || !onScreen || document.hidden || disposed) return
    running = true
    last = performance.now()
    renderer.setAnimationLoop(loop)
  }
  const pause = () => {
    running = false
    renderer.setAnimationLoop(null)
  }

  const io = new IntersectionObserver(([e]) => {
    onScreen = e.isIntersecting
    if (onScreen) {
      play()
      if (!reduce && autoTimer === 0 && !transmitting) {
        // Trigger a welcoming uplink burst shortly after entering view
        autoTimer = 4.3
      }
    } else {
      pause()
    }
  })
  io.observe(container)
  const onVisibility = () => (document.hidden ? pause() : play())
  document.addEventListener("visibilitychange", onVisibility)

  resize()
  // Reduced motion: show the telling still frame with one telemetry ring cleanly mid-flight
  if (reduce) {
    rig.lean = 0.14
    rig.dishBoost = 0.16
    pulseRings[0].state.u = 0.42
    pulseRings[0].state.alpha = 0.8
    pulseRings[1].state.u = 0.16
    pulseRings[1].state.alpha = 0.55
    drawFrame(0)
  } else {
    drawFrame(0)
  }

  return {
    setFinish: (f) => {
      finish = f
      drawFrame(0)
    },
    transmit,
    dispose: () => {
      disposed = true
      pause()
      txTimeline?.pause()
      io.disconnect()
      ro.disconnect()
      document.removeEventListener("visibilitychange", onVisibility)
      rtFull.dispose()
      rtPixel.dispose()
      geometries.forEach((g) => g.dispose())
      materials.forEach((m) => m.dispose())
      textures.forEach((t) => t.dispose())
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
