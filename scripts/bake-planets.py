"""
Headless Blender 5.3 pipeline for photorealistic portfolio planets.

Generates:
  1. public/textures/planets/<slug>/{albedo,normal[,clouds]}[-m].webp
     - albedo.webp:  2048x1024 sRGB
       * living (sugbo, medica) & molten (ignis): RGBA with full-res crisp Surface Mask in Alpha (0.50..1.0)
       * gas giants (volta, calendra, echo): RGB (storm elevation/AO lives in normal.webp Alpha)
     - normal.webp:  2048x1024 RGBA OpenGL +Y tangent normal (RGB) + Cavity AO (Alpha, 0.50..1.0)
     - clouds.webp:  2048x1024 RGB cumulus (R), cirrus (G), thickness (B) [sugbo & medica]
     - *-m.webp:     Mobile tier (1024x512 albedo & clouds, 512x256 normal)
  2. public/models/planet-kit.glb (< 150 KB)
     - Moon_Rocky, Moon_Icy (uniform spherified cubespheres, zero decimate artifacts),
       RingShard_A, RingShard_B, RingShard_C (faceted icy ring boulders), all with COLOR_0 cavity AO.
  3. Optional Cycles beauty & kit contact sheets (--preview-dir) for visual QA.

Usage:
  blender --background --factory-startup --python-exit-code 1 -P scripts/bake-planets.py -- \
      --out-root public --preview-dir <scratch_dir>
"""

import argparse
import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

# Exact palettes from src/data/content.ts
PLANETS = [
    {
        "index": 0,
        "slug": "sugbo",
        "name": "Sugbo",
        "kind": "living_archipelago",
        "a": "#04202e",
        "b": "#0e7490",
        "c": "#5eead4",
        "atmo": "#67e8f9",
        "seed": 1.3,
        "has_clouds": True,
        "has_ring": False,
        "has_albedo_mask": True,
        "normal_strength": 3.10,
    },
    {
        "index": 1,
        "slug": "volta",
        "name": "Volta",
        "kind": "gas_storm",
        "a": "#1e1b4b",
        "b": "#4338ca",
        "c": "#facc15",
        "atmo": "#fde047",
        "seed": 8.61,
        "has_clouds": False,
        "has_ring": False,
        "has_albedo_mask": False,
        "normal_strength": 1.55,
    },
    {
        "index": 2,
        "slug": "calendra",
        "name": "Calendra",
        "kind": "gas_ice",
        "a": "#0f1a4a",
        "b": "#4a61e8",
        "c": "#c7d2fe",
        "atmo": "#93c5fd",
        "ring": "#c7d2fe",
        "seed": 15.92,
        "has_clouds": False,
        "has_ring": True,
        "has_albedo_mask": False,
        "normal_strength": 1.25,
    },
    {
        "index": 3,
        "slug": "echo",
        "name": "Echo",
        "kind": "gas_chevron",
        "a": "#1a1442",
        "b": "#5865f2",
        "c": "#f0abfc",
        "atmo": "#a5b4fc",
        "ring": "#e9d5ff",
        "seed": 23.23,
        "has_clouds": False,
        "has_ring": True,
        "has_albedo_mask": False,
        "normal_strength": 1.40,
    },
    {
        "index": 4,
        "slug": "ignis",
        "name": "Ignis",
        "kind": "molten",
        "a": "#2a0d04",
        "b": "#c2410c",
        "c": "#fdba74",
        "atmo": "#fb923c",
        "seed": 30.54,
        "has_clouds": False,
        "has_ring": False,
        "has_albedo_mask": True,
        "normal_strength": 1.45,
    },
    {
        "index": 5,
        "slug": "medica",
        "name": "Medica",
        "kind": "living_biosphere",
        "a": "#03241d",
        "b": "#059669",
        "c": "#d1fae5",
        "atmo": "#6ee7b7",
        "seed": 37.85,
        "has_clouds": True,
        "has_ring": False,
        "has_albedo_mask": True,
        "normal_strength": 2.25,
    },
]


def hex_to_srgb(h: str):
    h = h.lstrip("#")
    return (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)


def srgb_to_linear_scalar(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear(h: str):
    r, g, b = hex_to_srgb(h)
    return (srgb_to_linear_scalar(r), srgb_to_linear_scalar(g), srgb_to_linear_scalar(b), 1.0)


def linear_to_srgb_np(x: np.ndarray) -> np.ndarray:
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1.0 / 2.4) - 0.055)


def make_color(r, g, b):
    return (srgb_to_linear_scalar(r), srgb_to_linear_scalar(g), srgb_to_linear_scalar(b), 1.0)


def setup_cycles_gpu(scene):
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    chosen = "CPU"
    for backend in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type == backend]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type == backend
                scene.cycles.device = "GPU"
                chosen = f"{backend} ({gpus[0].name})"
                break
        except Exception:
            continue
    if chosen == "CPU":
        scene.cycles.device = "CPU"
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = False
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    return chosen


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


# ---------------------------------------------------------------------------
# Shader node graph helpers (3D seamless spherical coordinates matching Three.js)
# ---------------------------------------------------------------------------


def add_node(nt, bl_idname):
    return nt.nodes.new(bl_idname)


def math_node(nt, op, a=None, b=None, clamp=False):
    n = add_node(nt, "ShaderNodeMath")
    n.operation = op
    n.use_clamp = clamp
    if a is not None:
        if isinstance(a, (int, float)):
            n.inputs[0].default_value = a
        else:
            nt.links.new(a, n.inputs[0])
    if b is not None:
        if isinstance(b, (int, float)):
            n.inputs[1].default_value = b
        else:
            nt.links.new(b, n.inputs[1])
    return n.outputs[0]


def map_range(nt, val, fmin, fmax, tmin=0.0, tmax=1.0, interp="SMOOTHSTEP", clamp=True):
    n = add_node(nt, "ShaderNodeMapRange")
    n.interpolation_type = interp
    n.clamp = clamp
    n.inputs["From Min"].default_value = fmin
    n.inputs["From Max"].default_value = fmax
    n.inputs["To Min"].default_value = tmin
    n.inputs["To Max"].default_value = tmax
    nt.links.new(val, n.inputs["Value"])
    return n.outputs["Result"]


def vmath(nt, op, a=None, b=None, scale=None):
    n = add_node(nt, "ShaderNodeVectorMath")
    n.operation = op
    if a is not None:
        if isinstance(a, (tuple, list)):
            n.inputs[0].default_value = a
        else:
            nt.links.new(a, n.inputs[0])
    if b is not None:
        if isinstance(b, (tuple, list)):
            n.inputs[1].default_value = b
        else:
            nt.links.new(b, n.inputs[1])
    if scale is not None:
        if isinstance(scale, (int, float)):
            n.inputs["Scale"].default_value = scale
        else:
            nt.links.new(scale, n.inputs["Scale"])
    return n.outputs["Vector"] if "Vector" in n.outputs and op not in ("DOT_PRODUCT", "DISTANCE", "LENGTH") else n.outputs["Value"]


def mix_color(nt, fac, c1, c2, clamp_factor=True):
    n = add_node(nt, "ShaderNodeMix")
    n.data_type = "RGBA"
    n.clamp_factor = clamp_factor
    if isinstance(fac, (int, float)):
        n.inputs["Factor"].default_value = fac
    else:
        nt.links.new(fac, n.inputs["Factor"])
    if isinstance(c1, (tuple, list)):
        n.inputs["A"].default_value = c1
    else:
        nt.links.new(c1, n.inputs["A"])
    if isinstance(c2, (tuple, list)):
        n.inputs["B"].default_value = c2
    else:
        nt.links.new(c2, n.inputs["B"])
    return n.outputs["Result"]


def mix_float(nt, fac, a, b, clamp_factor=True):
    n = add_node(nt, "ShaderNodeMix")
    n.data_type = "FLOAT"
    n.clamp_factor = clamp_factor
    if isinstance(fac, (int, float)):
        n.inputs["Factor"].default_value = fac
    else:
        nt.links.new(fac, n.inputs["Factor"])
    if isinstance(a, (int, float)):
        n.inputs["A"].default_value = a
    else:
        nt.links.new(a, n.inputs["A"])
    if isinstance(b, (int, float)):
        n.inputs["B"].default_value = b
    else:
        nt.links.new(b, n.inputs["B"])
    return n.outputs["Result"]


def noise_3d(nt, vec, scale=2.0, detail=8.0, roughness=0.55, lacunarity=2.05, distortion=0.0, noise_type="FBM"):
    n = add_node(nt, "ShaderNodeTexNoise")
    n.noise_dimensions = "3D"
    n.noise_type = noise_type
    n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = detail
    n.inputs["Roughness"].default_value = roughness
    n.inputs["Lacunarity"].default_value = lacunarity
    n.inputs["Distortion"].default_value = distortion
    nt.links.new(vec, n.inputs["Vector"])
    return n.outputs["Fac"], n.outputs["Color"]


def voronoi_3d(nt, vec, scale=4.0, feature="F1", randomness=1.0, detail=0.0, roughness=0.5):
    n = add_node(nt, "ShaderNodeTexVoronoi")
    n.voronoi_dimensions = "3D"
    n.feature = feature
    n.inputs["Scale"].default_value = scale
    n.inputs["Randomness"].default_value = randomness
    if "Detail" in n.inputs:
        n.inputs["Detail"].default_value = detail
    if "Roughness" in n.inputs:
        n.inputs["Roughness"].default_value = roughness
    nt.links.new(vec, n.inputs["Vector"])
    return n.outputs["Distance"]


def combine_xyz(nt, x, y, z):
    n = add_node(nt, "ShaderNodeCombineXYZ")
    for idx, val in enumerate((x, y, z)):
        if isinstance(val, (int, float)):
            n.inputs[idx].default_value = val
        else:
            nt.links.new(val, n.inputs[idx])
    return n.outputs["Vector"]


def separate_xyz(nt, vec):
    n = add_node(nt, "ShaderNodeSeparateXYZ")
    nt.links.new(vec, n.inputs["Vector"])
    return n.outputs["X"], n.outputs["Y"], n.outputs["Z"]


def sphere_dir_from_uv(nt):
    """Exact match for Three.js SphereGeometry UV mapping (planets.ts lines 108-112)."""
    tc = add_node(nt, "ShaderNodeTexCoord")
    u, v, _ = separate_xyz(nt, tc.outputs["UV"])
    phi = math_node(nt, "MULTIPLY", u, 2.0 * math.pi)
    one_minus_v = math_node(nt, "SUBTRACT", 1.0, v)
    theta = math_node(nt, "MULTIPLY", one_minus_v, math.pi)
    sin_t = math_node(nt, "SINE", theta)
    cos_t = math_node(nt, "COSINE", theta)
    sin_p = math_node(nt, "SINE", phi)
    cos_p = math_node(nt, "COSINE", phi)
    px = math_node(nt, "MULTIPLY", math_node(nt, "MULTIPLY", cos_p, -1.0), sin_t)
    py = cos_t
    pz = math_node(nt, "MULTIPLY", sin_p, sin_t)
    return combine_xyz(nt, px, py, pz), phi, theta, py


def twist_around_axis(nt, p, axis_tuple, angle_socket):
    ax = Vector(axis_tuple).normalized()
    k = (ax.x, ax.y, ax.z)
    c = math_node(nt, "COSINE", angle_socket)
    s = math_node(nt, "SINE", angle_socket)
    one_minus_c = math_node(nt, "SUBTRACT", 1.0, c)
    term1 = vmath(nt, "SCALE", p, scale=c)
    term2 = vmath(nt, "SCALE", vmath(nt, "CROSS_PRODUCT", k, p), scale=s)
    kdotp = vmath(nt, "DOT_PRODUCT", k, p)
    term3 = vmath(nt, "SCALE", k, scale=math_node(nt, "MULTIPLY", kdotp, one_minus_c))
    return vmath(nt, "ADD", vmath(nt, "ADD", term1, term2), term3)


def elliptical_storm_vortex(nt, p, center_tuple, rx, ry, twist_rad):
    """
    Authentic horizontally elongated planetary storm oval (like Jupiter's Great Red Spot or Neptune's Dark Spot).
    rx = zonal (east-west) half-width, ry = meridional (north-south) half-height on the unit sphere.
    """
    c = Vector(center_tuple).normalized()
    # Local east-west tangent T and north-south tangent B at storm center
    t_vec = Vector((c.z, 0.0, -c.x)).normalized()
    b_vec = c.cross(t_vec).normalized()
    diff = vmath(nt, "SUBTRACT", p, (c.x, c.y, c.z))
    du = math_node(nt, "DIVIDE", vmath(nt, "DOT_PRODUCT", diff, (t_vec.x, t_vec.y, t_vec.z)), rx)
    dv = math_node(nt, "DIVIDE", vmath(nt, "DOT_PRODUCT", diff, (b_vec.x, b_vec.y, b_vec.z)), ry)
    # Guard back hemisphere so opposite side of planet isn't affected
    front = map_range(nt, vmath(nt, "DOT_PRODUCT", p, (c.x, c.y, c.z)), 0.35, 0.72, 0.0, 1.0, "SMOOTHSTEP")
    d_ell = math_node(nt, "SQRT", math_node(nt, "ADD", math_node(nt, "MULTIPLY", du, du), math_node(nt, "MULTIPLY", dv, dv)))
    # Push back-hemisphere distance to 9.0
    d_safe = mix_float(nt, front, 9.0, d_ell)
    fall = map_range(nt, d_safe, 0.0, 1.65, 1.0, 0.0, "SMOOTHERSTEP")
    ang = math_node(nt, "MULTIPLY", math_node(nt, "MULTIPLY", fall, fall), twist_rad)
    q = twist_around_axis(nt, p, (c.x, c.y, c.z), ang)
    return q, d_safe, du, dv, fall


# ---------------------------------------------------------------------------
# 6 Bespoke Photorealistic Planet Graphs
# ---------------------------------------------------------------------------


def build_sugbo_graph(nt, p, py, cfg):
    """Sugbo: Deep pelagic ocean archipelago with luminous turquoise coral shelves & eroded island mountain spines."""
    s = vmath(nt, "ADD", p, (cfg["seed"], cfg["seed"] * 0.7, cfg["seed"] * 1.3))
    w1, _ = noise_3d(nt, s, scale=2.0, detail=6.0, roughness=0.55)
    w_vec = vmath(nt, "ADD", s, vmath(nt, "SCALE", combine_xyz(nt, w1, math_node(nt, "MULTIPLY", w1, -0.7), w1), scale=0.45))

    cont, _ = noise_3d(nt, w_vec, scale=1.9, detail=9.0, roughness=0.58, lacunarity=2.14, distortion=0.35)
    arch, _ = noise_3d(nt, w_vec, scale=5.2, detail=8.0, roughness=0.62, distortion=0.22)
    ridge_mtn, _ = noise_3d(nt, w_vec, scale=7.2, detail=11.0, roughness=0.60, lacunarity=2.18, noise_type="RIDGED_MULTIFRACTAL")
    canyon = voronoi_3d(nt, w_vec, scale=12.5, feature="DISTANCE_TO_EDGE", detail=3.0, roughness=0.55)
    canyon_cut = map_range(nt, canyon, 0.0, 0.13, 1.0, 0.0, "SMOOTHSTEP")

    base_h = math_node(nt, "ADD", math_node(nt, "MULTIPLY", cont, 0.76), math_node(nt, "MULTIPLY", arch, 0.24))
    land_boost = map_range(nt, base_h, 0.52, 0.72, 0.0, 1.0, "SMOOTHSTEP")
    mtn_h = math_node(nt, "MULTIPLY", ridge_mtn, math_node(nt, "MULTIPLY", land_boost, 0.34))
    raw_h = math_node(nt, "SUBTRACT", math_node(nt, "ADD", base_h, mtn_h), math_node(nt, "MULTIPLY", canyon_cut, math_node(nt, "MULTIPLY", land_boost, 0.045)))

    # Slightly higher sea level (~62% deep dramatic ocean, ~38% sculpted archipelagos & continents)
    sea_level = 0.545
    land_mask = map_range(nt, raw_h, sea_level - 0.0035, sea_level + 0.0045, 0.0, 1.0, "SMOOTHSTEP")
    ocean_mask = math_node(nt, "SUBTRACT", 1.0, land_mask, clamp=True)
    shelf = math_node(nt, "MULTIPLY", map_range(nt, raw_h, sea_level - 0.062, sea_level, 0.0, 1.0, "SMOOTHSTEP"), ocean_mask)
    deep_trench = map_range(nt, raw_h, 0.24, sea_level - 0.05, 0.0, 1.0, "SMOOTHSTEP")

    col_a = hex_to_linear(cfg["a"])
    col_b = hex_to_linear(cfg["b"])
    col_c = hex_to_linear(cfg["c"])
    abyss = make_color(0.010, 0.060, 0.115)
    pelagic = mix_color(nt, deep_trench, abyss, col_a)
    pelagic = mix_color(nt, map_range(nt, raw_h, 0.42, sea_level - 0.015, 0.0, 0.68), pelagic, col_b)
    # Crisp luminous turquoise coral reefs hugging island shores
    ocean_col = mix_color(nt, math_node(nt, "POWER", shelf, 1.45), pelagic, col_c)

    elev = map_range(nt, raw_h, sea_level, 0.90, 0.0, 1.0, "LINEAR")
    biome_n, _ = noise_3d(nt, s, scale=5.8, detail=7.0, roughness=0.60)
    sand_col = make_color(0.56, 0.72, 0.66)
    jungle_dark = make_color(0.032, 0.22, 0.24)
    jungle_mid = make_color(0.085, 0.41, 0.40)
    highland_slate = make_color(0.22, 0.31, 0.34)
    ridge_rock = make_color(0.42, 0.50, 0.54)
    snow_col = make_color(0.88, 0.95, 0.98)

    beach = map_range(nt, elev, 0.0, 0.04, 1.0, 0.0, "SMOOTHSTEP")
    veg = mix_color(nt, biome_n, jungle_dark, jungle_mid)
    land_col = mix_color(nt, beach, veg, sand_col)
    land_col = mix_color(nt, map_range(nt, elev, 0.22, 0.55, 0.0, 0.85), land_col, highland_slate)
    land_col = mix_color(nt, math_node(nt, "MULTIPLY", map_range(nt, ridge_mtn, 0.44, 0.85, 0.0, 1.0), map_range(nt, elev, 0.25, 0.62, 0.0, 1.0)), land_col, ridge_rock)
    land_col = mix_color(nt, map_range(nt, elev, 0.64, 0.86, 0.0, 0.92), land_col, snow_col)

    grit, _ = noise_3d(nt, s, scale=26.0, detail=8.0, roughness=0.65)
    land_col = mix_color(nt, map_range(nt, grit, 0.25, 0.75, 0.0, 0.20), land_col, make_color(0.02, 0.11, 0.14))

    albedo = mix_color(nt, land_mask, ocean_col, land_col)

    abs_y = math_node(nt, "ABSOLUTE", py)
    ice_edge = math_node(nt, "ADD", abs_y, math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", w1, 0.5), 0.14))
    ice = map_range(nt, ice_edge, 0.80, 0.89, 0.0, 1.0, "SMOOTHSTEP")
    albedo = mix_color(nt, ice, albedo, make_color(0.88, 0.95, 0.99))

    land_h = math_node(nt, "MULTIPLY", land_mask, map_range(nt, raw_h, sea_level, 0.92, 0.06, 1.0, "LINEAR"))
    height = math_node(nt, "MAXIMUM", land_h, math_node(nt, "MULTIPLY", ice, 0.08))

    ao_land = math_node(
        nt,
        "SUBTRACT",
        math_node(nt, "ADD", 0.60, math_node(nt, "MULTIPLY", elev, 0.38)),
        math_node(nt, "MULTIPLY", canyon_cut, 0.38),
        clamp=True,
    )
    ao = mix_float(nt, land_mask, 1.0, ao_land)
    final_ocean = math_node(nt, "MULTIPLY", ocean_mask, math_node(nt, "SUBTRACT", 1.0, ice), clamp=True)
    return albedo, height, ao, final_ocean


def build_medica_graph(nt, p, py, cfg):
    """Medica: Broad emerald super-continents carved by fjords, terraced highland plateaus & alpine peaks."""
    s = vmath(nt, "ADD", p, (cfg["seed"], cfg["seed"] * 0.45, cfg["seed"] * 0.92))
    w1, _ = noise_3d(nt, s, scale=1.55, detail=6.0, roughness=0.52)
    w_vec = vmath(nt, "ADD", s, vmath(nt, "SCALE", combine_xyz(nt, w1, math_node(nt, "MULTIPLY", w1, 0.6), math_node(nt, "MULTIPLY", w1, -0.8)), scale=0.52))

    cont, _ = noise_3d(nt, w_vec, scale=1.30, detail=8.0, roughness=0.54, lacunarity=2.08, distortion=0.26)
    fjord = voronoi_3d(nt, w_vec, scale=5.4, feature="DISTANCE_TO_EDGE", detail=4.0, roughness=0.58)
    fjord_carve = map_range(nt, fjord, 0.0, 0.11, 1.0, 0.0, "SMOOTHSTEP")
    mtn, _ = noise_3d(nt, w_vec, scale=5.8, detail=11.0, roughness=0.58, lacunarity=2.16, noise_type="RIDGED_MULTIFRACTAL")
    terrace_raw, _ = noise_3d(nt, s, scale=4.2, detail=7.0, roughness=0.55)

    raw_h = math_node(nt, "SUBTRACT", cont, math_node(nt, "MULTIPLY", fjord_carve, 0.085))
    land_boost = map_range(nt, raw_h, 0.48, 0.67, 0.0, 1.0, "SMOOTHSTEP")
    raw_h = math_node(nt, "ADD", raw_h, math_node(nt, "MULTIPLY", mtn, math_node(nt, "MULTIPLY", land_boost, 0.34)))

    sea_level = 0.495
    land_mask = map_range(nt, raw_h, sea_level - 0.0035, sea_level + 0.0045, 0.0, 1.0, "SMOOTHSTEP")
    ocean_mask = math_node(nt, "SUBTRACT", 1.0, land_mask, clamp=True)
    shelf = math_node(nt, "MULTIPLY", map_range(nt, raw_h, sea_level - 0.072, sea_level, 0.0, 1.0, "SMOOTHSTEP"), ocean_mask)

    col_a = hex_to_linear(cfg["a"])
    col_b = hex_to_linear(cfg["b"])
    col_c = hex_to_linear(cfg["c"])

    abyss = make_color(0.008, 0.078, 0.068)
    ocean_col = mix_color(nt, map_range(nt, raw_h, 0.20, sea_level - 0.025, 0.0, 0.85), abyss, col_a)
    ocean_col = mix_color(nt, math_node(nt, "POWER", shelf, 1.4), ocean_col, make_color(0.055, 0.46, 0.35))

    elev = map_range(nt, raw_h, sea_level, 0.88, 0.0, 1.0, "LINEAR")
    canopy_deep = make_color(0.022, 0.21, 0.15)
    canopy_lush = col_b
    steppe_sage = make_color(0.18, 0.48, 0.36)
    limestone_peak = make_color(0.56, 0.70, 0.62)
    snow_mint = col_c

    veg = mix_color(nt, terrace_raw, canopy_deep, canopy_lush)
    land_col = mix_color(nt, map_range(nt, elev, 0.20, 0.50, 0.0, 0.86), veg, steppe_sage)
    land_col = mix_color(nt, math_node(nt, "MULTIPLY", map_range(nt, mtn, 0.40, 0.82, 0.0, 1.0), map_range(nt, elev, 0.26, 0.64, 0.0, 1.0)), land_col, limestone_peak)
    land_col = mix_color(nt, map_range(nt, elev, 0.66, 0.88, 0.0, 0.96), land_col, snow_mint)
    land_col = mix_color(nt, math_node(nt, "MULTIPLY", fjord_carve, 0.46), land_col, make_color(0.015, 0.13, 0.10))

    albedo = mix_color(nt, land_mask, ocean_col, land_col)

    abs_y = math_node(nt, "ABSOLUTE", py)
    ice_edge = math_node(nt, "ADD", abs_y, math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", w1, 0.5), 0.14))
    ice = map_range(nt, ice_edge, 0.77, 0.87, 0.0, 1.0, "SMOOTHSTEP")
    albedo = mix_color(nt, ice, albedo, make_color(0.86, 0.96, 0.93))

    land_h = math_node(nt, "MULTIPLY", land_mask, map_range(nt, raw_h, sea_level, 0.92, 0.05, 1.0, "LINEAR"))
    height = math_node(nt, "MAXIMUM", land_h, math_node(nt, "MULTIPLY", ice, 0.09))

    ao_land = math_node(
        nt,
        "SUBTRACT",
        math_node(nt, "ADD", 0.62, math_node(nt, "MULTIPLY", elev, 0.36)),
        math_node(nt, "MULTIPLY", fjord_carve, 0.44),
        clamp=True,
    )
    ao = mix_float(nt, land_mask, 1.0, ao_land)
    final_ocean = math_node(nt, "MULTIPLY", ocean_mask, math_node(nt, "SUBTRACT", 1.0, ice), clamp=True)
    return albedo, height, ao, final_ocean


def build_volta_graph(nt, p, py, cfg):
    """Volta: Juno-style electric storm super-Jupiter with elongated elliptical Golden Megastorm & fluid eddies."""
    # Horizontally elongated 1.9:1 elliptical anticyclone nested naturally in the southern storm belt
    q1, d_main, _du1, _dv1, _f1 = elliptical_storm_vortex(nt, p, (0.68, -0.24, 0.69), rx=0.26, ry=0.14, twist_rad=5.2)
    q, d_sec, _du2, _dv2, _f2 = elliptical_storm_vortex(nt, q1, (-0.58, 0.32, -0.75), rx=0.17, ry=0.095, twist_rad=-4.0)
    qx, qy, qz = separate_xyz(nt, q)

    seed_v = (cfg["seed"], cfg["seed"] * 0.3, cfg["seed"] * 0.7)
    qs = vmath(nt, "ADD", q, seed_v)

    # Nested Juno-style fluid-dynamic shear turbulence (curling eddies + festoons along belt edges)
    w_macro, _ = noise_3d(nt, qs, scale=2.6, detail=7.0, roughness=0.58)
    shear_coord = combine_xyz(
        nt,
        math_node(nt, "ADD", math_node(nt, "MULTIPLY", qx, 1.9), math_node(nt, "MULTIPLY", w_macro, 0.65)),
        math_node(nt, "MULTIPLY", qy, 9.5),
        math_node(nt, "ADD", math_node(nt, "MULTIPLY", qz, 1.9), math_node(nt, "MULTIPLY", w_macro, -0.55)),
    )
    w2, _ = noise_3d(nt, vmath(nt, "ADD", shear_coord, seed_v), scale=2.6, detail=11.0, roughness=0.64, distortion=1.35)
    fine_eddy_base, _ = noise_3d(nt, vmath(nt, "ADD", shear_coord, (3.7, 1.2, 8.4)), scale=6.6, detail=12.0, roughness=0.66, distortion=0.95)
    juno_curl, _ = noise_3d(nt, vmath(nt, "ADD", shear_coord, (11.4, 4.8, 2.3)), scale=12.0, detail=12.0, roughness=0.68, distortion=0.72, noise_type="RIDGED_MULTIFRACTAL")
    fine_eddy = math_node(nt, "ADD", math_node(nt, "MULTIPLY", fine_eddy_base, 0.72), math_node(nt, "MULTIPLY", juno_curl, 0.28), clamp=True)

    # Deflect jet streams organically around the Great Golden Megastorm oval
    storm_deflect = math_node(nt, "MULTIPLY", map_range(nt, d_main, 0.5, 2.0, 1.0, 0.0, "SMOOTHSTEP"), 0.045)
    lat = math_node(
        nt,
        "ADD",
        math_node(nt, "ADD", qy, storm_deflect),
        math_node(
            nt,
            "ADD",
            math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", w_macro, 0.5), 0.16),
            math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", w2, 0.5), 0.10),
        ),
    )
    b1 = math_node(nt, "ADD", math_node(nt, "MULTIPLY", math_node(nt, "SINE", math_node(nt, "ADD", math_node(nt, "MULTIPLY", lat, 15.0), 0.4)), 0.5), 0.5)
    b2 = math_node(nt, "ADD", math_node(nt, "MULTIPLY", math_node(nt, "SINE", math_node(nt, "SUBTRACT", math_node(nt, "MULTIPLY", lat, 33.0), math_node(nt, "MULTIPLY", w2, 4.2))), 0.5), 0.5)
    b3 = math_node(nt, "ADD", math_node(nt, "MULTIPLY", math_node(nt, "COSINE", math_node(nt, "MULTIPLY", lat, 8.2)), 0.5), 0.5)

    band_h = math_node(nt, "ADD", math_node(nt, "MULTIPLY", b1, 0.42), math_node(nt, "ADD", math_node(nt, "MULTIPLY", b2, 0.26), math_node(nt, "MULTIPLY", b3, 0.32)))
    cloud_deck = math_node(nt, "ADD", math_node(nt, "MULTIPLY", band_h, 0.58), math_node(nt, "MULTIPLY", fine_eddy, 0.42), clamp=True)

    # Elliptical terraced Great Golden Megastorm + organic turbulent collar
    d_noisy = math_node(nt, "ADD", d_main, math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", fine_eddy, 0.5), 0.24))
    eye_outer = map_range(nt, d_noisy, 0.42, 1.05, 1.0, 0.0, "SMOOTHSTEP")
    eye_ring = math_node(nt, "MULTIPLY", map_range(nt, d_noisy, 0.22, 0.72, 0.0, 1.0, "SMOOTHSTEP"), eye_outer)
    eye_core = map_range(nt, d_noisy, 0.0, 0.58, 1.0, 0.0, "SMOOTHSTEP")
    sec_oval = map_range(nt, d_sec, 0.0, 0.85, 1.0, 0.0, "SMOOTHSTEP")

    col_a = hex_to_linear(cfg["a"])
    col_b = hex_to_linear(cfg["b"])
    col_c = hex_to_linear(cfg["c"])
    deep_trough = make_color(0.052, 0.042, 0.165)
    cobalt_haze = make_color(0.18, 0.22, 0.62)
    warm_ochre = make_color(0.76, 0.56, 0.17)
    gold_cream = make_color(0.99, 0.92, 0.56)

    albedo = mix_color(nt, map_range(nt, cloud_deck, 0.16, 0.58, 0.0, 1.0), deep_trough, col_a)
    albedo = mix_color(nt, map_range(nt, cloud_deck, 0.34, 0.74, 0.0, 1.0), albedo, mix_color(nt, w2, cobalt_haze, col_b))
    plumes = map_range(nt, math_node(nt, "ADD", math_node(nt, "MULTIPLY", b2, 0.42), math_node(nt, "MULTIPLY", fine_eddy, 0.72)), 0.58, 0.90, 0.0, 1.0)
    albedo = mix_color(nt, math_node(nt, "MULTIPLY", plumes, 0.86), albedo, mix_color(nt, w2, warm_ochre, col_c))

    # Paint turbulent collar + warm golden terraced oval eye
    collar = math_node(nt, "MULTIPLY", map_range(nt, d_noisy, 0.92, 1.25, 0.0, 1.0), map_range(nt, d_noisy, 1.12, 1.55, 0.80, 0.0))
    albedo = mix_color(nt, collar, albedo, deep_trough)
    albedo = mix_color(nt, math_node(nt, "MULTIPLY", eye_ring, 0.94), albedo, col_c)
    albedo = mix_color(nt, math_node(nt, "MULTIPLY", eye_core, 0.88), albedo, mix_color(nt, fine_eddy, warm_ochre, gold_cream))
    albedo = mix_color(nt, math_node(nt, "MULTIPLY", sec_oval, 0.70), albedo, gold_cream)

    polar_hood = map_range(nt, math_node(nt, "ABSOLUTE", py), 0.70, 0.96, 0.0, 0.60, "SMOOTHSTEP")
    albedo = mix_color(nt, polar_hood, albedo, make_color(0.055, 0.05, 0.19))

    height = math_node(
        nt,
        "ADD",
        math_node(nt, "MULTIPLY", cloud_deck, 0.62),
        math_node(nt, "ADD", math_node(nt, "MULTIPLY", eye_ring, 0.26), math_node(nt, "MULTIPLY", eye_core, 0.16)),
        clamp=True,
    )
    ao = map_range(nt, height, 0.16, 0.84, 0.50, 1.0, "SMOOTHSTEP")
    return albedo, height, ao, plumes


def build_calendra_graph(nt, p, py, cfg):
    """Calendra: High-res JWST/Voyager Neptune-Saturn ice giant with crisp laminar micro-bands & streaked methane cirrus."""
    # Elongated 2.2:1 elliptical dark storm ovals (authentic Neptune Great Dark Spot aspect ratio!)
    q1, d_spot1, du1, dv1, _ = elliptical_storm_vortex(nt, p, (-0.42, -0.22, 0.88), rx=0.22, ry=0.10, twist_rad=3.0)
    q, d_spot2, _du2, _dv2, _ = elliptical_storm_vortex(nt, q1, (0.66, 0.30, -0.69), rx=0.16, ry=0.075, twist_rad=-2.4)
    qx, qy, qz = separate_xyz(nt, q)
    seed_v = (cfg["seed"], cfg["seed"] * 0.5, cfg["seed"] * 0.2)

    # Rich multi-scale high-velocity laminar streaks & wispy methane-ice streamers
    laminar1 = combine_xyz(nt, math_node(nt, "MULTIPLY", qx, 1.25), math_node(nt, "MULTIPLY", qy, 18.0), math_node(nt, "MULTIPLY", qz, 1.25))
    laminar2 = combine_xyz(nt, math_node(nt, "MULTIPLY", qx, 2.4), math_node(nt, "MULTIPLY", qy, 34.0), math_node(nt, "MULTIPLY", qz, 2.4))
    w1, _ = noise_3d(nt, vmath(nt, "ADD", q, seed_v), scale=2.4, detail=7.0, roughness=0.55)
    streaks, _ = noise_3d(nt, vmath(nt, "ADD", laminar1, seed_v), scale=2.8, detail=12.0, roughness=0.64, distortion=0.68)
    micro_jets, _ = noise_3d(nt, vmath(nt, "ADD", laminar2, (4.1, 8.3, 1.7)), scale=3.8, detail=12.0, roughness=0.64, distortion=0.45)
    cirrus, _ = noise_3d(nt, vmath(nt, "ADD", laminar1, (9.2, 2.7, 4.1)), scale=5.4, detail=12.0, roughness=0.62, noise_type="RIDGED_MULTIFRACTAL")

    lat = math_node(nt, "ADD", qy, math_node(nt, "ADD", math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", w1, 0.5), 0.065), math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", streaks, 0.5), 0.032)))
    # Multi-harmonic Cassini-like fine laminar belts (broad zones + crisp thin hair-bands)
    b1 = math_node(nt, "ADD", math_node(nt, "MULTIPLY", math_node(nt, "SINE", math_node(nt, "MULTIPLY", lat, 12.0)), 0.5), 0.5)
    b2 = math_node(nt, "ADD", math_node(nt, "MULTIPLY", math_node(nt, "COSINE", math_node(nt, "ADD", math_node(nt, "MULTIPLY", lat, 28.0), math_node(nt, "MULTIPLY", streaks, 2.2))), 0.5), 0.5)
    b3 = math_node(nt, "ADD", math_node(nt, "MULTIPLY", math_node(nt, "SINE", math_node(nt, "MULTIPLY", lat, 62.0)), 0.5), 0.5)
    band_mix = math_node(nt, "ADD", math_node(nt, "MULTIPLY", b1, 0.45), math_node(nt, "ADD", math_node(nt, "MULTIPLY", b2, 0.35), math_node(nt, "MULTIPLY", b3, 0.20)))

    col_a = hex_to_linear(cfg["a"])
    col_b = hex_to_linear(cfg["b"])
    col_c = hex_to_linear(cfg["c"])
    deep_sapphire = make_color(0.032, 0.068, 0.24)
    cerulean = make_color(0.15, 0.31, 0.78)
    azure_mist = make_color(0.45, 0.62, 0.96)
    ice_white = make_color(0.88, 0.93, 1.0)

    albedo = mix_color(nt, map_range(nt, band_mix, 0.12, 0.85, 0.0, 1.0), deep_sapphire, col_a)
    albedo = mix_color(nt, map_range(nt, math_node(nt, "ADD", math_node(nt, "MULTIPLY", band_mix, 0.72), math_node(nt, "MULTIPLY", micro_jets, 0.28)), 0.28, 0.86, 0.0, 1.0), albedo, col_b)
    albedo = mix_color(nt, math_node(nt, "MULTIPLY", map_range(nt, streaks, 0.38, 0.82, 0.0, 1.0), 0.52), albedo, mix_color(nt, micro_jets, cerulean, azure_mist))

    # Crisp wind-sheared high-altitude methane-ice cirrus streaks
    ribbon_mask = math_node(nt, "MULTIPLY", map_range(nt, cirrus, 0.62, 0.90, 0.0, 1.0), map_range(nt, micro_jets, 0.45, 0.80, 0.0, 1.0))
    albedo = mix_color(nt, math_node(nt, "MULTIPLY", ribbon_mask, 0.85), albedo, mix_color(nt, 0.4, col_c, ice_white))

    # Great Dark Spot + realistic windswept southern-edge methane companion streak (NO closed circle!)
    d1_noisy = math_node(nt, "ADD", d_spot1, math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", micro_jets, 0.5), 0.18))
    dark_spot1 = map_range(nt, d1_noisy, 0.0, 0.92, 0.84, 0.0, "SMOOTHSTEP")
    # Companion clouds appear ONLY along the southern/trailing shear lip (dv1 < -0.15) broken by cirrus streaks
    south_lip = math_node(
        nt,
        "MULTIPLY",
        map_range(nt, dv1, -1.35, -0.35, 0.0, 1.0, "SMOOTHSTEP"),
        map_range(nt, dv1, -0.55, 0.05, 1.0, 0.0, "SMOOTHSTEP"),
    )
    zonal_span = map_range(nt, math_node(nt, "ABSOLUTE", du1), 0.0, 1.35, 1.0, 0.0, "SMOOTHSTEP")
    companion_wisp = math_node(nt, "MULTIPLY", math_node(nt, "MULTIPLY", south_lip, zonal_span), map_range(nt, cirrus, 0.42, 0.78, 0.0, 1.0))

    dark_spot2 = map_range(nt, d_spot2, 0.0, 0.88, 0.74, 0.0, "SMOOTHSTEP")
    albedo = mix_color(nt, dark_spot1, albedo, make_color(0.025, 0.055, 0.21))
    albedo = mix_color(nt, math_node(nt, "MULTIPLY", companion_wisp, 0.88), albedo, ice_white)
    albedo = mix_color(nt, dark_spot2, albedo, make_color(0.035, 0.075, 0.25))

    polar_hood = map_range(nt, math_node(nt, "ABSOLUTE", py), 0.68, 0.96, 0.0, 0.56, "SMOOTHSTEP")
    albedo = mix_color(nt, polar_hood, albedo, make_color(0.035, 0.07, 0.22))

    height = math_node(
        nt,
        "ADD",
        math_node(nt, "MULTIPLY", band_mix, 0.42),
        math_node(nt, "ADD", math_node(nt, "MULTIPLY", micro_jets, 0.18), math_node(nt, "ADD", math_node(nt, "MULTIPLY", ribbon_mask, 0.34), math_node(nt, "MULTIPLY", companion_wisp, 0.26))),
        clamp=True,
    )
    height = math_node(nt, "SUBTRACT", height, math_node(nt, "MULTIPLY", dark_spot1, 0.22), clamp=True)
    ao = map_range(nt, height, 0.14, 0.82, 0.58, 1.0, "SMOOTHSTEP")
    return albedo, height, ao, ribbon_mask


def build_echo_graph(nt, p, py, phi, cfg):
    """Echo: Intricate resonant violet-indigo-orchid gas giant with delicate chevron waves & subtle Cassini polar hexagon."""
    q1, d_vort1, _du1, _dv1, _ = elliptical_storm_vortex(nt, p, (0.40, 0.20, -0.89), rx=0.22, ry=0.11, twist_rad=4.2)
    q, d_vort2, _du2, _dv2, _ = elliptical_storm_vortex(nt, q1, (-0.56, -0.28, 0.78), rx=0.18, ry=0.095, twist_rad=-3.6)
    qx, qy, qz = separate_xyz(nt, q)
    seed_v = (cfg["seed"], cfg["seed"] * 0.6, cfg["seed"] * 0.4)

    # Delicate standing Rossby chevron waves along mid-latitude jets
    eq_env = map_range(nt, math_node(nt, "ABSOLUTE", qy), 0.0, 0.62, 1.0, 0.0, "SMOOTHSTEP")
    chev_wave = math_node(
        nt,
        "MULTIPLY",
        math_node(nt, "SINE", math_node(nt, "ADD", math_node(nt, "MULTIPLY", phi, 9.0), math_node(nt, "MULTIPLY", math_node(nt, "ABSOLUTE", qy), 22.0))),
        math_node(nt, "MULTIPLY", eq_env, 0.036),
    )

    # Subtle Cassini-style 6-sided north polar jet boundary (atmospheric color shift, NOT a drawn line!)
    north_env = map_range(nt, py, 0.72, 0.92, 0.0, 1.0, "SMOOTHSTEP")
    hex_wave = math_node(nt, "MULTIPLY", math_node(nt, "COSINE", math_node(nt, "MULTIPLY", phi, 6.0)), math_node(nt, "MULTIPLY", north_env, 0.034))

    w1, _ = noise_3d(nt, vmath(nt, "ADD", q, seed_v), scale=2.8, detail=7.0, roughness=0.58)
    billow_coord = combine_xyz(
        nt,
        math_node(nt, "MULTIPLY", qx, 1.85),
        math_node(nt, "MULTIPLY", math_node(nt, "ADD", qy, chev_wave), 14.5),
        math_node(nt, "MULTIPLY", qz, 1.85),
    )
    billows, _ = noise_3d(nt, vmath(nt, "ADD", billow_coord, seed_v), scale=3.0, detail=12.0, roughness=0.65, distortion=0.98)
    filaments, _ = noise_3d(nt, vmath(nt, "ADD", billow_coord, (5.3, 8.1, 2.4)), scale=6.0, detail=12.0, roughness=0.64, noise_type="RIDGED_MULTIFRACTAL")

    lat = math_node(
        nt,
        "ADD",
        math_node(nt, "ADD", qy, chev_wave),
        math_node(nt, "ADD", hex_wave, math_node(nt, "ADD", math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", w1, 0.5), 0.11), math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", billows, 0.5), 0.055))),
    )
    b1 = math_node(nt, "ADD", math_node(nt, "MULTIPLY", math_node(nt, "SINE", math_node(nt, "MULTIPLY", lat, 18.0)), 0.5), 0.5)
    b2 = math_node(nt, "ADD", math_node(nt, "MULTIPLY", math_node(nt, "COSINE", math_node(nt, "ADD", math_node(nt, "MULTIPLY", lat, 39.0), math_node(nt, "MULTIPLY", billows, 3.0))), 0.5), 0.5)
    b3 = math_node(nt, "ADD", math_node(nt, "MULTIPLY", math_node(nt, "SINE", math_node(nt, "MULTIPLY", lat, 9.5)), 0.5), 0.5)
    deck = math_node(nt, "ADD", math_node(nt, "MULTIPLY", b1, 0.42), math_node(nt, "ADD", math_node(nt, "MULTIPLY", b2, 0.28), math_node(nt, "MULTIPLY", b3, 0.30)))
    deck = math_node(nt, "ADD", math_node(nt, "MULTIPLY", deck, 0.68), math_node(nt, "MULTIPLY", billows, 0.32), clamp=True)

    col_a = hex_to_linear(cfg["a"])
    col_b = hex_to_linear(cfg["b"])
    col_c = hex_to_linear(cfg["c"])
    deep_plum = make_color(0.085, 0.062, 0.23)
    mid_violet = make_color(0.21, 0.17, 0.56)
    lavender_haze = make_color(0.58, 0.49, 0.94)

    # Smooth rich multi-stop violet-indigo-orchid stratification (no chunky black zebra stripes!)
    albedo = mix_color(nt, map_range(nt, deck, 0.15, 0.55, 0.0, 1.0), deep_plum, col_a)
    albedo = mix_color(nt, map_range(nt, deck, 0.32, 0.72, 0.0, 1.0), albedo, mid_violet)
    albedo = mix_color(nt, map_range(nt, deck, 0.52, 0.88, 0.0, 1.0), albedo, col_b)

    # Luminous sheared orchid-magenta & lavender high cloud wisps (distinct violet-rose identity vs Calendra)
    ribbon = map_range(nt, math_node(nt, "ADD", math_node(nt, "MULTIPLY", filaments, 0.62), math_node(nt, "MULTIPLY", b2, 0.44)), 0.50, 0.86, 0.0, 1.0)
    albedo = mix_color(nt, math_node(nt, "MULTIPLY", ribbon, 0.90), albedo, mix_color(nt, w1, lavender_haze, col_c))
    # Subtle rose-violet mid-band warmth so Echo reads unmistakably orchid/violet next to Calendra's sapphire
    albedo = mix_color(nt, math_node(nt, "MULTIPLY", map_range(nt, b3, 0.52, 0.90, 0.0, 1.0), 0.36), albedo, make_color(0.56, 0.32, 0.78))

    # Elliptical swirling iridescent storm ovals
    vort1 = math_node(nt, "MULTIPLY", map_range(nt, d_vort1, 0.0, 0.95, 0.82, 0.0, "SMOOTHSTEP"), map_range(nt, billows, 0.25, 0.75, 0.45, 1.0))
    vort2 = math_node(nt, "MULTIPLY", map_range(nt, d_vort2, 0.0, 0.90, 0.72, 0.0, "SMOOTHSTEP"), map_range(nt, billows, 0.25, 0.75, 0.45, 1.0))
    albedo = mix_color(nt, vort1, albedo, mix_color(nt, 0.55, lavender_haze, col_c))
    albedo = mix_color(nt, vort2, albedo, lavender_haze)

    # Subtle Cassini north polar hexagon basin (gentle dusky violet interior + soft misty edge)
    hex_lat = math_node(nt, "ADD", py, hex_wave)
    hex_basin = map_range(nt, hex_lat, 0.82, 0.88, 0.0, 0.62, "SMOOTHSTEP")
    albedo = mix_color(nt, hex_basin, albedo, make_color(0.075, 0.055, 0.22))
    polar_eye = map_range(nt, py, 0.93, 0.99, 0.0, 0.68, "SMOOTHSTEP")
    albedo = mix_color(nt, polar_eye, albedo, make_color(0.045, 0.028, 0.14))

    height = math_node(
        nt,
        "ADD",
        math_node(nt, "MULTIPLY", deck, 0.56),
        math_node(nt, "ADD", math_node(nt, "MULTIPLY", ribbon, 0.30), math_node(nt, "MULTIPLY", math_node(nt, "MAXIMUM", vort1, vort2), 0.22)),
        clamp=True,
    )
    ao = map_range(nt, height, 0.16, 0.84, 0.56, 1.0, "SMOOTHSTEP")
    return albedo, height, ao, ribbon


def build_ignis_graph(nt, p, py, cfg):
    """Ignis: Volcanic tectonic basalt/obsidian world with craggy highlands, shield calderas & glowing magma rifts."""
    s = vmath(nt, "ADD", p, (cfg["seed"], cfg["seed"] * 0.65, cfg["seed"] * 0.25))
    w1, _ = noise_3d(nt, s, scale=2.5, detail=6.0, roughness=0.58)
    w_vec = vmath(nt, "ADD", s, vmath(nt, "SCALE", combine_xyz(nt, w1, math_node(nt, "MULTIPLY", w1, -0.7), w1), scale=0.38))

    plate_edge1 = voronoi_3d(nt, w_vec, scale=3.0, feature="DISTANCE_TO_EDGE", detail=3.0, roughness=0.55)
    plate_edge2 = voronoi_3d(nt, w_vec, scale=7.6, feature="DISTANCE_TO_EDGE", detail=2.0, roughness=0.55)
    rift1 = map_range(nt, plate_edge1, 0.0, 0.068, 1.0, 0.0, "SMOOTHSTEP")
    rift2 = map_range(nt, plate_edge2, 0.0, 0.056, 1.0, 0.0, "SMOOTHSTEP")

    # Regional tectonic activity so vast ancient cratered volcanic shields contrast against blazing active rift belts
    activity, _ = noise_3d(nt, s, scale=1.65, detail=5.0, roughness=0.55)
    act_mask = map_range(nt, activity, 0.34, 0.72, 0.12, 1.0, "SMOOTHSTEP")

    d_cal1 = vmath(nt, "DISTANCE", p, (0.62, 0.24, 0.75))
    d_cal2 = vmath(nt, "DISTANCE", p, (-0.70, -0.32, -0.64))
    cal1_lake = map_range(nt, d_cal1, 0.0, 0.10, 1.0, 0.0, "SMOOTHSTEP")
    cal1_rim = map_range(nt, math_node(nt, "ABSOLUTE", math_node(nt, "SUBTRACT", d_cal1, 0.14)), 0.0, 0.055, 1.0, 0.0, "SMOOTHSTEP")
    cal2_lake = map_range(nt, d_cal2, 0.0, 0.08, 0.92, 0.0, "SMOOTHSTEP")
    cal2_rim = map_range(nt, math_node(nt, "ABSOLUTE", math_node(nt, "SUBTRACT", d_cal2, 0.11)), 0.0, 0.045, 0.85, 0.0, "SMOOTHSTEP")

    crat_d = voronoi_3d(nt, s, scale=9.5, feature="F1")
    crat_bowl = map_range(nt, crat_d, 0.0, 0.34, 0.0, 1.0, "SMOOTHSTEP")
    crat_rim = map_range(nt, math_node(nt, "ABSOLUTE", math_node(nt, "SUBTRACT", crat_d, 0.36)), 0.0, 0.085, 0.30, 0.0, "SMOOTHSTEP")
    # Secondary sharper medium-scale pockmarks across basalt shields
    crat2_d = voronoi_3d(nt, vmath(nt, "ADD", s, (6.4, 2.9, 9.1)), scale=19.0, feature="F1")
    crat2_bowl = map_range(nt, crat2_d, 0.0, 0.30, -0.09, 0.0, "SMOOTHSTEP")
    crat2_rim = map_range(nt, math_node(nt, "ABSOLUTE", math_node(nt, "SUBTRACT", crat2_d, 0.32)), 0.0, 0.08, 0.14, 0.0, "SMOOTHSTEP")

    rock_macro, _ = noise_3d(nt, w_vec, scale=4.4, detail=12.0, roughness=0.66, lacunarity=2.16, noise_type="RIDGED_MULTIFRACTAL")
    rock_micro, _ = noise_3d(nt, s, scale=22.0, detail=10.0, roughness=0.68)

    magma_rifts = math_node(nt, "ADD", math_node(nt, "MULTIPLY", rift1, act_mask), math_node(nt, "MULTIPLY", rift2, math_node(nt, "MULTIPLY", act_mask, 0.56)), clamp=True)
    magma = math_node(nt, "MAXIMUM", magma_rifts, math_node(nt, "MAXIMUM", cal1_lake, cal2_lake))
    slag, _ = noise_3d(nt, s, scale=13.0, detail=6.0, roughness=0.6)
    magma = math_node(nt, "MULTIPLY", magma, map_range(nt, slag, 0.16, 0.72, 0.42, 1.0, "SMOOTHSTEP"), clamp=True)
    magma_core = map_range(nt, magma, 0.25, 0.92, 0.0, 1.0, "SMOOTHSTEP")

    col_a = hex_to_linear(cfg["a"])
    col_b = hex_to_linear(cfg["b"])
    col_c = hex_to_linear(cfg["c"])
    # Lifted weathered charcoal-basalt & oxidized highland ash so impact craters read crisply in linear ACES space
    obsidian = make_color(0.11, 0.068, 0.056)
    ash_grey = make_color(0.26, 0.17, 0.135)
    iron_rust = make_color(0.44, 0.18, 0.085)
    sulfur_dust = make_color(0.52, 0.30, 0.14)
    white_hot = make_color(1.0, 0.95, 0.78)

    crust_col = mix_color(nt, rock_macro, obsidian, col_a)
    crust_col = mix_color(nt, map_range(nt, rock_micro, 0.30, 0.76, 0.0, 0.74), crust_col, ash_grey)
    # Highlight raised crater rims with slightly lighter weathered volcanic dust so craters read clearly from orbit
    crust_col = mix_color(nt, math_node(nt, "MULTIPLY", math_node(nt, "ADD", crat_rim, crat2_rim), 1.6, clamp=True), crust_col, make_color(0.34, 0.23, 0.18))
    crust_col = mix_color(nt, math_node(nt, "MULTIPLY", map_range(nt, rock_macro, 0.48, 0.85, 0.0, 0.65), map_range(nt, activity, 0.35, 0.80, 0.0, 1.0)), crust_col, iron_rust)
    crust_col = mix_color(nt, math_node(nt, "MULTIPLY", map_range(nt, rock_macro, 0.68, 0.94, 0.0, 0.45), map_range(nt, activity, 0.45, 0.85, 0.0, 1.0)), crust_col, sulfur_dust)

    lava_col = mix_color(nt, map_range(nt, magma_core, 0.0, 0.48, 0.0, 1.0), make_color(0.45, 0.05, 0.01), col_b)
    lava_col = mix_color(nt, map_range(nt, magma_core, 0.42, 0.82, 0.0, 1.0), lava_col, col_c)
    lava_col = mix_color(nt, map_range(nt, magma_core, 0.80, 1.0, 0.0, 1.0), lava_col, white_hot)

    albedo = mix_color(nt, map_range(nt, magma, 0.16, 0.54, 0.0, 1.0), crust_col, lava_col)

    crat_total = math_node(nt, "ADD", math_node(nt, "ADD", math_node(nt, "MULTIPLY", crat_bowl, 0.16), crat_rim), math_node(nt, "ADD", crat2_bowl, crat2_rim))
    plate_h = math_node(
        nt,
        "ADD",
        math_node(nt, "ADD", math_node(nt, "MULTIPLY", rock_macro, 0.50), math_node(nt, "MULTIPLY", rock_micro, 0.06)),
        math_node(nt, "ADD", crat_total, math_node(nt, "ADD", math_node(nt, "MULTIPLY", cal1_rim, 0.32), math_node(nt, "MULTIPLY", cal2_rim, 0.25))),
    )
    rift_carve = map_range(nt, magma, 0.08, 0.45, 1.0, 0.12, "SMOOTHSTEP")
    height = math_node(nt, "MULTIPLY", plate_h, rift_carve, clamp=True)
    ao = map_range(nt, height, 0.10, 0.78, 0.38, 1.0, "SMOOTHSTEP")
    return albedo, height, ao, magma_core


def build_clouds_graph(nt, p, py, cfg):
    """Natural satellite-photo clouds: wispy broken spiral cyclone arms (NO cartoon donut eyes!)."""
    seed_v = (cfg["seed"] * 2.1, cfg["seed"] * 0.9, cfg["seed"] * 1.4)
    if cfg["slug"] == "sugbo":
        # Gentle swirl warp ONLY (no uniform circular blob added!) so natural cloud bands curl like real typhoons
        q1, d1, _du1, _dv1, f1 = elliptical_storm_vortex(nt, p, (0.58, 0.26, 0.77), rx=0.28, ry=0.25, twist_rad=4.2)
        q, d2, _du2, _dv2, f2 = elliptical_storm_vortex(nt, q1, (-0.70, -0.22, -0.68), rx=0.24, ry=0.22, twist_rad=-3.8)
        qx, qy, qz = separate_xyz(nt, q)
        sw = combine_xyz(nt, qx, math_node(nt, "MULTIPLY", qy, 1.9), qz)
        w1, _ = noise_3d(nt, vmath(nt, "ADD", q, seed_v), scale=2.6, detail=8.0, roughness=0.58)
        c_raw, _ = noise_3d(nt, vmath(nt, "ADD", sw, vmath(nt, "SCALE", combine_xyz(nt, w1, math_node(nt, "MULTIPLY", w1, -0.5), w1), scale=0.72)), scale=3.3, detail=12.0, roughness=0.64, distortion=0.58)
        puff, _ = noise_3d(nt, vmath(nt, "ADD", sw, (2.4, 6.1, 8.3)), scale=9.5, detail=10.0, roughness=0.62)
        cirrus_raw, _ = noise_3d(nt, vmath(nt, "ADD", sw, (7.3, 2.1, 4.9)), scale=6.2, detail=10.0, roughness=0.60, distortion=0.42)
        # Organic noise-modulated spiral arms around typhoon systems (never a solid uniform disk!)
        arm_boost = math_node(nt, "MULTIPLY", math_node(nt, "MAXIMUM", f1, f2), math_node(nt, "MULTIPLY", map_range(nt, cirrus_raw, 0.44, 0.78, 0.0, 1.0), 0.30))
        # Subtle pinhole clearings at eye centers
        eye_clear = math_node(nt, "MINIMUM", map_range(nt, d1, 0.08, 0.24, 0.15, 1.0), map_range(nt, d2, 0.08, 0.24, 0.20, 1.0))
        c_sculpt = math_node(nt, "ADD", math_node(nt, "MULTIPLY", c_raw, 0.80), math_node(nt, "MULTIPLY", puff, 0.24))
        cumulus = math_node(nt, "MULTIPLY", map_range(nt, math_node(nt, "ADD", c_sculpt, arm_boost), 0.52, 0.78, 0.0, 1.0, "SMOOTHSTEP"), eye_clear)
        cirrus = map_range(nt, math_node(nt, "ADD", math_node(nt, "MULTIPLY", cirrus_raw, 0.70), math_node(nt, "MULTIPLY", c_raw, 0.32)), 0.56, 0.84, 0.0, 0.86, "SMOOTHSTEP")
    else:
        # Medica: serene sweeping mid-latitude frontal belts & delicate stretched cirrus (soft organic bend, no tight spiral!)
        q, _d1, _du1, _dv1, _ = elliptical_storm_vortex(nt, p, (-0.42, 0.38, 0.82), rx=0.40, ry=0.28, twist_rad=2.1)
        qx, qy, qz = separate_xyz(nt, q)
        sw = combine_xyz(nt, qx, math_node(nt, "MULTIPLY", qy, 2.45), qz)
        w1, _ = noise_3d(nt, vmath(nt, "ADD", q, seed_v), scale=2.2, detail=7.0, roughness=0.56)
        c_raw, _ = noise_3d(nt, vmath(nt, "ADD", sw, vmath(nt, "SCALE", combine_xyz(nt, w1, math_node(nt, "MULTIPLY", w1, 0.4), w1), scale=0.68)), scale=2.6, detail=12.0, roughness=0.62, distortion=0.64)
        puff, _ = noise_3d(nt, vmath(nt, "ADD", sw, (5.1, 1.8, 9.2)), scale=8.5, detail=10.0, roughness=0.60)
        cirrus_raw, _ = noise_3d(nt, vmath(nt, "ADD", sw, (3.4, 8.2, 1.7)), scale=5.6, detail=10.0, roughness=0.58, distortion=0.38)
        c_sculpt = math_node(nt, "ADD", math_node(nt, "MULTIPLY", c_raw, 0.80), math_node(nt, "MULTIPLY", puff, 0.24))
        cumulus = map_range(nt, c_sculpt, 0.52, 0.78, 0.0, 1.0, "SMOOTHSTEP")
        cirrus = map_range(nt, math_node(nt, "ADD", math_node(nt, "MULTIPLY", cirrus_raw, 0.70), math_node(nt, "MULTIPLY", c_raw, 0.32)), 0.56, 0.84, 0.0, 0.82, "SMOOTHSTEP")

    lat_fade = math_node(nt, "ADD", 0.55, math_node(nt, "MULTIPLY", map_range(nt, math_node(nt, "ABSOLUTE", py), 0.36, 0.94, 1.0, 0.0, "SMOOTHSTEP"), 0.45))
    cumulus = math_node(nt, "MULTIPLY", cumulus, lat_fade, clamp=True)
    cirrus = math_node(nt, "MULTIPLY", cirrus, lat_fade, clamp=True)
    thickness = map_range(nt, math_node(nt, "ADD", math_node(nt, "MULTIPLY", cumulus, 0.85), math_node(nt, "MULTIPLY", cirrus, 0.25)), 0.15, 0.92, 0.0, 1.0, "SMOOTHSTEP")
    return combine_xyz(nt, cumulus, cirrus, thickness)


# ---------------------------------------------------------------------------
# Cycles float32 baking & spherical-metric tangent normal synthesis
# ---------------------------------------------------------------------------


def make_bake_plane():
    mesh = bpy.data.meshes.new("BakeQuad")
    bm = bmesh.new()
    v0 = bm.verts.new((-1.0, -0.5, 0.0))
    v1 = bm.verts.new((1.0, -0.5, 0.0))
    v2 = bm.verts.new((1.0, 0.5, 0.0))
    v3 = bm.verts.new((-1.0, 0.5, 0.0))
    f = bm.faces.new((v0, v1, v2, v3))
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for loop, uv in zip(f.loops, ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))):
        loop[uv_layer].uv = uv
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new("BakeQuad", mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def bake_emit_to_numpy(obj, mat, socket, width, height, samples=8):
    nt = mat.node_tree
    for n in list(nt.nodes):
        if n.name in ("__EMIT__", "__OUT__", "__TARGET__"):
            nt.nodes.remove(n)

    emit = nt.nodes.new("ShaderNodeEmission")
    emit.name = "__EMIT__"
    nt.links.new(socket, emit.inputs["Color"])

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.name = "__OUT__"
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])

    img = bpy.data.images.new("__bake_tmp__", width=width, height=height, alpha=False, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"

    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.name = "__TARGET__"
    tex_node.image = img
    nt.nodes.active = tex_node

    scene = bpy.context.scene
    scene.cycles.samples = samples
    scene.render.bake.margin = 0
    scene.render.bake.use_clear = True

    with bpy.context.temp_override(
        object=obj,
        active_object=obj,
        selected_objects=[obj],
        selected_editable_objects=[obj],
    ):
        res = bpy.ops.object.bake(type="EMIT")
        if res != {"FINISHED"}:
            raise RuntimeError(f"Cycles EMIT bake failed: {res}")

    buf = np.empty(width * height * 4, dtype=np.float32)
    img.pixels.foreach_get(buf)
    arr = buf.reshape((height, width, 4)).copy()
    bpy.data.images.remove(img)
    return arr


def height_to_spherical_normal(height: np.ndarray, strength: float) -> np.ndarray:
    h, w = height.shape
    dh_dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5
    dh_dy = np.empty_like(height)
    dh_dy[1:-1, :] = (height[2:, :] - height[:-2, :]) * 0.5
    dh_dy[0, :] = height[1, :] - height[0, :]
    dh_dy[-1, :] = height[-1, :] - height[-2, :]

    v = (np.arange(h, dtype=np.float32) + 0.5) / h
    theta = (1.0 - v) * np.pi
    sin_t = np.maximum(np.sin(theta), 0.14)[:, None]

    step_scale = w / 2048.0
    gx = (dh_dx / sin_t) * (strength * 14.0 * step_scale)
    gy = dh_dy * (strength * 14.0 * step_scale)

    pole_fade = np.clip((np.sin(theta) - 0.04) / 0.14, 0.0, 1.0)[:, None]
    gx *= pole_fade
    gy *= pole_fade

    nx = -gx
    ny = -gy
    nz = np.ones_like(nx)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    nx *= inv_len
    ny *= inv_len
    nz *= inv_len

    out = np.empty((h, w, 3), dtype=np.float32)
    out[..., 0] = nx * 0.5 + 0.5
    out[..., 1] = ny * 0.5 + 0.5
    out[..., 2] = nz * 0.5 + 0.5
    return np.clip(out, 0.0, 1.0)


def downsample_box2x(arr: np.ndarray) -> np.ndarray:
    h, w, c = arr.shape
    return arr.reshape((h // 2, 2, w // 2, 2, c)).mean(axis=(1, 3)).astype(np.float32)


def renormalize_normals(normal_rgba: np.ndarray) -> np.ndarray:
    n = normal_rgba[..., :3] * 2.0 - 1.0
    l = np.maximum(np.sqrt(np.sum(n * n, axis=-1, keepdims=True)), 1e-6)
    n /= l
    out = normal_rgba.copy()
    out[..., :3] = np.clip(n * 0.5 + 0.5, 0.0, 1.0)
    return out


def quantize_alpha_mask(mask: np.ndarray, levels: int = 31) -> np.ndarray:
    """Packs masks into Safari/iOS-safe 0.50..1.0 alpha (preserves >=7-bit RGB under WebKit CGImage premultiply)."""
    m = np.clip(mask, 0.0, 1.0)
    m = np.where(m < 0.025, 0.0, np.where(m > 0.975, 1.0, m))
    m = np.round(m * levels) / float(levels)
    return 0.50 + 0.50 * m


def save_webp(arr: np.ndarray, filepath: str, quality: int, has_alpha: bool):
    """Writes exact 0..1 RGB or RGBA values to WebP with CHANNEL_PACKED (zero premultiply/gamma drift)."""
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    h, w, c = arr.shape
    if c == 3:
        buf = np.ones((h, w, 4), dtype=np.float32)
        buf[..., :3] = arr
    else:
        buf = arr.astype(np.float32)
    img = bpy.data.images.new("__save_tmp__", width=w, height=h, alpha=has_alpha, float_buffer=False)
    img.colorspace_settings.name = "Non-Color"
    img.alpha_mode = "CHANNEL_PACKED"
    img.pixels.foreach_set(np.clip(buf, 0.0, 1.0).ravel())
    img.filepath_raw = filepath
    img.file_format = "WEBP"
    img.save(filepath=filepath, quality=quality)
    bpy.data.images.remove(img)
    return os.path.getsize(filepath)


def bake_all_planets(out_root: str):
    plane = make_bake_plane()
    stats = {}
    tilt_stats = {}

    for cfg in PLANETS:
        slug = cfg["slug"]
        planet_dir = os.path.join(out_root, "textures", "planets", slug)
        os.makedirs(planet_dir, exist_ok=True)

        mat = bpy.data.materials.new(f"M_Bake_{slug}")
        plane.data.materials.clear()
        plane.data.materials.append(mat)
        nt = mat.node_tree
        nt.nodes.clear()

        p, phi, _theta, py = sphere_dir_from_uv(nt)
        kind = cfg["kind"]
        if kind == "living_archipelago":
            albedo_sock, height_sock, ao_sock, mask_sock = build_sugbo_graph(nt, p, py, cfg)
        elif kind == "living_biosphere":
            albedo_sock, height_sock, ao_sock, mask_sock = build_medica_graph(nt, p, py, cfg)
        elif kind == "gas_storm":
            albedo_sock, height_sock, ao_sock, mask_sock = build_volta_graph(nt, p, py, cfg)
        elif kind == "gas_ice":
            albedo_sock, height_sock, ao_sock, mask_sock = build_calendra_graph(nt, p, py, cfg)
        elif kind == "gas_chevron":
            albedo_sock, height_sock, ao_sock, mask_sock = build_echo_graph(nt, p, py, phi, cfg)
        elif kind == "molten":
            albedo_sock, height_sock, ao_sock, mask_sock = build_ignis_graph(nt, p, py, cfg)
        else:
            raise ValueError(f"Unknown planet kind: {kind}")

        data_sock = combine_xyz(nt, height_sock, ao_sock, mask_sock)

        albedo_lin = bake_emit_to_numpy(plane, mat, albedo_sock, 2048, 1024, samples=8)
        data_f32 = bake_emit_to_numpy(plane, mat, data_sock, 2048, 1024, samples=8)

        height_2k = np.clip(data_f32[..., 0], 0.0, 1.0)
        ao_2k = np.clip(data_f32[..., 1], 0.0, 1.0)
        mask_2k = np.clip(data_f32[..., 2], 0.0, 1.0)

        normal_2k_rgb = height_to_spherical_normal(height_2k, cfg["normal_strength"])
        slope = np.sqrt((normal_2k_rgb[..., 0] * 2.0 - 1.0) ** 2 + (normal_2k_rgb[..., 1] * 2.0 - 1.0) ** 2)
        ao_2k = np.clip(ao_2k * (1.0 - slope * 0.22), 0.18, 1.0)

        # Measure angular normal relief directly for QA verification
        tilts = np.degrees(np.arcsin(np.clip(slope, 0.0, 1.0)))
        if kind.startswith("living"):
            land_tilts = tilts[mask_2k < 0.2]
            tilt_stats[slug] = {
                "all_p90": round(float(np.percentile(tilts, 90)), 1),
                "land_p90": round(float(np.percentile(land_tilts, 90)) if len(land_tilts) else 0.0, 1),
                "p99": round(float(np.percentile(tilts, 99)), 1),
            }
        else:
            tilt_stats[slug] = {
                "median": round(float(np.median(tilts)), 1),
                "p90": round(float(np.percentile(tilts, 90)), 1),
                "p99": round(float(np.percentile(tilts, 99)), 1),
            }

        albedo_srgb = linear_to_srgb_np(albedo_lin[..., :3])

        p_stats = {}
        if cfg["has_albedo_mask"]:
            albedo_rgba_2k = np.empty((1024, 2048, 4), dtype=np.float32)
            albedo_rgba_2k[..., :3] = albedo_srgb
            albedo_rgba_2k[..., 3] = quantize_alpha_mask(mask_2k, levels=23)
            albedo_rgba_1k = downsample_box2x(albedo_rgba_2k)
            albedo_rgba_1k[..., 3] = quantize_alpha_mask((albedo_rgba_1k[..., 3] - 0.50) / 0.50, levels=23)
            p_stats["albedo.webp"] = save_webp(albedo_rgba_2k, os.path.join(planet_dir, "albedo.webp"), quality=84, has_alpha=True)
            p_stats["albedo-m.webp"] = save_webp(albedo_rgba_1k, os.path.join(planet_dir, "albedo-m.webp"), quality=80, has_alpha=True)
        else:
            albedo_rgb_1k = downsample_box2x(albedo_srgb)
            p_stats["albedo.webp"] = save_webp(albedo_srgb, os.path.join(planet_dir, "albedo.webp"), quality=84, has_alpha=False)
            p_stats["albedo-m.webp"] = save_webp(albedo_rgb_1k, os.path.join(planet_dir, "albedo-m.webp"), quality=80, has_alpha=False)

        # Full 2048x1024 desktop normal map (crisp mountain ridges, craters & storm terraces) + 512x256 mobile tier
        normal_rgba_2k = np.empty((1024, 2048, 4), dtype=np.float32)
        normal_rgba_2k[..., :3] = normal_2k_rgb
        normal_rgba_2k[..., 3] = ao_2k
        normal_rgba_1k = renormalize_normals(downsample_box2x(normal_rgba_2k))
        normal_rgba_512 = renormalize_normals(downsample_box2x(normal_rgba_1k))
        normal_rgba_2k[..., 3] = quantize_alpha_mask(normal_rgba_2k[..., 3], levels=15)
        normal_rgba_512[..., 3] = quantize_alpha_mask(normal_rgba_512[..., 3], levels=15)

        p_stats["normal.webp"] = save_webp(normal_rgba_2k, os.path.join(planet_dir, "normal.webp"), quality=79, has_alpha=True)
        p_stats["normal-m.webp"] = save_webp(normal_rgba_512, os.path.join(planet_dir, "normal-m.webp"), quality=82, has_alpha=True)

        if cfg["has_clouds"]:
            clouds_sock = build_clouds_graph(nt, p, py, cfg)
            # Full 2048x1024 satellite-sharp RGB clouds desktop / 1024x512 mobile
            clouds_f32 = bake_emit_to_numpy(plane, mat, clouds_sock, 2048, 1024, samples=8)
            clouds_rgb_2k = np.clip(clouds_f32[..., :3], 0.0, 1.0)
            clouds_rgb_1k = downsample_box2x(clouds_rgb_2k)
            p_stats["clouds.webp"] = save_webp(clouds_rgb_2k, os.path.join(planet_dir, "clouds.webp"), quality=82, has_alpha=False)
            p_stats["clouds-m.webp"] = save_webp(clouds_rgb_1k, os.path.join(planet_dir, "clouds-m.webp"), quality=78, has_alpha=False)

        stats[slug] = p_stats
        bpy.data.materials.remove(mat)

    bpy.data.objects.remove(plane, do_unlink=True)
    return stats, tilt_stats


# ---------------------------------------------------------------------------
# Headless procedural sculpting & QA for public/models/planet-kit.glb
# ---------------------------------------------------------------------------


def hash_noise_3d(pts: np.ndarray, seed: float) -> np.ndarray:
    x = pts + seed
    i = np.floor(x)
    f = x - i
    f = f * f * (3.0 - 2.0 * f)

    def h3(v):
        p = np.mod(v * 0.3183099 + np.array([0.71, 0.113, 0.419]), 1.0) * 17.0
        return np.mod(p[..., 0] * p[..., 1] * p[..., 2] * (p[..., 0] + p[..., 1] + p[..., 2]), 1.0)

    c000 = h3(i + np.array([0, 0, 0]))
    c100 = h3(i + np.array([1, 0, 0]))
    c010 = h3(i + np.array([0, 1, 0]))
    c110 = h3(i + np.array([1, 1, 0]))
    c001 = h3(i + np.array([0, 0, 1]))
    c101 = h3(i + np.array([1, 0, 1]))
    c011 = h3(i + np.array([0, 1, 1]))
    c111 = h3(i + np.array([1, 1, 1]))

    fx, fy, fz = f[..., 0], f[..., 1], f[..., 2]
    x00 = c000 + (c100 - c000) * fx
    x10 = c010 + (c110 - c010) * fx
    x01 = c001 + (c101 - c001) * fx
    x11 = c011 + (c111 - c011) * fx
    y0 = x00 + (x10 - x00) * fy
    y1 = x01 + (x11 - x01) * fy
    return y0 + (y1 - y0) * fz


def fbm_vec(pts: np.ndarray, seed: float, octaves: int = 4) -> np.ndarray:
    v = np.zeros(len(pts), dtype=np.float64)
    a = 0.5
    q = pts.copy()
    for k in range(octaves):
        v += a * hash_noise_3d(q, seed + k * 7.13)
        q = q * 2.07 + np.array([1.7, 9.2, 3.1])
        a *= 0.5
    return v / (1.0 - 0.5 ** octaves)


def create_cubesphere_mesh(name: str, cuts: int = 13):
    """
    Uniform spherified cube (no polar pinching, no destructive decimation slivers!).
    cuts=13 -> 14x14 quads/face -> 1,178 verts / 2,352 tris (~48 KB in GLB).
    """
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    for v in bm.verts:
        v.co = v.co.normalized()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def apply_vertex_ao(mesh: bpy.types.Mesh, ao_per_vert: np.ndarray):
    if "Col" in mesh.color_attributes:
        mesh.color_attributes.remove(mesh.color_attributes["Col"])
    attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    loop_verts = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get("vertex_index", loop_verts)
    vals = np.clip(ao_per_vert[loop_verts], 0.35, 1.0)
    rgba = np.ones((len(mesh.loops), 4), dtype=np.float32)
    rgba[:, 0] = vals
    rgba[:, 1] = vals
    rgba[:, 2] = vals
    attr.data.foreach_set("color", rgba.ravel())


def build_sculpted_moon(name: str, style: str, seed: int):
    rng = np.random.default_rng(seed)
    mesh = create_cubesphere_mesh(name, cuts=14)

    n_verts = len(mesh.vertices)
    coords = np.empty(n_verts * 3, dtype=np.float64)
    mesh.vertices.foreach_get("co", coords)
    coords = coords.reshape((n_verts, 3))
    dirs = coords / np.maximum(np.linalg.norm(coords, axis=1, keepdims=True), 1e-8)

    disp = np.zeros(n_verts, dtype=np.float64)
    ao = np.ones(n_verts, dtype=np.float64)

    if style == "rocky":
        # Non-stacking lunar impact craters (smooth silhouettes, crisp AO crater bowls & bright ejecta rims)
        crater_disp = np.zeros(n_verts, dtype=np.float64)
        for k in range(24):
            c = rng.normal(size=3)
            c /= np.linalg.norm(c)
            rad = rng.uniform(0.32, 0.48) if k < 6 else rng.uniform(0.18, 0.30)
            depth = rad * rng.uniform(0.11, 0.15)
            ang = np.arccos(np.clip(dirs @ c, -1.0, 1.0))
            u = ang / rad
            bowl = np.where(u < 1.0, -depth * np.maximum(1.0 - u * u, 0.0) ** 1.6, 0.0)
            rim = depth * 0.42 * np.exp(-((u - 1.04) / 0.28) ** 2)
            peak = depth * 0.24 * np.exp(-(u / 0.28) ** 2) if rad > 0.36 else 0.0
            # Blend without stacking deep negative pits on top of each other
            crater_disp = np.minimum(crater_disp, bowl) + np.maximum(rim + peak, 0.0) * 0.55
            ao -= np.where(u < 1.04, 0.36 * np.maximum(1.0 - u / 1.04, 0.0) ** 1.25, 0.0)
            ao += 0.14 * np.exp(-((u - 1.02) / 0.24) ** 2)

        regolith = (fbm_vec(dirs * 3.2, seed * 1.7, octaves=4) - 0.5) * 0.042
        disp = np.clip(crater_disp + regolith, -0.075, 0.055)
        ao = np.clip(ao + regolith * 2.8, 0.36, 1.0)
        oblate = np.array([1.0, 0.95, 0.98])
    else:
        # Europa / Enceladus icy moon: smooth tectonic fracture lineae + crisp shallow ice craters
        groove_disp = np.zeros(n_verts, dtype=np.float64)
        for _ in range(9):
            plane_n = rng.normal(size=3)
            plane_n /= np.linalg.norm(plane_n)
            offset = rng.uniform(-0.35, 0.35)
            d_gc = np.abs(dirs @ plane_n - offset)
            w_line = rng.uniform(0.052, 0.082)
            groove = -0.020 * np.exp(-(d_gc / w_line) ** 2)
            ridge = 0.012 * np.exp(-((np.abs(d_gc - w_line * 1.45)) / (w_line * 0.80)) ** 2)
            groove_disp = np.minimum(groove_disp, groove) + ridge * 0.45
            ao -= 0.34 * np.exp(-(d_gc / (w_line * 1.15)) ** 2)
            ao += 0.10 * np.exp(-((np.abs(d_gc - w_line * 1.45)) / (w_line * 0.80)) ** 2)

        crater_disp = np.zeros(n_verts, dtype=np.float64)
        for k in range(16):
            c = rng.normal(size=3)
            c /= np.linalg.norm(c)
            rad = rng.uniform(0.18, 0.32)
            depth = rad * 0.11
            ang = np.arccos(np.clip(dirs @ c, -1.0, 1.0))
            u = ang / rad
            bowl = np.where(u < 1.0, -depth * np.maximum(1.0 - u * u, 0.0) ** 1.6, 0.0)
            rim = depth * 0.38 * np.exp(-((u - 1.04) / 0.28) ** 2)
            crater_disp = np.minimum(crater_disp, bowl) + rim * 0.55
            ao -= np.where(u < 1.0, 0.28 * np.maximum(1.0 - u, 0.0), 0.0)

        ice_und = (fbm_vec(dirs * 3.8, seed * 2.3, octaves=4) - 0.5) * 0.028
        disp = np.clip(groove_disp + crater_disp + ice_und, -0.055, 0.042)
        ao = np.clip(ao + ice_und * 2.2, 0.40, 1.0)
        oblate = np.array([1.0, 0.96, 0.99])

    new_coords = dirs * (1.0 + disp)[:, None] * oblate[None, :]
    max_r = float(np.max(np.linalg.norm(new_coords, axis=1)))
    new_coords /= max_r
    mesh.vertices.foreach_set("co", new_coords.astype(np.float32).ravel())

    bm = bmesh.new()
    bm.from_mesh(mesh)
    # 1 gentle Laplacian smooth pass keeps crater edges clean with zero Cycles shadow-terminator teeth
    bmesh.ops.smooth_vert(bm, verts=bm.verts[:], factor=0.35, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    mesh.polygons.foreach_set("use_smooth", np.ones(len(mesh.polygons), dtype=bool))
    apply_vertex_ao(mesh, ao)
    mesh.update()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def build_ring_shard(name: str, seed: int):
    """Faceted jagged ice/rock asteroid fragment (~110-130 tris, crisp cleavage planes, unit radius)."""
    rng = np.random.default_rng(seed)
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    bm.to_mesh(mesh)
    bm.free()

    n_verts = len(mesh.vertices)
    coords = np.empty(n_verts * 3, dtype=np.float64)
    mesh.vertices.foreach_get("co", coords)
    coords = coords.reshape((n_verts, 3))
    dirs = coords / np.maximum(np.linalg.norm(coords, axis=1, keepdims=True), 1e-8)

    radii = np.ones(n_verts, dtype=np.float64)
    for _ in range(7):
        pn = rng.normal(size=3)
        pn /= np.linalg.norm(pn)
        cut_d = rng.uniform(0.55, 0.86)
        proj = dirs @ pn
        radii = np.minimum(radii, np.where(proj > 0.15, cut_d / np.maximum(proj, 0.15), 2.0))

    noise_r = (fbm_vec(dirs * 2.8, seed * 4.3, octaves=3) - 0.5) * 0.24
    radii = np.clip(radii + noise_r, 0.42, 1.15)
    aspect = np.array([rng.uniform(0.85, 1.2), rng.uniform(0.52, 0.78), rng.uniform(0.75, 1.05)])
    new_coords = dirs * radii[:, None] * aspect[None, :]
    new_coords -= new_coords.mean(axis=0, keepdims=True)
    new_coords /= float(np.max(np.linalg.norm(new_coords, axis=1)))

    vert_r = np.linalg.norm(new_coords, axis=1)
    ao = np.clip(0.50 + 0.52 * (vert_r - vert_r.min()) / max(vert_r.max() - vert_r.min(), 1e-5), 0.46, 1.0)

    mesh.vertices.foreach_set("co", new_coords.astype(np.float32).ravel())
    mesh.polygons.foreach_set("use_smooth", np.zeros(len(mesh.polygons), dtype=bool))
    apply_vertex_ao(mesh, ao)
    mesh.update()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    dec = obj.modifiers.new("Decimate", "DECIMATE")
    dec.ratio = 0.42
    with bpy.context.temp_override(object=obj, active_object=obj, selected_objects=[obj], selected_editable_objects=[obj]):
        bpy.ops.object.modifier_apply(modifier=dec.name)

    bm2 = bmesh.new()
    bm2.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm2, faces=bm2.faces)
    bm2.to_mesh(obj.data)
    bm2.free()
    obj.data.polygons.foreach_set("use_smooth", np.zeros(len(obj.data.polygons), dtype=bool))
    obj.data.update()
    return obj


def build_and_export_kit(out_root: str):
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)

    kit_objs = [
        build_sculpted_moon("Moon_Rocky", "rocky", seed=4101),
        build_sculpted_moon("Moon_Icy", "icy", seed=7207),
        build_ring_shard("RingShard_A", seed=9011),
        build_ring_shard("RingShard_B", seed=9029),
        build_ring_shard("RingShard_C", seed=9043),
    ]

    qa_summary = {}
    for obj in kit_objs:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        non_manifold = sum(1 for e in bm.edges if not e.is_manifold)
        degenerate = sum(1 for f in bm.faces if f.calc_area() < 1e-7)
        tris = sum(max(1, len(f.verts) - 2) for f in bm.faces)
        bm.free()
        qa_summary[obj.name] = {
            "verts": len(obj.data.vertices),
            "tris": tris,
            "non_manifold_edges": non_manifold,
            "degenerate_faces": degenerate,
            "dimensions": [round(float(d), 3) for d in obj.dimensions],
        }
        if non_manifold > 0:
            raise RuntimeError(f"QA failed: {obj.name} has {non_manifold} non-manifold edges")

    glb_path = os.path.join(out_root, "models", "planet-kit.glb")
    os.makedirs(os.path.dirname(glb_path), exist_ok=True)

    for o in bpy.data.objects:
        o.select_set(o in kit_objs)
    bpy.context.view_layer.objects.active = kit_objs[0]

    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_normals=True,
        export_tangents=False,
        export_texcoords=False,
        export_materials="NONE",
        export_vertex_color="ACTIVE",
        export_animations=False,
        export_cameras=False,
        export_lights=False,
    )
    glb_size = os.path.getsize(glb_path)
    return glb_path, glb_size, qa_summary, kit_objs


# ---------------------------------------------------------------------------
# Cycles beauty contact sheets (visual verification of exported assets)
# ---------------------------------------------------------------------------


def make_threejs_uv_sphere(name: str, radius: float, segs_u: int = 96, segs_v: int = 64):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = []
    for iv in range(segs_v + 1):
        v = iv / segs_v
        theta = (1.0 - v) * math.pi
        sin_t = math.sin(theta)
        cos_t = math.cos(theta)
        ring = []
        for iu in range(segs_u + 1):
            u = iu / segs_u
            phi = u * 2.0 * math.pi
            x = -math.cos(phi) * sin_t * radius
            y = -math.sin(phi) * sin_t * radius
            z = cos_t * radius
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)

    uv_layer = bm.loops.layers.uv.new("UVMap")
    for iv in range(segs_v):
        for iu in range(segs_u):
            v00 = rings[iv][iu]
            v10 = rings[iv][iu + 1]
            v11 = rings[iv + 1][iu + 1]
            v01 = rings[iv + 1][iu]
            try:
                f = bm.faces.new((v00, v10, v11, v01))
                uvs = (
                    (iu / segs_u, iv / segs_v),
                    ((iu + 1) / segs_u, iv / segs_v),
                    ((iu + 1) / segs_u, (iv + 1) / segs_v),
                    (iu / segs_u, (iv + 1) / segs_v),
                )
                for loop, uv in zip(f.loops, uvs):
                    loop[uv_layer].uv = uv
            except ValueError:
                pass

    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", np.ones(len(mesh.polygons), dtype=bool))
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def render_preview_sheets(out_root: str, preview_dir: str, kit_objs):
    os.makedirs(preview_dir, exist_ok=True)
    scene = bpy.context.scene

    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Punchy"
    except TypeError:
        scene.view_settings.look = "None"
    scene.world = bpy.data.worlds.new("SpaceWorld")
    wnt = scene.world.node_tree
    bg = next(n for n in wnt.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.005, 0.008, 0.018, 1.0)
    bg.inputs["Strength"].default_value = 1.0

    # --- Sheet 1: Full-frame Kit QA sheet (2 moons + 3 ring shards) ---
    kit_layout = [
        ("Moon_Rocky", (-2.45, 0.0, 0.05), 1.05, (0.62, 0.58, 0.56, 1.0), 0.86),
        ("Moon_Icy", (0.15, 0.0, 0.05), 1.05, (0.76, 0.85, 0.95, 1.0), 0.36),
        ("RingShard_A", (2.25, 0.0, 0.68), 0.44, (0.78, 0.86, 0.98, 1.0), 0.30),
        ("RingShard_B", (3.10, 0.0, -0.02), 0.44, (0.74, 0.82, 0.96, 1.0), 0.34),
        ("RingShard_C", (2.25, 0.0, -0.68), 0.44, (0.82, 0.88, 1.0, 1.0), 0.26),
    ]
    for name, loc, sc, base_col, rough in kit_layout:
        o = bpy.data.objects[name]
        o.location = loc
        o.scale = (sc, sc, sc)
        o.rotation_euler = (0.35, -0.25, 0.6)
        mat = bpy.data.materials.new(f"M_Prev_{name}")
        nt = mat.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        vcol = nt.nodes.new("ShaderNodeVertexColor")
        vcol.layer_name = "Col"
        mul = mix_color(nt, 1.0, base_col, vcol.outputs["Color"])
        mul.node.blend_type = "MULTIPLY"
        nt.links.new(mul, bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = rough
        o.data.materials.clear()
        o.data.materials.append(mat)

    sun_data = bpy.data.lights.new("SunKey", type="SUN")
    sun_data.energy = 4.6
    sun_data.angle = math.radians(1.5)
    sun = bpy.data.objects.new("SunKey", sun_data)
    sun.rotation_euler = (math.radians(64), math.radians(10), math.radians(-58))
    scene.collection.objects.link(sun)

    rim_data = bpy.data.lights.new("RimLight", type="SUN")
    rim_data.energy = 0.72
    rim_data.color = (0.55, 0.80, 1.0)
    rim = bpy.data.objects.new("RimLight", rim_data)
    rim.rotation_euler = (math.radians(-45), 0.0, math.radians(135))
    scene.collection.objects.link(rim)

    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens = 50
    cam = bpy.data.objects.new("Cam", cam_data)
    cam.location = (0.25, -10.8, 0.05)
    cam.rotation_euler = (math.radians(90), 0.0, 0.0)
    scene.collection.objects.link(cam)
    scene.camera = cam

    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1440
    scene.render.resolution_y = 620
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    kit_sheet = os.path.join(preview_dir, "planet-kit-sheet.png")
    scene.render.filepath = kit_sheet
    bpy.ops.render.render(write_still=True)

    # --- Sheet 2: All 6 Planets Beauty Sheet using the ACTUAL exported WebP textures ---
    for o in kit_objs:
        o.hide_render = True

    positions = [
        (-3.2, 0.0, 1.55),
        (0.0, 0.0, 1.55),
        (3.2, 0.0, 1.55),
        (-3.2, 0.0, -1.55),
        (0.0, 0.0, -1.55),
        (3.2, 0.0, -1.55),
    ]
    for cfg, pos in zip(PLANETS, positions):
        slug = cfg["slug"]
        sph = make_threejs_uv_sphere(f"Prev_{slug}", radius=1.08)
        sph.location = pos
        sph.rotation_euler = (0.12, 0.16 * (1 if cfg["index"] % 2 == 0 else -1), -0.45)

        mat = bpy.data.materials.new(f"M_PlanetPrev_{slug}")
        nt = mat.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")

        p_dir = os.path.join(out_root, "textures", "planets", slug)
        img_alb = bpy.data.images.load(os.path.join(p_dir, "albedo.webp"))
        img_alb.colorspace_settings.name = "sRGB"
        img_alb.alpha_mode = "CHANNEL_PACKED"

        img_nrm = bpy.data.images.load(os.path.join(p_dir, "normal.webp"))
        img_nrm.colorspace_settings.name = "Non-Color"
        img_nrm.alpha_mode = "CHANNEL_PACKED"

        t_alb = add_node(nt, "ShaderNodeTexImage")
        t_alb.image = img_alb
        t_nrm = add_node(nt, "ShaderNodeTexImage")
        t_nrm.image = img_nrm

        ao = map_range(nt, t_nrm.outputs["Alpha"], 0.50, 1.0, 0.0, 1.0)
        mask = map_range(nt, t_alb.outputs["Alpha"], 0.50, 1.0, 0.0, 1.0)

        ao_fac = mix_float(nt, ao, 0.45, 1.0)
        mul_n = add_node(nt, "ShaderNodeMix")
        mul_n.data_type = "RGBA"
        mul_n.blend_type = "MULTIPLY"
        mul_n.inputs["Factor"].default_value = 1.0
        nt.links.new(t_alb.outputs["Color"], mul_n.inputs["A"])
        nt.links.new(combine_xyz(nt, ao_fac, ao_fac, ao_fac), mul_n.inputs["B"])
        nt.links.new(mul_n.outputs["Result"], bsdf.inputs["Base Color"])

        nrm_map = add_node(nt, "ShaderNodeNormalMap")
        nrm_map.inputs["Strength"].default_value = 1.0
        nt.links.new(t_nrm.outputs["Color"], nrm_map.inputs["Color"])
        nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])

        if cfg["kind"].startswith("living"):
            rough = mix_float(nt, mask, 0.78, 0.14)
            nt.links.new(rough, bsdf.inputs["Roughness"])
        elif cfg["kind"] == "molten":
            # Realistic volcanic matte ash/rock mixed with selective obsidian glint
            rough = mix_float(nt, mask, mix_float(nt, ao, 0.84, 0.52), 0.94)
            nt.links.new(rough, bsdf.inputs["Roughness"])
            nt.links.new(t_alb.outputs["Color"], bsdf.inputs["Emission Color"])
            nt.links.new(math_node(nt, "MULTIPLY", mask, 3.0), bsdf.inputs["Emission Strength"])
        else:
            bsdf.inputs["Roughness"].default_value = 0.74

        sph.data.materials.append(mat)

        if cfg["has_clouds"]:
            cld = make_threejs_uv_sphere(f"PrevCloud_{slug}", radius=1.098, segs_u=72, segs_v=48)
            cld.location = pos
            cld.rotation_euler = sph.rotation_euler
            cmat = bpy.data.materials.new(f"M_CloudPrev_{slug}")
            cnt = cmat.node_tree
            cbsdf = next(n for n in cnt.nodes if n.type == "BSDF_PRINCIPLED")
            img_c = bpy.data.images.load(os.path.join(p_dir, "clouds.webp"))
            img_c.colorspace_settings.name = "Non-Color"
            tc = add_node(cnt, "ShaderNodeTexImage")
            tc.image = img_c
            c_r, c_g, _c_b = separate_xyz(cnt, tc.outputs["Color"])
            c_dens = math_node(cnt, "ADD", c_r, math_node(cnt, "MULTIPLY", c_g, 0.55), clamp=True)
            cbsdf.inputs["Base Color"].default_value = (0.94, 0.97, 1.0, 1.0)
            cbsdf.inputs["Roughness"].default_value = 0.88
            cnt.links.new(math_node(cnt, "MULTIPLY", c_dens, 0.84), cbsdf.inputs["Alpha"])
            cld.data.materials.append(cmat)

        if cfg["has_ring"]:
            bpy.ops.mesh.primitive_circle_add(vertices=128, radius=1.46, fill_type="NOTHING", location=pos)
            ring_obj = bpy.context.active_object
            ring_obj.name = f"PrevRing_{slug}"
            bm_r = bmesh.new()
            bm_r.from_mesh(ring_obj.data)
            inner_vs = list(bm_r.verts)
            outer_vs = [bm_r.verts.new(v.co * (2.28 / 1.46)) for v in inner_vs]
            n_r = len(inner_vs)
            for k in range(n_r):
                kn = (k + 1) % n_r
                bm_r.faces.new((inner_vs[k], outer_vs[k], outer_vs[kn], inner_vs[kn]))
            bm_r.to_mesh(ring_obj.data)
            bm_r.free()
            ring_obj.rotation_euler = (math.radians(24), math.radians(18 if cfg["index"] % 2 == 0 else -18), 0.0)
            rmat = bpy.data.materials.new(f"M_RingPrev_{slug}")
            rnt = rmat.node_tree
            rbsdf = next(n for n in rnt.nodes if n.type == "BSDF_PRINCIPLED")
            rbsdf.inputs["Base Color"].default_value = hex_to_linear(cfg["ring"])
            rbsdf.inputs["Roughness"].default_value = 0.45
            rbsdf.inputs["Alpha"].default_value = 0.40
            ring_obj.data.materials.append(rmat)

    cam.location = (0.0, -12.6, 0.0)
    cam.data.lens = 52
    sun.rotation_euler = (math.radians(66), math.radians(8), math.radians(-58))
    sun.data.energy = 5.4
    rim.data.energy = 0.45

    scene.render.resolution_x = 1800
    scene.render.resolution_y = 1120
    planet_sheet = os.path.join(preview_dir, "planets-beauty-sheet.png")
    scene.render.filepath = planet_sheet
    bpy.ops.render.render(write_still=True)
    return [planet_sheet, kit_sheet]


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-root", default="public")
    ap.add_argument("--preview-dir", default="")
    args = ap.parse_args(argv)
    out_root = os.path.abspath(args.out_root)
    preview_dir = os.path.abspath(args.preview_dir) if args.preview_dir else ""

    clear_scene()
    device = setup_cycles_gpu(bpy.context.scene)

    tex_stats, tilt_stats = bake_all_planets(out_root)
    glb_path, glb_size, kit_qa, kit_objs = build_and_export_kit(out_root)

    previews = []
    if preview_dir:
        previews = render_preview_sheets(out_root, preview_dir, kit_objs)

    desktop_bytes = sum(v for p in tex_stats.values() for k, v in p.items() if "-m." not in k)
    mobile_bytes = sum(v for p in tex_stats.values() for k, v in p.items() if "-m." in k)

    summary = {
        "ok": True,
        "cycles_device": device,
        "desktop_texture_kb": round(desktop_bytes / 1024, 1),
        "mobile_texture_kb": round(mobile_bytes / 1024, 1),
        "glb_path": glb_path,
        "glb_kb": round(glb_size / 1024, 1),
        "normal_tilts_deg": tilt_stats,
        "textures": {slug: {k: round(v / 1024, 1) for k, v in d.items()} for slug, d in tex_stats.items()},
        "kit_qa": kit_qa,
        "previews": previews,
    }
    print("@@JSON@@" + json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
