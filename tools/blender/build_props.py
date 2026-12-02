"""
Builds the Paris street props for Paname Rush in Blender (headless) from the reference sheets in
assets/incoming/higgsfield/concept/ (kit_props_street.png, kit_props_places.png; see docs/CITY_KIT_PROMPTS.md).
One small vertex-coloured mesh per prop, no materials or textures (the game bakes every instance of a prop into one
geometry and tints by vertex colour):
  prop_morris.glb    Morris advertising column      (placed from OSM advertising=column)
  prop_fountain.glb  Wallace fountain               (placed from OSM amenity=fountain / drinking_water)
  prop_metro.glb     Art Nouveau Metro entrance     (placed from OSM railway=subway_entrance; no logo, no lettering)
  prop_lamp.glb      three-globe Haussmann lamp     (placed from OSM highway=street_lamp)
  prop_tree.glb      pruned flat-topped plane tree  (placed from OSM natural=tree; crown is pure white so the game can tint it)
  prop_kiosk.glb     newspaper kiosk                (modelled, not placed yet: no data source in the bake)

Run:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/blender/build_props.py -- \
      --out assets/generated/props [--preview <dir>]

Conventions: 1 unit = 1 m, origin on the ground at the centre of the footprint, +Z up (glTF export converts to +Y up).
Colours are authored in sRGB hex; the glTF exporter linearises them, which gives the same values as three.js hex colours. All props are original designs
inspired by public-domain street furniture (Morris, Wallace, Guimard); nothing carries lettering, logos or brands.
"""
import bpy
import math
import os
import random
import sys

from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


OUT_DIR = os.path.abspath(arg("--out", "assets/generated/props"))
PREVIEW_DIR = os.path.abspath(arg("--preview")) if arg("--preview") else None
os.makedirs(OUT_DIR, exist_ok=True)

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from propkit import Prop, export_glb, render_preview, tri_count  # noqa: E402


# ------------------------------------------------------------------------------------------------ colours
GREEN = "#2b6049"      # Paris street-furniture green, a little lighter than the code-built props so the shapes read on a dark road
GREEN_DK = "#1e4a38"
GREEN_LT = "#3f7d5e"
CREAM = "#e9d9b0"
GOLD = "#d4b86a"
LAMP = "#fff1c9"
AMBER = "#ffd98a"
GLASS = "#a9cfd6"
STONE = "#cbbf9f"
STONE_DK = "#a79d83"
IRON = "#23272b"
VOID = "#10151c"
RED = "#c8362b"
BLUE = "#3a5f9e"
YELLOW = "#e2b23a"
TEAL = "#3f8c8c"
ZINC = "#6f7c8b"
WHITE = "#ffffff"  # tree crown: pure white so the game tints it per instance


# ------------------------------------------------------------------------------------------------ the props
def build_morris():
    """Morris column: green plinth and drum, a cream poster band with four abstract posters, a domed cap and a gold finial."""
    p = Prop("morris")
    prof = [
        (0.68, 0.00), (0.68, 0.14), (0.62, 0.18), (0.62, 0.58), (0.575, 0.58), (0.575, 2.28), (0.62, 2.28), (0.62, 2.42),
        (0.70, 2.52), (0.70, 2.60), (0.60, 2.78), (0.42, 3.00), (0.20, 3.18), (0.06, 3.27), (0.06, 3.33), (0.0, 3.43),
    ]
    cols = [GREEN, GREEN, GREEN, GREEN_DK, CREAM, GREEN_DK, GREEN, GREEN, GREEN, GREEN, GREEN, GREEN, GREEN, GOLD, GOLD]
    p.lathe(prof, 10, cols)
    # four abstract posters (curved strips, no lettering) just proud of the poster band
    for a, z0, z1, c in ((0.3, 0.8, 1.7, RED), (1.9, 1.1, 2.1, BLUE), (3.3, 0.75, 1.55, YELLOW), (4.7, 1.3, 2.15, TEAL)):
        p.lathe([(0.585, z0), (0.585, z1)], 2, c, a0=a, a1=a + 0.95, close=False)
    return p.to_object(smooth_angle=50)


def build_fountain():
    """Wallace fountain: octagonal plinth and tapering shaft, a central core, four caryatid-like figures carrying a dome, a gold spout."""
    p = Prop("fountain")
    oct0 = math.pi / 8
    prof = [(0.66, 0.0), (0.66, 0.20), (0.50, 0.28), (0.44, 1.04), (0.57, 1.12), (0.57, 1.18), (0.0, 1.18)]
    p.lathe(prof, 8, [GREEN, GREEN, GREEN_DK, GREEN, GREEN_DK, GREEN], a0=oct0, a1=oct0 + 2 * math.pi)
    p.lathe([(0.20, 1.18), (0.20, 2.10)], 4, GREEN_DK)  # central core behind the figures
    for sx in (-1, 1):
        for sy in (-1, 1):
            fig = [(0.15, 1.18), (0.105, 1.70), (0.095, 1.88), (0.06, 1.93), (0.062, 2.03), (0.0, 2.10)]
            p.lathe(fig, 5, [GREEN_LT, GREEN_LT, GREEN, GREEN_LT, GREEN_LT], x=sx * 0.34, y=sy * 0.34)
    dome = [(0.50, 2.10), (0.60, 2.14), (0.60, 2.24), (0.44, 2.40), (0.22, 2.58), (0.07, 2.68), (0.0, 2.72)]
    p.lathe(dome, 8, [GREEN_DK, GREEN, GREEN, GREEN, GREEN, GOLD], a0=oct0, a1=oct0 + 2 * math.pi)
    p.box(0.0, -0.52, 0.74, 0.10, 0.20, 0.10, GOLD)      # spout
    p.box(0.0, -0.56, 0.52, 0.30, 0.20, 0.10, GREEN_DK)  # little basin
    return p.to_object(smooth_angle=45)


def build_metro():
    """Art Nouveau Metro entrance (Guimard-style, public-domain design language): stone kerb, dark stair opening, green
    railings on three sides, two whiplash posts into a pale glass canopy with a green rim, two amber globe lamps."""
    p = Prop("metro")
    p.box(0, 0, 0.06, 3.1, 2.3, 0.12, STONE)
    p.quad((-0.75, -1.05, 0.125), (0.75, -1.05, 0.125), (0.75, 0.9, 0.125), (-0.75, 0.9, 0.125), VOID)  # the stairs going down
    # railings: left, right (along y) and back (along x)
    for sx in (-1, 1):
        x = sx * 1.45
        p.box(x, -0.05, 0.96, 0.07, 2.1, 0.07, GREEN)             # top rail
        p.box(x, -0.05, 0.30, 0.05, 2.1, 0.36, GREEN_DK)          # kick panel
        for y in (-0.7, -0.05, 0.6):
            p.prism(x, y, 0.47, 0.95, 0.025, 3, GREEN_LT)          # balusters
    p.box(0, 1.05, 0.96, 3.0, 0.07, 0.07, GREEN)
    p.box(0, 1.05, 0.40, 2.9, 0.05, 0.5, GREEN_DK)
    # two big whiplash posts at the front, two plain ones behind
    for sx in (-1, 1):
        x = sx * 1.4
        p.tube([(x, -1.0, 0.12), (x, -1.0, 1.7), (x, -0.92, 2.2), (x, -0.62, 2.5), (x, -0.2, 2.6)], 0.07, GREEN)
        p.box(x, 1.05, 1.4, 0.1, 0.1, 2.5, GREEN)
    # canopy: an arch across the width, 6 columns x 3 rows (green front rim, glass, green back rim), top and underside
    def canopy_z(x, y):
        return 2.52 + 0.42 * (1 - (x / 1.55) ** 2) + 0.05 * (y + 1.1)
    ys = (-1.12, -0.88, 0.88, 1.12)
    xs = [-1.55 + 3.1 * i / 6 for i in range(7)]
    for row in range(3):
        c = GREEN if row != 1 else GLASS
        for i in range(6):
            q = [(xs[i], ys[row]), (xs[i + 1], ys[row]), (xs[i + 1], ys[row + 1]), (xs[i], ys[row + 1])]
            top = [(a, b, canopy_z(a, b)) for a, b in q]
            p.quad(top[0], top[1], top[2], top[3], c)                                           # upper face
            under = [(a, b, canopy_z(a, b) - 0.05) for a, b in q]
            p.quad(under[3], under[2], under[1], under[0], GREEN_DK if row != 1 else GLASS)     # underside
    # lamps under the front rim
    for sx in (-1, 1):
        p.box(sx * 0.9, -1.0, 2.62, 0.04, 0.04, 0.25, GREEN)
        p.blob(sx * 0.9, -1.0, 2.34, 0.17, 0.17, 0.20, 6, 4, AMBER)
    return p.to_object(smooth_angle=45)


def build_lamp():
    """Haussmann street lamp: fluted green pole on a stepped base, a three-globe candelabra at the top."""
    p = Prop("lamp")
    prof = [(0.16, 0.0), (0.16, 0.20), (0.09, 0.30), (0.09, 0.62), (0.055, 0.70), (0.055, 3.92), (0.08, 3.98), (0.0, 4.06)]
    p.lathe(prof, 6, [GREEN, GREEN_DK, GREEN, GREEN_LT, GREEN, GREEN_DK, GREEN_DK])
    for sx in (-1, 1):
        p.tube([(0, 0, 3.95), (sx * 0.28, 0, 4.02), (sx * 0.55, 0, 4.12)], 0.022, GREEN, sides=4)
        p.blob(sx * 0.55, 0, 4.30, 0.16, 0.16, 0.19, 6, 4, LAMP)
    p.blob(0, 0, 4.36, 0.20, 0.20, 0.24, 6, 4, LAMP)
    p.lathe([(0.09, 4.58), (0.0, 4.70)], 6, GREEN_DK)
    return p.to_object(smooth_angle=50)


def build_tree():
    """Pruned plane tree: tapering mottled trunk, a few splayed branches, a flat-topped crown of low-poly lumps (pure white
    so the game tints each tree)."""
    p = Prop("tree")
    rng = random.Random(7)
    tones = ["#8a7a5e", "#c9bfa3", "#6b6b48", "#a89878", "#d8cfb6"]
    prof = [(0.36, 0.0), (0.25, 0.35), (0.22, 1.6), (0.19, 2.7), (0.15, 3.7)]
    p.lathe(prof, 5, lambda i, k: tones[rng.randrange(len(tones))])
    for sx, sy in ((1.0, 0.2), (-0.8, 0.7), (-0.3, -1.0)):
        p.tube([(0, 0, 2.9), (sx * 0.5, sy * 0.5, 3.5), (sx * 1.2, sy * 1.2, 4.2)], 0.1, "#6a5a48", sides=4)
    for cx, cy, cz, rx, rz in ((0, 0, 4.45, 2.0, 1.05), (1.4, 0.6, 4.05, 1.5, 0.8), (-1.2, 0.9, 4.1, 1.5, 0.8), (-0.2, -1.4, 4.05, 1.5, 0.8)):
        p.blob(cx, cy, cz, rx, rx, rz, 5, 3, WHITE)
    return p.to_object(smooth_angle=85)


def build_kiosk():
    """Green newspaper kiosk (6 sides): plinth, green lower panels, cream upper panels, a service hatch with a striped awning, a
    zinc pitched roof and a gold finial. Not placed in the game yet."""
    p = Prop("kiosk")
    prof = [(0.88, 0.0), (0.88, 0.14), (0.82, 0.18), (0.82, 1.02), (0.92, 1.02), (0.92, 1.08), (0.80, 1.08), (0.80, 2.05), (0.92, 2.05), (0.92, 2.14), (1.0, 2.20)]
    cols = [GREEN_DK, GREEN, GREEN, GREEN_DK, GREEN_LT, GREEN_LT, CREAM, GREEN, GREEN, GREEN]
    p.lathe(prof, 6, cols, a0=4 * math.pi / 3, a1=4 * math.pi / 3 + 2 * math.pi)
    p.lathe([(1.0, 2.20), (0.55, 2.55), (0.18, 2.78), (0.06, 2.88), (0.0, 3.02)], 6, [ZINC, ZINC, ZINC, GOLD], a0=4 * math.pi / 3, a1=4 * math.pi / 3 + 2 * math.pi)
    # service hatch on the -Y face (a flat face because of the half-step rotation), dark opening and a striped awning
    hy = -0.80 * math.cos(math.pi / 6) - 0.02
    p.box(0, hy, 1.55, 0.62, 0.03, 0.62, VOID)
    p.box(0, hy - 0.12, 2.0, 0.95, 0.30, 0.04, RED, tilt=0.5)
    p.box(0.24, hy - 0.121, 2.0, 0.24, 0.30, 0.043, CREAM, tilt=0.5)
    p.box(-0.24, hy - 0.121, 2.0, 0.24, 0.30, 0.043, CREAM, tilt=0.5)
    return p.to_object(smooth_angle=45)


def build_bouquiniste():
    """A riverside bookseller's box (bouquiniste): the long dark-green box on the quai parapet with its lid propped up behind,
    rows of books in a tray and a plain cream signboard (no lettering). The back is on +Y, the front, towards the pavement, on -Y."""
    p = Prop("bouquiniste")
    rng = random.Random(11)
    p.box(0, 0.0, 0.28, 2.0, 0.78, 0.56, GREEN)                                        # the box
    p.box(0, 0.0, 0.575, 1.94, 0.72, 0.03, "#3a3326")                                  # tray bed
    p.box(0, -0.4, 0.5, 2.04, 0.04, 0.1, GREEN_DK)                                     # front trim
    p.box(0, 0.6, 1.2, 2.04, 0.05, 1.05, GREEN_LT, tilt=-0.28)                         # the lid, propped open behind
    p.box(0, 0.5, 1.22, 1.86, 0.02, 0.9, GREEN_DK, tilt=-0.28)                         # inside of the lid
    p.box(0, -0.425, 0.68, 1.7, 0.03, 0.14, CREAM)                                     # signboard, left blank
    for x in (-0.85, 0.85):
        p.box(x, 0.1, 0.18, 0.1, 0.5, 0.36, "#6b4a32")                                 # legs
    tones = ["#a83a32", "#2f4f8a", "#e1c47a", "#4a6b4a", "#7a3f6b", "#d9d1bd", "#c9772e", "#2b2f3a"]
    for row, (y, tilt) in enumerate(((-0.12, 0.0), (0.2, 0.0))):
        x = -0.88
        while x < 0.9:
            w = 0.07 + rng.random() * 0.06
            h = 0.2 + rng.random() * 0.12
            p.box(x + w / 2, y, 0.59 + h / 2, w, 0.2, h, tones[rng.randrange(len(tones))])
            x += w + 0.012
    p.box(0.55, -0.31, 0.66, 0.4, 0.2, 0.04, "#d9d1bd", tilt=0.5)                      # a book laid open on the lip
    return p.to_object(smooth_angle=45)


BUILDERS = [build_morris, build_fountain, build_metro, build_lamp, build_tree, build_kiosk, build_bouquiniste]


# ------------------------------------------------------------------------------------------------ export and preview


for build in BUILDERS:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    obj = build()
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    pid = obj.name[len("prop_"):]
    bb = [v.co for v in obj.data.vertices]
    print(f"PROP {pid}: {tri_count(obj)} triangles, height {max(v.z for v in bb):.2f} m, half-width {max(max(abs(v.x), abs(v.y)) for v in bb):.2f} m")
    export_glb(os.path.join(OUT_DIR, f"prop_{pid}.glb"))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_DIR, f"prop_{pid}.blend"))
    if PREVIEW_DIR:
        os.makedirs(PREVIEW_DIR, exist_ok=True)
        render_preview(obj, pid, PREVIEW_DIR)
