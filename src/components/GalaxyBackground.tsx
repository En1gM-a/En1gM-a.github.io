import { useEffect, useRef, useState } from "react"
import { motion, useReducedMotion } from "motion/react"
import type { Galaxy } from "../three/galaxy"
import { galaxyBus } from "../three/bus"
import { Starfield } from "./Starfield"
import { afterFrames, bootDone } from "../boot"

/**
 * Fixed WebGL galaxy behind the whole page. Three.js loads lazily so the intro
 * paints at once; without WebGL the 2D starfield stands in. The galaxy dims
 * itself behind the content (see galaxy.ts); the voyage hides it via galaxyBus.dim.
 */
export function GalaxyBackground({ shown, arrived }: { shown: boolean; arrived: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const galaxy = useRef<Galaxy | null>(null)
  const [ready, setReady] = useState(false)
  const [fallback, setFallback] = useState(false)
  const reduce = useReducedMotion()
  const arrivedRef = useRef(arrived)
  arrivedRef.current = arrived


  useEffect(() => {
    let cancelled = false
    const fallback = () => {
      bootDone("galaxy")
      bootDone("suit")
      setFallback(true)
    }
    import("../three/galaxy")
      .then(({ createGalaxy }) => {
        if (cancelled || !ref.current) return
        const g = createGalaxy(ref.current, {
          reduce: !!reduce,
          mobile: window.matchMedia("(max-width: 767px), (pointer: coarse)").matches,
          // A couple of rendered frames compile the suit's shaders before the loader lets go
          onSuit: () => afterFrames(2, () => !cancelled && bootDone("suit")),
        })
        if (!g) return fallback()
        galaxy.current = g
        galaxyBus.attach(g)
        // A scene created after the intro finished must arrive straight away
        if (arrivedRef.current) g.arrive(true)
        setReady(true)
        g.ready.then(() => afterFrames(2, () => !cancelled && bootDone("galaxy")))
      })
      .catch(fallback)
    return () => {
      cancelled = true
      galaxyBus.attach(null)
      galaxy.current?.dispose()
      galaxy.current = null
    }
  }, [reduce])

  useEffect(() => {
    galaxy.current?.arrive(arrived)
  }, [arrived])

  if (fallback) return <Starfield visible={arrived} />

  return (
    <motion.div aria-hidden data-backdrop className="pointer-events-none fixed inset-0 -z-10" style={{ opacity: galaxyBus.dim }}>
      <canvas
        ref={ref}
        className="absolute inset-0 transition-opacity duration-[1200ms] ease-out"
        style={{ opacity: ready && shown ? 1 : 0 }}
      />
    </motion.div>
  )
}
