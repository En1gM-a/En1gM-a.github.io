import * as THREE from "three"
import { createTimeline } from "animejs"

export type DioramaFinish = "miniature" | "blueprint" | "pixel"

export type OutpostDiorama = {
  setFinish: (finish: DioramaFinish) => void
  transmit: () => void
  dispose: () => void
}

/** Sunlit lunar slate-concrete deck with crisp panel seams & amber pad markings (high contrast vs dark space) */
function deckTexture() {
  const s = 512
  const c = document.createElement("canvas")
  c.width = c.height = s
  const ctx = c.getContext("2d")!
  ctx.fillStyle = "#8a96ad"
  ctx.fillRect(0, 0, s, s)
  // Restrained surface mottling (diorama-worlds art direction: break up uniform planes without noise)
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * s
    const y = Math.random() * s
    const r = 6 + Math.random() * 20
    ctx.fillStyle = Math.random() < 0.5 ? "rgba(255,255,255,0.06)" : "rgba(35,45,68,0.075)"
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  // Crisp recessed deck plate seams
  ctx.strokeStyle = "rgba(30,41,66,0.34)"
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
  // Subtle highlight bevel beside seams
  ctx.strokeStyle = "rgba(230,238,255,0.16)"
  ctx.lineWidth = 1
  for (let p = 66; p < s; p += 64) {
    ctx.beginPath()
    ctx.moveTo(p, 0)
    ctx.lineTo(p, s)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(0, p)
    ctx.lineTo(s, p)
    ctx.stroke()
  }
  // Warm amber technical perimeter caution trim
  ctx.strokeStyle = "rgba(234,158,36,0.72)"
  ctx.lineWidth = 6
  ctx.setLineDash([16, 10])
  ctx.strokeRect(56, 56, s - 112, s - 112)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** Crisp dual-screen code & oscilloscope textures readable even at miniature & pixel scale */
function screenTexture(mode: "code" | "wave") {
  const c = document.createElement("canvas")
  c.width = 256
  c.height = 160
  const ctx = c.getContext("2d")!
  ctx.fillStyle = "#0a1328"
  ctx.fillRect(0, 0, 256, 160)
  ctx.fillStyle = "#182848"
  ctx.fillRect(0, 0, 256, 22)
  ctx.fillStyle = "#67e8f9"
  ctx.fillRect(12, 8, 36, 6)
  ctx.fillStyle = "#f97316"
  ctx.fillRect(228, 7, 14, 8)
  if (mode === "code") {
    const colors = ["#38bdf8", "#c084fc", "#4ade80", "#f8fafc", "#fbbf24"]
    for (let row = 0; row < 8; row++) {
      const y = 34 + row * 15
      const indent = (row % 3) * 16 + 14
      ctx.fillStyle = colors[row % colors.length]
      ctx.fillRect(indent, y, 36 + ((row * 37) % 72), 8)
      ctx.fillStyle = "rgba(226,232,240,0.65)"
      ctx.fillRect(indent + 44 + ((row * 37) % 72), y, 26 + ((row * 19) % 44), 8)
    }
  } else {
    ctx.strokeStyle = "rgba(103,232,249,0.28)"
    ctx.lineWidth = 2
    for (let y = 44; y < 150; y += 26) {
      ctx.beginPath()
      ctx.moveTo(12, y)
      ctx.lineTo(244, y)
      ctx.stroke()
    }
    ctx.strokeStyle = "#4ade80"
    ctx.lineWidth = 5
    ctx.beginPath()
    for (let x = 14; x <= 242; x += 6) {
      const u = (x - 14) / 228
      const y = 92 + Math.sin(u * Math.PI * 5) * 28 * Math.sin(u * Math.PI)
      if (x === 14) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// Unified post-pass for Miniature (subtle crisp rim separation), Blueprint (Sobel edge + cobalt ink + grid),
// and Pixel (pixelfx-style 1-logical-pixel ink contour + clean lifted ramp + restrained 4x4 Bayer dithering)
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
      // Miniature finish: crisp soft outer silhouette separation rim so the island never melts into dark space
      vec2 t = uTexel * 1.5;
      float maxA = max(
        max(texture2D(tColor, vUv + vec2(t.x, 0.0)).a, texture2D(tColor, vUv - vec2(t.x, 0.0)).a),
        max(texture2D(tColor, vUv + vec2(0.0, t.y)).a, texture2D(tColor, vUv - vec2(0.0, t.y)).a)
      );
      if (src.a < 0.05 && maxA > 0.25) {
        // Subtle 1px dark-indigo halo + whisper of cool rim separates the miniature cleanly over stars
        gl_FragColor = vec4(vec3(0.40, 0.75, 0.92), 0.22 * maxA);
        return;
      }
      // Subtle internal crease edge darkening for crisp low-poly figure separation
      float l = lum(src.rgb);
      float lx = lum(texture2D(tColor, vUv + vec2(uTexel.x, 0.0)).rgb) - lum(texture2D(tColor, vUv - vec2(uTexel.x, 0.0)).rgb);
      float ly = lum(texture2D(tColor, vUv + vec2(0.0, uTexel.y)).rgb) - lum(texture2D(tColor, vUv - vec2(0.0, uTexel.y)).rgb);
      float crease = smoothstep(0.18, 0.55, length(vec2(lx, ly)));
      vec3 col = src.rgb * (1.0 - crease * 0.14);
      gl_FragColor = vec4(col, src.a);
      return;
    }

    if (uMode == 1) {
      // Blueprint finish: crisp pale-cyan architectural Sobel edges + rich cobalt planes + engineering grid
      if (src.a < 0.04) {
        vec2 g = abs(fract(gl_FragCoord.xy / 26.0 - 0.5) - 0.5) / fwidth(gl_FragCoord.xy / 26.0);
        float line = 1.0 - min(min(g.x, g.y), 1.0);
        gl_FragColor = vec4(vec3(0.08, 0.28, 0.52) * line * 0.30, line * 0.30);
        return;
      }
      float l = lum(src.rgb);
      vec2 t = uTexel * 1.3;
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
      float edge = smoothstep(0.12, 0.38, length(vec2(gx, gy)));

      float al = texture2D(tColor, vUv + vec2(-t.x, 0.0)).a;
      float ar = texture2D(tColor, vUv + vec2( t.x, 0.0)).a;
      float at = texture2D(tColor, vUv + vec2( 0.0, t.y)).a;
      float ab = texture2D(tColor, vUv + vec2( 0.0,-t.y)).a;
      float sil = smoothstep(0.22, 0.72, abs(ar - al) + abs(at - ab));

      vec3 fill = mix(vec3(0.05, 0.16, 0.38), vec3(0.20, 0.54, 0.88), smoothstep(0.06, 0.88, l));
      vec2 g = abs(fract(gl_FragCoord.xy / 20.0 - 0.5) - 0.5) / fwidth(gl_FragCoord.xy / 20.0);
      float grid = (1.0 - min(min(g.x, g.y), 1.0)) * 0.16;
      vec3 col = fill + vec3(0.38, 0.82, 0.98) * grid;
      col = mix(col, vec3(0.82, 0.98, 1.0), clamp(max(edge * 0.88, sil), 0.0, 1.0));
      gl_FragColor = vec4(col, src.a);
      return;
    }

    // Pixel finish (diorama-worlds + pixelfx craft):
    // 1-logical-pixel crisp ink outline + hard quantized color steps + restrained Bayer dither ONLY in transitions!
    vec2 pxTexel = 1.0 / max(uRes, vec2(1.0));
    vec2 cell = floor(vUv * uRes);
    vec2 snapUv = (cell + 0.5) * pxTexel;
    vec4 c0 = texture2D(tColor, snapUv);
    vec4 cL = texture2D(tColor, snapUv - vec2(pxTexel.x, 0.0));
    vec4 cR = texture2D(tColor, snapUv + vec2(pxTexel.x, 0.0));
    vec4 cU = texture2D(tColor, snapUv + vec2(0.0, pxTexel.y));
    vec4 cD = texture2D(tColor, snapUv - vec2(0.0, pxTexel.y));

    float neighA = max(max(cL.a, cR.a), max(cU.a, cD.a));
    // Crisp 1-pixel pale-cyan rim outside dark silhouette against deep space so the island pops in Pixel mode!
    if (c0.a < 0.25) {
      if (neighA >= 0.45) {
        gl_FragColor = vec4(vec3(0.42, 0.78, 0.96), 0.62);
      } else {
        gl_FragColor = vec4(0.0);
      }
      return;
    }

    // Internal object-edge pixel ink line whenever two neighboring objects differ sharply in hue/value
    float diff = max(
      max(length(c0.rgb - cL.rgb), length(c0.rgb - cR.rgb)),
      max(length(c0.rgb - cU.rgb), length(c0.rgb - cD.rgb))
    );
    float d = bayer4(cell);
    // Keep shadows clearly lifted above void black so dark props never crush to mush at 1x pixel scale
    vec3 lifted = pow(max(c0.rgb, vec3(0.0)), vec3(0.88)) * 1.08 + vec3(0.025, 0.032, 0.055);
    vec3 quant = floor((lifted + d * 0.045) * 9.0 + 0.5) / 9.0;
    // Crisp dark ink pixel break only on darker side of steep material boundaries (pixelfx rule: no speckle!)
    float ink = step(0.42, diff) * step(lum(c0.rgb), max(max(lum(cL.rgb), lum(cR.rgb)), max(lum(cU.rgb), lum(cD.rgb))) - 0.10);
    vec3 finalCol = mix(quant, quant * 0.42 + vec3(0.02, 0.04, 0.09), ink * 0.75);
    gl_FragColor = vec4(clamp(finalCol, 0.0, 1.0), 1.0);
  }
`

/**
 * Interactive 3D Miniature Diorama — "Orbital Uplink Outpost"
 * Fixed diagonal orthographic camera, high-contrast sunlit lunar slate deck,
 * unoverlapping silhouettes (observatory dome, angled workstation + PCB bench,
 * 3/4-view articulated engineer in white/mission-orange suit, holographic ringed planet,
 * copper-trimmed comms dish firing pixelfx-style spark bursts & expanding telemetry rings).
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
  renderer.toneMappingExposure = 1.15
  renderer.domElement.className = "block h-full w-full"
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const frustum = 4.05
  const camera = new THREE.OrthographicCamera(-frustum, frustum, frustum, -frustum, 0.1, 60)
  camera.position.set(11.5, 9.6, 11.5)
  camera.lookAt(0, 0.92, 0)

  const geometries: THREE.BufferGeometry[] = []
  const materials: THREE.Material[] = []
  const textures: THREE.Texture[] = []
  const ownGeo = <T extends THREE.BufferGeometry>(g: T) => (geometries.push(g), g)
  const ownMat = <T extends THREE.Material>(m: T) => (materials.push(m), m)
  const ownTex = <T extends THREE.Texture>(t: T) => (textures.push(t), t)

  // High-contrast, clearly separated miniature material palette (ZERO dark-on-dark mush!)
  const matDeck = ownMat(new THREE.MeshStandardMaterial({ map: ownTex(deckTexture()), roughness: 0.84, metalness: 0.08 }))
  const matDeckRim = ownMat(new THREE.MeshStandardMaterial({ color: 0x5c6882, roughness: 0.88, metalness: 0.12 }))
  const matPad = ownMat(new THREE.MeshStandardMaterial({ color: 0xb4bfd6, roughness: 0.72, metalness: 0.14 }))
  const matRock = ownMat(new THREE.MeshStandardMaterial({ color: 0x56627a, roughness: 0.92, metalness: 0.05, flatShading: true }))
  const matTealSteel = ownMat(new THREE.MeshStandardMaterial({ color: 0x3b768f, roughness: 0.56, metalness: 0.34 }))
  const matDeskTop = ownMat(new THREE.MeshStandardMaterial({ color: 0xc9b99b, roughness: 0.68, metalness: 0.1 })) // Warm birch/ceramic tabletop
  const matSteel = ownMat(new THREE.MeshStandardMaterial({ color: 0x5a6987, roughness: 0.48, metalness: 0.42 }))
  const matCream = ownMat(new THREE.MeshStandardMaterial({ color: 0xf2f0e8, roughness: 0.62, metalness: 0.08 }))
  const matCharcoal = ownMat(new THREE.MeshStandardMaterial({ color: 0x26324a, roughness: 0.72, metalness: 0.22 }))
  const matBrass = ownMat(new THREE.MeshStandardMaterial({ color: 0xe3a841, roughness: 0.32, metalness: 0.72 }))
  const matOrange = ownMat(new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.58, metalness: 0.08 })) // High-readability mission orange!
  const matCyanGlow = ownMat(new THREE.MeshStandardMaterial({ color: 0x67e8f9, emissive: 0x22d3ee, emissiveIntensity: 1.6, roughness: 0.25 }))
  const matAmberGlow = ownMat(new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xf59e0b, emissiveIntensity: 1.9, roughness: 0.25 }))
  const matGreenLed = ownMat(new THREE.MeshStandardMaterial({ color: 0x4ade80, emissive: 0x22c55e, emissiveIntensity: 1.8, roughness: 0.25 }))
  const matPcb = ownMat(new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.58, metalness: 0.16 }))
  const matSuit = ownMat(new THREE.MeshStandardMaterial({ color: 0xf6f8fc, roughness: 0.64, metalness: 0.06 }))
  const matPants = ownMat(new THREE.MeshStandardMaterial({ color: 0x45608a, roughness: 0.76, metalness: 0.08 }))

  const addMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, shadow = true) => {
    const m = new THREE.Mesh(geo, mat)
    m.castShadow = shadow
    m.receiveShadow = shadow
    parent.add(m)
    return m
  }

  // Crisp one-sided directional miniature lighting (bright top-left key, cool sky fill, warm desk pool)
  scene.add(new THREE.HemisphereLight(0xbcd8f8, 0x323d59, 1.05))

  const keyLight = new THREE.DirectionalLight(0xfff5e4, 2.65)
  keyLight.position.set(7.5, 13.5, 8.5)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(1024, 1024)
  keyLight.shadow.camera.left = -5.5
  keyLight.shadow.camera.right = 5.5
  keyLight.shadow.camera.top = 5.5
  keyLight.shadow.camera.bottom = -5.5
  keyLight.shadow.camera.near = 2
  keyLight.shadow.camera.far = 30
  keyLight.shadow.bias = -0.0006
  keyLight.shadow.normalBias = 0.025
  scene.add(keyLight)

  const rimLight = new THREE.DirectionalLight(0x7dd3fc, 1.25)
  rimLight.position.set(-9, 7, -6)
  scene.add(rimLight)

  const deskLampLight = new THREE.PointLight(0xffc366, 2.8, 5.5, 1.6)
  deskLampLight.position.set(-1.15, 2.0, 0.75)
  scene.add(deskLampLight)

  const holoLight = new THREE.PointLight(0x67e8f9, 2.0, 4.5, 1.6)
  holoLight.position.set(1.65, 1.35, 1.35)
  scene.add(holoLight)

  const root = new THREE.Group()
  scene.add(root)

  // -------------------------------------------------------------------------
  // 1. SUNLIT LUNAR SLATE OUTPOST DECK + CONTRASTING PAD CUTOUTS
  // -------------------------------------------------------------------------
  const deckShape = new THREE.Shape()
  const deckPts: [number, number][] = [
    [-3.1, -1.55],
    [-1.4, -3.0],
    [1.75, -2.85],
    [3.15, -1.15],
    [2.9, 1.7],
    [1.15, 2.95],
    [-1.85, 2.75],
    [-3.2, 0.85],
  ]
  deckShape.moveTo(deckPts[0][0], deckPts[0][1])
  for (let i = 1; i < deckPts.length; i++) deckShape.lineTo(deckPts[i][0], deckPts[i][1])
  deckShape.closePath()
  const deckGeo = ownGeo(
    new THREE.ExtrudeGeometry(deckShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelSegments: 2,
      steps: 1,
      bevelSize: 0.08,
      bevelThickness: 0.06,
    }),
  )
  deckGeo.rotateX(Math.PI / 2)
  const deckMesh = addMesh(deckGeo, [matDeck, matDeckRim] as unknown as THREE.Material, root, true)
  deckMesh.position.y = 0.02

  // Lighter faceted lunar border boulders framing the irregular edge cleanly
  const rockGeo = ownGeo(new THREE.DodecahedronGeometry(1, 0))
  const rockSpecs: [number, number, number, number, number][] = [
    [-2.78, 0.06, 1.55, 0.44, 0.55],
    [-2.25, 0.05, -2.05, 0.48, 0.52],
    [2.45, 0.06, 1.95, 0.40, 0.48],
    [2.65, 0.05, -1.92, 0.52, 0.46],
    [-0.25, 0.05, 2.58, 0.34, 0.42],
    [0.45, 0.05, -2.62, 0.42, 0.45],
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

  // Glowing power/data conduit linking workstation -> comms dish
  const cableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.35, 0.06, 0.45),
    new THREE.Vector3(0.45, 0.06, -0.05),
    new THREE.Vector3(1.15, 0.06, -0.82),
    new THREE.Vector3(1.75, 0.06, -1.48),
  ])
  const cableMat = ownMat(new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 0.9, roughness: 0.35 }))
  addMesh(ownGeo(new THREE.TubeGeometry(cableCurve, 28, 0.04, 6, false)), cableMat, root, false)

  // -------------------------------------------------------------------------
  // 2. MINIATURE OBSERVATORY DOME & BRASS TELESCOPE (Back-Left — Clear Open Silhouette!)
  // -------------------------------------------------------------------------
  const obsBase = new THREE.Group()
  obsBase.position.set(-1.35, 0.02, -1.55)
  root.add(obsBase)
  const obsPad = addMesh(ownGeo(new THREE.CylinderGeometry(1.06, 1.12, 0.1, 24)), matPad, obsBase)
  obsPad.position.y = 0.05
  const obsWall = addMesh(ownGeo(new THREE.CylinderGeometry(0.84, 0.90, 0.74, 20)), matTealSteel, obsBase)
  obsWall.position.y = 0.44
  const obsTrim = addMesh(ownGeo(new THREE.TorusGeometry(0.86, 0.045, 8, 28)), matBrass, obsBase)
  obsTrim.rotation.x = Math.PI / 2
  obsTrim.position.y = 0.81

  const obsDomePivot = new THREE.Group()
  obsDomePivot.position.y = 0.81
  obsBase.add(obsDomePivot)
  const dome = addMesh(ownGeo(new THREE.SphereGeometry(0.84, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.52)), matCream, obsDomePivot)
  dome.castShadow = true
  const slit = addMesh(ownGeo(new THREE.BoxGeometry(0.28, 0.68, 0.44)), matCharcoal, obsDomePivot)
  slit.position.set(0, 0.45, 0.58)
  slit.rotation.x = -0.42
  const scope = addMesh(ownGeo(new THREE.CylinderGeometry(0.095, 0.12, 1.05, 14)), matBrass, obsDomePivot)
  scope.position.set(0, 0.64, 0.82)
  scope.rotation.x = 0.82
  const scopeBand = addMesh(ownGeo(new THREE.CylinderGeometry(0.115, 0.115, 0.09, 14)), matTealSteel, obsDomePivot)
  scopeBand.position.set(0, 0.82, 1.01)
  scopeBand.rotation.x = 0.82
  const scopeLens = addMesh(ownGeo(new THREE.CylinderGeometry(0.082, 0.082, 0.04, 14)), matCyanGlow, obsDomePivot, false)
  scopeLens.position.set(0, 0.99, 1.19)
  scopeLens.rotation.x = 0.82

  // -------------------------------------------------------------------------
  // 3. ANGLED FULL-STACK WORKSTATION + HARDWARE PCB BENCH (Front-Left — 3/4 View!)
  // -------------------------------------------------------------------------
  const desk = new THREE.Group()
  desk.position.set(-0.85, 0.02, 0.98)
  desk.rotation.y = 0.55 // Open 3/4 view so monitors, PCB, lamp & engineer's face/hands ALL read clearly!
  root.add(desk)

  const deskTop = addMesh(ownGeo(new THREE.BoxGeometry(2.2, 0.11, 1.02)), matDeskTop, desk)
  deskTop.position.y = 0.92
  const legGeo = ownGeo(new THREE.BoxGeometry(0.095, 0.90, 0.095))
  for (const lx of [-0.96, 0.96]) {
    for (const lz of [-0.39, 0.39]) {
      const leg = addMesh(legGeo, matSteel, desk)
      leg.position.set(lx, 0.45, lz)
    }
  }

  // Dual high-contrast glowing monitors (shifted slightly left so observatory stays clear!)
  const codeTex = ownTex(screenTexture("code"))
  const waveTex = ownTex(screenTexture("wave"))
  const matCode = ownMat(
    new THREE.MeshStandardMaterial({
      map: codeTex,
      emissiveMap: codeTex,
      emissive: new THREE.Color(0x9beeff),
      emissiveIntensity: 1.05,
      roughness: 0.22,
    }),
  )
  const matWave = ownMat(
    new THREE.MeshStandardMaterial({
      map: waveTex,
      emissiveMap: waveTex,
      emissive: new THREE.Color(0x86efac),
      emissiveIntensity: 1.05,
      roughness: 0.22,
    }),
  )

  const standGeo = ownGeo(new THREE.BoxGeometry(0.11, 0.26, 0.09))
  const monL = new THREE.Group()
  monL.position.set(-0.34, 1.37, -0.22)
  monL.rotation.y = 0.14
  desk.add(monL)
  addMesh(ownGeo(new THREE.BoxGeometry(0.94, 0.58, 0.06)), matCharcoal, monL)
  const scrL = addMesh(ownGeo(new THREE.PlaneGeometry(0.86, 0.50)), matCode, monL, false)
  scrL.position.z = 0.032
  const stL = addMesh(standGeo, matSteel, monL)
  stL.position.set(0, -0.32, -0.02)

  const monR = new THREE.Group()
  monR.position.set(0.56, 1.35, -0.14)
  monR.rotation.y = -0.26
  desk.add(monR)
  addMesh(ownGeo(new THREE.BoxGeometry(0.74, 0.52, 0.06)), matCharcoal, monR)
  const scrR = addMesh(ownGeo(new THREE.PlaneGeometry(0.66, 0.44)), matWave, monR, false)
  scrR.position.z = 0.032
  const stR = addMesh(standGeo, matSteel, monR)
  stR.position.set(0, -0.30, -0.02)

  // Mechanical Keyboard + Bright Glowing Cyan Transmit Key
  const kb = addMesh(ownGeo(new THREE.BoxGeometry(0.70, 0.045, 0.25)), matCharcoal, desk)
  kb.position.set(-0.04, 1.00, 0.22)
  const txKey = addMesh(ownGeo(new THREE.BoxGeometry(0.13, 0.055, 0.11)), matCyanGlow, desk, false)
  txKey.position.set(0.22, 1.035, 0.22)

  // Bright Emerald Hardware Microcontroller Breadboard Bench (unmistakable CpE prop!)
  const pcb = addMesh(ownGeo(new THREE.BoxGeometry(0.46, 0.045, 0.30)), matPcb, desk)
  pcb.position.set(-0.68, 1.00, 0.21)
  const mcu = addMesh(ownGeo(new THREE.BoxGeometry(0.16, 0.035, 0.14)), matCharcoal, desk)
  mcu.position.set(-0.68, 1.035, 0.21)
  const pins = addMesh(ownGeo(new THREE.BoxGeometry(0.32, 0.02, 0.04)), matBrass, desk, false)
  pins.position.set(-0.68, 1.03, 0.31)
  const pcbLed = addMesh(ownGeo(new THREE.SphereGeometry(0.032, 10, 8)), matGreenLed, desk, false)
  pcbLed.position.set(-0.52, 1.045, 0.14)

  // Warm Amber Architectural Brass Desk Lamp
  const lampBase = addMesh(ownGeo(new THREE.CylinderGeometry(0.12, 0.15, 0.06, 12)), matBrass, desk)
  lampBase.position.set(-0.92, 1.00, -0.26)
  const lampArm = addMesh(ownGeo(new THREE.CylinderGeometry(0.028, 0.028, 0.72, 8)), matBrass, desk)
  lampArm.position.set(-0.90, 1.33, -0.24)
  lampArm.rotation.z = -0.22
  const lampShade = addMesh(ownGeo(new THREE.ConeGeometry(0.19, 0.24, 12)), matOrange, desk)
  lampShade.position.set(-0.76, 1.66, -0.18)
  lampShade.rotation.z = -0.58
  const lampBulb = addMesh(ownGeo(new THREE.SphereGeometry(0.072, 10, 8)), matAmberGlow, desk, false)
  lampBulb.position.set(-0.72, 1.60, -0.18)

  // -------------------------------------------------------------------------
  // 4. ARTICULATED SPACE ENGINEER (High-Contrast White + Mission-Orange Suit!)
  // -------------------------------------------------------------------------
  const seat = addMesh(ownGeo(new THREE.CylinderGeometry(0.28, 0.24, 0.08, 14)), matSteel, desk)
  seat.position.set(0.08, 0.56, 0.88)
  const seatPost = addMesh(ownGeo(new THREE.CylinderGeometry(0.055, 0.085, 0.54, 10)), matCharcoal, desk)
  seatPost.position.set(0.08, 0.27, 0.88)

  const engRoot = new THREE.Group()
  engRoot.position.set(0.08, 0.60, 0.88)
  engRoot.rotation.y = Math.PI
  desk.add(engRoot)

  // Grounded legs + planted boots (high contrast blue trousers + charcoal boots)
  const thighGeo = ownGeo(new THREE.CapsuleGeometry(0.088, 0.34, 6, 10))
  const shinGeo = ownGeo(new THREE.CapsuleGeometry(0.075, 0.36, 6, 10))
  const bootGeo = ownGeo(new THREE.BoxGeometry(0.15, 0.12, 0.25))
  for (const side of [-1, 1]) {
    const thigh = addMesh(thighGeo, matPants, engRoot)
    thigh.position.set(side * 0.13, 0.02, 0.22)
    thigh.rotation.x = Math.PI / 2 - 0.1
    const shin = addMesh(shinGeo, matSuit, engRoot)
    shin.position.set(side * 0.13, -0.28, 0.40)
    shin.rotation.x = 0.08
    const boot = addMesh(bootGeo, matCharcoal, engRoot)
    boot.position.set(side * 0.13, -0.53, 0.44)
  }

  const torsoPivot = new THREE.Group()
  torsoPivot.position.set(0, 0.08, -0.02)
  engRoot.add(torsoPivot)

  const hips = addMesh(ownGeo(new THREE.CylinderGeometry(0.19, 0.20, 0.16, 10)), matPants, torsoPivot)
  hips.position.y = 0.06
  const chest = addMesh(ownGeo(new THREE.CylinderGeometry(0.22, 0.18, 0.48, 10)), matSuit, torsoPivot)
  chest.position.y = 0.38
  // Mission-orange collar & EVA harness straps for unmistakable character readability!
  const collarRing = addMesh(ownGeo(new THREE.TorusGeometry(0.16, 0.032, 8, 16)), matOrange, torsoPivot)
  collarRing.rotation.x = Math.PI / 2
  collarRing.position.y = 0.62
  const pack = addMesh(ownGeo(new THREE.BoxGeometry(0.30, 0.38, 0.17)), matCream, torsoPivot)
  pack.position.set(0, 0.40, -0.19)
  const packOrange = addMesh(ownGeo(new THREE.BoxGeometry(0.31, 0.09, 0.18)), matOrange, torsoPivot)
  packOrange.position.set(0, 0.29, -0.19)
  const packStrip = addMesh(ownGeo(new THREE.BoxGeometry(0.18, 0.055, 0.03)), matCyanGlow, torsoPivot, false)
  packStrip.position.set(0, 0.49, -0.28)

  const headPivot = new THREE.Group()
  headPivot.position.set(0, 0.72, 0.02)
  torsoPivot.add(headPivot)
  const helmet = addMesh(ownGeo(new THREE.SphereGeometry(0.185, 16, 12)), matSuit, headPivot)
  helmet.position.y = 0.08
  const visor = addMesh(ownGeo(new THREE.SphereGeometry(0.16, 14, 10, -Math.PI * 0.38, Math.PI * 0.76, Math.PI * 0.22, Math.PI * 0.46)), matBrass, headPivot)
  visor.position.set(0, 0.08, 0.055)

  const upperArmGeo = ownGeo(new THREE.CapsuleGeometry(0.062, 0.26, 6, 8))
  const foreArmGeo = ownGeo(new THREE.CapsuleGeometry(0.054, 0.26, 6, 8))
  const handGeo = ownGeo(new THREE.SphereGeometry(0.062, 10, 8))

  const rShoulder = new THREE.Group()
  rShoulder.position.set(-0.25, 0.56, 0.02)
  torsoPivot.add(rShoulder)
  const rUpper = addMesh(upperArmGeo, matSuit, rShoulder)
  rUpper.position.set(0, -0.15, 0.06)
  rUpper.rotation.x = -0.38
  const rElbow = new THREE.Group()
  rElbow.position.set(0, -0.28, 0.15)
  rShoulder.add(rElbow)
  const rFore = addMesh(foreArmGeo, matOrange, rElbow)
  rFore.position.set(0.04, -0.02, 0.16)
  rFore.rotation.x = Math.PI / 2 - 0.15
  rFore.rotation.z = -0.16
  const rHand = addMesh(handGeo, matCharcoal, rElbow)
  rHand.position.set(0.07, -0.04, 0.32)

  const lShoulder = new THREE.Group()
  lShoulder.position.set(0.25, 0.56, 0.02)
  torsoPivot.add(lShoulder)
  const lUpper = addMesh(upperArmGeo, matSuit, lShoulder)
  lUpper.position.set(0, -0.15, 0.08)
  lUpper.rotation.x = -0.45
  const lFore = addMesh(foreArmGeo, matOrange, lShoulder)
  lFore.position.set(-0.04, -0.29, 0.28)
  lFore.rotation.x = Math.PI / 2 - 0.1
  const lHand = addMesh(handGeo, matCharcoal, lShoulder)
  lHand.position.set(-0.06, -0.30, 0.44)

  // -------------------------------------------------------------------------
  // 5. HOLOGRAPHIC RINGED MINI-PLANET PROJECTOR (Front-Right Pad)
  // -------------------------------------------------------------------------
  const holoPad = new THREE.Group()
  holoPad.position.set(1.65, 0.02, 1.35)
  root.add(holoPad)
  const padBase = addMesh(ownGeo(new THREE.CylinderGeometry(0.56, 0.66, 0.15, 18)), matPad, holoPad)
  padBase.position.y = 0.075
  const padRing = addMesh(ownGeo(new THREE.TorusGeometry(0.45, 0.032, 8, 28)), matCyanGlow, holoPad, false)
  padRing.rotation.x = Math.PI / 2
  padRing.position.y = 0.16

  const holoConeMat = ownMat(
    new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  const holoCone = new THREE.Mesh(ownGeo(new THREE.ConeGeometry(0.56, 1.05, 18, 1, true)), holoConeMat)
  holoCone.rotation.x = Math.PI
  holoCone.position.y = 0.70
  holoPad.add(holoCone)

  const holoGroup = new THREE.Group()
  holoGroup.position.y = 1.16
  holoPad.add(holoGroup)
  const holoMat = ownMat(
    new THREE.MeshStandardMaterial({
      color: 0xa78bfa,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.95,
      roughness: 0.3,
    }),
  )
  const holoPlanet = new THREE.Mesh(ownGeo(new THREE.IcosahedronGeometry(0.34, 2)), holoMat)
  holoGroup.add(holoPlanet)
  const holoRingMat = ownMat(
    new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  )
  const holoRing = new THREE.Mesh(ownGeo(new THREE.RingGeometry(0.46, 0.64, 48)), holoRingMat)
  holoRing.rotation.set(Math.PI / 2 - 0.36, 0.25, 0)
  holoGroup.add(holoRing)

  // -------------------------------------------------------------------------
  // 6. ARTICULATED UPLINK DISH + PIXELFX-INSPIRED BURST RINGS & SPARK PARTICLES
  // -------------------------------------------------------------------------
  const dishBase = new THREE.Group()
  dishBase.position.set(1.78, 0.02, -1.48)
  root.add(dishBase)
  const dishPad = addMesh(ownGeo(new THREE.CylinderGeometry(0.68, 0.76, 0.1, 18)), matPad, dishBase)
  dishPad.position.y = 0.05
  const pylon = addMesh(ownGeo(new THREE.CylinderGeometry(0.24, 0.36, 1.25, 10)), matTealSteel, dishBase)
  pylon.position.y = 0.67
  const collar = addMesh(ownGeo(new THREE.TorusGeometry(0.28, 0.048, 8, 18)), matBrass, dishBase)
  collar.rotation.x = Math.PI / 2
  collar.position.y = 1.22

  const dishAzimuth = new THREE.Group()
  dishAzimuth.position.y = 1.32
  dishAzimuth.rotation.y = -0.55
  dishBase.add(dishAzimuth)

  const dishTilt = new THREE.Group()
  dishTilt.rotation.x = -0.48
  dishAzimuth.add(dishTilt)

  const dishCup = addMesh(ownGeo(new THREE.SphereGeometry(0.78, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.42)), matCream, dishTilt)
  dishCup.rotation.x = Math.PI
  dishCup.position.y = 0.70
  const dishRim = addMesh(ownGeo(new THREE.TorusGeometry(0.76, 0.038, 8, 28)), matBrass, dishTilt)
  dishRim.rotation.x = Math.PI / 2
  dishRim.position.y = 0.50
  const feedRod = addMesh(ownGeo(new THREE.CylinderGeometry(0.03, 0.038, 0.56, 8)), matSteel, dishTilt)
  feedRod.position.y = 0.55
  const feedTip = addMesh(ownGeo(new THREE.SphereGeometry(0.095, 12, 10)), matCyanGlow, dishTilt, false)
  feedTip.position.y = 0.86

  // Pixelfx-style 1-2 frame bright hero ignition flash right at feedTip on contact!
  const flashMat = ownMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  const flashSphere = new THREE.Mesh(ownGeo(new THREE.OctahedronGeometry(0.32, 0)), flashMat)
  flashSphere.position.y = 0.86
  dishTilt.add(flashSphere)

  // 3 punchy expanding telemetry rings (pixelfx fast-in outExpo curve)
  const ringGeo = ownGeo(new THREE.TorusGeometry(0.28, 0.036, 8, 32))
  const pulseRings = Array.from({ length: 3 }, (_, idx) => {
    const mat = ownMat(
      new THREE.MeshBasicMaterial({
        color: idx === 0 ? 0xe0faff : 0x67e8f9,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    const mesh = new THREE.Mesh(ringGeo, mat)
    mesh.rotation.x = Math.PI / 2
    mesh.position.y = 0.88
    dishTilt.add(mesh)
    return { mesh, mat, state: { u: 0, alpha: 0 } }
  })

  // 14 secondary pixelfx-style telemetry spark bits bursting upward along the dish beam (varied angle/speed/size!)
  const SPARKS = 14
  const sparkGeo = ownGeo(new THREE.BoxGeometry(0.075, 0.075, 0.075))
  const sparkMat = ownMat(
    new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  const sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, SPARKS)
  dishTilt.add(sparkInst)
  const sparkSpecs = Array.from({ length: SPARKS }, (_, i) => ({
    ang: (i / SPARKS) * Math.PI * 2 + (i % 3) * 0.25,
    rad: 0.18 + ((i * 37) % 10) * 0.065,
    speed: 0.72 + ((i * 53) % 10) * 0.065,
    delay: ((i * 19) % 7) * 0.04,
    size: 0.65 + ((i * 29) % 10) * 0.08,
  }))
  const sparkState = { u: 0, alpha: 0 }

  // -------------------------------------------------------------------------
  // POST-PROCESSING RENDER TARGETS (Miniature / Blueprint / Pixel)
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
  // COORDINATED ANIME.JS v4 + PIXELFX-TIMED STORY ACT
  // Windup -> Sharp Key Contact + White Ignition Frame -> Fast-Out Ring & Spark Burst -> Recovery
  // -------------------------------------------------------------------------
  const rig = {
    lean: 0,
    armRaise: 0,
    keyPress: 0,
    dishBoost: 0,
    dishRecoil: 0,
    flash: 0,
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
    sparkState.u = 0
    sparkState.alpha = 0
    const tl = createTimeline({
      onComplete: () => {
        transmitting = false
      },
    })
    // 1. Anticipation wind-up
    tl.add(rig, { lean: 0.24, armRaise: 0.30, dishBoost: 0.28, duration: 240, ease: "outQuad" }, 0)
      // 2. Crisp contact + pixelfx white hero ignition flash + dish micro-recoil
      .add(rig, { armRaise: -0.20, keyPress: 1, screenBoost: 1, holoFlare: 1, flash: 1, dishRecoil: 1, duration: 110, ease: "inOutQuad" }, 240)
      .add(rig, { flash: 0, dishRecoil: 0, duration: 160, ease: "outExpo" }, 350)
      .add(rig, { keyPress: 0, armRaise: 0.05, duration: 220, ease: "outBack(1.5)" }, 370)
      // 3. Punchy fast-out telemetry rings + secondary spark bit spray
      .add(pulseRings[0].state, { u: [0, 1], alpha: [1.0, 0], duration: 900, ease: "outExpo" }, 320)
      .add(pulseRings[1].state, { u: [0, 1], alpha: [0.90, 0], duration: 920, ease: "outExpo" }, 460)
      .add(pulseRings[2].state, { u: [0, 1], alpha: [0.80, 0], duration: 940, ease: "outExpo" }, 600)
      .add(sparkState, { u: [0, 1], alpha: [1, 0], duration: 950, ease: "outQuart" }, 320)
      // 4. Clean recovery
      .add(rig, { lean: 0, armRaise: 0, dishBoost: 0, screenBoost: 0, holoFlare: 0, duration: 860, ease: "outExpo" }, 880)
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
    // Logical pixel size: ~3 CSS px desktop, ~2 CSS px compact (diorama-worlds spec)
    const pxScale = viewW < 420 ? 2 : 3
    const pw = Math.max(72, Math.round(viewW / pxScale))
    const ph = Math.max(54, Math.round(viewH / pxScale))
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
    if (!reduce && !transmitting) {
      autoTimer += dt
      if (autoTimer > 5.0) transmit()
    }

    torsoPivot.rotation.x = 0.08 + rig.lean
    headPivot.rotation.x = -0.14 - rig.lean * 0.45
    headPivot.rotation.y = Math.sin(elapsed * 0.55) * 0.14
    rShoulder.rotation.x = -rig.armRaise * 0.55
    rElbow.rotation.x = rig.armRaise * 0.95
    txKey.position.y = 1.035 - rig.keyPress * 0.028

    matCode.emissiveIntensity = 1.05 + rig.screenBoost * 1.15
    matWave.emissiveIntensity = 1.05 + rig.screenBoost * 1.35
    matGreenLed.emissiveIntensity = 1.2 + 0.9 * (0.5 + 0.5 * Math.sin(elapsed * 5.2)) + rig.screenBoost * 1.4
    cableMat.emissiveIntensity = 0.75 + rig.screenBoost * 1.8

    obsDomePivot.rotation.y = -0.32 + Math.sin(elapsed * 0.34) * 0.55
    holoGroup.position.y = 1.16 + Math.sin(elapsed * 1.4) * 0.045 + rig.holoFlare * 0.14
    holoPlanet.rotation.y += dt * (0.55 + rig.holoFlare * 3.2)
    holoRing.rotation.z += dt * (0.35 + rig.holoFlare * 2.2)
    holoMat.emissiveIntensity = 0.95 + rig.holoFlare * 1.1
    holoLight.intensity = 2.0 + rig.holoFlare * 2.2

    dishAzimuth.rotation.y = -0.55 + Math.sin(elapsed * 0.42) * 0.30
    dishTilt.rotation.x = -0.46 + rig.dishBoost * 0.34 - rig.dishRecoil * 0.12
    matCyanGlow.emissiveIntensity = 1.55 + rig.screenBoost * 1.4

    // Hero white ignition flash
    flashSphere.visible = rig.flash > 0.02
    flashSphere.scale.setScalar(0.6 + rig.flash * 1.45)
    flashMat.opacity = rig.flash * 0.95

    // Expanding telemetry rings
    for (const pr of pulseRings) {
      pr.mesh.visible = pr.state.alpha > 0.01
      pr.mesh.position.y = 0.88 + pr.state.u * 2.35
      pr.mesh.scale.setScalar(0.55 + pr.state.u * 2.85)
      pr.mat.opacity = pr.state.alpha
    }

    // Secondary pixelfx spark bits spraying along dish bore-sight
    sparkInst.visible = sparkState.alpha > 0.02
    if (sparkInst.visible) {
      sparkMat.opacity = sparkState.alpha
      for (let i = 0; i < SPARKS; i++) {
        const sp = sparkSpecs[i]
        const lu = Math.max(0, Math.min(1, (sparkState.u - sp.delay) * sp.speed * 1.35))
        const spread = sp.rad * (0.35 + lu * 2.4)
        const lift = 0.90 + lu * 2.55
        const fadeScale = sp.size * Math.sin(Math.min(1, lu) * Math.PI)
        dummy.position.set(Math.cos(sp.ang) * spread, lift, Math.sin(sp.ang) * spread)
        dummy.rotation.set(lu * 4 + i, lu * 3, i)
        dummy.scale.setScalar(Math.max(0.001, fadeScale))
        dummy.updateMatrix()
        sparkInst.setMatrixAt(i, dummy.matrix)
      }
      sparkInst.instanceMatrix.needsUpdate = true
    }

    if (finish === "miniature") {
      renderer.setRenderTarget(rtFull)
      renderer.clear()
      renderer.render(scene, camera)
      postMat.uniforms.tColor.value = rtFull.texture
      postMat.uniforms.uMode.value = 0
      renderer.setRenderTarget(null)
      renderer.render(postScene, postCam)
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
      if (!reduce && autoTimer === 0 && !transmitting) autoTimer = 4.2
    } else {
      pause()
    }
  })
  io.observe(container)
  const onVisibility = () => (document.hidden ? pause() : play())
  document.addEventListener("visibilitychange", onVisibility)

  resize()
  if (reduce) {
    rig.lean = 0.14
    rig.dishBoost = 0.18
    pulseRings[0].state.u = 0.40
    pulseRings[0].state.alpha = 0.85
    pulseRings[1].state.u = 0.14
    pulseRings[1].state.alpha = 0.60
    sparkState.u = 0.35
    sparkState.alpha = 0.8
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
