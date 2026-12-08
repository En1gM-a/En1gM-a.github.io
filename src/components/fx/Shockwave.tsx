import { useEffect, useRef } from "react"
import { useReducedMotion } from "motion/react"
import { soundEngine } from "../../audio/engine"

type Wave = { x: number; y: number; at: number; sparks: { angle: number; reach: number; size: number }[] }

const LIFE = 900 // ms

/**
 * Open space answers back: a click anywhere that isn't a control sets off a shockwave there.
 * Keeps its backing bitmap unallocated (0x0) while idle so zero VRAM is spent between clicks.
 */
export function Shockwave() {
  const ref = useRef<HTMLCanvasElement>(null)
  const reduce = useReducedMotion()

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext("2d")
    if (!canvas || !ctx) return
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    const waves: Wave[] = []
    let raf = 0
    let w = 0
    let h = 0

    const fit = () => {
      if (!waves.length) return
      w = canvas.clientWidth
      h = canvas.clientHeight
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }
    const release = () => {
      canvas.width = 0
      canvas.height = 0
    }
    const draw = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      for (let i = waves.length - 1; i >= 0; i--) {
        const wave = waves[i]
        const p = (now - wave.at) / LIFE
        if (p >= 1) {
          waves.splice(i, 1)
          continue
        }
        const out = 1 - (1 - p) ** 3
        const fade = 1 - p
        const r1 = 8 + out * 120
        const r2 = 4 + out * 70
        const lw = 0.5 + 2 * fade

        // Cheap dual-pass glow instead of expensive canvas shadowBlur
        ctx.lineWidth = lw + 5
        ctx.strokeStyle = `rgba(103, 232, 249, ${0.18 * fade})`
        ctx.beginPath()
        ctx.arc(wave.x, wave.y, r1, 0, Math.PI * 2)
        ctx.stroke()

        ctx.lineWidth = lw
        ctx.strokeStyle = `rgba(103, 232, 249, ${0.82 * fade})`
        ctx.beginPath()
        ctx.arc(wave.x, wave.y, r1, 0, Math.PI * 2)
        ctx.stroke()

        ctx.lineWidth = lw + 4
        ctx.strokeStyle = `rgba(167, 139, 250, ${0.16 * fade})`
        ctx.beginPath()
        ctx.arc(wave.x, wave.y, r2, 0, Math.PI * 2)
        ctx.stroke()

        ctx.lineWidth = lw
        ctx.strokeStyle = `rgba(167, 139, 250, ${0.65 * fade})`
        ctx.beginPath()
        ctx.arc(wave.x, wave.y, r2, 0, Math.PI * 2)
        ctx.stroke()

        ctx.fillStyle = `rgba(226, 232, 255, ${fade})`
        for (const s of wave.sparks)
          ctx.fillRect(wave.x + Math.cos(s.angle) * out * s.reach - s.size / 2, wave.y + Math.sin(s.angle) * out * s.reach - s.size / 2, s.size, s.size)
      }
      if (waves.length) raf = requestAnimationFrame(draw)
      else {
        raf = 0
        release()
      }
    }

    const onClick = (e: MouseEvent) => {
      if (!e.detail || getSelection()?.toString()) return
      if ((e.target as Element | null)?.closest?.("a, button, input, textarea, select, label, summary, [role=button]")) return
      const wasIdle = waves.length === 0
      waves.push({
        x: e.clientX,
        y: e.clientY,
        at: performance.now(),
        sparks: Array.from({ length: 14 }, () => ({ angle: Math.random() * Math.PI * 2, reach: 40 + Math.random() * 100, size: 2 + Math.random() * 1.5 })),
      })
      if (wasIdle) fit()
      soundEngine.playShockwave(e.clientX / Math.max(1, window.innerWidth))
      if (!raf) raf = requestAnimationFrame(draw)
    }

    release()
    window.addEventListener("resize", fit)
    window.addEventListener("click", onClick)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener("resize", fit)
      window.removeEventListener("click", onClick)
      release()
    }
  }, [reduce])

  return reduce ? null : <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 z-[70] h-full w-full" />
}
