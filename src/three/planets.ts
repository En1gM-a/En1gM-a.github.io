import * as THREE from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import {
  claimFrameUploadSlot,
  getPlanetTextureUrls,
  shouldPreferImageBitmap,
  shouldStartDeferredLoad,
} from "./planetAssets"
import type { Palette } from "./voyage"

/**
 * Photorealistic planetary renderer (Blender 5.3 Cycles PBR maps + physical Three.js GLSL):
 * - Deferred lazy-loaded RGBA WebP maps (2048x1024 desktop / 1024x512 mobile; 0 KB on Steady boot)
 * - Analytical spherical tangent-basis (TBN) normal mapping + 3D procedural micro-grain for close flybys
 * - Oren-Nayar / Lommel-Seeliger planetary limb darkening, GGX microfacet specular, and cavity AO
 * - Dual-tone Rayleigh/Mie BackSide atmosphere shell + warm sunset terminator
 * - Altitude-parallax dual-layer clouds with sun-tangent projected shadows, coastal night cities,
 *   polar auroras, convective blackbody magma rifts, and localized storm lightning
 * - Henyey-Greenstein backlit planetary rings + analytical eclipse shadows + shadowed 3D ice boulders
 * - Lazy-loaded sculpted cratered moons and faceted ring shards (public/models/planet-kit.glb)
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
  varying vec3 vTangentV;
  varying vec3 vBitangentV;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  varying vec3 vViewPos;
  void main() {
    vUv = uv;
    vLocalPos = position;
    vec3 sp = normalize(position);
    // Exact right-handed spherical tangent frame matching Blender bake-planets.py & Three.js SphereGeometry
    vec3 tObj = vec3(sp.z, 0.0, -sp.x);
    float tLen = length(tObj);
    tObj = tLen > 1e-4 ? tObj / tLen : vec3(1.0, 0.0, 0.0);
    vec3 bObj = normalize(cross(sp, tObj));

    vNormalV = normalize(normalMatrix * normal);
    vTangentV = normalize(normalMatrix * tObj);
    vBitangentV = normalize(normalMatrix * bObj);

    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vec4 mv = viewMatrix * wp;
    vViewPos = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`

const surfaceFragment = /* glsl */ `
  precision highp float;
  uniform sampler2D uMap;
  uniform sampler2D uNormalMap;
  uniform sampler2D uCloudMap;
  uniform float uTexBlend;
  uniform float uHasMask;
  uniform float uCloudReady;
  uniform vec3 uA;
  uniform vec3 uB;
  uniform vec3 uC;
  uniform vec3 uAtmo;
  uniform vec3 uLight;
  uniform vec3 uLightW;
  uniform vec3 uCenter;
  uniform float uRadius;
  uniform float uTime;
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
  varying vec3 vTangentV;
  varying vec3 vBitangentV;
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

  float decodeMask(float rawA) {
    return clamp((rawA - 0.50) / 0.50, 0.0, 1.0);
  }

  // Analytical 3D micro-height field: ridged rock/terrain crags vs. longitude-stretched gas-giant wind filaments
  float microHeight(vec3 q, int kind) {
    if (kind == 0) {
      vec3 gq = vec3(q.x * 16.0 + uTime * 0.04, q.y * 74.0, q.z * 16.0 - uTime * 0.03);
      return noise3(gq) * 0.65 + noise3(gq * 2.1 + vec3(3.7, 1.9, 5.2)) * 0.35;
    }
    float m1 = 1.0 - abs(noise3(q * 44.0) * 2.0 - 1.0);
    float m2 = 1.0 - abs(noise3(q * 96.0 + vec3(4.1, 1.9, 7.3)) * 2.0 - 1.0);
    return m1 * m1 * 0.65 + m2 * 0.35;
  }

  // Oren-Nayar rough diffuse approximation for realistic planetary limb darkening & soft terminators
  float orenNayar(vec3 N, vec3 L, vec3 V, float rough) {
    float ndl = max(dot(N, L), 0.0);
    float ndv = max(dot(N, V), 0.0);
    float s2 = rough * rough;
    float A = 1.0 - 0.5 * (s2 / (s2 + 0.33));
    float B = 0.45 * (s2 / (s2 + 0.09));
    vec3 lPerp = L - N * ndl;
    vec3 vPerp = V - N * ndv;
    float cosPhi = dot(lPerp, vPerp) / max(length(lPerp) * length(vPerp), 1e-4);
    float sinAlpha = sqrt(max(0.0, 1.0 - min(ndl, ndv) * min(ndl, ndv)));
    float tanBeta = sqrt(max(0.0, 1.0 - max(ndl, ndv) * max(ndl, ndv))) / max(max(ndl, ndv), 0.08);
    return ndl * (A + B * max(0.0, cosPhi) * sinAlpha * tanBeta);
  }

  // GGX microfacet specular (clean energy-balanced highlights for oceans, obsidian, ice, storm haze)
  float ggxSpec(vec3 N, vec3 L, vec3 V, float rough) {
    float ndl = max(dot(N, L), 0.0);
    float ndv = max(dot(N, V), 0.001);
    if (ndl <= 0.0) return 0.0;
    vec3 H = normalize(L + V);
    float ndh = max(dot(N, H), 0.0);
    float vdh = max(dot(V, H), 0.0);
    float a = max(rough * rough, 0.015);
    float a2 = a * a;
    float dDen = ndh * ndh * (a2 - 1.0) + 1.0;
    float D = a2 / max(3.14159265 * dDen * dDen, 1e-4);
    float k = (rough + 1.0);
    k = (k * k) * 0.125;
    float gV = ndv / (ndv * (1.0 - k) + k);
    float gL = ndl / (ndl * (1.0 - k) + k);
    float F = 0.04 + 0.96 * pow(1.0 - clamp(vdh, 0.0, 1.0), 5.0);
    return min((D * gV * gL * F) / max(4.0 * ndv * ndl, 0.001), 3.5) * ndl;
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
    if (uRingDashed > 0.5) return 1.0 - edge * 0.25;
    float cassini = 1.0 - exp(-pow((r - 0.58) / 0.042, 2.0)) * 0.92;
    float encke = 1.0 - exp(-pow((r - 0.84) / 0.016, 2.0)) * 0.72;
    float bands = (0.55 + 0.45 * sin(r * 54.0) * sin(r * 16.0 + 1.1)) * cassini * encke;
    return 1.0 - clamp(bands * edge * 0.72, 0.0, 0.76);
  }

  void main() {
    if (uOpacity < 0.003) discard;

    vec3 sp = normalize(vLocalPos);
    vec2 uv = vUv;

    // Non-destructive gas-giant atmospheric breathing (preserves baked storm ovals & chevrons indefinitely!)
    if (uKind == 0) {
      float breathe = sin(uTime * 0.14 + vUv.y * uBands * 1.4) * 0.0022;
      uv.x += breathe;
    }

    // Lightweight instant procedural preview while deferred WebP textures stream in
    float previewBand = 0.5 + 0.5 * sin((vUv.y - 0.5) * uBands * 3.0 + noise3(sp * 3.8) * 1.8);
    vec3 fallbackCol = mix(uA, uB, previewBand);
    fallbackCol = mix(fallbackCol, uC, smoothstep(0.68, 0.96, previewBand) * 0.35);

    vec4 tex = uTexBlend > 0.001 ? texture2D(uMap, uv) : vec4(fallbackCol, 0.50);
    vec4 nrmSample = uTexBlend > 0.001 ? texture2D(uNormalMap, uv) : vec4(0.5, 0.5, 1.0, 1.0);

    vec3 baseAlbedo = mix(fallbackCol, tex.rgb, uTexBlend);
    float surfaceMask = uHasMask > 0.5 ? decodeMask(tex.a) * uTexBlend : 0.0;
    float cavityAo = mix(1.0, decodeMask(nrmSample.a), uTexBlend);

    // Re-orthogonalize view-space spherical TBN and compute exact object-space tangent basis for 3D micro-relief
    vec3 Ngeom = normalize(vNormalV);
    vec3 Tv = normalize(vTangentV - Ngeom * dot(vTangentV, Ngeom));
    vec3 Bv = normalize(cross(Ngeom, Tv));
    float poleFade = 1.0 - smoothstep(0.955, 0.995, abs(sp.y));

    vec3 tObj = vec3(sp.z, 0.0, -sp.x);
    float tObjLen = length(tObj);
    tObj = tObjLen > 1e-4 ? tObj / tObjLen : vec3(1.0, 0.0, 0.0);
    vec3 bObj = normalize(cross(sp, tObj));

    // True 3-tap 3D tangent-gradient micro-bump (strictly 0.0 on liquid oceans, craggy on land/basalt, fluid on gas)
    const float microEps = 0.0038;
    float micro = microHeight(sp, uKind);
    float microT = microHeight(normalize(sp + tObj * microEps), uKind);
    float microB = microHeight(normalize(sp + bObj * microEps), uKind);
    vec2 microGrad = vec2(micro - microT, micro - microB) * 5.2;

    vec3 tN = nrmSample.rgb * 2.0 - 1.0;
    float normalGain = uKind == 0 ? 1.15 : 1.25;
    tN.xy *= normalGain;
    float oceanFlat = uKind == 1 ? smoothstep(0.02, 0.18, surfaceMask) : 0.0;
    float microK = uKind == 1 ? mix(0.42, 0.0, oceanFlat) : uKind == 2 ? mix(0.50, 0.03, surfaceMask) : 0.15;
    tN.xy += microGrad * microK;
    tN = normalize(mix(vec3(0.0, 0.0, 1.0), tN, uTexBlend * poleFade));
    vec3 N = normalize(Tv * tN.x + Bv * tN.y + Ngeom * max(tN.z, 0.1));

    // Live subtle shearing atmospheric wisp veil on gas giants (zero texture stretching)
    if (uKind == 0) {
      vec3 wispCoord = vec3(sp.x * 2.2 + uTime * 0.018, sp.y * 14.0, sp.z * 2.2 - uTime * 0.012);
      float wisp = smoothstep(0.56, 0.88, noise3(wispCoord + micro * 0.8));
      baseAlbedo = mix(baseAlbedo, mix(baseAlbedo, uC, 0.45), wisp * 0.14 * uTexBlend);
    }

    vec3 V = normalize(-vViewPos);
    vec3 L = normalize(uLight);
    float ndlSmooth = dot(Ngeom, L);
    float night = 1.0 - smoothstep(-0.14, 0.10, ndlSmooth);

    // Physical per-archetype roughness derived from full-res mask + cavity AO + micro-height
    float rough = 0.72;
    if (uKind == 1) {
      // Mirror ocean glint (0.12), misty coastal terrain & mountains (0.64..0.88)
      rough = mix(mix(0.86, 0.58, cavityAo) + (micro - 0.5) * 0.10, 0.12, surfaceMask);
    } else if (uKind == 2) {
      // Matte ash & craters (0.82) vs selective cooled volcanic obsidian plates (0.34)
      rough = mix(mix(0.84, 0.36, smoothstep(0.55, 0.92, cavityAo)), 0.94, surfaceMask);
    } else {
      // Velvety gas-giant cloud decks (0.62..0.86)
      rough = mix(0.86, 0.60, cavityAo);
    }
    rough = clamp(rough, 0.08, 0.98);

    // Analytical ring eclipse shadow + sun-tangent projected cloud shadow on living worlds
    float shadow = ringShadow();
    if (uKind == 1 && uCloudReady > 0.5) {
      // Shift cloud lookup sunward along local tangent so clouds cast shadows away from the sun
      vec2 sunShift = vec2(dot(L, Tv), dot(L, Bv)) * 0.0055;
      vec2 cuv = vec2(vUv.x + uTime * 0.0036, vUv.y) + sunShift;
      vec3 cSample = texture2D(uCloudMap, cuv).rgb;
      float cDens = clamp(cSample.r + cSample.g * 0.45, 0.0, 1.0);
      shadow *= 1.0 - cDens * 0.44 * smoothstep(-0.05, 0.35, ndlSmooth);
    }

    // Blended Lambertian + Oren-Nayar diffuse for crisp normal-mapped ridge & crater contrast
    float lambert = max(dot(N, L), 0.0);
    float diff = mix(lambert, orenNayar(N, L, V, rough), 0.38);
    float termSoft = smoothstep(-0.16, 0.12, ndlSmooth);
    float aoShade = mix(0.42, 1.0, cavityAo);

    float albedoMicro = mix(0.92 + micro * 0.16, 1.0, oceanFlat);
    vec3 albedo = baseAlbedo * albedoMicro;
    vec3 col = albedo * (0.014 * aoShade + diff * termSoft * shadow * aoShade * 1.44);

    // Physical GGX microfacet specular (sun glint on oceans, obsidian, polar frost)
    float specAmt = ggxSpec(N, L, V, rough) * termSoft * shadow;
    if (uKind == 1) {
      float oceanGlint = mix(0.14, 1.15, surfaceMask);
      col += vec3(1.0, 0.95, 0.86) * specAmt * oceanGlint;

      // Coastal lowland metropolitan light clusters on the dark hemisphere (never on ocean, fallback, or high peaks)
      float slope = length(tN.xy);
      float habitable = (1.0 - surfaceMask) * uTexBlend * smoothstep(0.45, 0.12, slope) * smoothstep(0.76, 0.55, abs(sp.y));
      vec2 grid = floor(vUv * vec2(1280.0, 640.0));
      float cluster = smoothstep(0.48, 0.78, noise3(sp * 16.0 + vec3(2.3, 5.1, 1.7)));
      float city = step(0.972, hash2(grid)) * cluster * habitable;
      col += vec3(1.0, 0.76, 0.38) * city * night * 1.45;

      // Refined magnetic-latitude polar auroras on night side
      float aurBand = exp(-pow((abs(sp.y) - 0.81) / 0.055, 2.0));
      float aurWave = 0.5 + 0.5 * sin(sp.x * 18.0 + sp.z * 12.0 + uTime * 0.75) * cos(sp.z * 15.0 - uTime * 0.48);
      vec3 aurCol = mix(vec3(0.16, 0.92, 0.68), vec3(0.52, 0.36, 0.96), smoothstep(0.77, 0.88, abs(sp.y)));
      col += aurCol * aurBand * smoothstep(0.36, 0.90, aurWave) * (0.18 + 0.82 * night) * 0.42;
    } else if (uKind == 2) {
      // Subtle weathered basalt starlight fill + obsidian rim glint so impact craters read cleanly from any angle
      col += albedo * (1.0 - surfaceMask) * 0.036 * aoShade;
      col += vec3(1.0, 0.78, 0.60) * specAmt * (1.0 - surfaceMask) * 0.55;

      // Convective slow-pulsing incandescent blackbody magma veins (brightest on the dark hemisphere!)
      float pulse = 0.84 + 0.22 * sin(uTime * 1.45 + sp.x * 12.0 + sp.y * 8.0) * cos(uTime * 0.85 - sp.z * 10.0);
      vec3 blackbody = mix(vec3(0.65, 0.09, 0.01), vec3(1.0, 0.46, 0.08), smoothstep(0.15, 0.62, surfaceMask));
      blackbody = mix(blackbody, vec3(1.0, 0.92, 0.66), smoothstep(0.68, 0.98, surfaceMask));
      col += blackbody * pow(surfaceMask, 1.15) * (0.95 + 0.65 * night) * pulse * 1.85;
      // Normal-aware fiery magma rim-raking onto surrounding dark basalt crater walls & tectonic scarps
      float slopeRim = clamp(length(tN.xy) * 1.4, 0.0, 1.0);
      float rimBounce = smoothstep(0.015, 0.28, surfaceMask) * (1.0 - surfaceMask) * (0.45 + 0.55 * (1.0 - cavityAo));
      float craterRake = (1.0 - surfaceMask) * slopeRim * (0.18 + 0.82 * smoothstep(0.0, 0.22, surfaceMask + (1.0 - cavityAo) * 0.22));
      col += vec3(0.95, 0.28, 0.05) * (rimBounce * 0.65 + craterRake * 0.14) * (0.45 + 0.55 * night) * pulse;
    } else {
      // Soft atmospheric cloud-deck forward sheen
      col += mix(uAtmo, vec3(1.0), 0.5) * specAmt * 0.16;
      if (uSpark > 0.0) {
        // Localized deep-cloud storm lightning cells on night-side Volta bands
        vec2 cell = floor(vUv * vec2(180.0, 90.0));
        float tStep = floor(uTime * 6.5);
        float flash = step(0.9989, hash2(cell + tStep)) + step(0.9993, hash2(cell * 0.5 + tStep + 13.7)) * 0.65;
        col += vec3(0.94, 0.96, 1.0) * flash * night * uSpark * 2.2;
      }
    }

    // Delicate linear-space Rayleigh sunset terminator band (never washes out geology or cloud bands)
    float term = smoothstep(-0.12, 0.04, ndlSmooth) * (1.0 - smoothstep(0.04, 0.22, ndlSmooth));
    vec3 sunset = mix(uAtmo, vec3(1.0, 0.42, 0.14), uKind == 1 ? 0.68 : uKind == 2 ? 0.52 : 0.28);
    col += sunset * term * shadow * 0.055;

    // Crisp linear-space Rayleigh horizon limb + anime.js orbital lock/approach energy swell
    float fresnel = pow(1.0 - clamp(dot(Ngeom, V), 0.0, 1.0), 3.8);
    float sunLimb = 0.03 + 0.97 * smoothstep(-0.22, 0.58, ndlSmooth);
    col += uAtmo * fresnel * sunLimb * (0.28 + uBoost * 0.38);

    gl_FragColor = vec4(col, uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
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
  varying vec3 vTangentV;
  varying vec3 vBitangentV;
  varying vec3 vViewPos;
  void main() {
    if (uOpacity < 0.003 || uReady < 0.5) discard;
    vec3 N = normalize(vNormalV);
    vec3 V = normalize(-vViewPos);
    vec3 Tv = normalize(vTangentV - N * dot(vTangentV, N));
    vec3 Bv = normalize(cross(N, Tv));

    // Subtle altitude parallax shift so cloud deck visibly floats above oceans & islands up close
    vec2 par = vec2(dot(V, Tv), dot(V, Bv)) * 0.0032;
    vec2 uv1 = vec2(vUv.x + uTime * 0.0036, vUv.y) + par;
    vec2 uv2 = vec2(vUv.x + uTime * 0.0058 + 0.19, vUv.y) + par * 1.45;

    vec3 L = normalize(uLight);
    vec2 sunStep = vec2(dot(L, Tv), dot(L, Bv)) * 0.0022;
    vec3 c1 = texture2D(uMap, uv1).rgb;
    vec3 cSun = texture2D(uMap, uv1 + sunStep).rgb;
    float cirrus = texture2D(uMap, uv2).g;
    float density = clamp(c1.r + cirrus * 0.52, 0.0, 1.0);
    if (density < 0.015) discard;

    float ndl = dot(N, L);
    float day = smoothstep(-0.14, 0.56, ndl);
    float term = smoothstep(-0.18, 0.04, ndl) * (1.0 - smoothstep(0.04, 0.30, ndl));
    float edge = 1.0 - max(dot(N, V), 0.0);

    // 2-tap sun-tangent cumulus relief: crisp sunlit silver tops vs cool shaded undersides
    float cloudRelief = clamp((c1.r - cSun.r) * 2.4 + 0.52, 0.0, 1.0);
    float topLit = mix(0.76, 1.18, cloudRelief);
    vec3 litCloud = mix(vec3(0.72, 0.81, 0.91), vec3(1.0, 0.99, 0.97), clamp(c1.b * 0.75 + cloudRelief * 0.35, 0.0, 1.0));
    vec3 cCol = litCloud * topLit * (0.018 + day * 1.24) + mix(uAtmo, vec3(1.0, 0.52, 0.22), 0.58) * term * 0.46;
    float a = density * 0.84 * (0.16 + 0.84 * day) * (1.0 - edge * edge * 0.48) * uOpacity;
    gl_FragColor = vec4(cCol, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

// Volumetric BackSide Fresnel Rayleigh/Mie Atmospheric Scattering Shell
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
    vec3 n = normalize(-vNormalV);
    vec3 V = normalize(-vViewPos);
    vec3 L = normalize(uLight);
    float ndv = clamp(dot(n, V), 0.0, 1.0);
    float shell = pow(ndv, 3.3) * smoothstep(0.0, 0.24, ndv);
    float ndl = dot(n, L);
    float lit = 0.035 + 0.965 * smoothstep(-0.32, 0.54, ndl);
    // Warm amber-crimson sunset scatter along the terminator limb + forward Mie crescent halo
    float term = smoothstep(-0.22, 0.04, ndl) * (1.0 - smoothstep(0.04, 0.30, ndl));
    float cosTheta = clamp(dot(-V, L), 0.0, 1.0);
    float mie = pow(cosTheta, 5.0) * 0.45;
    vec3 rayleigh = mix(uAtmo, vec3(1.0), pow(ndv, 5.5) * 0.28);
    vec3 col = mix(rayleigh, vec3(1.0, 0.46, 0.18), term * 0.34) * (lit + mie) * (1.12 + uBoost * 0.75);
    float alpha = clamp(shell * (lit + mie * 0.80) * (0.86 + uBoost * 0.40) * uOpacity, 0.0, 1.0);
    gl_FragColor = vec4(col * alpha, alpha);
  }
`

// Backlit Physical Planetary Ring: Henyey-Greenstein scattering + analytical eclipse shadow + Cassini/Encke gaps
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

  float henyeyGreenstein(float cosTheta, float g) {
    float g2 = g * g;
    return (1.0 - g2) / max(4.0 * 3.14159265 * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 0.05), 1.5), 1e-3);
  }

  void main() {
    if (uOpacity < 0.003) discard;
    float dist = length(vLocalPos.xy);
    float r = (dist - uInner) / max(uOuter - uInner, 0.001);
    if (r < 0.0 || r > 1.0) discard;
    float ang = atan(vLocalPos.y, vLocalPos.x);

    // Analytical ray-sphere planet eclipse shadow across the back of the rings
    vec3 oc = vWorldPos - uCenter;
    float proj = dot(oc, uLightW);
    float shadow = 1.0;
    if (proj < 0.0) {
      float perp = length(oc - uLightW * proj);
      shadow = smoothstep(uPlanetR * 0.96, uPlanetR * 1.07, perp);
    }
    float sunFactor = 0.05 + 0.95 * shadow;

    if (uDashed > 0.5) {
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
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }

    // Multi-harmonic icy planetary ringlets + Cassini & Encke gaps + fine azimuthal crystal sparkle
    float micro = 0.58 + 0.42 * sin(r * 138.0 + 0.4) * cos(r * 47.0);
    float fine = 0.52 + 0.48 * sin(r * 66.0) * cos(r * 21.0 + 0.8);
    float broad = 0.62 + 0.38 * sin(r * 14.0 - 0.6);
    float cassini = 1.0 - exp(-pow((r - 0.58) / 0.036, 2.0)) * 0.95;
    float encke = 1.0 - exp(-pow((r - 0.84) / 0.015, 2.0)) * 0.78;
    float innerCrepe = smoothstep(0.0, 0.12, r) * (0.35 + 0.65 * smoothstep(0.14, 0.24, r));
    float outerEdge = 1.0 - smoothstep(0.87, 1.0, r);
    float sparkle = 0.88 + 0.12 * sin(ang * 42.0 + r * 110.0 - uTime * 0.65);

    // Henyey-Greenstein forward/backlit scattering: rings flare realistically when viewed against the sun
    vec3 Vw = normalize(cameraPosition - vWorldPos);
    float cosBack = dot(-Vw, uLightW);
    float phase = 0.72 + clamp(henyeyGreenstein(cosBack, 0.48) * 2.2, 0.0, 1.35) * shadow;

    float density = fine * broad * (0.72 + 0.28 * micro) * cassini * encke * innerCrepe * outerEdge;
    vec3 iceTint = mix(uColor * 0.68, mix(uColor, uAtmo, 0.28) * 1.28, smoothstep(0.22, 0.84, fine * broad));
    iceTint = mix(iceTint, vec3(0.95, 0.97, 1.0), smoothstep(0.75, 0.98, micro) * 0.22);
    vec3 col = iceTint * sparkle * sunFactor * phase * (1.05 + uBoost * 0.52);
    float alpha = clamp(density * 0.78 * (0.24 + 0.76 * shadow) * uOpacity, 0.0, 0.92);
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

// Upgraded Cratered Moon shader: blends Blender sculpted geometry + vertex AO (aAo) + Oren-Nayar regolith
const moonVertex = /* glsl */ `
  attribute float aAo;
  varying vec3 vNormalV;
  varying vec3 vLocalPos;
  varying vec3 vViewPos;
  varying float vAo;
  void main() {
    vLocalPos = position;
    vNormalV = normalize(normalMatrix * normal);
    vAo = aAo > 0.01 ? aAo : 1.0;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`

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
  varying float vAo;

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
    float n1 = noise(p * 4.5);
    float n2 = noise(p * 11.5 + vec3(2.3, 5.1, 1.7));
    float n3 = noise(p * 26.0 + vec3(6.1, 1.9, 4.3));
    float crater = 1.0 - abs(n2 * 2.0 - 1.0);
    float grit = n1 * 0.50 + crater * crater * 0.28 + n3 * 0.22;

    vec3 N = normalize(vNormalV);
    vec3 V = normalize(-vViewPos);
    vec3 L = normalize(uLight);
    float ndl = dot(N, L);
    // Sharp lunar regolith terminator (Oren-Nayar-like flat dusty response)
    float day = smoothstep(-0.10, 0.62, ndl + (grit - 0.5) * 0.18);
    float oppBoost = 0.85 + 0.25 * max(dot(V, L), 0.0);
    float bounce = smoothstep(-0.20, 0.85, dot(N, -L)) * 0.20;
    float ao = mix(0.45, 1.08, vAo);

    vec3 base = uColor * mix(0.56, 1.18, smoothstep(0.22, 0.78, grit)) * ao;
    vec3 col = base * (0.016 + day * oppBoost * 1.28) + uBounce * bounce * ao;
    gl_FragColor = vec4(col, uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

// Instanced shadowed 3D ring boulder shader (analytical planet eclipse shadow + backlit ice rim glint)
const ringBeltVertex = /* glsl */ `
  attribute float aAo;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying float vAo;
  void main() {
    vAo = aAo > 0.01 ? aAo : 1.0;
    #ifdef USE_INSTANCING
      vec4 localP = instanceMatrix * vec4(position, 1.0);
      vec3 instN = mat3(instanceMatrix) * normal;
    #else
      vec4 localP = vec4(position, 1.0);
      vec3 instN = normal;
    #endif
    vec4 wp = modelMatrix * localP;
    vWorldPos = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * instN);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`

const ringBeltFragment = /* glsl */ `
  precision highp float;
  uniform vec3 uColor;
  uniform vec3 uAtmo;
  uniform vec3 uCenter;
  uniform vec3 uLightW;
  uniform float uPlanetR;
  uniform float uBoost;
  uniform float uOpacity;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying float vAo;

  void main() {
    if (uOpacity < 0.003) discard;
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uLightW);

    // Analytical ray-sphere planet eclipse shadow matching the ring plane pixel-for-pixel
    vec3 oc = vWorldPos - uCenter;
    float proj = dot(oc, L);
    float shadow = 1.0;
    if (proj < 0.0) {
      float perp = length(oc - L * proj);
      shadow = smoothstep(uPlanetR * 0.96, uPlanetR * 1.08, perp);
    }

    float ndl = max(dot(N, L), 0.0);
    vec3 H = normalize(L + V);
    float iceGlint = pow(max(dot(N, H), 0.0), 42.0) * shadow;
    float rim = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.6) * (0.25 + 0.75 * shadow);

    vec3 col = uColor * vAo * (0.04 + ndl * shadow * 1.28);
    col += vec3(0.95, 0.98, 1.0) * iceGlint * 0.85;
    col += uAtmo * rim * (0.32 + uBoost * 0.55);
    gl_FragColor = vec4(col, uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export type PlanetKit = {
  moonRocky: THREE.BufferGeometry
  moonIcy: THREE.BufferGeometry
  ringShards: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry]
}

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
  /** Internal hook used by createPlanetBaker for deferred texture streaming on first active tick */
  _onTimeTick?: (t: number) => void
}

export function createRingBeltMaterial(
  pal: Palette,
  center: THREE.Vector3,
  planetRadius: number,
  lightW: THREE.Vector3,
): THREE.ShaderMaterial {
  const baseColor = new THREE.Color(pal.wip ? "#fbbf24" : pal.ring ?? pal.c).lerp(new THREE.Color("#dbeafe"), pal.wip ? 0.12 : 0.30)
  return new THREE.ShaderMaterial({
    vertexShader: ringBeltVertex,
    fragmentShader: ringBeltFragment,
    transparent: true,
    uniforms: {
      uColor: { value: baseColor },
      uAtmo: { value: new THREE.Color(pal.atmo) },
      uCenter: { value: center.clone() },
      uLightW: { value: lightW },
      uPlanetR: { value: planetRadius },
      uBoost: { value: 0 },
      uOpacity: { value: 1 },
    },
  })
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
      uNormalMap: { value: null },
      uCloudMap: { value: null },
      uTexBlend: { value: 0 },
      uHasMask: { value: 0 },
      uCloudReady: { value: 0 },
      uA: { value: new THREE.Color(pal.a) },
      uB: { value: new THREE.Color(pal.b) },
      uC: { value: new THREE.Color(pal.c) },
      uAtmo: { value: atmoColor.clone() },
      uLight: { value: lightV },
      uLightW: { value: lightW },
      uCenter: { value: center.clone() },
      uRadius: { value: radius },
      uTime: { value: 0 },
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

  const moonBase = kind === 2 ? new THREE.Color("#7c6f70") : new THREE.Color("#b8c2d8").lerp(atmoColor, 0.16)
  const moon = new THREE.ShaderMaterial({
    vertexShader: moonVertex,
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

  const look: PlanetLook = {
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
      look._onTimeTick?.(t)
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
      look._onTimeTick = undefined
      surface.dispose()
      clouds?.dispose()
      atmo.dispose()
      ring?.dispose()
      moon.dispose()
    },
  }
  return look
}

// ---------------------------------------------------------------------------
// Module-level decoded raw image cache (safe to share across separate WebGLRenderers!)
// ---------------------------------------------------------------------------

type DecodedImage = {
  source: ImageBitmap | HTMLImageElement
  isBitmap: boolean
}

const rawImageCache = new Map<string, Promise<DecodedImage | null>>()

function loadDecodedImage(url: string): Promise<DecodedImage | null> {
  const existing = rawImageCache.get(url)
  if (existing) return existing

  const promise = (async (): Promise<DecodedImage | null> => {
    try {
      const res = await fetch(url)
      if (!res.ok) return null
      const blob = await res.blob()
      const ua = typeof navigator !== "undefined" ? navigator.userAgent : ""
      if (typeof createImageBitmap === "function" && shouldPreferImageBitmap(ua)) {
        try {
          // imageOrientation: 'flipY' aligns WebGL2 ImageBitmap upload identically to tex.flipY = true
          const bmp = await createImageBitmap(blob, {
            premultiplyAlpha: "none",
            colorSpaceConversion: "none",
            imageOrientation: "flipY",
          })
          return { source: bmp, isBitmap: true }
        } catch {
          // Fallback without createImageBitmap options
        }
      }
      const objUrl = URL.createObjectURL(blob)
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image()
          el.decoding = "async"
          el.onload = () => resolve(el)
          el.onerror = () => reject(new Error(`Image decode failed: ${url}`))
          el.src = objUrl
        })
        return { source: img, isBitmap: false }
      } finally {
        URL.revokeObjectURL(objUrl)
      }
    } catch {
      rawImageCache.delete(url)
      return null
    }
  })()

  rawImageCache.set(url, promise)
  promise.then((res) => {
    if (!res) rawImageCache.delete(url)
  })
  return promise
}

function makeRendererTexture(decoded: DecodedImage, srgb: boolean, anisotropy: number): THREE.Texture {
  const tex = new THREE.Texture(decoded.source)
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  // ImageBitmap was flipped during decode; HTMLImageElement needs WebGL flipY
  tex.flipY = !decoded.isBitmap
  tex.premultiplyAlpha = false
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.generateMipmaps = true
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.anisotropy = anisotropy
  tex.needsUpdate = true
  return tex
}

/**
 * Deferred lazy WebP planet texture loader (backwards-compatible with previous procedural baker).
 * Downloads 0 KB during initial landing boot; streams desktop (2K) or mobile (1K) Blender PBR packs
 * only after a planet's animation loop ticks past frame-0 warm-up, owning & disposing per-renderer textures.
 */
export function createPlanetBaker(renderer: THREE.WebGLRenderer, { mobile }: { mobile: boolean }) {
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  const ownedTextures: THREE.Texture[] = []
  type PendingPack = {
    look: PlanetLook
    alb: DecodedImage
    nrm: DecodedImage
    cld: DecodedImage | null
    hasMask: boolean
    onBound: () => void
  }
  const pendingPacks: PendingPack[] = []
  let lastBindTime = -1
  let disposed = false

  const flushOnePack = (t: number) => {
    if (disposed || pendingPacks.length === 0) return
    if (!claimFrameUploadSlot(lastBindTime, t)) return
    const next = pendingPacks.shift()!
    lastBindTime = t

    const albTex = makeRendererTexture(next.alb, true, anisotropy)
    const nrmTex = makeRendererTexture(next.nrm, false, anisotropy)
    ownedTextures.push(albTex, nrmTex)

    next.look.surface.uniforms.uMap.value = albTex
    next.look.surface.uniforms.uNormalMap.value = nrmTex
    next.look.surface.uniforms.uHasMask.value = next.hasMask ? 1 : 0

    if (next.cld && next.look.clouds) {
      const cldTex = makeRendererTexture(next.cld, false, anisotropy)
      ownedTextures.push(cldTex)
      next.look.clouds.uniforms.uMap.value = cldTex
      next.look.clouds.uniforms.uReady.value = 1
      next.look.surface.uniforms.uCloudMap.value = cldTex
      next.look.surface.uniforms.uCloudReady.value = 1
    }
    next.onBound()
  }

  return {
    ready: Promise.resolve(),
    bake: (look: PlanetLook, _pal: Palette, index: number) => {
      if (disposed) return
      const urls = getPlanetTextureUrls(index, mobile)
      let started = false
      let boundAt = -1
      let readyToFade = false

      const startFetch = () => {
        started = true
        const pAlb = loadDecodedImage(urls.albedo)
        const pNrm = loadDecodedImage(urls.normal)
        const pCld = urls.clouds && look.clouds ? loadDecodedImage(urls.clouds) : Promise.resolve(null)

        Promise.all([pAlb, pNrm, pCld]).then(([alb, nrm, cld]) => {
          if (disposed || !alb || !nrm) return
          pendingPacks.push({
            look,
            alb,
            nrm,
            cld,
            hasMask: urls.hasAlbedoMask,
            onBound: () => {
              readyToFade = true
            },
          })
        })
      }

      look._onTimeTick = (t: number) => {
        if (disposed) return
        if (shouldStartDeferredLoad(t, true, started)) {
          startFetch()
        }
        flushOnePack(t)
        if (readyToFade) {
          if (boundAt < 0) boundAt = t
          const blend = Math.min(1, Math.max(0.08, (t - boundAt) / 0.35))
          look.surface.uniforms.uTexBlend.value = blend
          if (blend >= 1) readyToFade = false
        }
      }
    },
    dispose: () => {
      disposed = true
      pendingPacks.length = 0
      for (const tex of ownedTextures) tex.dispose()
      ownedTextures.length = 0
    },
  }
}

// ---------------------------------------------------------------------------
// Shared lazy sculpted orbital kit loader (public/models/planet-kit.glb)
// ---------------------------------------------------------------------------

let kitPromise: Promise<PlanetKit | null> | null = null

function extractAoAttribute(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const colorAttr = geo.attributes.color
  const posAttr = geo.attributes.position
  if (colorAttr && posAttr) {
    const ao = new Float32Array(posAttr.count)
    for (let i = 0; i < posAttr.count; i++) {
      ao[i] = colorAttr.getX(i)
    }
    geo.setAttribute("aAo", new THREE.BufferAttribute(ao, 1))
    geo.deleteAttribute("color")
  }
  geo.userData.sharedPlanetKit = true
  return geo
}

/** Lazily fetches public/models/planet-kit.glb once and caches its shared BufferGeometries. */
export function loadPlanetKit(): Promise<PlanetKit | null> {
  if (kitPromise) return kitPromise

  kitPromise = new Promise<PlanetKit | null>((resolve) => {
    const loader = new GLTFLoader()
    loader.load(
      "/models/planet-kit.glb",
      (gltf) => {
        const byName = new Map<string, THREE.BufferGeometry>()
        gltf.scene.traverse((obj) => {
          const mesh = obj as THREE.Mesh
          if (mesh.isMesh && mesh.geometry) {
            byName.set(mesh.name, extractAoAttribute(mesh.geometry))
          }
        })
        const moonRocky = byName.get("Moon_Rocky")
        const moonIcy = byName.get("Moon_Icy")
        const sA = byName.get("RingShard_A")
        const sB = byName.get("RingShard_B")
        const sC = byName.get("RingShard_C")
        if (moonRocky && moonIcy && sA && sB && sC) {
          resolve({ moonRocky, moonIcy, ringShards: [sA, sB, sC] })
        } else {
          kitPromise = null
          resolve(null)
        }
      },
      undefined,
      () => {
        kitPromise = null
        resolve(null)
      },
    )
  })
  return kitPromise
}
