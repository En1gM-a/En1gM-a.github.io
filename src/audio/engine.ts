import {
  BLACKHOLE_SOUND_IDS,
  PLANET_SOUND_IDS,
  SOUNDS,
  TIER1_IDS,
  TIER2_IDS,
  type SoundId,
} from "./manifest"
import { computeVoyageAudioPolicy } from "../three/flightGuards"

export type VoyageAudioState = {
  route: number
  warp: number
  inside: number
  inspecting: boolean
  wide: boolean
  dragVel?: number
}

export type PilotAudioState = {
  speed: number
  boosting: boolean
  warping: boolean
  nearestPlanetIndex: number
  planetProx: number
  planetPan: number
  inspecting: boolean
  blackHolePull: number
}

type ActiveVoice = {
  src: AudioBufferSourceNode
  gain: GainNode
}

type SeamlessLoop = {
  setRate: (rate: number, now: number, tau: number) => void
  stop: () => void
}

type PlanetChannel = {
  loop: SeamlessLoop
  filter: BiquadFilterNode
  panner: StereoPannerNode | null
  gain: GainNode
  active: boolean
}

type Listener = (enabled: boolean) => void

// Consonant D major 9 chord ratios across the 4 Skills orbits: D4, F#4, A4, E5
const ORBIT_RATIOS = [1.0, 1.25992, 1.49831, 2.24492]
const ORBIT_PANS = [-0.22, -0.07, 0.07, 0.22]
// Delicate D-major pentatonic ratios for crystalline asteroid portrait sparkles: D4, E4, F#4, A4, D5
const PORTRAIT_SPARKLE_RATIOS = [1.0, 1.12246, 1.25992, 1.49831, 2.0]

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

function detectOggVorbis(): boolean {
  if (typeof document === "undefined") return true
  try {
    const a = document.createElement("audio")
    return a.canPlayType('audio/ogg; codecs="vorbis"') !== ""
  } catch {
    return false
  }
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null
  const w = window as Window & { webkitAudioContext?: typeof AudioContext }
  return window.AudioContext ?? w.webkitAudioContext ?? null
}

class SpaceSoundEngine {
  private useOgg = detectOggVorbis()
  private ctx: AudioContext | null = null
  private enabled = false
  private online = false
  private listeners = new Set<Listener>()

  // Signal graph nodes
  private masterGain: GainNode | null = null
  private analyser: AnalyserNode | null = null
  private analyserBuf: Uint8Array<ArrayBuffer> | null = null

  private ambienceGain: GainNode | null = null
  private ambienceDuckGain: GainNode | null = null
  private ambienceVoyageGain: GainNode | null = null
  private ambienceFilter: BiquadFilterNode | null = null
  private ambienceLfo: OscillatorNode | null = null
  private ambienceLoop: SeamlessLoop | null = null
  private ambienceRunning = false

  private planetMasterGain: GainNode | null = null
  private planetChannels = new Map<number, PlanetChannel>()
  private pilotActive = false

  private warpGain: GainNode | null = null
  private warpFilter: BiquadFilterNode | null = null
  private warpLoop: SeamlessLoop | null = null
  private warpRunning = false

  private portraitGain: GainNode | null = null
  private portraitFilter: BiquadFilterNode | null = null
  private portraitPanner: StereoPannerNode | null = null
  private portraitLoop: SeamlessLoop | null = null
  private portraitRunning = false
  private portraitSparkleIdx = 0

  private glideGain: GainNode | null = null
  private glideFilter: BiquadFilterNode | null = null
  private glideLoop: SeamlessLoop | null = null
  private glideRunning = false
  private suppressGlideUntil = 0

  private sfxBus: GainNode | null = null

  // Progressive asset caches
  private rawCache = new Map<SoundId, ArrayBuffer>()
  private rawPending = new Map<SoundId, Promise<ArrayBuffer | null>>()
  private bufferCache = new Map<SoundId, AudioBuffer>()
  private decodePending = new Map<SoundId, Promise<AudioBuffer | null>>()
  private tier2Started = false
  private planetsStarted = false
  private blackHoleStarted = false

  // Choreography state
  private enableEpoch = 0
  private introEpoch = 0
  private blackHoleEpoch = 0
  private introVoices = new Set<ActiveVoice>()
  private introTimers: number[] = []
  private singularityBridgedUntil = 0
  private blackHoleVoice: ActiveVoice | null = null
  private suspendTimer = 0
  private visibilityBound = false
  private cooldowns = new Map<string, number>()

  // Latest Projects voyage state (replayed immediately if unmuted while in Projects)
  private voyageState: VoyageAudioState = {
    route: 0,
    warp: 0,
    inside: 0,
    inspecting: false,
    wide: true,
    dragVel: 0,
  }

  isEnabled(): boolean {
    return this.enabled
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private emit() {
    for (const fn of this.listeners) fn(this.enabled)
  }

  private urlFor(id: SoundId): string {
    return this.useOgg ? SOUNDS[id].ogg : SOUNDS[id].mp3
  }

  /** Fetch raw bytes without touching AudioContext (safe during #boot before user gesture) */
  private fetchRaw(id: SoundId): Promise<ArrayBuffer | null> {
    const cached = this.rawCache.get(id)
    if (cached) return Promise.resolve(cached)
    const inflight = this.rawPending.get(id)
    if (inflight) return inflight
    const p = fetch(this.urlFor(id))
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((buf) => {
        if (buf) this.rawCache.set(id, buf)
        this.rawPending.delete(id)
        return buf
      })
      .catch(() => {
        this.rawPending.delete(id)
        return null
      })
    this.rawPending.set(id, p)
    return p
  }

  /** Preload Tier 1 critical buffers during #boot with strict timeout cap (never creates AudioContext) */
  preloadTier1(timeoutMs = 2000): Promise<void> {
    const all = Promise.all(TIER1_IDS.map((id) => this.fetchRaw(id))).then(() => {})
    const cap = new Promise<void>((r) => window.setTimeout(r, timeoutMs))
    return Promise.race([all, cap])
  }

  preloadTier2(): void {
    if (!this.enabled || this.tier2Started) return
    this.tier2Started = true
    for (const id of TIER2_IDS) void this.ensureDecoded(id)
  }

  preloadPlanets(): void {
    if (!this.enabled || this.planetsStarted) return
    this.planetsStarted = true
    for (const id of PLANET_SOUND_IDS) {
      void this.ensureDecoded(id).then(() => {
        if (this.enabled && this.voyageState.inside > 0.02) {
          this.applyVoyageAudio()
        }
      })
    }
  }

  preloadBlackHole(): void {
    if (!this.enabled || this.blackHoleStarted) return
    this.blackHoleStarted = true
    for (const id of BLACKHOLE_SOUND_IDS) void this.ensureDecoded(id)
  }

  private ensureGraph(): AudioContext | null {
    if (this.ctx) return this.ctx
    const Ctor = getAudioContextCtor()
    if (!Ctor) return null
    try {
      const ctx = new Ctor()
      this.ctx = ctx

      const masterGain = ctx.createGain()
      masterGain.gain.setValueAtTime(1, ctx.currentTime)
      masterGain.connect(ctx.destination)
      this.masterGain = masterGain

      const comp = ctx.createDynamicsCompressor()
      comp.threshold.setValueAtTime(-10, ctx.currentTime)
      comp.knee.setValueAtTime(18, ctx.currentTime)
      comp.ratio.setValueAtTime(3, ctx.currentTime)
      comp.attack.setValueAtTime(0.008, ctx.currentTime)
      comp.release.setValueAtTime(0.22, ctx.currentTime)
      comp.connect(masterGain)

      const analyser = ctx.createAnalyser()
      analyser.fftSize = 128
      analyser.smoothingTimeConstant = 0.82
      comp.connect(analyser)
      this.analyser = analyser
      this.analyserBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount))

      // Deep-space ambience chain with slow breathing LFO filter
      const ambienceGain = ctx.createGain()
      ambienceGain.gain.setValueAtTime(0, ctx.currentTime)
      ambienceGain.connect(comp)
      this.ambienceGain = ambienceGain

      const ambienceVoyageGain = ctx.createGain()
      ambienceVoyageGain.gain.setValueAtTime(1, ctx.currentTime)
      ambienceVoyageGain.connect(ambienceGain)
      this.ambienceVoyageGain = ambienceVoyageGain

      const ambienceDuckGain = ctx.createGain()
      ambienceDuckGain.gain.setValueAtTime(1, ctx.currentTime)
      ambienceDuckGain.connect(ambienceVoyageGain)
      this.ambienceDuckGain = ambienceDuckGain

      const ambienceFilter = ctx.createBiquadFilter()
      ambienceFilter.type = "lowpass"
      ambienceFilter.frequency.setValueAtTime(2600, ctx.currentTime)
      ambienceFilter.Q.setValueAtTime(0.65, ctx.currentTime)
      ambienceFilter.connect(ambienceDuckGain)
      this.ambienceFilter = ambienceFilter

      const lfo = ctx.createOscillator()
      const lfoGain = ctx.createGain()
      lfo.type = "sine"
      lfo.frequency.setValueAtTime(0.055, ctx.currentTime)
      lfoGain.gain.setValueAtTime(480, ctx.currentTime)
      lfo.connect(lfoGain)
      lfoGain.connect(ambienceFilter.frequency)
      lfo.start()
      this.ambienceLfo = lfo

      // Planet master bus
      const planetMaster = ctx.createGain()
      planetMaster.gain.setValueAtTime(1, ctx.currentTime)
      planetMaster.connect(comp)
      this.planetMasterGain = planetMaster

      // Scroll-warp chain (Projects inter-planet travel)
      const warpGain = ctx.createGain()
      warpGain.gain.setValueAtTime(0, ctx.currentTime)
      warpGain.connect(comp)
      this.warpGain = warpGain

      const warpFilter = ctx.createBiquadFilter()
      warpFilter.type = "lowpass"
      warpFilter.frequency.setValueAtTime(320, ctx.currentTime)
      warpFilter.Q.setValueAtTime(1.1, ctx.currentTime)
      warpFilter.connect(warpGain)
      this.warpFilter = warpFilter

      // Portrait stardust swish chain (ParticlePortrait interactive rock/dust scatter)
      const portraitGain = ctx.createGain()
      portraitGain.gain.setValueAtTime(0, ctx.currentTime)
      const portraitPanner = this.createPanner(ctx, 0)
      if (portraitPanner) {
        portraitGain.connect(portraitPanner)
        portraitPanner.connect(comp)
      } else {
        portraitGain.connect(comp)
      }
      this.portraitGain = portraitGain
      this.portraitPanner = portraitPanner

      const portraitFilter = ctx.createBiquadFilter()
      portraitFilter.type = "lowpass"
      portraitFilter.frequency.setValueAtTime(720, ctx.currentTime)
      portraitFilter.Q.setValueAtTime(0.8, ctx.currentTime)
      portraitFilter.connect(portraitGain)
      this.portraitFilter = portraitFilter

      // Page scroll space-flight glide chain (silky cosmic drift outside Projects Voyage)
      const glideGain = ctx.createGain()
      glideGain.gain.setValueAtTime(0, ctx.currentTime)
      glideGain.connect(comp)
      this.glideGain = glideGain

      const glideFilter = ctx.createBiquadFilter()
      glideFilter.type = "lowpass"
      glideFilter.frequency.setValueAtTime(280, ctx.currentTime)
      glideFilter.Q.setValueAtTime(0.85, ctx.currentTime)
      glideFilter.connect(glideGain)
      this.glideFilter = glideFilter

      // SFX bus
      const sfxBus = ctx.createGain()
      sfxBus.gain.setValueAtTime(1, ctx.currentTime)
      sfxBus.connect(comp)
      this.sfxBus = sfxBus

      this.bindVisibility()
      return ctx
    } catch {
      return null
    }
  }

  /** Smoothly ramp an AudioParam by sampling its live value BEFORE cancelling prior schedules */
  private rampParam(param: AudioParam, target: number, durS: number) {
    const ctx = this.ctx
    if (!ctx) return
    const now = ctx.currentTime
    const cur = param.value
    param.cancelScheduledValues(now)
    param.setValueAtTime(cur, now)
    param.linearRampToValueAtTime(target, now + durS)
  }

  private bindVisibility() {
    if (this.visibilityBound || typeof document === "undefined") return
    this.visibilityBound = true
    document.addEventListener("visibilitychange", () => {
      const ctx = this.ctx
      const master = this.masterGain
      if (!ctx || !master) return
      if (document.hidden) {
        if (!this.enabled) {
          if (ctx.state === "running") void ctx.suspend()
          return
        }
        window.clearTimeout(this.suspendTimer)
        this.rampParam(master.gain, 0, 0.25)
        this.suspendTimer = window.setTimeout(() => {
          if (document.hidden && ctx.state === "running") void ctx.suspend()
        }, 280)
      } else if (this.enabled) {
        window.clearTimeout(this.suspendTimer)
        void ctx.resume().then(() => {
          if (!this.enabled || document.hidden) return
          this.rampParam(master.gain, 1, 0.45)
        })
      }
    })
  }

  private ensureDecoded(id: SoundId): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(id)
    if (cached) return Promise.resolve(cached)
    const inflight = this.decodePending.get(id)
    if (inflight) return inflight
    const ctx = this.ctx
    if (!ctx) return Promise.resolve(null)

    const p = this.fetchRaw(id)
      .then((raw) => {
        if (!raw || !this.ctx) return null
        // Clone ArrayBuffer before decodeAudioData detaches it
        return this.ctx.decodeAudioData(raw.slice(0))
      })
      .then((decoded) => {
        if (decoded) this.bufferCache.set(id, decoded)
        this.decodePending.delete(id)
        return decoded
      })
      .catch(() => {
        this.decodePending.delete(id)
        return null
      })
    this.decodePending.set(id, p)
    return p
  }

  /**
   * Starts an infinitely seamless loop:
   * - On OGG Vorbis (Chrome/Edge/Firefox): native sample-exact looping of our phase-locked circular master.
   * - On MP3 fallback (Safari/iOS): overlapping dual-voice equal-power crossfade scheduler that trims MP3
   *   encoder frame padding so loops never pause, dip, or click.
   */
  private createSeamlessLoop(ctx: AudioContext, buffer: AudioBuffer, dest: AudioNode): SeamlessLoop {
    if (this.useOgg || buffer.duration < 3.0) {
      const src = ctx.createBufferSource()
      src.buffer = buffer
      src.loop = true
      src.connect(dest)
      src.start()
      return {
        setRate: (rate, now, tau) => src.playbackRate.setTargetAtTime(rate, now, tau),
        stop: () => {
          try {
            src.stop()
            src.disconnect()
          } catch {
            // ignore
          }
        },
      }
    }

    // Safari MP3 fallback: AudioContext-clock-driven dual-voice overlap-add looper (zero seam & tab-sleep safe!)
    const inset = 0.045
    const playable = Math.max(2.0, buffer.duration - inset * 2)
    const xfade = Math.min(1.4, playable * 0.25)
    const stepS = playable - xfade
    let currentRate = 1.0
    let disposed = false
    let timer = 0
    let nextSpawnCtxTime = 0
    const active = new Set<{ src: AudioBufferSourceNode; gain: GainNode }>()

    const spawn = (fadeIn: boolean) => {
      if (disposed) return
      if (ctx.state !== "running") {
        timer = window.setTimeout(() => spawn(fadeIn), 250)
        return
      }
      const now = ctx.currentTime
      if (fadeIn && now < nextSpawnCtxTime - 0.08) {
        const waitMs = Math.max(80, (nextSpawnCtxTime - now - 0.04) * 1000)
        timer = window.setTimeout(() => spawn(true), waitMs)
        return
      }
      const startAt = fadeIn ? Math.max(now, nextSpawnCtxTime) : now
      const src = ctx.createBufferSource()
      src.buffer = buffer
      src.playbackRate.setValueAtTime(currentRate, startAt)
      const g = ctx.createGain()
      src.connect(g)
      g.connect(dest)

      const entry = { src, gain: g }
      active.add(entry)
      src.onended = () => {
        active.delete(entry)
        try {
          src.disconnect()
          g.disconnect()
        } catch {
          // ignore
        }
      }

      if (fadeIn) {
        g.gain.setValueAtTime(0.0001, startAt)
        g.gain.linearRampToValueAtTime(1, startAt + xfade)
      } else {
        g.gain.setValueAtTime(1, startAt)
      }
      const holdS = Math.max(0.25, stepS / Math.max(0.5, currentRate))
      g.gain.setValueAtTime(1, startAt + holdS)
      g.gain.linearRampToValueAtTime(0.0001, startAt + holdS + xfade)

      src.start(startAt, inset, playable)
      nextSpawnCtxTime = startAt + holdS
      timer = window.setTimeout(() => spawn(true), Math.max(200, (holdS - 0.1) * 1000))
    }

    spawn(false)

    return {
      setRate: (rate, now, tau) => {
        currentRate = rate
        for (const e of active) e.src.playbackRate.setTargetAtTime(rate, now, tau)
      },
      stop: () => {
        disposed = true
        window.clearTimeout(timer)
        for (const e of active) {
          try {
            e.src.stop()
            e.src.disconnect()
            e.gain.disconnect()
          } catch {
            // ignore
          }
        }
        active.clear()
      },
    }
  }

  private createPanner(ctx: AudioContext, pan: number): StereoPannerNode | null {
    if (typeof ctx.createStereoPanner !== "function") return null
    const p = ctx.createStereoPanner()
    p.pan.setValueAtTime(clamp(pan, -1, 1), ctx.currentTime)
    return p
  }

  /**
   * Synchronously creates & resumes AudioContext inside a trusted click/keydown gesture.
   * Safe to call from both Pad 39A "Launch with Audio" and Nav's audio toggle.
   */
  enableFromGesture(): boolean {
    const ctx = this.ensureGraph()
    if (!ctx) return false
    window.clearTimeout(this.suspendTimer)
    if (ctx.state !== "running") void ctx.resume()
    const wasEnabled = this.enabled
    this.enabled = true

    if (this.masterGain) {
      if (!wasEnabled && this.masterGain.gain.value > 0.95) {
        this.masterGain.gain.setValueAtTime(0.001, ctx.currentTime)
      }
      this.rampParam(this.masterGain.gain, 1, wasEnabled ? 0.08 : 0.32)
    }

    // Kick off decoding Tier 1 immediately
    for (const id of TIER1_IDS) void this.ensureDecoded(id)

    if (!wasEnabled) this.emit()
    return true
  }

  /** Explicitly mute or unmute site audio (safe from Nav toggle or Launch Silent) */
  setEnabled(next: boolean, fromNav = false): void {
    if (!next) {
      this.enabled = false
      this.enableEpoch++
      this.introEpoch++
      this.blackHoleEpoch++
      this.singularityBridgedUntil = 0
      window.clearTimeout(this.suspendTimer)
      this.clearIntroVoices(0.2)
      this.stopBlackHolePlunge(0.16)
      if (this.portraitGain) this.rampParam(this.portraitGain.gain, 0, 0.14)
      if (this.glideGain) this.rampParam(this.glideGain.gain, 0, 0.14)
      const ctx = this.ctx
      const master = this.masterGain
      if (ctx && master) {
        this.rampParam(master.gain, 0, 0.18)
        this.suspendTimer = window.setTimeout(() => {
          if (!this.enabled && ctx.state === "running") void ctx.suspend()
        }, 220)
      }
      this.emit()
      return
    }

    const ok = this.enableFromGesture()
    if (!ok) return
    if (fromNav) {
      this.preloadTier2()
      if (this.voyageState.inside > 0.02) this.preloadPlanets()
      void this.ensureDecoded("ui-tick").then(() => this.playUiTick())
      if (this.online) {
        void this.startSpaceBed(0.85)
        this.applyVoyageAudio()
      }
    }
  }

  toggleFromNav(): void {
    this.setEnabled(!this.enabled, true)
  }

  /** Lightweight RMS level 0..1 for Nav waveform visualization (0 CPU when muted) */
  getLevel(): number {
    if (!this.enabled || !this.analyser || !this.analyserBuf || !this.ctx || this.ctx.state !== "running") return 0
    this.analyser.getByteTimeDomainData(this.analyserBuf)
    let sum = 0
    for (let i = 0; i < this.analyserBuf.length; i++) {
      const v = (this.analyserBuf[i] - 128) / 128
      sum += v * v
    }
    const rms = Math.sqrt(sum / this.analyserBuf.length)
    return clamp(rms * 4.5, 0, 1)
  }

  private allowCooldown(key: string, ms: number): boolean {
    const now = performance.now()
    const prev = this.cooldowns.get(key) ?? 0
    if (now - prev < ms) return false
    this.cooldowns.set(key, now)
    return true
  }

  private duckAmbience(depthDb: number, holdS: number, releaseS: number) {
    const ctx = this.ctx
    const duck = this.ambienceDuckGain
    if (!ctx || !duck) return
    const target = Math.pow(10, depthDb / 20)
    const now = ctx.currentTime
    const cur = duck.gain.value
    duck.gain.cancelScheduledValues(now)
    duck.gain.setValueAtTime(cur, now)
    duck.gain.linearRampToValueAtTime(target, now + 0.14)
    duck.gain.setValueAtTime(target, now + 0.14 + holdS)
    duck.gain.linearRampToValueAtTime(1, now + 0.14 + holdS + releaseS)
  }

  private async startSpaceBed(fadeInS = 1.6): Promise<void> {
    if (!this.enabled || !this.ctx || !this.ambienceFilter || !this.ambienceGain) return
    const enEpoch = this.enableEpoch
    const buf = await this.ensureDecoded("space-bed")
    if (!buf || !this.enabled || enEpoch !== this.enableEpoch || !this.ctx || !this.ambienceFilter || !this.ambienceGain) return

    if (!this.ambienceRunning) {
      this.ambienceLoop = this.createSeamlessLoop(this.ctx, buf, this.ambienceFilter)
      this.ambienceRunning = true
    }

    const target = SOUNDS["space-bed"].gain
    if (this.ambienceGain.gain.value < target - 0.01) {
      this.rampParam(this.ambienceGain.gain, target, fadeInS)
    }
  }

  private async playOneShot(
    id: SoundId,
    opts?: {
      gainScale?: number
      rate?: number
      pan?: number
      offsetS?: number
      fadeInS?: number
      trackIntro?: boolean
      epoch?: number
      bhEpoch?: number
      onVoice?: (v: ActiveVoice) => void
    },
  ): Promise<void> {
    if (!this.enabled || !this.ctx || !this.sfxBus) return
    const enEpoch = this.enableEpoch
    const buf = await this.ensureDecoded(id)
    if (!buf || !this.enabled || enEpoch !== this.enableEpoch || !this.ctx || !this.sfxBus) return
    if (opts?.epoch !== undefined && opts.epoch !== this.introEpoch) return
    if (opts?.bhEpoch !== undefined && opts.bhEpoch !== this.blackHoleEpoch) return

    const ctx = this.ctx
    const src = ctx.createBufferSource()
    src.buffer = buf
    if (opts?.rate) src.playbackRate.setValueAtTime(opts.rate, ctx.currentTime)

    const targetGain = SOUNDS[id].gain * (opts?.gainScale ?? 1)
    const gain = ctx.createGain()
    if (opts?.fadeInS && opts.fadeInS > 0.002) {
      gain.gain.setValueAtTime(0.0001, ctx.currentTime)
      gain.gain.linearRampToValueAtTime(targetGain, ctx.currentTime + opts.fadeInS)
    } else {
      gain.gain.setValueAtTime(targetGain, ctx.currentTime)
    }

    if (opts?.pan !== undefined && Math.abs(opts.pan) > 0.005) {
      const panner = this.createPanner(ctx, opts.pan)
      if (panner) {
        src.connect(gain)
        gain.connect(panner)
        panner.connect(this.sfxBus)
      } else {
        src.connect(gain)
        gain.connect(this.sfxBus)
      }
    } else {
      src.connect(gain)
      gain.connect(this.sfxBus)
    }

    const voice: ActiveVoice = { src, gain }
    if (opts?.trackIntro) this.introVoices.add(voice)
    opts?.onVoice?.(voice)

    src.onended = () => {
      this.introVoices.delete(voice)
      if (this.blackHoleVoice === voice) this.blackHoleVoice = null
      try {
        src.disconnect()
        gain.disconnect()
      } catch {
        // already disconnected
      }
    }

    const offset = clamp(opts?.offsetS ?? 0, 0, Math.max(0, buf.duration - 0.05))
    src.start(ctx.currentTime, offset)
  }

  private clearIntroVoices(fadeS = 0.28) {
    this.introTimers.forEach((id) => window.clearTimeout(id))
    this.introTimers = []
    const ctx = this.ctx
    for (const v of this.introVoices) {
      if (ctx) {
        this.rampParam(v.gain.gain, 0, fadeS)
        try {
          v.src.stop(ctx.currentTime + fadeS + 0.03)
        } catch {
          // already stopped
        }
      }
    }
    this.introVoices.clear()
  }

  /* ------------------------------------------------ Launch → Big Bang Bridge */

  /** Fires on Pad 39A "Launch with Audio" click: ignition roar seamlessly hands off into violet singularity */
  playLiftoffToSingularity(): void {
    if (!this.enabled) return
    const epoch = ++this.introEpoch
    this.clearIntroVoices(0.1)
    // Suppress space bed until Hero settles so liftoff + Big Bang own the silence cleanly
    if (this.ambienceGain && this.ctx) {
      this.ambienceGain.gain.setValueAtTime(0, this.ctx.currentTime)
    }

    void this.playOneShot("liftoff", { trackIntro: true, epoch })

    // Singularity starts rising quietly beneath liftoff's D2+A2 tail at +150ms so its peak (1.85s)
    // lands right on STAGE.bang (~1.95s after click: 0.81s climb + 0.24s handoff + 0.90s spark)!
    this.singularityBridgedUntil = performance.now() + 2600
    const t = window.setTimeout(() => {
      if (!this.enabled || epoch !== this.introEpoch) return
      void this.playOneShot("singularity", { trackIntro: true, epoch })
    }, 150)
    this.introTimers.push(t)
  }

  /** Called by Hero / App for each Big Bang intro stage (-1..5) */
  onIntroStage(stage: number): void {
    if (stage >= 5) {
      this.online = true
      if (this.enabled) {
        void this.startSpaceBed(1.8)
        this.preloadTier2()
      }
      return
    }
    if (!this.enabled) return

    if (stage === 0) {
      // STAGE.spark: if we just came from Pad 39A liftoff OR BlackHole's pinch bridge, the singularity
      // swell is ALREADY climbing seamlessly into STAGE.bang!
      // Only on BlackHole's live-shader fallback (no pinch ring) do we fade in singularity smoothly.
      const bridged = performance.now() < this.singularityBridgedUntil
      this.singularityBridgedUntil = 0
      if (!bridged) {
        const epoch = ++this.introEpoch
        this.clearIntroVoices(0.2)
        if (this.ambienceGain) this.rampParam(this.ambienceGain.gain, 0, 0.45)
        void this.playOneShot("singularity", { offsetS: 0.9, fadeInS: 0.28, trackIntro: true, epoch })
      }
    } else if (stage === 1) {
      // STAGE.bang: silk-smooth 320ms crossfade out of singularity right into the Dmaj9 cosmic bloom
      const epoch = this.introEpoch
      this.clearIntroVoices(0.32)
      void this.playOneShot("bigbang", { trackIntro: true, epoch })
    } else if (stage === 2) {
      // STAGE.letters (KARL'S decrypts — delicate F#5/A5 starlight floating above Big Bang)
      void this.playOneShot("decrypt", { gainScale: 0.65, rate: 1.0, trackIntro: true, epoch: this.introEpoch })
    } else if (stage === 3) {
      // STAGE.decrypt (PORTFOLIO decrypts — matching consonant harmonic sparkle)
      void this.playOneShot("decrypt", { gainScale: 0.82, rate: 1.0, trackIntro: true, epoch: this.introEpoch })
    } else if (stage === 4) {
      // STAGE.settle: Big Bang's D2+A2+E3 chord tail melts seamlessly into space-bed over 2.4s!
      void this.playOneShot("settle", { trackIntro: true, epoch: this.introEpoch })
      void this.startSpaceBed(2.4)
    }
  }

  /** Cleanly fades active intro audio into space bed when user skips intro */
  skipIntro(): void {
    this.online = true
    this.singularityBridgedUntil = 0
    this.introEpoch++
    if (!this.enabled) return
    this.clearIntroVoices(0.32)
    if (this.ambienceDuckGain) this.rampParam(this.ambienceDuckGain.gain, 1, 0.45)
    void this.startSpaceBed(0.75)
    this.preloadTier2()
  }

  /** Called in reduced-motion mode when launching directly into Hero online with audio */
  enterOnlineDirect(): void {
    this.online = true
    if (!this.enabled) return
    void this.startSpaceBed(1.2)
    this.preloadTier2()
  }

  /* ------------------------------------------------ Transitions & Interactions */

  playWarpJump(): void {
    if (!this.enabled) return
    this.suppressGlideUntil = performance.now() + 1150
    this.setScrollFlight(0, 0)
    this.duckAmbience(-9, 0.6, 0.85)
    void this.playOneShot("warp-jump")
  }

  playPlanetLock(): void {
    if (!this.enabled || this.voyageState.inside < 0.25 || !this.allowCooldown("planet-lock", 360)) return
    void this.playOneShot("planet-lock")
  }

  playInspect(on: boolean): void {
    if (!this.enabled) return
    void this.playOneShot(on ? "inspect-in" : "inspect-out")
  }

  playOrbitTone(groupIndex: number): void {
    if (!this.enabled || !this.allowCooldown("orbit-tone", 180)) return
    const idx = clamp(groupIndex, 0, ORBIT_RATIOS.length - 1)
    void this.playOneShot("orbit-tone", { rate: ORBIT_RATIOS[idx], pan: ORBIT_PANS[idx] })
  }

  playCardFlip(): void {
    if (!this.enabled || !this.allowCooldown("card-flip", 180)) return
    void this.playOneShot("card-flip")
  }

  playOutpostTx(): void {
    if (!this.enabled || !this.allowCooldown("outpost-tx", 140)) return
    void this.playOneShot("outpost-tx")
  }

  playUiTick(): void {
    if (!this.enabled || !this.allowCooldown("ui-tick", 60)) return
    void this.playOneShot("ui-tick")
  }

  playUiConfirm(): void {
    if (!this.enabled || !this.allowCooldown("ui-confirm", 180)) return
    void this.playOneShot("ui-confirm")
  }

  /** Open-space shockwave ripple, stereo-panned to click horizontal position (0..1) */
  playShockwave(normX: number): void {
    if (!this.enabled || !this.allowCooldown("shockwave", 140)) return
    const pan = (clamp(normX, 0, 1) * 2 - 1) * 0.65
    const jitter = 0.96 + Math.random() * 0.09
    void this.playOneShot("shockwave", { pan, rate: jitter })
  }

  /* ------------------------------------------------ Black Hole Outro */

  playBlackHole(fallback: boolean): void {
    if (!this.enabled) return
    this.suppressGlideUntil = performance.now() + (fallback ? 2800 : 4500)
    this.setScrollFlight(0, 0)
    this.setPortraitSwish(0, 0)
    this.stopBlackHolePlunge(0.08)
    const bhEpoch = ++this.blackHoleEpoch
    // Ensure blackhole-pinch is decoded well before t = 3000ms even if footer preload fired while muted
    this.preloadBlackHole()
    // Gently pull space-bed down into the event horizon; it stays silent through Big Bang and returns at STAGE.settle
    if (this.ambienceGain) this.rampParam(this.ambienceGain.gain, 0, 0.85)
    void this.playOneShot("blackhole-plunge", {
      rate: fallback ? 1.28 : 1.0,
      bhEpoch,
      onVoice: (v) => {
        this.blackHoleVoice = v
      },
    })
  }

  /**
   * Fires at t = 3000ms inside the #030409 void on the 1080p film path:
   * One unbroken 1.65s sonic bridge from the collapsing violet pinch ring straight across
   * onBlackout (3480ms), BlackHole unmount (4000ms), and STAGE.spark into STAGE.bang (4380ms)!
   */
  playBlackHolePinch(): void {
    if (!this.enabled) return
    const epoch = ++this.introEpoch
    this.clearIntroVoices(0.12)
    this.singularityBridgedUntil = performance.now() + 1800
    void this.playOneShot("blackhole-pinch", { trackIntro: true, epoch })
  }

  stopBlackHolePlunge(fadeS = 0.16): void {
    this.blackHoleEpoch++
    const v = this.blackHoleVoice
    this.blackHoleVoice = null
    if (!v || !this.ctx) return
    this.rampParam(v.gain.gain, 0, fadeS)
    try {
      v.src.stop(this.ctx.currentTime + fadeS + 0.03)
    } catch {
      // already stopped
    }
  }

  /* ------------------------------------------------ Portrait Stardust Swish & Space Scroll Flight */

  private ensurePortraitLoop() {
    if (this.portraitRunning || !this.enabled || !this.ctx || !this.portraitFilter) return
    const buf = this.bufferCache.get("portrait-dust")
    if (!buf) {
      void this.ensureDecoded("portrait-dust")
      return
    }
    this.portraitLoop = this.createSeamlessLoop(this.ctx, buf, this.portraitFilter)
    this.portraitRunning = true
  }

  /** Continuous tactile stardust swish + delicate D-major sparkles when sweeping across Karl's 3D portrait */
  setPortraitSwish(intensity: number, pan: number, brisk = false): void {
    if (!this.enabled || !this.online || !this.ctx || !this.portraitGain || !this.portraitFilter) return
    const now = this.ctx.currentTime
    const lvl = clamp(intensity, 0, 1)
    if (lvl > 0.02) this.ensurePortraitLoop()

    const targetGain = lvl > 0.015 ? Math.pow(lvl, 0.85) * SOUNDS["portrait-dust"].gain : 0
    const tau = targetGain > this.portraitGain.gain.value ? 0.065 : 0.22
    this.portraitGain.gain.setTargetAtTime(targetGain, now, tau)
    this.portraitFilter.frequency.setTargetAtTime(660 + lvl * 2900, now, 0.09)
    if (this.portraitPanner) {
      this.portraitPanner.pan.setTargetAtTime(clamp(pan, -0.6, 0.6), now, 0.08)
    }
    this.portraitLoop?.setRate(0.95 + lvl * 0.16, now, 0.12)

    if (brisk && lvl > 0.36 && this.allowCooldown("portrait-sparkle", 210)) {
      const ratio = PORTRAIT_SPARKLE_RATIOS[this.portraitSparkleIdx % PORTRAIT_SPARKLE_RATIOS.length]
      this.portraitSparkleIdx = (this.portraitSparkleIdx + 1 + (Math.random() < 0.45 ? 1 : 0)) % PORTRAIT_SPARKLE_RATIOS.length
      void this.playOneShot("orbit-tone", {
        rate: ratio,
        pan: clamp(pan, -0.6, 0.6),
        gainScale: 0.22 + lvl * 0.18,
      })
    }
  }

  private ensureGlideLoop() {
    if (this.glideRunning || !this.enabled || !this.ctx || !this.glideFilter) return
    const buf = this.bufferCache.get("space-glide")
    if (!buf) {
      void this.ensureDecoded("space-glide")
      return
    }
    this.glideLoop = this.createSeamlessLoop(this.ctx, buf, this.glideFilter)
    this.glideRunning = true
  }

  /** Silky velocity-reactive interstellar flight rush while scrolling through space (yields cleanly inside Projects Voyage & Pilot Mode) */
  setScrollFlight(speed: number, direction: number): void {
    if (this.pilotActive || !this.enabled || !this.online || !this.ctx || !this.glideGain || !this.glideFilter) return
    const now = this.ctx.currentTime
    const suppressed = performance.now() < this.suppressGlideUntil
    // Smoothly yield to warp-cruise inside the Projects 6-planet Voyage so they never double up
    const yieldFactor = suppressed ? 0 : 1 - clamp(this.voyageState.inside * 1.35, 0, 1)
    const eff = clamp(speed, 0, 1) * yieldFactor

    if (eff > 0.02) this.ensureGlideLoop()
    const targetGain = eff > 0.012 ? Math.pow(eff, 0.9) * SOUNDS["space-glide"].gain : 0
    const tau = targetGain > this.glideGain.gain.value ? 0.095 : 0.28
    this.glideGain.gain.setTargetAtTime(targetGain, now, tau)
    this.glideFilter.frequency.setTargetAtTime(260 + eff * 1950, now, 0.12)
    this.glideLoop?.setRate(1.0 + clamp(direction, -1, 1) * eff * 0.075, now, 0.14)
  }

  /* ------------------------------------------------ Projects 6-Planet Spatial Voyage */

  setVoyageState(partial: Partial<VoyageAudioState>): void {
    Object.assign(this.voyageState, partial)
    if (!this.enabled) return
    if (this.voyageState.inside > 0.02) this.preloadPlanets()
    this.applyVoyageAudio()
  }

  private ensureWarpLoop() {
    if (this.warpRunning || !this.enabled || !this.ctx || !this.warpFilter) return
    const buf = this.bufferCache.get("warp-cruise")
    if (!buf) {
      void this.ensureDecoded("warp-cruise").then(() => {
        if (this.enabled && this.voyageState.warp > 0.02) this.applyVoyageAudio()
      })
      return
    }
    this.warpLoop = this.createSeamlessLoop(this.ctx, buf, this.warpFilter)
    this.warpRunning = true
  }

  private ensurePlanetChannel(index: number): PlanetChannel | null {
    const existing = this.planetChannels.get(index)
    if (existing) return existing
    const ctx = this.ctx
    const bus = this.planetMasterGain
    if (!ctx || !bus) return null
    const id = PLANET_SOUND_IDS[index]
    const buf = this.bufferCache.get(id)
    if (!buf) return null

    const filter = ctx.createBiquadFilter()
    filter.type = "lowpass"
    filter.frequency.setValueAtTime(2400, ctx.currentTime)
    filter.Q.setValueAtTime(0.6, ctx.currentTime)

    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0, ctx.currentTime)

    const panner = this.createPanner(ctx, 0)
    const loop = this.createSeamlessLoop(ctx, buf, filter)
    filter.connect(gain)
    if (panner) {
      gain.connect(panner)
      panner.connect(bus)
    } else {
      gain.connect(bus)
    }

    const ch: PlanetChannel = { loop, filter, panner, gain, active: true }
    this.planetChannels.set(index, ch)
    return ch
  }

  private applyVoyageAudio() {
    const ctx = this.ctx
    if (!ctx || !computeVoyageAudioPolicy(this.pilotActive, this.enabled, this.voyageState.inside).allowVoyageApply) {
      return
    }
    const now = ctx.currentTime
    const { route, warp, inside, inspecting, wide, dragVel = 0 } = this.voyageState

    // 1. Gently step back space-bed while the Projects voyage owns the soundstage (silky 0.35s glide)
    if (this.ambienceVoyageGain) {
      const targetSpace = 1 - clamp(inside, 0, 1) * 0.62
      this.ambienceVoyageGain.gain.setTargetAtTime(targetSpace, now, 0.35)
    }

    // 2. Continuous scroll-driven warp rush (stays harmonically close to D major!)
    const warpAmt = clamp(warp, 0, 1) * clamp(inside, 0, 1)
    if (warpAmt > 0.02) this.ensureWarpLoop()
    if (this.warpGain && this.warpFilter) {
      const g = warpAmt > 0.015 ? Math.pow(warpAmt, 1.45) * SOUNDS["warp-cruise"].gain : 0
      const tau = g > this.warpGain.gain.value ? 0.11 : 0.22
      this.warpGain.gain.setTargetAtTime(g, now, tau)
      this.warpFilter.frequency.setTargetAtTime(300 + warpAmt * 1800, now, 0.14)
      this.warpLoop?.setRate(0.94 + warpAmt * 0.18, now, 0.16)
    }

    // 3. Smoothly crossfaded, spatially panned D-major atmospheres for all 6 planets
    const activeIdx = Math.round(route)
    for (let i = 0; i < PLANET_SOUND_IDS.length; i++) {
      const id = PLANET_SOUND_IDS[i]
      const dist = Math.abs(route - i)
      const prox = 1 - smoothstep(0.06, 0.78, dist)
      const isInspected = inspecting && i === activeIdx
      const inspectBoost = isInspected ? 1.2 : 1.0
      const warpDip = 1 - warpAmt * 0.38
      const targetGain = prox * clamp(inside, 0, 1) * SOUNDS[id].gain * inspectBoost * warpDip

      if (targetGain > 0.004) {
        const ch = this.ensurePlanetChannel(i)
        if (!ch) continue
        ch.gain.gain.setTargetAtTime(targetGain, now, 0.24)
        const sidePan = !wide || isInspected ? 0 : i % 2 === 0 ? 0.34 : -0.34
        if (ch.panner) ch.panner.pan.setTargetAtTime(sidePan, now, 0.28)
        const dragBoost = isInspected ? clamp(dragVel, 0, 1) * 1100 : 0
        ch.filter.frequency.setTargetAtTime((isInspected ? 5600 : 2400) + dragBoost, now, 0.24)
        ch.loop.setRate(1 + (isInspected ? clamp(dragVel, 0, 1) * 0.03 : 0), now, 0.16)
      } else {
        const ch = this.planetChannels.get(i)
        if (ch) ch.gain.gain.setTargetAtTime(0, now, 0.24)
      }
    }
  }

  /* ------------------------------------------------ Space Flight Pilot Spatial Audio */

  playPilotTargetLock(): void {
    if (!this.enabled || !this.online || !this.allowCooldown("pilot-lock", 800)) return
    void this.playOneShot("planet-lock", { gainScale: 0.48, rate: 1.04 })
  }

  playPilotBoostIgnite(): void {
    if (!this.enabled || !this.online || !this.allowCooldown("pilot-boost", 900)) return
    void this.playOneShot("warp-jump", { gainScale: 0.58, rate: 1.06 })
  }

  setPilotAudio(state: PilotAudioState): void {
    this.pilotActive = true
    if (!this.enabled || !this.online || !this.ctx) return
    const now = this.ctx.currentTime
    this.preloadPlanets()

    const spd = clamp(state.speed, 0, 1)
    const warpAmt = clamp((state.boosting ? 0.72 : 0) + (state.warping ? 1.0 : 0) + spd * 0.35, 0, 1)

    // Keep deep space bed alive with slight breathing room for nearby planet music
    if (this.ambienceVoyageGain) {
      const targetSpace = 1 - clamp(state.planetProx, 0, 1) * 0.45
      this.ambienceVoyageGain.gain.setTargetAtTime(targetSpace, now, 0.35)
    }

    // Continuous thruster glide + high-energy warp rush
    if (spd > 0.04) this.ensureGlideLoop()
    if (this.glideGain && this.glideFilter) {
      const g = Math.max(0.08, Math.pow(spd, 0.85)) * SOUNDS["space-glide"].gain * 0.85
      this.glideGain.gain.setTargetAtTime(g, now, 0.14)
      this.glideFilter.frequency.setTargetAtTime(320 + spd * 2200, now, 0.14)
      this.glideLoop?.setRate(0.96 + spd * 0.16, now, 0.16)
    }

    if (warpAmt > 0.25) this.ensureWarpLoop()
    if (this.warpGain && this.warpFilter) {
      const wGain = warpAmt > 0.22 ? Math.pow((warpAmt - 0.22) / 0.78, 1.35) * SOUNDS["warp-cruise"].gain : 0
      this.warpGain.gain.setTargetAtTime(wGain, now, wGain > this.warpGain.gain.value ? 0.1 : 0.24)
      this.warpFilter.frequency.setTargetAtTime(360 + warpAmt * 2400, now, 0.14)
      this.warpLoop?.setRate(0.95 + warpAmt * 0.22, now, 0.16)
    }

    // Real-time stereo-panned ambient harmonic theme for whichever project planet you approach
    for (let i = 0; i < PLANET_SOUND_IDS.length; i++) {
      const id = PLANET_SOUND_IDS[i]
      const isNearest = i === state.nearestPlanetIndex
      const prox = isNearest ? clamp(state.planetProx, 0, 1) : 0
      const targetGain = prox * SOUNDS[id].gain * (state.inspecting && isNearest ? 1.2 : 1.0) * (1 - warpAmt * 0.32)
      if (targetGain > 0.004) {
        const ch = this.ensurePlanetChannel(i)
        if (!ch) continue
        ch.gain.gain.setTargetAtTime(targetGain, now, 0.24)
        if (ch.panner) ch.panner.pan.setTargetAtTime(clamp(state.planetPan, -0.65, 0.65), now, 0.16)
        ch.filter.frequency.setTargetAtTime(state.inspecting && isNearest ? 5400 : 2200 + prox * 1400, now, 0.24)
      } else {
        const ch = this.planetChannels.get(i)
        if (ch) ch.gain.gain.setTargetAtTime(0, now, 0.24)
      }
    }

    // Subtle gravitational tension pulse near the Black Hole event horizon
    if (state.blackHolePull > 0.42 && this.allowCooldown("pilot-bh-pull", 1800)) {
      void this.playOneShot("blackhole-pinch", {
        gainScale: 0.35 + state.blackHolePull * 0.45,
        rate: 0.9 + state.blackHolePull * 0.15,
      })
    }
  }

  stopPilotAudio(): void {
    this.pilotActive = false
    if (!this.ctx) return
    const now = this.ctx.currentTime
    if (this.glideGain) this.glideGain.gain.setTargetAtTime(0, now, 0.22)
    if (this.warpGain) this.warpGain.gain.setTargetAtTime(0, now, 0.22)
    if (this.ambienceVoyageGain) this.ambienceVoyageGain.gain.setTargetAtTime(1, now, 0.35)
    for (const ch of this.planetChannels.values()) ch.gain.gain.setTargetAtTime(0, now, 0.22)
    if (computeVoyageAudioPolicy(false, this.enabled, this.voyageState.inside).restoreVoyageOnStop) {
      this.applyVoyageAudio()
    }
  }

  /** Ensure clean disposal if ever needed (e.g., HMR) */
  dispose(): void {
    this.clearIntroVoices(0.05)
    this.stopBlackHolePlunge(0.05)
    try {
      this.ambienceLfo?.stop()
      this.ambienceLoop?.stop()
      this.warpLoop?.stop()
      this.portraitLoop?.stop()
      this.glideLoop?.stop()
      for (const ch of this.planetChannels.values()) ch.loop.stop()
      void this.ctx?.close()
    } catch {
      // ignore teardown errors
    }
    this.planetChannels.clear()
    this.ctx = null
  }
}

export const soundEngine = new SpaceSoundEngine()
