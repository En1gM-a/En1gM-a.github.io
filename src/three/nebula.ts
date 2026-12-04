import * as THREE from "three"

/**
 * Hubble-palette gas clouds: teal glow, warm dust with dark lanes and bright
 * ionisation rims. Each cloud is baked once into a texture, then drawn as an
 * additive quad that billows slowly, so a screenful of nebula costs two
 * texture reads per pixel instead of live noise.
 */

/** gas, dust, deep dust, rim, optional secondary ionized filament — as 0xRRGGBB */
export type NebulaPalette = [number, number, number, number, number?]

export const quadVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const bakeFragment = /* glsl */ `
  uniform vec3 uGas;
  uniform vec3 uDust;
  uniform vec3 uDeep;
  uniform vec3 uRim;
  uniform vec3 uAccent;
  uniform float uSeed;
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
    mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = m * p;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    vec2 q = p * 1.65 + uSeed;
    vec2 w = vec2(fbm(q), fbm(q + vec2(5.2, 1.3)));
    vec2 w2 = vec2(fbm(q + 2.8 * w + vec2(1.7, 9.2)), fbm(q + 2.8 * w + vec2(8.3, 2.8)));
    float n = fbm(q + 3.1 * w2);

    // Organic outer silhouette (zero at edges so quads never show seams)
    float edge = 1.0 - smoothstep(0.18, 0.96, length(p * vec2(0.95, 1.08)) + (w.x - 0.5) * 0.55);

    // Broad O-III ionized cavity glow + swirling secondary H-alpha filament veil
    float gas = smoothstep(0.20, 0.84, fbm(q * 0.72 + w * 1.45 + 4.0));
    float veil = smoothstep(0.38, 0.80, fbm(q * 1.15 - w2 * 1.3 + 17.4));
    float dust = smoothstep(0.42, 0.77, n);

    // Directional starlight ionization rim on cloud ridges
    float lit = fbm(q + 3.1 * w2 + vec2(0.028, -0.028));
    float rim = clamp((n - lit) * 18.0, 0.0, 1.0) * dust;

    // Dark Bok-globule absorption lanes carving dramatic depth through the gas
    float lanes = smoothstep(0.54, 0.76, fbm(q * 2.3 + w * 1.85 + 11.0));

    vec3 col = uGas * (gas * 0.72 + pow(gas, 2.8) * 0.36);
    col += uAccent * veil * (0.48 + 0.25 * gas);
    col = mix(col, mix(uDeep, uDust, smoothstep(0.35, 0.85, n)), dust * 0.82);
    col *= 1.0 - lanes * 0.78;
    col += uRim * rim * 1.1;

    // Tiny newborn stars glinting inside the dense ionized knots
    vec2 cell = floor(vUv * 54.0);
    vec2 local = fract(vUv * 54.0) - 0.5;
    float rnd = hash(cell + uSeed * 7.1);
    float spark = step(0.968, rnd) * exp(-dot(local, local) * 68.0) * smoothstep(0.28, 0.72, gas + dust * 0.5);
    col += mix(uRim, vec3(1.0), 0.6) * spark * 0.95;

    // Soft shoulder keeps bright ionized ridges richly saturated instead of clipping to pastel white
    col = col / (1.0 + col * 0.65);
    gl_FragColor = vec4(col * edge, 1.0);
  }
`

// Two slowly counter-rotating samples of the baked cloud, so it seems to billow
const cloudFragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;
  vec2 rot(vec2 uv, float a) { uv -= 0.5; float c = cos(a); float s = sin(a); return mat2(c, -s, s, c) * uv + 0.5; }
  void main() {
    float a = uTime * 0.012;
    vec3 c1 = texture2D(uMap, rot(vUv, a)).rgb;
    vec3 c2 = texture2D(uMap, rot((vUv - 0.5) * 0.94 + 0.5, -a * 1.4 + 0.6)).rgb;
    vec3 col = mix(c1, c2, 0.3 + 0.2 * sin(uTime * 0.05));
    col *= 1.0 - smoothstep(0.28, 0.49, length(vUv - 0.5));
    vec3 lit = col * uOpacity;
    // Output luminance-scaled alpha so transparent quad edges add zero alpha over the CSS backdrop (no seam!)
    float alpha = clamp(max(lit.r, max(lit.g, lit.b)), 0.0, 1.0);
    gl_FragColor = vec4(lit, alpha);
  }
`

// World-space volumetric curtain variant: dissolves softly before near-clip and at grazing angles so
// the camera can glide straight through ionized nebula veils with zero flat-card pop or hard edges
const worldQuadVertex = /* glsl */ `
  varying vec2 vUv;
  varying float vViewDepth;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewDepth = -mv.z;
    vViewNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`

const worldCloudFragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uDim;
  varying vec2 vUv;
  varying float vViewDepth;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;
  vec2 rot(vec2 uv, float a) { uv -= 0.5; float c = cos(a); float s = sin(a); return mat2(c, -s, s, c) * uv + 0.5; }
  void main() {
    float nearFade = smoothstep(2.0, 9.0, vViewDepth);
    if (nearFade <= 0.002) discard;
    float grazing = pow(max(1e-4, abs(dot(normalize(vViewDir), normalize(vViewNormal)))), 0.75);
    float a = uTime * 0.012;
    vec3 c1 = texture2D(uMap, rot(vUv, a)).rgb;
    vec3 c2 = texture2D(uMap, rot((vUv - 0.5) * 0.94 + 0.5, -a * 1.4 + 0.6)).rgb;
    vec3 col = mix(c1, c2, 0.3 + 0.2 * sin(uTime * 0.05));
    col *= 1.0 - smoothstep(0.26, 0.49, length(vUv - 0.5));
    vec3 lit = col * uOpacity * uDim * nearFade * (0.28 + 0.72 * grazing);
    float alpha = clamp(max(lit.r, max(lit.g, lit.b)), 0.0, 1.0);
    gl_FragColor = vec4(lit, alpha);
  }
`

const rgb = (hex: number) => new THREE.Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255)

/**
 * Bake one texture per palette (one-time GPU pass each). The noise shader is heavy for Direct3D's
 * compiler, so it compiles off the main thread first.
 */
export async function bakeNebulae(
  renderer: THREE.WebGLRenderer,
  palettes: NebulaPalette[],
  size: number,
  isDisposed?: () => boolean,
) {
  const scene = new THREE.Scene()
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const mat = new THREE.ShaderMaterial({
    vertexShader: quadVertex,
    fragmentShader: bakeFragment,
    uniforms: {
      uGas: { value: new THREE.Vector3() },
      uDust: { value: new THREE.Vector3() },
      uDeep: { value: new THREE.Vector3() },
      uRim: { value: new THREE.Vector3() },
      uAccent: { value: new THREE.Vector3() },
      uSeed: { value: 0 },
    },
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat)
  scene.add(quad)
  await renderer.compileAsync(scene, cam).catch(() => {})
  if (isDisposed?.()) {
    quad.geometry.dispose()
    mat.dispose()
    return []
  }
  const previous = renderer.getRenderTarget()
  const targets = palettes.map(([gas, dust, deep, rim, accent], i) => {
    const rt = new THREE.WebGLRenderTarget(size, size)
    mat.uniforms.uGas.value.copy(rgb(gas))
    mat.uniforms.uDust.value.copy(rgb(dust))
    mat.uniforms.uDeep.value.copy(rgb(deep))
    mat.uniforms.uRim.value.copy(rgb(rim))
    mat.uniforms.uAccent.value.copy(rgb(accent ?? dust))
    mat.uniforms.uSeed.value = 3.7 + i * 11.3
    renderer.setRenderTarget(rt)
    renderer.clear()
    renderer.render(scene, cam)
    return rt
  })
  renderer.setRenderTarget(previous)
  quad.geometry.dispose()
  mat.dispose()
  return targets
}

/** An additive, billowing quad showing a baked nebula; set uniforms.uOpacity to fade it */
export function nebulaMaterial(map: THREE.Texture | null = null, opts?: { worldSpace?: boolean }) {
  const world = !!opts?.worldSpace
  return new THREE.ShaderMaterial({
    vertexShader: world ? worldQuadVertex : quadVertex,
    fragmentShader: world ? worldCloudFragment : cloudFragment,
    side: world ? THREE.DoubleSide : THREE.FrontSide,
    forceSinglePass: world,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    uniforms: world
      ? { uMap: { value: map }, uTime: { value: Math.random() * 100 }, uOpacity: { value: 0 }, uDim: { value: 1 } }
      : { uMap: { value: map }, uTime: { value: Math.random() * 100 }, uOpacity: { value: 0 } },
  })
}
