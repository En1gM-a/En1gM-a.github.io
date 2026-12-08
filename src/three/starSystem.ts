import * as THREE from "three"
import { animate, createTimeline } from "animejs"
import { projects } from "../data/content"
import { createAstronaut, type Astronaut } from "./astronaut"
import { getPlanetTextureUrls, stepOrbitProximity } from "./planetAssets"
import {
  createPlanetBaker,
  createPlanetLook,
  createRingBeltMaterial,
  loadPlanetKit,
  type PlanetKit,
  type PlanetLook,
} from "./planets"
import { STAR_LANDMARKS } from "./starSystemLayout"
import { canBakeNextPlanet } from "./flightGuards"

export type StarSystem = {
  root: THREE.Group
  update: (camera: THREE.PerspectiveCamera, time: number, dt: number, visibility: number, allowBake?: boolean) => void
  getBakeProgress: () => number
  dispose: () => void
}

const bhDiskVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vLocal;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vLocal = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`

const bhDiskFragment = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uInner;
  uniform float uOuter;
  varying vec3 vLocal;
  varying vec3 vWorld;

  float hash2(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
      mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
    for (int i = 0; i < 4; i++) {
      v += a * noise2(p);
      p = m * p;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float r = length(vLocal.xy);
    float u = clamp((r - uInner) / max(0.001, uOuter - uInner), 0.0, 1.0);
    float ang = atan(vLocal.y, vLocal.x);

    // Keplerian differential swirl: inner plasma orbits much faster than the outer edge
    float spin = ang + uTime * (1.85 / (0.35 + u * 1.45)) - log(max(0.08, u + 0.14)) * 3.8;
    float streaks = fbm(vec2(spin * 2.2, u * 9.5 - uTime * 0.25));
    float filaments = smoothstep(0.28, 0.85, fbm(vec2(spin * 4.5 + streaks * 1.4, u * 18.0)));
    float rings = 0.55 + 0.45 * sin(u * 32.0 + streaks * 4.2 - uTime * 1.4);

    float innerGlow = exp(-u * 6.8) * 1.55;
    float radialFade = smoothstep(0.0, 0.07, u) * pow(max(0.0, 1.0 - u), 1.55);

    // Relativistic Doppler beaming: approaching side burns hotter & brighter
    vec3 toCam = normalize(cameraPosition - vWorld);
    vec3 tangent = normalize(vec3(-vLocal.y, vLocal.x, 0.0));
    float doppler = 0.78 + 0.48 * clamp(dot(tangent, toCam), -1.0, 1.0);

    vec3 hotCore = vec3(1.0, 0.96, 0.84);
    vec3 amber = vec3(0.98, 0.58, 0.22);
    vec3 violet = vec3(0.58, 0.34, 0.96);
    vec3 cyanEdge = vec3(0.32, 0.78, 0.98);

    vec3 col = mix(hotCore, amber, smoothstep(0.0, 0.32, u));
    col = mix(col, violet, smoothstep(0.28, 0.78, u));
    col = mix(col, cyanEdge, smoothstep(0.68, 1.0, u) * 0.55);

    float intensity = (innerGlow + (0.45 + filaments * 0.95) * rings * radialFade) * doppler;
    float alpha = clamp(intensity * uOpacity, 0.0, 1.0);
    gl_FragColor = vec4(col * intensity * uOpacity * 1.35, alpha);
  }
`

const bhPhotonVertex = /* glsl */ `
  varying vec3 vNormalV;
  varying vec3 vViewPos;
  void main() {
    vNormalV = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vViewPos = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`

const bhPhotonFragment = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  varying vec3 vNormalV;
  varying vec3 vViewPos;
  void main() {
    vec3 V = normalize(-vViewPos);
    float ndv = abs(dot(normalize(vNormalV), V));
    float rim = pow(max(0.0, 1.0 - ndv), 2.8);
    float photonRing = exp(-pow((ndv - 0.52) * 14.0, 2.0)) * 1.5;
    float pulse = 0.92 + 0.08 * sin(uTime * 2.4);
    vec3 col = mix(vec3(0.56, 0.36, 0.98), vec3(1.0, 0.86, 0.62), clamp(photonRing, 0.0, 1.0));
    float glow = (rim * 0.75 + photonRing) * pulse * uOpacity;
    gl_FragColor = vec4(col * glow, clamp(glow, 0.0, 1.0));
  }
`

const bhEinsteinVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const bhEinsteinFragment = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float ang = atan(p.y, p.x);
    // Thin bent-light photon arch wrapping above and below the event horizon
    float arch = exp(-pow((r - 0.34) * 18.0, 2.0));
    float shimmer = 0.75 + 0.25 * sin(ang * 5.0 - uTime * 2.1);
    float polarBias = 0.35 + 0.65 * abs(sin(ang));
    float outerHalo = exp(-pow((r - 0.36) * 5.2, 2.0)) * 0.22;
    float a = (arch * polarBias * shimmer * 0.95 + outerHalo) * smoothstep(0.95, 0.45, r) * uOpacity;
    vec3 col = mix(vec3(0.48, 0.72, 1.0), vec3(1.0, 0.82, 0.54), arch);
    gl_FragColor = vec4(col * a * 1.2, clamp(a, 0.0, 1.0));
  }
`

type PlanetAnim = ReturnType<typeof createTimeline> | ReturnType<typeof animate>

type PlanetEntry = {
  root: THREE.Group
  mesh: THREE.Mesh
  moonPivot: THREE.Group
  moonMesh: THREE.Mesh
  look: PlanetLook
  center: THREE.Vector3
  radius: number
  orbitRadius: number
  lightW: THREE.Vector3
  lightV: THREE.Vector3
  projectIndex: number
  spin: number
  moonSpeed: number
  hasRing: boolean
  ringInner: number
  ringOuter: number
  ringQuat: THREE.Quaternion
  belts: THREE.InstancedMesh[]
  beltMat: THREE.ShaderMaterial | null
  beltSpeed: number
  nearOrbit: boolean
  boostState: { boost: number; spinKick: number }
  activeAnim: PlanetAnim | null
  baked: boolean
  fadeIn: number
}

/**
 * Playable 3D Star System mounted lazily inside galaxy.ts's existing worldScene on first Space Flight entry.
 * Reuses createPlanetBaker/createPlanetLook (staggered 1 planet per frame) and cached NASA EVA suit.
 */
export function createStarSystem(
  renderer: THREE.WebGLRenderer,
  { mobile, reduce }: { mobile: boolean; reduce: boolean },
): StarSystem {
  const root = new THREE.Group()
  root.visible = false
  let disposed = false

  const disposableGeos: THREE.BufferGeometry[] = []
  const disposableMats: THREE.Material[] = []

  // Shared planet baker (staggered 1 planet per frame on demand so entering Flight Mode stays locked at 60fps)
  const baker = createPlanetBaker(renderer, { mobile })
  const segs: [number, number] = mobile ? [40, 28] : [80, 60]
  const sharedMoonGeo = new THREE.SphereGeometry(1, mobile ? 18 : 28, mobile ? 14 : 20)
  disposableGeos.push(sharedMoonGeo)
  const dummy = new THREE.Object3D()

  const planets: PlanetEntry[] = []

  for (const lm of STAR_LANDMARKS) {
    if (lm.kind !== "planet" || lm.projectIndex === undefined) continue
    const idx = lm.projectIndex
    const proj = projects[idx]
    if (!proj) continue
    const pal = proj.planet.palette
    const pRoot = new THREE.Group()
    pRoot.position.set(lm.pos[0], lm.pos[1], lm.pos[2])

    const center = new THREE.Vector3(lm.pos[0], lm.pos[1], lm.pos[2])
    // Physically illuminated by the glowing Galactic Core at (0,0,0) with subtle polar starlight lift
    const lightW = center.clone().negate().add(new THREE.Vector3(0, 6, 0)).normalize()
    const lightV = lightW.clone()

    const radius = lm.radius
    const hasRing = Boolean(pal.ring || pal.wip)
    const inner = radius * (pal.wip ? 1.32 : 1.38)
    const outer = radius * (pal.wip ? 1.56 : 2.22)
    const side = idx % 2 === 0 ? 1 : -1
    const ringQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2 + 0.34, side * 0.28, 0))
    const ringNormal = new THREE.Vector3(0, 0, 1).applyQuaternion(ringQuat).normalize()

    const look = createPlanetLook(
      pal,
      idx,
      lightV,
      lightW,
      center,
      radius,
      hasRing ? { normal: ringNormal, inner, outer } : undefined,
    )
    look.setOpacity(0)

    const bodyGeo = new THREE.SphereGeometry(radius, segs[0], segs[1])
    disposableGeos.push(bodyGeo)
    const mesh = new THREE.Mesh(bodyGeo, look.surface)
    mesh.rotation.z = (side * 0.28) / (1 + (idx % 2))
    pRoot.add(mesh)

    if (look.clouds) {
      const cloudGeo = new THREE.SphereGeometry(radius * 1.014, segs[0], segs[1])
      disposableGeos.push(cloudGeo)
      mesh.add(new THREE.Mesh(cloudGeo, look.clouds))
    }

    const atmoGeo = new THREE.SphereGeometry(radius * 1.155, mobile ? 36 : 56, mobile ? 28 : 40)
    disposableGeos.push(atmoGeo)
    const atmoShell = new THREE.Mesh(atmoGeo, look.atmo)
    atmoShell.renderOrder = 2
    pRoot.add(atmoShell)

    if (hasRing && look.ring) {
      const ringGeo = new THREE.RingGeometry(inner, outer, mobile ? 96 : 160, 1)
      disposableGeos.push(ringGeo)
      const ringMesh = new THREE.Mesh(ringGeo, look.ring)
      ringMesh.quaternion.copy(ringQuat)
      ringMesh.renderOrder = 1
      pRoot.add(ringMesh)
    }

    // Orbiting cratered moon
    const moonPivot = new THREE.Group()
    moonPivot.rotation.set(0.28 * side, idx * 1.35, -side * 0.2)
    pRoot.add(moonPivot)
    const moonR = radius * (0.125 + (idx % 3) * 0.024)
    const moonDist = radius * (hasRing ? 2.38 : 1.72 + (idx % 2) * 0.16)
    const moonMesh = new THREE.Mesh(sharedMoonGeo, look.moon)
    moonMesh.scale.setScalar(moonR)
    moonMesh.position.set(moonDist, 0, 0)
    moonPivot.add(moonMesh)

    root.add(pRoot)
    planets.push({
      root: pRoot,
      mesh,
      moonPivot,
      moonMesh,
      look,
      center,
      radius,
      orbitRadius: lm.orbitRadius,
      lightW,
      lightV,
      projectIndex: idx,
      spin: 0.045 + (idx % 3) * 0.014,
      moonSpeed: (0.16 + (idx % 3) * 0.05) * side,
      hasRing,
      ringInner: inner,
      ringOuter: outer,
      ringQuat,
      belts: [],
      beltMat: null,
      beltSpeed: pal.wip ? 0.16 : 0.038,
      nearOrbit: false,
      boostState: { boost: 0, spinKick: 0 },
      activeAnim: null,
      baked: false,
      fadeIn: 0,
    })
  }

  // World-space EVA Crew Station hosting the cached NASA astronaut inside glowing holographic rings
  const evaLandmark = STAR_LANDMARKS.find((l) => l.kind === "eva")
  const evaGroup = new THREE.Group()
  let evaAstro: Astronaut | null = null
  const evaRingA = new THREE.Mesh(
    new THREE.TorusGeometry(2.35, 0.022, 8, 72),
    new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  )
  const evaRingB = new THREE.Mesh(
    new THREE.TorusGeometry(2.85, 0.016, 8, 72),
    new THREE.MeshBasicMaterial({
      color: 0xa78bfa,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  )
  disposableGeos.push(evaRingA.geometry, evaRingB.geometry)
  disposableMats.push(evaRingA.material, evaRingB.material)

  if (evaLandmark) {
    evaGroup.position.set(evaLandmark.pos[0], evaLandmark.pos[1], evaLandmark.pos[2])
    evaRingA.rotation.set(0.7, 0.4, 0)
    evaRingB.rotation.set(-0.5, 1.1, 0.4)
    evaGroup.add(evaRingA, evaRingB)

    const evaLight = new THREE.PointLight(0xe0f7ff, 5.5, 16, 1.6)
    evaLight.position.set(-2.5, 2.2, 3.0)
    evaGroup.add(evaLight)

    evaAstro = createAstronaut({ tether: true, shadows: false })
    evaAstro.root.scale.setScalar(1.35)
    evaGroup.add(evaAstro.root)
    root.add(evaGroup)
  }

  // Custom GLSL Black Hole Anomaly (Sagittarius Event Horizon)
  const bhLandmark = STAR_LANDMARKS.find((l) => l.kind === "blackhole")
  const bhGroup = new THREE.Group()
  const bhDiskMat = new THREE.ShaderMaterial({
    vertexShader: bhDiskVertex,
    fragmentShader: bhDiskFragment,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uInner: { value: 1.85 },
      uOuter: { value: 6.6 },
    },
  })
  const bhPhotonMat = new THREE.ShaderMaterial({
    vertexShader: bhPhotonVertex,
    fragmentShader: bhPhotonFragment,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } },
  })
  const bhEinsteinMat = new THREE.ShaderMaterial({
    vertexShader: bhEinsteinVertex,
    fragmentShader: bhEinsteinFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } },
  })
  const bhCoreMat = new THREE.MeshBasicMaterial({ color: 0x000000 })
  disposableMats.push(bhDiskMat, bhPhotonMat, bhEinsteinMat, bhCoreMat)

  const bhCoreGeo = new THREE.SphereGeometry(1.65, 40, 28)
  const bhPhotonGeo = new THREE.SphereGeometry(2.65, 44, 32)
  const bhDiskGeo = new THREE.RingGeometry(1.85, 6.6, mobile ? 72 : 128, 1)
  const bhEinsteinGeo = new THREE.PlaneGeometry(11.6, 11.6)
  disposableGeos.push(bhCoreGeo, bhPhotonGeo, bhDiskGeo, bhEinsteinGeo)

  const bhEinsteinMesh = new THREE.Mesh(bhEinsteinGeo, bhEinsteinMat)
  bhEinsteinMesh.renderOrder = 2

  if (bhLandmark) {
    bhGroup.position.set(bhLandmark.pos[0], bhLandmark.pos[1], bhLandmark.pos[2])

    const bhCore = new THREE.Mesh(bhCoreGeo, bhCoreMat)
    bhCore.renderOrder = 3
    const bhPhoton = new THREE.Mesh(bhPhotonGeo, bhPhotonMat)
    bhPhoton.renderOrder = 2
    const bhDisk = new THREE.Mesh(bhDiskGeo, bhDiskMat)
    bhDisk.rotation.set(-1.24, 0.18, 0.28)
    bhDisk.renderOrder = 1

    bhGroup.add(bhCore, bhPhoton, bhDisk, bhEinsteinMesh)
    root.add(bhGroup)
  }

  let nextBakeIndex = 0
  let kitRequested = false
  const lookZero = { x: 0, y: 0 }

  const attachPlanetKit = (kit: PlanetKit) => {
    if (disposed) return
    const shardsPerVariant = mobile ? 20 : 46
    for (const p of planets) {
      const meta = getPlanetTextureUrls(p.projectIndex, mobile)
      p.moonMesh.geometry = meta.moonStyle === "icy" ? kit.moonIcy : kit.moonRocky

      const proj = projects[p.projectIndex]
      if (!p.hasRing || !proj || p.belts.length > 0) continue
      const pal = proj.planet.palette
      const beltMat = createRingBeltMaterial(pal, p.center, p.radius, p.lightW)
      beltMat.uniforms.uOpacity.value = 0
      p.beltMat = beltMat
      disposableMats.push(beltMat)

      for (let v = 0; v < kit.ringShards.length; v++) {
        const inst = new THREE.InstancedMesh(kit.ringShards[v], beltMat, shardsPerVariant)
        inst.quaternion.copy(p.ringQuat)
        for (let k = 0; k < shardsPerVariant; k++) {
          const ang = Math.random() * Math.PI * 2
          let u = Math.random()
          // Respect the Cassini division so boulders never float inside the clean gap
          if (Math.abs(u - 0.58) < 0.055) u = u < 0.58 ? 0.48 : 0.68
          const rr = p.ringInner + u * (p.ringOuter - p.ringInner)
          const thickness = (Math.random() - 0.5) * p.radius * 0.045
          dummy.position.set(Math.cos(ang) * rr, Math.sin(ang) * rr, thickness)
          dummy.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28)
          const sc = p.radius * (0.0055 + Math.pow(Math.random(), 2.3) * 0.015)
          dummy.scale.set(sc, sc * (0.68 + Math.random() * 0.5), sc * (0.72 + Math.random() * 0.5))
          dummy.updateMatrix()
          inst.setMatrixAt(k, dummy.matrix)
        }
        inst.instanceMatrix.needsUpdate = true
        p.root.add(inst)
        p.belts.push(inst)
      }
    }
  }

  return {
    root,
    getBakeProgress: () => (planets.length === 0 ? 1 : nextBakeIndex / planets.length),
    update: (camera, time, dt, visibility, allowBake = true) => {
      if (disposed) return
      const vis = Math.min(1, Math.max(0, visibility))
      root.visible = vis > 0.005
      if (!root.visible) return

      if (allowBake && !kitRequested) {
        kitRequested = true
        loadPlanetKit().then((kit) => {
          if (kit && !disposed) attachPlanetKit(kit)
        })
      }

      // Staggered lazy bake: strictly 1 planet per animation frame while Space Flight is active (aborts on early exit)
      if (canBakeNextPlanet(disposed, root.visible, allowBake, nextBakeIndex, planets.length)) {
        const entry = planets[nextBakeIndex]
        const proj = projects[entry.projectIndex]
        if (proj) {
          baker.bake(entry.look, proj.planet.palette, entry.projectIndex)
          entry.baked = true
        }
        nextBakeIndex++
      }

      for (let i = 0; i < planets.length; i++) {
        const p = planets[i]
        p.lightV.copy(p.lightW).transformDirection(camera.matrixWorldInverse).normalize()
        p.look.setTime(time)
        if (p.baked) {
          p.fadeIn = Math.min(1, p.fadeIn + Math.max(0.016, dt) * 2.8)
        }
        const op = vis * p.fadeIn
        p.look.setOpacity(op)

        // anime.js v4 orbital proximity response (atmosphere swell, ring glint, subtle rotational settle)
        if (!reduce) {
          const dist = camera.position.distanceTo(p.center)
          const prox = stepOrbitProximity(p.nearOrbit, dist, p.orbitRadius * 1.42, p.orbitRadius * 1.85)
          p.nearOrbit = prox.near
          if (prox.entered) {
            p.activeAnim?.cancel()
            const tl = createTimeline()
            tl.add(p.boostState, { boost: 0.72, spinKick: 0.22, duration: 340, ease: "outQuad" }, 0).add(
              p.boostState,
              { boost: 0.18, spinKick: 0, duration: 900, ease: "outExpo" },
              340,
            )
            p.activeAnim = tl
          } else if (prox.exited) {
            p.activeAnim?.cancel()
            p.activeAnim = animate(p.boostState, { boost: 0, spinKick: 0, duration: 520, ease: "outExpo" })
          }
        }
        p.look.setBoost(p.boostState.boost)
        if (p.beltMat) {
          p.beltMat.uniforms.uOpacity.value = op
          p.beltMat.uniforms.uBoost.value = p.boostState.boost
        }

        if (!reduce) {
          p.mesh.rotation.y += dt * (p.spin + p.boostState.spinKick)
          p.moonPivot.rotation.y += dt * p.moonSpeed
          p.moonMesh.rotation.y += dt * 0.22
          for (let b = 0; b < p.belts.length; b++) {
            p.belts[b].rotation.z += dt * p.beltSpeed
          }
        }
      }

      if (evaAstro) {
        evaAstro.update(time, reduce ? 0 : dt, lookZero)
        evaRingA.material.opacity = 0.48 * vis
        evaRingB.material.opacity = 0.34 * vis
        if (!reduce) {
          evaRingA.rotation.z += dt * 0.26
          evaRingB.rotation.z -= dt * 0.19
        }
      }

      if (bhLandmark) {
        bhDiskMat.uniforms.uTime.value = time
        bhDiskMat.uniforms.uOpacity.value = vis
        bhPhotonMat.uniforms.uTime.value = time
        bhPhotonMat.uniforms.uOpacity.value = vis
        bhEinsteinMat.uniforms.uTime.value = time
        bhEinsteinMat.uniforms.uOpacity.value = vis
        bhEinsteinMesh.quaternion.copy(camera.quaternion)
      }
    },
    dispose: () => {
      disposed = true
      baker.dispose()
      for (const p of planets) {
        p.activeAnim?.cancel()
        p.activeAnim = null
        p.look.dispose()
      }
      planets.length = 0
      for (const g of disposableGeos) {
        if (!g.userData.sharedPlanetKit) g.dispose()
      }
      for (const m of disposableMats) m.dispose()
      if (evaAstro) {
        evaAstro.root.traverse((o) => {
          if (o.userData.sharedSuit) return
          const mesh = o as THREE.Mesh
          if (mesh.geometry) mesh.geometry.dispose()
          const mat = mesh.material as THREE.Material | THREE.Material[] | undefined
          for (const x of Array.isArray(mat) ? mat : mat ? [mat] : []) x.dispose()
        })
      }
      root.clear()
    },
  }
}
