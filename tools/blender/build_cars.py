"""
Builds the garage and police cars for Fast and Notorious in Blender (headless) from the owner's reference sheets and exports one GLB per car
(assets/generated/cars/car_<id>.glb), per the car rig spec in docs/ASSET_SPEC.md (section 5).

Run:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/blender/build_cars.py -- \
      --out assets/generated/cars [--only evo,r34] [--preview <dir>]

How a car is made
  * tools/blender/car_profiles.json (made by extract_profiles.py from the six-view sheets) gives the side silhouette (roof / bonnet line, underbody)
    and the plan silhouette (half width along the length), scaled to the real car's length, width and height.
  * The lower body is a loft of cross-sections along the length (wheel arches carved into the sections); the glasshouse is a second loft on the
    belt line whose faces are glass or paint by window ranges. Lamps, grilles, vents and stripes are projected onto the surface by ray casts (so they
    follow its curvature); wings, scoops and pipes are primitives. Wheels are separate lathe meshes.
  * Car coordinates: u = metres back from the front bumper, y = left, z = up. Blender: X = left, Y = back, front = -Y, origin on the ground at the
    middle of the wheelbase. glTF export converts to +Y up, front = +Z.

Materials (draw calls are the budget): mat_body (paint, tinted at runtime), mat_accent (stripes, tinted separately), mat_trim (vertex-coloured
plastics, rubber, tyres, rims, interior), mat_chrome, mat_glass, mat_light_head, mat_light_tail (+ mat_siren_red / mat_siren_blue on patrol cars).
Cars are shaped after real vehicles from the owner's reference art; no badges, logos or lettering are modelled.
"""
import bpy
import bmesh
import json
import math
import os
import sys

import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.abspath(arg("--out", "assets/generated/cars"))
PREVIEW_DIR = arg("--preview")
ONLY = arg("--only")
# a lighter copy of every car (car_<id>_lo.glb, about a third of the triangles) is built for phones: fewer stations, coarser decals, 12-sided wheels, no interior
LO = False
os.makedirs(OUT_DIR, exist_ok=True)
PROFILES = json.load(open(os.path.join(HERE, "car_profiles.json")))

BODY, ACCENT, TRIM, CHROME, GLASS, HEAD, TAIL, SIREN_R, SIREN_B = range(9)
MAT_NAMES = ["mat_body", "mat_accent", "mat_trim", "mat_chrome", "mat_glass", "mat_light_head", "mat_light_tail", "mat_siren_a", "mat_siren_b"]


def lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def vcol(h):
    """sRGB hex -> the value stored in the colour attribute (the glTF exporter linearises it itself)."""
    r, g, b = rgb(h)
    return (r, g, b, 1.0)


WHITE = (1.0, 1.0, 1.0, 1.0)
BLACK_TRIM = vcol("#17181b")
DARK = vcol("#0d0e10")
SILVER = vcol("#b8bec6")
CHR = vcol("#e8edf2")


def clamp(v, a, b):
    return a if v < a else b if v > b else v


def lerp(a, b, t):
    return a + (b - a) * t


class Prof:
    """Interpolating wrapper around one car's traced profiles."""

    def __init__(self, d, spec):
        self.x = np.array(d["x"])
        self.L = d["length"]
        self.W = d["width"]
        self.H = d["height"]
        top = np.array(d["top"])
        for (u0, u1, z_end) in spec.get("clip_top", []):
            i0 = int(np.searchsorted(self.x, u0))
            z0 = top[i0]
            for i, u in enumerate(self.x):
                if u0 <= u <= u1:
                    top[i] = z0 + (z_end - z0) * (u - u0) / (u1 - u0)
        k = np.array([1, 2, 3, 2, 1], dtype=float)
        k /= k.sum()

        def smooth(a):
            return np.convolve(np.concatenate([[a[0]] * 2, a, [a[-1]] * 2]), k, mode="valid")

        self.top_a = smooth(top)
        self.hw_a = smooth(np.array(d["hw"]))
        self.bot_a = smooth(np.array(d["bot"]))

    def top(self, u):
        return float(np.interp(u, self.x, self.top_a))

    def hw(self, u):
        return float(np.interp(u, self.x, self.hw_a))

    def bot(self, u):
        return float(np.interp(u, self.x, self.bot_a))


def newell(vs):
    n = Vector((0, 0, 0))
    for i in range(len(vs)):
        a, b = vs[i].co, vs[(i + 1) % len(vs)].co
        n.x += (a.y - b.y) * (a.z + b.z)
        n.y += (a.z - b.z) * (a.x + b.x)
        n.z += (a.x - b.x) * (a.y + b.y)
    return n


# block letters for the patrol livery: strokes (x0, z0, x1, z1) in a 0.8 x 1.4 cell
LETTERS = {
    "P": [(0, 0, .22, 1.4), (0, 1.18, .8, 1.4), (0, .6, .8, .82), (.58, .6, .8, 1.4)],
    "O": [(0, 0, .22, 1.4), (.58, 0, .8, 1.4), (0, 1.18, .8, 1.4), (0, 0, .8, .22)],
    "L": [(0, 0, .22, 1.4), (0, 0, .8, .22)],
    "I": [(0, 0, .22, 1.4)],
    "C": [(0, 0, .22, 1.4), (0, 1.18, .8, 1.4), (0, 0, .8, .22), (.58, .9, .8, 1.4), (.58, 0, .8, .5)],
    "E": [(0, 0, .22, 1.4), (0, 1.18, .8, 1.4), (0, .6, .65, .82), (0, 0, .8, .22)],
}


class Car:
    def __init__(self, cid, spec):
        self.id = cid
        self.s = spec
        self.p = Prof(PROFILES[spec.get("profile", cid)], spec)
        self.L, self.W = self.p.L, self.p.W
        self.uf = spec["front_axle"]
        self.ur = self.uf + spec["wheelbase"]
        self.um = (self.uf + self.ur) / 2.0
        self.R = spec["wheel_r"]
        self.Rr = spec.get("wheel_r_rear", self.R)
        self.lift = spec.get("lift", 0.0)
        self.belt = spec["belt"] + self.lift
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.color.new("Col")
        self.bvh = None

    # ------------------------------------------------------------------ helpers
    def T(self, u):
        return self.p.top(u) + self.lift

    def HW(self, u):
        return self.p.hw(u) * self.s.get("body_w", 1.0)

    def P(self, u, y, z):
        return Vector((y, u - self.um, z))

    def vert(self, u, y, z):
        return self.bm.verts.new(self.P(u, y, z))

    def face(self, vs, mat, colour=WHITE):
        try:
            f = self.bm.faces.new(vs)
        except ValueError:
            return None
        f.material_index = mat
        for lp in f.loops:
            lp[self.col] = colour
        return f

    def convex(self, faces):
        """Adds the faces of one convex solid with outward normals: faces = [(verts, mat, colour)]."""
        allv = [v for f in faces for v in f[0]]
        c = sum((v.co for v in allv), Vector()) / len(allv)
        for vs, mat, colour in faces:
            fc = sum((v.co for v in vs), Vector()) / len(vs)
            if newell(vs).dot(fc - c) < 0:
                vs = list(reversed(vs))
            self.face(vs, mat, colour)

    def box(self, u, y, z, du, dy, dz, mat=TRIM, colour=BLACK_TRIM, pitch=0.0, yaw=0.0, roll=0.0, taper=1.0):
        """Box centred at (u, y, z) with sizes along u (length), y (width), z (height); pitch tilts the nose up."""
        pts = {}
        for a in (-1, 1):
            for b in (-1, 1):
                for c in (-1, 1):
                    k = taper if c > 0 else 1.0
                    p = Vector((a * du / 2, b * dy / 2 * k, c * dz / 2))
                    # rotate about the lateral axis (pitch), then vertical (yaw), then longitudinal (roll)
                    cp, sp = math.cos(pitch), math.sin(pitch)
                    p = Vector((p.x * cp - p.z * sp, p.y, p.x * sp + p.z * cp))
                    cy, sy = math.cos(yaw), math.sin(yaw)
                    p = Vector((p.x * cy - p.y * sy, p.x * sy + p.y * cy, p.z))
                    cr, sr = math.cos(roll), math.sin(roll)
                    p = Vector((p.x, p.y * cr - p.z * sr, p.y * sr + p.z * cr))
                    pts[(a, b, c)] = self.vert(u + p.x, y + p.y, z + p.z)
        q = lambda *k: [pts[i] for i in k]
        self.convex([
            (q((-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1)), mat, colour),
            (q((-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)), mat, colour),
            (q((-1, -1, -1), (1, -1, -1), (1, -1, 1), (-1, -1, 1)), mat, colour),
            (q((-1, 1, -1), (1, 1, -1), (1, 1, 1), (-1, 1, 1)), mat, colour),
            (q((-1, -1, -1), (-1, 1, -1), (-1, 1, 1), (-1, -1, 1)), mat, colour),
            (q((1, -1, -1), (1, 1, -1), (1, 1, 1), (1, -1, 1)), mat, colour),
        ])

    def cyl(self, u, y, z, r, length, axis="u", mat=TRIM, colour=BLACK_TRIM, seg=12, r2=None):
        """Cylinder (or cone when r2 is given) along u (front-back), y (lateral) or z (up); centred at (u, y, z)."""
        r2 = r if r2 is None else r2
        seg = max(6, seg // 2) if LO else seg
        rings = []
        for end, rad in ((-1, r), (1, r2)):
            ring = []
            for i in range(seg):
                a = 2 * math.pi * i / seg
                c, s = math.cos(a) * rad, math.sin(a) * rad
                if axis == "u":
                    ring.append(self.vert(u + end * length / 2, y + c, z + s))
                elif axis == "y":
                    ring.append(self.vert(u + c, y + end * length / 2, z + s))
                else:
                    ring.append(self.vert(u + c, y + s, z + end * length / 2))
            rings.append(ring)
        faces = [(rings[0], mat, colour), (list(reversed(rings[1])), mat, colour)]
        for i in range(seg):
            j = (i + 1) % seg
            faces.append(([rings[0][i], rings[0][j], rings[1][j], rings[1][i]], mat, colour))
        self.convex(faces)

    # ------------------------------------------------------------------ the loft
    def loft(self, rings, mat_of, caps=(True, True)):
        n = len(rings[0])
        for i in range(len(rings) - 1):
            for k in range(n):
                k2 = (k + 1) % n
                m = mat_of(i, k)
                if m is None:
                    continue
                self.face([rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]], m, WHITE)
        if caps[0]:
            self.face(list(reversed(rings[0])), BODY)
        if caps[1]:
            self.face(list(rings[-1]), BODY)

    def stations(self, u0, u1, step, dense=()):
        us = set(np.round(np.arange(u0, u1 + 1e-9, step), 4).tolist())
        us.update((round(u0, 4), round(u1, 4)))
        for (a, b, n) in dense:
            for u in np.linspace(a, b, n):
                if u0 <= u <= u1:
                    us.add(round(float(u), 4))
        return sorted(us)

    # ------------------------------------------------------------------ lower body
    def arch_z(self, u):
        z = 0.0
        for (wu, wr) in ((self.uf, self.R), (self.ur, self.Rr)):
            ra = wr * self.s.get("arch_k", 1.16) + 0.03
            d = abs(u - wu)
            if d < ra:
                z = max(z, wr + math.sqrt(ra * ra - d * d))
        return z

    def rocker(self, u):
        base = self.s.get("rocker", 0.2) + self.lift
        zone = abs(u - self.uf) < self.R + 0.15 or abs(u - self.ur) < self.Rr + 0.15
        if zone or self.uf + self.R + 0.15 < u < self.ur - self.Rr - 0.15:
            return base
        return clamp(self.p.bot(u) + self.lift, base * 0.75, base + 0.12)

    def lower_ring(self, u):
        s = self.s
        hw = self.HW(u)
        edge = min(u, self.L - u)
        if edge < 0.24:
            hw *= 0.8 + 0.2 * math.sqrt(edge / 0.24)
        zb = self.rocker(u)
        za = max(self.arch_z(u), zb)
        top = self.T(u)
        zt = max(min(top, self.belt), zb + 0.4)
        in_cabin = top > self.belt + 0.01
        cr = s.get("crown_cabin", 0.025) if in_cabin else (s.get("crown_hood", 0.07) if u < self.um else s.get("crown_deck", 0.045))
        span = zt - zb
        pts = [
            (0.0, zb),
            (0.62 * hw, zb + (za - zb) * 0.5),
            (0.86 * hw, za),
            (0.985 * hw, za + 0.035),
            (hw, max(za + 0.07, zb + 0.24 * span)),
            (hw, zb + 0.62 * span),
        ]
        sh = s.get("shoulder", 0.965)
        for f in (1.0, 0.78, 0.5, 0.24, 0.0):
            pts.append((sh * hw * f, zt - cr * (f ** 2.2)))
        out = []
        for i, (y, z) in enumerate(pts):
            if 1 < i < 6 and z < out[-1][1] + 0.004:
                z = out[-1][1] + 0.004
            out.append((y, z))
        return out

    def build_lower(self):
        n = 9 if LO else 20
        dense = [(self.uf - self.R * 1.4, self.uf + self.R * 1.4, n), (self.ur - self.Rr * 1.4, self.ur + self.Rr * 1.4, n)]
        us = self.stations(0.0, self.L, 0.36 if LO else 0.16, dense)
        rings = []
        for u in us:
            half = self.lower_ring(u)
            right = [self.vert(u, -y, z) for (y, z) in half]
            left = [self.vert(u, y, z) for (y, z) in reversed(half[1:-1])]
            rings.append(right + left)
        self.loft(rings, lambda i, k: BODY)

    # ------------------------------------------------------------------ glasshouse
    def build_greenhouse(self):
        s = self.s
        belt = self.belt
        rail = s.get("rail", 0.06)
        gb, gt = s.get("gb", 0.9), s.get("gt", 0.74)
        us_all = np.linspace(0, self.L, 700)
        above = [u for u in us_all if self.T(u) > belt + 0.012]
        ua, ub = float(above[0]), float(above[-1])
        roof_top = max(self.T(u) for u in us_all)
        plateau = [u for u in us_all if self.T(u) > roof_top - 0.05]
        ur0, ur1 = float(plateau[0]), float(plateau[-1])
        self.cab, self.plateau, self.roof_top = (ua, ub), (ur0, ur1), roof_top
        us = self.stations(ua, ub, 0.17 if LO else 0.07, [(ua, ua + 0.5, 4 if LO else 8), (ub - 0.5, ub, 4 if LO else 8)])
        win = s["windows"]
        ws = s.get("windshield", (ua + 0.07, ur0 - 0.04))
        bl = s.get("backlight", (ur1 + 0.04, ub - 0.05))
        rings = []
        for u in us:
            hw = self.HW(u)
            wb, wt = hw * gb, hw * gt
            zt = max(self.T(u), belt + 0.012)
            z0 = belt - 0.03
            zwb = belt + min(0.04, (zt - belt) * 0.45)
            zwt = zt - min(rail, (zt - belt) * 0.4)
            pts = [(wb, z0), (wb * 0.995, zwb), (wt * 1.02 + (wb - wt) * 0.08, zwt), (wt * 0.96, zt - rail * 0.25), (wt * 0.62, zt - 0.006), (0.0, zt)]
            right = [self.vert(u, -y, z) for (y, z) in pts]
            left = [self.vert(u, y, z) for (y, z) in reversed(pts[:-1])]
            rings.append(right + left)
        n = len(rings[0])  # 11 points: right 0..5, left 6..10

        def mat_of(i, k):
            if k == n - 1:
                return BODY
            seg = k if k <= 4 else 9 - k
            uc = (us[i] + us[i + 1]) / 2
            if seg == 1 and any(a <= uc <= b for (a, b) in win):
                return GLASS
            if seg in (3, 4) and (ws[0] <= uc <= ws[1] or bl[0] <= uc <= bl[1]):
                return GLASS
            ot = s.get("open_top")
            if ot and seg in (3, 4) and ot[0] <= uc <= ot[1]:
                return None
            return BODY

        self.loft(rings, mat_of)

    def build_interior(self):
        ua, ub = self.cab
        hw = self.HW((ua + ub) / 2)
        span = ub - ua
        seat = vcol(self.s.get("seat", "#1a1c20"))
        dark = vcol("#101214")
        z0 = self.belt

        def room(u, want):  # keep every block under the roof line
            return max(0.04, min(want, self.T(u) - z0 - 0.08))

        h = room(ua + 0.62, 0.1)
        self.box(ua + 0.62, 0, z0 + h / 2, 0.26, hw * 1.4, h, TRIM, dark)  # dashboard
        us = ua + span * 0.42
        for sy in (-1, 1):
            hc = room(us, 0.2)
            self.box(us, sy * hw * 0.36, z0 + hc / 2, 0.36, hw * 0.46, hc, TRIM, seat)           # seat cushion
            hb = room(us + 0.2, 0.34)
            self.box(us + 0.2, sy * hw * 0.36, z0 + hb / 2, 0.08, hw * 0.44, hb, TRIM, seat)     # seat back
        ub2 = ua + span * 0.74
        hr = room(ub2, 0.16)
        self.box(ub2, 0, z0 + hr / 2, 0.4, hw * 1.3, hr, TRIM, seat)                              # rear bench
        self.box((ua + ub) / 2, 0, z0 + 0.012, span - 0.4, hw * 1.45, 0.03, TRIM, dark)           # floor
        if not LO:
            self.build_cockpit(ua, ub, hw, span, room)

    def build_cockpit(self, ua, ub, hw, span, room):
        """What you see through the side glass: a steering wheel on its column, dials, a console with a gear lever, headrests and door cards.
        The driver sits on the left of travel (+y), as in the game's right-hand traffic. Every block stays under the roof line (room()).
        About 400 triangles in all: cars on a grid are all in view at once, so this is kept small."""
        z0 = self.belt
        rubber, steel, panel, pale = vcol("#15171a"), vcol("#8c9198"), vcol("#2a2d33"), vcol("#9ba7b3")
        seat = vcol(self.s.get("seat", "#1a1c20"))
        yd = hw * 0.36
        ud = ua + 0.62 + 0.13              # the back face of the dashboard
        hdash = room(ua + 0.62, 0.1)
        # the wheel: a ring of eight short bars, tilted back like a real one, with a cross spoke, a hub and the column down to the dash
        hroom = room(ud + 0.12, 0.62)
        if hroom > 0.2:
            rw = min(0.15, hroom * 0.33)
            zc = z0 + hroom * 0.58
            uc = ud + 0.1
            tilt = math.radians(22)
            n = 8
            for k in range(n):
                a = 2 * math.pi * k / n
                ly, lz = rw * math.cos(a), rw * math.sin(a)
                self.box(uc - lz * math.sin(tilt), yd + ly, zc + lz * math.cos(tilt), 0.026, 2.1 * rw * math.sin(math.pi / n) + 0.012, 0.026, TRIM, rubber, roll=a + math.pi / 2)
            self.box(uc, yd, zc, 0.022, 2 * rw, 0.02, TRIM, panel)                      # cross spoke
            self.cyl(uc, yd, zc, 0.034, 0.045, "u", TRIM, steel, 8)                     # hub
            self.cyl((uc + ud - 0.04) / 2, yd, zc - 0.05, 0.02, max(0.05, uc - ud + 0.04), "u", TRIM, rubber, 6)  # column
        # two dials in a small hood on top of the dash, in front of the driver
        if room(ud, 0.3) > hdash + 0.06:
            zh = z0 + hdash + 0.026
            self.box(ud - 0.06, yd, zh, 0.1, 0.36, 0.052, TRIM, rubber)                 # binnacle
            for dy in (-0.085, 0.085):
                self.cyl(ud - 0.01, yd + dy, zh, 0.034, 0.014, "u", TRIM, pale, 8)      # dial
        # centre console between the seats with the gear lever
        us = ua + span * 0.42
        c0, c1 = ud + 0.04, us - 0.2
        if c1 - c0 > 0.16:
            uc2 = (c0 + c1) / 2
            hc = room(uc2, 0.14)
            self.box(uc2, 0, z0 + hc / 2, c1 - c0, 0.13, hc, TRIM, panel)
            if room(uc2, 0.3) > hc + 0.1:
                self.cyl(uc2 - (c1 - c0) * 0.1, 0, z0 + hc + 0.06, 0.012, 0.12, "z", TRIM, steel, 6)       # lever
        # headrests on the front seats
        for sy in (-1, 1):
            hb = room(us + 0.2, 0.34)
            hh = room(us + 0.2, 0.5) - hb
            if hh > 0.06:
                hh = min(hh, 0.11)
                self.box(us + 0.2, sy * hw * 0.36, z0 + hb + hh / 2, 0.07, hw * 0.24, hh, TRIM, seat)
        # door cards low on both sides, with an armrest
        um = (ua + ub) / 2
        for sy in (-1, 1):
            hd = room(um, 0.2)
            self.box(um, sy * hw * 0.84, z0 + hd / 2, span * 0.62, 0.03, hd, TRIM, panel)
            if hd > 0.12:
                self.box(um - span * 0.04, sy * hw * 0.78, z0 + hd + 0.012, span * 0.3, 0.07, 0.024, TRIM, rubber)

    def build_calipers(self):
        """Brake calipers behind the spokes, high on the rear of each disc. They are part of the body mesh (they do not spin with the wheel)."""
        if self.s.get("rim") == "steel":
            return
        col = vcol(self.s.get("caliper", "#b3141c"))
        wi = self.s.get("wheel_in", 0.03)
        for wu, R, tw in ((self.uf, self.R, self.s["tyre_w"]), (self.ur, self.Rr, self.s.get("tyre_w_rear", self.s["tyre_w"]))):
            tr = self.HW(wu) - tw / 2 + 0.01 - wi
            xo = tw * 0.40
            ang = math.radians(32)
            r = R * 0.385
            for sgn in (1, -1):
                self.box(wu + r * math.cos(ang), sgn * (tr + xo * 0.66), R + r * math.sin(ang), R * 0.24, xo * 0.4, R * 0.34, TRIM, col, pitch=ang)

    # ------------------------------------------------------------------ projected decals
    def make_bvh(self):
        self.bvh = BVHTree.FromBMesh(self.bm)

    def tessellate(self, poly, cuts=2, maxlen=0.13):
        maxlen = 0.3 if LO else maxlen
        bm = bmesh.new()
        vs = [bm.verts.new((a, b, 0)) for (a, b) in poly]
        try:
            bm.faces.new(vs)
        except ValueError:
            bm.free()
            return [], []
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
        for _ in range(8):  # split long edges until the sheet is fine enough to follow the body's curvature
            long_e = [e for e in bm.edges if e.calc_length() > maxlen]
            if not long_e:
                break
            bmesh.ops.subdivide_edges(bm, edges=long_e, cuts=1, use_grid_fill=False)
            bmesh.ops.triangulate(bm, faces=bm.faces[:])
        idx = {v: i for i, v in enumerate(bm.verts)}
        pts = [(v.co.x, v.co.y) for v in bm.verts]
        tris = [[idx[v] for v in f.verts] for f in bm.faces]
        bm.free()
        return pts, tris

    def project(self, poly, kind, mat, colour=WHITE, off=0.005, side=1, cuts=2):
        """Lays a flat polygon on the body by casting each vertex onto it. kind: front (a=y, b=z), rear (a=y, b=z), side (a=u, b=z), top (a=y, b=u)."""
        pts, tris = self.tessellate(poly, cuts)
        hits = []
        for (a, b) in pts:
            if kind == "front":
                o, d = self.P(-1.0, a, b), Vector((0, 1, 0))
            elif kind == "rear":
                o, d = self.P(self.L + 1.0, a, b), Vector((0, -1, 0))
            elif kind == "side":
                o, d = Vector((3.0 * side, a - self.um, b)), Vector((-side, 0, 0))
            else:
                o, d = Vector((a, b - self.um, 3.0)), Vector((0, 0, -1))
            loc, nrm, _, _ = self.bvh.ray_cast(o, d)
            hits.append((loc + nrm * off, nrm) if loc is not None else None)
        verts = [self.bm.verts.new(h[0]) if h else None for h in hits]
        # a decal that straddles a rounded corner would stretch from one face of the body to another: drop those triangles
        axis = {"front": (1, 0.35), "rear": (1, 0.35), "side": (0, 0.35), "top": (2, 0.4)}[kind]

        def facing(n):
            return abs(n[axis[0]]) >= axis[1]

        for t in tris:
            if any(verts[i] is None for i in t):
                continue
            ns = [hits[i][1] for i in t]
            if not all(facing(n) for n in ns) or min(ns[0].dot(ns[1]), ns[1].dot(ns[2]), ns[0].dot(ns[2])) < 0.6:
                continue
            vs = [verts[i] for i in t]
            nrm = sum((hits[i][1] for i in t), Vector())
            if newell(vs).dot(nrm) < 0:
                vs.reverse()
            self.face(vs, mat, colour)

    def strip_side(self, us, zlo, zhi, nv, mat, colour, off=0.006, side=1):
        """A regular grid of quads laid on the flank: robust for long bands (the polygon projector can sliver on thin shapes)."""
        rows = []
        for u, lo_, hi_ in zip(us, zlo, zhi):
            col = []
            for j in range(nv + 1):
                z = lo_ + (hi_ - lo_) * j / nv
                loc, nrm, _, _ = self.bvh.ray_cast(Vector((3.0 * side, u - self.um, z)), Vector((-side, 0, 0)))
                col.append((loc + nrm * off, nrm) if loc is not None else None)
            rows.append(col)
        verts = [[self.bm.verts.new(h[0]) if h else None for h in col] for col in rows]
        for i in range(len(us) - 1):
            for j in range(nv):
                q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                if any(rows[x][y] is None for x, y in q):
                    continue
                vs = [verts[x][y] for x, y in q]
                nrm = sum((rows[x][y][1] for x, y in q), Vector())
                if newell(vs).dot(nrm) < 0:
                    vs.reverse()
                self.face(vs, mat, colour)

    def both(self, poly, kind, mat, colour=WHITE, off=0.005, cuts=2):
        """Projects the polygon and its mirror image (kind front/rear/top mirror in y; side does left and right)."""
        if kind == "side":
            self.project(poly, "side", mat, colour, off, 1, cuts)
            self.project(poly, "side", mat, colour, off, -1, cuts)
        else:
            if mat in (HEAD, TAIL) and kind in ("front", "rear"):
                cx = sum(a for a, _ in poly) / len(poly)
                cz = sum(b for _, b in poly) / len(poly)
                bez = [(cx + (a - cx) * 1.28, cz + (b - cz) * 1.4) for a, b in poly]
                self.project(bez, kind, TRIM, DARK, 0.003, 1, cuts)
                self.project([(-a, b) for (a, b) in bez][::-1], kind, TRIM, DARK, 0.003, 1, cuts)
            self.project(poly, kind, mat, colour, off, 1, cuts)
            self.project([(-a, b) for (a, b) in poly][::-1], kind, mat, colour, off, 1, cuts)

    # ------------------------------------------------------------------ shapes in plane coordinates
    @staticmethod
    def ell(cy, cz, ry, rz, n=14):
        return [(cy + ry * math.cos(2 * math.pi * i / n), cz + rz * math.sin(2 * math.pi * i / n)) for i in range(n)]

    @staticmethod
    def rect(y0, z0, y1, z1):
        return [(y0, z0), (y1, z0), (y1, z1), (y0, z1)]

    def wing(self, u, z, half, chord, thick, struts, mat=TRIM, colour=BLACK_TRIM, plates=0.12, pitch=0.0):
        self.box(u, 0, z, chord, half * 2, thick, mat, colour, pitch=pitch)
        for sy in struts:
            for sgn in (-1, 1):
                self.box(u + chord * 0.1, sgn * sy, z - 0.07, chord * 0.35, 0.05, 0.16, mat, colour)
        if plates:
            for sgn in (-1, 1):
                self.box(u, sgn * (half + 0.015), z + 0.02, chord * 1.05, 0.03, plates + 0.06, mat, colour)

    def mirrors(self, u, z, hw, colour=None, size=0.16):
        for sgn in (-1, 1):
            self.box(u, sgn * (hw + 0.07), z, 0.14, 0.14, 0.1, BODY, WHITE, taper=0.8)
            self.box(u + 0.03, sgn * (hw + 0.03), z - 0.04, 0.05, 0.1, 0.05, TRIM, BLACK_TRIM)

    def exhaust(self, y, z, length=0.28, r=0.04, u=None):
        u = self.L - 0.05 if u is None else u
        self.cyl(u, y, z, r, length, "u", CHROME, CHR, 10)

    def zf(self, f):
        """Height on the front fascia: 0 = bottom of the bumper, 1 = top edge of the nose."""
        return lerp(self.rocker(0.1), min(self.T(0.14), self.belt), f)

    def zr(self, f):
        return lerp(self.rocker(self.L - 0.1), min(self.T(self.L - 0.14), self.belt), f)

    def prism(self, poly, y, thick, mat=TRIM, colour=BLACK_TRIM):
        """Convex polygon in (u, z) extruded across y (fins, spoiler uprights, scoops)."""
        a = [self.vert(u, y - thick / 2, z) for (u, z) in poly]
        b = [self.vert(u, y + thick / 2, z) for (u, z) in poly]
        faces = [(a, mat, colour), (b, mat, colour)]
        for i in range(len(poly)):
            j = (i + 1) % len(poly)
            faces.append(([a[i], a[j], b[j], b[i]], mat, colour))
        self.convex(faces)

    def text_side(self, text, u0, z0, h, mat=TRIM, colour=WHITE, off=0.009):
        """Block capitals on both flanks (reads front-to-back on the left, mirrored on the right so it reads correctly from outside)."""
        s = h / 1.4
        adv = {"I": 0.55, "E": 0.95}
        total = sum(adv.get(ch, 1.1) for ch in text) - 0.3
        for side in (1, -1):
            x = 0.0
            for ch in text:
                for (x0, y0, x1, y1) in LETTERS[ch]:
                    if side == 1:
                        ua, ub = u0 + (x + x0) * s, u0 + (x + x1) * s
                    else:
                        ua, ub = u0 + (total - (x + x1)) * s, u0 + (total - (x + x0)) * s
                    n = max(2, int((ub - ua) / 0.05) + 1)
                    us = [ua + (ub - ua) * k / (n - 1) for k in range(n)]
                    m = max(1, int((y1 - y0) * s / 0.05))
                    self.strip_side(us, [z0 + y0 * s] * n, [z0 + y1 * s] * n, m, mat, colour, off, side)
                x += adv.get(ch, 1.1)
        return total * s

    def flank_band(self, mat, colour, height, rise=0.0, u0=None, u1=None, off=0.005, gap=0.05, base=None):
        """A band along both flanks that lifts over the wheel arches (the patrol livery). Returns the u samples and the lower edge."""
        u0 = 0.5 if u0 is None else u0
        u1 = self.L - 0.45 if u1 is None else u1
        base = self.belt - 0.27 if base is None else base
        n = int((u1 - u0) / (0.16 if LO else 0.07))
        us = [u0 + (u1 - u0) * i / n for i in range(n + 1)]
        lo = [max(base + rise * (u - u0) / (u1 - u0), self.arch_z(u) + gap) for u in us]
        for sd in (1, -1):
            self.strip_side(us, lo, [z + height for z in lo], 2, mat, colour, off, sd)
        return us, lo

    def build_wheels_data(self):
        pass

    # ------------------------------------------------------------------ finishing
    def to_object(self, name, smooth=35.0):
        bm = self.bm
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        for f in bm.faces:
            f.smooth = True
        for e in bm.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > math.radians(smooth):
                e.smooth = False
        me = bpy.data.meshes.new(name + "_mesh")
        bm.to_mesh(me)
        for ca in me.color_attributes:
            me.color_attributes.active_color = ca
        return me


def recalc_closed(bm):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)


# ================================================================================================ wheels


def make_wheel_mesh(name, R, w, style, rim_col="#b9bec4", rim_dark=False, bolts=False):
    """A wheel with its axis along X (outside = +X), centre at the origin."""
    bm = bmesh.new()
    col = bm.loops.layers.color.new("Col")

    def f(vs, colour):
        try:
            fc = bm.faces.new(vs)
        except ValueError:
            return
        for lp in fc.loops:
            lp[col] = colour

    seg = 12 if LO else 24
    tyre = vcol("#141518")
    # tyre: revolve a rounded sidewall profile (r, x) about the X axis
    # the sidewall is one straight run from the rim to the shoulder (a ring for its bulge costs 48 triangles a wheel and is not seen at game distances)
    prof = [(R * 0.60, w * 0.50), (R * 0.93, w * 0.49), (R * 0.995, w * 0.34), (R, w * 0.12), (R, -w * 0.12), (R * 0.995, -w * 0.34), (R * 0.93, -w * 0.49), (R * 0.60, -w * 0.50)]
    if LO:
        prof = [(R * 0.60, w * 0.50), (R * 0.94, w * 0.48), (R, w * 0.14), (R, -w * 0.14), (R * 0.94, -w * 0.48), (R * 0.60, -w * 0.50)]
    rings = [[bm.verts.new((x, r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg))) for i in range(seg)] for (r, x) in prof]
    for a in range(len(rings) - 1):
        for i in range(seg):
            j = (i + 1) % seg
            f([rings[a][i], rings[a][j], rings[a + 1][j], rings[a + 1][i]], tyre)
    # the inner barrel (visible through the spokes)
    rr = R * 0.60
    rimc = vcol(rim_col) if not rim_dark else vcol("#202226")
    xo = w * 0.40
    lip = [bm.verts.new((xo, rr * math.cos(2 * math.pi * i / seg), rr * math.sin(2 * math.pi * i / seg))) for i in range(seg)]
    back = [bm.verts.new((-w * 0.45, rr * 0.96 * math.cos(2 * math.pi * i / seg), rr * 0.96 * math.sin(2 * math.pi * i / seg))) for i in range(seg)]
    for i in range(seg):
        j = (i + 1) % seg
        f([lip[i], back[i], back[j], lip[j]], vcol("#25272b"))  # barrel (dark)
        f([rings[0][i], rings[0][j], lip[j], lip[i]], rimc)       # rim lip ring
    # dished face: a dark disc behind the spokes
    disc = [bm.verts.new((xo * 0.55, rr * 0.9 * math.cos(2 * math.pi * i / seg), rr * 0.9 * math.sin(2 * math.pi * i / seg))) for i in range(seg)]
    centre = bm.verts.new((xo * 0.55, 0, 0))
    for i in range(seg):
        j = (i + 1) % seg
        f([centre, disc[j], disc[i]], vcol("#1b1d20"))
    # brake disc, seen through the spokes: a darker hat in the middle and the bright swept ring round it, with a few cooling slots (16-sided: it is
    # small, and the wheels are a third of a car's triangles)
    if not LO and style != "steel":
        xd = xo * 0.66
        dseg = 16
        for r_in, r_out, c in ((R * 0.17, R * 0.29, vcol("#2b2d31")), (R * 0.29, R * 0.47, vcol("#9ba0a6"))):
            a_ring = [bm.verts.new((xd, r_in * math.cos(2 * math.pi * i / dseg), r_in * math.sin(2 * math.pi * i / dseg))) for i in range(dseg)]
            b_ring = [bm.verts.new((xd, r_out * math.cos(2 * math.pi * i / dseg), r_out * math.sin(2 * math.pi * i / dseg))) for i in range(dseg)]
            for i in range(dseg):
                j = (i + 1) % dseg
                f([a_ring[i], a_ring[j], b_ring[j], b_ring[i]], c)
        for k in range(6):
            a0 = 2 * math.pi * k / 6
            a1 = a0 + 0.1
            pts = [(R * 0.33, a0), (R * 0.43, a0), (R * 0.43, a1), (R * 0.33, a1)]
            f([bm.verts.new((xd + 0.002, r * math.cos(a), r * math.sin(a))) for (r, a) in pts], vcol("#2a2c30"))
    # spokes
    n = {"5": 5, "6": 6, "10": 10, "8": 8, "mesh": 12, "steel": 8, "thrust": 5}.get(style, 5)
    if LO:
        n = min(n, 6)
    for k in range(n):
        a = 2 * math.pi * k / n + math.pi / 2 / n
        ca, sa = math.cos(a), math.sin(a)
        wd = 0.045 * R / 0.33 if style in ("10", "mesh") else 0.075 * R / 0.33
        if style == "steel":
            wd = 0.10 * R / 0.33
        r0, r1 = R * 0.10, rr * 0.98
        # spoke is a thin box from the hub to the rim in the (Y, Z) plane at x = xo
        p = lambda r, t, dx: bm.verts.new((xo + dx, r * ca - t * sa, r * sa + t * ca))
        v = [p(r0, -wd / 2, -0.015), p(r1, -wd / 2.4, -0.015), p(r1, wd / 2.4, -0.015), p(r0, wd / 2, -0.015),
             p(r0, -wd / 2, 0.012), p(r1, -wd / 2.4, 0.012), p(r1, wd / 2.4, 0.012), p(r0, wd / 2, 0.012)]
        sc = vcol(rim_col)
        for q in ((4, 5, 6, 7), (0, 3, 2, 1), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            f([v[i] for i in q], sc)
    # hub cap
    hub = [bm.verts.new((xo + 0.02, R * 0.1 * math.cos(2 * math.pi * i / 10), R * 0.1 * math.sin(2 * math.pi * i / 10))) for i in range(10)]
    hc = bm.verts.new((xo + 0.035, 0, 0))
    for i in range(10):
        f([hc, hub[(i + 1) % 10], hub[i]], vcol("#c8cdd3"))
    if bolts and not LO:
        for k in range(8):
            a = 2 * math.pi * k / 8
            c = (xo + 0.02, R * 0.46 * math.cos(a), R * 0.46 * math.sin(a))
            v = [bm.verts.new((c[0] + dx, c[1] + 0.02 * math.cos(t), c[2] + 0.02 * math.sin(t))) for dx, t in ((0, 0), (0, 2.1), (0, 4.2), (0.02, 0), (0.02, 2.1), (0.02, 4.2))]
            f([v[0], v[1], v[2]], vcol("#c8cdd3"))
            f([v[5], v[4], v[3]], vcol("#c8cdd3"))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=[x for x in bm.faces])
    for fc in bm.faces:
        fc.smooth = True
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > math.radians(40):
            e.smooth = False
    me = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(me)
    bm.free()
    for ca in me.color_attributes:
        me.color_attributes.active_color = ca
    return me


# ================================================================================================ materials


def make_materials(spec):
    mats = []

    def mk(name, color, metal=0.0, rough=0.5, alpha=1.0, emit=None, emit_k=0.0):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        b.inputs["Base Color"].default_value = (*(lin(c) for c in rgb(color)), 1.0)
        b.inputs["Metallic"].default_value = metal
        b.inputs["Roughness"].default_value = rough
        if alpha < 1.0:
            b.inputs["Alpha"].default_value = alpha
            for prop, val in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
                try:
                    setattr(m, prop, val)
                except (TypeError, AttributeError):
                    pass
        if emit:
            b.inputs["Emission Color"].default_value = (*(lin(c) for c in rgb(emit)), 1.0)
            b.inputs["Emission Strength"].default_value = emit_k
        m.use_backface_culling = name in ("mat_body", "mat_glass")
        return m

    mats.append(mk("mat_body", spec["paint"], 0.25, 0.32))
    mats.append(mk("mat_accent", spec.get("accent") or spec["paint"], 0.2, 0.35))
    mats.append(mk("mat_trim", "#ffffff", 0.0, 0.62))
    mats.append(mk("mat_chrome", "#e6ebf0", 0.7, 0.22))
    mats.append(mk("mat_glass", spec.get("glass", "#0c1218"), 0.1, 0.05, alpha=spec.get("glass_a", 0.62)))
    mats.append(mk("mat_light_head", "#fff3c8", 0.0, 0.3, emit="#fff0b0", emit_k=0.5))
    mats.append(mk("mat_light_tail", "#d01818", 0.0, 0.3, emit="#ff2010", emit_k=0.5))
    mats.append(mk("mat_siren_a", "#2a58ff", 0.0, 0.3, emit="#2a58ff", emit_k=1.2))
    mats.append(mk("mat_siren_b", "#2a58ff", 0.0, 0.3, emit="#2a58ff", emit_k=1.2))
    return mats


# ================================================================================================ recipes (one per car)
# u positions are metres back from the front bumper, measured on the clay side views (crop pixel x * length / silhouette pixels).
# Heights on the fascias use c.zf(f) / c.zr(f) (0 = bumper bottom, 1 = top of the nose / tail) so lamps land on the surface.


def amber(c, u0=0.0):
    pass


def blower(c, u, z, scale=1.0, col="#d8dde3"):
    """Supercharger on the bonnet: case, belt drum and two injector hats."""
    k = scale
    chrome = vcol(col)
    c.box(u, 0, z + 0.08 * k, 0.56 * k, 0.5 * k, 0.2 * k, CHROME, chrome)
    c.cyl(u - 0.28 * k, 0, z + 0.1 * k, 0.07 * k, 0.46 * k, "y", CHROME, chrome, 12)
    for sy in (-0.13, 0.13):
        c.cyl(u + 0.02 * k, sy * k, z + 0.24 * k, 0.1 * k, 0.12 * k, "z", CHROME, chrome, 12)
        c.cyl(u + 0.02 * k, sy * k, z + 0.31 * k, 0.085 * k, 0.03 * k, "z", TRIM, DARK, 12)
    c.box(u + 0.3 * k, 0, z + 0.04 * k, 0.12 * k, 0.4 * k, 0.1 * k, TRIM, BLACK_TRIM)


def recipe_daytona(c):
    L, belt = c.L, c.belt
    c.project(c.rect(-0.46, c.zf(0.10), 0.46, c.zf(0.34)), "front", TRIM, DARK, 0.006)
    c.both([(0.28, 0.55), (0.80, 0.55), (0.80, 1.05), (0.28, 1.05)], "top", TRIM, vcol("#0a0b0d"), 0.004)  # shut lamp covers
    c.both(c.rect(0.12, c.zr(0.42), 0.84, c.zr(0.80)), "rear", TAIL, WHITE, 0.006)
    c.project(c.rect(-0.92, c.zr(0.0) + 0.03, 0.92, c.zr(0.0) + 0.13), "rear", CHROME, CHR, 0.01)
    for y in (-0.5, 0.5):
        c.exhaust(y, 0.2, 0.22, 0.04, L + 0.02)
    deck = c.T(L - 0.5)
    for sg in (-1, 1):
        c.prism([(L - 0.86, deck - 0.04), (L - 0.10, deck - 0.04), (L - 0.10, 1.47), (L - 0.52, 1.47)], sg * 0.82, 0.05, BODY, WHITE)
    c.box(L - 0.30, 0, 1.45, 0.5, 1.7, 0.045, BODY, WHITE, pitch=-0.05)
    c.mirrors(c.cab[0] + 0.1, belt + 0.05, c.W / 2 - 0.1)
    for u in (3.05,):
        c.both([(u, belt - 0.1), (u + 0.12, belt - 0.1), (u + 0.12, belt - 0.14), (u, belt - 0.14)], "side", CHROME, CHR, 0.008)


def recipe_chevelle(c):
    L, belt = c.L, c.belt
    for cy in (0.42, 0.7):
        c.both(c.ell(cy, c.zf(0.62), 0.075, 0.075), "front", HEAD, WHITE, 0.006)
        c.both(c.ell(cy, c.zf(0.62), 0.095, 0.095), "front", CHROME, CHR, 0.004)
    c.project(c.rect(-0.30, c.zf(0.42), 0.30, c.zf(0.82)), "front", TRIM, DARK, 0.006)
    c.project(c.rect(-0.9, c.zf(0.02), 0.9, c.zf(0.2)), "front", CHROME, CHR, 0.01)
    c.both([(0.20, 1.35), (0.50, 1.35), (0.50, 2.1), (0.20, 2.1)], "top", TRIM, vcol("#0c0d0f"), 0.004)
    c.both(c.rect(0.56, c.zr(0.35), 0.88, c.zr(0.80)), "rear", TAIL, WHITE, 0.006)
    c.project(c.rect(-0.92, c.zr(0.0) + 0.02, 0.92, c.zr(0.0) + 0.14), "rear", CHROME, CHR, 0.01)
    for y in (-0.55, 0.55):
        c.exhaust(y, 0.2, 0.2, 0.04, L + 0.01)
    c.mirrors(c.cab[0] + 0.1, belt + 0.05, c.W / 2 - 0.1)


def recipe_charger(c):
    L, belt = c.L, c.belt
    c.project(c.rect(-0.74, c.zf(0.26), 0.74, c.zf(0.80)), "front", TRIM, DARK, 0.006)
    c.project(c.rect(-0.78, c.zf(0.80), 0.78, c.zf(0.88)), "front", CHROME, CHR, 0.007)
    c.project(c.rect(-0.78, c.zf(0.18), 0.78, c.zf(0.26)), "front", CHROME, CHR, 0.007)
    c.project(c.rect(-0.9, c.zf(0.0), 0.9, c.zf(0.16)), "front", CHROME, CHR, 0.01)
    c.both(c.ell(0.8, c.zf(0.10), 0.05, 0.04), "front", HEAD, WHITE, 0.012)
    blower(c, 1.6, c.T(1.6))
    c.both([(L - 1.18, 0.3), (L - 0.98, 0.3), (L - 0.98, belt - 0.02), (L - 1.18, belt - 0.02)], "side", ACCENT, WHITE, 0.005)
    c.both(c.rect(0.12, c.zr(0.46), 0.86, c.zr(0.70)), "rear", TAIL, WHITE, 0.006)
    c.project(c.rect(-0.92, c.zr(0.0) + 0.02, 0.92, c.zr(0.0) + 0.15), "rear", CHROME, CHR, 0.01)
    for y in (-0.5, 0.5):
        c.exhaust(y, 0.2, 0.2, 0.045, L + 0.01)
    c.mirrors(c.cab[0] + 0.1, belt + 0.05, c.W / 2 - 0.1)


def recipe_offroad(c):
    L, belt, hw = c.L, c.belt, c.W / 2
    c.project(c.rect(-0.7, c.zf(0.26), 0.7, c.zf(0.80)), "front", TRIM, DARK, 0.006)
    # bull bar, four lamps, skid plate
    zb = c.zf(0.55)
    c.box(-0.08, 0, zb, 0.07, 1.5, 0.07, TRIM, BLACK_TRIM)
    for sy in (-0.7, 0.7):
        c.box(-0.06, sy, zb - 0.25, 0.06, 0.06, 0.5, TRIM, BLACK_TRIM)
    for sy in (-0.45, -0.15, 0.15, 0.45):
        c.cyl(-0.12, sy, zb + 0.12, 0.075, 0.07, "u", HEAD, WHITE, 12)
    c.box(0.2, 0, c.rocker(0.2) + 0.02, 0.5, 1.2, 0.06, CHROME, vcol("#8d949c"))
    blower(c, 1.6, c.T(1.6), 0.85, "#2a2c30")
    # fender flares over the four arches
    for wu, wr in ((c.uf, c.R), (c.ur, c.R)):
        ra = wr * c.s.get("arch_k", 1.12) + 0.03
        for sg in (-1, 1):
            c.box(wu, sg * (hw - 0.01), wr + ra * 0.93, ra * 2.1, 0.12, 0.07, TRIM, vcol("#1b1c1f"))
            for du in (-1, 1):
                c.box(wu + du * ra * 0.98, sg * (hw - 0.01), wr + ra * 0.55, 0.07, 0.12, ra * 0.8, TRIM, vcol("#1b1c1f"))
    # spare tyre upright on the rear deck + frame
    deck = c.T(L - 0.6)
    c.cyl(L - 0.55, 0, deck + 0.5, 0.45, 0.3, "u", TRIM, vcol("#151618"), 16)
    c.cyl(L - 0.38, 0, deck + 0.5, 0.26, 0.04, "u", TRIM, vcol("#8d949c"), 12)
    for sy in (-0.35, 0.35):
        c.box(L - 0.45, sy, deck + 0.2, 0.05, 0.05, 0.45, TRIM, BLACK_TRIM)
    c.both(c.rect(0.12, c.zr(0.46), 0.86, c.zr(0.70)), "rear", TAIL, WHITE, 0.006)
    for y in (-0.5, 0.5):
        c.exhaust(y, 0.42, 0.25, 0.05, L + 0.01)
    c.mirrors(c.cab[0] + 0.1, belt + 0.05, hw - 0.12)


def recipe_ice(c):
    L, belt, hw = c.L, c.belt, c.W / 2
    c.project(c.rect(-0.62, c.zf(0.26), 0.62, c.zf(0.78)), "front", TRIM, DARK, 0.006)
    for cy in (0.7,):
        c.both(c.ell(cy, c.zf(0.6), 0.1, 0.1), "front", HEAD, WHITE, 0.006)
        c.both(c.ell(cy, c.zf(0.6), 0.125, 0.125), "front", TRIM, DARK, 0.004)
    c.both([(0.18, 1.3), (0.60, 1.3), (0.60, 2.0), (0.18, 2.0)], "top", TRIM, vcol("#0c0d0f"), 0.004)
    for wu, wr in ((c.uf, c.R), (c.ur, c.R)):
        ra = wr * c.s.get("arch_k", 1.2) + 0.03
        for sg in (-1, 1):
            c.box(wu, sg * (hw - 0.01), wr + ra * 0.93, ra * 2.15, 0.13, 0.07, TRIM, vcol("#1b1c1f"))
    # the jet engine in the rear deck
    c.cyl(L - 0.45, 0, belt - 0.02, 0.27, 1.0, "u", CHROME, vcol("#4b4d52"), 18, 0.36)
    c.cyl(L + 0.06, 0, belt - 0.02, 0.3, 0.04, "u", TRIM, DARK, 18)
    for sy in (-0.42, 0.42):
        c.cyl(L - 0.6, sy, belt - 0.12, 0.07, 0.8, "u", CHROME, vcol("#6b6e74"), 10)
    c.both(c.rect(0.12, c.zr(0.46), 0.7, c.zr(0.66)), "rear", TAIL, WHITE, 0.006)
    c.mirrors(c.cab[0] + 0.1, belt + 0.05, hw - 0.1)


def recipe_eclipse(c):
    L, belt, hw = c.L, c.belt, c.W / 2
    c.both([(0.34, c.zf(0.56)), (0.78, c.zf(0.50)), (0.80, c.zf(0.80)), (0.36, c.zf(0.86))], "front", HEAD, WHITE, 0.006)
    c.project(c.rect(-0.44, c.zf(0.10), 0.44, c.zf(0.42)), "front", TRIM, DARK, 0.006)
    c.both(c.ell(0.62, c.zf(0.22), 0.06, 0.045), "front", TRIM, DARK, 0.006)
    c.both([(0.9, 0.36), (1.6, 0.62), (2.3, 0.6), (2.95, 0.42), (2.3, 0.47), (1.6, 0.5), (1.1, 0.34)], "side", ACCENT, WHITE, 0.004)
    c.both([(0.50, 0.30), (0.74, 0.30), (0.70, 1.55), (0.48, 1.55)][::-1], "top", ACCENT, WHITE, 0.004)
    c.project(c.rect(-0.78, c.zr(0.46), 0.78, c.zr(0.78)), "rear", TAIL, WHITE, 0.006)
    c.project(c.rect(-0.7, c.zr(0.0) + 0.02, 0.7, c.zr(0.0) + 0.15), "rear", TRIM, BLACK_TRIM, 0.006)
    c.exhaust(-0.5, 0.25, 0.22, 0.045, L + 0.01)
    c.wing(L - 0.16, belt + 0.28, 0.78, 0.38, 0.045, (0.5,), pitch=-0.06)
    c.mirrors(c.cab[0] + 0.12, belt + 0.06, hw - 0.1)


def recipe_r34(c):
    L, belt, hw = c.L, c.belt, c.W / 2
    for cy, r in ((0.66, 0.085), (0.48, 0.07)):
        c.both(c.ell(cy, c.zf(0.64), r, r * 0.95), "front", HEAD, WHITE, 0.006)
    c.project(c.rect(-0.32, c.zf(0.42), 0.32, c.zf(0.72)), "front", TRIM, DARK, 0.006)
    c.project(c.rect(-0.6, c.zf(0.06), 0.6, c.zf(0.34)), "front", TRIM, vcol("#1d1f23"), 0.006)
    c.both([(0.12, 1.0), (0.34, 1.0), (0.34, 1.34), (0.12, 1.34)], "top", TRIM, DARK, 0.004)
    u = 1.45
    while u < 3.55:
        c.both([(u, 0.33), (u + 0.15, 0.33), (u + 0.27, 0.52), (u + 0.12, 0.52)], "side", ACCENT, WHITE, 0.004)
        u += 0.22
    for cy in (0.63, 0.43):
        c.both(c.ell(cy, c.zr(0.55), 0.075, 0.075), "rear", TAIL, WHITE, 0.006)
    c.project(c.rect(-0.6, c.zr(0.0) + 0.02, 0.6, c.zr(0.0) + 0.14), "rear", TRIM, BLACK_TRIM, 0.006)
    c.exhaust(0.0, 0.26, 0.24, 0.06, L + 0.01)
    c.wing(L - 0.24, belt + 0.36, 0.76, 0.32, 0.045, (0.5,), ACCENT, WHITE, pitch=-0.06)
    c.mirrors(c.cab[0] + 0.12, belt + 0.06, hw - 0.1)


def recipe_supra(c):
    L, belt, hw = c.L, c.belt, c.W / 2
    c.both(c.ell(0.62, c.zf(0.62), 0.1, 0.075), "front", HEAD, WHITE, 0.006)
    c.project(c.rect(-0.5, c.zf(0.08), 0.5, c.zf(0.38)), "front", TRIM, DARK, 0.006)
    c.both([(1.1, 0.5), (1.9, 0.7), (2.7, 0.62), (3.3, 0.48), (2.7, 0.52), (1.9, 0.55), (1.3, 0.42)], "side", ACCENT, WHITE, 0.004)
    for cy in (0.58, 0.38):
        c.both(c.ell(cy, c.zr(0.58), 0.06, 0.06), "rear", TAIL, WHITE, 0.006)
    c.project(c.rect(-0.7, c.zr(0.0) + 0.02, 0.7, c.zr(0.0) + 0.14), "rear", TRIM, BLACK_TRIM, 0.006)
    c.exhaust(-0.45, 0.25, 0.22, 0.05, L + 0.01)
    c.wing(L - 0.3, belt + 0.45, 0.78, 0.34, 0.045, (0.55,), plates=0.16, pitch=-0.1)
    c.mirrors(c.cab[0] + 0.12, belt + 0.06, hw - 0.1)


def recipe_patrol(c, bar_w=0.95):
    L, belt, hw = c.L, c.belt, c.W / 2
    us, lo = c.flank_band(ACCENT, WHITE, 0.19, base=belt - 0.27)
    # thin red line under the band
    for sd in (1, -1):
        c.strip_side(us, [z - 0.04 for z in lo], [z - 0.014 for z in lo], 1, TRIM, vcol("#d9473a"), 0.006, sd)
    u0 = (c.uf + c.ur) / 2 - 0.34
    z0 = max(float(np.interp(u0, us, lo)), float(np.interp(u0 + 0.62, us, lo))) + 0.037
    c.text_side("POLICE", u0, z0, 0.115)
    # front: grille, lower intake, lamps; rear: lamps, dark bumper strip
    c.project(c.rect(-0.30, c.zf(0.46), 0.30, c.zf(0.80)), "front", TRIM, DARK, 0.006)
    c.project(c.rect(-0.55, c.zf(0.06), 0.55, c.zf(0.30)), "front", TRIM, vcol("#1d1f23"), 0.006)
    c.both(c.rect(0.50, c.zf(0.60), 0.86, c.zf(0.82)), "front", HEAD, WHITE, 0.006)
    c.both(c.rect(0.52, c.zr(0.40), 0.86, c.zr(0.74)), "rear", TAIL, WHITE, 0.006)
    c.project(c.rect(-0.7, c.zr(0.0) + 0.0, 0.7, c.zr(0.0) + 0.1), "rear", TRIM, BLACK_TRIM, 0.006)
    c.mirrors(c.cab[0] + 0.1, belt + 0.05, hw - 0.12)
    # roof light bar (housing + white centre); the two blue halves are separate nodes so the game can flash them
    um_ = (c.plateau[0] + c.plateau[1]) / 2
    zr_ = c.T(um_)
    c.box(um_, 0, zr_ + 0.03, 0.17, bar_w, 0.06, TRIM, BLACK_TRIM)
    c.box(um_, 0, zr_ + 0.075, 0.13, bar_w * 0.22, 0.045, HEAD, WHITE)
    c.siren = (um_, zr_ + 0.075, bar_w)


# ------------------------------------------------------------------------------------------------ specs
GLASS_DARK = dict(glass="#0c1218", glass_a=0.62)
GLASS_TEAL = dict(glass="#2b5a6a", glass_a=0.82)

SPECS = {
    "daytona": dict(
        name="1969 Dodge Charger Daytona", paint="#14151a", front_axle=1.52, wheelbase=3.02, wheel_r=0.36, tyre_w=0.26, tyre_w_rear=0.3, rim="thrust", rim_col="#aeb4bb",
        belt=0.906, gb=0.9, gt=0.77, rail=0.055, rocker=0.2, windows=[(2.5, 3.55), (3.62, 4.18)], clip_top=[(4.82, 5.82, 1.08)], recipe=recipe_daytona, **GLASS_DARK),
    "chevelle": dict(
        name="1970 Chevrolet Chevelle SS", paint="#17181c", front_axle=0.907, wheelbase=2.871, wheel_r=0.36, tyre_w=0.255, tyre_w_rear=0.3, rim="5", rim_col="#aeb4bb",
        belt=0.92, gb=0.9, gt=0.76, rail=0.055, rocker=0.2, windows=[(1.99, 2.88), (2.92, 3.34)], recipe=recipe_chevelle, **GLASS_DARK),
    "charger": dict(
        name="1970 Dodge Charger R/T", paint="#0e0f12", accent="#bfc3c8", front_axle=1.02, wheelbase=3.035, wheel_r=0.375, tyre_w=0.265, tyre_w_rear=0.3, rim="thrust", rim_col="#c9ced4",
        belt=0.956, gb=0.9, gt=0.77, rail=0.055, rocker=0.2, windows=[(2.26, 3.04), (3.09, 3.63)], recipe=recipe_charger, **GLASS_DARK),
    "offroad": dict(
        profile="charger", name="Charger Off-Road", paint="#33353a", accent="#d4731a", front_axle=1.02, wheelbase=3.035, wheel_r=0.47, tyre_w=0.34, rim="steel", rim_col="#9aa0a8", rim_dark=True, bolts=True,
        belt=0.956, gb=0.9, gt=0.77, rail=0.055, rocker=0.2, lift=0.22, arch_k=1.1, windows=[(2.26, 3.04), (3.09, 3.63)], recipe=recipe_offroad, **GLASS_DARK),
    "ice": dict(
        profile="charger", name="Ice Charger", paint="#585a5f", front_axle=1.02, wheelbase=3.035, wheel_r=0.37, tyre_w=0.32, rim="steel", rim_col="#2a2c30", rim_dark=True, bolts=True,
        belt=0.956, gb=0.9, gt=0.77, rail=0.055, rocker=0.2, lift=0.06, body_w=1.04, arch_k=1.2, crown_hood=0.03, crown_deck=0.02, windows=[(2.26, 3.04), (3.09, 3.63)], recipe=recipe_ice, **GLASS_DARK),
    "eclipse": dict(
        name="Mitsubishi Eclipse", paint="#8dd01c", accent="#2a5db8", front_axle=0.946, wheelbase=2.541, wheel_r=0.33, tyre_w=0.225, rim="6", rim_col="#bdc2c9",
        belt=0.896, gb=0.9, gt=0.75, rail=0.05, rocker=0.17, windows=[(1.75, 2.79), (2.87, 3.28)], clip_top=[(3.7, 4.39, 0.9)], recipe=recipe_eclipse, **GLASS_DARK),
    "evo": dict(
        name="Lancer Evolution VII", paint="#e6c41c", accent="#14a6c0", front_axle=0.853, wheelbase=2.638, wheel_r=0.34, tyre_w=0.235, rim="10", rim_col="#b9bec4",
        belt=0.99, gb=0.9, gt=0.76, rail=0.055, rocker=0.19, windows=[(1.62, 2.44), (2.54, 3.12), (3.2, 3.38)], clip_top=[(3.86, 4.35, 1.02)], recipe=lambda c: recipe_evo(c), **GLASS_DARK),
    "r34": dict(
        name="Nissan Skyline R34 GT-R", paint="#c2c5cb", accent="#1d3fcf", front_axle=1.018, wheelbase=2.646, wheel_r=0.345, tyre_w=0.24, rim="6", rim_col="#c4c9d0",
        belt=0.93, gb=0.9, gt=0.75, rail=0.05, rocker=0.17, windows=[(1.97, 2.8), (2.88, 3.35)], clip_top=[(4.1, 4.6, 1.02)], recipe=recipe_r34, **GLASS_DARK),
    "supra": dict(
        name="Toyota Supra A80", paint="#f26b16", accent="#c3c7cb", front_axle=0.999, wheelbase=2.595, wheel_r=0.352, tyre_w=0.245, rim="5", rim_col="#c4c9d0", seat="#1f48b8",
        belt=0.876, gb=0.9, gt=0.76, rail=0.05, rocker=0.17, windows=[(2.11, 2.91), (2.97, 3.24)], open_top=(2.3, 3.1), clip_top=[(3.85, 4.51, 0.95)], recipe=recipe_supra, **GLASS_DARK),
    "patrol_hatch": dict(
        name="Patrol hatchback", paint="#eef0f2", accent="#2b4fa8", front_axle=0.875, wheelbase=2.656, wheel_r=0.33, tyre_w=0.21, rim="6", rim_col="#aab0b8", police=True,
        belt=0.96, gb=0.9, gt=0.8, rail=0.05, rocker=0.2, windows=[(1.57, 2.4), (2.49, 3.16), (3.19, 3.39)], clip_top=[(2.42, 3.08, 1.45)],
        recipe=lambda c: recipe_patrol(c, 0.95), **GLASS_TEAL),
    "patrol_estate": dict(
        name="Patrol estate", paint="#eef0f2", accent="#2b4fa8", front_axle=0.907, wheelbase=2.778, wheel_r=0.346, tyre_w=0.215, rim="6", rim_col="#aab0b8", police=True,
        belt=1.03, gb=0.9, gt=0.8, rail=0.05, rocker=0.2, windows=[(1.65, 2.48), (2.6, 3.2), (3.27, 3.49), (3.52, 4.06)], clip_top=[(2.3, 2.78, 1.39)],
        recipe=lambda c: recipe_patrol(c, 0.95), **GLASS_TEAL),
    "patrol_suv": dict(
        name="Patrol SUV", paint="#eef0f2", accent="#2b4fa8", front_axle=0.936, wheelbase=2.824, wheel_r=0.39, tyre_w=0.225, rim="6", rim_col="#aab0b8", police=True,
        belt=1.11, gb=0.9, gt=0.8, rail=0.05, rocker=0.24, windows=[(1.72, 2.47), (2.58, 3.41), (3.43, 4.26)], clip_top=[(2.6, 3.12, 1.61)],
        recipe=lambda c: recipe_patrol(c, 1.0), **GLASS_TEAL),
}

# the Evo recipe is defined above the specs in the first version; keep it here so every recipe sits together


def recipe_evo(c):
    L, belt, hw = c.L, c.belt, c.W / 2
    c.both([(0.50, c.zf(0.55)), (0.82, c.zf(0.50)), (0.84, c.zf(0.80)), (0.52, c.zf(0.86))], "front", HEAD, WHITE, 0.006)
    c.project(c.rect(-0.32, c.zf(0.12), 0.32, c.zf(0.44)), "front", TRIM, vcol("#1d1f23"), 0.006)
    c.both(c.rect(0.06, c.zf(0.12), 0.5, c.zf(0.40)), "front", TRIM, DARK, 0.006)
    c.both(c.ell(0.62, c.zf(0.24), 0.07, 0.05), "front", TRIM, DARK, 0.006)
    c.project(c.rect(-0.34, 0.96, 0.34, 1.38)[::-1], "top", TRIM, DARK, 0.006)
    c.both(c.ell(0.56, c.zr(0.62), 0.09, 0.07), "rear", TAIL, WHITE, 0.006)
    c.both(c.rect(0.38, c.zr(0.5), 0.76, c.zr(0.78)), "rear", TAIL, WHITE, 0.006)
    c.project(c.rect(-0.5, c.zr(0.0) + 0.02, 0.5, c.zr(0.0) + 0.15), "rear", TRIM, BLACK_TRIM, 0.006)
    c.exhaust(-0.52, 0.27, 0.22, 0.04, L + 0.01)
    c.wing(L - 0.2, belt + 0.38, 0.8, 0.34, 0.04, (0.55,), pitch=-0.08)
    c.mirrors(c.cab[0] + 0.1, belt + 0.06, hw - 0.1)
    c.both([(0.9, 0.35), (1.8, 0.58), (3.0, 0.62), (3.4, 0.5), (3.0, 0.45), (1.8, 0.42), (1.2, 0.3)], "side", ACCENT, WHITE, 0.004)
    c.both([(0.48, 0.16), (0.8, 0.16), (0.78, 1.4), (0.5, 1.4)][::-1], "top", ACCENT, WHITE, 0.004)
    for u in (1.95, 2.85):
        c.both([(u, belt - 0.11), (u + 0.13, belt - 0.11), (u + 0.13, belt - 0.15), (u, belt - 0.15)], "side", CHROME, CHR, 0.008)


# ================================================================================================ assembling a car


def mini():
    """A tiny builder for loose parts (guns, gloves, light lenses): u runs along +Y, origin at the part's pivot."""
    m = Car.__new__(Car)
    m.bm = bmesh.new()
    m.col = m.bm.loops.layers.color.new("Col")
    m.um = 0.0
    return m


def build_car(cid, spec):
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials):
        for item in list(coll):
            coll.remove(item)
    spec = dict(spec)
    car = Car(cid, spec)
    mats = make_materials(spec)
    car.siren = None
    car.build_lower()
    car.build_greenhouse()
    bmesh.ops.recalc_face_normals(car.bm, faces=car.bm.faces)
    if not LO:
        car.build_interior()
    car.make_bvh()
    spec["recipe"](car)
    if not LO:
        car.build_calipers()

    root = bpy.data.objects.new("car", None)
    bpy.context.collection.objects.link(root)

    def child(name, data=None, loc=(0, 0, 0), parent=root):
        o = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(o)
        o.parent = parent
        o.location = loc
        return o

    me = car.to_object("body")
    for m in mats:
        me.materials.append(m)
    child("body", me)

    # wheels
    wi = spec.get("wheel_in", 0.03)
    tr_f = car.HW(car.uf) - spec["tyre_w"] / 2 + 0.01 - wi
    tr_r = car.HW(car.ur) - spec.get("tyre_w_rear", spec["tyre_w"]) / 2 + 0.01 - wi
    wm = [m for m in mats if m.name == "mat_trim"][0]
    wf = make_wheel_mesh(cid + "_wf", car.R, spec["tyre_w"], spec["rim"], spec.get("rim_col", "#b9bec4"), spec.get("rim_dark", False), spec.get("bolts", False))
    wr = make_wheel_mesh(cid + "_wr", car.Rr, spec.get("tyre_w_rear", spec["tyre_w"]), spec["rim"], spec.get("rim_col", "#b9bec4"), spec.get("rim_dark", False), spec.get("bolts", False))
    wf.materials.append(wm)
    wr.materials.append(wm)
    for sgn, side in ((1, "L"), (-1, "R")):
        piv = child(f"steer_pivot_{side}", None, car.P(car.uf, sgn * tr_f, car.R))
        w = child(f"wheel_front_{side}", wf, (0, 0, 0), piv)
        w.rotation_euler = (0, 0, 0 if sgn > 0 else math.pi)
        w = child(f"wheel_rear_{side}", wr, car.P(car.ur, sgn * tr_r, car.Rr))
        w.rotation_euler = (0, 0, 0 if sgn > 0 else math.pi)

    # markers
    for name, loc in (
        ("light_head", car.P(0.15, 0, car.zf(0.62))),
        ("cam_hood", car.P(car.uf + 0.6, 0, car.belt + 0.3)),
        ("fx_exhaust_L", car.P(car.L - 0.05, 0.5, 0.27)),
        ("fx_exhaust_R", car.P(car.L - 0.05, -0.5, 0.27)),
        ("fx_smoke_L", car.P(car.ur, tr_r, 0.03)),
        ("fx_smoke_R", car.P(car.ur, -tr_r, 0.03)),
    ):
        e = child(name, None, loc)
        e.empty_display_type = "PLAIN_AXES"

    # weapons (docs/ASSET_SPEC.md section 5): a machine-gun turret on a pedestal on the roof (it yaws towards its target) and a rocket pod with a
    # hazard-striped panel on the rear deck; `muzzle_gun` / `muzzle_rocket` mark where the flash and the rocket start
    dark, steel, yellow, red = vcol("#2b2e33"), vcol("#9aa0a8"), vcol("#e8c21a"), vcol("#c0141c")
    pm = (car.plateau[0] + car.plateau[1]) / 2 if hasattr(car, "plateau") else car.um
    ut = pm - 0.5 if car.siren else pm  # a patrol car carries the turret ahead of its light bar and the pod behind it
    ot = spec.get("open_top")
    zt = (car.belt + 0.04) if ot else car.T(ut) - 0.01
    if ot:
        ut = (ot[0] + ot[1]) / 2 + 0.15
    t = mini()
    t.cyl(0, 0, 0.07, 0.085, 0.14, "z", TRIM, dark, 12)                      # pedestal
    t.box(0.0, 0, 0.19, 0.2, 0.24, 0.1, TRIM, dark)                          # yoke
    t.box(-0.1, 0, 0.3, 0.52, 0.15, 0.15, TRIM, dark)                        # receiver
    t.box(-0.1, 0, 0.386, 0.4, 0.05, 0.026, TRIM, yellow)                    # hazard strip
    t.cyl(-0.55, 0, 0.31, 0.03, 0.5, "u", TRIM, vcol("#17181b"), 10)         # barrel
    t.cyl(-0.8, 0, 0.31, 0.042, 0.06, "u", CHROME, steel, 10)                # muzzle brake
    t.box(0.1, 0.13, 0.28, 0.17, 0.12, 0.15, TRIM, vcol("#a8861a"))          # ammunition box
    tm = t.to_object("turret", smooth=45.0)
    tm.materials.append(wm)
    tn = child("turret", tm, car.P(ut, 0, zt))
    mg = child("muzzle_gun", None, (0, -0.85, 0.31), tn)
    mg.empty_display_type = "PLAIN_AXES"
    lu = min(pm + 0.5, car.plateau[1] - 0.3) if car.siren else car.L - 1.05
    zl = (car.belt + 0.03) if ot else car.T(lu) - 0.01
    if ot:
        lu = car.L - 1.3
    l = mini()
    l.box(0.0, 0, 0.05, 0.34, 0.26, 0.1, TRIM, dark)                          # pedestal
    l.box(0.0, 0, 0.23, 0.62, 0.36, 0.26, TRIM, red)                          # pod
    for k in range(6):
        c = yellow if k % 2 == 0 else vcol("#17181b")
        l.box(-0.26 + k * 0.1, 0.186, 0.23, 0.09, 0.012, 0.2, TRIM, c)          # hazard stripes, each side
        l.box(-0.26 + k * 0.1, -0.186, 0.23, 0.09, 0.012, 0.2, TRIM, c)
    l.cyl(-0.45, 0, 0.25, 0.135, 0.34, "u", TRIM, vcol("#3a3d42"), 14)        # launch tube
    l.cyl(-0.63, 0, 0.25, 0.1, 0.03, "u", TRIM, vcol("#ff8a1f"), 14)          # glowing rim
    l.box(0.33, 0, 0.23, 0.05, 0.3, 0.2, TRIM, vcol("#17181b"))               # vents at the back
    lm = l.to_object("launcher", smooth=45.0)
    lm.materials.append(wm)
    ln = child("launcher", lm, car.P(lu, 0, zl))
    mr = child("muzzle_rocket", None, (0, -0.68, 0.25), ln)
    mr.empty_display_type = "PLAIN_AXES"

    # boxing gloves (the punch / kick animation), hidden inside the body at rest
    for sgn, side in ((1, "L"), (-1, "R")):
        g = mini()
        g.cyl(0, 0, 0, 0.14, 0.2, "y", TRIM, vcol("#d9262f"), 12)
        g.cyl(0, sgn * 0.12, 0, 0.1, 0.1, "y", TRIM, vcol("#d9262f"), 12)
        gm = g.to_object("glove_" + side)
        gm.materials.append(wm)
        child("glove_" + side, gm, car.P(car.um, sgn * car.HW(car.um) * 0.6, car.belt - 0.15))

    # patrol: two light-bar halves the game flashes in turn
    if car.siren:
        um_, zs, bw = car.siren
        for sgn, side, mi in ((1, "L", 7), (-1, "R", 8)):
            g = mini()
            for k in range(2):
                g.box(0, sgn * (bw * 0.12 + k * bw * 0.115 + 0.06), 0, 0.12, bw * 0.105, 0.05, 7 if sgn > 0 else 8, WHITE)
            sm = g.to_object("siren_" + side)
            sm.materials.append(mats[mi])
            child("siren_" + side, sm, car.P(um_, 0, zs + 0.012))
    return car, root, mats


def export(cid):
    bpy.ops.object.select_all(action="DESELECT")
    for o in bpy.data.objects:
        o.select_set(True)
    path = os.path.join(OUT_DIR, f"car_{cid}{'_lo' if LO else ''}.glb")
    rna = bpy.ops.export_scene.gltf.get_rna_type().properties
    kw = dict(filepath=path, export_format="GLB", export_yup=True, export_apply=True, use_selection=True, export_animations=False, export_cameras=False,
              export_lights=False, export_materials="EXPORT", export_vertex_color="NAME", export_vertex_color_name="Col", export_all_vertex_colors=False, export_draco_mesh_compression_enable=False)
    bpy.ops.export_scene.gltf(**{k: v for k, v in kw.items() if k in rna})
    return path


def preview(cid, car, out_dir):
    scene = bpy.context.scene
    for engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "BLENDER_WORKBENCH"):
        try:
            scene.render.engine = engine
            break
        except TypeError:
            continue
    scene.render.resolution_x, scene.render.resolution_y = 900, 520
    try:
        scene.view_settings.view_transform = "Standard"
    except TypeError:
        pass
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.55, 0.6, 0.68, 1)
    scene.world = world
    for m in bpy.data.materials:
        if not m.use_nodes:
            continue
        nt = m.node_tree
        b = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not b:
            continue
        attr = nt.nodes.new("ShaderNodeVertexColor")
        attr.layer_name = "Col"
        gamma = nt.nodes.new("ShaderNodeGamma")
        gamma.inputs["Gamma"].default_value = 2.2
        nt.links.new(attr.outputs["Color"], gamma.inputs["Color"])
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs[0].default_value = 1.0
        mix.inputs[6].default_value = b.inputs["Base Color"].default_value
        nt.links.new(gamma.outputs["Color"], mix.inputs[7])
        nt.links.new(mix.outputs[2], b.inputs["Base Color"])
    ground = bpy.data.objects.new("ground", bpy.data.meshes.new("g"))
    gm = bmesh.new()
    bmesh.ops.create_grid(gm, x_segments=1, y_segments=1, size=30)
    gm.to_mesh(ground.data)
    gm.free()
    gmat = bpy.data.materials.new("gmat")
    gmat.diffuse_color = (0.3, 0.3, 0.32, 1)
    ground.data.materials.append(gmat)
    bpy.context.collection.objects.link(ground)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(50), math.radians(5), math.radians(-35))
    bpy.context.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = 55
    bpy.context.collection.objects.link(cam)
    scene.camera = cam
    target = Vector((0, 0, car.p.H * 0.42))
    os.makedirs(out_dir, exist_ok=True)
    views = (("front34", (-0.75, -1.0, 0.28), 8.6), ("rear34", (0.8, 1.0, 0.3), 8.6), ("side", (1.0, 0.0, 0.08), 9.5), ("top", (0.0, 0.05, 1.0), 9.5))
    for name, d, dist in views:
        if PREVIEW_VIEWS and name not in PREVIEW_VIEWS:
            continue
        pos = target + Vector(d).normalized() * dist
        cam.location = pos
        cam.rotation_euler = (target - pos).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(out_dir, f"{cid}_{name}.png")
        bpy.ops.render.render(write_still=True)


PREVIEW_VIEWS = arg("--views").split(",") if arg("--views") else None


def main():
    global LO
    ids = ONLY.split(",") if ONLY else list(SPECS)
    index = {}
    for cid in ids:
        spec = SPECS[cid]
        for lo in (False, True):
            LO = lo
            car, root, mats = build_car(cid, spec)
            tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == "MESH" for p in o.data.polygons)
            path = export(cid)
            key = cid + ("_lo" if lo else "")
            index[key] = dict(name=spec["name"], length=round(car.L, 3), width=round(car.W, 3), height=round(car.p.H, 3), wheelbase=round(spec["wheelbase"], 3),
                              wheel_r=car.R, wheel_r_rear=car.Rr, front_axle=round(car.uf - car.um, 3), tris=tris, kb=round(os.path.getsize(path) / 1024), police=bool(spec.get("police")))
            print(f"{key}: {tris} tris, {index[key]['kb']} kB")
            if PREVIEW_DIR and not lo:
                preview(cid, car, PREVIEW_DIR)
    ip = os.path.join(OUT_DIR, "cars_index.json")
    old = json.load(open(ip)) if os.path.exists(ip) else {}
    old.update(index)
    json.dump(old, open(ip, "w"), indent=1)


main()
