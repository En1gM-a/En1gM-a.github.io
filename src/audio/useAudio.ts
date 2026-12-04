import { useEffect, useState } from "react"
import { soundEngine } from "./engine"

export function useAudio() {
  const [enabled, setEnabledState] = useState(() => soundEngine.isEnabled())

  useEffect(() => soundEngine.subscribe(setEnabledState), [])

  return {
    enabled,
    toggle: () => soundEngine.toggleFromNav(),
    setEnabled: (next: boolean) => soundEngine.setEnabled(next, true),
  }
}
