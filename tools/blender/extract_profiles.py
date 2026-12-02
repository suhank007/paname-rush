"""
Traces the silhouettes of the owner's six-view reference sheets (Cars models/Blender images/*.png) and writes tools/blender/car_profiles.json:
for each car the side profile (roof/bonnet line and underbody height along the length) and the plan profile (half width along the length), in metres.

Run (Blender's Python has numpy):
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python tools/blender/extract_profiles.py -- [--preview <dir>]

The sheets are 1672x941 clay renders: top row front / rear / side, bottom row plan view. Backgrounds are flat light grey, so a colour-distance mask,
an opening (removes the thin horizontal guide lines) and the largest connected blob give a clean silhouette.
"""
import bpy
import json
import math
import os
import sys
from collections import deque

import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SHEETS = os.path.join(ROOT, "Cars models", "Blender images")
PREVIEW = argv[argv.index("--preview") + 1] if "--preview" in argv else None

# id: (file, real length, width, overall height in metres). The generated sheets are a little chunky, so each axis is scaled to the real car.
CARS = {
    "daytona": ("1969 Charger Daytona six-view clay study-5.png", 5.82, 1.95, 1.51),
    "chevelle": ("1970 Chevelle SS six-view reference-2.png", 4.97, 1.90, 1.33),
    "charger": ("Six-view 1970 Dodge Charger R_T-3.png", 5.28, 1.95, 1.35),
    "eclipse": ("Stock 1995 Mitsubishi Eclipse GSX study-6.png", 4.39, 1.73, 1.30),
    "evo": ("Stock Mitsubishi Evo VII six-view reference-1.png", 4.35, 1.76, 1.45),
    "r34": ("Stock R34 GT-R six-view reference-7.png", 4.60, 1.785, 1.36),
    "supra": ("Toyota Supra MK4 Six-View Reference Plate-4.png", 4.51, 1.81, 1.27),
    # the owner's police sheets (folder "Police ", with its trailing space); heights include the roof light bar
    "patrol_hatch": ("Police /Six-view Peugeot 308 patrol turnaround-4.png", 4.25, 1.80, 1.56),
    "patrol_estate": ("Police /French patrol wagon six-view clay turnaround-1.png", 4.63, 1.81, 1.55),
    "patrol_suv": ("Police /Fictional French patrol SUV turnaround-2.png", 4.64, 1.84, 1.75),
}
SIDE_BOX = (832, 60, 1672, 420)
PLAN_BOX = (0, 500, 640, 880)
FRONT_BOX = (0, 60, 440, 420)


def load(path):
    img = bpy.data.images.load(path)
    w, h = img.size
    arr = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(arr)
    arr = arr.reshape(h, w, 4)[::-1]  # top-down rows
    bpy.data.images.remove(img)
    return arr[..., :3]


def box_filter(mask, r, mode):
    """Erosion (min) or dilation (max) with a (2r+1) square, separable."""
    out = mask
    for axis in (0, 1):
        acc = out.copy()
        for s in range(1, r + 1):
            a = np.roll(out, s, axis=axis)
            b = np.roll(out, -s, axis=axis)
            acc = (acc & a & b) if mode == "min" else (acc | a | b)
        out = acc
    return out


def largest_blob(mask):
    h, w = mask.shape
    seen = np.zeros_like(mask, dtype=bool)
    best = None
    for y0 in range(0, h, 7):
        for x0 in range(0, w, 7):
            if not mask[y0, x0] or seen[y0, x0]:
                continue
            comp = []
            dq = deque([(y0, x0)])
            seen[y0, x0] = True
            while dq:
                y, x = dq.popleft()
                comp.append((y, x))
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < h and 0 <= xx < w and mask[yy, xx] and not seen[yy, xx]:
                        seen[yy, xx] = True
                        dq.append((yy, xx))
            if best is None or len(comp) > len(best):
                best = comp
    out = np.zeros_like(mask)
    for y, x in best:
        out[y, x] = True
    return out


def silhouette(rgb, box, thresh=0.085):
    x0, y0, x1, y1 = box
    crop = rgb[y0:y1, x0:x1]
    lum = crop.mean(axis=2)
    # background: the brightest mode of the crop border
    border = np.concatenate([lum[:6].ravel(), lum[-6:].ravel(), lum[:, :6].ravel(), lum[:, -6:].ravel()])
    bg = float(np.median(border))
    mask = np.abs(lum - bg) > thresh
    mask = box_filter(box_filter(mask, 2, "min"), 2, "max")  # opening: drops 1-3 px guide lines
    mask = largest_blob(mask)
    return mask


def profile(mask):
    h, w = mask.shape
    cols = np.where(mask.any(axis=0))[0]
    x0, x1 = int(cols[0]), int(cols[-1])
    top = np.full(w, np.nan)
    bot = np.full(w, np.nan)
    for x in range(x0, x1 + 1):
        ys = np.where(mask[:, x])[0]
        if len(ys):
            top[x], bot[x] = ys[0], ys[-1]
    return x0, x1, top, bot


def median_filter(a, k):
    out = a.copy()
    n = len(a)
    for i in range(n):
        lo, hi = max(0, i - k), min(n, i + k + 1)
        out[i] = np.nanmedian(a[lo:hi])
    return out


def save_mask(mask, path):
    img = bpy.data.images.new("m", mask.shape[1], mask.shape[0])
    px = np.ones((mask.shape[0], mask.shape[1], 4), dtype=np.float32)
    px[..., :3] = np.where(mask[..., None], 0.1, 0.95)
    img.pixels.foreach_set(px[::-1].ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


def main():
    out = {}
    N = 96
    for cid, (fname, length_m, width_m, height_m) in CARS.items():
        rgb = load(os.path.join(SHEETS, fname))
        side = silhouette(rgb, SIDE_BOX)
        plan = silhouette(rgb, PLAN_BOX)
        sx0, sx1, top, bot = profile(side)
        px0, px1, ptop, pbot = profile(plan)
        scale = length_m / (sx1 - sx0 + 1)  # metres per pixel along the length
        ground = np.nanmax(bot)
        vscale = height_m / (ground - np.nanmin(top) + 1)  # metres per pixel in height
        xs = np.linspace(0, 1, N)
        sidx = sx0 + xs * (sx1 - sx0)
        pidx = px0 + xs * (px1 - px0)
        s_top = np.interp(sidx, np.arange(len(top)), np.nan_to_num(top, nan=ground))
        s_bot = np.interp(sidx, np.arange(len(bot)), np.nan_to_num(bot, nan=ground))
        hw_raw = (pbot - ptop + 1) / 2.0
        hw = median_filter(hw_raw, 6)
        pscale = (width_m / 2.0) / float(np.nanmax(hw))  # metres per pixel across
        p_hw = np.interp(pidx, np.arange(len(hw)), np.nan_to_num(hw, nan=0.0))
        p_hw_max = np.interp(pidx, np.arange(len(hw_raw)), np.nan_to_num(hw_raw, nan=0.0))
        # wheels: columns whose underside reaches the ground line form two clusters; the chord at a known depth gives the radius
        near = np.where(np.nan_to_num(bot, nan=0) >= ground - 3)[0]
        groups = np.split(near, np.where(np.diff(near) > 12)[0] + 1)
        wheels = []
        for g in groups:
            if len(g) < 6:
                continue
            d = 14.0
            chord = np.where(np.nan_to_num(bot, nan=0)[g[0] - 40:g[-1] + 40] >= ground - d)[0]
            half = (chord[-1] - chord[0]) / 2.0
            r_px = (half * half + d * d) / (2 * d)
            cx = g[0] - 40 + (chord[0] + chord[-1]) / 2.0
            wheels.append({"x": round(float((cx - sx0) * scale), 3), "r": round(float(r_px * vscale), 3)})
        out[cid] = {
            "length": length_m,
            "height": height_m,
            "width": width_m,
            "x": [round(float(v), 4) for v in xs * length_m],
            "top": [round(float((ground - v) * vscale), 4) for v in s_top],
            "bot": [round(float((ground - v) * vscale), 4) for v in s_bot],
            "hw": [round(float(v * pscale), 4) for v in p_hw],
            "hw_max": [round(float(v * pscale), 4) for v in p_hw_max],
            "wheels": wheels,
        }
        print(f"{cid}: L {length_m} W {width_m} H {height_m}  wheels {wheels}  roof-front-rear x@max-top {out[cid]['x'][int(np.argmax(out[cid]['top']))]}")
        if PREVIEW:
            os.makedirs(PREVIEW, exist_ok=True)
            save_mask(side, os.path.join(PREVIEW, f"{cid}_side_mask.png"))
            save_mask(plan, os.path.join(PREVIEW, f"{cid}_plan_mask.png"))
    path = os.path.join(ROOT, "tools", "blender", "car_profiles.json")
    json.dump(out, open(path, "w"))
    print("wrote", path)


main()
