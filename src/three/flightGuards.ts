/**
 * Pure guard and policy helpers shared across Space Flight engine, audio, HUD, and App lifecycle.
 * Kept DOM/WebGL-free so every edge case from code review is directly unit-tested under Node.
 */

export type VoyageAudioPolicy = {
  allowVoyageApply: boolean
  restoreVoyageOnStop: boolean
}

export function computeVoyageAudioPolicy(
  pilotActive: boolean,
  enabled: boolean,
  voyageInside: number,
): VoyageAudioPolicy {
  return {
    allowVoyageApply: !pilotActive && enabled,
    restoreVoyageOnStop: enabled && voyageInside > 0.02,
  }
}

export type PilotExitInput = {
  falling: boolean
  targetSection: string | null
  savedScrollY: number
  savedDim: number
  savedPaused: boolean
}

export type PilotExitPlan = {
  releaseScrollHold: boolean
  restoreScroll: boolean
  restoreDim: number
  restorePaused: boolean
}

export function computePilotExitLifecycle(input: PilotExitInput): PilotExitPlan {
  if (input.falling) {
    // BlackHole owns scroll lock & dim restoration once plunge begins
    return {
      releaseScrollHold: false,
      restoreScroll: false,
      restoreDim: 1,
      restorePaused: false,
    }
  }
  if (input.targetSection) {
    return {
      releaseScrollHold: true,
      restoreScroll: true,
      restoreDim: 1,
      restorePaused: false,
    }
  }
  return {
    releaseScrollHold: true,
    restoreScroll: true,
    restoreDim: input.savedDim,
    restorePaused: input.savedPaused,
  }
}

export function canBakeNextPlanet(
  disposed: boolean,
  visible: boolean,
  allowBake: boolean,
  nextBakeIndex: number,
  totalPlanets: number,
): boolean {
  return !disposed && visible && allowBake && nextBakeIndex < totalPlanets
}

export type FlightKeyContext = {
  key: string
  code: string
  isEditable: boolean
  isInteractiveButton: boolean
  hasLockCandidate: boolean
  hasLockedOrbit: boolean
}

export function shouldInterceptFlightKey(ctx: FlightKeyContext): boolean {
  if (ctx.isEditable) return false
  if (ctx.code === "Space" && ctx.isInteractiveButton) return false
  if (ctx.key === "Enter") {
    if (ctx.isInteractiveButton) return false
    return ctx.hasLockCandidate && !ctx.hasLockedOrbit
  }
  return true
}

export type LandmarkMarkerState = {
  show: boolean
  visibility: "visible" | "hidden"
  tabIndex: 0 | -1
  ariaHidden: "false" | "true"
}

export function getLandmarkMarkerState({
  visible,
  locked,
  x,
  y,
}: {
  visible: boolean
  locked: boolean
  x: number
  y: number
}): LandmarkMarkerState {
  const inBounds = x >= 0.04 && x <= 0.96 && y >= 0.06 && y <= 0.94
  const show = visible && !locked && inBounds
  return {
    show,
    visibility: show ? "visible" : "hidden",
    tabIndex: show ? 0 : -1,
    ariaHidden: show ? "false" : "true",
  }
}

export function formatBoostLabel(boosting: boolean, boostEnergy: number): string {
  if (boosting) return "BURN"
  return `${Math.round(Math.min(1, Math.max(0, boostEnergy)) * 100)}%`
}

export function canBeginCanvasDrag({
  pointerType,
  button,
  onInteractive,
}: {
  pointerType: string
  button: number
  onInteractive: boolean
}): boolean {
  return pointerType !== "touch" && button === 0 && !onInteractive
}

/**
 * Clamp projected 3D landmark marker coordinates inside safe viewport padding
 * so centered HUD badges never clip past screen edges or under cockpit bars.
 */
export function clampMarkerPosition(
  normX: number,
  normY: number,
  width: number,
  height: number,
  padX = 112,
  padTop = 74,
  padBottom = 96,
): { x: number; y: number } {
  const safeX = Math.min(padX, width * 0.3)
  const safeTop = Math.min(padTop, height * 0.35)
  const safeBottom = Math.min(padBottom, height * 0.35)
  const x = Math.min(width - safeX, Math.max(safeX, normX * width))
  const y = Math.min(height - safeBottom, Math.max(safeTop, normY * height))
  return { x, y }
}
