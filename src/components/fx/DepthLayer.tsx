import { useRef, useSyncExternalStore, type ReactNode } from "react"
import { motion, useReducedMotion, useScroll, useTransform } from "motion/react"

type Props = {
  children: ReactNode
  /** Symmetric vertical parallax travel in px across viewport passage (halved on mobile) */
  offset?: number
  /** Optional subtle GPU scale curve [enter, center, exit] */
  scaleRange?: [number, number, number]
  className?: string
}

const COMPACT_QUERY = "(max-width: 767px)"
let compactMq: MediaQueryList | null = null
const getCompactMq = () => (typeof window === "undefined" ? null : (compactMq ??= window.matchMedia(COMPACT_QUERY)))
const subscribeCompact = (cb: () => void) => {
  const mq = getCompactMq()
  if (!mq) return () => {}
  mq.addEventListener("change", cb)
  return () => mq.removeEventListener("change", cb)
}
const getCompactSnapshot = () => getCompactMq()?.matches ?? false

function useParallaxAmp(offset: number) {
  const compact = useSyncExternalStore(subscribeCompact, getCompactSnapshot, () => false)
  return compact ? offset * 0.5 : offset
}

function LiveTranslateLayer({ children, offset = 16, className }: Omit<Props, "scaleRange">) {
  const ref = useRef<HTMLDivElement>(null)
  const amp = useParallaxAmp(offset)
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] })
  const y = useTransform(scrollYProgress, [0, 0.5, 1], [amp, 0, -amp])
  return (
    <motion.div ref={ref} className={className} style={{ y }}>
      {children}
    </motion.div>
  )
}

function LiveScaleLayer({ children, offset = 16, scaleRange, className }: Required<Pick<Props, "scaleRange">> & Omit<Props, "scaleRange">) {
  const ref = useRef<HTMLDivElement>(null)
  const amp = useParallaxAmp(offset)
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] })
  const y = useTransform(scrollYProgress, [0, 0.5, 1], [amp, 0, -amp])
  const scale = useTransform(scrollYProgress, [0, 0.5, 1], scaleRange)
  return (
    <motion.div ref={ref} className={className} style={{ y, scale }}>
      {children}
    </motion.div>
  )
}

/**
 * Lightweight HUD depth wrapper using GPU-composited transform only (no blur, no 3D text distortion).
 * Renders an inert passthrough wrapper with zero scroll listeners when prefers-reduced-motion is active.
 */
export function DepthLayer({ children, offset = 16, scaleRange, className }: Props) {
  const reduce = useReducedMotion()
  if (reduce) return <div className={className}>{children}</div>
  if (scaleRange) {
    return (
      <LiveScaleLayer offset={offset} scaleRange={scaleRange} className={className}>
        {children}
      </LiveScaleLayer>
    )
  }
  return (
    <LiveTranslateLayer offset={offset} className={className}>
      {children}
    </LiveTranslateLayer>
  )
}
