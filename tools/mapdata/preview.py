#!/usr/bin/env python3
"""Debug render of the baked map (hillshade + cover + roads). Usage: preview.py out.png [x0 z0 x1 z1 scale]"""
import json, os, pickle, sys
import numpy as np
from PIL import Image, ImageDraw
H = os.path.dirname(os.path.abspath(__file__)); M = os.path.join(H, "..", "..", "public", "map")
d = pickle.load(open(os.path.join(H, ".cache", "debug.pkl"), "rb")); h, c = d["hgt"], d["cover"]
PAL = np.array([(172,178,120),(150,176,104),(62,98,52),(110,134,74),(196,184,122),(158,180,98),(140,150,70),(132,164,82),(70,120,160),(98,130,96),(170,164,150),(214,200,160),(176,172,166),(120,176,92),(120,150,100),(90,170,90),(130,130,134),(180,160,130),(146,166,96),(140,130,120),(90,90,94),(190,180,170),(180,160,120),(150,90,70)], float)
X0, Z0 = -4730, -2740
box_ = [float(v) for v in sys.argv[2:6]] if len(sys.argv) > 5 else [X0, Z0, X0 + 9920, Z0 + 8320]
sc = float(sys.argv[6]) if len(sys.argv) > 6 else 0.2
gy, gx = np.gradient(h, 5); sh = np.clip(0.75 + (gx * -0.7 + gy * -0.7) * 1.6 * -1, 0.35, 1.3)[:-1, :-1]
a = np.clip(PAL[c] * sh[..., None], 0, 255).astype(np.uint8)
i = [int((box_[0]-X0)/5), int((box_[1]-Z0)/5), int((box_[2]-X0)/5), int((box_[3]-Z0)/5)]
im = Image.fromarray(a[i[1]:i[3], i[0]:i[2]]).resize((int((box_[2]-box_[0])*sc), int((box_[3]-box_[1])*sc)), 1)
dr = ImageDraw.Draw(im); P = lambda f: [((f[k]/10-box_[0])*sc, (f[k+1]/10-box_[1])*sc) for k in range(0, len(f), 2)]
for b in json.load(open(os.path.join(M, "buildings.json")))["list"]: dr.polygon(P(b[9]), fill=(176, 84, 62) if b[2] else (120, 120, 128))
for e in json.load(open(os.path.join(M, "roads.json")))["edges"]:
    col = (60,60,66) if e[2] == 20 else (240,150,60) if e[2] <= 1 else (250,220,120) if e[2] <= 6 else (245,245,245) if e[2] <= 10 else (150,110,70)
    dr.line(P(e[8]), fill=(230,40,40) if e[4] & 4 else col, width=max(1, int(e[3]/10*sc)))
im.save(sys.argv[1])
