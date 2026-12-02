"""
Builds the eight Paris pedestrians (and three street-life figures: a police officer standing and whistling, a scooter rider) for Paname Rush in Blender (headless) from the reference sheet
assets/incoming/higgsfield/concept/people_pedestrians.png (see docs/CITY_KIT_PROMPTS.md "E1"):
  ped_businessman, ped_grandma, ped_tourist, ped_jogger, ped_student, ped_artist, ped_waiter, ped_child
One small vertex-coloured mesh each, no materials or textures, frozen in a walking pose (the game bobs them along the pavement
and tips them over for the cartoon knock-out). Chunky cartoon proportions, simple friendly faces, nothing branded and no text.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/blender/build_peds.py -- \
      --out assets/generated/peds [--preview <dir>]

Conventions: 1 unit = 1 m, origin on the ground between the feet, +Z up, the figure faces -Y in Blender (glTF export turns that
into +Z, which is how the game points a pedestrian along its walk). Colours are authored as sRGB hex (see propkit.py).
"""
import bpy
import math
import os
import sys

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


OUT_DIR = os.path.abspath(arg("--out", "assets/generated/peds"))
PREVIEW_DIR = os.path.abspath(arg("--preview")) if arg("--preview") else None
os.makedirs(OUT_DIR, exist_ok=True)

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from propkit import Prop, export_glb, render_preview, tri_count  # noqa: E402

SKIN = "#e8b08a"
SKIN_DK = "#b97d55"
SKIN_LT = "#f2c9a6"
DEEP = "#14161a"
WHITE = "#f4f1ea"
SHOE = "#2a2d34"
SNEAKER = "#f4f1ea"


def limb(p, x, y0, top_z, length, tx, ty, colour, swing):
    """A leg or arm as a box that hangs from (x, y0, top_z) and swings about that point by `swing` radians (positive: the foot or
    hand moves forward, toward -Y). Returns the far end (foot or hand) as (x, y, z)."""
    th = -swing  # Prop.box tilts the top toward -Y for a positive angle, which sends the far end back
    p.box(x, y0 + (length / 2) * math.sin(th), top_z - (length / 2) * math.cos(th), tx, ty, length, colour, tilt=th)
    return (x, y0 + length * math.sin(th), top_z - length * math.cos(th))


def head(p, z, r, hair, hair_style="short", face=True, skin=SKIN):
    p.blob(0, 0, z, r, r, r * 1.02, 8, 4, skin)
    if face:
        for sx in (-1, 1):
            p.box(sx * r * 0.34, -r * 0.95, z + r * 0.08, r * 0.2, 0.02, r * 0.26, DEEP)  # eyes
        p.box(0, -r * 0.97, z - r * 0.38, r * 0.34, 0.02, r * 0.1, "#b8574a")  # small mouth
    if hair_style == "short":
        p.blob(0, r * 0.1, z + r * 0.28, r * 1.06, r * 1.04, r * 0.78, 8, 3, hair)
    elif hair_style == "bun":
        p.blob(0, r * 0.1, z + r * 0.28, r * 1.06, r * 1.04, r * 0.78, 8, 3, hair)
        p.blob(0, r * 0.75, z + r * 0.78, r * 0.38, r * 0.38, r * 0.34, 6, 3, hair)
    elif hair_style == "ponytail":
        p.blob(0, r * 0.1, z + r * 0.28, r * 1.06, r * 1.04, r * 0.78, 8, 3, hair)
        p.tube([(0, r * 0.9, z + r * 0.45), (0, r * 1.55, z + r * 0.2), (0, r * 1.75, z - r * 0.5)], r * 0.22, hair, sides=5)
    elif hair_style == "curly":
        p.blob(0, r * 0.1, z + r * 0.3, r * 1.12, r * 1.1, r * 0.82, 8, 3, hair)
        for sx in (-1, 1):
            p.blob(sx * r * 0.95, r * 0.15, z + r * 0.05, r * 0.3, r * 0.3, r * 0.34, 5, 3, hair)


def person(p, scale=1.0, shirt="#3a5f9e", trousers="#2f3a4f", shoes=SHOE, hair="#4a3426", hair_style="short", skin=SKIN,
           stride=0.22, arm_swing=0.25, torso_len=0.56, garment_to=None, garment=None, short_legs=False, hood=None, face=True, arm_pose=None):
    """Shared body: legs, torso (optionally with a longer coat or smock), arms with hands, neck and head. Returns anchor points."""
    s = scale
    hip = 0.86 * s
    shoulder = hip + torso_len * s
    # legs, left forward and right back
    feet = []
    for side, sw in ((1, stride), (-1, -stride)):
        x = side * 0.1 * s
        if short_legs:  # shorts: trousers colour on the thigh, skin on the shin
            knee = limb(p, x, 0.0, hip, 0.4 * s, 0.16 * s, 0.17 * s, trousers, sw)
            foot = limb(p, x, knee[1], knee[2], 0.4 * s, 0.13 * s, 0.14 * s, skin, sw)
        else:
            foot = limb(p, x, 0.0, hip, 0.8 * s, 0.15 * s, 0.16 * s, trousers, sw)
        feet.append(foot)
        p.box(foot[0], foot[1] - 0.045 * s, 0.045 * s, 0.14 * s, 0.27 * s, 0.09 * s, shoes)
    # torso
    top = shoulder
    prof = [(0.17 * s, hip - 0.02 * s), (0.21 * s, hip + 0.1 * s), (0.23 * s, hip + 0.3 * s), (0.23 * s, top - 0.1 * s), (0.17 * s, top), (0.09 * s, top + 0.04 * s)]
    p.lathe(prof, 8, shirt, sxy=(1.0, 0.72))
    if garment_to is not None:  # a coat, smock or apron skirt hanging below the waist
        c = garment or shirt
        p.lathe([(0.23 * s, hip + 0.12 * s), (0.3 * s, garment_to + 0.15 * s), (0.33 * s, garment_to)], 8, c, sxy=(1.0, 0.8))
    # arms
    hands = []
    swings = arm_pose if arm_pose is not None else (-arm_swing, arm_swing)  # (side +1, side -1); forward is positive
    for side, sw in ((1, swings[0]), (-1, swings[1])):
        x = side * 0.295 * s
        hand = limb(p, x, 0.0, shoulder - 0.04 * s, 0.52 * s, 0.11 * s, 0.12 * s, shirt, sw)
        p.box(hand[0], hand[1], hand[2] - 0.02 * s, 0.09 * s, 0.09 * s, 0.09 * s, skin)
        hands.append(hand)
    # neck and head
    p.lathe([(0.075 * s, shoulder), (0.075 * s, shoulder + 0.1 * s)], 6, skin)
    hz = shoulder + 0.25 * s
    if hood:
        p.blob(0, 0.1 * s, shoulder + 0.02 * s, 0.21 * s, 0.17 * s, 0.12 * s, 6, 3, hood)
    head(p, hz, 0.19 * s, hair, hair_style, face, skin)
    return dict(hip=hip, shoulder=shoulder, head_z=hz, hands=hands, feet=feet, s=s)


# ------------------------------------------------------------------------------------------------ the eight
def businessman():
    p = Prop("businessman")
    a = person(p, shirt="#22335a", trousers="#22335a", hair="#5a3a28", hair_style="short", stride=0.2, arm_swing=0.18)
    p.box(0, -0.172, 1.3, 0.14, 0.02, 0.28, WHITE)   # shirt front
    p.box(0, -0.19, 1.24, 0.05, 0.02, 0.3, "#b02f35")  # tie
    h = a["hands"][1]
    p.box(h[0], h[1] - 0.02, h[2] - 0.2, 0.1, 0.36, 0.26, "#6b4426")  # briefcase
    p.box(h[0], h[1] - 0.02, h[2] - 0.05, 0.03, 0.14, 0.03, "#2a2d34")  # handle
    return p.to_object(smooth_angle=45)


def grandma():
    p = Prop("grandma")
    a = person(p, scale=0.93, shirt="#3e7a4e", trousers="#6b4a32", hair="#bdbab5", hair_style="bun", stride=0.14, arm_swing=0.12,
               garment_to=0.5, garment="#3e7a4e", torso_len=0.54)
    s = a["s"]
    p.lathe([(0.1 * s, a["shoulder"] - 0.01), (0.115 * s, a["shoulder"] + 0.05)], 8, "#f1e6c8")  # scarf
    for sx in (-1, 1):
        p.box(sx * 0.065 * s, -0.19 * s, a["head_z"] + 0.01, 0.075 * s, 0.025, 0.07 * s, "#8a7a6a")  # glasses
    h = a["hands"][0]
    p.box(h[0], h[1] - 0.02, h[2] - 0.17, 0.2, 0.12, 0.26, "#e8dcc0")  # shopping bag
    p.tube([(h[0] - 0.04, h[1] - 0.02, h[2] - 0.06), (h[0] - 0.02, h[1] - 0.08, h[2] + 0.2), (h[0] + 0.02, h[1] - 0.14, h[2] + 0.34)], 0.032, "#d29a4a", sides=5)  # a long loaf
    return p.to_object(smooth_angle=45)


def tourist():
    p = Prop("tourist")
    a = person(p, shirt="#7fb0e8", trousers="#c9a574", hair="#6a4a2a", hair_style="short", stride=0.22, arm_swing=0.2, short_legs=True)
    hz = a["head_z"]
    p.lathe([(0.12, hz + 0.12), (0.3, hz + 0.12), (0.3, hz + 0.135), (0.14, hz + 0.135), (0.14, hz + 0.22), (0.0, hz + 0.23)], 10, "#e9d9a8")  # sun hat
    p.lathe([(0.141, hz + 0.135), (0.141, hz + 0.16)], 10, "#3a5f7a")  # hat band
    p.box(0, 0.22, 1.15, 0.34, 0.16, 0.4, "#2f4f8a")  # backpack
    p.box(0, -0.2, 1.2, 0.16, 0.08, 0.11, "#2a2d34")  # camera
    p.box(0, -0.245, 1.2, 0.06, 0.02, 0.06, "#7a8a96")
    h = a["hands"][0]
    p.box(h[0] + 0.02, h[1] - 0.1, h[2] + 0.05, 0.22, 0.02, 0.2, WHITE, tilt=-0.3)  # folded map
    return p.to_object(smooth_angle=45)


def jogger():
    p = Prop("jogger")
    a = person(p, scale=0.97, shirt="#c8362b", trousers="#c8362b", shoes=SNEAKER, hair="#6a3f26", hair_style="ponytail", stride=0.45, arm_swing=0.55)
    p.box(0, 0.0, a["shoulder"] - 0.14, 0.41, 0.3, 0.03, WHITE)  # white band across the tracksuit top
    return p.to_object(smooth_angle=45)


def student():
    p = Prop("student")
    a = person(p, shirt="#26385e", trousers="#4f78b0", shoes=SNEAKER, hair="#4a2f20", hair_style="curly", stride=0.18, arm_swing=0.1,
               hood="#efe6cf")
    hz = a["head_z"]
    p.box(0, 0.23, 1.15, 0.34, 0.16, 0.42, "#7c2a3a")  # burgundy backpack
    p.box(0, 0.31, 1.3, 0.22, 0.04, 0.06, "#c9b98a")
    for sx in (-1, 1):  # headphones: ear cups and a band over the head
        p.blob(sx * 0.195, 0.0, hz, 0.07, 0.06, 0.085, 6, 3, "#efe6cf")
    p.box(0, 0.0, hz + 0.2, 0.42, 0.035, 0.035, "#efe6cf")
    return p.to_object(smooth_angle=45)


def artist():
    p = Prop("artist")
    a = person(p, shirt="#efe6d2", trousers="#4f78b0", shoes="#5a3a24", hair="#7a4a2a", hair_style="curly", stride=0.16, arm_swing=0.15,
               garment_to=0.55, garment="#efe6d2")
    hz = a["head_z"]
    p.blob(0.04, 0.0, hz + 0.18, 0.24, 0.24, 0.085, 8, 3, "#1f2a44")  # beret
    p.lathe([(0.09, a["shoulder"] - 0.01), (0.105, a["shoulder"] + 0.05)], 8, "#c8362b")  # scarf
    for x, y, z, c in ((-0.1, -0.172, 1.12, "#c8362b"), (0.12, -0.172, 1.0, "#3a5f9e"), (0.0, -0.25, 0.82, "#e2b23a"), (-0.14, -0.27, 0.7, "#3f8c5a")):
        p.box(x, y, z, 0.08, 0.025, 0.08, c)  # paint splotches on the smock
    h = a["hands"][1]
    for sx, tz in ((-0.06, 0.1), (0.06, 0.1)):  # a folded easel under the arm
        p.box(h[0] + sx, h[1] + 0.03, h[2] + 0.2, 0.035, 0.035, 0.7, "#b58450", tilt=sx * 2)
    p.box(h[0], h[1] + 0.03, h[2] + 0.2, 0.2, 0.03, 0.04, "#b58450")
    return p.to_object(smooth_angle=45)


def waiter():
    p = Prop("waiter")
    a = person(p, shirt=WHITE, trousers="#1a1c20", shoes="#1a1c20", hair="#2a1d16", hair_style="short", stride=0.2, arm_swing=0.12)
    p.box(0, -0.178, a["hip"] + 0.28, 0.36, 0.04, 0.42, "#1a1c20")  # black waistcoat over the shirt front
    p.box(0, -0.2, 0.6, 0.44, 0.05, 0.52, WHITE)  # long white apron
    p.box(0, -0.2, a["hip"] + 0.02, 0.46, 0.05, 0.05, "#e8e4da")
    p.box(0, -0.19, a["head_z"] - 0.075, 0.16, 0.025, 0.035, "#2a1d16")  # moustache
    h = a["hands"][0]
    p.lathe([(0.0, h[2] + 0.04), (0.2, h[2] + 0.04), (0.2, h[2] + 0.06), (0.0, h[2] + 0.06)], 12, "#c6ccd2", x=h[0] - 0.02, y=h[1] - 0.08)  # tray
    return p.to_object(smooth_angle=45)


def child():
    p = Prop("child")
    a = person(p, scale=0.62, shirt="#e2b23a", trousers="#3a5f9e", shoes="#2f5f9e", hair="#6a4a2a", hair_style="ponytail", stride=0.18, arm_swing=0.12,
               garment_to=0.35, garment="#e2b23a", hood="#e2b23a")
    s = a["s"]
    h = a["hands"][0]
    # a little kick scooter beside the child: deck, stem, bar and two wheels
    p.box(h[0] + 0.1, h[1] + 0.2, 0.08, 0.12, 0.5, 0.03, "#c8362b")
    p.box(h[0] + 0.1, h[1] - 0.04, 0.4, 0.025, 0.025, 0.7, "#8a949e", tilt=0.12)
    p.box(h[0] + 0.1, h[1] - 0.08, 0.74, 0.34, 0.03, 0.03, "#8a949e")
    for dy in (-0.14, 0.4):
        p.blob(h[0] + 0.1, h[1] + dy, 0.066, 0.03, 0.065, 0.065, 6, 3, "#2a2d34")
    return p.to_object(smooth_angle=45)


NAVY = "#1f2f55"
NAVY_DK = "#16213d"
SKY = "#8fb4dc"


def officer(whistle=False):
    """A municipal police officer (agent de police): navy tunic and trousers, sky-blue collar, white belt, a navy kepi with a peak and a
    silver badge. Two poses share the build: standing at ease, and `whistle` (one hand up, a whistle between the lips) for the moment
    the player cuts the corner right beside them. No lettering, no real force's crest."""
    p = Prop("officer_whistle" if whistle else "officer")
    a = person(p, shirt=NAVY, trousers=NAVY_DK, shoes="#101216", hair="#3a2a20", hair_style="short", stride=0.06,
               arm_swing=0.0, arm_pose=((2.35, -0.12) if whistle else (-0.1, -0.1)))
    hz = a["head_z"]
    hip = a["hip"]
    p.box(0, -0.165, a["shoulder"] - 0.05, 0.2, 0.02, 0.09, SKY)                      # open shirt collar
    p.box(0, -0.172, hip + 0.04, 0.5, 0.06, 0.07, WHITE)                              # white belt
    p.box(0, -0.2, hip + 0.04, 0.07, 0.02, 0.06, "#c9ccd2")                           # buckle
    p.box(0, -0.178, hip + 0.38, 0.1, 0.015, 0.1, "#c9ccd2")                          # chest badge
    p.lathe([(0.2, hz + 0.1), (0.215, hz + 0.14), (0.2, hz + 0.21), (0.12, hz + 0.27), (0.0, hz + 0.285)], 10, NAVY)  # kepi crown
    p.lathe([(0.2, hz + 0.1), (0.2, hz + 0.145)], 10, WHITE)                          # white hat band
    p.box(0, -0.235, hz + 0.115, 0.3, 0.13, 0.025, "#101216", tilt=-0.15)             # peak
    p.box(0, -0.205, hz + 0.18, 0.05, 0.02, 0.05, "#d9dde3")                          # cap badge
    if whistle:
        p.box(0, -0.2, hz - 0.075, 0.075, 0.06, 0.04, "#d9dde3")                      # the whistle
        p.tube([(0.0, -0.18, hz - 0.08), (-0.05, -0.13, hz - 0.3), (-0.08, -0.17, hip + 0.35)], 0.008, "#d9dde3", sides=3)
    return p.to_object(smooth_angle=45)


def officer_whistle():
    return officer(True)


def scooter():
    """A rider standing on an electric kick scooter (trottinette), the Paris pavement classic: orange hoodie, jeans, white trainers,
    both hands on the bars. Built to be ridden along a path, so the pose is frozen and slightly leaning forward."""
    p = Prop("scooter")
    a = person(p, shirt="#e0692f", trousers="#2c3a56", shoes=SNEAKER, hair="#2a1d16", hair_style="short", stride=0.0,
               arm_swing=0.0, arm_pose=(0.95, 0.95))
    teal = "#2f9c93"
    p.box(0, 0.0, 0.07, 0.24, 0.9, 0.05, teal)                                        # deck
    p.box(0, 0.5, 0.1, 0.2, 0.16, 0.04, "#2a2d34", tilt=0.25)                         # rear mudguard
    p.box(0, -0.48, 0.58, 0.05, 0.05, 1.04, "#8a949e", tilt=0.1)                      # stem
    p.box(0, -0.54, 1.1, 0.5, 0.04, 0.04, "#2a2d34")                                  # handlebar
    p.box(0, -0.545, 1.14, 0.06, 0.04, 0.04, "#fff3c4")                               # headlight
    for y in (-0.52, 0.5):
        p.blob(0, y, 0.1, 0.035, 0.1, 0.1, 6, 3, "#1d2026")                           # wheels
    return p.to_object(smooth_angle=45)


BUILDERS = [businessman, grandma, tourist, jogger, student, artist, waiter, child, officer, officer_whistle, scooter]

for build in BUILDERS:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    obj = build()
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    pid = obj.name[len("prop_"):]
    obj.name = f"ped_{pid}"
    bb = [v.co for v in obj.data.vertices]
    print(f"PED {pid}: {tri_count(obj)} triangles, height {max(v.z for v in bb):.2f} m, half-width {max(max(abs(v.x), abs(v.y)) for v in bb):.2f} m")
    export_glb(os.path.join(OUT_DIR, f"ped_{pid}.glb"))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_DIR, f"ped_{pid}.blend"))
    if PREVIEW_DIR:
        os.makedirs(PREVIEW_DIR, exist_ok=True)
        render_preview(obj, pid, PREVIEW_DIR, distance_scale=3.0, target_z=0.5)
