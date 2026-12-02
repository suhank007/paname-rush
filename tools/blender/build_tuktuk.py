"""
Builds the Paname Rush tuk-tuk placeholder in Blender (headless) and exports it per docs/ASSET_SPEC.md.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
      --python tools/blender/build_tuktuk.py -- --out assets/generated/tuktuk \
      --liveries assets/placeholder/liveries [--preview <dir>]

Coordinates (Blender): +X = vehicle LEFT, -Y = FRONT, +Z = up. 1 unit = 1 metre.
glTF export converts this to +Y up, front = +Z.
"""
import bpy
import bmesh
import math
import os
import struct
import sys
import json
import zlib

import numpy as np
from mathutils import Vector, Matrix

# --------------------------------------------------------------------------------------
# CLI
# --------------------------------------------------------------------------------------
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default=None):
    if name in argv:
        return argv[argv.index(name) + 1]
    return default


OUT_DIR = os.path.abspath(arg("--out", "assets/generated/tuktuk"))
LIV_DIR = os.path.abspath(arg("--liveries", "assets/placeholder/liveries"))
PREVIEW_DIR = arg("--preview")
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(LIV_DIR, exist_ok=True)

ATLAS = 2048

# --------------------------------------------------------------------------------------
# Atlas layout (UV space, v up). Documented in docs/ASSET_SPEC.md
# rect = (u0, v0, u1, v1)
# --------------------------------------------------------------------------------------
REG = {
    "BODY_SIDE": (0.00, 0.72, 0.70, 1.00),
    "BODY_TOP": (0.72, 0.50, 1.00, 1.00),
    "BODY_FRONT": (0.00, 0.46, 0.35, 0.72),
    "EMBLEM_L": (0.36, 0.46, 0.61, 0.71),
    "EMBLEM_R": (0.50, 0.05, 0.75, 0.30),
    "CANOPY": (0.00, 0.00, 0.45, 0.35),
}
SW_Y0, SW_Y1 = 0.38, 0.44
SWATCH_NAMES = ["TRIM", "TYRE", "GLASS", "HEAD", "TAIL", "SEAT", "ACCENT", "BASE"]
for _i, _n in enumerate(SWATCH_NAMES):
    _u0 = 0.46 + _i * 0.065
    REG[_n] = (_u0, SW_Y0, _u0 + 0.055, SW_Y1)

INSET = 0.004


def region_uv(name, u, v):
    u0, v0, u1, v1 = REG[name]
    u = min(max(u, 0.0), 1.0)
    v = min(max(v, 0.0), 1.0)
    return (u0 + INSET + u * (u1 - u0 - 2 * INSET), v0 + INSET + v * (v1 - v0 - 2 * INSET))


def swatch_uv(name):
    u0, v0, u1, v1 = REG[name]
    return ((u0 + u1) / 2, (v0 + v1) / 2)


# --------------------------------------------------------------------------------------
# Tiny PNG writer + 5x7 font (for the UV template labels)
# --------------------------------------------------------------------------------------
def write_png(path, rgb):
    h, w, _ = rgb.shape
    raw = b"".join(b"\x00" + rgb[y].tobytes() for y in range(h))

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 9))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


FONT = {
    "A": [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    "B": ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
    "C": [".####", "#....", "#....", "#....", "#....", "#....", ".####"],
    "D": ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
    "E": ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
    "F": ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
    "G": [".####", "#....", "#....", "#.###", "#...#", "#...#", ".###."],
    "H": ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    "I": ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
    "L": ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
    "M": ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
    "N": ["#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"],
    "O": [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
    "P": ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
    "R": ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
    "S": [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
    "T": ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
    "U": ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
    "Y": ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
    "_": [".....", ".....", ".....", ".....", ".....", ".....", "#####"],
}


def draw_text(img, text, x, y, scale, color):
    """Draw text at pixel (x, y) top-left in a numpy image (row 0 = top)."""
    cx = x
    for ch in text:
        g = FONT.get(ch)
        if g is None:
            cx += 6 * scale
            continue
        for ry, row in enumerate(g):
            for rx, c in enumerate(row):
                if c == "#":
                    y0, x0 = y + ry * scale, cx + rx * scale
                    if 0 <= y0 < img.shape[0] - scale and 0 <= x0 < img.shape[1] - scale:
                        img[y0:y0 + scale, x0:x0 + scale] = color
        cx += 6 * scale


def px_rect(rect):
    u0, v0, u1, v1 = rect
    x0, x1 = int(round(u0 * ATLAS)), int(round(u1 * ATLAS))
    y0, y1 = int(round((1 - v1) * ATLAS)), int(round((1 - v0) * ATLAS))
    return x0, y0, x1, y1


def hexc(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.uint8)


# --------------------------------------------------------------------------------------
# Livery atlas painter
# --------------------------------------------------------------------------------------
LIVERIES = {
    "default_cobalt": dict(body="#2E5AAC", accent="#F2C230", second="#FFFFFF", canopy=["#F4EFE4", "#2E5AAC"], seat="#3A2A22", ink="#14213D"),
    "haussmann_cream": dict(body="#E9DFC6", accent="#B8975A", second="#6F8F7D", canopy=["#E9DFC6", "#6F8F7D"], seat="#4A3B30", ink="#3B3A36"),
    "metro_green": dict(body="#1E6B48", accent="#F1E7CD", second="#C9A227", canopy=["#1E6B48", "#F1E7CD"], seat="#2B2B2B", ink="#10281D"),
    "eiffel_bronze": dict(body="#7E5232", accent="#D9AA5B", second="#3B2A1C", canopy=["#7E5232", "#D9AA5B"], seat="#2A1D14", ink="#2A1D14"),
    "night_neon": dict(body="#14122B", accent="#00E5FF", second="#FF2D95", canopy=["#14122B", "#2B2160"], seat="#0B0A1A", ink="#000000"),
    "tricolore": dict(body="#F4F4F4", accent="#D62828", second="#1F3C88", canopy=["#1F3C88", "#F4F4F4", "#D62828"], seat="#1F3C88", ink="#1F3C88"),
    "seine_blue": dict(body="#3E86C7", accent="#CFE9F7", second="#1D4F7C", canopy=["#3E86C7", "#CFE9F7"], seat="#1D2F44", ink="#1D4F7C"),
    "zinc_roof": dict(body="#7C8A97", accent="#DDE3E8", second="#3E4A55", canopy=["#7C8A97", "#DDE3E8"], seat="#2F3840", ink="#3E4A55"),
    "pigalle_red": dict(body="#B3202A", accent="#151515", second="#F2C230", canopy=["#B3202A", "#151515"], seat="#151515", ink="#151515"),
}


def fill(img, rect, color):
    x0, y0, x1, y1 = px_rect(rect)
    img[y0:y1, x0:x1] = color


def paint_emblem(img, rect, pal):
    x0, y0, x1, y1 = px_rect(rect)
    h, w = y1 - y0, x1 - x0
    yy, xx = np.mgrid[0:h, 0:w]
    r = np.hypot(xx - w / 2, yy - h / 2) / (min(w, h) / 2)
    tile = img[y0:y1, x0:x1]
    tile[:] = hexc(pal["body"])
    tile[r < 0.96] = hexc(pal["second"])
    tile[r < 0.86] = hexc(pal["accent"])
    ink = hexc(pal["ink"])
    # Stylised tower silhouette (generic, not a logo)
    for row in range(int(h * 0.14), int(h * 0.86)):
        t = max(0.0, (row - h * 0.14) / (h * 0.72))  # 0 at top .. 1 at base
        half = (0.03 + 0.20 * t ** 2.2) * w
        a, b = int(w / 2 - half), int(w / 2 + half)
        tile[row, a:b] = ink
    for t in (0.38, 0.66):
        row = int(h * (0.14 + 0.72 * t))
        half = (0.03 + 0.20 * t ** 2.2) * w + 0.03 * w
        tile[row - 4:row + 4, int(w / 2 - half):int(w / 2 + half)] = ink


def paint_atlas(pal):
    img = np.zeros((ATLAS, ATLAS, 3), dtype=np.uint8)
    img[:] = hexc(pal["second"])
    body, accent, second = hexc(pal["body"]), hexc(pal["accent"]), hexc(pal["second"])
    # Body projections
    for name in ("BODY_SIDE", "BODY_TOP", "BODY_FRONT"):
        fill(img, REG[name], body)
    x0, y0, x1, y1 = px_rect(REG["BODY_SIDE"])
    H = y1 - y0
    img[y0 + int(H * 0.60):y0 + int(H * 0.72), x0:x1] = accent      # main stripe (z ~0.40-0.48)
    img[y0 + int(H * 0.76):y0 + int(H * 0.79), x0:x1] = second      # thin pinstripe
    x0, y0, x1, y1 = px_rect(REG["BODY_TOP"])
    W = x1 - x0
    img[y0:y1, x0 + int(W * 0.42):x0 + int(W * 0.58)] = accent       # racing stripe
    x0, y0, x1, y1 = px_rect(REG["BODY_FRONT"])
    H = y1 - y0
    img[y0 + int(H * 0.60):y0 + int(H * 0.72), x0:x1] = accent
    # Emblems
    paint_emblem(img, REG["EMBLEM_L"], pal)
    paint_emblem(img, REG["EMBLEM_R"], pal)
    # Canopy: vertical stripes
    x0, y0, x1, y1 = px_rect(REG["CANOPY"])
    cols = [hexc(c) for c in pal["canopy"]]
    n = 12
    for i in range(n):
        a = x0 + int((x1 - x0) * i / n)
        b = x0 + int((x1 - x0) * (i + 1) / n)
        img[y0:y1, a:b] = cols[i % len(cols)]
    # Swatches
    sw = {"TRIM": "#2B2B2F", "TYRE": "#151515", "GLASS": "#BFE6F2", "HEAD": "#FFF3C4", "TAIL": "#E02020"}
    for k, c in sw.items():
        fill(img, REG[k], hexc(c))
    fill(img, REG["SEAT"], hexc(pal["seat"]))
    fill(img, REG["ACCENT"], accent)
    fill(img, REG["BASE"], body)
    return img


def paint_uv_template():
    img = np.full((ATLAS, ATLAS, 3), 24, dtype=np.uint8)
    palette = [(231, 76, 60), (46, 204, 113), (52, 152, 219), (241, 196, 15), (155, 89, 182), (230, 126, 34), (26, 188, 156), (236, 240, 241)]
    for i, (name, rect) in enumerate(REG.items()):
        color = np.array(palette[i % len(palette)], dtype=np.uint8)
        x0, y0, x1, y1 = px_rect(rect)
        img[y0:y1, x0:x1] = (img[y0:y1, x0:x1] * 0.0 + color * 0.28).astype(np.uint8)
        img[y0:y0 + 6, x0:x1] = color
        img[y1 - 6:y1, x0:x1] = color
        img[y0:y1, x0:x0 + 6] = color
        img[y0:y1, x1 - 6:x1] = color
        draw_text(img, name, x0 + 14, y0 + 14, 5 if (x1 - x0) > 300 else 2, np.array([255, 255, 255], dtype=np.uint8))
    return img


# --------------------------------------------------------------------------------------
# Scene + materials
# --------------------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
scene.unit_settings.scale_length = 1.0

default_png = os.path.join(OUT_DIR, "tuktuk_atlas_default.png")
write_png(default_png, paint_atlas(LIVERIES["default_cobalt"]))
atlas_img = bpy.data.images.load(default_png)
atlas_img.name = "tuktuk_atlas"

MAT_SPECS = [
    # name, roughness, metallic, emissive(rgb), alpha
    ("mat_body", 0.45, 0.10, None, 1.0),
    ("mat_canopy", 0.90, 0.00, None, 1.0),
    ("mat_trim", 0.50, 0.60, None, 1.0),
    ("mat_tyre", 0.95, 0.00, None, 1.0),
    ("mat_glass", 0.10, 0.00, None, 0.35),
    ("mat_light_head", 0.30, 0.00, (1.0, 0.95, 0.78), 1.0),
    ("mat_light_tail", 0.30, 0.00, (1.0, 0.10, 0.08), 1.0),
]
M_BODY, M_CANOPY, M_TRIM, M_TYRE, M_GLASS, M_HEAD, M_TAIL = range(7)
SWATCH_BY_MAT = {M_TRIM: "TRIM", M_TYRE: "TYRE", M_GLASS: "GLASS", M_HEAD: "HEAD", M_TAIL: "TAIL", M_CANOPY: "SEAT"}


def make_materials():
    mats = []
    for name, rough, metal, emis, alpha in MAT_SPECS:
        m = bpy.data.materials.new(name)
        try:
            m.use_nodes = True
        except Exception:
            pass
        nt = m.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = atlas_img
        tex.interpolation = "Linear"
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Metallic"].default_value = metal
        if emis:
            bsdf.inputs["Emission Color"].default_value = (*emis, 1.0)
            bsdf.inputs["Emission Strength"].default_value = 1.0
        if alpha < 1.0:
            bsdf.inputs["Alpha"].default_value = alpha
            try:
                m.surface_render_method = "BLENDED"
            except Exception:
                pass
        mats.append(m)
    return mats


MATS = make_materials()

# uvmode values
UV_AUTO, UV_ROOF, UV_SEAT, UV_EMB_L, UV_EMB_R, UV_ACCENT, UV_BASE = range(7)

EMB_Y0, EMB_Z0, EMB_S = 0.19, 0.36, 0.26  # sticker footprint on the tub side wall


class Builder:
    def __init__(self):
        self.bm = bmesh.new()
        self.mode_layer = self.bm.faces.layers.int.new("uvmode")
        self.uv_layer = self.bm.loops.layers.uv.new("UVMap")

    def box(self, center, size, mat=M_BODY, mode=UV_AUTO, bevel=0.0, rot=None, taper_top=None):
        bm = self.bm
        res = bmesh.ops.create_cube(bm, size=1.0)
        verts = res["verts"]
        for v in verts:
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
            if taper_top and v.co.z > 0:
                v.co.x *= taper_top[0]
                v.co.y *= taper_top[1]
        if rot is not None:
            bmesh.ops.rotate(bm, verts=verts, cent=(0, 0, 0), matrix=rot)
        bmesh.ops.translate(bm, verts=verts, vec=Vector(center))
        for f in {f for v in verts for f in v.link_faces}:
            f.material_index = mat
            f[self.mode_layer] = mode
        if bevel > 0:
            edges = list({e for v in verts for e in v.link_edges})
            # bevel copies material + custom data from the adjacent faces
            bmesh.ops.bevel(bm, geom=edges, offset=bevel, offset_type="OFFSET", segments=2, profile=0.5, affect="EDGES")

    def cylinder(self, center, radius, depth, axis="Z", mat=M_TRIM, mode=UV_AUTO, segments=12, bevel=0.0, radius2=None):
        bm = self.bm
        res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments, radius1=radius,
                                    radius2=radius if radius2 is None else radius2, depth=depth)
        verts = res["verts"]
        if axis == "X":
            bmesh.ops.rotate(bm, verts=verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "Y"))
        elif axis == "Y":
            bmesh.ops.rotate(bm, verts=verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(90), 3, "X"))
        bmesh.ops.translate(bm, verts=verts, vec=Vector(center))
        for f in {f for v in verts for f in v.link_faces}:
            f.material_index = mat
            f[self.mode_layer] = mode
        if bevel > 0:
            # bevel only the two cap rims
            ring = []
            comp = {"X": 0, "Y": 1, "Z": 2}[axis]
            for e in {e for v in verts for e in v.link_edges}:
                a, b = e.verts
                if abs(abs((a.co - Vector(center))[comp]) - depth / 2) < 1e-4 and abs(abs((b.co - Vector(center))[comp]) - depth / 2) < 1e-4:
                    ring.append(e)
            bmesh.ops.bevel(bm, geom=ring, offset=bevel, offset_type="OFFSET", segments=2, profile=0.5, affect="EDGES")

    def arc_fender(self, center, radius, width, ang_deg, steps=9, thickness=0.03, mat=M_BODY, mode=UV_BASE):
        """Fender arc over a wheel. Angles are measured from straight up, positive towards the front (-Y)."""
        a0, a1 = math.radians(-ang_deg), math.radians(ang_deg)
        d = (a1 - a0) / steps
        seg = radius * d * 1.08
        for i in range(steps):
            th = a0 + d * (i + 0.5)
            pos = Vector(center) + Vector((0.0, -radius * math.sin(th), radius * math.cos(th)))
            self.box(pos, (width, seg, thickness), mat=mat, mode=mode, rot=Matrix.Rotation(th, 3, "X"))

    def finish(self, name, location, smooth_angle=35.0):
        bm = self.bm
        bm.normal_update()
        ml, uv = self.mode_layer, self.uv_layer
        for f in bm.faces:
            mi, md = f.material_index, f[ml]
            n = f.normal
            for lp in f.loops:
                lp[uv].uv = calc_uv(lp.vert.co, n, mi, md)
        for f in bm.faces:
            f.smooth = True
        for e in bm.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > math.radians(smooth_angle):
                e.smooth = False
        me = bpy.data.meshes.new(name + "_mesh")
        bm.to_mesh(me)
        bm.free()
        for m in MATS:
            me.materials.append(m)
        obj = bpy.data.objects.new(name, me)
        obj.location = location
        bpy.context.collection.objects.link(obj)
        return obj


def calc_uv(co, n, mi, md):
    if md == UV_EMB_L:
        if abs(n.x) > 0.5:
            return region_uv("EMBLEM_L", (co.y - EMB_Y0) / EMB_S, (co.z - EMB_Z0) / EMB_S)
        return swatch_uv("BASE")
    if md == UV_EMB_R:
        if abs(n.x) > 0.5:
            return region_uv("EMBLEM_R", (EMB_Y0 + EMB_S - co.y) / EMB_S, (co.z - EMB_Z0) / EMB_S)
        return swatch_uv("BASE")
    if md == UV_ROOF:
        return region_uv("CANOPY", (co.x + 0.75) / 1.5, (co.y + 0.65) / 2.15)
    if md == UV_SEAT:
        return swatch_uv("SEAT")
    if md == UV_ACCENT:
        return swatch_uv("ACCENT")
    if md == UV_BASE:
        return swatch_uv("BASE")
    if mi == M_BODY:
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        if ax >= ay and ax >= az:
            return region_uv("BODY_SIDE", (co.y + 1.5) / 3.0, co.z / 1.2)
        if az >= ay:
            return region_uv("BODY_TOP", (co.x + 0.75) / 1.5, (co.y + 1.5) / 3.0)
        return region_uv("BODY_FRONT", (co.x + 0.75) / 1.5, co.z / 1.2)
    return swatch_uv(SWATCH_BY_MAT.get(mi, "TRIM"))


# --------------------------------------------------------------------------------------
# Dimensions
# --------------------------------------------------------------------------------------
R = 0.30                     # wheel radius
HUB_F = Vector((0.0, -0.975, R))
HUB_RL = Vector((0.625, 0.975, R))
HUB_RR = Vector((-0.625, 0.975, R))
PIVOT = Vector((0.0, -0.975, 0.66))
HANDLEBAR_C = Vector((0.0, -0.40, 0.98))

# --------------------------------------------------------------------------------------
# BODY
# --------------------------------------------------------------------------------------
b = Builder()
# chassis & tub
b.box((0, 0.35, 0.32), (1.08, 1.90, 0.08), bevel=0.02)                          # floor pan
b.box((0.51, 0.675, 0.49), (0.06, 1.25, 0.26), bevel=0.012)                      # tub wall L
b.box((-0.51, 0.675, 0.49), (0.06, 1.25, 0.26), bevel=0.012)                     # tub wall R
b.box((0, 1.30, 0.49), (1.08, 0.06, 0.26), bevel=0.012)                          # tub back
b.box((0.547, 0.32, 0.49), (0.012, EMB_S, EMB_S), mode=UV_EMB_L)                 # emblem L
b.box((-0.547, 0.32, 0.49), (0.012, EMB_S, EMB_S), mode=UV_EMB_R)                # emblem R
# seats
b.box((0, 0.78, 0.62), (0.96, 0.62, 0.14), mat=M_CANOPY, mode=UV_SEAT, bevel=0.03)   # bench
b.box((0, 1.16, 0.88), (0.96, 0.10, 0.40), mat=M_CANOPY, mode=UV_SEAT, bevel=0.03)   # backrest
b.box((0, -0.12, 0.60), (0.36, 0.38, 0.14), mat=M_CANOPY, mode=UV_SEAT, bevel=0.03)  # driver seat
# front cowl + fender
b.box((0, -0.46, 0.62), (0.90, 0.34, 0.60), bevel=0.04, taper_top=(0.92, 1.0))
# rear fenders (arcs over the rear wheels; the front fender turns with the fork)
b.arc_fender(HUB_RL, 0.345, 0.22, 80)
b.arc_fender(HUB_RR, 0.345, 0.22, 80)
# motor / battery + axle + bumper
b.box((0, 0.88, 0.205), (0.80, 0.92, 0.17), mat=M_TRIM, bevel=0.02)
b.cylinder((0, 0.975, R), 0.025, 1.20, axis="X", mat=M_TRIM, segments=8)
b.box((0, 1.345, 0.36), (1.0, 0.05, 0.05), mat=M_TRIM, bevel=0.012)
# headlight
b.cylinder((0, -0.68, 0.84), 0.10, 0.08, axis="Y", mat=M_TRIM, segments=14)
b.cylinder((0, -0.73, 0.84), 0.075, 0.02, axis="Y", mat=M_HEAD, segments=14)
# tail lights
b.box((0.46, 1.34, 0.62), (0.12, 0.03, 0.07), mat=M_TAIL)
b.box((-0.46, 1.34, 0.62), (0.12, 0.03, 0.07), mat=M_TAIL)
# windshield (slanted) + frame pillars
b.box((0, -0.45, 1.26), (0.92, 0.02, 0.70), mat=M_GLASS, rot=Matrix.Rotation(math.radians(-16.4), 3, "X"))
b.cylinder((0.47, -0.45, 1.27), 0.02, 0.76, axis="Z", mat=M_TRIM, segments=8)
b.cylinder((-0.47, -0.45, 1.27), 0.02, 0.76, axis="Z", mat=M_TRIM, segments=8)
# rear pillars
b.cylinder((0.52, 1.28, 1.14), 0.022, 1.04, axis="Z", mat=M_TRIM, segments=8)
b.cylinder((-0.52, 1.28, 1.14), 0.022, 1.04, axis="Z", mat=M_TRIM, segments=8)
# canopy roof (tapered slab) + front visor
b.box((0, 0.425, 1.70), (1.44, 1.95, 0.09), mat=M_CANOPY, mode=UV_ROOF, bevel=0.015, taper_top=(0.86, 0.90))
b.box((0, -0.64, 1.63), (1.20, 0.22, 0.035), mat=M_CANOPY, mode=UV_ROOF, bevel=0.01,
      rot=Matrix.Rotation(math.radians(12), 3, "X"))
body_obj = b.finish("body", (0, 0, 0))

# --------------------------------------------------------------------------------------
# STEERING (fork + front wheel)
# --------------------------------------------------------------------------------------
def make_wheel(name, hub, width, with_spokes=True):
    w = Builder()
    w.cylinder((0, 0, 0), R, width, axis="X", mat=M_TYRE, segments=24, bevel=0.035)
    w.cylinder((0, 0, 0), 0.185, width + 0.012, axis="X", mat=M_TRIM, segments=20)
    w.cylinder((0, 0, 0), 0.05, width + 0.03, axis="X", mat=M_TRIM, segments=10)
    if with_spokes:
        for k in range(6):
            w.box((0, 0.115, 0), (width + 0.022, 0.13, 0.04), mat=M_BODY, mode=UV_ACCENT,
                  rot=Matrix.Rotation(math.radians(60 * k), 3, "X"))
    return w.finish(name, hub)


wheel_f = make_wheel("wheel_front", HUB_F, 0.13)
wheel_rl = make_wheel("wheel_rear_L", HUB_RL, 0.14)
wheel_rr = make_wheel("wheel_rear_R", HUB_RR, 0.14)

fk = Builder()
for sx in (-0.10, 0.10):
    fk.cylinder((sx, 0, -0.18), 0.02, 0.36, axis="Z", mat=M_TRIM, segments=8)   # relative to pivot
fk.arc_fender((0, 0, -0.36), 0.345, 0.24, 78)                                   # front fender turns with the wheel
fk.box((0, 0, -0.03), (0.26, 0.10, 0.03), mat=M_TRIM, bevel=0.008)             # fork crown
fork_obj = fk.finish("fork", PIVOT)

# handlebar
hb = Builder()
hb.cylinder((0, 0, 0), 0.018, 0.76, axis="X", mat=M_TRIM, segments=8)
hb.cylinder((0.33, 0, 0), 0.026, 0.14, axis="X", mat=M_TYRE, segments=8)
hb.cylinder((-0.33, 0, 0), 0.026, 0.14, axis="X", mat=M_TYRE, segments=8)
hb.cylinder((0, 0, -0.03), 0.02, 0.07, axis="Z", mat=M_TRIM, segments=8)
handlebar_obj = hb.finish("handlebar", HANDLEBAR_C)

# --------------------------------------------------------------------------------------
# Empties + hierarchy
# --------------------------------------------------------------------------------------
def empty(name, loc, size=0.12, kind="PLAIN_AXES"):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = kind
    e.empty_display_size = size
    e.location = loc
    bpy.context.collection.objects.link(e)
    return e


root = empty("tuktuk", (0, 0, 0), 0.3, "ARROWS")
steer = empty("steer_pivot", PIVOT, 0.15, "CIRCLE")
markers = [
    empty("fx_exhaust_L", (0.30, 1.36, 0.30)),
    empty("fx_exhaust_R", (-0.30, 1.36, 0.30)),
    empty("fx_smoke_L", (0.625, 0.975, 0.02)),
    empty("fx_smoke_R", (-0.625, 0.975, 0.02)),
    empty("light_head", (0.0, -0.74, 0.84)),
    empty("light_tail_L", (0.46, 1.36, 0.62)),
    empty("light_tail_R", (-0.46, 1.36, 0.62)),
    empty("cam_hood", (0.0, -0.20, 1.20)),
    empty("driver_seat", (0.0, -0.12, 0.67)),
]
bpy.context.view_layer.update()


def parent(child, par):
    child.parent = par
    child.matrix_parent_inverse = par.matrix_world.inverted()


for o in (body_obj, steer, wheel_rl, wheel_rr, handlebar_obj, *markers):
    parent(o, root)
bpy.context.view_layer.update()
for o in (fork_obj, wheel_f):
    parent(o, steer)
bpy.context.view_layer.update()

# --------------------------------------------------------------------------------------
# Report
# --------------------------------------------------------------------------------------
tri_total = 0
for o in bpy.data.objects:
    if o.type == "MESH":
        me = o.data
        t = sum(len(p.vertices) - 2 for p in me.polygons)
        tri_total += t
        print(f"MESH {o.name}: {t} tris")
print("TOTAL_TRIS", tri_total)

# --------------------------------------------------------------------------------------
# Export
# --------------------------------------------------------------------------------------
glb_path = os.path.join(OUT_DIR, "tuktuk.glb")
bpy.ops.object.select_all(action="DESELECT")
kwargs = dict(
    filepath=glb_path,
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_animations=False,
    export_cameras=False,
    export_materials="EXPORT",
    export_image_format="AUTO",
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=6,
    export_extras=False,
)
try:
    bpy.ops.export_scene.gltf(**kwargs)
except TypeError as exc:
    print("EXPORT_TYPEERROR", exc)
    for k in ("export_extras", "export_cameras"):
        kwargs.pop(k, None)
    bpy.ops.export_scene.gltf(**kwargs)
print("EXPORTED", glb_path, os.path.getsize(glb_path))

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_DIR, "tuktuk.blend"))

# Livery atlases + UV template (same layout as the embedded default)
for lid, pal in LIVERIES.items():
    write_png(os.path.join(LIV_DIR, lid + ".png"), paint_atlas(pal))
write_png(os.path.join(OUT_DIR, "tuktuk_uv_template.png"), paint_uv_template())
with open(os.path.join(OUT_DIR, "atlas_layout.json"), "w") as f:
    json.dump({"size": ATLAS, "regions": {k: list(v) for k, v in REG.items()}, "note": "UV rects (u0,v0,u1,v1), v up."}, f, indent=2)

# --------------------------------------------------------------------------------------
# Preview renders (optional)
# --------------------------------------------------------------------------------------
if PREVIEW_DIR:
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x, scene.render.resolution_y = 900, 560
    scene.render.film_transparent = False
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.55, 0.62, 0.72, 1)
    bg.inputs["Strength"].default_value = 0.9
    scene.world = world
    # ground
    bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, 0))
    gm = bpy.data.materials.new("ground")
    gm.use_nodes = True
    next(n for n in gm.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (0.35, 0.35, 0.37, 1)
    bpy.context.object.data.materials.append(gm)
    # sun
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(35))
    bpy.context.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = 40
    bpy.context.collection.objects.link(cam)
    scene.camera = cam
    target = Vector((0, 0.1, 0.8))
    views = {
        "front34": (3.9, -4.4, 1.9),
        "side": (6.2, 0.1, 1.0),
        "rear34": (-3.9, 4.3, 1.9),
        "top": (0.01, 0.1, 6.0),
    }
    for vn, pos in views.items():
        cam.location = pos
        d = target - Vector(pos)
        cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(PREVIEW_DIR, f"tuktuk_{vn}.png")
        bpy.ops.render.render(write_still=True)
        print("RENDERED", scene.render.filepath)
