"""
Shared Blender helpers for the vertex-coloured prop and character builders (build_props.py, build_peds.py): a bmesh builder with
per-corner colours (lathes, boxes, tubes, ellipsoids), glTF export with vertex colours, and a preview renderer.

Colours are authored as sRGB hex. Blender's glTF exporter linearises vertex colours itself, so the values stored in the colour
attribute must stay sRGB-encoded (converting here as well would darken everything twice).
"""
import bpy
import bmesh
import math
import os
import random

from mathutils import Vector


def hexc(h):
    """Authored sRGB hex -> the value stored in the colour attribute. Blender's glTF exporter linearises vertex colours itself
    (sRGB -> linear), so the stored values must stay sRGB-encoded; converting here as well would darken every prop twice."""
    h = h.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    return (r, g, b, 1.0)


class Prop:
    """A bmesh with a per-corner colour layer; every helper adds coloured faces."""

    def __init__(self, pid):
        self.pid = pid
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.color.new("Col")

    def vert(self, x, y, z):
        return self.bm.verts.new((x, y, z))

    def face(self, verts, colour):
        try:
            f = self.bm.faces.new(verts)
        except ValueError:
            return None  # duplicate face (degenerate profile row)
        c = hexc(colour) if isinstance(colour, str) else colour
        for loop in f.loops:
            loop[self.col] = c
        return f

    # --- solids of revolution around the vertical axis through (x, y)
    def lathe(self, profile, segs, colour, x=0.0, y=0.0, a0=0.0, a1=2 * math.pi, sxy=(1.0, 1.0), close=True, jitter=None):
        """profile: [(r, z), ...] going up the outside (bottom to top, dome last). colour: hex or a list per profile row or a
        function (row, segment) -> hex. a0..a1: angular range (partial revolution makes curved strips)."""
        n = len(profile)
        full = abs((a1 - a0) - 2 * math.pi) < 1e-6
        cols = segs if full else segs + 1
        rings = []
        for r, z in profile:
            if r < 1e-6:
                rings.append([self.vert(x, y, z)] * cols)
            else:
                ring = []
                for k in range(cols):
                    a = a0 + (a1 - a0) * k / segs
                    ring.append(self.vert(x + r * math.cos(a) * sxy[0], y + r * math.sin(a) * sxy[1], z))
                rings.append(ring)
        for i in range(n - 1):
            for k in range(segs):
                k2 = (k + 1) % cols if full else k + 1
                a, b, c, d = rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]
                if callable(colour):
                    col = colour(i, k)
                elif isinstance(colour, (list, tuple)):
                    col = colour[i]
                else:
                    col = colour
                # collapse the repeated vertices of a pole into a triangle
                uniq = []
                for v in (a, b, c, d):
                    if v not in uniq:
                        uniq.append(v)
                if len(uniq) >= 3:
                    self.face(uniq, col)
        return self

    def box(self, cx, cy, cz, sx, sy, sz, colour, rot=0.0, tilt=0.0):
        """Axis-aligned box (optionally rotated about Z by `rot`, and about its own X axis by `tilt`)."""
        pts = []
        for dx in (-0.5, 0.5):
            for dy in (-0.5, 0.5):
                for dz in (-0.5, 0.5):
                    p = Vector((dx * sx, dy * sy, dz * sz))
                    if tilt:
                        ct, st = math.cos(tilt), math.sin(tilt)
                        p = Vector((p.x, p.y * ct - p.z * st, p.y * st + p.z * ct))
                    cr, sr = math.cos(rot), math.sin(rot)
                    p = Vector((p.x * cr - p.y * sr, p.x * sr + p.y * cr, p.z))
                    pts.append(self.vert(cx + p.x, cy + p.y, cz + p.z))
        # index = dx*4 + dy*2 + dz  (0 = negative side)
        def i(dx, dy, dz):
            return pts[dx * 4 + dy * 2 + dz]
        cols = colour if isinstance(colour, (list, tuple)) else [colour] * 6
        self.face([i(0, 0, 0), i(0, 1, 0), i(1, 1, 0), i(1, 0, 0)], cols[0])  # bottom (-z)
        self.face([i(0, 0, 1), i(1, 0, 1), i(1, 1, 1), i(0, 1, 1)], cols[1])  # top (+z)
        self.face([i(0, 0, 0), i(1, 0, 0), i(1, 0, 1), i(0, 0, 1)], cols[2])  # -y
        self.face([i(0, 1, 0), i(0, 1, 1), i(1, 1, 1), i(1, 1, 0)], cols[3])  # +y
        self.face([i(0, 0, 0), i(0, 0, 1), i(0, 1, 1), i(0, 1, 0)], cols[4])  # -x
        self.face([i(1, 0, 0), i(1, 1, 0), i(1, 1, 1), i(1, 0, 1)], cols[5])  # +x
        return self

    def prism(self, cx, cy, z0, z1, r, sides, colour, rot=0.0):
        """Regular prism (balusters): `sides` side faces plus both caps."""
        return self.lathe([(r, z0), (r, z1), (0, z1)], sides, colour, x=cx, y=cy, a0=rot, a1=rot + 2 * math.pi)

    def tube(self, pts, r, colour, sides=4, caps=True):
        """Square-ish tube along a polyline (wrought-iron posts, branches)."""
        pts = [Vector(p) for p in pts]
        rings = []
        for i, p in enumerate(pts):
            t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            ref = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
            nrm = t.cross(ref).normalized()
            bin_ = t.cross(nrm).normalized()
            rings.append([self.vert(*(p + (math.cos(a) * nrm + math.sin(a) * bin_) * r)) for a in (math.pi / sides + 2 * math.pi * k / sides for k in range(sides))])
        for i in range(len(pts) - 1):
            for k in range(sides):
                k2 = (k + 1) % sides
                self.face([rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]], colour)
        if caps:
            self.face(list(reversed(rings[0])), colour)
            self.face(rings[-1], colour)
        return self

    def quad(self, p0, p1, p2, p3, colour):
        return self.face([self.vert(*p) for p in (p0, p1, p2, p3)], colour)

    def blob(self, cx, cy, cz, rx, ry, rz, segs, rings, colour):
        """Low-poly ellipsoid (globes, crown lumps)."""
        prof = []
        for j in range(rings + 1):
            phi = -math.pi / 2 + math.pi * j / rings
            prof.append((max(0.0, math.cos(phi)), math.sin(phi)))
        prof = [(p[0] * rx if p[0] > 1e-6 else 0.0, cz + p[1] * rz) for p in prof]
        return self.lathe(prof, segs, colour, x=cx, y=cy, sxy=(1.0, ry / rx if rx else 1.0))

    # ---------------------------------------------------------------------------------------- finish
    def to_object(self, smooth_angle=40.0):
        bm = self.bm
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bm.normal_update()
        thr = math.radians(smooth_angle)
        for f in bm.faces:
            f.smooth = True
        for e in bm.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thr:
                e.smooth = False
        me = bpy.data.meshes.new(f"prop_{self.pid}_mesh")
        bm.to_mesh(me)
        bm.free()
        for ca in me.color_attributes:
            me.color_attributes.active_color = ca
            me.color_attributes.render_color_index = list(me.color_attributes).index(ca)
        obj = bpy.data.objects.new(f"prop_{self.pid}", me)
        bpy.context.collection.objects.link(obj)
        return obj


def tri_count(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def export_glb(path):
    rna = bpy.ops.export_scene.gltf.get_rna_type().properties
    kwargs = dict(filepath=path, export_format="GLB", export_yup=True, export_apply=True, use_selection=True,
                  export_animations=False, export_cameras=False, export_lights=False, export_materials="NONE",
                  export_vertex_color="ACTIVE", export_draco_mesh_compression_enable=False)
    kwargs = {k: v for k, v in kwargs.items() if k in rna}
    bpy.ops.export_scene.gltf(**kwargs)


def render_preview(obj, pid, preview_dir, distance_scale=2.6, target_z=0.48):
    scene = bpy.context.scene
    for engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "BLENDER_WORKBENCH"):
        try:
            scene.render.engine = engine
            break
        except TypeError:
            continue
    scene.render.resolution_x, scene.render.resolution_y = 640, 640
    try:
        scene.view_settings.view_transform = "Standard"
    except TypeError:
        pass
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.62, 0.7, 0.8, 1)
    scene.world = world
    mat = bpy.data.materials.new("preview")
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    attr = mat.node_tree.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "Col"
    gamma = mat.node_tree.nodes.new("ShaderNodeGamma")  # the attribute holds sRGB values (the exporter linearises them); the preview needs linear
    gamma.inputs["Gamma"].default_value = 2.2
    mat.node_tree.links.new(attr.outputs["Color"], gamma.inputs["Color"])
    mat.node_tree.links.new(gamma.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.8
    obj.data.materials.append(mat)
    ground = bpy.data.objects.new("ground", bpy.data.meshes.new("g"))
    gm = bmesh.new()
    bmesh.ops.create_grid(gm, x_segments=1, y_segments=1, size=14)
    gm.to_mesh(ground.data)
    gm.free()
    bpy.context.collection.objects.link(ground)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 4.0
    sun.rotation_euler = (math.radians(50), math.radians(5), math.radians(-40))
    bpy.context.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = 50
    bpy.context.collection.objects.link(cam)
    scene.camera = cam
    h = max(v.co.z for v in obj.data.vertices)
    w = max(max(abs(v.co.x) for v in obj.data.vertices), max(abs(v.co.y) for v in obj.data.vertices))
    dist = max(h, w * 1.6) * distance_scale
    target = Vector((0, 0, h * target_z))
    for name, d in {"front34": (0.7, -1.0, 0.25), "side": (1.0, 0.0, 0.12)}.items():
        pos = target + Vector(d).normalized() * dist
        cam.location = pos
        cam.rotation_euler = (target - pos).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(preview_dir, f"{pid}_{name}.png")
        bpy.ops.render.render(write_still=True)

