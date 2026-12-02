#!/usr/bin/env python3
"""Cuts each three-line voice take (assets/voices/raw/<category>.<tier>.<half>.mp3) into one mp3 per line
(apps/game/public/audio/shouts/<category>.<tier>.<index>.mp3, index 0-2 from half 0 and 3-5 from half 1).
The lines are separated by the longest silences in the take, so no per-word timing is needed.
  python3 tools/voices/cut-shouts.py [--check]
"""
import re, subprocess, sys, os, glob, json

root = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
raw = os.path.join(root, 'assets/voices/raw')
out = os.path.join(root, 'apps/game/public/audio/shouts')
os.makedirs(out, exist_ok=True)

def duration(f):
    r = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], capture_output=True, text=True)
    return float(r.stdout.strip())

def silences(f):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-i', f, '-af', 'silencedetect=noise=-38dB:d=0.2', '-f', 'null', '-'], capture_output=True, text=True)
    starts = [float(x) for x in re.findall(r'silence_start: ([0-9.]+)', r.stderr)]
    ends = [(float(a), float(b)) for a, b in re.findall(r'silence_end: ([0-9.]+) \| silence_duration: ([0-9.]+)', r.stderr)]
    return [(e - d, e) for e, d in ends]

report = {}
# exact line starts from the text-to-speech word timestamps (assets/voices/cuts.json: key -> the two cut times in seconds);
# a take that is not listed falls back to the two longest silences, which is less reliable
cuts_file = os.path.join(root, 'assets/voices/cuts.json')
known = json.load(open(cuts_file)) if os.path.exists(cuts_file) else {}
for f in sorted(glob.glob(os.path.join(raw, '*.mp3'))):
    key = os.path.basename(f)[:-4]  # bystander.family.0
    cat, tier, half = key.split('.')
    total = duration(f)
    if key in known:
        cuts = known[key]
    else:
        gaps = [g for g in silences(f) if g[0] > 0.3 and g[1] < total - 0.05]  # inside the take, not the lead-in or the tail
        gaps.sort(key=lambda g: g[1] - g[0], reverse=True)
        cuts = sorted(((a + b) / 2) for a, b in gaps[:2])
    if len(cuts) != 2:
        print('!!', key, 'found', len(cuts), 'line breaks'); continue
    bounds = [0.0] + cuts + [total]
    for i in range(3):
        idx = int(half) * 3 + i
        dst = os.path.join(out, f'{cat}.{tier}.{idx}.mp3')
        # trim the silence at both ends, keep a short tail, mono 64 kbit/s
        af = 'silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.03,areverse,silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.12,areverse'
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f, '-ss', f'{bounds[i]:.3f}', '-to', f'{bounds[i + 1]:.3f}', '-af', af, '-ac', '1', '-b:a', '64k', dst], check=True)
        report[f'{cat}.{tier}.{idx}'] = round(duration(dst), 2)
print(json.dumps(report))
