"""
Builds the mounted police officer (a rider on a bay horse, after the owner's "Paris Mounted Patrol" character sheet) and exports
assets/generated/police/mounted.glb. Low-poly, vertex-coloured, one material (mat_trim), animated in the game by rotating named nodes:
  mounted (root) > body (horse + rider + saddle), leg_FL / leg_FR / leg_BL / leg_BR (pivot at shoulder / hip), tail (pivot at the croup),
  arm_R (the gun arm, pivot at the shoulder), head_bob (pivot at the withers: the neck and head), mane is part of head_bob.
Front is -Y in Blender (+Z in glTF), origin on the ground below the middle of the horse, 1 unit = 1 m. A horse stands about 1.65 m at the
withers; the rider's helmet is at about 2.65 m.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/blender/build_mounted.py -- --out assets/generated/police [--preview <dir>]
"""
import bpy
import bmesh
import math
import os
import sys

from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


OUT_DIR = os.path.abspath(arg("--out", "assets/generated/police"))
PREVIEW = arg("--preview")
os.makedirs(OUT_DIR, exist_ok=True)


def vcol(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)) + (1.0,)


BAY, BAY_D, BLACK, HOOF = vcol("#8c4b25"), vcol("#5f3318"), vcol("#17130f"), vcol("#2b2a2a")
NAVY, NAVY_L, YELLOW, WHITE = vcol("#1b2a4d"), vcol("#2a3d6b"), vcol("#c9df2a"), vcol("#eef0f2")
SKIN, HELMET, LEATHER, METAL = vcol("#d8a889"), vcol("#15161a"), vcol("#241a14"), vcol("#3a3d42")


class Mesh:
    """A small bmesh builder: tapered limbs between two points, boxes, and a vertex colour layer. Blender axes (front = -Y)."""

    def __init__(self):
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.color.new("Col")

    def _face(self, vs, colour):
        try:
            f = self.bm.faces.new(vs)
        except ValueError:
            return
        for lp in f.loops:
            lp[self.col] = colour

    def _convex(self, faces, colour):
        allv = [v for f in faces for v in f]
        c = sum((v.co for v in allv), Vector()) / len(allv)
        for vs in faces:
            fc = sum((v.co for v in vs), Vector()) / len(vs)
            n = Vector((0, 0, 0))
            for i in range(len(vs)):
                a, b = vs[i].co, vs[(i + 1) % len(vs)].co
                n.x += (a.y - b.y) * (a.z + b.z)
                n.y += (a.z - b.z) * (a.x + b.x)
                n.z += (a.x - b.x) * (a.y + b.y)
            if n.dot(fc - c) < 0:
                vs = list(reversed(vs))
            self._face(vs, colour)

    def limb(self, p0, p1, r0, r1, colour, seg=8, sy=1.0, o=(0, 0, 0)):
        """Tapered cylinder from p0 to p1 (radius r0 -> r1); sy squashes it across x (a flatter horse neck, a wider chest)."""
        a, b = Vector(p0) + Vector(o), Vector(p1) + Vector(o)
        d = (b - a).normalized()
        ref = Vector((1, 0, 0)) if abs(d.x) < 0.9 else Vector((0, 1, 0))
        u = d.cross(ref).normalized()
        v = d.cross(u).normalized()
        rings = []
        for pt, r in ((a, r0), (b, r1)):
            ring = []
            for i in range(seg):
                t = 2 * math.pi * i / seg
                off = u * (math.cos(t) * r * sy) + v * (math.sin(t) * r)
                ring.append(self.bm.verts.new(pt + off))
            rings.append(ring)
        faces = [rings[0], list(reversed(rings[1]))]
        for i in range(seg):
            j = (i + 1) % seg
            faces.append([rings[0][i], rings[0][j], rings[1][j], rings[1][i]])
        self._convex(faces, colour)

    def box(self, c, size, colour, o=(0, 0, 0), tilt=0.0):
        cx, cy, cz = Vector(c) + Vector(o)
        sx, sy, sz = size
        pts = {}
        for a in (-1, 1):
            for b in (-1, 1):
                for k in (-1, 1):
                    p = Vector((a * sx / 2, b * sy / 2, k * sz / 2))
                    ct, st = math.cos(tilt), math.sin(tilt)  # tilt about X
                    p = Vector((p.x, p.y * ct - p.z * st, p.y * st + p.z * ct))
                    pts[(a, b, k)] = self.bm.verts.new((cx + p.x, cy + p.y, cz + p.z))
        q = lambda *ks: [pts[k] for k in ks]
        self._convex([
            q((-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1)), q((-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)),
            q((-1, -1, -1), (1, -1, -1), (1, -1, 1), (-1, -1, 1)), q((-1, 1, -1), (1, 1, -1), (1, 1, 1), (-1, 1, 1)),
            q((-1, -1, -1), (-1, 1, -1), (-1, 1, 1), (-1, -1, 1)), q((1, -1, -1), (1, 1, -1), (1, 1, 1), (1, -1, 1)),
        ], colour)

    def blob(self, c, r, colour, seg=10, rings=6, sx=1.0, sy=1.0, sz=1.0, o=(0, 0, 0)):
        cx, cy, cz = Vector(c) + Vector(o)
        grid = []
        for j in range(rings + 1):
            phi = -math.pi / 2 + math.pi * j / rings
            row = []
            for i in range(seg):
                t = 2 * math.pi * i / seg
                row.append(self.bm.verts.new((cx + r * sx * math.cos(phi) * math.cos(t), cy + r * sy * math.cos(phi) * math.sin(t), cz + r * sz * math.sin(phi))))
            grid.append(row)
        faces = []
        for j in range(rings):
            for i in range(seg):
                k = (i + 1) % seg
                f = [grid[j][i], grid[j][k], grid[j + 1][k], grid[j + 1][i]]
                faces.append(list(dict.fromkeys(f)))
        self._convex([f for f in faces if len(f) >= 3], colour)

    def to_object(self, name, loc=(0, 0, 0), parent=None, smooth=40.0):
        bm = self.bm
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        for f in bm.faces:
            f.smooth = True
        for e in bm.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > math.radians(smooth):
                e.smooth = False
        me = bpy.data.meshes.new(name + "_mesh")
        bm.to_mesh(me)
        bm.free()
        for ca in me.color_attributes:
            me.color_attributes.active_color = ca
        me.materials.append(MAT)
        o = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(o)
        o.location = loc
        o.parent = parent
        return o


# ---------------------------------------------------------------------------------------------------------- materials
for coll in (bpy.data.objects, bpy.data.meshes, bpy.data.materials):
    for item in list(coll):
        coll.remove(item)
MAT = bpy.data.materials.new("mat_trim")
MAT.use_nodes = True
_b = next(n for n in MAT.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
_b.inputs["Base Color"].default_value = (1, 1, 1, 1)
_b.inputs["Roughness"].default_value = 0.7
_b.inputs["Metallic"].default_value = 0.0

root = bpy.data.objects.new("mounted", None)
bpy.context.collection.objects.link(root)

# ---------------------------------------------------------------------------------------------------------- the horse
H = 1.02  # height of the shoulder / hip joints above the ground
LEGS = {"FL": (0.2, -0.62), "FR": (-0.2, -0.62), "BL": (0.2, 0.7), "BR": (-0.2, 0.7)}  # (x, y) of the pivot

body = Mesh()
# barrel, chest and hindquarters
body.limb((0, -0.55, 1.3), (0, 0.55, 1.3), 0.44, 0.46, BAY, 14, sy=0.82)
body.blob((0, -0.72, 1.3), 0.43, BAY, 12, 6, sx=0.82, sy=1.0, sz=1.0)
body.blob((0, 0.78, 1.32), 0.47, BAY, 12, 6, sx=0.85, sy=1.0, sz=1.0)
body.limb((0, 0.5, 1.02), (0, 0.9, 1.02), 0.36, 0.3, BAY_D, 10, sy=0.8)  # the belly line
# saddle pad, saddle, girth
body.box((0, 0.02, 1.75), (0.62, 0.78, 0.08), NAVY)
body.box((0, 0.02, 1.8), (0.64, 0.8, 0.02), WHITE)
body.box((0, 0.04, 1.84), (0.34, 0.5, 0.1), LEATHER)
body.box((0, 0.04, 1.93), (0.3, 0.14, 0.12), LEATHER)

# rider: seated, upright, boots in the stirrups
HIP = (0.0, 0.05, 1.9)
body.limb((0, 0.05, 1.9), (0, 0.04, 2.42), 0.22, 0.2, NAVY, 10, sy=1.15)              # torso
body.limb((0, 0.05, 2.12), (0, 0.04, 2.3), 0.24, 0.23, YELLOW, 10, sy=1.15)            # hi-vis band
body.box((0, -0.18, 2.2), (0.3, 0.02, 0.22), WHITE, tilt=0.0)                            # chest plate
body.limb((0, 0.04, 2.42), (0, 0.02, 2.55), 0.09, 0.08, SKIN, 8)                         # neck
body.blob((0, -0.01, 2.65), 0.115, SKIN, 10, 6, sy=1.05)                                  # head
body.blob((0, 0.0, 2.7), 0.15, HELMET, 10, 6, sx=1.0, sy=1.12, sz=0.85)                  # helmet
body.box((0, -0.14, 2.64), (0.2, 0.08, 0.025), HELMET)                                   # peak
for sx in (0.19, -0.19):
    sg = 1 if sx > 0 else -1
    body.limb((sx, 0.05, 1.92), (sg * 0.42, -0.22, 1.66), 0.11, 0.085, NAVY, 8)          # thigh, over the saddle flap
    body.limb((sg * 0.42, -0.22, 1.66), (sg * 0.44, -0.26, 1.08), 0.085, 0.075, BLACK, 8)  # boot leg, outside the barrel
    body.box((sg * 0.44, -0.33, 1.02), (0.12, 0.28, 0.1), BLACK)                         # boot foot
body.limb((0.23, 0.04, 2.36), (0.2, -0.3, 2.04), 0.075, 0.065, NAVY, 8)                  # left arm (reins)
body.blob((0.2, -0.32, 2.03), 0.06, BLACK, 8, 4)
# reins and bridle line
body.limb((0.2, -0.32, 2.03), (0.07, -1.32, 1.78), 0.012, 0.012, LEATHER, 4)
body.limb((-0.2, -0.32, 2.03), (-0.07, -1.32, 1.78), 0.012, 0.012, LEATHER, 4)
body_obj = body.to_object("body", (0, 0, 0), root)

# neck + head (a pivot at the withers so it can bob)
bob = bpy.data.objects.new("head_bob", None)
bpy.context.collection.objects.link(bob)
bob.parent = root
bob.location = (0, -0.8, 1.55)
neck = Mesh()
o = (0, 0.8, -1.55)  # build in world-ish coordinates, then offset into the pivot's space
neck.limb((0, -0.8, 1.55), (0, -1.28, 1.98), 0.22, 0.14, BAY, 10, sy=0.7, o=o)
neck.limb((0, -1.28, 1.98), (0, -1.78, 1.66), 0.145, 0.085, BAY, 10, sy=0.95, o=o)  # head
neck.limb((0, -1.74, 1.7), (0, -1.9, 1.58), 0.09, 0.075, BAY_D, 8, o=o)               # muzzle
neck.box((0, -1.6, 1.82), (0.022, 0.5, 0.05), vcol("#f2f2ee"), tilt=0.5, o=o)         # blaze
for sx in (0.07, -0.07):
    neck.limb((sx, -1.22, 2.05), (sx * 1.2, -1.2, 2.25), 0.04, 0.012, BAY, 5, o=o)    # ears
neck.box((0, -1.05, 2.02), (0.06, 0.62, 0.12), BLACK, tilt=-0.55, o=o)                  # mane
neck.limb((0.0, -1.7, 1.72), (0.0, -1.76, 1.62), 0.1, 0.1, LEATHER, 8, o=o)             # noseband
neck.to_object("head_bob_mesh", (0, 0, 0), bob)

# four legs, each pivoting at its joint: upper leg, cannon, hoof
for name, (x, y) in LEGS.items():
    leg = Mesh()
    top = (0, 0, 0)
    back = 1 if name.startswith("B") else 0
    knee = (0, 0.04 * (1 if back else -1), -0.46)
    ankle = (0, 0.0, -0.86)
    leg.limb(top, knee, 0.15, 0.085, BAY, 8)
    leg.limb(knee, ankle, 0.078, 0.06, BLACK, 8)
    leg.blob((0, 0, -0.9), 0.065, BLACK, 8, 4)
    leg.box((0, -0.025, -H + 0.04), (0.1, 0.17, 0.08), HOOF)
    leg.to_object("leg_" + name, (x, y, H), root)

# tail
tail = Mesh()
tail.limb((0, 0, 0), (0, 0.24, -0.62), 0.07, 0.045, BLACK, 7)
tail.limb((0, 0.24, -0.62), (0, 0.3, -0.98), 0.05, 0.02, BLACK, 7)
tail.to_object("tail", (0, 1.2, 1.5), root)

# the gun arm: the shoulder pivots; at rest the arm hangs by the thigh, raised it points a pistol forwards
arm = Mesh()
arm.limb((0, 0, 0), (-0.02, -0.1, -0.34), 0.075, 0.065, NAVY, 8)
arm.blob((-0.02, -0.11, -0.36), 0.06, BLACK, 8, 4)
arm.box((-0.02, -0.2, -0.36), (0.045, 0.2, 0.08), METAL)        # pistol, pointing forwards (-Y)
arm.box((-0.02, -0.12, -0.42), (0.04, 0.07, 0.1), METAL)        # grip
arm.to_object("arm_R", (-0.23, 0.04, 2.38), root)

# ---------------------------------------------------------------------------------------------------------- export
bpy.ops.object.select_all(action="DESELECT")
for o in bpy.data.objects:
    o.select_set(True)
path = os.path.join(OUT_DIR, "mounted.glb")
rna = bpy.ops.export_scene.gltf.get_rna_type().properties
kw = dict(filepath=path, export_format="GLB", export_yup=True, export_apply=True, use_selection=True, export_animations=False, export_cameras=False,
          export_lights=False, export_materials="EXPORT", export_vertex_color="NAME", export_vertex_color_name="Col", export_all_vertex_colors=False, export_draco_mesh_compression_enable=False)
bpy.ops.export_scene.gltf(**{k: v for k, v in kw.items() if k in rna})
tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == "MESH" for p in o.data.polygons)
print(f"mounted: {tris} tris, {round(os.path.getsize(path) / 1024)} kB -> {path}")

if PREVIEW:
    scene = bpy.context.scene
    for engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "BLENDER_WORKBENCH"):
        try:
            scene.render.engine = engine
            break
        except TypeError:
            continue
    scene.render.resolution_x, scene.render.resolution_y = 800, 700
    try:
        scene.view_settings.view_transform = "Standard"
    except TypeError:
        pass
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    next(n for n in world.node_tree.nodes if n.type == "BACKGROUND").inputs["Color"].default_value = (0.55, 0.6, 0.68, 1)
    scene.world = world
    nt = MAT.node_tree
    attr = nt.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Col"
    gamma = nt.nodes.new("ShaderNodeGamma")
    gamma.inputs["Gamma"].default_value = 2.2
    nt.links.new(attr.outputs["Color"], gamma.inputs["Color"])
    nt.links.new(gamma.outputs["Color"], _b.inputs["Base Color"])
    g = bpy.data.objects.new("ground", bpy.data.meshes.new("g"))
    gm = bmesh.new()
    bmesh.ops.create_grid(gm, x_segments=1, y_segments=1, size=20)
    gm.to_mesh(g.data)
    gm.free()
    bpy.context.collection.objects.link(g)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(50), math.radians(5), math.radians(-35))
    bpy.context.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = 55
    bpy.context.collection.objects.link(cam)
    scene.camera = cam
    os.makedirs(PREVIEW, exist_ok=True)
    tgt = Vector((0, 0, 1.4))
    for name, d, dist in (("front34", (-0.8, -1.0, 0.2), 7.5), ("side", (1.0, 0.0, 0.05), 8.0)):
        pos = tgt + Vector(d).normalized() * dist
        cam.location = pos
        cam.rotation_euler = (tgt - pos).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(PREVIEW, f"mounted_{name}.png")
        bpy.ops.render.render(write_still=True)
