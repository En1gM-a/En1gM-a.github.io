import test from "node:test"
import assert from "node:assert/strict"
import {
  canBakeNextPlanet,
  canBeginCanvasDrag,
  computePilotExitLifecycle,
  computeVoyageAudioPolicy,
  formatBoostLabel,
  getLandmarkMarkerState,
  shouldInterceptFlightKey,
} from "../src/three/flightGuards.ts"

test("Fix #1 (Voyage audio guard): blocks Voyage audio while pilot is active and restores it on pilot exit inside Voyage", () => {
  assert.equal(computeVoyageAudioPolicy(true, true, 0.9).allowVoyageApply, false)
  assert.equal(computeVoyageAudioPolicy(false, true, 0.9).allowVoyageApply, true)
  assert.equal(computeVoyageAudioPolicy(false, true, 0.9).restoreVoyageOnStop, true)
  assert.equal(computeVoyageAudioPolicy(false, true, 0.0).restoreVoyageOnStop, false)
  assert.equal(computeVoyageAudioPolicy(false, false, 0.9).restoreVoyageOnStop, false)
})

test("Fix #1 & #3 (App exit lifecycle): preserves pre-pilot dim/paused state and keeps scroll held during Black Hole plunge", () => {
  // Normal exit back to #projects restores scroll & pre-pilot dim/paused instead of clobbering to 1/false
  const backToProjects = computePilotExitLifecycle({
    falling: false,
    targetSection: null,
    savedScrollY: 4200,
    savedDim: 0,
    savedPaused: true,
  })
  assert.equal(backToProjects.releaseScrollHold, true)
  assert.equal(backToProjects.restoreScroll, true)
  assert.equal(backToProjects.restoreDim, 0)
  assert.equal(backToProjects.restorePaused, true)

  // Exiting into Black Hole plunge must NOT call holdScroll(false) (BlackHole owns scroll lock!)
  const intoBlackHole = computePilotExitLifecycle({
    falling: true,
    targetSection: null,
    savedScrollY: 4200,
    savedDim: 0,
    savedPaused: true,
  })
  assert.equal(intoBlackHole.releaseScrollHold, false)
  assert.equal(intoBlackHole.restoreScroll, false)

  // Jumping to #about or #contact from an inspect card forces galaxy active & full dim
  const toAbout = computePilotExitLifecycle({
    falling: false,
    targetSection: "about",
    savedScrollY: 4200,
    savedDim: 0,
    savedPaused: true,
  })
  assert.equal(toAbout.releaseScrollHold, true)
  assert.equal(toAbout.restoreDim, 1)
  assert.equal(toAbout.restorePaused, false)
})

test("Fix #2 (Mid-bake early exit): aborts planet baking immediately when allowBake is false during exit fade", () => {
  assert.equal(canBakeNextPlanet(false, true, true, 2, 6), true)
  assert.equal(canBakeNextPlanet(false, true, false, 2, 6), false)
  assert.equal(canBakeNextPlanet(true, true, true, 2, 6), false)
  assert.equal(canBakeNextPlanet(false, false, true, 2, 6), false)
  assert.equal(canBakeNextPlanet(false, true, true, 6, 6), false)
})

test("Fix #4 (Keyboard button safety): never hijacks Space or Enter when a HUD button or link has focus", () => {
  assert.equal(
    shouldInterceptFlightKey({
      key: " ",
      code: "Space",
      isEditable: false,
      isInteractiveButton: true,
      hasLockCandidate: true,
      hasLockedOrbit: false,
    }),
    false,
  )
  assert.equal(
    shouldInterceptFlightKey({
      key: "Enter",
      code: "Enter",
      isEditable: false,
      isInteractiveButton: true,
      hasLockCandidate: true,
      hasLockedOrbit: false,
    }),
    false,
  )
  // On open canvas, Space triggers boost and Enter locks orbit candidate
  assert.equal(
    shouldInterceptFlightKey({
      key: " ",
      code: "Space",
      isEditable: false,
      isInteractiveButton: false,
      hasLockCandidate: false,
      hasLockedOrbit: false,
    }),
    true,
  )
  assert.equal(
    shouldInterceptFlightKey({
      key: "Enter",
      code: "Enter",
      isEditable: false,
      isInteractiveButton: false,
      hasLockCandidate: true,
      hasLockedOrbit: false,
    }),
    true,
  )
})

test("Fix #5 (Off-screen marker a11y): removes hidden or locked markers from Tab order and hides visibility", () => {
  const hidden = getLandmarkMarkerState({ visible: false, locked: false, x: 0.5, y: 0.5 })
  assert.equal(hidden.show, false)
  assert.equal(hidden.visibility, "hidden")
  assert.equal(hidden.tabIndex, -1)
  assert.equal(hidden.ariaHidden, "true")

  const locked = getLandmarkMarkerState({ visible: true, locked: true, x: 0.5, y: 0.5 })
  assert.equal(locked.show, false)
  assert.equal(locked.tabIndex, -1)

  const visible = getLandmarkMarkerState({ visible: true, locked: false, x: 0.5, y: 0.5 })
  assert.equal(visible.show, true)
  assert.equal(visible.visibility, "visible")
  assert.equal(visible.tabIndex, 0)
  assert.equal(visible.ariaHidden, "false")
})

test("Fix #6 (Boost readout width): compact boost label fits cleanly inside 44px readout without overflow", () => {
  const burn = formatBoostLabel(true, 0.72)
  assert.ok(burn.length <= 5, `boost active label "${burn}" is too wide`)
  assert.equal(formatBoostLabel(false, 1), "100%")
  assert.equal(formatBoostLabel(false, 0.42), "42%")
})

test("Fix #7 (Drag button guard): starts canvas steering only on primary mouse button outside HUD controls", () => {
  assert.equal(canBeginCanvasDrag({ pointerType: "mouse", button: 0, onInteractive: false }), true)
  assert.equal(canBeginCanvasDrag({ pointerType: "mouse", button: 2, onInteractive: false }), false)
  assert.equal(canBeginCanvasDrag({ pointerType: "mouse", button: 1, onInteractive: false }), false)
  assert.equal(canBeginCanvasDrag({ pointerType: "touch", button: 0, onInteractive: false }), false)
  assert.equal(canBeginCanvasDrag({ pointerType: "mouse", button: 0, onInteractive: true }), false)
})
