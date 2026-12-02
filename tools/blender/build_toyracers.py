"""
Builds the four original die-cast-style toy racers for Paname Rush in Blender (headless) and exports them per
docs/ASSET_SPEC.md section 4 (vehicle spec v2):
  vehicle_montmartre_mini.glb, vehicle_paname_rocket.glb, vehicle_metro_muscle.glb, vehicle_seine_streak.glb

Run:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/blender/build_toyracers.py -- \
      --out assets/generated/vehicles [--preview <dir>]

Version 2 (remodel, 2026-12-01): smooth-shaded bodies, wheel wells, chrome bumpers and lamps, a cartoon driver silhouette in
every cabin (the glass is translucent), and design details that make each car its own: Montmartre Mini's friendly "smile" nose,
Paname Rocket's nozzles and side pods, Metro Muscle's tunnel-arch grille, Seine Streak's rear spats and dorsal fin. The AI reference
sheet docs/CITY_KIT_PROMPTS.md "D" informed the chunky die-cast style (oversized wheels, chrome hubs, colour blocking) but its
body shapes resemble real cars, so they were NOT traced.

Original designs: no real car makers, no Mattel / Hot Wheels shapes, names, marks or flames. Blender axes: car front = -Y,
+X = left, +Z = up, 1 unit = 1 m, origin on the ground at the centre. glTF export converts to +Y up / front = +Z.
Materials (few draw calls): mat_body (paint, white in the atlas, tinted at runtime), mat_atlas (everything else, colours
picked by UV from one swatch atlas), mat_glass, mat_light_head, mat_light_tail.
"""
import bpy
import bmesh
import math
import os
import struct
import sys
import zlib

from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


OUT_DIR = os.path.abspath(arg("--out", "assets/generated/vehicles"))
PREVIEW_DIR = arg("--preview")
os.makedirs(OUT_DIR, exist_ok=True)

SWATCHES = [
    ("body", "#ffffff"), ("trim", "#2a2d34"), ("tyre", "#17181b"), ("chrome", "#d4dbe2"), ("accent", "#f4efe4"),
    ("dark", "#3a3f4a"), ("glove", "#d9262f"), ("glass", "#79b6d4"), ("head", "#fff3c4"), ("tail", "#e02020"),
    ("stripe", "#1f3a6e"), ("gold", "#e0b54a"), ("skin", "#e8b08a"), ("hair", "#3a2a20"),
    ("steel", "#8d98a3"), ("deep", "#0d0f12"),
]
SW = {name: i for i, (name, _) in enumerate(SWATCHES)}
GRID = 4
ATLAS_PX = 256


def write_png(path, rows):
    h = len(rows)
    w = len(rows[0]) // 3
    raw = b"".join(b"\x00" + bytes(r) for r in rows)

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    open(path, "wb").write(png)


def hexc(h):
    h = h.lstrip("#")
    return [int(h[i:i + 2], 16) for i in (0, 2, 4)]


def make_atlas():
    cell = ATLAS_PX // GRID
    rows = []
    for y in range(ATLAS_PX):
        row = []
        for x in range(ATLAS_PX):
            idx = (y // cell) * GRID + (x // cell)
            row += hexc(SWATCHES[idx][1]) if idx < len(SWATCHES) else [128, 128, 128]
        rows.append(row)
    path = os.path.join(OUT_DIR, "vehicle_atlas.png")
    write_png(path, rows)
    return path


class Car:
    """One vehicle: shared atlas and materials, parts (objects) parented to Empties named per the vehicle spec."""

    def __init__(self, vid):
        self.vid = vid
        atlas_path = make_atlas()
        self.image = bpy.data.images.load(atlas_path)
        self.image.name = "vehicle_atlas"
        self.mats = {}
        for name in ("mat_body", "mat_atlas", "mat_glass", "mat_light_head", "mat_light_tail"):
            m = bpy.data.materials.new(name)
            m.use_nodes = True
            nt = m.node_tree
            bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = self.image
            tex.interpolation = "Closest"
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
            bsdf.inputs["Roughness"].default_value = 0.25 if name in ("mat_body", "mat_glass") else 0.6
            bsdf.inputs["Metallic"].default_value = 0.0
            if name == "mat_glass":
                bsdf.inputs["Alpha"].default_value = 0.42  # translucent so the driver silhouette shows
                for prop, val in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
                    try:
                        setattr(m, prop, val)
                    except (TypeError, AttributeError):
                        pass
            if name == "mat_light_head":
                bsdf.inputs["Emission Color"].default_value = (1.0, 0.95, 0.75, 1.0)
                bsdf.inputs["Emission Strength"].default_value = 0.4
            if name == "mat_light_tail":
                bsdf.inputs["Emission Color"].default_value = (1.0, 0.1, 0.05, 1.0)
                bsdf.inputs["Emission Strength"].default_value = 0.4
            self.mats[name] = m
        self.root = self.empty("vehicle", None)

    def empty(self, name, parent, loc=(0, 0, 0)):
        e = bpy.data.objects.new(name, None)
        e.empty_display_type = "ARROWS"
        e.empty_display_size = 0.3
        bpy.context.collection.objects.link(e)
        e.parent = parent
        e.location = loc
        return e

    def part(self, name, parent, loc=(0, 0, 0)):
        return Part(self, name, parent, loc)


def uv_of(index):
    cell = 1.0 / GRID
    return ((index % GRID + 0.5) * cell, 1.0 - (index // GRID + 0.5) * cell)


class Part:
    """A mesh object under construction (one bmesh)."""

    def __init__(self, car, name, parent, loc):
        self.car = car
        self.name = name
        self.parent = parent
        self.loc = loc
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.group = {}  # material name -> index in the object's material slots
        self.slots = []

    def _slot(self, mat):
        if mat not in self.group:
            self.group[mat] = len(self.slots)
            self.slots.append(mat)
        return self.group[mat]

    def tag(self, faces, mat, swatch):
        mi = self._slot(mat)
        uv = uv_of(SW[swatch])
        for f in faces:
            f.material_index = mi
            for lp in f.loops:
                lp[self.uv].uv = uv

    def box(self, mat, swatch, center, size, bevel=0.0, rot=0.0, tilt=0.0):
        """Box; `tilt` turns it about X (positive: the top leans forward, toward -Y), `rot` about Z."""
        res = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = res["verts"]
        m = Matrix.Rotation(rot, 3, "Z") @ Matrix.Rotation(tilt, 3, "X")
        for v in verts:
            v.co = m @ Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2])) + Vector(center)
        faces = {f for v in verts for f in v.link_faces}
        if bevel > 0:
            edges = list({e for f in faces for e in f.edges})
            r = bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, segments=2, affect="EDGES")
            faces = {f for f in faces if f.is_valid} | set(r.get("faces", []))
        self.tag(faces, mat, swatch)

    def cyl_x(self, mat, swatch, center, r, width, segs=18):
        """Cylinder with its axis along X (wheels, tyres, rims)."""
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r, radius2=r, depth=width)
        verts = res["verts"]
        bmesh.ops.rotate(self.bm, verts=verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, "Y"))
        bmesh.ops.translate(self.bm, verts=verts, vec=Vector(center))
        self.tag({f for v in verts for f in v.link_faces}, mat, swatch)

    def cyl_y(self, mat, swatch, center, r_back, length, segs=14, r_front=None, squash=1.0):
        """Cylinder or cone with its axis along Y (lamps, nozzles, pipes); r_front is the radius at the -Y end."""
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r_back, radius2=r_back if r_front is None else r_front, depth=length)
        verts = res["verts"]
        bmesh.ops.rotate(self.bm, verts=verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, "X"))
        for v in verts:
            v.co = Vector((v.co.x, v.co.y, v.co.z * squash)) + Vector(center)
        self.tag({f for v in verts for f in v.link_faces}, mat, swatch)

    def cyl_z(self, mat, swatch, center, r, height, segs=12, r2=None):
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=height)
        verts = res["verts"]
        bmesh.ops.translate(self.bm, verts=verts, vec=Vector((center[0], center[1], center[2] + height / 2)))
        self.tag({f for v in verts for f in v.link_faces}, mat, swatch)

    def sphere(self, mat, swatch, center, radius, scale=(1, 1, 1), segs=12, rings=8):
        res = bmesh.ops.create_uvsphere(self.bm, u_segments=segs, v_segments=rings, radius=radius)
        verts = res["verts"]
        for v in verts:
            v.co = Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2])) + Vector(center)
        self.tag({f for v in verts for f in v.link_faces}, mat, swatch)

    def torus(self, mat, swatch, center, R, r, axis="Y", segs=16, rings=6, tilt=0.0):
        """Ring of tube radius r around an axis (steering wheels, rims). axis: 'X', 'Y' or 'Z'."""
        grid = []
        for i in range(segs):
            th = 2 * math.pi * i / segs
            row = []
            for j in range(rings):
                ph = 2 * math.pi * j / rings
                rr = R + r * math.cos(ph)
                row.append(Vector((rr * math.cos(th), rr * math.sin(th), r * math.sin(ph))))
            grid.append(row)
        m = Matrix.Identity(3)
        if axis == "Y":
            m = Matrix.Rotation(-math.pi / 2, 3, "X")
        elif axis == "X":
            m = Matrix.Rotation(math.pi / 2, 3, "Y")
        m = Matrix.Rotation(tilt, 3, "X") @ m
        verts = [[self.bm.verts.new(m @ q + Vector(center)) for q in row] for row in grid]
        faces = []
        for i in range(segs):
            for j in range(rings):
                faces.append(self.bm.faces.new((verts[i][j], verts[(i + 1) % segs][j], verts[(i + 1) % segs][(j + 1) % rings], verts[i][(j + 1) % rings])))
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        self.tag(faces, mat, swatch)

    def loft(self, mat, swatch, sections, k=2):
        """Lofts rounded-rectangle cross-sections along Y (front -Y to back +Y). Each section: dict(y, w, zb, zt, r, x=0).
        k = points added per rounded corner (more = rounder)."""
        rings = []
        for s in sections:
            w, zb, zt, r, x, y = s["w"], s["zb"], s["zt"], s["r"], s.get("x", 0.0), s["y"]
            r = max(0.004, min(r, w * 0.95, (zt - zb) * 0.5))
            pts = []
            for cx, cz, a0 in ((w - r, zb + r, -90), (w - r, zt - r, 0), (-w + r, zt - r, 90), (-w + r, zb + r, 180)):
                for i in range(k + 1):
                    a = math.radians(a0 + 90.0 * i / k)
                    pts.append((cx + r * math.cos(a), cz + r * math.sin(a)))
            rings.append([self.bm.verts.new((x + px, y, pz)) for px, pz in pts])
        faces = []
        n = len(rings[0])
        for a, b in zip(rings, rings[1:]):
            for i in range(n):
                faces.append(self.bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i])))
        faces.append(self.bm.faces.new(list(reversed(rings[0]))))
        faces.append(self.bm.faces.new(rings[-1]))
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        self.tag(faces, mat, swatch)

    def finish(self, smooth_angle=42.0):
        """Smooth shading with creases wherever neighbouring faces turn more than `smooth_angle` degrees."""
        thr = math.radians(smooth_angle)
        for f in self.bm.faces:
            f.smooth = True
        for e in self.bm.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thr:
                e.smooth = False
        me = bpy.data.meshes.new(f"{self.name}_mesh")
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.slots:
            me.materials.append(self.car.mats[m])
        obj = bpy.data.objects.new(self.name, me)
        bpy.context.collection.objects.link(obj)
        obj.parent = self.parent
        obj.location = self.loc
        return obj


def add_wheels(car, body_root, front_x, front_y, front_r, rear_x, rear_y, rear_r, width=0.34, rear_width=None, hub="chrome"):
    """Four wheels: steer pivots + front wheels (L, R) and rear wheels; each wheel is ONE mesh (tyre, rim, spokes, hub)."""
    rear_width = rear_width or width
    for side, tag in ((1, "L"), (-1, "R")):
        pivot = car.empty(f"steer_pivot_{tag}", car.root, (side * front_x, front_y, front_r))
        wheel = car.empty(f"wheel_front_{tag}", pivot)
        p = car.part(f"wheel_front_{tag}_mesh", wheel)
        wheel_geo(p, front_r, width, side, hub)
        p.finish()
        rear = car.empty(f"wheel_rear_{tag}", car.root, (side * rear_x, rear_y, rear_r))
        p2 = car.part(f"wheel_rear_{tag}_mesh", rear)
        wheel_geo(p2, rear_r, rear_width, side, hub)
        p2.finish()


def wheel_geo(p, r, width, side, hub):
    p.cyl_x("mat_atlas", "tyre", (0, 0, 0), r, width, 20)
    p.cyl_x("mat_atlas", hub, (side * width * 0.5, 0, 0), r * 0.64, 0.05, 16)  # rim face on the outside
    p.cyl_x("mat_atlas", "steel", (side * width * 0.53, 0, 0), r * 0.5, 0.04, 16)  # recessed dish
    for k in range(5):  # five spokes
        a = 2 * math.pi * k / 5
        p.box("mat_atlas", hub, (side * width * 0.56, math.cos(a) * r * 0.3, math.sin(a) * r * 0.3), (0.03, r * 0.1, r * 0.46), rot=0.0, tilt=a)
    p.cyl_x("mat_atlas", "accent", (side * width * 0.58, 0, 0), r * 0.18, 0.04, 10)  # hub cap


def markers(car, length_front, length_back, width, hood_z, cab_z):
    car.empty("fx_exhaust_L", car.root, (0.28, length_back, 0.34))
    car.empty("fx_exhaust_R", car.root, (-0.28, length_back, 0.34))
    car.empty("fx_smoke_L", car.root, (width * 0.5, length_back - 0.6, 0.05))
    car.empty("fx_smoke_R", car.root, (-width * 0.5, length_back - 0.6, 0.05))
    car.empty("light_head", car.root, (0, length_front + 0.05, hood_z))
    car.empty("cam_hood", car.root, (0, length_front * 0.35, cab_z))


def gloves(car, width, y, z):
    """Boxing gloves hidden inside the body; the game slides them out sideways for a punch."""
    for side, tag in ((1, "L"), (-1, "R")):
        g = car.empty(f"glove_{tag}", car.root, (side * (width * 0.5 - 0.25), y, z))
        g.scale = (0.01, 0.01, 0.01)  # hidden until the game scales it up for a punch
        p = car.part(f"glove_{tag}_mesh", g)
        p.box("mat_atlas", "glove", (0, 0, 0), (0.3, 0.3, 0.3), bevel=0.07)
        p.box("mat_atlas", "accent", (0, 0, 0), (0.24, 0.12, 0.2), bevel=0.02)
        p.finish()


def interp(stations, y, key):
    """Linear interpolation of a station value at y (stations are sorted front to back)."""
    if y <= stations[0]["y"]:
        return stations[0][key]
    for a, b in zip(stations, stations[1:]):
        if y <= b["y"]:
            t = (y - a["y"]) / (b["y"] - a["y"])
            return a[key] + (b[key] - a[key]) * t
    return stations[-1][key]


def wells(p, stations, wheels):
    """Dark wheel wells on the body flanks: a disc a little bigger than the tyre, on the body surface at each wheel."""
    for (y, r) in wheels:
        hw = interp(stations, y, "w")
        for side in (1, -1):
            p.cyl_x("mat_atlas", "deep", (side * (hw - 0.012), y, r), r * 1.12, 0.04, 20)


def head_lamps(p, w, y, z, lw, lh, rim="chrome"):
    """A pair of rounded-rectangle headlamps with chrome rims, at +-w."""
    for side in (1, -1):
        p.box("mat_atlas", rim, (side * w, y, z), (lw + 0.06, 0.07, lh + 0.06), bevel=0.03)
        p.box("mat_light_head", "head", (side * w, y - 0.03, z), (lw, 0.05, lh), bevel=0.02)


def tail_lamps(p, w, y, z, lw, lh):
    for side in (1, -1):
        p.box("mat_atlas", "deep", (side * w, y, z), (lw + 0.05, 0.06, lh + 0.05), bevel=0.02)
        p.box("mat_light_tail", "tail", (side * w, y + 0.03, z), (lw, 0.05, lh), bevel=0.02)


def mirrors(p, x, y, z):
    for side in (1, -1):
        p.box("mat_atlas", "dark", (side * (x - 0.07), y, z - 0.04), (0.16, 0.04, 0.04))
        p.box("mat_body", "body", (side * (x + 0.04), y, z), (0.08, 0.12, 0.1), bevel=0.03)


def seams(p, hw, ys, z0, z1):
    """Door seams: thin dark strips on both flanks."""
    for side in (1, -1):
        for y in ys:
            p.box("mat_atlas", "deep", (side * (hw + 0.004), y, (z0 + z1) / 2), (0.012, 0.018, z1 - z0))
        p.box("mat_atlas", "chrome", (side * (hw + 0.012), ys[0] + 0.12, z1 - 0.12), (0.02, 0.12, 0.03), bevel=0.008)  # handle


def driver(p, x, y, z0, style="hair", scale=1.0):
    """A cartoon driver silhouette seen through the translucent glass: dark jacket, round head, hair or a helmet, steering wheel."""
    s = scale
    p.box("mat_atlas", "trim", (x, y + 0.03 * s, z0 + 0.13 * s), (0.34 * s, 0.2 * s, 0.26 * s), bevel=0.05 * s)
    p.sphere("mat_atlas", "skin", (x, y, z0 + 0.35 * s), 0.115 * s, segs=10, rings=6)
    if style == "helmet":
        p.sphere("mat_body", "body", (x, y + 0.01 * s, z0 + 0.39 * s), 0.13 * s, scale=(1.0, 1.05, 0.82), segs=10, rings=6)
        p.box("mat_atlas", "deep", (x, y - 0.11 * s, z0 + 0.365 * s), (0.2 * s, 0.03 * s, 0.045 * s), bevel=0.01)
    elif style == "shades":
        p.sphere("mat_atlas", "hair", (x, y + 0.012 * s, z0 + 0.39 * s), 0.12 * s, scale=(1.0, 1.0, 0.7), segs=10, rings=6)
        p.box("mat_atlas", "deep", (x, y - 0.105 * s, z0 + 0.36 * s), (0.22 * s, 0.03 * s, 0.05 * s), bevel=0.01)
    else:
        p.sphere("mat_atlas", "hair", (x, y + 0.012 * s, z0 + 0.39 * s), 0.12 * s, scale=(1.0, 1.0, 0.7), segs=10, rings=6)
    p.torus("mat_atlas", "dark", (x, y - 0.26 * s, z0 + 0.12 * s), 0.1 * s, 0.014 * s, axis="Y", segs=12, rings=4, tilt=-0.35)


# ------------------------------------------------------------------------------------------------ designs
def montmartre_mini():
    """A chunky rounded bubble hatchback: stubby friendly nose with a dark 'smile' intake, big glass cabin, navy roof stripe."""
    car = Car("montmartre_mini")
    L = 1.55
    body_root = car.empty("body", car.root)
    p = car.part("body_mesh", body_root)
    low = [
        dict(y=-L, w=0.54, zb=0.26, zt=0.52, r=0.2), dict(y=-1.44, w=0.7, zb=0.22, zt=0.62, r=0.22),
        dict(y=-1.15, w=0.84, zb=0.21, zt=0.74, r=0.24), dict(y=-0.6, w=0.89, zb=0.2, zt=0.8, r=0.26),
        dict(y=0.2, w=0.9, zb=0.2, zt=0.82, r=0.26), dict(y=0.9, w=0.89, zb=0.2, zt=0.82, r=0.26),
        dict(y=1.3, w=0.84, zb=0.21, zt=0.78, r=0.24), dict(y=1.46, w=0.72, zb=0.24, zt=0.7, r=0.22),
        dict(y=L, w=0.6, zb=0.28, zt=0.6, r=0.2),
    ]
    p.loft("mat_body", "body", low)
    p.loft("mat_glass", "glass", [
        dict(y=-0.72, w=0.62, zb=0.78, zt=0.9, r=0.05), dict(y=-0.5, w=0.76, zb=0.78, zt=1.1, r=0.14),
        dict(y=-0.22, w=0.8, zb=0.78, zt=1.24, r=0.18), dict(y=0.72, w=0.8, zb=0.78, zt=1.24, r=0.18),
        dict(y=1.0, w=0.76, zb=0.78, zt=1.16, r=0.16), dict(y=1.2, w=0.66, zb=0.78, zt=0.94, r=0.05)])
    p.loft("mat_body", "body", [dict(y=-0.4, w=0.74, zb=1.215, zt=1.3, r=0.04), dict(y=0.3, w=0.78, zb=1.215, zt=1.31, r=0.04), dict(y=0.92, w=0.74, zb=1.2, zt=1.28, r=0.04)])
    p.box("mat_atlas", "stripe", (0, 0.28, 1.315), (0.3, 1.2, 0.02))
    for side in (1, -1):  # pillars
        p.box("mat_body", "body", (side * 0.78, -0.34, 1.0), (0.06, 0.08, 0.5), tilt=-0.5)
        p.box("mat_body", "body", (side * 0.8, 0.34, 1.0), (0.06, 0.07, 0.46))
        p.box("mat_body", "body", (side * 0.74, 1.0, 1.0), (0.06, 0.08, 0.46), tilt=0.45)
    # friendly nose: two rounded lamps, a dark smile intake, a chrome bumper
    head_lamps(p, 0.4, -1.52, 0.52, 0.22, 0.17)
    p.box("mat_atlas", "deep", (0, -1.56, 0.4), (0.46, 0.05, 0.08), bevel=0.03)
    p.box("mat_atlas", "chrome", (0, -L - 0.03, 0.3), (0.82, 0.08, 0.09), bevel=0.035)
    p.box("mat_atlas", "chrome", (0, L + 0.03, 0.32), (0.84, 0.08, 0.09), bevel=0.035)
    tail_lamps(p, 0.5, L + 0.01, 0.56, 0.13, 0.26)
    p.box("mat_atlas", "accent", (0, L + 0.025, 0.44), (0.3, 0.02, 0.1))  # blank plate
    mirrors(p, 0.82, -0.5, 0.86)
    seams(p, 0.895, (-0.08, 0.72), 0.34, 0.76)
    wells(p, low, ((-0.98, 0.36), (0.98, 0.38)))
    p.box("mat_atlas", "dark", (0, 0.0, 0.17), (1.6, 2.9, 0.06))  # underbody
    driver(p, 0.3, 0.12, 0.82, style="hair")
    p.finish()
    add_wheels(car, body_root, 0.82, -0.98, 0.36, 0.84, 0.98, 0.38, width=0.32)
    markers(car, -L, L, 1.7, 0.52, 1.0)
    gloves(car, 1.76, -0.2, 0.62)
    return car


def paname_rocket():
    """A needle-nosed racer: long low nose with a chrome tip, side pods, bubble canopy, big fin and wing, twin nozzles."""
    car = Car("paname_rocket")
    body_root = car.empty("body", car.root)
    p = car.part("body_mesh", body_root)
    fus = [
        dict(y=-1.95, w=0.08, zb=0.3, zt=0.4, r=0.04), dict(y=-1.82, w=0.16, zb=0.29, zt=0.44, r=0.07),
        dict(y=-1.4, w=0.34, zb=0.26, zt=0.52, r=0.12), dict(y=-0.8, w=0.52, zb=0.23, zt=0.62, r=0.16),
        dict(y=-0.2, w=0.64, zb=0.22, zt=0.7, r=0.18), dict(y=0.5, w=0.7, zb=0.22, zt=0.73, r=0.2),
        dict(y=1.1, w=0.7, zb=0.22, zt=0.74, r=0.2), dict(y=1.6, w=0.58, zb=0.24, zt=0.66, r=0.18),
        dict(y=1.78, w=0.44, zb=0.27, zt=0.6, r=0.16),
    ]
    p.loft("mat_body", "body", fus)
    for side in (1, -1):  # side pods
        p.loft("mat_body", "body", [
            dict(y=-0.55, w=0.2, zb=0.26, zt=0.5, r=0.1, x=side * 0.62), dict(y=-0.1, w=0.28, zb=0.24, zt=0.62, r=0.14, x=side * 0.68),
            dict(y=0.6, w=0.28, zb=0.24, zt=0.64, r=0.14, x=side * 0.68), dict(y=0.95, w=0.2, zb=0.26, zt=0.52, r=0.1, x=side * 0.64)])
        p.cyl_y("mat_atlas", "deep", (side * 0.68, -0.52, 0.4), 0.11, 0.05, segs=12)  # pod intake
        p.cyl_x("mat_atlas", "accent", (side * 0.965, 0.3, 0.45), 0.15, 0.02, 18)      # blank roundel
        p.cyl_x("mat_atlas", "stripe", (side * 0.97, 0.3, 0.45), 0.09, 0.02, 14)
    p.sphere("mat_glass", "glass", (0, 0.35, 0.74), 0.5, scale=(0.8, 1.5, 0.8), segs=16, rings=8)  # bubble canopy
    p.loft("mat_body", "body", [  # raked tail fin
        dict(y=1.1, w=0.035, zb=0.66, zt=0.78, r=0.02), dict(y=1.3, w=0.035, zb=0.66, zt=1.0, r=0.02),
        dict(y=1.5, w=0.035, zb=0.66, zt=1.22, r=0.02), dict(y=1.62, w=0.035, zb=0.66, zt=1.34, r=0.02), dict(y=1.65, w=0.03, zb=0.66, zt=1.34, r=0.02)])
    p.box("mat_atlas", "stripe", (0, 1.4, 1.0), (0.08, 0.3, 0.12))
    p.box("mat_body", "body", (0, 1.84, 0.74), (1.5, 0.34, 0.06), bevel=0.02)          # rear wing
    p.box("mat_atlas", "stripe", (0, 1.84, 0.775), (1.5, 0.12, 0.012))
    for side in (1, -1):
        p.box("mat_body", "body", (side * 0.76, 1.84, 0.8), (0.05, 0.4, 0.28), bevel=0.012)  # end plates
        p.box("mat_atlas", "dark", (side * 0.22, 1.78, 0.6), (0.05, 0.05, 0.26))             # wing struts
        p.cyl_y("mat_atlas", "chrome", (side * 0.22, 1.9, 0.42), 0.1, 0.24, segs=12, r_front=0.07)  # nozzles
        p.cyl_y("mat_atlas", "deep", (side * 0.22, 2.0, 0.42), 0.06, 0.03, segs=10)
    p.box("mat_body", "body", (0, -1.72, 0.27), (1.5, 0.3, 0.04), bevel=0.012)  # front wing
    p.box("mat_atlas", "stripe", (0, -1.72, 0.295), (1.5, 0.1, 0.012))
    for side in (1, -1):
        p.box("mat_body", "body", (side * 0.75, -1.72, 0.34), (0.04, 0.34, 0.14), bevel=0.01)
        for dy in (-0.14, 0.14):  # wishbones to the wheels
            p.box("mat_atlas", "steel", (side * 0.8, -1.2 + dy, 0.4), (0.34, 0.035, 0.035))
            p.box("mat_atlas", "steel", (side * 0.8, 1.1 + dy, 0.45), (0.34, 0.035, 0.035))
    p.box("mat_atlas", "stripe", (0, -0.55, 0.725), (0.2, 2.2, 0.014))
    p.sphere("mat_atlas", "chrome", (0, -1.97, 0.35), 0.06, segs=10, rings=6)  # nose tip
    head_lamps(p, 0.14, -1.5, 0.48, 0.12, 0.09)
    tail_lamps(p, 0.4, 1.76, 0.58, 0.12, 0.1)
    p.box("mat_atlas", "dark", (0, 0.0, 0.2), (1.4, 3.4, 0.05))
    driver(p, 0.0, 0.3, 0.7, style="helmet", scale=0.95)
    p.finish()
    add_wheels(car, body_root, 0.98, -1.2, 0.34, 0.98, 1.1, 0.42, width=0.34, rear_width=0.5)
    markers(car, -1.95, 1.8, 2.0, 0.42, 0.9)
    gloves(car, 2.0, -0.1, 0.46)
    return car


def metro_muscle():
    """A wide muscle coupé: long hood with a power bulge, a tunnel-arch grille, a fat rear, side pipes, a spoiler."""
    car = Car("metro_muscle")
    body_root = car.empty("body", car.root)
    p = car.part("body_mesh", body_root)
    low = [
        dict(y=-1.8, w=0.72, zb=0.25, zt=0.54, r=0.16), dict(y=-1.68, w=0.84, zb=0.23, zt=0.6, r=0.18),
        dict(y=-1.35, w=0.94, zb=0.22, zt=0.68, r=0.2), dict(y=-0.9, w=0.98, zb=0.22, zt=0.72, r=0.2),
        dict(y=-0.1, w=1.0, zb=0.22, zt=0.78, r=0.2), dict(y=0.7, w=1.03, zb=0.22, zt=0.82, r=0.22),
        dict(y=1.3, w=1.04, zb=0.22, zt=0.82, r=0.22), dict(y=1.7, w=0.98, zb=0.23, zt=0.78, r=0.2),
        dict(y=1.82, w=0.88, zb=0.25, zt=0.72, r=0.18),
    ]
    p.loft("mat_body", "body", low)
    p.loft("mat_body", "body", [dict(y=-1.5, w=0.3, zb=0.66, zt=0.74, r=0.04), dict(y=-0.9, w=0.34, zb=0.7, zt=0.8, r=0.05), dict(y=-0.3, w=0.3, zb=0.74, zt=0.8, r=0.04)])  # power bulge
    p.loft("mat_glass", "glass", [
        dict(y=-0.25, w=0.78, zb=0.78, zt=0.9, r=0.05), dict(y=0.05, w=0.82, zb=0.78, zt=1.08, r=0.16),
        dict(y=0.35, w=0.84, zb=0.78, zt=1.16, r=0.18), dict(y=0.95, w=0.84, zb=0.78, zt=1.14, r=0.18),
        dict(y=1.35, w=0.78, zb=0.78, zt=0.92, r=0.06)])
    p.loft("mat_body", "body", [dict(y=0.05, w=0.8, zb=1.12, zt=1.2, r=0.04), dict(y=0.55, w=0.84, zb=1.14, zt=1.22, r=0.04), dict(y=1.05, w=0.82, zb=1.1, zt=1.18, r=0.04), dict(y=1.3, w=0.76, zb=1.0, zt=1.08, r=0.04)])
    for side in (1, -1):  # twin cream stripes over hood, roof and tail, and the side stripe
        p.box("mat_atlas", "accent", (side * 0.17, -0.95, 0.795), (0.1, 1.4, 0.014), tilt=0.0)
        p.box("mat_atlas", "accent", (side * 0.17, 0.6, 1.225), (0.1, 1.0, 0.014))
        p.box("mat_atlas", "accent", (side * 0.17, 1.62, 0.83), (0.1, 0.45, 0.014))
        p.box("mat_atlas", "chrome", (side * 1.0, 0.5, 0.3), (0.1, 1.6, 0.1), bevel=0.035)   # side pipes
        p.box("mat_atlas", "accent", (side * 1.048, 0.1, 0.55), (0.012, 2.6, 0.06))
        p.cyl_y("mat_atlas", "chrome", (side * 0.5, 1.88, 0.34), 0.07, 0.2, segs=12)         # exhaust tips
        p.cyl_y("mat_atlas", "deep", (side * 0.5, 1.99, 0.34), 0.045, 0.03, segs=10)
        p.box("mat_atlas", "chrome", (side * 0.74, 1.88, 0.86), (0.05, 0.05, 0.2))           # spoiler struts
        p.cyl_y("mat_atlas", "chrome", (side * 0.66, -1.76, 0.44), 0.15, 0.08, segs=16)      # round headlamps
        p.cyl_y("mat_light_head", "head", (side * 0.66, -1.8, 0.44), 0.115, 0.05, segs=16)
    p.box("mat_atlas", "deep", (0, -0.95, 0.83), (0.3, 0.5, 0.05), bevel=0.02)  # hood scoop
    p.box("mat_body", "body", (0, 1.86, 0.97), (1.8, 0.38, 0.07), bevel=0.03)   # spoiler
    p.box("mat_atlas", "accent", (0, 1.86, 1.0), (1.8, 0.1, 0.012))
    # tunnel-arch grille: chrome arch frame, dark opening, two chrome bars
    p.box("mat_atlas", "chrome", (0, -1.81, 0.34), (0.74, 0.05, 0.14), bevel=0.012)
    p.cyl_y("mat_atlas", "chrome", (0, -1.81, 0.38), 0.37, 0.05, segs=24, squash=0.58)
    p.box("mat_atlas", "deep", (0, -1.835, 0.33), (0.62, 0.05, 0.12))
    p.cyl_y("mat_atlas", "deep", (0, -1.835, 0.38), 0.31, 0.05, segs=24, squash=0.52)
    for z in (0.32, 0.4):
        p.box("mat_atlas", "chrome", (0, -1.855, z), (0.6, 0.03, 0.02))
    p.box("mat_atlas", "chrome", (0, -1.82, 0.22), (1.3, 0.08, 0.06), bevel=0.025)  # lower lip
    tail_lamps(p, 0.62, 1.84, 0.6, 0.34, 0.1)
    mirrors(p, 0.9, -0.15, 0.86)
    seams(p, 1.0, (0.0, 1.0), 0.36, 0.78)
    wells(p, low, ((-1.1, 0.38), (1.1, 0.48)))
    p.box("mat_atlas", "dark", (0, 0.0, 0.2), (1.8, 3.5, 0.06))
    driver(p, 0.32, 0.5, 0.8, style="shades")
    p.finish()
    add_wheels(car, body_root, 1.0, -1.1, 0.38, 1.02, 1.1, 0.48, width=0.36, rear_width=0.56)
    markers(car, -1.8, 1.8, 2.1, 0.52, 1.0)
    gloves(car, 2.1, -0.1, 0.6)
    return car


def seine_streak():
    """A sleek streamlined coupé: teardrop canopy, covered rear wheels (spats), a dorsal fin, a gold waist line, one round lamp."""
    car = Car("seine_streak")
    body_root = car.empty("body", car.root)
    p = car.part("body_mesh", body_root)
    low = [
        dict(y=-1.7, w=0.3, zb=0.26, zt=0.46, r=0.12), dict(y=-1.58, w=0.44, zb=0.24, zt=0.5, r=0.14),
        dict(y=-1.2, w=0.66, zb=0.22, zt=0.58, r=0.18), dict(y=-0.6, w=0.8, zb=0.2, zt=0.66, r=0.22),
        dict(y=0.1, w=0.85, zb=0.2, zt=0.7, r=0.24), dict(y=0.8, w=0.82, zb=0.2, zt=0.69, r=0.24),
        dict(y=1.3, w=0.68, zb=0.21, zt=0.62, r=0.22), dict(y=1.6, w=0.48, zb=0.24, zt=0.52, r=0.18),
        dict(y=1.72, w=0.3, zb=0.27, zt=0.46, r=0.13),
    ]
    p.loft("mat_body", "body", low)
    p.sphere("mat_glass", "glass", (0, 0.25, 0.7), 0.62, scale=(0.74, 1.45, 0.66), segs=18, rings=10)
    p.torus("mat_atlas", "chrome", (0, 0.25, 0.7), 0.46, 0.018, axis="Z", segs=24, rings=4)  # canopy ring
    # dorsal fin from the canopy to the tail
    p.loft("mat_body", "body", [dict(y=0.85, w=0.025, zb=0.6, zt=0.8, r=0.02), dict(y=1.15, w=0.03, zb=0.58, zt=0.98, r=0.02), dict(y=1.45, w=0.03, zb=0.5, zt=0.92, r=0.02), dict(y=1.68, w=0.025, zb=0.46, zt=0.6, r=0.02)])
    for side in (1, -1):
        p.loft("mat_body", "body", [  # rear spats: smooth pods that cover the rear wheels
            dict(y=0.4, w=0.13, zb=0.16, zt=0.5, r=0.12, x=side * 0.97), dict(y=0.58, w=0.19, zb=0.1, zt=0.78, r=0.17, x=side * 0.97),
            dict(y=1.05, w=0.2, zb=0.1, zt=0.87, r=0.19, x=side * 0.98), dict(y=1.5, w=0.18, zb=0.12, zt=0.7, r=0.17, x=side * 0.97),
            dict(y=1.78, w=0.1, zb=0.2, zt=0.46, r=0.09, x=side * 0.95)])
        p.box("mat_atlas", "gold", (side * 1.18, 1.0, 0.52), (0.012, 0.9, 0.04))
        p.box("mat_atlas", "gold", (side * 0.835, -0.3, 0.45), (0.04, 2.0, 0.05))          # gold waist line
        p.cyl_y("mat_atlas", "chrome", (side * 0.4, -1.56, 0.4), 0.075, 0.06, segs=14)   # small side lamps
        p.cyl_y("mat_light_head", "head", (side * 0.4, -1.6, 0.4), 0.052, 0.05, segs=14)
        p.cyl_y("mat_atlas", "chrome", (side * 0.3, 1.66, 0.4), 0.09, 0.05, segs=14)     # round tail lamps
        p.cyl_y("mat_light_tail", "tail", (side * 0.3, 1.69, 0.4), 0.065, 0.05, segs=14)
    p.box("mat_atlas", "gold", (0, 0.0, 0.46), (1.66, 0.04, 0.03))
    p.cyl_y("mat_atlas", "chrome", (0, -1.67, 0.36), 0.17, 0.08, segs=20)              # one big central lamp ring
    p.cyl_y("mat_light_head", "head", (0, -1.72, 0.36), 0.125, 0.05, segs=20)
    p.box("mat_atlas", "stripe", (0, -0.78, 0.675), (0.16, 1.1, 0.014))
    p.box("mat_atlas", "chrome", (0, -1.74, 0.22), (0.6, 0.06, 0.05), bevel=0.02)
    wells(p, low, ((-1.0, 0.36),))
    p.box("mat_atlas", "dark", (0, 0.0, 0.18), (1.5, 3.3, 0.05))
    driver(p, 0.0, 0.1, 0.62, style="hair", scale=0.9)
    p.finish()
    add_wheels(car, body_root, 0.86, -1.0, 0.36, 0.88, 1.05, 0.4, width=0.32, rear_width=0.4, hub="gold")
    markers(car, -1.7, 1.7, 1.9, 0.46, 0.92)
    gloves(car, 1.9, -0.1, 0.5)
    return car


BUILDERS = [montmartre_mini, paname_rocket, metro_muscle, seine_streak]


def count_tris(root):
    t = 0
    for o in bpy.data.objects:
        if o.type == "MESH":
            t += sum(len(p.vertices) - 2 for p in o.data.polygons)
    return t


def export_glb(path):
    bpy.ops.object.select_all(action="DESELECT")
    kwargs = dict(
        filepath=path, export_format="GLB", export_yup=True, export_apply=True, export_animations=False, export_cameras=False,
        export_materials="EXPORT", export_image_format="AUTO", export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    try:
        bpy.ops.export_scene.gltf(**kwargs)
    except TypeError as exc:
        print("EXPORT_TYPEERROR", exc)
        kwargs.pop("export_cameras", None)
        bpy.ops.export_scene.gltf(**kwargs)


def render_preview(vid):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x, scene.render.resolution_y = 720, 480
    try:
        scene.view_settings.view_transform = "Standard"
    except TypeError:
        pass
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.62, 0.7, 0.8, 1)
    scene.world = world
    # paint the body for the preview so it does not render white
    colors = {"montmartre_mini": (1.0, 0.8, 0.2, 1), "paname_rocket": (1.0, 0.3, 0.1, 1), "metro_muscle": (0.05, 0.55, 0.3, 1), "seine_streak": (0.16, 0.45, 0.85, 1)}
    for o in bpy.data.objects:
        if o.type == "MESH":
            for slot in o.material_slots:
                if slot.material and slot.material.name == "mat_body":
                    slot.material.diffuse_color = colors[vid]
                    bsdf = next(n for n in slot.material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
                    tex = next(n for n in slot.material.node_tree.nodes if n.type == "TEX_IMAGE")
                    mix = slot.material.node_tree.nodes.new("ShaderNodeMix")
                    mix.data_type = "RGBA"
                    mix.blend_type = "MULTIPLY"
                    mix.inputs[0].default_value = 1.0
                    mix.inputs[7].default_value = colors[vid]
                    slot.material.node_tree.links.new(tex.outputs["Color"], mix.inputs[6])
                    slot.material.node_tree.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    ground = bpy.data.objects.new("ground", bpy.data.meshes.new("g"))
    gm = bmesh.new()
    bmesh.ops.create_grid(gm, x_segments=1, y_segments=1, size=30)
    gm.to_mesh(ground.data)
    gm.free()
    bpy.context.collection.objects.link(ground)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 4.0
    sun.rotation_euler = (math.radians(55), math.radians(5), math.radians(35))
    bpy.context.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = 40
    bpy.context.collection.objects.link(cam)
    scene.camera = cam
    target = Vector((0, 0, 0.6))
    for name, d in {"front34": (1.0, -1.2, 0.5), "side": (1.0, 0.0, 0.25), "rear34": (1.0, 1.2, 0.5), "front": (0.3, -1.0, 0.12)}.items():
        pos = target + Vector(d).normalized() * 7.5
        cam.location = pos
        cam.rotation_euler = (target - pos).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(PREVIEW_DIR, f"{vid}_{name}.png")
        bpy.ops.render.render(write_still=True)


for build in BUILDERS:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    car = build()
    print(f"VEHICLE {car.vid}: {count_tris(car.root)} triangles")
    export_glb(os.path.join(OUT_DIR, f"vehicle_{car.vid}.glb"))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_DIR, f"vehicle_{car.vid}.blend"))
    if PREVIEW_DIR:
        os.makedirs(PREVIEW_DIR, exist_ok=True)
        render_preview(car.vid)
