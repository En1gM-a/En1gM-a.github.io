import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "@fontsource-variable/archivo/wdth.css"
import "@fontsource-variable/archivo/wdth-italic.css"
import "@fontsource-variable/jetbrains-mono"
import "./index.css"
import App from "./App"
import { bootReady, startBoot } from "./boot"
import { startVisitCounter } from "./visits"

startBoot()
if (import.meta.env.PROD) {
  const countOnLaunch = startVisitCounter(window, import.meta.env.VITE_VISIT_URL)
  if (countOnLaunch) void bootReady.then(countOnLaunch)
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
