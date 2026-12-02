"""
Builds the low-poly hero landmarks for Paname Rush in Blender (headless) and exports them per docs/ASSET_SPEC.md §3:
  lm_arc_de_triomphe, lm_moulin_rouge_windmill, lm_sacre_coeur, lm_eiffel_tower, lm_notre_dame, lm_opera_garnier,
  lm_pont_alexandre_iii, lm_bastille_column, lm_obelisque_concorde, lm_louvre_pyramid  (.glb, + a preview render of each)

Run:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/blender/build_landmarks.py -- \
      --out assets/generated/landmarks [--preview <dir>]

Blender axes: +X = width, -Y = front, +Z = up, 1 unit = 1 metre, origin on the ground at the footprint centre.
glTF export converts to +Y up (so depth runs along glTF Z). Each model is a root Empty `lm_<id>` with child meshes and an
invisible `collider` box; one 512 px colour atlas; materials mat_*; no text, logos or signage.
"""
import bpy
import bmesh
import math
import os
import struct
import sys
import zlib

from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


OUT_DIR = os.path.abspath(arg("--out", "assets/generated/landmarks"))
PREVIEW_DIR = arg("--preview")
os.makedirs(OUT_DIR, exist_ok=True)

ATLAS_PX = 512
GRID = 4  # 4x4 swatches of 128 px


def write_png(path, rgb_rows):
    h = len(rgb_rows)
    w = len(rgb_rows[0]) // 3
    raw = b"".join(b"\x00" + bytes(r) for r in rgb_rows)

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    open(path, "wb").write(png)


def hexc(h):
    h = h.lstrip("#")
    return [int(h[i:i + 2], 16) for i in (0, 2, 4)]


class Landmark:
    """One landmark: swatch atlas + materials + a bmesh per part object."""

    def __init__(self, lid, palette):
        self.lid = lid
        self.names = list(palette.keys())
        # atlas: one flat swatch per material
        rows = []
        cell = ATLAS_PX // GRID
        for y in range(ATLAS_PX):
            row = []
            for x in range(ATLAS_PX):
                idx = (y // cell) * GRID + (x // cell)
                row += hexc(palette[self.names[idx]]) if idx < len(self.names) else [128, 128, 128]
            rows.append(row)
        self.png = os.path.join(OUT_DIR, f"lm_{lid}_atlas.png")
        write_png(self.png, rows)
        self.image = bpy.data.images.load(self.png)
        self.image.name = f"lm_{lid}_atlas"
        self.mats = []
        for name in self.names:
            m = bpy.data.materials.new(name)
            try:
                m.use_nodes = True
            except Exception:
                pass
            nt = m.node_tree
            bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = self.image
            tex.interpolation = "Closest"
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
            bsdf.inputs["Roughness"].default_value = 0.85
            bsdf.inputs["Metallic"].default_value = 0.0
            if name == "mat_night_emissive":
                bsdf.inputs["Emission Color"].default_value = (1.0, 0.82, 0.45, 1.0)
                bsdf.inputs["Emission Strength"].default_value = 1.0
            self.mats.append(m)
        self.root = bpy.data.objects.new(f"lm_{lid}", None)
        self.root.empty_display_type = "ARROWS"
        self.root.empty_display_size = 3.0
        bpy.context.collection.objects.link(self.root)
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")

    def uv_of(self, mat_index):
        cell = 1.0 / GRID
        cx = (mat_index % GRID + 0.5) * cell
        cy = 1.0 - (mat_index // GRID + 0.5) * cell  # image rows run top to bottom
        return (cx, cy)

    def _tag(self, faces, mat):
        mi = self.names.index(mat)
        for f in faces:
            f.material_index = mi
            for lp in f.loops:
                lp[self.uv].uv = self.uv_of(mi)

    def box(self, mat, center, size, rot_z=0.0):
        res = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = res["verts"]
        for v in verts:
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        if rot_z:
            bmesh.ops.rotate(self.bm, verts=verts, cent=(0, 0, 0), matrix=Matrix.Rotation(rot_z, 3, "Z"))
        bmesh.ops.translate(self.bm, verts=verts, vec=Vector((center[0], center[1], center[2] + size[2] / 2)))
        self._tag({f for v in verts for f in v.link_faces}, mat)

    def cylinder(self, mat, center, r_bottom, r_top, height, segs=16):
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r_bottom, radius2=r_top, depth=height)
        verts = res["verts"]
        bmesh.ops.translate(self.bm, verts=verts, vec=Vector((center[0], center[1], center[2] + height / 2)))
        self._tag({f for v in verts for f in v.link_faces}, mat)

    def dome(self, mat, center, r, squash=1.0, segs=20, rings=10):
        """Upper half of a (possibly stretched) sphere sitting on `center`."""
        res = bmesh.ops.create_uvsphere(self.bm, u_segments=segs, v_segments=rings * 2, radius=r)
        verts = res["verts"]
        lower = [v for v in verts if v.co.z < -1e-4]
        bmesh.ops.delete(self.bm, geom=lower, context="VERTS")
        keep = [v for v in verts if v.is_valid]
        for v in keep:
            v.co.z *= squash
        bmesh.ops.translate(self.bm, verts=keep, vec=Vector(center))
        faces = {f for v in keep for f in v.link_faces}
        # close the base so the dome is watertight
        boundary = [e for e in {e for v in keep for e in v.link_edges} if len(e.link_faces) == 1]
        if boundary:
            ret = bmesh.ops.edgenet_fill(self.bm, edges=boundary)
            faces |= set(ret.get("faces", []))
        self._tag(faces, mat)

    def prism(self, mat, profile, y0, y1):
        """Extrudes a polygon given as (x, z) points along Y from y0 to y1 (profile counter-clockwise seen from -Y)."""
        front = [self.bm.verts.new((x, y0, z)) for x, z in profile]
        back = [self.bm.verts.new((x, y1, z)) for x, z in profile]
        faces = [self.bm.faces.new(front), self.bm.faces.new(list(reversed(back)))]
        n = len(profile)
        for i in range(n):
            faces.append(self.bm.faces.new((front[i], front[(i + 1) % n], back[(i + 1) % n], back[i])))
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        self._tag(faces, mat)

    def beam(self, mat, p0, p1, w, d=None):
        """A box of cross-section w x d running from point p0 to point p1 (absolute coordinates)."""
        d = w if d is None else d
        a, b = Vector(p0), Vector(p1)
        v = b - a
        length = v.length
        if length < 1e-4:
            return
        res = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = res["verts"]
        for vt in verts:
            vt.co = Vector((vt.co.x * w, vt.co.y * d, vt.co.z * length))
        q = Vector((0, 0, 1)).rotation_difference(v.normalized())
        bmesh.ops.rotate(self.bm, verts=verts, cent=(0, 0, 0), matrix=q.to_matrix())
        bmesh.ops.translate(self.bm, verts=verts, vec=(a + b) / 2)
        self._tag({f for vt in verts for f in vt.link_faces}, mat)

    def frustum(self, mat, center, bottom, top, height):
        """Four-sided tapered block standing on `center`; bottom and top are (width, depth)."""
        cx, cy, cz = center
        bw, bd = bottom
        tw, td = top
        pts = [(-bw / 2, -bd / 2, 0), (bw / 2, -bd / 2, 0), (bw / 2, bd / 2, 0), (-bw / 2, bd / 2, 0),
               (-tw / 2, -td / 2, height), (tw / 2, -td / 2, height), (tw / 2, td / 2, height), (-tw / 2, td / 2, height)]
        vs = [self.bm.verts.new((cx + x, cy + y, cz + z)) for x, y, z in pts]
        idx = ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7))
        self._tag([self.bm.faces.new([vs[i] for i in f]) for f in idx], mat)

    def pyramid(self, mat, center, base, height):
        cx, cy, cz = center
        bw, bd = base
        vs = [self.bm.verts.new((cx + x, cy + y, cz + z)) for x, y, z in
              [(-bw / 2, -bd / 2, 0), (bw / 2, -bd / 2, 0), (bw / 2, bd / 2, 0), (-bw / 2, bd / 2, 0), (0, 0, height)]]
        idx = ((0, 3, 2, 1), (0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4))
        self._tag([self.bm.faces.new([vs[i] for i in f]) for f in idx], mat)

    def cylinder_y(self, mat, center, r, depth, segs=20):
        """A disc/cylinder whose axis runs along Y (rose windows, clock faces)."""
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r, radius2=r, depth=depth)
        verts = res["verts"]
        bmesh.ops.rotate(self.bm, verts=verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, "X"))
        bmesh.ops.translate(self.bm, verts=verts, vec=Vector(center))
        self._tag({f for v in verts for f in v.link_faces}, mat)

    def arch(self, mat, cx, y, z0, width, height, thick=0.5):
        """A pointed (equilateral) arch recess/relief of the given width and total height on a face looking towards -Y."""
        w = width
        r = w / 2
        spring = height - 0.866 * w
        pts = [(cx - r, z0), (cx + r, z0), (cx + r, z0 + spring)]
        n = 5
        for i in range(1, n):
            t = math.radians(60.0 * i / n)
            pts.append((cx - r + w * math.cos(t), z0 + spring + w * math.sin(t)))
        pts.append((cx, z0 + height))
        for i in range(n - 1, 0, -1):
            t = math.radians(60.0 * i / n)
            pts.append((cx + r - w * math.cos(t), z0 + spring + w * math.sin(t)))
        pts.append((cx - r, z0 + spring))
        self.prism(mat, pts, y - thick / 2, y + thick / 2)

    def finish(self, collider_size):
        bmesh.ops.recalc_face_normals(self.bm, faces=list(self.bm.faces))
        for f in self.bm.faces:
            f.smooth = False
        me = bpy.data.meshes.new(f"lm_{self.lid}_mesh")
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.mats:
            me.materials.append(m)
        body = bpy.data.objects.new("body", me)
        bpy.context.collection.objects.link(body)
        body.parent = self.root
        # invisible collision helper: footprint box
        cm = bpy.data.meshes.new(f"lm_{self.lid}_collider")
        cb = bmesh.new()
        res = bmesh.ops.create_cube(cb, size=1.0)
        for v in res["verts"]:
            v.co = Vector((v.co.x * collider_size[0], v.co.y * collider_size[1], v.co.z * collider_size[2] + collider_size[2] / 2))
        cb.to_mesh(cm)
        cb.free()
        col = bpy.data.objects.new("collider", cm)
        bpy.context.collection.objects.link(col)
        col.parent = self.root
        col.hide_render = True
        col.display_type = "WIRE"
        return self.root


def count_tris(root):
    t = 0
    for o in bpy.data.objects:
        if o.type == "MESH" and o.name != "collider":
            t += sum(len(p.vertices) - 2 for p in o.data.polygons)
    return t


# --------------------------------------------------------------------------------------
# Arc de Triomphe: 45 (x) x 22 (y) x 50 (z) metres, passage along Y
# --------------------------------------------------------------------------------------
def arc_de_triomphe():
    lm = Landmark("arc_de_triomphe", {
        "mat_stone": "#dcd0b4", "mat_stone_dark": "#bfb293", "mat_stone_light": "#ece3cc", "mat_shadow": "#6f6a5c",
    })
    W, D, H = 45.0, 22.0, 50.0
    half_w = W / 2
    open_w, open_spring, open_top = 14.6, 22.1, 29.4  # opening width, height where the round top starts, apex
    r = open_w / 2
    block_h = 39.0
    profile = [(-half_w, 0.0), (-r, 0.0), (-r, open_spring)]
    steps = 14
    for i in range(1, steps):
        a = math.pi * i / steps
        profile.append((-r * math.cos(a), open_spring + (open_top - open_spring) * math.sin(a) * (r / (open_top - open_spring)) * 0 + r * math.sin(a)))
    profile += [(r, open_spring), (r, 0.0), (half_w, 0.0), (half_w, block_h), (-half_w, block_h)]
    lm.prism("mat_stone", profile, -D / 2, D / 2)
    # attic with a cornice band under it and a parapet on top
    lm.box("mat_stone_light", (0, 0, block_h - 1.2), (W + 1.4, D + 1.4, 1.2))
    lm.box("mat_stone", (0, 0, block_h), (W - 1.0, D - 1.0, H - block_h - 1.0))
    lm.box("mat_stone_light", (0, 0, H - 1.0), (W + 0.8, D + 0.8, 1.0))
    # recessed panels (relief groups) on the faces of the piers, both fronts
    for sy in (-1, 1):
        for sx in (-1, 1):
            lm.box("mat_stone_dark", (sx * (r + (half_w - r) / 2), sy * (D / 2 + 0.25), 17.0), ((half_w - r) * 0.7, 0.6, 20.0))
            lm.box("mat_stone_light", (sx * (r + (half_w - r) / 2), sy * (D / 2 + 0.35), 29.5), ((half_w - r) * 0.8, 0.5, 3.0))
    # frieze of shields along the attic
    for sy in (-1, 1):
        for i in range(8):
            lm.box("mat_stone_dark", (-half_w + 3.0 + i * 5.6, sy * (D / 2 - 0.3), 41.0), (2.2, 0.5, 4.5))
    # dark soffit inside the passage
    lm.box("mat_shadow", (0, 0, 0.0), (r * 1.6, D * 0.9, 0.2))
    return lm.finish((W, D, 4.0))


# --------------------------------------------------------------------------------------
# Moulin Rouge windmill: 16 x 16 x 14 metres (generic red windmill on a building, no lettering)
# --------------------------------------------------------------------------------------
def moulin_rouge_windmill():
    lm = Landmark("moulin_rouge_windmill", {
        "mat_red": "#c8322a", "mat_red_dark": "#8e211c", "mat_cream": "#e8dcc0", "mat_gold": "#e0b84a",
        "mat_night_emissive": "#ffd27a", "mat_glass": "#2d3846",
    })
    lm.box("mat_red_dark", (0, 0, 0), (13.0, 13.0, 5.0))
    lm.box("mat_cream", (0, 0, 5.0), (13.6, 13.6, 0.6))
    # lit windows on the front (night emissive) and dark panes elsewhere
    for i in range(4):
        lm.box("mat_night_emissive", (-4.5 + i * 3.0, -6.55, 1.8), (1.6, 0.2, 2.4))
    lm.cylinder("mat_red", (0, 0, 5.6), 3.2, 2.0, 5.4, segs=8)  # tower
    lm.cylinder("mat_red_dark", (0, 0, 11.0), 2.5, 0.0, 2.4, segs=8)  # roof cone
    hub_z = 10.2
    lm.box("mat_gold", (0, -2.7, hub_z - 0.5), (1.1, 1.0, 1.0))  # hub block in front of the tower top
    # sails: four lattice arms around the hub, in the plane y = -3.3 (x-z), each a spar plus a cloth panel
    L = 4.4
    for k in range(4):
        a = k * math.pi / 2 + math.radians(18)
        dx, dz = math.sin(a), math.cos(a)  # direction of the arm in the x-z plane
        res = bmesh.ops.create_cube(lm.bm, size=1.0)
        for v in res["verts"]:
            v.co = Vector((v.co.x * 0.26, v.co.y * 0.22, v.co.z * L))
        bmesh.ops.rotate(lm.bm, verts=res["verts"], cent=(0, 0, 0), matrix=Matrix.Rotation(a, 3, "Y"))
        bmesh.ops.translate(lm.bm, verts=res["verts"], vec=Vector((dx * L / 2, -3.3, hub_z + dz * L / 2)))
        lm._tag({f for v in res["verts"] for f in v.link_faces}, "mat_red")
        res = bmesh.ops.create_cube(lm.bm, size=1.0)
        for v in res["verts"]:
            v.co = Vector((v.co.x * 1.0, v.co.y * 0.1, v.co.z * L * 0.75))
        bmesh.ops.rotate(lm.bm, verts=res["verts"], cent=(0, 0, 0), matrix=Matrix.Rotation(a, 3, "Y"))
        off = 0.65  # cloth sits beside the spar, perpendicular to the arm
        bmesh.ops.translate(lm.bm, verts=res["verts"], vec=Vector((dx * L * 0.55 + math.cos(a) * off, -3.35, hub_z + dz * L * 0.55 - math.sin(a) * off)))
        lm._tag({f for v in res["verts"] for f in v.link_faces}, "mat_cream")
    return lm.finish((13.0, 13.0, 3.0))


# --------------------------------------------------------------------------------------
# Sacré-Cœur: 40 (x) x 100 (y) x 85 (z) metres
# --------------------------------------------------------------------------------------
def sacre_coeur():
    lm = Landmark("sacre_coeur", {
        "mat_white": "#f1efe8", "mat_white_shade": "#d9d5c8", "mat_stone_dark": "#a8a699", "mat_shadow": "#6d6e72",
    })
    # nave mass and front portico
    lm.box("mat_white", (0, 5, 0), (32, 62, 20))
    lm.box("mat_white_shade", (0, 5, 20), (33, 63, 1.0))  # cornice
    lm.box("mat_white", (0, -38, 0), (26, 12, 17))  # portico block (front, towards -Y)
    for i in range(3):  # three recessed arches on the portico face
        lm.box("mat_shadow", (-7 + i * 7, -44.2, 2.0), (4.6, 0.6, 9.0))
        lm.dome("mat_shadow", (-7 + i * 7, -44.2, 11.0), 2.3, 1.0, segs=10, rings=4)
    lm.box("mat_white_shade", (0, -38, 17), (27, 13, 0.8))
    # central crossing: drum, ovoid dome, lantern and finial
    lm.cylinder("mat_white", (0, 0, 20), 10.0, 10.0, 16.0, segs=24)
    for k in range(16):  # ribs around the drum
        a = k * 2 * math.pi / 16
        lm.box("mat_white_shade", (10.4 * math.cos(a), 10.4 * math.sin(a), 21.0), (0.9, 0.9, 13.5), rot_z=a)
    lm.dome("mat_white", (0, 0, 36), 10.0, squash=2.9, segs=24, rings=12)
    lm.cylinder("mat_white_shade", (0, 0, 65), 2.6, 2.6, 12.0, segs=12)
    lm.dome("mat_white", (0, 0, 77), 2.9, squash=1.6, segs=12, rings=5)
    lm.cylinder("mat_stone_dark", (0, 0, 81.5), 0.35, 0.0, 3.5, segs=6)
    # four secondary domes
    for sx in (-1, 1):
        for sy in (-1, 1):
            lm.cylinder("mat_white", (sx * 12.5, sy * 15.0, 20), 4.0, 4.0, 5.0, segs=16)
            lm.dome("mat_white", (sx * 12.5, sy * 15.0, 25), 4.0, squash=1.8, segs=16, rings=7)
    # two portico domes
    for sx in (-1, 1):
        lm.dome("mat_white", (sx * 9.5, -38, 17.8), 3.4, squash=1.6, segs=14, rings=6)
    # bell tower at the rear (towards +Y)
    lm.box("mat_white", (0, 42, 0), (9, 9, 46))
    lm.box("mat_white_shade", (0, 42, 46), (10, 10, 1.0))
    lm.box("mat_white", (0, 42, 47), (7, 7, 9))
    lm.dome("mat_white", (0, 42, 56), 3.6, squash=1.9, segs=14, rings=6)
    return lm.finish((40.0, 100.0, 8.0))


# --------------------------------------------------------------------------------------
# Eiffel Tower: 125 (x) x 125 (y) x 330 (z) metres. Wrought-iron lattice: four legs, braced faces, three platforms, spire.
# --------------------------------------------------------------------------------------
def eiffel_tower():
    lm = Landmark("eiffel_tower", {
        "mat_iron": "#6e5b49", "mat_iron_dark": "#4d3f33", "mat_iron_light": "#8d7a64", "mat_platform": "#85705a",
    })

    def half(h):  # half-width of the tower at height h
        return 2.0 + 60.5 * math.exp(-h / 78.0)

    def thick(h):
        return 1.2 + 6.8 * math.exp(-h / 50.0)

    levels = [0, 10, 20, 30, 40, 50, 57, 68, 80, 92, 104, 115, 130, 150, 175, 200, 225, 250, 276]
    corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]

    def leg(i, h):
        sx, sy = corners[i]
        return (sx * half(h), sy * half(h), h)

    for k in range(len(levels) - 1):
        h0, h1 = levels[k], levels[k + 1]
        tm = thick((h0 + h1) / 2)
        for i in range(4):
            lm.beam("mat_iron", leg(i, h0), leg(i, h1), tm, tm)
            j = (i + 1) % 4
            a0, a1, b0, b1 = leg(i, h0), leg(i, h1), leg(j, h0), leg(j, h1)
            bw = max(0.35, tm * 0.22)
            lm.beam("mat_iron_light", a0, b1, bw, bw * 0.8)
            lm.beam("mat_iron_light", b0, a1, bw, bw * 0.8)
            lm.beam("mat_iron_dark", a1, b1, bw * 1.3, bw)
    # the great arches between the legs on each face
    for i in range(4):
        sx, sy = corners[i]
        j = (i + 1) % 4
        ax, ay = sx * 52.0, sy * 52.0
        bx, by = corners[j][0] * 52.0, corners[j][1] * 52.0
        pts = []
        for n in range(11):
            t = math.pi * n / 10
            u = 0.5 - 0.5 * math.cos(t)  # 0 -> 1 across the span
            pts.append((ax + (bx - ax) * u, ay + (by - ay) * u, 41.0 * math.sin(t)))
        for a, b in zip(pts, pts[1:]):
            lm.beam("mat_iron_dark", a, b, 2.4, 1.6)
    # platforms with parapets
    for h, size, t in ((57.0, 66.0, 3.0), (115.0, 34.0, 2.2), (276.0, 14.0, 2.0)):
        lm.box("mat_platform", (0, 0, h - t / 2), (size, size, t))
        lm.box("mat_iron_dark", (0, 0, h + t / 2), (size - 0.8, size - 0.8, 1.1))
    # tapering shaft above the third platform, lantern and needle
    lm.frustum("mat_iron", (0, 0, 277.0), (7.0, 7.0), (2.2, 2.2), 36.0)
    lm.box("mat_platform", (0, 0, 313.0), (4.2, 4.2, 5.0))
    lm.cylinder("mat_iron_dark", (0, 0, 318.0), 1.0, 0.25, 12.0, segs=8)
    return lm.finish((125.0, 125.0, 4.0))


# --------------------------------------------------------------------------------------
# Notre-Dame de Paris: 48 (x) x 128 (y) x 96 (z) metres. West front towards -Y, apse towards +Y.
# --------------------------------------------------------------------------------------
def notre_dame():
    lm = Landmark("notre_dame", {
        "mat_stone": "#cdc3ab", "mat_stone_dark": "#a89f89", "mat_stone_light": "#e0d8c3",
        "mat_roof": "#6f7a86", "mat_glass": "#35496a", "mat_shadow": "#4a463f",
    })
    L = 110.0  # nave + choir length behind the front
    y0 = -50.0
    # aisles (low) and central nave (tall) as one block each
    lm.box("mat_stone", (0, y0 + L / 2 + 6, 0), (40, L, 22))
    lm.box("mat_stone", (0, y0 + L / 2 + 6, 22), (14, L, 12))  # clerestory
    for sx in (-1, 1):  # aisle roofs
        lm.prism("mat_roof", [(sx * 20.4, 22.0), (sx * 7.0, 33.0), (sx * 7.0, 34.0), (sx * 20.4, 23.0)] if sx > 0 else [(-7.0, 33.0), (-20.4, 22.0), (-20.4, 23.0), (-7.0, 34.0)], y0 + 8, y0 + L + 4)
    # steep nave roof
    lm.prism("mat_roof", [(-8.2, 34.0), (8.2, 34.0), (0.0, 44.0)], y0 + 6, y0 + L + 6)
    # transept crossing the nave at y = 5
    lm.box("mat_stone", (0, 5, 0), (48, 14, 24))
    lm.prism("mat_roof", [(-24.5, 24.0), (24.5, 24.0), (0.0, 38.0)], -2.0, 12.0) if False else None
    lm.box("mat_stone_light", (-23.5, 5, 6), (1.2, 8, 12))  # transept gable windows
    lm.box("mat_stone_light", (23.5, 5, 6), (1.2, 8, 12))
    # apse: half-octagon with a conical roof
    lm.cylinder("mat_stone", (0, y0 + L + 6, 0), 11.0, 11.0, 30.0, segs=8)
    lm.cylinder("mat_roof", (0, y0 + L + 6, 30), 11.6, 0.6, 14.0, segs=8)
    # flying buttresses: piers + slanted beams on both sides of the nave and choir
    for sx in (-1, 1):
        for i in range(8):
            y = y0 + 14 + i * 12.5
            lm.box("mat_stone_dark", (sx * 23.0, y, 0), (2.6, 2.6, 17.0))
            lm.beam("mat_stone_dark", (sx * 22.0, y, 18.0), (sx * 8.4, y, 31.0), 1.5, 1.2)
            lm.box("mat_stone_dark", (sx * 8.0, y, 24), (1.6, 1.6, 9.0))
    # west front: central wall, gallery of kings, rose window, three portals
    lm.box("mat_stone", (0, y0 - 2.0, 0), (41, 9, 45))
    lm.box("mat_stone_light", (0, y0 - 6.8, 21.0), (41.4, 1.2, 1.4))  # gallery of kings band
    lm.box("mat_stone_light", (0, y0 - 6.8, 40.5), (41.4, 1.2, 1.4))
    lm.cylinder_y("mat_stone_dark", (0, y0 - 6.7, 31.5), 6.2, 0.6, segs=20)
    lm.cylinder_y("mat_glass", (0, y0 - 7.1, 31.5), 4.6, 0.4, segs=20)
    for cx, w, h in ((-11.0, 5.6, 12.0), (0.0, 6.6, 14.0), (11.0, 5.6, 12.0)):
        lm.arch("mat_shadow", cx, y0 - 6.9, 0.0, w, h)
        lm.arch("mat_stone_dark", cx, y0 - 6.75, 0.0, w + 2.4, h + 2.4, thick=0.3)
    for sx in (-1, 1):  # tall lancets between the portals
        lm.arch("mat_shadow", sx * 5.6, y0 - 6.9, 24.0, 1.8, 7.5)
        lm.arch("mat_shadow", sx * 16.5, y0 - 6.9, 24.0, 1.8, 7.5)
    # the two towers, with open louvre windows, flat tops
    for sx in (-1, 1):
        tx = sx * 14.2
        lm.box("mat_stone", (tx, y0 - 2.0, 45), (13.0, 13.0, 24.0))
        lm.box("mat_stone_light", (tx, y0 - 2.0, 68.6), (14.0, 14.0, 1.2))
        for ox in (-3.0, 3.0):
            lm.arch("mat_shadow", tx + ox, y0 - 8.65, 48.0, 2.6, 15.0)
        for k in range(4):  # small corner pinnacles
            lm.box("mat_stone_dark", (tx + (-5.6 if k % 2 else 5.6), y0 - 2.0 + (-5.6 if k // 2 else 5.6), 69.8), (1.4, 1.4, 2.6))
    # central spire above the crossing
    lm.frustum("mat_roof", (0, 5, 44), (6.4, 6.4), (3.0, 3.0), 9.0)
    lm.cylinder("mat_roof", (0, 5, 53), 1.7, 0.18, 43.0, segs=8)
    for sx in (-1, 1):
        for sy in (-1, 1):
            lm.beam("mat_roof", (sx * 2.2, 5 + sy * 2.2, 48), (sx * 0.5, 5 + sy * 0.5, 66), 0.5)
    return lm.finish((48.0, 128.0, 6.0))


# --------------------------------------------------------------------------------------
# Opéra Garnier: 70 (x) x 100 (y) x 60 (z) metres. Main front towards -Y.
# --------------------------------------------------------------------------------------
def opera_garnier():
    lm = Landmark("opera_garnier", {
        "mat_stone": "#d8cdb2", "mat_stone_dark": "#b3a98f", "mat_stone_light": "#ebe3cc",
        "mat_dome": "#6f9686", "mat_gold": "#e2b94a", "mat_shadow": "#4f4a40", "mat_roof": "#7a8a86",
    })
    # steps, base and main body
    lm.box("mat_stone_dark", (0, -38, 0), (72, 10, 1.2))
    lm.box("mat_stone", (0, -5, 0), (70, 80, 18))  # rusticated ground floor + piano nobile
    lm.box("mat_stone_light", (0, -5, 18), (71.4, 81.4, 1.6))  # main cornice
    # ground-floor arcade (seven arches) on the front face
    for i in range(7):
        x = -24.0 + i * 8.0
        lm.box("mat_shadow", (x, -45.2, 1.4), (4.4, 0.8, 7.0))
        lm.dome("mat_shadow", (x, -45.2, 8.4), 2.2, squash=0.9, segs=10, rings=4)
    # first-floor loggia: twin columns, balustrade, recessed back wall
    lm.box("mat_stone_dark", (0, -44.2, 9.6), (58, 3.0, 9.0))
    for i in range(16):
        x = -27.0 + i * (54.0 / 15)
        lm.cylinder("mat_stone_light", (x, -46.2, 9.6), 0.55, 0.55, 9.0, segs=8)
    lm.box("mat_stone_light", (0, -46.2, 18.6), (60, 1.0, 1.3))
    # end pavilions with gilded sculpture groups
    for sx in (-1, 1):
        lm.box("mat_stone", (sx * 31.5, -41.0, 18.6), (9.0, 9.0, 8.0))
        lm.box("mat_stone_light", (sx * 31.5, -41.0, 26.6), (10.0, 10.0, 1.2))
        lm.box("mat_gold", (sx * 31.5, -41.0, 27.8), (2.4, 2.4, 4.0))
    # attic and auditorium cube behind
    lm.box("mat_stone", (0, -10, 19.6), (46, 56, 14.0))
    lm.box("mat_stone_light", (0, -10, 33.6), (48, 58, 1.4))
    # copper dome: drum, shallow dome, lantern
    lm.cylinder("mat_stone", (0, -10, 35.0), 15.0, 15.0, 5.0, segs=24)
    lm.dome("mat_dome", (0, -10, 40.0), 15.0, squash=0.55, segs=24, rings=8)
    lm.cylinder("mat_stone_light", (0, -10, 48.0), 2.4, 2.4, 3.0, segs=10)
    lm.dome("mat_dome", (0, -10, 51.0), 2.6, squash=1.2, segs=10, rings=4)
    # stage house behind the auditorium, with a triangular pediment on the front
    lm.box("mat_stone", (0, 30, 0), (50, 36, 40))
    lm.box("mat_stone_light", (0, 30, 40), (52, 38, 1.2))
    lm.prism("mat_roof", [(-26.0, 41.2), (26.0, 41.2), (0.0, 54.0)], 11.0, 49.0)
    lm.box("mat_gold", (0, -7.0, 54.0), (1.0, 1.0, 0.1)) if False else None
    # gilded Apollo with lyre on the apex
    lm.cylinder("mat_gold", (0, 30, 54.0), 0.7, 0.4, 4.0, segs=6)
    lm.box("mat_gold", (0, 30, 58.0), (3.2, 0.3, 2.6))
    return lm.finish((70.0, 100.0, 6.0))


# --------------------------------------------------------------------------------------
# Pont Alexandre III: 40 (x) x 110 (y) x 17 (z) metres. The road runs along Y; the bridge deck is the road itself, so
# the model carries a thin deck for the pavements, the gilded pylons, lamp-posts and balustrades.
# --------------------------------------------------------------------------------------
def pont_alexandre_iii():
    lm = Landmark("pont_alexandre_iii", {
        "mat_stone": "#d6cbb0", "mat_stone_dark": "#b0a68c", "mat_gold": "#e2b94a", "mat_bronze": "#5d4f2f", "mat_deck": "#8b8579",
    })
    lm.box("mat_deck", (0, 0, -0.5), (40, 110, 0.615))  # top face at z = 0.115 (between the water at 0.09 and the road at 0.14)
    for sx in (-1, 1):
        lm.box("mat_stone", (sx * 19.4, 0, 0.0), (1.2, 110, 1.3))  # parapet
        lm.box("mat_gold", (sx * 19.4, 0, 1.3), (1.4, 110, 0.25))
    for sx in (-1, 1):
        for sy in (-1, 1):
            px, py = sx * 18.6, sy * 50.0
            lm.box("mat_stone_dark", (px, py, 0.0), (4.2, 4.2, 1.6))
            lm.box("mat_stone", (px, py, 1.6), (3.2, 3.2, 10.0))
            lm.box("mat_stone_dark", (px, py, 11.6), (3.8, 3.8, 0.8))
            lm.box("mat_gold", (px, py, 12.4), (1.8, 1.8, 2.4))  # plinth of the gilded Fame
            lm.cylinder("mat_gold", (px, py, 14.8), 0.8, 0.5, 2.0, segs=8)
            lm.dome("mat_gold", (px, py, 16.0), 0.9, squash=1.0, segs=8, rings=3)
            lm.box("mat_gold", (px, py, 14.8), (3.6, 0.35, 1.5))  # wings
    # candelabra lamp-posts along both pavements
    for sx in (-1, 1):
        for i in range(-4, 5):
            if abs(i * 11.0) > 41 and abs(abs(i * 11.0) - 50) < 4:
                continue
            x, y = sx * 17.2, i * 11.0
            lm.cylinder("mat_bronze", (x, y, 0.1), 0.28, 0.16, 6.4, segs=6)
            lm.dome("mat_gold", (x, y, 6.5), 0.5, squash=1.0, segs=8, rings=3)
            for k in (-1, 1):
                lm.dome("mat_gold", (x, y + k * 0.8, 5.8), 0.28, squash=1.0, segs=6, rings=2)
    return lm.finish((40.0, 110.0, 3.0))


# --------------------------------------------------------------------------------------
# Colonne de Juillet (Bastille): 14 (x) x 14 (y) x 52 (z) metres
# --------------------------------------------------------------------------------------
def bastille_column():
    lm = Landmark("bastille_column", {
        "mat_stone": "#cfc6b0", "mat_stone_dark": "#a89f89", "mat_bronze": "#5f5236", "mat_gold": "#e2b94a",
    })
    lm.box("mat_stone_dark", (0, 0, 0), (14.0, 14.0, 1.0))
    lm.box("mat_stone", (0, 0, 1.0), (11.0, 11.0, 2.0))
    lm.box("mat_stone", (0, 0, 3.0), (8.4, 8.4, 6.0))
    lm.box("mat_stone_dark", (0, 0, 9.0), (9.2, 9.2, 0.8))
    lm.cylinder("mat_bronze", (0, 0, 9.8), 2.5, 2.5, 1.6, segs=16)
    lm.cylinder("mat_bronze", (0, 0, 11.4), 1.95, 1.7, 32.0, segs=16)
    for k in range(7):
        lm.cylinder("mat_gold", (0, 0, 14.0 + k * 4.4), 2.05, 2.05, 0.4, segs=16)
    lm.cylinder("mat_gold", (0, 0, 43.4), 2.7, 2.1, 2.4, segs=16)
    lm.cylinder("mat_bronze", (0, 0, 45.8), 1.6, 1.6, 1.2, segs=12)
    lm.dome("mat_gold", (0, 0, 47.0), 1.6, squash=1.0, segs=12, rings=5)
    lm.cylinder("mat_gold", (0, 0, 48.6), 0.55, 0.4, 2.6, segs=8)  # the figure of Liberty
    lm.box("mat_gold", (0, 0, 49.6), (3.2, 0.3, 1.0))
    lm.cylinder("mat_gold", (0.9, 0, 51.0), 0.12, 0.05, 1.2, segs=6)
    return lm.finish((14.0, 14.0, 4.0))


# --------------------------------------------------------------------------------------
# Obélisque de la Concorde: 5 (x) x 5 (y) x 25 (z) metres
# --------------------------------------------------------------------------------------
def obelisque_concorde():
    lm = Landmark("obelisque_concorde", {
        "mat_stone": "#c9b8a2", "mat_stone_dark": "#a39580", "mat_gold": "#e2b94a",
    })
    lm.box("mat_stone_dark", (0, 0, 0), (5.0, 5.0, 0.6))
    lm.box("mat_stone", (0, 0, 0.6), (4.0, 4.0, 3.6))
    lm.box("mat_stone_dark", (0, 0, 4.2), (2.9, 2.9, 0.5))
    lm.frustum("mat_stone", (0, 0, 4.7), (2.4, 2.4), (1.5, 1.5), 19.6)
    lm.pyramid("mat_gold", (0, 0, 24.3), (1.5, 1.5), 1.2)
    return lm.finish((5.0, 5.0, 3.0))


# --------------------------------------------------------------------------------------
# Louvre pyramid (stylised glass pyramid, no signage): 36 (x) x 36 (y) x 22 (z) metres
# --------------------------------------------------------------------------------------
def louvre_pyramid():
    lm = Landmark("louvre_pyramid", {
        "mat_glass": "#7fa4b8", "mat_steel": "#c9d1d6", "mat_stone": "#d9d0bb", "mat_water": "#5f8aa0",
    })
    lm.box("mat_stone", (0, 0, 0), (36.0, 36.0, 0.35))
    lm.pyramid("mat_glass", (0, 0, 0.35), (35.4, 35.4), 21.6)
    half = 17.7
    apex = (0, 0, 21.95)
    for sx in (-1, 1):
        for sy in (-1, 1):
            lm.beam("mat_steel", (sx * half, sy * half, 0.35), apex, 0.45)
    for k in range(1, 6):  # horizontal frame bands
        t = k / 6.0
        h = 0.35 + 21.6 * t
        hw = half * (1 - t)
        for a, b in (((-hw, -hw), (hw, -hw)), ((hw, -hw), (hw, hw)), ((hw, hw), (-hw, hw)), ((-hw, hw), (-hw, -hw))):
            lm.beam("mat_steel", (a[0], a[1], h), (b[0], b[1], h), 0.22)
    for sx in (-1, 1):  # two of the small satellite pyramids and their pools
        for sy in (-1, 1):
            lm.pyramid("mat_glass", (sx * 14.0, sy * 20.0 if False else sy * 14.0, 0.35), (4.0, 4.0), 2.8) if (sx, sy) in ((-1, -1), (1, -1), (-1, 1)) and False else None
    return lm.finish((36.0, 36.0, 4.0))


BUILDERS = [arc_de_triomphe, moulin_rouge_windmill, sacre_coeur, eiffel_tower, notre_dame, opera_garnier, pont_alexandre_iii, bastille_column, obelisque_concorde, louvre_pyramid]


def export_glb(root, path):
    bpy.ops.object.select_all(action="DESELECT")
    kwargs = dict(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_animations=False,
        export_cameras=False,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    try:
        bpy.ops.export_scene.gltf(**kwargs)
    except TypeError as exc:
        print("EXPORT_TYPEERROR", exc)
        kwargs.pop("export_cameras", None)
        bpy.ops.export_scene.gltf(**kwargs)


def render_preview(root, lid, size):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x, scene.render.resolution_y = 760, 520
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.62, 0.7, 0.8, 1)
    bg.inputs["Strength"].default_value = 1.0
    scene.world = world
    ground = bpy.data.objects.new("ground", bpy.data.meshes.new("g"))
    gm = bmesh.new()
    bmesh.ops.create_grid(gm, x_segments=1, y_segments=1, size=200)
    gm.to_mesh(ground.data)
    gm.free()
    bpy.context.collection.objects.link(ground)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 4.0
    sun.rotation_euler = (math.radians(55), math.radians(5), math.radians(35))
    bpy.context.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = 35
    bpy.context.collection.objects.link(cam)
    scene.camera = cam
    ext = max(size)
    target = Vector((0, 0, size[2] * 0.4))
    for name, d in {"front34": (0.8, -1.0, 0.45), "side": (1.0, 0.05, 0.3)}.items():
        pos = target + Vector(d).normalized() * ext * 1.9
        cam.location = pos
        cam.rotation_euler = (target - pos).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(PREVIEW_DIR, f"{lid}_{name}.png")
        bpy.ops.render.render(write_still=True)
    for o in (ground, sun, cam):
        bpy.data.objects.remove(o)


SIZES = {"arc_de_triomphe": (45, 22, 50), "moulin_rouge_windmill": (13, 13, 14.6), "sacre_coeur": (40, 100, 85), "eiffel_tower": (125, 125, 330), "notre_dame": (48, 128, 96), "opera_garnier": (70, 100, 60), "pont_alexandre_iii": (40, 110, 17), "bastille_column": (14, 14, 52), "obelisque_concorde": (5, 5, 25), "louvre_pyramid": (36, 36, 22)}

for build in BUILDERS:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    root = build()
    lid = root.name[3:]
    tris = count_tris(root)
    print(f"LANDMARK {lid}: {tris} triangles")
    export_glb(root, os.path.join(OUT_DIR, f"lm_{lid}.glb"))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_DIR, f"lm_{lid}.blend"))
    if PREVIEW_DIR:
        os.makedirs(PREVIEW_DIR, exist_ok=True)
        render_preview(root, lid, SIZES[lid])
