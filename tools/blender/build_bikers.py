"""
Builds the police motorcycle and its rider (after the owner's "Paris-Moto-Street" render: a navy and white toy bike, a white helmet with a teal visor,
a yellow shoulder patch, a POLICE pannier, blue and red beacon lights and a taser at the front) and exports assets/generated/police/bike.glb.
Low-poly, vertex-coloured, one material (mat_trim) plus emissive lamp meshes (named lamp_*), animated in the game by rotating named nodes:
  bike (root) > lean (roll pivot on the ground) > body (bike + rider), fork (steering pivot at the head; holds the front wheel) > wheel_F,
  wheel_R (pivot at the axle, spins about X), lamp_FL / lamp_FR / lamp_RL / lamp_RR (siren lights), lamp_headL / lamp_headR (headlights), lamp_taser (the taser tip),
  taser_tip (an empty where the arc starts).
Front is -Y in Blender (+Z in glTF), origin on the ground below the middle of the bike, 1 unit = 1 m (a toy-sized bike: 2.2 m long, rider's helmet at 1.95 m).

Run:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/blender/build_bikers.py -- --out assets/generated/police [--preview <dir>]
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


NAVY, NAVY_D, WHITE, UNI, UNI_D = vcol("#2b55a8"), vcol("#1a3470"), vcol("#eef1f4"), vcol("#6179a6"), vcol("#46597f")
YEL, TYRE, CHROME, BLACK, TEAL, RED = vcol("#c9df2a"), vcol("#222226"), vcol("#b9c1c8"), vcol("#17181b"), vcol("#17687a"), vcol("#d8433b")
CYAN, BLUE, HEAD = vcol("#7fe0ff"), vcol("#4aa8ff"), vcol("#fff6d0")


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

    def torus(self, c, R, r, colour, seg=20, rings=8):
        """A tyre: a torus around the X axis through c (major radius R, tube radius r)."""
        cx, cy, cz = Vector(c)
        grid = []
        for i in range(seg):
            a = 2 * math.pi * i / seg
            row = []
            for j in range(rings):
                b = 2 * math.pi * j / rings
                rad = R + r * math.cos(b)
                row.append(self.bm.verts.new((cx + r * math.sin(b), cy + rad * math.cos(a), cz + rad * math.sin(a))))
            grid.append(row)
        faces = []
        for i in range(seg):
            k = (i + 1) % seg
            for j in range(rings):
                m = (j + 1) % rings
                faces.append([grid[i][j], grid[k][j], grid[k][m], grid[i][m]])
        for vs in faces:
            self._face(vs, colour)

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
_b.inputs["Roughness"].default_value = 0.55
_b.inputs["Metallic"].default_value = 0.0

root = bpy.data.objects.new("bike", None)
bpy.context.collection.objects.link(root)
lean = bpy.data.objects.new("lean", None)
bpy.context.collection.objects.link(lean)
lean.parent = root

# ---------------------------------------------------------------------------------------------------------- body and rider
AX_F = (0.0, -0.8, 0.4)   # front axle
AX_R = (0.0, 0.8, 0.4)    # rear axle
HEAD_P = (0.0, -0.6, 1.0)  # steering head

b = Mesh()
# engine block and the big navy side panels
b.box((0, 0.02, 0.58), (0.3, 0.62, 0.34), NAVY_D)
for s in (1, -1):
    b.blob((s * 0.2, -0.02, 0.62), 0.55, NAVY, 12, 6, sx=0.2, sy=1.0, sz=0.7)
# tank, seat, tail
b.blob((0, -0.34, 1.0), 0.3, NAVY, 12, 6, sx=0.85, sy=1.35, sz=0.7)
b.box((0, 0.36, 0.93), (0.34, 0.66, 0.1), BLACK)
b.blob((0, 0.7, 0.86), 0.3, NAVY, 12, 6, sx=0.8, sy=1.15, sz=0.55)
# panniers (white, with the navy POLICE band and the red stripe)
for s in (1, -1):
    b.box((s * 0.34, 0.72, 0.86), (0.2, 0.62, 0.34), WHITE)
    b.box((s * 0.446, 0.72, 0.89), (0.014, 0.46, 0.09), NAVY_D)
    b.box((s * 0.447, 0.72, 0.82), (0.014, 0.46, 0.025), RED)
    for k in range(6):  # the lettering, as little white blocks on the band
        b.box((s * 0.455, 0.54 + k * 0.073, 0.89), (0.012, 0.04, 0.05), WHITE)
# exhausts and swing arms
for s in (1, -1):
    b.limb((s * 0.27, 0.2, 0.36), (s * 0.28, 1.08, 0.4), 0.055, 0.07, CHROME, 8)
    b.limb((s * 0.12, 0.3, 0.52), (s * 0.12, 0.8, 0.4), 0.035, 0.035, NAVY_D, 6)
# rear masts with the beacon balls (the lamps themselves are separate meshes)
for s in (1, -1):
    b.limb((s * 0.3, 1.0, 0.98), (s * 0.3, 1.0, 1.5), 0.016, 0.014, CHROME, 5)
# rider: leaning forward onto the bars
b.limb((0, 0.4, 1.0), (0, 0.02, 1.55), 0.21, 0.2, UNI, 10, sy=1.15)           # torso
b.box((0, 0.3, 1.32), (0.3, 0.02, 0.18), WHITE)                                  # POLICE back plate
b.box((0, 0.3, 1.32), (0.26, 0.022, 0.06), NAVY_D)
b.limb((0, 0.03, 1.55), (0, -0.04, 1.66), 0.1, 0.09, UNI_D, 8)                  # neck
b.blob((0, -0.07, 1.82), 0.28, WHITE, 12, 7, sx=1.0, sy=1.1, sz=0.98)            # helmet
b.blob((0, -0.29, 1.79), 0.17, TEAL, 10, 6, sx=1.12, sy=0.5, sz=0.6)             # visor
b.box((0, -0.18, 1.94), (0.16, 0.12, 0.03), YEL, tilt=0.4)                       # hi-vis stripe
for s in (1, -1):
    b.limb((s * 0.24, 0.02, 1.5), (s * 0.31, -0.58, 1.12), 0.082, 0.066, UNI, 8)  # arm to the grip
    b.blob((s * 0.25, 0.0, 1.52), 0.095, YEL, 8, 5)                              # shoulder patch
    b.blob((s * 0.31, -0.6, 1.12), 0.07, BLACK, 8, 5)                            # glove
    b.limb((s * 0.18, 0.4, 0.98), (s * 0.3, -0.1, 0.84), 0.11, 0.09, UNI_D, 8)  # thigh
    b.limb((s * 0.3, -0.1, 0.84), (s * 0.31, 0.04, 0.5), 0.085, 0.075, UNI_D, 8)  # shin
    b.box((s * 0.31, -0.0, 0.43), (0.13, 0.32, 0.14), BLACK)                     # boot
# the taser housing on the front fairing
b.limb((0, -0.86, 0.62), (0, -1.1, 0.58), 0.06, 0.04, CHROME, 8)
b.blob((0, -0.9, 0.8), 0.2, WHITE, 10, 6, sx=1.0, sy=0.9, sz=0.7)
b.to_object("body", (0, 0, 0), lean)

# ---------------------------------------------------------------------------------------------------------- front fork (steers)
fork = bpy.data.objects.new("fork", None)
bpy.context.collection.objects.link(fork)
fork.parent = lean
fork.location = HEAD_P
o = (-HEAD_P[0], -HEAD_P[1], -HEAD_P[2])
fk = Mesh()
for s in (1, -1):
    fk.limb((s * 0.1, -0.62, 1.0), (s * 0.1, -0.8, 0.42), 0.032, 0.028, CHROME, 6, o=o)  # fork legs
fk.limb((-0.36, -0.6, 1.14), (0.36, -0.6, 1.14), 0.018, 0.018, CHROME, 6, o=o)         # handlebar
for s in (1, -1):
    fk.limb((s * 0.3, -0.6, 1.14), (s * 0.4, -0.62, 1.14), 0.03, 0.03, BLACK, 6, o=o)  # grips
    fk.limb((s * 0.3, -0.62, 1.14), (s * 0.36, -0.7, 1.32), 0.012, 0.012, CHROME, 4, o=o)  # mirror stalk
    fk.blob((s * 0.37, -0.71, 1.34), 0.05, NAVY, 8, 4, sx=1.3, sz=0.8, o=o)
fk.blob((0, -0.78, 0.94), 0.3, WHITE, 12, 7, sx=0.9, sy=0.8, sz=0.85, o=o)               # fairing
fk.box((0, -0.62, 1.22), (0.3, 0.025, 0.24), TEAL, tilt=0.55, o=o)                       # windscreen
fk.blob((0, -0.8, 0.6), 0.26, WHITE, 10, 6, sx=0.38, sy=1.05, sz=0.6, o=o)               # front fender
fk.to_object("fork_mesh", (0, 0, 0), fork)

# ---------------------------------------------------------------------------------------------------------- wheels
def wheel(name, axle, parent, base):
    w = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(w)
    w.parent = parent
    w.location = (axle[0] - base[0], axle[1] - base[1], axle[2] - base[2])
    m = Mesh()
    m.torus((0, 0, 0), 0.335, 0.08, TYRE, 22, 8)
    m.limb((-0.045, 0, 0), (0.045, 0, 0), 0.27, 0.27, CHROME, 18)
    m.limb((-0.05, 0, 0), (0.05, 0, 0), 0.06, 0.06, NAVY_D, 10)
    for k in range(8):
        a = math.pi * k / 4
        m.limb((0, 0, 0), (0, 0.26 * math.cos(a), 0.26 * math.sin(a)), 0.014, 0.014, NAVY_D, 4)
    m.to_object(name + "_mesh", (0, 0, 0), w)
    return w

wheel("wheel_F", AX_F, fork, HEAD_P)
wheel("wheel_R", AX_R, lean, (0, 0, 0))

# ---------------------------------------------------------------------------------------------------------- lamps (emissive in the game)
def lamp(name, pos, r, colour, parent=lean, base=(0, 0, 0), sx=1.0, sy=1.0, sz=1.0):
    m = Mesh()
    m.blob((0, 0, 0), r, colour, 10, 6, sx=sx, sy=sy, sz=sz)
    return m.to_object(name, (pos[0] - base[0], pos[1] - base[1], pos[2] - base[2]), parent)

lamp("lamp_FL", (0.2, -0.93, 0.98), 0.05, BLUE, fork, HEAD_P, sx=1.3)
lamp("lamp_FR", (-0.2, -0.93, 0.98), 0.05, RED, fork, HEAD_P, sx=1.3)
lamp("lamp_RL", (0.3, 1.0, 1.56), 0.075, BLUE)
lamp("lamp_RR", (-0.3, 1.0, 1.56), 0.075, RED)
lamp("lamp_headL", (0.09, -0.99, 0.94), 0.06, HEAD, fork, HEAD_P)
lamp("lamp_headR", (-0.09, -0.99, 0.94), 0.06, HEAD, fork, HEAD_P)
lamp("lamp_taser", (0.0, -1.14, 0.58), 0.06, CYAN)
tip = bpy.data.objects.new("taser_tip", None)
bpy.context.collection.objects.link(tip)
tip.parent = lean
tip.location = (0, -1.16, 0.58)

# ---------------------------------------------------------------------------------------------------------- export
bpy.ops.object.select_all(action="DESELECT")
for ob in bpy.data.objects:
    ob.select_set(True)
path = os.path.join(OUT_DIR, "bike.glb")
rna = bpy.ops.export_scene.gltf.get_rna_type().properties
kw = dict(filepath=path, export_format="GLB", export_yup=True, export_apply=True, use_selection=True, export_animations=False, export_cameras=False,
          export_lights=False, export_materials="EXPORT", export_vertex_color="NAME", export_vertex_color_name="Col", export_all_vertex_colors=False, export_draco_mesh_compression_enable=False)
bpy.ops.export_scene.gltf(**{k: v for k, v in kw.items() if k in rna})
tris = sum(len(p.vertices) - 2 for ob in bpy.data.objects if ob.type == "MESH" for p in ob.data.polygons)
print(f"bike: {tris} tris, {round(os.path.getsize(path) / 1024)} kB -> {path}")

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
    tgt = Vector((0, 0, 0.95))
    for name, d, dist in (("front34", (-0.8, -1.0, 0.2), 5.2), ("side", (1.0, 0.0, 0.05), 5.6)):
        pos = tgt + Vector(d).normalized() * dist
        cam.location = pos
        cam.rotation_euler = (tgt - pos).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(PREVIEW, f"bike_{name}.png")
        bpy.ops.render.render(write_still=True)
