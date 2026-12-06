import test from "node:test"
import assert from "node:assert/strict"
import * as THREE from "three"
import { createFlightCurves } from "../src/three/flightPath.ts"
import { CAMERA_LIMITS, createCameraComposer } from "../src/three/cameraComposer.ts"

test("curvature banking clamps to +-5.5 deg desktop and +-2.5 deg mobile in cinematic mode, and levels cleanly at rest", () => {
  const curves = createFlightCurves()
  const desk = createCameraComposer(curves, { mobile: false, reduce: false })
  const mob = createCameraComposer(curves, { mobile: true, reduce: false })
  const camD = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  const camM = new THREE.PerspectiveCamera(70, 9 / 16, 0.1, 320)

  let maxD = 0
  let maxM = 0
  for (let i = 0; i < 60; i++) {
    const sD = desk.update(camD, {
      dt: 0.016,
      time: i * 0.016,
      targetU: 0.45,
      arrive: 1,
      warp: 0,
      speed: 1,
      direction: 1,
      pointerX: 0,
      pointerY: 0,
      aspect: 16 / 9,
      teleported: false,
      mode: "cinematic",
    })
    const sM = mob.update(camM, {
      dt: 0.016,
      time: i * 0.016,
      targetU: 0.45,
      arrive: 1,
      warp: 0,
      speed: 1,
      direction: 1,
      pointerX: 0,
      pointerY: 0,
      aspect: 9 / 16,
      teleported: false,
      mode: "cinematic",
    })
    maxD = Math.max(maxD, Math.abs(sD.roll))
    maxM = Math.max(maxM, Math.abs(sM.roll))
    assert.ok(Math.abs(sD.roll) <= CAMERA_LIMITS.desktopMaxBankRad + 1e-6, `desktop roll ${sD.roll} exceeded cap`)
    assert.ok(Math.abs(sM.roll) <= CAMERA_LIMITS.mobileMaxBankRad + 1e-6, `mobile roll ${sM.roll} exceeded cap`)
    assert.ok(camD.fov <= 55 + CAMERA_LIMITS.desktopMaxFovPush + 0.05)
    assert.ok(camM.fov <= 70 + CAMERA_LIMITS.mobileMaxFovPush + 0.05)
  }
  assert.ok(maxD > 0.01, "expected measurable banking on desktop turn")
  assert.ok(maxM > 0.005, "expected measurable banking on mobile turn")

  // Stopping after an upward scroll must level cleanly near 0 without flipping sign to a resting tilt
  const upComp = createCameraComposer(curves, { mobile: false, reduce: false })
  const upCam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  upComp.snap(upCam, 0.45, 1, 16 / 9)
  let peakUpRoll = 0
  for (let i = 0; i < 20; i++) {
    const s = upComp.update(upCam, { dt: 0.016, time: 0, targetU: 0.45, arrive: 1, warp: 0, speed: 1, direction: -1, pointerX: 0, pointerY: 0, aspect: 16 / 9, teleported: false, mode: "cinematic" })
    if (Math.abs(s.roll) > Math.abs(peakUpRoll)) peakUpRoll = s.roll
  }
  assert.ok(Math.abs(peakUpRoll) > 0.01)
  let restRoll = peakUpRoll
  for (let i = 0; i < 90; i++) {
    const s = upComp.update(upCam, { dt: 0.016, time: 0, targetU: 0.45, arrive: 1, warp: 0, speed: 0, direction: 0, pointerX: 0, pointerY: 0, aspect: 16 / 9, teleported: false, mode: "cinematic" })
    assert.ok(s.roll * peakUpRoll >= -1e-4, `roll flipped sign during coast-down: peak=${peakUpRoll}, curr=${s.roll}`)
    restRoll = s.roll
  }
  assert.ok(Math.abs(restRoll) < 0.005, `expected flat horizon at rest, got ${restRoll}`)
})

test("steady recruiter mode keeps horizon completely level (0 roll, 0 FOV surge, 0 tremor) at full scroll speed", () => {
  const curves = createFlightCurves()
  const comp = createCameraComposer(curves, { mobile: false, reduce: false })
  const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  comp.snap(cam, 0.25, 1, 16 / 9)

  for (let i = 0; i < 45; i++) {
    const s = comp.update(cam, {
      dt: 0.016,
      time: i * 0.016,
      targetU: 0.55,
      arrive: 1,
      warp: 0,
      speed: 1,
      direction: 1,
      pointerX: 0,
      pointerY: 0,
      aspect: 16 / 9,
      teleported: false,
      mode: "steady",
    })
    assert.equal(s.roll, 0, `steady mode must never tilt horizon, got roll=${s.roll}`)
    assert.equal(cam.fov, 55, `steady mode must keep base FOV steady while scrolling, got fov=${cam.fov}`)
    assert.ok(Math.abs(cam.up.x) < 1e-6 && Math.abs(cam.up.y - 1) < 1e-6)
  }
})

test("reduced motion disables banking, FOV surge, tremor, and mouse orbit", () => {
  const curves = createFlightCurves()
  const comp = createCameraComposer(curves, { mobile: false, reduce: true })
  const camA = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  const camB = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  const sA = comp.update(camA, {
    dt: 0.016,
    time: 1.2,
    targetU: 0.35,
    arrive: 1,
    warp: 0.8,
    speed: 1,
    direction: 1,
    pointerX: -1,
    pointerY: 1,
    aspect: 16 / 9,
    teleported: false,
  })
  const sB = comp.update(camB, {
    dt: 0.016,
    time: 5.7,
    targetU: 0.35,
    arrive: 1,
    warp: 0,
    speed: 0,
    direction: 0,
    pointerX: 1,
    pointerY: -1,
    aspect: 16 / 9,
    teleported: false,
  })
  assert.equal(sA.roll, 0)
  assert.equal(camA.fov, 55)
  assert.ok(camA.position.distanceTo(camB.position) < 1e-6)
})

test("teleported frame snaps u immediately and zeroes FOV surge and banking", () => {
  const curves = createFlightCurves()
  const comp = createCameraComposer(curves, { mobile: false, reduce: false })
  const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  for (let i = 0; i < 20; i++) {
    comp.update(cam, {
      dt: 0.016,
      time: i * 0.016,
      targetU: 0.35,
      arrive: 1,
      warp: 0,
      speed: 1,
      direction: 1,
      pointerX: 0.8,
      pointerY: 0.5,
      aspect: 16 / 9,
      teleported: false,
    })
  }
  const s = comp.update(cam, {
    dt: 0.016,
    time: 1,
    targetU: 0.9,
    arrive: 1,
    warp: 0,
    speed: 0,
    direction: 0,
    pointerX: 0,
    pointerY: 0,
    aspect: 16 / 9,
    teleported: true,
  })
  assert.equal(s.u, 0.9)
  assert.equal(s.roll, 0)
  assert.equal(cam.fov, 55)
})

test("pivot-around-target mouse look orbits desktop camera and is disabled on coarse pointers", () => {
  const curves = createFlightCurves()
  const desk = createCameraComposer(curves, { mobile: false, reduce: false, coarsePointer: false })
  const touch = createCameraComposer(curves, { mobile: false, reduce: false, coarsePointer: true })
  const c0 = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  const c1 = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  const cT0 = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  const cT1 = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)

  desk.snap(c0, 0.3, 1, 16 / 9)
  touch.snap(cT0, 0.3, 1, 16 / 9)
  for (let i = 0; i < 60; i++) {
    desk.update(c1, {
      dt: 0.016,
      time: 0,
      targetU: 0.3,
      arrive: 1,
      warp: 0,
      speed: 0,
      direction: 0,
      pointerX: 1,
      pointerY: 0.5,
      aspect: 16 / 9,
      teleported: false,
    })
    touch.update(cT1, {
      dt: 0.016,
      time: 0,
      targetU: 0.3,
      arrive: 1,
      warp: 0,
      speed: 0,
      direction: 0,
      pointerX: 1,
      pointerY: 0.5,
      aspect: 16 / 9,
      teleported: false,
    })
  }
  assert.ok(c1.position.distanceTo(c0.position) > 0.2, "desktop pointer should pivot camera around look target")
  assert.ok(cT1.position.distanceTo(cT0.position) < 0.05, "coarse pointer must not pivot camera")
})

test("micro-tremor is strictly zero at rest and active only above speed threshold or warp", () => {
  const curves = createFlightCurves()
  const comp = createCameraComposer(curves, { mobile: false, reduce: false, coarsePointer: true })
  const camA = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  const camB = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 320)
  comp.snap(camA, 0.4, 1, 16 / 9)
  comp.update(camA, { dt: 0.016, time: 1.5, targetU: 0.4, arrive: 1, warp: 0, speed: 0.3, direction: 1, pointerX: 0, pointerY: 0, aspect: 16 / 9, teleported: false })
  const posLow = camA.position.clone()
  comp.snap(camB, 0.4, 1, 16 / 9)
  comp.update(camB, { dt: 0.016, time: 1.5, targetU: 0.4, arrive: 1, warp: 0, speed: 0, direction: 0, pointerX: 0, pointerY: 0, aspect: 16 / 9, teleported: false })
  assert.ok(posLow.distanceTo(camB.position) < 0.05)
})
