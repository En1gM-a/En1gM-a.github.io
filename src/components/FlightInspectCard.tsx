import { useState } from "react"
import { motion } from "motion/react"
import { profile, projects, skillGroups } from "../data/content"
import { soundEngine } from "../audio/engine"
import { STAR_LANDMARKS, type StarLandmark } from "../three/starSystemLayout"
import { ArrowUpRight, CheckIcon, CopyIcon, GitHubIcon } from "./icons"

type Props = {
  landmark: StarLandmark
  onBreakOrbit: () => void
  onWarpNext: (landmarkId: string) => void
  onJumpSection: (sectionId: string) => void
  onEnterSingularity: () => void
}

const PLANET_IDS = STAR_LANDMARKS.filter((l) => l.kind === "planet").map((l) => l.id)

export function FlightInspectCard({
  landmark,
  onBreakOrbit,
  onWarpNext,
  onJumpSection,
  onEnterSingularity,
}: Props) {
  const [copied, setCopied] = useState(false)

  const copyEmail = () => {
    void navigator.clipboard?.writeText(profile.email)
    soundEngine.playOutpostTx()
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2200)
  }

  const project = landmark.kind === "planet" && landmark.projectIndex !== undefined ? projects[landmark.projectIndex] : null
  const nextPlanetId =
    landmark.kind === "planet"
      ? PLANET_IDS[(PLANET_IDS.indexOf(landmark.id) + 1) % PLANET_IDS.length]
      : PLANET_IDS[0]

  return (
    <motion.aside
      data-hud-interactive
      aria-label={`Orbital telemetry for ${landmark.label}`}
      initial={{ opacity: 0, x: 28, scale: 0.98 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: 24, scale: 0.98 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className="panel pointer-events-auto fixed right-3 bottom-4 left-3 z-[55] max-h-[60vh] overflow-y-auto rounded-2xl p-5 sm:right-6 sm:left-auto sm:bottom-24 sm:w-[390px] sm:max-h-[68vh]"
      style={{
        borderColor: `${landmark.accent}55`,
        boxShadow: `0 22px 54px -18px rgba(3,4,9,0.9), 0 0 0 1px ${landmark.accent}22 inset`,
      }}
    >
      {/* Header Telemetry */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] tracking-[0.2em] uppercase" style={{ color: landmark.accent }}>
            ORBIT LOCK // {landmark.subtitle}
          </p>
          <h2 className="display mt-1 text-2xl text-ink">
            {project ? project.name : landmark.label}
          </h2>
        </div>
        <button
          type="button"
          onClick={onBreakOrbit}
          className="shrink-0 rounded-full border border-white/20 bg-void/70 px-3 py-1.5 font-mono text-[10px] tracking-[0.16em] text-dim uppercase transition-colors hover:border-cyan/60 hover:text-ink"
        >
          Break [ESC]
        </button>
      </div>

      {/* Project Planet Content */}
      {project && (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] tracking-[0.14em] uppercase">
            <span className="rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 text-ink">{project.code}</span>
            <span className="rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 text-dim">{project.kind}</span>
            {project.status === "live" && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-signal/40 bg-signal/12 px-2.5 py-0.5 text-signal">
                <span className="size-1.5 rounded-full bg-signal" /> Live
              </span>
            )}
            {project.status === "offline" && (
              <span className="rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 text-dim">Archived Backend</span>
            )}
          </div>

          <p className="text-sm leading-relaxed text-ink/90">{project.summary}</p>

          <ul className="space-y-1.5 text-xs text-dim">
            {project.highlights.map((h) => (
              <li key={h} className="flex items-center gap-2">
                <span className="size-1 rounded-full" style={{ backgroundColor: landmark.accent }} />
                <span>{h}</span>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap gap-1.5">
            {project.stack.map((tech) => (
              <span key={tech} className="chip text-[11px]">
                {tech}
              </span>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            {project.live && (
              <a
                href={project.live}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-cyan/55 bg-cyan/15 px-4 font-mono text-[11px] tracking-[0.12em] text-ink uppercase transition-colors hover:bg-cyan/25"
              >
                Live Demo <ArrowUpRight width={13} height={13} />
              </a>
            )}
            <a
              href={project.repo}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/20 bg-void/70 px-4 font-mono text-[11px] tracking-[0.12em] text-ink uppercase transition-colors hover:border-white/40"
            >
              <GitHubIcon width={13} height={13} /> Code
            </a>
            <button
              type="button"
              onClick={() => onWarpNext(nextPlanetId)}
              className="ml-auto inline-flex h-9 items-center rounded-full border border-violet/50 bg-violet/15 px-3.5 font-mono text-[10px] tracking-[0.14em] text-ink uppercase transition-colors hover:border-violet/80 hover:bg-violet/25"
            >
              Next Planet →
            </button>
          </div>
        </div>
      )}

      {/* EVA Crew Station Content (About & Skills) */}
      {landmark.kind === "eva" && (
        <div className="mt-4 space-y-4">
          <p className="text-sm leading-relaxed text-ink/90">
            <strong className="text-ink">{profile.name}</strong> — {profile.role} &amp; {profile.education}. Building
            full-stack web platforms, AI tools, mobile apps, and desktop software.
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            {skillGroups.map((g) => (
              <div key={g.id} className="rounded-xl border border-white/12 bg-void/55 p-2.5">
                <p className="font-mono text-[10px] tracking-[0.14em] text-cyan uppercase">{g.title}</p>
                <p className="mt-1 text-[11px] leading-snug text-dim">{g.items.slice(0, 4).join(" · ")}</p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onJumpSection("about")}
              className="inline-flex h-9 items-center rounded-full border border-cyan/50 bg-cyan/15 px-4 font-mono text-[10px] tracking-[0.14em] text-ink uppercase transition-colors hover:bg-cyan/25"
            >
              Read Full Bio
            </button>
            <button
              type="button"
              onClick={() => onJumpSection("skills")}
              className="inline-flex h-9 items-center rounded-full border border-white/20 bg-void/70 px-4 font-mono text-[10px] tracking-[0.14em] text-dim uppercase transition-colors hover:border-white/40 hover:text-ink"
            >
              All 24 Skills
            </button>
          </div>
        </div>
      )}

      {/* Orbital Relay Beacon Content (Contact) */}
      {landmark.kind === "relay" && (
        <div className="mt-4 space-y-4">
          <p className="text-sm leading-relaxed text-ink/90">
            Open to internships, freelance builds, and full-time engineering roles. Direct deep-space uplink active.
          </p>
          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/15 bg-void/65 px-3 py-2.5">
            <span className="truncate font-mono text-xs text-ink">{profile.email}</span>
            <button
              type="button"
              onClick={copyEmail}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-cyan/45 bg-cyan/12 px-3 py-1 font-mono text-[10px] tracking-[0.12em] text-ink uppercase transition-colors hover:bg-cyan/25"
            >
              {copied ? <CheckIcon width={12} height={12} /> : <CopyIcon width={12} height={12} />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`mailto:${profile.email}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-cyan/55 bg-cyan/15 px-4 font-mono text-[10px] tracking-[0.14em] text-ink uppercase transition-colors hover:bg-cyan/25"
            >
              Transmit Email <ArrowUpRight width={13} height={13} />
            </a>
            <a
              href={profile.github}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/20 bg-void/70 px-4 font-mono text-[10px] tracking-[0.14em] text-ink uppercase transition-colors hover:border-white/40"
            >
              <GitHubIcon width={13} height={13} /> GitHub
            </a>
            <button
              type="button"
              onClick={() => onJumpSection("contact")}
              className="ml-auto font-mono text-[10px] tracking-[0.14em] text-dim uppercase hover:text-ink"
            >
              Contact Page →
            </button>
          </div>
        </div>
      )}

      {/* Galactic Core Content (Home) */}
      {landmark.kind === "core" && (
        <div className="mt-4 space-y-4">
          <p className="text-sm leading-relaxed text-ink/90">
            Welcome aboard the outer spiral sector. Six project planets, an EVA crew deck, a comms relay, and an outer
            singularity orbit this core.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onWarpNext("planet-0")}
              className="inline-flex h-9 items-center rounded-full border border-cyan/55 bg-cyan/15 px-4 font-mono text-[10px] tracking-[0.14em] text-ink uppercase transition-colors hover:bg-cyan/25"
            >
              Warp to Sugbo →
            </button>
            <button
              type="button"
              onClick={() => onWarpNext("blackhole")}
              className="inline-flex h-9 items-center rounded-full border border-violet/45 bg-violet/12 px-4 font-mono text-[10px] tracking-[0.14em] text-ink uppercase transition-colors hover:bg-violet/25"
            >
              Inspect Anomaly
            </button>
          </div>
        </div>
      )}

      {/* Black Hole Anomaly Content */}
      {landmark.kind === "blackhole" && (
        <div className="mt-4 space-y-4">
          <div className="rounded-xl border border-violet/40 bg-violet/10 px-3.5 py-2.5 font-mono text-[11px] leading-relaxed text-violet">
            TIDAL WARNING // Holding safe 18.5 AU standoff orbit. Fly forward inside 6.8 AU or engage manual plunge to
            cross the event horizon.
          </div>
          <p className="text-sm leading-relaxed text-ink/85">
            Crossing the event horizon initiates a relativistic plunge and replays the Big Bang back into orbit.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onEnterSingularity}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-violet/70 bg-gradient-to-r from-violet/35 to-cyan/25 px-5 font-mono text-[11px] font-semibold tracking-[0.16em] text-ink uppercase shadow-[0_0_24px_rgba(167,139,250,0.35)] transition-all hover:border-violet hover:brightness-110"
            >
              <svg aria-hidden width="14" height="14" viewBox="0 0 16 16" fill="none" className="shrink-0">
                <circle cx="8" cy="8" r="3" stroke="#67e8f9" strokeWidth="1.4" />
                <ellipse cx="8" cy="8" rx="6.5" ry="2.4" stroke="#a78bfa" strokeWidth="1.2" transform="rotate(-22 8 8)" />
              </svg>
              Enter Singularity
            </button>
          </div>
        </div>
      )}
    </motion.aside>
  )
}
