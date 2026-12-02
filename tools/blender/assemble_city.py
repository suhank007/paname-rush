"""
Assembles the Open Paris city tiles (tools/city/build.ts output) into one Blender scene, lights it and renders aerial views.

Run:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/blender/assemble_city.py -- \
      --glb data/city/glb/pilot --out data/city/paris_pilot.blend --preview <dir> [--tiles "-3,-5;-2,-5"] [--views "name:x,y,z:tx,ty,tz;..."] [--save]

Frame: Blender +X east, +Y north, +Z up, 1 unit = 1 m, origin at Notre-Dame (km 0). Buildings, terrain with the aerial photograph, water,
bridge decks. Data: IGN BD TOPO / BD ORTHO / RGE ALTI under Licence Ouverte 2.0 (see the glTF asset copyright).
"""
import bpy
import json
import math
import os
import sys

from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


GLB_DIR = os.path.abspath(arg("--glb", "data/city/glb/pilot"))
OUT = arg("--out")
PREVIEW = os.path.abspath(arg("--preview")) if arg("--preview") else None
TILES = arg("--tiles")
VIEWS = arg("--views")
RES = int(arg("--res", "1600"))
LM_DIR = os.path.abspath(arg("--landmarks", "assets/generated/landmarks"))
WITH_LANDMARKS = "--no-landmarks" not in argv

manifest = json.load(open(os.path.join(GLB_DIR, "manifest.json")))
wanted = None
if TILES:
    wanted = {tuple(int(v) for v in t.split(",")) for t in TILES.split(";")}

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

n = 0
for t in manifest["tiles"]:
    if wanted and (t["tx"], t["tz"]) not in wanted:
        continue
    bpy.ops.import_scene.gltf(filepath=os.path.join(GLB_DIR, t["file"]))
    n += 1
print(f"IMPORTED {n} tiles")

# hero landmarks (the game's Blender models) where BD TOPO only has extruded blocks; positions come from build.ts via the manifest
placed = 0
for lm in manifest.get("landmarks", []) if WITH_LANDMARKS else []:
    path = os.path.join(LM_DIR, lm["model"])
    if not os.path.exists(path):
        print("LANDMARK MISSING", path)
        continue
    x, y, z = lm["pos"]  # city frame: x east, y up, z south
    if wanted and not any(abs(x - (tx * 500 + 250)) < 700 and abs(z - (tz * 500 + 250)) < 700 for tx, tz in wanted):
        continue
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    fresh = [o for o in bpy.data.objects if o not in before]
    holder = bpy.data.objects.new("lm_" + lm["id"], None)
    holder.location = (x, -z, y)
    holder.rotation_euler = (0.0, 0.0, lm["rotY"])  # three.js rotation.y about up == Blender rotation about +Z
    bpy.context.collection.objects.link(holder)
    for o in fresh:
        if o.parent is None:
            o.parent = holder
        if o.name.lower().startswith("collider"):
            o.hide_render = True
            o.hide_viewport = True
    placed += 1
print(f"PLACED {placed} landmarks")

# one shared wall material (each tile GLB carries its own copy of the same facade texture)
shared = {}
for obj in bpy.data.objects:
    if obj.type != "MESH":
        continue
    for slot in obj.material_slots:
        m = slot.material
        if m and m.name.startswith("walls"):
            shared.setdefault("walls", m)
            slot.material = shared["walls"]
for m in list(bpy.data.materials):
    if m.users == 0:
        bpy.data.materials.remove(m)

# sky and sun
world = bpy.data.worlds.new("sky")
world.use_nodes = True
bg = next(nd for nd in world.node_tree.nodes if nd.type == "BACKGROUND")
bg.inputs["Color"].default_value = (0.52, 0.66, 0.86, 1)
bg.inputs["Strength"].default_value = 1.1
scene.world = world
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy = 3.2
sun.data.angle = math.radians(2.5)
sun.rotation_euler = (math.radians(52), math.radians(0), math.radians(-35))
bpy.context.collection.objects.link(sun)

scene.render.resolution_x, scene.render.resolution_y = RES, int(RES * 9 / 16)
for engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
    try:
        scene.render.engine = engine
        break
    except TypeError:
        continue
try:
    scene.view_settings.view_transform = "Standard"
except TypeError:
    pass

cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
cam.data.lens = 32
cam.data.clip_end = 20000
bpy.context.collection.objects.link(cam)
scene.camera = cam


def look(name, pos, target):
    cam.location = Vector(pos)
    cam.rotation_euler = (Vector(target) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
    if PREVIEW:
        os.makedirs(PREVIEW, exist_ok=True)
        scene.render.filepath = os.path.join(PREVIEW, f"{name}.png")
        bpy.ops.render.render(write_still=True)
        print("RENDERED", name)


if VIEWS:
    for v in VIEWS.split(";"):
        name, p, t = v.split(":")
        look(name, [float(c) for c in p.split(",")], [float(c) for c in t.split(",")])
elif wanted:
    # default: an aerial view of the first requested tile from the south-west
    tx, tz = sorted(wanted)[0]
    cx, cy = tx * 500 + 250, -(tz * 500 + 250)  # Blender y = -glTF z
    look("tile_aerial", (cx - 420, cy - 520, 330), (cx, cy, 40))

if OUT and "--save" in argv:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(OUT))
    print("SAVED", OUT)
