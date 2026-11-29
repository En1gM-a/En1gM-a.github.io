import * as THREE from "three"
import type { Palette } from "./voyage"

/**
 * Next-gen planetary renderer:
 * - High-res mipmapped equirectangular surface & cloud maps (2048x1024 desktop)
 * - Live procedural 3D micro-detail normal relief so close-ups stay razor-sharp
 * - Volumetric Rayleigh/Mie BackSide atmosphere shell + warm sunset terminator
 * - Analytical ray-plane ring shadow on the planet & ray-sphere planet shadow on rings
 * - Drifting dual-layer clouds with projected cloud shadows, night-side city grids, polar auroras,
 *   convective molten magma rifts, and anticyclonic storm lightning on gas giants
 * - Procedural cratered 3D moons with planet-shine bounce lighting
 */

export type PlanetKind = 0 | 1 | 2 // 0 = gas giant, 1 = living world, 2 = molten world

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)

export function planetKind(p: Palette): PlanetKind {
  const [br, bg] = hex(p.b)
  if (bg > br * 2.5) return 1
  if (br > 0.6 && bg < 0.35) return 2
  return 0
}

const sharedVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  varying vec3 vViewPos;
  void main() {
    vUv = uv;
    vLocalPos = position;
    vNormalV = normalize(normalMatrix * normal);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vec4 mv = viewMatrix * wp;
    vViewPos = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`

const bakeVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

const noiseGlsl = /* glsl */ `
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
  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.12 + vec3(1.7, 9.2, 3.1);
      a *= 0.5;
    }
    return v / 0.9375;
  }
  float ridge(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      float n = 1.0 - abs(noise(p) * 2.0 - 1.0);
      v += a * n * n;
      p = p * 2.15 + vec3(4.1, 1.3, 7.7);
      a *= 0.5;
    }
    return v / 0.9375;
  }
  vec3 twist(vec3 v, vec3 k, float a) {
    float c = cos(a);
    float s = sin(a);
    return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
  }
`

// Dedicated lightweight per-kind bake shaders so Direct3D11 FXC compiles each in <40ms instead of one mega-shader
const bakeHeader = /* glsl */ `
  precision highp float;
  uniform vec3 uA;
  uniform vec3 uB;
  uniform vec3 uC;
  uniform float uSeed;
  uniform float uBands;
  varying vec2 vUv;
  ${noiseGlsl}
  vec3 sphereDir(vec2 uv) {
    float phi = uv.x * 6.2831853;
    float theta = (1.0 - uv.y) * 3.1415927;
    return vec3(-cos(phi) * sin(theta), cos(theta), sin(phi) * sin(theta));
  }
`

const bakeGasFrag = /* glsl */ `
  ${bakeHeader}
  void main() {
    vec3 p = sphereDir(vUv);
    vec3 c0 = normalize(vec3(sin(uSeed * 1.7), (fract(uSeed * 0.37) - 0.5) * 0.65, cos(uSeed * 1.7)));
    float dStorm = distance(p, c0);
    float storm = 1.0 - smoothstep(0.0, 0.32, dStorm);
    float eyeWall = exp(-pow((dStorm - 0.14) / 0.055, 2.0));
    vec3 q = twist(p, c0, storm * storm * 5.6);
    float w = fbm(q * 2.4 + uSeed);
    float w2 = fbm(q * 6.0 + w * 2.4 + uSeed);
    float lat = q.y + (w - 0.5) * 0.22 + (w2 - 0.5) * 0.08;
    float band = sin(lat * uBands * 1.35) * 0.5 + 0.5;
    float fine = sin(lat * uBands * 4.5 + w * 5.2) * 0.5 + 0.5;
    float streak = fbm(vec3(q.x * 1.5, q.y * 12.5, q.z * 1.5) * 2.5 + w2 * 1.8 + uSeed);
    float h = band * 0.50 + fine * 0.22 + streak * 0.28;
    vec3 col = mix(uA, uB, smoothstep(0.16, 0.84, h));
    col = mix(col, uC, smoothstep(0.56, 0.94, fine * 0.45 + streak * 0.72) * 0.80);
    col = mix(col, mix(uC * 1.18, uB, 0.28), (storm * 0.62 + eyeWall * 0.65) * smoothstep(0.30, 0.72, w2));
    col *= 0.86 + 0.28 * noise((p + uSeed) * 20.0);
    gl_FragColor = vec4(col, clamp(h + eyeWall * 0.18, 0.0, 1.0));
  }
`

const bakeLivingFrag = /* glsl */ `
  ${bakeHeader}
  void main() {
    vec3 p = sphereDir(vUv);
    vec3 s = p + uSeed;
    float warp = fbm(s * 3.0);
    float cont = fbm(s * 1.65 + warp * 0.85);
    float mount = ridge(s * 5.2 + warp * 0.55);
    float h = cont + (mount - 0.38) * 0.22 * smoothstep(0.49, 0.62, cont);
    float land = smoothstep(0.502, 0.514, h);
    float shelf = smoothstep(0.43, 0.505, h) * (1.0 - land);
    vec3 ocean = mix(uA * 0.85, uB * 0.95, smoothstep(0.24, 0.48, h));
    ocean = mix(ocean, uC * 0.88, shelf * 0.58);
    vec3 ground = mix(uB * 0.72, uC * 0.88, smoothstep(0.51, 0.70, h));
    ground = mix(ground, mix(uA * 1.5 + 0.05, vec3(0.86, 0.92, 0.96), smoothstep(0.65, 0.90, mount)), smoothstep(0.50, 0.84, mount) * 0.55);
    vec3 col = mix(ocean, ground, land);
    float ice = smoothstep(0.77, 0.90, abs(p.y) + (warp - 0.5) * 0.14);
    col = mix(col, vec3(0.92, 0.96, 1.0), ice);
    gl_FragColor = vec4(col, max(h, 0.5));
  }
`

const bakeMoltenFrag = /* glsl */ `
  ${bakeHeader}
  void main() {
    vec3 p = sphereDir(vUv);
    vec3 s = p + uSeed;
    float crust = fbm(s * 2.5);
    float rift1 = ridge(s * 3.4 + crust * 1.25);
    float rift2 = ridge(s * 7.6 - crust * 0.9);
    float magma = clamp(smoothstep(0.58, 0.85, rift1) + smoothstep(0.70, 0.91, rift2) * 0.45, 0.0, 1.0);
    vec3 basalt = mix(uA * 0.70, uB * 0.38, crust * 0.75 + noise(s * 16.0) * 0.25);
    vec3 lava = mix(uB * 1.35, uC * 1.35, smoothstep(0.22, 0.84, magma));
    lava = mix(lava, vec3(1.0, 0.96, 0.82), smoothstep(0.76, 1.0, magma));
    vec3 col = mix(basalt, lava, magma);
    gl_FragColor = vec4(col, clamp(crust * 0.6 + (1.0 - magma) * 0.35, 0.0, 1.0));
  }
`

const bakeCloudFrag = /* glsl */ `
  ${bakeHeader}
  void main() {
    vec3 p = sphereDir(vUv);
    vec3 sw = vec3(p.x, p.y * 2.1, p.z);
    float w1 = fbm(p * 2.6 + uSeed);
    float c1 = fbm(sw * 2.6 + uSeed * 3.0 + vec3(w1 * 1.8, -w1 * 0.7, w1 * 1.5));
    float wisps = ridge(sw * 5.0 + uSeed * 1.7 + w1 * 1.2);
    float latFade = 0.62 + 0.38 * (1.0 - smoothstep(0.32, 0.94, abs(p.y)));
    float primary = smoothstep(0.47, 0.75, c1) * latFade;
    float cirrus = smoothstep(0.55, 0.83, wisps * 0.72 + c1 * 0.35) * latFade * 0.7;
    gl_FragColor = vec4(primary, cirrus, 0.0, 1.0);
  }
`

const surfaceFragment = /* glsl */ `
  precision highp float;
  uniform sampler2D uMap;
  uniform sampler2D uCloudMap;
  uniform float uReady;
  uniform float uCloudReady;
  uniform vec3 uA;
  uniform vec3 uB;
  uniform vec3 uAtmo;
  uniform vec3 uLight;
  uniform vec3 uLightW;
  uniform vec3 uCenter;
  uniform float uRadius;
  uniform float uTime;
  uniform float uFlow;
  uniform float uBands;
  uniform float uSpark;
  uniform float uBoost;
  uniform float uOpacity;
  uniform float uHasRing;
  uniform vec3 uRingNormal;
  uniform float uRingInner;
  uniform float uRingOuter;
  uniform float uRingDashed;
  uniform int uKind;
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  varying vec3 vViewPos;

  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash3(i), hash3(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hash3(i + vec3(0.0, 1.0, 0.0)), hash3(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0.0, 0.0, 1.0)), hash3(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hash3(i + vec3(0.0, 1.0, 1.0)), hash3(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
      f.z
    );
  }

  vec3 bumpNormal(vec3 n, float h, float k) {
    vec3 dpx = dFdx(vViewPos);
    vec3 dpy = dFdy(vViewPos);
    vec3 r1 = cross(dpy, n);
    vec3 r2 = cross(n, dpx);
    float det = dot(dpx, r1);
    if (abs(det) < 1e-6) return n;
    vec2 dh = clamp(vec2(dFdx(h), dFdy(h)), vec2(-0.25), vec2(0.25)) * k;
    return normalize(abs(det) * n - sign(det) * (dh.x * r1 + dh.y * r2));
  }

  // Analytical ray-plane intersection: casts a crisp banded ring eclipse shadow across the planet's lit side
  float ringShadow() {
    if (uHasRing < 0.5) return 1.0;
    float denom = dot(uLightW, uRingNormal);
    if (abs(denom) < 1e-4) return 1.0;
    float t = dot(uCenter - vWorldPos, uRingNormal) / denom;
    if (t <= 0.0) return 1.0;
    vec3 hit = vWorldPos + uLightW * t - uCenter;
    float dist = length(hit);
    if (dist < uRingInner || dist > uRingOuter) return 1.0;
    float r = (dist - uRingInner) / max(uRingOuter - uRingInner, 0.001);
    float edge = smoothstep(0.0, 0.07, r) * (1.0 - smoothstep(0.88, 1.0, r));
    if (uRingDashed > 0.5) {
      return 1.0 - edge * 0.25;
    }
    // Cassini division lets sunlight slice right through the ring gap!
    float cassini = 1.0 - exp(-pow((r - 0.58) / 0.042, 2.0)) * 0.92;
    float bands = (0.55 + 0.45 * sin(r * 52.0) * sin(r * 15.0 + 1.1)) * cassini;
    return 1.0 - clamp(bands * edge * 0.68, 0.0, 0.72);
  }

  void main() {
    if (uOpacity < 0.003) discard;
    vec2 uv = vUv;
    uv.x += uTime * uFlow * sin((uv.y - 0.5) * uBands * 2.2);
    vec4 tex = uReady > 0.5 ? texture2D(uMap, uv) : vec4(mix(uA, uB, 0.5 + 0.5 * sin((uv.y - 0.5) * uBands * 3.0)), 0.5);

    // Fast single-octave 3D micro-detail layered over the 2K baked map so close-ups stay crisp without heavy shader compile
    vec3 sp = normalize(vLocalPos);
    float micro = noise3(sp * 42.0 + vec3(uTime * uFlow * 8.0, 0.0, 0.0));
    float h = tex.a + (micro - 0.5) * (uKind == 1 ? 0.045 : uKind == 2 ? 0.06 : 0.028);

    vec3 n = normalize(vNormalV);
    vec3 N = bumpNormal(n, h, uKind == 1 ? 0.36 : uKind == 2 ? 0.28 : 0.14);
    vec3 V = normalize(-vViewPos);
    float ndl = dot(N, uLight);
    float ndlSmooth = dot(n, uLight);
    float day = smoothstep(-0.14, 0.68, ndl);
    float night = 1.0 - smoothstep(-0.14, 0.12, ndlSmooth);

    // Ring eclipse shadow + drifting cloud shadow on living worlds
    float shadow = ringShadow();
    if (uKind == 1 && uCloudReady > 0.5) {
      vec2 cuv = vec2(vUv.x + uTime * 0.0042 - 0.006, vUv.y + 0.003);
      float cShad = texture2D(uCloudMap, cuv).r;
      shadow *= 1.0 - cShad * 0.38 * day;
    }

    vec3 albedo = tex.rgb * (0.95 + micro * 0.12);
    vec3 col = albedo * (0.032 + day * shadow * 1.18);

    if (uKind == 1) {
      float ocean = 1.0 - smoothstep(0.5, 0.506, tex.a);
      vec3 H = normalize(uLight + V);
      float spec = pow(max(dot(N, H), 0.0), 76.0) * ocean * day * shadow;
      col += vec3(1.0, 0.96, 0.88) * spec * 1.15;
      // Clustered night-side metropolitan networks along habitable coastal belts
      vec2 grid = floor(vUv * vec2(1100.0, 550.0));
      float city = step(0.978, hash2(grid)) * (1.0 - ocean) * (1.0 - smoothstep(0.58, 0.67, tex.a));
      col += vec3(1.0, 0.80, 0.44) * city * night * 1.65;
      // Shimmering polar auroras along magnetic latitudes on the night side (analytic waves = instant compile!)
      float aurBand = exp(-pow((abs(sp.y) - 0.80) / 0.06, 2.0));
      float aurWave = 0.5 + 0.5 * sin(sp.x * 16.0 + sp.z * 11.0 + uTime * 0.8) * cos(sp.z * 14.0 - uTime * 0.55);
      vec3 aurCol = mix(vec3(0.22, 0.96, 0.72), vec3(0.58, 0.42, 1.0), smoothstep(0.76, 0.88, abs(sp.y)));
      col += aurCol * aurBand * smoothstep(0.32, 0.88, aurWave) * (0.25 + 0.75 * night) * 0.58;
    } else if (uKind == 2) {
      // Convective pulsing incandescent magma veins (brightest on the dark hemisphere!)
      float magma = smoothstep(0.52, 0.96, max(tex.r, max(tex.g, tex.b)));
      float pulse = 0.82 + 0.24 * sin(uTime * 1.6 + sp.x * 14.0 + sp.y * 9.0) * cos(uTime * 0.9 - sp.z * 11.0);
      col += tex.rgb * magma * (0.68 + 0.52 * night) * pulse * 1.25;
      // Basalt crust specular glint
      vec3 H = normalize(uLight + V);
      col += vec3(1.0, 0.72, 0.52) * pow(max(dot(N, H), 0.0), 28.0) * (1.0 - magma) * day * 0.22;
    } else if (uSpark > 0.0) {
      // Multi-cell electrical storm lightning flashes on night-side gas bands
      vec2 cell = floor(uv * vec2(170.0, 85.0));
      float tStep = floor(uTime * 7.0);
      float flash = step(0.9988, hash2(cell + tStep)) + step(0.9992, hash2(cell * 0.5 + tStep + 13.7)) * 0.7;
      col += vec3(0.92, 0.95, 1.0) * flash * night * uSpark * 2.4;
    }

    // Warm sunset / Rayleigh terminator scattering band where day meets night
    float term = smoothstep(-0.22, 0.02, ndlSmooth) * (1.0 - smoothstep(0.02, 0.34, ndlSmooth));
    vec3 sunset = mix(uAtmo, vec3(1.0, 0.56, 0.28), uKind == 1 ? 0.55 : 0.22);
    col += sunset * term * shadow * 0.26;

    // Inner atmospheric Fresnel limb glow + anime.js orbital lock-on energy pulse
    float fresnel = pow(1.0 - max(dot(n, V), 0.0), 2.8);
    float sunLimb = 0.16 + 0.95 * smoothstep(-0.25, 0.65, ndlSmooth);
    col += uAtmo * fresnel * sunLimb * (0.85 + uBoost * 0.75);

    gl_FragColor = vec4(col, uOpacity);
  }
`

const cloudFragment = /* glsl */ `
  precision highp float;
  uniform sampler2D uMap;
  uniform float uReady;
  uniform vec3 uLight;
  uniform vec3 uAtmo;
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec3 vNormalV;
  varying vec3 vViewPos;
  void main() {
    if (uOpacity < 0.003 || uReady < 0.5) discard;
    vec2 uv1 = vec2(vUv.x + uTime * 0.0042, vUv.y);
    vec2 uv2 = vec2(vUv.x + uTime * 0.0072 + 0.17, vUv.y);
    vec2 sample1 = texture2D(uMap, uv1).rg;
    float cirrus = texture2D(uMap, uv2).g;
    float density = clamp(sample1.r + cirrus * 0.45, 0.0, 1.0);
    if (density < 0.01) discard;
    vec3 n = normalize(vNormalV);
    float ndl = dot(n, uLight);
    float day = smoothstep(-0.14, 0.58, ndl);
    float term = smoothstep(-0.20, 0.02, ndl) * (1.0 - smoothstep(0.02, 0.30, ndl));
    float edge = 1.0 - max(dot(n, normalize(-vViewPos)), 0.0);
    vec3 cCol = vec3(0.05 + day * 1.08) + mix(uAtmo, vec3(1.0, 0.65, 0.38), 0.45) * term * 0.45;
    float a = density * 0.82 * (0.22 + 0.78 * day) * (1.0 - edge * edge * 0.52) * uOpacity;
    gl_FragColor = vec4(cCol, a);
  }
`

// True 3D Volumetric BackSide Fresnel Rayleigh/Mie Atmospheric Scattering Shell
const atmoVertex = /* glsl */ `
  varying vec3 vNormalV;
  varying vec3 vViewPos;
  void main() {
    vNormalV = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`

const atmoFragment = /* glsl */ `
  precision highp float;
  uniform vec3 uAtmo;
  uniform vec3 uLight;
  uniform float uBoost;
  uniform float uOpacity;
  varying vec3 vNormalV;
  varying vec3 vViewPos;
  void main() {
    if (uOpacity < 0.003) discard;
    // BackSide normals face inward; flip so radial grazing approaches 0 cleanly at the outer rim
    vec3 n = normalize(-vNormalV);
    vec3 V = normalize(-vViewPos);
    float ndv = clamp(dot(n, V), 0.0, 1.0);
    // Bright luminous limb right off the surface tapering smoothly to 0 at the outer shell edge
    float shell = pow(ndv, 3.2) * smoothstep(0.0, 0.24, ndv);
    float ndl = dot(n, uLight);
    float lit = 0.14 + 0.92 * smoothstep(-0.35, 0.55, ndl);
    // Subtle forward Mie scatter brightening on the sunlit crescent
    float mie = pow(max(dot(-V, uLight), 0.0), 4.0) * 0.35;
    vec3 col = mix(uAtmo, vec3(1.0), pow(ndv, 5.0) * 0.28) * (lit + mie) * (1.35 + uBoost * 0.9);
    float alpha = clamp(shell * (lit + mie) * (0.95 + uBoost * 0.45) * uOpacity, 0.0, 1.0);
    gl_FragColor = vec4(col * alpha, alpha);
  }
`

// Next-gen planetary ring: analytical ray-sphere planet eclipse shadow + Cassini gap + WIP holographic scaffold
const ringVertex = /* glsl */ `
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;
  void main() {
    vLocalPos = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`

const ringFragment = /* glsl */ `
  precision highp float;
  uniform vec3 uColor;
  uniform vec3 uAtmo;
  uniform vec3 uCenter;
  uniform vec3 uLightW;
  uniform float uPlanetR;
  uniform float uInner;
  uniform float uOuter;
  uniform float uDashed;
  uniform float uTime;
  uniform float uBoost;
  uniform float uOpacity;
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;

  void main() {
    if (uOpacity < 0.003) discard;
    float dist = length(vLocalPos.xy);
    float r = (dist - uInner) / max(uOuter - uInner, 0.001);
    if (r < 0.0 || r > 1.0) discard;
    float ang = atan(vLocalPos.y, vLocalPos.x);

    // Analytical ray-sphere planet eclipse shadow across the back of the rings!
    vec3 oc = vWorldPos - uCenter;
    float proj = dot(oc, uLightW);
    float shadow = 1.0;
    if (proj < 0.0) {
      float perp = length(oc - uLightW * proj);
      shadow = smoothstep(uPlanetR * 0.95, uPlanetR * 1.08, perp);
    }
    float sunFactor = 0.09 + 0.91 * shadow;

    if (uDashed > 0.5) {
      // Holographic orbital construction scaffold for WIP world (rotating segmented telemetry arcs + beacons)
      float rotA = ang + uTime * 0.22;
      float rotB = ang - uTime * 0.35;
      float track1 = exp(-pow((r - 0.22) / 0.06, 2.0));
      float track2 = exp(-pow((r - 0.78) / 0.055, 2.0));
      float seg1 = smoothstep(0.32, 0.42, fract(rotA * 2.546));
      float seg2 = smoothstep(0.52, 0.62, fract(rotB * 5.093));
      float ticks = smoothstep(0.75, 0.85, fract(rotA * 15.28)) * smoothstep(0.28, 0.38, r) * (1.0 - smoothstep(0.62, 0.72, r));
      float scan = exp(-pow(sin((ang - uTime * 1.2) * 0.5), 2.0) * 28.0);
      float scaffold = clamp(track1 * seg1 + track2 * seg2 * 0.85 + ticks * 0.65, 0.0, 1.0);
      vec3 col = mix(uColor, uAtmo, 0.35 + scan * 0.5) * (0.9 + scan * 1.1 + uBoost * 0.6);
      float a = scaffold * (0.58 + scan * 0.35) * (0.45 + 0.55 * sunFactor) * uOpacity;
      gl_FragColor = vec4(col, a);
      return;
    }

    // Multi-harmonic icy planetary rings with Cassini & Encke gaps + fine azimuthal dust glitter
    float fine = 0.52 + 0.48 * sin(r * 68.0) * cos(r * 21.0 + 0.8);
    float broad = 0.65 + 0.35 * sin(r * 14.0 - 0.6);
    float cassini = 1.0 - exp(-pow((r - 0.58) / 0.036, 2.0)) * 0.94;
    float encke = 1.0 - exp(-pow((r - 0.84) / 0.015, 2.0)) * 0.72;
    float edge = smoothstep(0.0, 0.08, r) * (1.0 - smoothstep(0.86, 1.0, r));
    float sparkle = 0.88 + 0.12 * sin(ang * 36.0 + r * 95.0 - uTime * 0.8);

    float density = fine * broad * cassini * encke * edge;
    vec3 ringTint = mix(uColor * 0.78, mix(uColor, uAtmo, 0.32) * 1.25, smoothstep(0.25, 0.85, fine * broad));
    vec3 col = ringTint * sparkle * sunFactor * (1.0 + uBoost * 0.45);
    float alpha = clamp(density * 0.74 * (0.28 + 0.72 * shadow) * uOpacity, 0.0, 0.92);
    gl_FragColor = vec4(col, alpha);
  }
`

// Lightweight cratered 3D Moon shader (fast compile, artifact-free lighting + planet bounce!)
const moonFragment = /* glsl */ `
  precision highp float;
  uniform vec3 uColor;
  uniform vec3 uBounce;
  uniform vec3 uLight;
  uniform float uSeed;
  uniform float uOpacity;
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

  void main() {
    if (uOpacity < 0.003) discard;
    vec3 p = normalize(vLocalPos) + uSeed;
    float n1 = noise(p * 3.6);
    float n2 = noise(p * 8.4 + vec3(2.3, 5.1, 1.7));
    float n3 = noise(p * 18.0 + vec3(6.1, 1.9, 4.3));
    float crater = 1.0 - abs(n2 * 2.0 - 1.0);
    float relief = n1 * 0.55 + crater * crater * 0.3 + n3 * 0.15;

    // Smooth analytic shading (no screen-space dFdx spikes on small moon spheres!)
    vec3 n = normalize(vNormalV);
    float ndl = dot(n, uLight);
    float day = smoothstep(-0.14, 0.68, ndl + (relief - 0.5) * 0.24);
    float bounce = smoothstep(-0.25, 0.85, dot(n, -uLight)) * 0.22;
    vec3 base = uColor * mix(0.52, 1.18, smoothstep(0.24, 0.78, relief));
    vec3 col = base * (0.04 + day * 1.18) + uBounce * bounce;
    gl_FragColor = vec4(col, uOpacity);
  }
`

export type PlanetLook = {
  kind: PlanetKind
  surface: THREE.ShaderMaterial
  clouds: THREE.ShaderMaterial | null
  atmo: THREE.ShaderMaterial
  ring: THREE.ShaderMaterial | null
  moon: THREE.ShaderMaterial
  setTime: (t: number) => void
  setOpacity: (opacity: number) => void
  setBoost: (boost: number) => void
  dispose: () => void
}

export function createPlanetLook(
  pal: Palette,
  index: number,
  lightV: THREE.Vector3,
  lightW: THREE.Vector3,
  center: THREE.Vector3,
  radius: number,
  ringInfo?: { normal: THREE.Vector3; inner: number; outer: number },
): PlanetLook {
  const kind = planetKind(pal)
  const bands = 6 + (index % 3) * 4
  const atmoColor = new THREE.Color(pal.atmo)

  const surface = new THREE.ShaderMaterial({
    vertexShader: sharedVertex,
    fragmentShader: surfaceFragment,
    transparent: true,
    uniforms: {
      uMap: { value: null },
      uCloudMap: { value: null },
      uReady: { value: 0 },
      uCloudReady: { value: 0 },
      uA: { value: new THREE.Color(pal.a) },
      uB: { value: new THREE.Color(pal.b) },
      uAtmo: { value: atmoColor.clone() },
      uLight: { value: lightV },
      uLightW: { value: lightW },
      uCenter: { value: center.clone() },
      uRadius: { value: radius },
      uTime: { value: 0 },
      uFlow: { value: kind === 0 ? 0.0038 : 0 },
      uBands: { value: bands },
      uSpark: { value: kind === 0 && hex(pal.c)[2] < 0.2 ? 1 : 0 },
      uBoost: { value: 0 },
      uOpacity: { value: 1 },
      uHasRing: { value: ringInfo ? 1 : 0 },
      uRingNormal: { value: ringInfo ? ringInfo.normal.clone() : new THREE.Vector3(0, 1, 0) },
      uRingInner: { value: ringInfo?.inner ?? 0 },
      uRingOuter: { value: ringInfo?.outer ?? 1 },
      uRingDashed: { value: pal.wip ? 1 : 0 },
      uKind: { value: kind },
    },
  })

  const clouds =
    kind === 1
      ? new THREE.ShaderMaterial({
          vertexShader: sharedVertex,
          fragmentShader: cloudFragment,
          transparent: true,
          depthWrite: false,
          uniforms: {
            uMap: { value: null },
            uReady: { value: 0 },
            uLight: { value: lightV },
            uAtmo: { value: atmoColor.clone() },
            uTime: { value: 0 },
            uOpacity: { value: 1 },
          },
        })
      : null

  const atmo = new THREE.ShaderMaterial({
    vertexShader: atmoVertex,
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
      uAtmo: { value: atmoColor.clone() },
      uLight: { value: lightV },
      uBoost: { value: 0 },
      uOpacity: { value: 1 },
    },
  })

  const ring = ringInfo
    ? new THREE.ShaderMaterial({
        vertexShader: ringVertex,
        fragmentShader: ringFragment,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uColor: { value: new THREE.Color(pal.wip ? "#fbbf24" : pal.ring!) },
          uAtmo: { value: atmoColor.clone() },
          uCenter: { value: center.clone() },
          uLightW: { value: lightW },
          uPlanetR: { value: radius },
          uInner: { value: ringInfo.inner },
          uOuter: { value: ringInfo.outer },
          uDashed: { value: pal.wip ? 1 : 0 },
          uTime: { value: 0 },
          uBoost: { value: 0 },
          uOpacity: { value: 1 },
        },
      })
    : null

  const moonBase = kind === 2 ? new THREE.Color("#7c6f70") : new THREE.Color("#b8c2d8").lerp(atmoColor, 0.18)
  const moon = new THREE.ShaderMaterial({
    vertexShader: sharedVertex,
    fragmentShader: moonFragment,
    transparent: true,
    uniforms: {
      uColor: { value: moonBase },
      uBounce: { value: atmoColor.clone() },
      uLight: { value: lightV },
      uSeed: { value: index * 9.17 + 2.4 },
      uOpacity: { value: 1 },
    },
  })

  return {
    kind,
    surface,
    clouds,
    atmo,
    ring,
    moon,
    setTime: (t) => {
      surface.uniforms.uTime.value = t
      if (clouds) clouds.uniforms.uTime.value = t
      if (ring) ring.uniforms.uTime.value = t
    },
    setOpacity: (opacity) => {
      surface.uniforms.uOpacity.value = opacity
      if (clouds) clouds.uniforms.uOpacity.value = opacity
      atmo.uniforms.uOpacity.value = opacity
      if (ring) ring.uniforms.uOpacity.value = opacity
      moon.uniforms.uOpacity.value = opacity
    },
    setBoost: (boost) => {
      surface.uniforms.uBoost.value = boost
      atmo.uniforms.uBoost.value = boost
      if (ring) ring.uniforms.uBoost.value = boost
    },
    dispose: () => {
      surface.dispose()
      clouds?.dispose()
      atmo.dispose()
      ring?.dispose()
      moon.dispose()
    },
  }
}

/**
 * Bakes high-res equirectangular surfaces & cloud layers on demand (2048x1024 desktop, 1024x512 mobile).
 */
export function createPlanetBaker(renderer: THREE.WebGLRenderer, { mobile }: { mobile: boolean }) {
  const scene = new THREE.Scene()
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const makeMat = (fragmentShader: string) =>
    new THREE.ShaderMaterial({
      vertexShader: bakeVertex,
      fragmentShader,
      uniforms: {
        uA: { value: new THREE.Color() },
        uB: { value: new THREE.Color() },
        uC: { value: new THREE.Color() },
        uSeed: { value: 0 },
        uBands: { value: 6 },
      },
    })
  const mats = [makeMat(bakeGasFrag), makeMat(bakeLivingFrag), makeMat(bakeMoltenFrag)]
  const cloudMat = makeMat(bakeCloudFrag)
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mats[0])
  quad.frustumCulled = false
  scene.add(quad)
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  const targets: THREE.WebGLRenderTarget[] = []

  const pass = (w: number, h: number, mat: THREE.ShaderMaterial) => {
    quad.material = mat
    const rt = new THREE.WebGLRenderTarget(w, h, {
      format: THREE.RGBAFormat,
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      anisotropy,
    })
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(rt)
    renderer.render(scene, cam)
    renderer.setRenderTarget(previous)
    targets.push(rt)
    return rt
  }

  return {
    ready: Promise.resolve(),
    bake: (look: PlanetLook, pal: Palette, index: number) => {
      const m = mats[look.kind]
      m.uniforms.uA.value.set(pal.a)
      m.uniforms.uB.value.set(pal.b)
      m.uniforms.uC.value.set(pal.c)
      m.uniforms.uSeed.value = index * 7.31 + 1.3
      m.uniforms.uBands.value = look.surface.uniforms.uBands.value
      const surface = mobile ? pass(1024, 512, m) : pass(2048, 1024, m)
      look.surface.uniforms.uMap.value = surface.texture
      look.surface.uniforms.uReady.value = 1
      if (look.clouds) {
        cloudMat.uniforms.uSeed.value = index * 7.31 + 1.3
        const cover = mobile ? pass(512, 256, cloudMat) : pass(1024, 512, cloudMat)
        look.clouds.uniforms.uMap.value = cover.texture
        look.clouds.uniforms.uReady.value = 1
        look.surface.uniforms.uCloudMap.value = cover.texture
        look.surface.uniforms.uCloudReady.value = 1
      }
    },
    dispose: () => {
      targets.forEach((t) => t.dispose())
      quad.geometry.dispose()
      mats.forEach((m) => m.dispose())
      cloudMat.dispose()
    },
  }
}
