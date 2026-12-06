export type LandmarkKind = "core" | "eva" | "relay" | "planet" | "blackhole"

export type StarLandmark = {
  id: string
  hotkey: string
  label: string
  subtitle: string
  kind: LandmarkKind
  pos: [number, number, number]
  radius: number
  orbitRadius: number
  orbitElevation: number
  lockRange: number
  accent: string
  projectIndex?: number
  tidalRadius?: number
  captureRadius?: number
}

/** Outer spherical sector boundary beyond which soft autopilot steers the ship gently back inward */
export const SECTOR_PERIMETER_RADIUS = 78

/** Outer-rim parking position for the shared Orbital Relay Beacon while Space Flight mode is active */
export const PILOT_RELAY_POS: [number, number, number] = [-24, 5.2, 19]

/**
 * Curated 10-landmark playable star system encircling the radius-11.5 spiral galaxy.
 * Every outer landmark clears the galaxy disc (>= 22u from origin) with >= 12u pairwise separation.
 */
export const STAR_LANDMARKS: readonly StarLandmark[] = [
  {
    id: "core",
    hotkey: "1",
    label: "Galactic Core",
    subtitle: "Home · Spiral Bulge",
    kind: "core",
    pos: [0, 0, 0],
    radius: 3.2,
    orbitRadius: 15.0,
    orbitElevation: 4.2,
    lockRange: 26,
    accent: "#f6ad55",
  },
  {
    id: "eva",
    hotkey: "2",
    label: "EVA Station",
    subtitle: "About & Skills · Crew Deck",
    kind: "eva",
    pos: [19, 3.5, 16],
    radius: 1.4,
    orbitRadius: 6.2,
    orbitElevation: 1.2,
    lockRange: 19,
    accent: "#67e8f9",
  },
  {
    id: "relay",
    hotkey: "3",
    label: "Orbital Relay",
    subtitle: "Contact · Deep Space Uplink",
    kind: "relay",
    pos: PILOT_RELAY_POS,
    radius: 1.6,
    orbitRadius: 6.0,
    orbitElevation: 1.4,
    lockRange: 19,
    accent: "#38bdf8",
  },
  {
    id: "planet-0",
    hotkey: "4",
    label: "Sugbo",
    subtitle: "MSN-001 · Sugbo Now",
    kind: "planet",
    pos: [32, 2.0, -4],
    radius: 2.6,
    orbitRadius: 8.2,
    orbitElevation: 1.6,
    lockRange: 22,
    accent: "#5eead4",
    projectIndex: 0,
  },
  {
    id: "planet-1",
    hotkey: "5",
    label: "Volta",
    subtitle: "MSN-002 · Kuryentipid",
    kind: "planet",
    pos: [24, 6.2, -26],
    radius: 2.8,
    orbitRadius: 8.8,
    orbitElevation: 1.9,
    lockRange: 23,
    accent: "#fde047",
    projectIndex: 1,
  },
  {
    id: "planet-2",
    hotkey: "6",
    label: "Calendra",
    subtitle: "MSN-003 · Planado",
    kind: "planet",
    pos: [-4, 7.5, -36],
    radius: 3.0,
    orbitRadius: 9.8,
    orbitElevation: 2.4,
    lockRange: 25,
    accent: "#93c5fd",
    projectIndex: 2,
  },
  {
    id: "planet-3",
    hotkey: "7",
    label: "Echo",
    subtitle: "MSN-004 · MinuteMeeting",
    kind: "planet",
    pos: [-30, 3.8, -22],
    radius: 2.9,
    orbitRadius: 9.4,
    orbitElevation: 2.2,
    lockRange: 24,
    accent: "#f0abfc",
    projectIndex: 3,
  },
  {
    id: "planet-4",
    hotkey: "8",
    label: "Ignis",
    subtitle: "MSN-005 · Pantawid Pasada",
    kind: "planet",
    pos: [-34, -2.5, 8],
    radius: 2.5,
    orbitRadius: 8.0,
    orbitElevation: 1.5,
    lockRange: 22,
    accent: "#fb923c",
    projectIndex: 4,
  },
  {
    id: "planet-5",
    hotkey: "9",
    label: "Medica",
    subtitle: "MSN-006 · Clinic System",
    kind: "planet",
    pos: [-16, -4.0, 28],
    radius: 2.6,
    orbitRadius: 8.2,
    orbitElevation: 1.6,
    lockRange: 22,
    accent: "#6ee7b7",
    projectIndex: 5,
  },
  {
    id: "blackhole",
    hotkey: "0",
    label: "Anomaly",
    subtitle: "Sagittarius Event Horizon",
    kind: "blackhole",
    pos: [46, -5.5, 28],
    radius: 3.4,
    orbitRadius: 18.5,
    orbitElevation: 3.6,
    lockRange: 30,
    accent: "#a78bfa",
    tidalRadius: 16.0,
    captureRadius: 6.8,
  },
] as const

/** Closed scenic Autopilot Cruise loop sweeping past the spiral rim, EVA deck, planets, and outer vistas */
export const CRUISE_WAYPOINTS: readonly [number, number, number][] = [
  [12, 5.2, 22],
  [26, 4.4, 8],
  [29, 6.8, -14],
  [11, 9.2, -31],
  [-17, 7.0, -30],
  [-32, 1.4, -7],
  [-23, -1.2, 22],
  [-4, 3.6, 26],
] as const

export function getLandmarkById(id: string): StarLandmark | undefined {
  return STAR_LANDMARKS.find((l) => l.id === id)
}

export function getLandmarkByHotkey(key: string): StarLandmark | undefined {
  return STAR_LANDMARKS.find((l) => l.hotkey === key)
}
