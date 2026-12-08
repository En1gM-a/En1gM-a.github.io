const BASE = import.meta.env.BASE_URL

type IconSpec =
  | { kind: "img"; file: string; ink?: boolean; wide?: boolean; boost?: "ultra" | "high" | "med" }
  | { kind: "glyph"; name: "webhook" | "radar" | "clock" }

const SKILL_ICON_MAP: Record<string, IconSpec> = {
  React: { kind: "img", file: "react.svg" },
  TypeScript: { kind: "img", file: "typescript.svg", boost: "med" },
  JavaScript: { kind: "img", file: "javascript.svg" },
  "Tailwind CSS": { kind: "img", file: "tailwindcss.svg" },
  Vite: { kind: "img", file: "vitejs.svg" },
  "HTML & CSS": { kind: "img", file: "html-5.svg" },
  "Node.js": { kind: "img", file: "nodejs.svg", boost: "med" },
  Express: { kind: "img", file: "express.svg", wide: true },
  Supabase: { kind: "img", file: "supabase.svg" },
  PostgreSQL: { kind: "img", file: "postgres.svg", boost: "high" },
  MySQL: { kind: "img", file: "mysql.svg", boost: "ultra" },
  "REST APIs": { kind: "glyph", name: "webhook" },
  "React Native": { kind: "img", file: "react.svg" },
  Expo: { kind: "img", file: "expo.svg", ink: true },
  Kotlin: { kind: "img", file: "kotlin.svg", boost: "med" },
  Electron: { kind: "img", file: "electron.svg", boost: "ultra" },
  "C# / .NET": { kind: "img", file: "c-sharp.svg", boost: "med" },
  WinForms: { kind: "img", file: "windows.svg", boost: "med" },
  Python: { kind: "img", file: "python.svg", boost: "med" },
  "Discord bots": { kind: "img", file: "discord.svg", boost: "med" },
  "Gemini API": { kind: "img", file: "gemini.svg" },
  Playwright: { kind: "img", file: "playwright.svg", boost: "med" },
  "Web scraping": { kind: "glyph", name: "radar" },
  "Cron jobs": { kind: "glyph", name: "clock" },
}

function GlyphPaths({ name }: { name: "webhook" | "radar" | "clock" }) {
  if (name === "webhook") {
    return (
      <>
        <path d="M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2" />
        <path d="m6 17 3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 1 1 6.89-4.06" />
        <path d="m12 6 3.13 5.73C15.66 12.7 16.9 13 18 13a4 4 0 0 1 0 8" />
      </>
    )
  }
  if (name === "radar") {
    return (
      <>
        <path d="M19.07 4.93A10 10 0 0 0 6.99 3.34" />
        <path d="M4 6h.01" />
        <path d="M2.29 9.62a10 10 0 1 0 19.02-1.27" />
        <path d="M16.24 7.76a6 6 0 1 0-8.01 8.91" />
        <path d="M12 18h.01" />
        <path d="M17.99 11.66A6 6 0 0 1 15.77 16.67" />
        <circle cx="12" cy="12" r="2" />
        <path d="m13.41 10.59 5.66-5.66" />
      </>
    )
  }
  return (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6v6l4 2" />
    </>
  )
}

export function SkillIcon({
  name,
  size = 20,
  orbit = false,
  glowColor,
  className = "",
}: {
  name: string
  size?: number
  orbit?: boolean
  glowColor?: string
  className?: string
}) {
  const spec = SKILL_ICON_MAP[name]
  if (!spec) return null

  // Single drop-shadow ONLY on the hovered/highlighted icon — never 24 stacked blur filters every frame
  const activeGlow = glowColor ? `drop-shadow(0 0 10px ${glowColor})` : ""

  if (spec.kind === "glyph") {
    return (
      <svg
        aria-hidden
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`shrink-0 ${orbit ? "text-cyan" : className}`}
        style={activeGlow ? { filter: activeGlow } : undefined}
      >
        {orbit && (
          <g stroke="#030409" strokeWidth="4.4" strokeOpacity="0.82">
            <GlyphPaths name={spec.name} />
          </g>
        )}
        <g stroke="currentColor" strokeWidth={orbit ? "2.1" : "2"}>
          <GlyphPaths name={spec.name} />
        </g>
      </svg>
    )
  }

  // Subtle brightness lift only for dark-toned marks so they stay clear over deep space without filter blur cost
  const toneFilter = spec.ink
    ? "brightness(0) invert(1)"
    : spec.boost === "ultra"
      ? "brightness(1.75) saturate(1.25)"
      : spec.boost === "high"
        ? "brightness(1.35) saturate(1.15)"
        : spec.boost === "med"
          ? "brightness(1.14) saturate(1.08)"
          : ""

  const filter = [toneFilter, activeGlow].filter(Boolean).join(" ") || undefined

  return (
    <img
      src={`${BASE}icons/${spec.file}`}
      alt=""
      aria-hidden
      width={spec.wide ? Math.round(size * 2.1) : size}
      height={size}
      loading="lazy"
      decoding="async"
      className={`shrink-0 object-contain select-none ${className}`}
      style={{
        width: spec.wide ? Math.round(size * 2.1) : size,
        height: size,
        filter,
      }}
    />
  )
}
