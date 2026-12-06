import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { motion, useReducedMotion } from "motion/react"
import type { Galaxy } from "../three/galaxy"
import { galaxyBus } from "../three/bus"
import { Starfield } from "./Starfield"
import { afterFrames, bootDone } from "../boot"

const MAX_RECOVERIES = 2

/**
 * Fixed WebGL galaxy behind the whole page. Three.js mounts a fresh canvas inside a container div
 * (React 19 StrictMode-safe) and auto-recovers from GPU WebGL context loss; without WebGL the 2D
 * starfield stands in cleanly.
 */
export function GalaxyBackground({ shown, arrived }: { shown: boolean; arrived: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const galaxy = useRef<Galaxy | null>(null)
  const [ready, setReady] = useState(false)
  const [fallback, setFallback] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const reduce = useReducedMotion()
  const experienceMode = useSyncExternalStore(
    galaxyBus.subscribeExperienceMode,
    galaxyBus.getExperienceMode,
    galaxyBus.getExperienceMode,
  )
  const arrivedRef = useRef(arrived)
  arrivedRef.current = arrived

  useEffect(() => {
    let cancelled = false
    const useFallback = () => {
      galaxyBus.setWebGLAvailable(false)
      bootDone("galaxy")
      bootDone("suit")
      setFallback(true)
    }
    import("../three/galaxy")
      .then(({ createGalaxy }) => {
        if (cancelled || !hostRef.current) return
        const g = createGalaxy(hostRef.current, {
          reduce: !!reduce,
          mobile: window.matchMedia("(max-width: 767px), (pointer: coarse)").matches,
          // A couple of rendered frames compile the suit's shaders before the loader lets go
          onSuit: () => afterFrames(2, () => !cancelled && bootDone("suit")),
          onContextLost: () => {
            if (cancelled) return
            if (attempt < MAX_RECOVERIES) setAttempt((n) => n + 1)
            else useFallback()
          },
        })
        if (!g) return useFallback()
        galaxyBus.setWebGLAvailable(true)
        galaxy.current = g
        galaxyBus.attach(g)
        // A scene created after the intro finished (or after recovery) must arrive straight away
        if (arrivedRef.current) g.arrive(true)
        setReady(true)
        g.ready.then(() => afterFrames(2, () => !cancelled && bootDone("galaxy")))
      })
      .catch(useFallback)
    return () => {
      cancelled = true
      galaxyBus.attach(null)
      galaxy.current?.dispose()
      galaxy.current = null
    }
  }, [reduce, attempt])

  useEffect(() => {
    galaxy.current?.arrive(arrived)
  }, [arrived])

  if (fallback) return <Starfield visible={arrived} />

  return (
    <motion.div
      aria-hidden
      data-backdrop
      className="pointer-events-none fixed inset-0 -z-10"
      style={{ opacity: experienceMode === "pilot" ? 1 : galaxyBus.dim }}
    >
      <div
        ref={hostRef}
        className="absolute inset-0 transition-opacity duration-[1200ms] ease-out"
        style={{ opacity: ready && shown ? 1 : 0 }}
      />
    </motion.div>
  )
}
