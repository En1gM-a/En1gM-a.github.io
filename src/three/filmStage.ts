import * as THREE from "three"

export type FilmKind = "intro" | "outro"

export type FilmParams = {
  /** Overall stage opacity (0..1) */
  opacity: number
  /** Video zoom factor (1 = exact cover, >1 = push forward) */
  zoom: number
  /** Camera roll in radians */
  roll: number
  /** Radial chromatic dispersion & optical energy (0..1) */
  chroma: number
  /** Intro: shockwave dissolve into the 3D galaxy behind (0..1) */
  dissolve: number
  /** Intro: expanding shockwave ring radius in viewport-height units (0..1.8) */
  wave: number
  /** Outro: black hole portal scale-open from center (0..1) */
  open: number
  /** Outro: pure #030409 event horizon radius in min-side units (0..1.6) */
  horizon: number
  /** Outro: full-screen void engulfment behind the disk (0..1) */
  veil: number
  /** Outro: violet-white singularity rebirth at screen center (0..1) */
  singularity: number
  /** 3D native-DPR starlight / infall-streak intensity (0..1) */
  particles: number
}

export type FilmStage = {
  params: FilmParams
  video: HTMLVideoElement
  dispose: () => void
}

const VOID = "vec3(0.0118, 0.0157, 0.0353)" // #030409

const quadVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const quadFragment = /* glsl */ `
precision highp float;
uniform sampler2D tVideo;
uniform vec2 uRes;
uniform vec2 uVidRes;
uniform vec2 uPointer;
uniform float uTime;
uniform float uKind;
uniform float uReady;
uniform float uOpacity;
uniform float uZoom;
uniform float uRoll;
uniform float uChroma;
uniform float uDissolve;
uniform float uWave;
uniform float uOpen;
uniform float uHorizon;
uniform float uVeil;
uniform float uSingularity;
varying vec2 vUv;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.04 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

// Contrast Adaptive Sharpening (AMD CAS-style) to restore crisp micro-detail on stars and rings
vec3 sampleCAS(vec2 uv, float sharpness) {
  vec2 t = 1.0 / max(uVidRes, vec2(1.0));
  vec3 c = texture2D(tVideo, uv).rgb;
  vec3 n = texture2D(tVideo, uv + vec2(0.0, t.y)).rgb;
  vec3 s = texture2D(tVideo, uv - vec2(0.0, t.y)).rgb;
  vec3 e = texture2D(tVideo, uv + vec2(t.x, 0.0)).rgb;
  vec3 w = texture2D(tVideo, uv - vec2(t.x, 0.0)).rgb;
  vec3 mn = min(c, min(min(n, s), min(e, w)));
  vec3 mx = max(c, max(max(n, s), max(e, w)));
  vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
  vec3 wt = -amp * mix(0.0, 0.145, sharpness);
  return clamp((c + (n + s + e + w) * wt) / (1.0 + 4.0 * wt), 0.0, 1.0);
}

vec3 sampleFilm(vec2 uv, vec2 radialDir, float r) {
  float shift = uChroma * 0.0034 * smoothstep(0.14, 0.85, r);
  vec3 col = sampleCAS(uv, uKind < 0.5 ? 0.30 : 0.85);
  if (shift > 0.0002) {
    col.r = mix(col.r, texture2D(tVideo, clamp(uv + radialDir * shift, 0.0, 1.0)).r, 0.78);
    col.b = mix(col.b, texture2D(tVideo, clamp(uv - radialDir * shift, 0.0, 1.0)).b, 0.78);
  }
  // Calibrate dark floor to #030409 void and keep luminous highlights clean
  col = max(col - 0.008, 0.0) * 1.02;
  return col;
}

void main() {
  float aspect = uRes.x / max(uRes.y, 1.0);
  float vidAspect = uVidRes.x / max(uVidRes.y, 1.0);
  vec2 p = vUv - 0.5;
  vec2 ap = vec2(p.x * aspect, p.y);
  float r = length(ap);
  float minSide = min(aspect, 1.0);
  vec2 dir = r > 1e-4 ? ap / r : vec2(0.0);

  // Circular rotation in aspect-corrected coordinates, then exact cover projection onto the 16:9 film
  float ca = cos(uRoll);
  float sa = sin(uRoll);
  vec2 rotAp = mat2(ca, -sa, sa, ca) * ap;
  float fit = max(aspect / vidAspect, 1.0);
  vec2 vidHalf = vec2(vidAspect * fit, fit);

  // Triangular-PDF sub-LSB dither prevents 8-bit banding in dark space gradients
  float dither = (hash(gl_FragCoord.xy + fract(uTime * 0.37)) + hash(gl_FragCoord.xy + 17.13 + fract(uTime * 0.61)) - 1.0) / 255.0;

  if (uKind < 0.5) {
    // --------------------------------------------------------- INTRO: Big Bang -> Radial Blur & Perlin Match-Cut -> Hero Galaxy
    float maxR = length(vec2(aspect * 0.5, 0.5)) + 0.08;
    float waveR = uWave * maxR;
    // Delicate gravitational lens ripple riding the expanding match-cut front
    float crest = exp(-pow((r - waveR) / 0.075, 2.0)) * uDissolve;
    vec2 warpedAp = rotAp - dir * crest * 0.032;
    vec2 uv = 0.5 + (warpedAp / max(uZoom, 0.01) + uPointer * 0.016) / vidHalf;
    vec3 col = uReady > 0.5 ? sampleFilm(clamp(uv, 0.0, 1.0), dir, r) : ${VOID};

    // Lightweight 4-tap radial optical zoom blur along the dissolve front (ATMOS-style transition softness)
    float blurAmt = (crest * 0.016 + uDissolve * (1.0 - uDissolve) * 0.012) * smoothstep(0.05, 0.7, r);
    if (uReady > 0.5 && blurAmt > 0.0004) {
      vec3 acc = col * 0.4;
      acc += texture2D(tVideo, clamp(uv - dir * blurAmt * 0.5, 0.0, 1.0)).rgb * 0.25;
      acc += texture2D(tVideo, clamp(uv - dir * blurAmt, 0.0, 1.0)).rgb * 0.2;
      acc += texture2D(tVideo, clamp(uv + dir * blurAmt * 0.5, 0.0, 1.0)).rgb * 0.15;
      col = acc;
    }

    // Subtle edge vignette keeps cosmic chrome legible and melts edges into #030409
    col *= 1.0 - smoothstep(0.48, maxR * 1.12, r) * 0.2;

    // Organic Perlin/fBM center-out dissolve melting the video's spiral galaxy directly into the live 3D GalaxyBackground
    float n = fbm(ap * 4.2 - dir * uDissolve * 1.6 + vec2(uTime * 0.1, -uTime * 0.08));
    float front = (r + (n - 0.5) * 0.22) - (waveR - 0.08);
    float portal = uDissolve > 0.001 ? smoothstep(-0.18, 0.24, front) : 1.0;
    float globalOut = 1.0 - smoothstep(0.55, 1.0, uDissolve);
    float alpha = clamp(portal * globalOut * uOpacity, 0.0, 1.0);

    // Subtle translucent cyan-violet shimmer along the parting boundary (elegant, never blocks the spiral galaxy)
    float rim = exp(-pow(front / 0.048, 2.0)) * smoothstep(0.0, 0.12, uDissolve) * (1.0 - smoothstep(0.72, 1.0, uDissolve));
    vec3 rimCol = mix(vec3(0.404, 0.910, 0.976), vec3(0.655, 0.545, 0.980), 0.5 + 0.5 * sin(atan(ap.y, ap.x) * 2.0 + uTime * 2.0));

    // Fine cinema grain unifies the video texture with the live Three.js galaxy behind it
    // Stay transparent until Frame 0 is actually uploaded so a slow/stalled decoder never paints a black wall
    if (uReady < 0.5) {
      gl_FragColor = vec4(0.0);
      return;
    }
    col += dither * 1.6;
    float outAlpha = clamp(max(alpha, rim * 0.42 * uOpacity), 0.0, 1.0);
    vec3 premul = col * alpha + rimCol * rim * 0.48 * uOpacity;
    gl_FragColor = vec4(premul, outAlpha);
  } else {
    // --------------------------------------------------------- OUTRO: Gargantua Plunge -> Horizon -> Singularity Rebirth
    // New Omni 1.2 Flash Gargantua starts naturally small at exact center; keep gentle zoom + roll corner guard
    float openEase = smoothstep(0.0, 1.0, uOpen);
    float rollPad = cos(abs(uRoll)) + max(aspect, 1.0 / max(aspect, 0.1)) * sin(abs(uRoll));
    float diskScale = mix(0.8, rollPad, openEase) * max(uZoom, 0.01);
    // Subtle gravitational lensing pinch around the horizon rim
    float horR = uHorizon * minSide;
    float lensBand = exp(-pow((r - horR * 1.25) / max(horR * 0.45, 0.05), 2.0)) * openEase * (1.0 - uVeil);
    vec2 lensedAp = rotAp * (1.0 - lensBand * 0.055);
    vec2 uv = 0.5 + (lensedAp / diskScale) / vidHalf;
    float inBounds = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    vec3 film = (uReady > 0.5 && inBounds > 0.5) ? sampleFilm(uv, dir, r) : vec3(0.0);

    // Portal opening mask: lets the spaghettifying page stay visible around the growing black hole
    float maxR = length(vec2(aspect * 0.5, 0.5)) + 0.1;
    float portalR = mix(0.14, maxR * 1.35, pow(openEase, 1.25));
    float portal = 1.0 - smoothstep(portalR * 0.42, portalR, r);

    // True premultiplied compositing: luminous disk & streaks stay crisp without double-darkening,
    // while the event horizon and void veil lock solidly to #030409 to swallow every spaghettified strand
    float lum = dot(film, vec3(0.2126, 0.7152, 0.0722));
    float diskAlpha = smoothstep(0.02, 0.24, lum) * portal * openEase;
    float holeMask = (1.0 - smoothstep(horR * 0.88, horR * 1.03 + 0.002, r)) * smoothstep(0.02, 0.16, uOpen);

    // Crisp relativistic photon-ring sheen reinforcing the Gargantua cyan-to-amber edge
    float photon = exp(-pow((r - horR * 1.01) / max(horR * 0.048, 0.003), 2.0)) * smoothstep(0.08, 0.35, uOpen) * (1.0 - uVeil);
    vec3 doppler = mix(vec3(0.45, 0.88, 1.0), vec3(1.0, 0.68, 0.34), smoothstep(-0.35, 0.35, ap.x / max(horR, 0.05)));

    float darkMix = clamp(max(holeMask, uVeil), 0.0, 1.0);
    float alpha = clamp(max(diskAlpha, darkMix), 0.0, 1.0);
    vec3 premul = mix(film * portal * openEase, ${VOID}, darkMix);
    premul += doppler * photon * 0.42;

    // Singularity rebirth in pure #030409 darkness: matches big-bang.mp4 frame 0 pixel-for-pixel
    if (uSingularity > 0.001) {
      float s = uSingularity;
      // Collapsing gravitational pinch ring that condenses into the core
      float ringR = mix(0.24, 0.005, smoothstep(0.0, 0.72, s));
      float ring = exp(-pow((r - ringR) / 0.014, 2.0)) * smoothstep(0.0, 0.25, s) * (1.0 - smoothstep(0.55, 0.92, s));
      // Violet-white singularity matching the intro's opening star
      float core = exp(-r * r * mix(2200.0, 950.0, s));
      float innerHalo = exp(-r * 19.0) * 0.72;
      float outerHalo = exp(-r * 6.2) * 0.28;
      vec3 singCol = vec3(1.0, 0.96, 1.0) * core * 1.45
                   + vec3(0.66, 0.42, 1.0) * innerHalo
                   + vec3(0.43, 0.27, 0.86) * outerHalo
                   + vec3(0.58, 0.48, 1.0) * ring * 0.7;
      premul += singCol * smoothstep(0.0, 0.45, s);
      alpha = max(alpha, smoothstep(0.0, 0.25, s));
    }

    float outAlpha = clamp(alpha * uOpacity, 0.0, 1.0);
    gl_FragColor = vec4((premul + dither * alpha) * uOpacity, outAlpha);
  }
}
`

const starVertex = /* glsl */ `
uniform float uTime;
uniform float uSpeed;
uniform float uPx;
uniform float uAlpha;
attribute float aSeed;
attribute vec3 aTint;
varying vec3 vTint;
varying float vAlpha;
void main() {
  vec3 p = position;
  float depth = 24.0;
  p.z = mod(p.z + uTime * uSpeed * (0.65 + aSeed * 0.9), depth) - depth;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float zFade = smoothstep(-depth, -depth * 0.65, p.z) * (1.0 - smoothstep(-2.4, -0.4, p.z));
  gl_PointSize = clamp(uPx * (0.55 + aSeed * 1.1) * (8.0 / max(-mv.z, 0.5)), 1.0, 14.0);
  vTint = aTint;
  vAlpha = zFade * uAlpha * (0.65 + 0.35 * sin(uTime * (1.8 + aSeed * 3.0) + aSeed * 31.0));
}
`

const starFragment = /* glsl */ `
precision highp float;
varying vec3 vTint;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float r = length(p);
  if (r > 0.5) discard;
  float core = exp(-r * r * 54.0);
  float halo = exp(-r * r * 11.0) * 0.32;
  float a = (core + halo) * vAlpha;
  gl_FragColor = vec4(mix(vTint, vec3(1.0), core * 0.75) * a, a);
}
`

const streakVertex = /* glsl */ `
uniform float uTime;
uniform float uStretch;
uniform float uAlpha;
attribute float aEnd;
attribute float aSeed;
attribute vec3 aTint;
varying vec3 vTint;
varying float vAlpha;
void main() {
  // Radial polar infall: position.x = base angle, position.y = base radius, position.z = phase
  float u = fract(position.z + uTime * (0.42 + aSeed * 0.45));
  float r = (0.08 + position.y * 0.22) / (1.0 - u * 0.92);
  float tail = max(0.04, r - aEnd * (0.04 + r * 0.28 * uStretch));
  float rad = mix(r, tail, aEnd);
  float ang = position.x + u * u * (0.9 + aSeed * 0.7);
  vec3 pos = vec3(cos(ang) * rad, sin(ang) * rad, -1.6 + u * 0.6);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  vTint = aTint;
  vAlpha = uAlpha * smoothstep(0.0, 0.16, u) * (1.0 - smoothstep(0.84, 1.0, u)) * (1.0 - aEnd * 0.85);
}
`

const streakFragment = /* glsl */ `
precision highp float;
uniform vec2 uDrawRes;
uniform float uHorizon;
varying vec3 vTint;
varying float vAlpha;
void main() {
  // Clip streaks against the exact screen-space event horizon so no line ever crosses into the black core
  vec2 uv = gl_FragCoord.xy / max(uDrawRes, vec2(1.0));
  float aspect = uDrawRes.x / max(uDrawRes.y, 1.0);
  float r = length(vec2((uv.x - 0.5) * aspect, uv.y - 0.5));
  float horR = uHorizon * min(aspect, 1.0);
  float clearOfHole = smoothstep(horR * 1.04, horR * 1.32 + 0.02, r);
  float a = vAlpha * clearOfHole;
  if (a < 0.002) discard;
  gl_FragColor = vec4(vTint * a, a);
}
`

/**
 * Shared Three.js cinema stage for the Big Bang intro and Black Hole outro films.
 * Renders the 1080p MP4 as an sRGB VideoTexture with real-time Contrast Adaptive Sharpening,
 * debanding, black-floor calibration to #030409, optical lens effects, and a native-DPR 3D
 * starlight / infall-streak layer. All transition parameters live on `params` so an anime.js
 * timeline drives DOM and WebGL in exact lockstep.
 */
export function mountFilmStage(
  container: HTMLElement,
  src: string,
  kind: FilmKind,
  opts?: { reduce?: boolean; initial?: Partial<FilmParams>; video?: HTMLVideoElement | null; onFail?: () => void },
): FilmStage | null {
  const reduce = !!opts?.reduce
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  let renderer: THREE.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      premultipliedAlpha: true,
      powerPreference: "high-performance",
    })
  } catch {
    return null
  }
  renderer.setPixelRatio(dpr)
  renderer.setClearColor(0x000000, 0)
  renderer.domElement.className = "pointer-events-none absolute inset-0 h-full w-full"
  renderer.domElement.setAttribute("aria-hidden", "true")
  container.appendChild(renderer.domElement)

  const sharedVideo = opts?.video ?? null
  const video = sharedVideo ?? document.createElement("video")
  video.muted = true
  video.playsInline = true
  video.disableRemotePlayback = true
  // Keep video mounted inside the live DOM (1px, near-zero opacity) so Chromium/Safari never
  // throttle hardware decoding or stall VideoTexture's requestVideoFrameCallback
  video.setAttribute("aria-hidden", "true")
  video.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.001;pointer-events:none;z-index:-1;"
  const prevParent = video.parentNode
  if (!video.isConnected) container.appendChild(video)

  if (sharedVideo) {
    video.pause()
    video.playbackRate = 1
    try {
      video.currentTime = 0
    } catch {}
  } else {
    video.src = src
    video.preload = "auto"
    video.crossOrigin = "anonymous"
    video.load()
  }

  const videoTex = new THREE.VideoTexture(video)
  videoTex.colorSpace = THREE.SRGBColorSpace
  videoTex.minFilter = THREE.LinearFilter
  videoTex.magFilter = THREE.LinearFilter
  videoTex.generateMipmaps = false
  videoTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())

  const params: FilmParams = {
    opacity: 1,
    zoom: 1,
    roll: 0,
    chroma: 0,
    dissolve: 0,
    wave: 0,
    open: 0,
    horizon: 0.08,
    veil: 0,
    singularity: 0,
    particles: kind === "intro" ? 0.5 : 0,
    ...opts?.initial,
  }

  // Fullscreen film quad rendered in clip space
  const quadScene = new THREE.Scene()
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const quadGeo = new THREE.PlaneGeometry(2, 2)
  const quadUniforms = {
    tVideo: { value: videoTex },
    uRes: { value: new THREE.Vector2(1, 1) },
    uVidRes: { value: new THREE.Vector2(1920, 1080) },
    uPointer: { value: new THREE.Vector2(0, 0) },
    uTime: { value: 0 },
    uKind: { value: kind === "outro" ? 1 : 0 },
    uReady: { value: 0 },
    uOpacity: { value: params.opacity },
    uZoom: { value: params.zoom },
    uRoll: { value: params.roll },
    uChroma: { value: params.chroma },
    uDissolve: { value: params.dissolve },
    uWave: { value: params.wave },
    uOpen: { value: params.open },
    uHorizon: { value: params.horizon },
    uVeil: { value: params.veil },
    uSingularity: { value: params.singularity },
  }
  const quadMat = new THREE.ShaderMaterial({
    vertexShader: quadVertex,
    fragmentShader: quadFragment,
    uniforms: quadUniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    premultipliedAlpha: true,
  })
  quadScene.add(new THREE.Mesh(quadGeo, quadMat))

  // Native-DPR 3D overlay scene: crisp drifting stars for intro, spiraling infall streaks for outro
  const fxScene = new THREE.Scene()
  const fxCam = new THREE.PerspectiveCamera(58, 1, 0.1, 60)
  const mobile = window.matchMedia("(max-width: 767px), (pointer: coarse)").matches
  let fxGeo: THREE.BufferGeometry
  let fxMat: THREE.ShaderMaterial

  if (kind === "intro") {
    const count = mobile ? 220 : 460
    const pos = new Float32Array(count * 3)
    const seed = new Float32Array(count)
    const tint = new Float32Array(count * 3)
    const palette = [
      [0.95, 0.97, 1.0],
      [0.45, 0.91, 0.98],
      [0.72, 0.61, 1.0],
    ]
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 26
      pos[i * 3 + 1] = (Math.random() - 0.5) * 16
      pos[i * 3 + 2] = -Math.random() * 24
      seed[i] = Math.random()
      const c = palette[i % 5 === 0 ? 1 : i % 7 === 0 ? 2 : 0]
      tint.set(c, i * 3)
    }
    fxGeo = new THREE.BufferGeometry()
    fxGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3))
    fxGeo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1))
    fxGeo.setAttribute("aTint", new THREE.BufferAttribute(tint, 3))
    fxMat = new THREE.ShaderMaterial({
      vertexShader: starVertex,
      fragmentShader: starFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uSpeed: { value: 1.6 },
        uPx: { value: 2.8 * dpr },
        uAlpha: { value: 0 },
      },
    })
    const pts = new THREE.Points(fxGeo, fxMat)
    pts.frustumCulled = false
    fxScene.add(pts)
  } else {
    const count = mobile ? 220 : 460
    const pos = new Float32Array(count * 6)
    const end = new Float32Array(count * 2)
    const seed = new Float32Array(count * 2)
    const tint = new Float32Array(count * 6)
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2
      const rad = Math.random()
      const phase = Math.random()
      const s = Math.random()
      // Match the Gargantua Doppler disk: cyan-white on the left, warm amber-white on the right
      const warm = Math.cos(ang) > 0
      const c = warm ? [1.0, 0.78, 0.52] : [0.64, 0.93, 1.0]
      pos.set([ang, rad, phase, ang, rad, phase], i * 6)
      end.set([0, 1], i * 2)
      seed.set([s, s], i * 2)
      tint.set([...c, ...c], i * 6)
    }
    fxGeo = new THREE.BufferGeometry()
    fxGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3))
    fxGeo.setAttribute("aEnd", new THREE.BufferAttribute(end, 1))
    fxGeo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1))
    fxGeo.setAttribute("aTint", new THREE.BufferAttribute(tint, 3))
    fxMat = new THREE.ShaderMaterial({
      vertexShader: streakVertex,
      fragmentShader: streakFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uStretch: { value: 1 },
        uDrawRes: { value: new THREE.Vector2(1, 1) },
        uHorizon: { value: 0.1 },
        uAlpha: { value: 0 },
      },
    })
    const lines = new THREE.LineSegments(fxGeo, fxMat)
    lines.frustumCulled = false
    fxScene.add(lines)
  }

  const pointer = { x: 0, y: 0, tx: 0, ty: 0 }
  const onPointer = (e: PointerEvent) => {
    pointer.tx = (e.clientX / Math.max(window.innerWidth, 1) - 0.5) * 2
    pointer.ty = -(e.clientY / Math.max(window.innerHeight, 1) - 0.5) * 2
  }

  let disposed = false
  let failed = false
  const failStage = () => {
    if (failed || disposed) return
    failed = true
    opts?.onFail?.()
  }

  const tryPlay = () => {
    if (reduce || disposed || failed || video.ended) return
    if (video.paused) video.play().catch(() => {})
  }

  let uploadedFirst = false
  const onMeta = () => {
    if (video.videoWidth && video.videoHeight) {
      quadUniforms.uVidRes.value.set(video.videoWidth, video.videoHeight)
    }
  }
  const onData = () => {
    onMeta()
    if (video.readyState >= 2 && video.videoWidth > 0) {
      quadUniforms.uReady.value = 1
      videoTex.needsUpdate = true
      uploadedFirst = true
      tryPlay()
    }
  }
  const onErr = () => failStage()
  const onContextLost = (e: Event) => {
    e.preventDefault()
    failStage()
  }
  video.addEventListener("loadedmetadata", onMeta)
  video.addEventListener("loadeddata", onData)
  video.addEventListener("canplay", onData)
  video.addEventListener("playing", onData)
  video.addEventListener("error", onErr)
  renderer.domElement.addEventListener("webglcontextlost", onContextLost)
  if (video.readyState >= 2 && video.videoWidth > 0) {
    onData()
  }

  const decodeGuard =
    kind === "intro" && !reduce
      ? window.setTimeout(() => {
          if (!disposed && (video.readyState < 2 || video.videoWidth === 0 || (video.paused && video.currentTime === 0))) {
            failStage()
          }
        }, 1800)
      : 0

  const resize = () => {
    const w = Math.max(1, container.clientWidth)
    const h = Math.max(1, container.clientHeight)
    renderer.setSize(w, h, false)
    quadUniforms.uRes.value.set(w, h)
    if (fxMat.uniforms.uDrawRes) fxMat.uniforms.uDrawRes.value.set(w * dpr, h * dpr)
    fxCam.aspect = w / h
    fxCam.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()

  let elapsed = 0
  let last = performance.now()
  let hidden = document.hidden

  const drawFrame = (now: number) => {
    if (disposed || hidden) return
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
    last = now
    if (!reduce) {
      elapsed += dt
      pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 4)
      pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 4)
    }

    if (video.readyState >= 2 && video.videoWidth > 0) {
      if (quadUniforms.uVidRes.value.x !== video.videoWidth || quadUniforms.uVidRes.value.y !== video.videoHeight) {
        quadUniforms.uVidRes.value.set(video.videoWidth, video.videoHeight)
      }
      quadUniforms.uReady.value = 1
      // Explicitly refresh VideoTexture while playing (or on first frame) so a missed rVFC never freezes black
      if (!video.paused || !uploadedFirst) {
        videoTex.needsUpdate = true
        uploadedFirst = true
      }
    }
    quadUniforms.uTime.value = elapsed
    quadUniforms.uPointer.value.set(pointer.x, pointer.y)
    quadUniforms.uOpacity.value = params.opacity
    quadUniforms.uZoom.value = params.zoom
    quadUniforms.uRoll.value = params.roll
    quadUniforms.uChroma.value = params.chroma
    quadUniforms.uDissolve.value = params.dissolve
    quadUniforms.uWave.value = params.wave
    quadUniforms.uOpen.value = params.open
    quadUniforms.uHorizon.value = params.horizon
    quadUniforms.uVeil.value = params.veil
    quadUniforms.uSingularity.value = params.singularity

    renderer.autoClear = true
    renderer.render(quadScene, quadCam)

    if (!reduce && params.particles > 0.005) {
      renderer.autoClear = false
      fxMat.uniforms.uTime.value = elapsed
      if (kind === "intro") {
        fxMat.uniforms.uSpeed.value = 1.4 + params.dissolve * 9.0
        fxMat.uniforms.uAlpha.value = params.particles * params.opacity * (1 - params.dissolve * 0.85)
      } else {
        fxMat.uniforms.uStretch.value = 0.6 + params.open * 2.2
        fxMat.uniforms.uHorizon.value = params.horizon
        fxMat.uniforms.uAlpha.value = params.particles * params.opacity * (1 - params.veil)
      }
      renderer.render(fxScene, fxCam)
    }
  }

  const onVisibility = () => {
    hidden = document.hidden
    if (!hidden) {
      last = performance.now()
      tryPlay()
    }
  }

  if (!reduce) {
    window.addEventListener("pointermove", onPointer, { passive: true })
    document.addEventListener("visibilitychange", onVisibility)
    tryPlay()
    renderer.setAnimationLoop(drawFrame)
  } else {
    drawFrame(performance.now())
  }

  return {
    params,
    video,
    dispose: () => {
      disposed = true
      window.clearTimeout(decodeGuard)
      renderer.setAnimationLoop(null)
      observer.disconnect()
      window.removeEventListener("pointermove", onPointer)
      document.removeEventListener("visibilitychange", onVisibility)
      video.removeEventListener("loadedmetadata", onMeta)
      video.removeEventListener("loadeddata", onData)
      video.removeEventListener("canplay", onData)
      video.removeEventListener("playing", onData)
      video.removeEventListener("error", onErr)
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost)
      video.pause()
      video.playbackRate = 1
      if (sharedVideo) {
        if (!prevParent && video.parentNode === container) video.remove()
        try {
          video.currentTime = 0
        } catch {}
      } else {
        video.remove()
        video.removeAttribute("src")
        video.load()
      }
      videoTex.dispose()
      quadGeo.dispose()
      quadMat.dispose()
      fxGeo.dispose()
      fxMat.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
