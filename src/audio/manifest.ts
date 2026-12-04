import liftoffOgg from "../media/audio/liftoff.ogg"
import liftoffMp3 from "../media/audio/liftoff.mp3"
import singularityOgg from "../media/audio/singularity.ogg"
import singularityMp3 from "../media/audio/singularity.mp3"
import bigbangOgg from "../media/audio/bigbang.ogg"
import bigbangMp3 from "../media/audio/bigbang.mp3"
import spaceBedOgg from "../media/audio/space-bed.ogg"
import spaceBedMp3 from "../media/audio/space-bed.mp3"

import decryptOgg from "../media/audio/decrypt.ogg"
import decryptMp3 from "../media/audio/decrypt.mp3"
import settleOgg from "../media/audio/settle.ogg"
import settleMp3 from "../media/audio/settle.mp3"
import warpJumpOgg from "../media/audio/warp-jump.ogg"
import warpJumpMp3 from "../media/audio/warp-jump.mp3"
import warpCruiseOgg from "../media/audio/warp-cruise.ogg"
import warpCruiseMp3 from "../media/audio/warp-cruise.mp3"
import planetLockOgg from "../media/audio/planet-lock.ogg"
import planetLockMp3 from "../media/audio/planet-lock.mp3"
import inspectInOgg from "../media/audio/inspect-in.ogg"
import inspectInMp3 from "../media/audio/inspect-in.mp3"
import inspectOutOgg from "../media/audio/inspect-out.ogg"
import inspectOutMp3 from "../media/audio/inspect-out.mp3"
import orbitToneOgg from "../media/audio/orbit-tone.ogg"
import orbitToneMp3 from "../media/audio/orbit-tone.mp3"
import cardFlipOgg from "../media/audio/card-flip.ogg"
import cardFlipMp3 from "../media/audio/card-flip.mp3"
import outpostTxOgg from "../media/audio/outpost-tx.ogg"
import outpostTxMp3 from "../media/audio/outpost-tx.mp3"
import uiTickOgg from "../media/audio/ui-tick.ogg"
import uiTickMp3 from "../media/audio/ui-tick.mp3"
import uiConfirmOgg from "../media/audio/ui-confirm.ogg"
import uiConfirmMp3 from "../media/audio/ui-confirm.mp3"
import shockwaveOgg from "../media/audio/shockwave.ogg"
import shockwaveMp3 from "../media/audio/shockwave.mp3"
import portraitDustOgg from "../media/audio/portrait-dust.ogg"
import portraitDustMp3 from "../media/audio/portrait-dust.mp3"
import spaceGlideOgg from "../media/audio/space-glide.ogg"
import spaceGlideMp3 from "../media/audio/space-glide.mp3"

import planetSugboOgg from "../media/audio/planet-sugbo.ogg"
import planetSugboMp3 from "../media/audio/planet-sugbo.mp3"
import planetVoltaOgg from "../media/audio/planet-volta.ogg"
import planetVoltaMp3 from "../media/audio/planet-volta.mp3"
import planetCalendraOgg from "../media/audio/planet-calendra.ogg"
import planetCalendraMp3 from "../media/audio/planet-calendra.mp3"
import planetEchoOgg from "../media/audio/planet-echo.ogg"
import planetEchoMp3 from "../media/audio/planet-echo.mp3"
import planetIgnisOgg from "../media/audio/planet-ignis.ogg"
import planetIgnisMp3 from "../media/audio/planet-ignis.mp3"
import planetMedicaOgg from "../media/audio/planet-medica.ogg"
import planetMedicaMp3 from "../media/audio/planet-medica.mp3"
import blackholePlungeOgg from "../media/audio/blackhole-plunge.ogg"
import blackholePlungeMp3 from "../media/audio/blackhole-plunge.mp3"
import blackholePinchOgg from "../media/audio/blackhole-pinch.ogg"
import blackholePinchMp3 from "../media/audio/blackhole-pinch.mp3"

export type SoundSpec = {
  ogg: string
  mp3: string
  tier: 1 | 2 | 3
  loop: boolean
  /** Calibrated mix trim (linear gain) based on earshot LUFS measurements */
  gain: number
  /** Measured peak time in seconds from file start */
  peakOffsetS?: number
}

export const SOUNDS = {
  // Tier 1: Critical pre-launch path (unified D-major intro + welcoming deep-space bed)
  liftoff: { ogg: liftoffOgg, mp3: liftoffMp3, tier: 1, loop: false, gain: 0.72, peakOffsetS: 0.12 },
  singularity: { ogg: singularityOgg, mp3: singularityMp3, tier: 1, loop: false, gain: 0.64, peakOffsetS: 1.88 },
  bigbang: { ogg: bigbangOgg, mp3: bigbangMp3, tier: 1, loop: false, gain: 0.78, peakOffsetS: 0.28 },
  "space-bed": { ogg: spaceBedOgg, mp3: spaceBedMp3, tier: 1, loop: true, gain: 0.56 },

  // Tier 2: Cohesive D-major transitions & restrained tactile UI
  decrypt: { ogg: decryptOgg, mp3: decryptMp3, tier: 2, loop: false, gain: 0.22 },
  settle: { ogg: settleOgg, mp3: settleMp3, tier: 2, loop: false, gain: 0.34 },
  "warp-jump": { ogg: warpJumpOgg, mp3: warpJumpMp3, tier: 2, loop: false, gain: 0.64, peakOffsetS: 0.47 },
  "warp-cruise": { ogg: warpCruiseOgg, mp3: warpCruiseMp3, tier: 2, loop: true, gain: 0.44 },
  "planet-lock": { ogg: planetLockOgg, mp3: planetLockMp3, tier: 2, loop: false, gain: 0.34 },
  "inspect-in": { ogg: inspectInOgg, mp3: inspectInMp3, tier: 2, loop: false, gain: 0.34 },
  "inspect-out": { ogg: inspectOutOgg, mp3: inspectOutMp3, tier: 2, loop: false, gain: 0.3 },
  "orbit-tone": { ogg: orbitToneOgg, mp3: orbitToneMp3, tier: 2, loop: false, gain: 0.26 },
  "card-flip": { ogg: cardFlipOgg, mp3: cardFlipMp3, tier: 2, loop: false, gain: 0.34 },
  "outpost-tx": { ogg: outpostTxOgg, mp3: outpostTxMp3, tier: 2, loop: false, gain: 0.32 },
  "ui-tick": { ogg: uiTickOgg, mp3: uiTickMp3, tier: 2, loop: false, gain: 0.3 },
  "ui-confirm": { ogg: uiConfirmOgg, mp3: uiConfirmMp3, tier: 2, loop: false, gain: 0.28 },
  shockwave: { ogg: shockwaveOgg, mp3: shockwaveMp3, tier: 2, loop: false, gain: 0.34 },
  "portrait-dust": { ogg: portraitDustOgg, mp3: portraitDustMp3, tier: 2, loop: true, gain: 0.5 },
  "space-glide": { ogg: spaceGlideOgg, mp3: spaceGlideMp3, tier: 2, loop: true, gain: 0.48 },

  // Tier 3: 6 bespoke D-major planetary atmospheres + Black Hole outro
  "planet-sugbo": { ogg: planetSugboOgg, mp3: planetSugboMp3, tier: 3, loop: true, gain: 0.54 },
  "planet-volta": { ogg: planetVoltaOgg, mp3: planetVoltaMp3, tier: 3, loop: true, gain: 0.5 },
  "planet-calendra": { ogg: planetCalendraOgg, mp3: planetCalendraMp3, tier: 3, loop: true, gain: 0.5 },
  "planet-echo": { ogg: planetEchoOgg, mp3: planetEchoMp3, tier: 3, loop: true, gain: 0.52 },
  "planet-ignis": { ogg: planetIgnisOgg, mp3: planetIgnisMp3, tier: 3, loop: true, gain: 0.52 },
  "planet-medica": { ogg: planetMedicaOgg, mp3: planetMedicaMp3, tier: 3, loop: true, gain: 0.54 },
  "blackhole-plunge": { ogg: blackholePlungeOgg, mp3: blackholePlungeMp3, tier: 3, loop: false, gain: 0.8, peakOffsetS: 2.48 },
  "blackhole-pinch": { ogg: blackholePinchOgg, mp3: blackholePinchMp3, tier: 3, loop: false, gain: 0.66, peakOffsetS: 1.38 },
} as const satisfies Record<string, SoundSpec>

export type SoundId = keyof typeof SOUNDS

export const TIER1_IDS: SoundId[] = ["liftoff", "singularity", "bigbang", "space-bed"]

export const TIER2_IDS: SoundId[] = [
  "decrypt",
  "settle",
  "warp-jump",
  "warp-cruise",
  "planet-lock",
  "inspect-in",
  "inspect-out",
  "orbit-tone",
  "card-flip",
  "outpost-tx",
  "ui-tick",
  "ui-confirm",
  "shockwave",
  "portrait-dust",
  "space-glide",
]

export const PLANET_SOUND_IDS: readonly SoundId[] = [
  "planet-sugbo",
  "planet-volta",
  "planet-calendra",
  "planet-echo",
  "planet-ignis",
  "planet-medica",
]

export const BLACKHOLE_SOUND_IDS: SoundId[] = ["blackhole-plunge", "blackhole-pinch"]
