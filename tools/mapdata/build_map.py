#!/usr/bin/env python3
"""Bake raw OSM + elevation data into the compact files the game loads.

World frame: metres, 1:1 scale. x = east, z = south, origin = Fő tér.
Outputs (public/map/):
  terrain.png   5 m grid; R,G = height high/low byte in 2 cm units, B = land cover class
  horizon.png   40 km surround on a 250 m grid; R,G = height in dm
  roads.json    routable road / path / rail graph with bridge decks
  buildings.json footprints, roof rectangles, doors, addresses
  features.json water, barriers, trees, POIs, bus stops, power lines, pitches ...
"""
import glob
import gzip
import json
import math
import os
import pickle
import re
import xml.etree.ElementTree as ET
from collections import defaultdict

import numpy as np
import scipy.ndimage as ndi
import scipy.sparse as sp
import scipy.sparse.linalg as spl
from PIL import Image, ImageDraw
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import polygonize, unary_union
from shapely.strtree import STRtree

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, ".cache")
OUT = os.path.join(HERE, "..", "..", "public", "map")

LAT0, LON0 = 47.4743, 18.8235
KX = 111320.0 * math.cos(math.radians(LAT0))
KY = 111190.0
CELL = 5.0
CHUNK = 320.0
NCX, NCZ = 31, 26
X0, Z0 = -4730.0, -2740.0
W, H = NCX * CHUNK, NCZ * CHUNK
NX, NZ = int(W / CELL) + 1, int(H / CELL) + 1
rng = np.random.default_rng(2051)

# land cover classes (shared with src/world/cover.ts)
C = dict(open=0, garden=1, forest=2, scrub=3, farmland=4, meadow=5, vineyard=6, orchard=7, water=8, wetland=9,
         rock=10, sand=11, industrial=12, park=13, cemetery=14, pitch=15, parking=16, construction=17,
         allotments=18, ballast=19, road=20, plaza=21, path=22, building=23)

ROAD = {  # class: (id, width, smoothing, drivable, walkable, speed km/h)
    "motorway": (0, 11.5, 900, 1, 0, 130), "motorway_link": (1, 5.5, 200, 1, 0, 60),
    "trunk": (2, 9.0, 500, 1, 0, 90), "trunk_link": (3, 5.5, 200, 1, 0, 60),
    "primary": (4, 7.6, 160, 1, 1, 80), "secondary": (5, 7.0, 120, 1, 1, 50),
    "secondary_link": (5, 5.0, 120, 1, 1, 50), "tertiary": (6, 6.6, 70, 1, 1, 50),
    "unclassified": (7, 5.6, 60, 1, 1, 50), "residential": (8, 5.4, 45, 1, 1, 40),
    "living_street": (9, 5.0, 40, 1, 1, 20), "service": (10, 3.8, 30, 1, 1, 20),
    "track": (11, 2.8, 20, 0, 1, 20), "cycleway": (12, 2.6, 60, 0, 1, 20),
    "pedestrian": (13, 4.0, 30, 0, 1, 5), "footway": (14, 1.8, 15, 0, 1, 5),
    "path": (15, 1.3, 10, 0, 1, 5), "steps": (16, 1.8, 10, 0, 1, 5), "bridleway": (15, 1.6, 10, 0, 1, 5),
    "road": (8, 5.0, 40, 1, 1, 40),
}
RAIL_ID = 20
UNPAVED = {"ground", "gravel", "grass", "unpaved", "compacted", "fine_gravel", "dirt", "earth", "pebblestone",
           "rock", "sand", "mud", "wood"}


def xy(lat, lon):
    return ((lon - LON0) * KX, -(lat - LAT0) * KY)


def q(v):  # metres -> decimetres
    return int(round(v * 10))


def load():
    pk = os.path.join(CACHE, "merged.pkl")
    if os.path.exists(pk):
        return pickle.load(open(pk, "rb"))
    nodes, ways, rels = {}, {}, {}

    def tags(e):
        return {t.get("k"): t.get("v") for t in e if t.tag == "tag"}

    for f in sorted(glob.glob(os.path.join(CACHE, "m_*.osm"))):
        for _, e in ET.iterparse(f):
            if e.tag == "node":
                if e.get("lat"):
                    nodes[int(e.get("id"))] = (*xy(float(e.get("lat")), float(e.get("lon"))), tags(e))
                e.clear()
            elif e.tag == "way":
                ways[int(e.get("id"))] = ([int(x.get("ref")) for x in e if x.tag == "nd"], tags(e))
                e.clear()
            elif e.tag == "relation":
                rels[int(e.get("id"))] = (
                    [(m.get("type"), int(m.get("ref")), m.get("role")) for m in e if m.tag == "member"], tags(e))
                e.clear()
    pickle.dump((nodes, ways, rels), open(pk, "wb"))
    return nodes, ways, rels


NODES, WAYS, RELS = load()
WORLD = box(X0, Z0, X0 + W, Z0 + H)
print("osm", len(NODES), len(WAYS), len(RELS))


def way_pts(i):
    return [NODES[n][:2] for n in WAYS[i][0] if n in NODES]


# ---------------------------------------------------------------- areas (ways + multipolygons)
def rel_polys(members):
    outer, inner = [], []
    for t, ref, role in members:
        if t == "way" and ref in WAYS:
            p = way_pts(ref)
            if len(p) > 1:
                (inner if role == "inner" else outer).append(LineString(p))
    if not outer:
        return []
    polys = [p for p in polygonize(unary_union(outer))]
    if not polys:  # ring cut by the download window: close it against the world box
        try:
            polys = [p for p in polygonize(unary_union(outer + [WORLD.exterior]))]
            polys = [p for p in polys if p.area < 0.4 * WORLD.area]
        except Exception:
            polys = []
    holes = [p for p in polygonize(unary_union(inner))] if inner else []
    out = []
    for p in polys:
        for h in holes:
            if p.intersects(h):
                p = p.difference(h)
        out += [g for g in getattr(p, "geoms", [p]) if g.geom_type == "Polygon" and g.area > 1]
    return out


AREAS = []  # (tags, polygon)
used_outer = set()
for rid, (mem, t) in RELS.items():
    if t.get("type") == "multipolygon":
        for p in rel_polys(mem):
            AREAS.append((t, p))
for wid, (nd, t) in WAYS.items():
    if len(nd) > 3 and nd[0] == nd[-1] and t:
        p = way_pts(wid)
        if len(p) > 3:
            pg = Polygon(p)
            if not pg.is_valid:
                pg = pg.buffer(0)
            for g in getattr(pg, "geoms", [pg]):
                if g.geom_type == "Polygon" and g.area > 1:
                    AREAS.append((t, g))
AREAS = [(t, p) for t, p in AREAS if p.intersects(WORLD)]
print("areas", len(AREAS))

# ---------------------------------------------------------------- land cover raster
img = Image.new("L", (NX - 1, NZ - 1), 0)
drw = ImageDraw.Draw(img)


def px(pts):
    return [((x - X0) / CELL - 0.5, (z - Z0) / CELL - 0.5) for x, z in pts]


def fill(poly, cls):
    mask_holes = [r for r in poly.interiors]
    if mask_holes:
        m = Image.new("1", img.size, 0)
        d = ImageDraw.Draw(m)
        d.polygon(px(poly.exterior.coords), fill=1)
        for r in mask_holes:
            d.polygon(px(r.coords), fill=0)
        img.paste(cls, (0, 0), m)
    else:
        drw.polygon(px(poly.exterior.coords), fill=cls)


def cover_of(t):
    lu, na, le, am = t.get("landuse"), t.get("natural"), t.get("leisure"), t.get("amenity")
    if "building" in t or t.get("boundary") or t.get("type") == "boundary":
        return None
    m = {"forest": (3, "forest"), "meadow": (2, "meadow"), "farmland": (1, "farmland"), "vineyard": (3, "vineyard"),
         "orchard": (3, "orchard"), "farmyard": (3, "garden"), "industrial": (2, "industrial"),
         "commercial": (2, "industrial"), "retail": (2, "industrial"), "residential": (0, "garden"),
         "allotments": (0, "allotments"), "grass": (4, "park"), "village_green": (4, "park"),
         "construction": (2, "construction"), "brownfield": (2, "scrub"), "greenfield": (2, "meadow"),
         "quarry": (3, "sand"), "landfill": (3, "sand"), "cemetery": (4, "cemetery"), "religious": (3, "park"),
         "basin": (5, "water"), "aquaculture": (2, "wetland")}
    if lu in m:
        return m[lu]
    m = {"wood": (3, "forest"), "scrub": (4, "scrub"), "grassland": (3, "meadow"), "heath": (3, "meadow"),
         "water": (8, "water"), "wetland": (5, "wetland"), "mud": (5, "sand"), "bare_rock": (6, "rock"),
         "scree": (6, "rock"), "sand": (6, "sand"), "tree_group": (5, "forest")}
    if na in m:
        return m[na]
    m = {"park": (3, "park"), "garden": (3, "park"), "pitch": (7, "pitch"), "playground": (6, "park"),
         "track": (6, "pitch"), "sports_centre": (3, "park"), "dog_park": (3, "park")}
    if le in m:
        return m[le]
    if am == "grave_yard":
        return (4, "cemetery")
    if am == "parking":
        return (7, "parking")
    if t.get("highway") == "pedestrian" and t.get("area") == "yes":
        return (7, "plaza")
    return None


BUILDINGS = []
for t, p in AREAS:
    if "building" in t and p.area >= 6:
        BUILDINGS.append((t, p))
seen = set()
tmp = []
for t, p in BUILDINGS:  # tiles can deliver a multipolygon and its outline twice
    k = (round(p.centroid.x), round(p.centroid.y), round(p.area))
    if k not in seen:
        seen.add(k)
        tmp.append((t, p))
BUILDINGS = tmp
print("buildings", len(BUILDINGS))

# gardens grow around houses wherever no explicit land use says otherwise
house_pts = [p.centroid.buffer(26) for t, p in BUILDINGS if p.area < 400]
for g in getattr(unary_union(house_pts), "geoms", []):
    fill(g, C["garden"])
layers = sorted(((cover_of(t), p) for t, p in AREAS if cover_of(t)), key=lambda a: (a[0][0], -a[1].area))
garden_mask = np.array(img) == C["garden"]
for (pri, cls), p in layers:
    if pri == 0 and cls == "garden":
        # large admin-like residential polygons: only keep gardens near real houses, rest = open grass
        continue
    fill(p, C[cls])
cover = np.array(img)
allot = np.zeros_like(cover, bool)
for (pri, cls), p in layers:
    if cls == "allotments":
        im = Image.new("1", img.size, 0)
        ImageDraw.Draw(im).polygon(px(p.exterior.coords), fill=1)
        allot |= np.array(im)
cover[garden_mask & np.isin(cover, [C["meadow"], C["farmland"], C["open"], C["allotments"]])] = C["garden"]
cover[allot & (cover == C["open"])] = C["allotments"]

# ---------------------------------------------------------------- base elevation
dem = np.frombuffer(gzip.open(os.path.join(CACHE, "N47E018.hgt.gz")).read(), ">i2").astype(np.float32)
nd_ = int(math.sqrt(dem.size))
dem = dem.reshape(nd_, nd_)
gx = X0 + np.arange(NX) * CELL
gz = Z0 + np.arange(NZ) * CELL


def dem_at(x, z, src):
    lat = LAT0 - np.asarray(z) / KY
    lon = LON0 + np.asarray(x) / KX
    return ndi.map_coordinates(src, [(48 - lat) * (nd_ - 1), (lon - 18) * (nd_ - 1)], order=3, mode="nearest")


# SRTM is a surface model: a low percentile filter strips trees/houses/the viaduct itself.
r0, r1 = int((48 - 47.52) * nd_), int((48 - 47.40) * nd_)
c0, c1 = int(0.73 * nd_), int(0.92 * nd_)
sub = dem[r0:r1, c0:c1].copy()
sub = 0.55 * ndi.percentile_filter(sub, 30, size=3) + 0.45 * sub
sub = ndi.gaussian_filter(sub, 0.8)
clean = dem.copy()
clean[r0:r1, c0:c1] = sub
GX, GZ = np.meshgrid(gx, gz)
hgt = dem_at(GX.ravel(), GZ.ravel(), clean).reshape(NZ, NX).astype(np.float64)
hgt = ndi.gaussian_filter(hgt, 3.0)
print("terrain", hgt.shape, hgt.min(), hgt.max())


def sample(arr, x, z):
    return ndi.map_coordinates(arr, [(np.asarray(z) - Z0) / CELL, (np.asarray(x) - X0) / CELL], order=1,
                               mode="nearest")


# --- viaduct valley: the DSM contains the bridge as a wall. Rebuild the valley by blending
#     profiles taken 75 m up- and downstream of the structure.
VA, VB = np.array([651.0, 291.0]), np.array([733.0, 276.0])  # axis between the two decks (x, z)
vd = (VB - VA) / np.linalg.norm(VB - VA)
vn = np.array([-vd[1], vd[0]])
rel = np.stack([GX - VA[0], GZ - VA[1]], -1)
s = rel @ vd
t_ = rel @ vn
L = np.linalg.norm(VB - VA)
R = 75.0
zone = (s > -26) & (s < L + 26) & (np.abs(t_) < R)
sx, tz = s[zone], t_[zone]
f = (tz + R) / (2 * R)
A = sample(hgt, VA[0] + vd[0] * sx - vn[0] * R, VA[1] + vd[1] * sx - vn[1] * R)
B = sample(hgt, VA[0] + vd[0] * sx + vn[0] * R, VA[1] + vd[1] * sx + vn[1] * R)
u = np.clip((sx + 26) / (L + 52), 0, 1)
valley = A * (1 - f) + B * f
valley = np.minimum(valley, 149.0 + 18.0 * np.abs(2 * u - 1) ** 2.2)  # characteristic V shape, floor ≈149 m
edge = np.clip(np.minimum((sx + 26) / 14, (L + 26 - sx) / 14), 0, 1) * np.clip((R - np.abs(tz)) / 25, 0, 1)
hgt[zone] = hgt[zone] * (1 - edge) + valley * edge

# ---------------------------------------------------------------- cliffs
CLIFFS = []
for wid, (nd, t) in WAYS.items():
    if t.get("natural") == "cliff":
        p = way_pts(wid)
        if len(p) < 2 or not WORLD.contains(Point(p[0])):
            continue
        ls = LineString(p)
        nm = t.get("name", "")
        hh = 5.0
        if wid == 406275725:
            hh, nm = 13.0, "Nyakas-kő"
        elif "Madár" in nm:
            hh, nm = 9.0, "Madárszirt"
        elif t.get("height"):
            hh = float(t["height"])
        CLIFFS.append((ls, hh, nm))
for ls, hh, nm in CLIFFS:
    b = ls.buffer(34).bounds
    ix0, ix1 = max(0, int((b[0] - X0) / CELL)), min(NX, int((b[2] - X0) / CELL) + 2)
    iz0, iz1 = max(0, int((b[1] - Z0) / CELL)), min(NZ, int((b[3] - Z0) / CELL) + 2)
    co = np.array(ls.coords)
    a, bb = co[:-1], co[1:]
    d = bb - a
    ll = np.maximum((d ** 2).sum(1), 1e-6)
    P = np.stack([GX[iz0:iz1, ix0:ix1], GZ[iz0:iz1, ix0:ix1]], -1)
    v = P[:, :, None, :] - a
    tt = np.clip((v * d).sum(-1) / ll, 0, 1)
    e = v - tt[..., None] * d
    dd = np.sqrt((e ** 2).sum(-1))
    k = dd.argmin(-1)
    dist = np.take_along_axis(dd, k[..., None], -1)[..., 0]
    ex = np.take_along_axis(e, k[..., None, None].repeat(2, -1), 2)[:, :, 0]
    dk = d[k]
    side = np.sign(dk[..., 0] * ex[..., 1] - dk[..., 1] * ex[..., 0])  # +1 = right of way direction (z is south)
    n = np.stack([-d[:, 1], d[:, 0]], -1) / np.sqrt(ll)[:, None]
    mid = (a + bb) / 2
    hr = sample(hgt, mid[:, 0] + n[:, 0] * 14, mid[:, 1] + n[:, 1] * 14).mean()
    hl = sample(hgt, mid[:, 0] - n[:, 0] * 14, mid[:, 1] - n[:, 1] * 14).mean()
    if hr > hl + 1.0:  # mapped against the convention
        side = -side
    endfade = np.clip(1 - np.abs(np.where((tt[..., 0] <= 0) & (k == 0), dist, 0)) / 20, 0, 1)
    amp = np.clip(1 - dist / 32, 0, 1) ** 1.6 * endfade
    hgt[iz0:iz1, ix0:ix1] -= side * amp * hh * 0.5
print("cliffs", len(CLIFFS), [c[2] for c in CLIFFS])

# ---------------------------------------------------------------- linear network
VLEVEL = 169.0  # deck level: ~20 m over the Füzes valley floor
VIADUCT_WAYS = {407308256: 0, 172569172: 0, 407308251: 0, 407308258: 1, 77008117: 1, 407308260: 1}
RW = []  # dict per way
for wid, (nd, t) in WAYS.items():
    hw, rw = t.get("highway"), t.get("railway")
    old_rail = rw in ("abandoned", "razed") and (t.get("usage") == "main" or wid in VIADUCT_WAYS)
    if old_rail and hw not in ROAD:
        # dismantled main line: shapes the terrain (embankments towards the viaduct) but is not routable
        rid, width, sm, drv, wlk, spd, kind = 30, 5.0, 2500, 0, 0, 0, "formation"
    elif hw in ROAD and t.get("area") != "yes":
        rid, width, sm, drv, wlk, spd = ROAD[hw]
        if t.get("access") in ("private",) and hw == "service":
            pass
        kind = "road"
        if old_rail:
            sm = 2500
    elif rw == "rail":
        rid, width, sm, drv, wlk, spd, kind = RAIL_ID, 3.4, 2500, 0, 0, 100, "rail"
    else:
        continue
    if t.get("tunnel") in ("yes", "building_passage") and hw not in ("footway", "path", "cycleway"):
        pass
    ns = [n for n in nd if n in NODES]
    if len(ns) < 2:
        continue
    lanes = t.get("lanes")
    lanes = int(lanes) if lanes and lanes.isdigit() else None
    if hw in ("motorway", "trunk", "primary", "secondary", "tertiary") and lanes:
        width = max(width if lanes <= 2 and hw not in ("motorway",) else 0, lanes * 3.5 + (3.4 if hw == "motorway" else 0.6))
        if t.get("oneway") == "yes" and lanes == 1:
            width = 4.6
    if t.get("width"):
        m = re.match(r"[\d.]+", t["width"])
        if m and 0.8 < float(m.group()) < 25:
            width = float(m.group())
    if t.get("oneway") == "yes" and hw in ("residential", "unclassified", "living_street"):
        width = min(width, 4.4)
    unp = t.get("surface") in UNPAVED or (hw in ("track", "path", "bridleway") and t.get("surface") not in
                                         ("asphalt", "paved", "concrete", "paving_stones", "concrete:plates"))
    ms = t.get("maxspeed", "")
    if ms.isdigit():
        spd = int(ms)
    one = 1 if t.get("oneway") == "yes" or t.get("junction") == "roundabout" or hw == "motorway" else \
        -1 if t.get("oneway") == "-1" else 0
    RW.append(dict(id=wid, ns=ns, cls=rid, w=width, sm=sm, drv=drv, wlk=wlk or (t.get("foot") in ("yes", "designated")),
                   spd=spd, name=t.get("name", "").replace("Repkény út", "Repkény utca"), bridge="bridge" in t and t["bridge"] != "no",
                   tunnel="tunnel" in t and t["tunnel"] != "no",
                   layer=int(t.get("layer", 0)) if re.match(r"^-?\d+$", t.get("layer", "0")) else 0,
                   unp=unp, one=one, kind=kind, viaduct=wid in VIADUCT_WAYS, ref=t.get("ref", ""),
                   priv=t.get("access") in ("private", "no") and wid != 77008117, main=rw == "rail" and t.get("usage") == "main",
                   rb=t.get("junction") == "roundabout", lanes=lanes or 0))
print("network ways", len(RW))

# clip to world: drop nodes outside (with margin), split ways
tmp = []
for w in RW:
    run = []
    for n in w["ns"] + [None]:
        ok = n is not None and X0 + 2 < NODES[n][0] < X0 + W - 2 and Z0 + 2 < NODES[n][1] < Z0 + H - 2
        if ok:
            run.append(n)
        else:
            if len(run) > 1:
                tmp.append({**w, "ns": run})
            run = []
RW = tmp

# densify: solver points = OSM nodes + interpolated ones
pid, PX, PZ = {}, [], []


def node_index(n):
    if n not in pid:
        pid[n] = len(PX)
        PX.append(NODES[n][0])
        PZ.append(NODES[n][1])
    return pid[n]


for w in RW:
    idx = [node_index(w["ns"][0])]
    for a, b in zip(w["ns"], w["ns"][1:]):
        ax, az = NODES[a][:2]
        bx, bz = NODES[b][:2]
        d = math.hypot(bx - ax, bz - az)
        k = max(1, int(math.ceil(d / 14)))
        for j in range(1, k):
            PX.append(ax + (bx - ax) * j / k)
            PZ.append(az + (bz - az) * j / k)
            idx.append(len(PX) - 1)
        idx.append(node_index(b))
    w["pts"] = idx
PX, PZ = np.array(PX), np.array(PZ)
print("profile points", len(PX))

# streams (needed for bridge clearances)
STREAMS = []
for wid, (nd, t) in WAYS.items():
    if t.get("waterway") in ("stream", "river", "canal") or (t.get("waterway") in ("ditch", "drain") and t.get("name")):
        p = way_pts(wid)
        if len(p) > 1:
            ls = LineString(p).intersection(WORLD)
            for g in getattr(ls, "geoms", [ls]):
                if g.geom_type == "LineString" and g.length > 8:
                    STREAMS.append((g, t.get("name", ""), t.get("tunnel") is not None))

target = sample(hgt, PX, PZ)
tw = np.zeros(len(PX))
rows, cols, vals, rhs = [], [], [], []
nrow = 0
for w in RW:
    idx = w["pts"]
    base = 1.0
    for i in idx:
        tw[i] = max(tw[i], 0.0015 if (w["bridge"]) else base)
bridge_pts = set()
for w in RW:
    if w["bridge"]:
        bridge_pts.update(w["pts"][1:-1])
for i in bridge_pts:
    tw[i] = 0.0005
for w in RW:
    idx = w["pts"]
    for a, b, c in zip(idx, idx[1:], idx[2:]):
        l0 = max(0.5, math.hypot(PX[b] - PX[a], PZ[b] - PZ[a]))
        l1 = max(0.5, math.hypot(PX[c] - PX[b], PZ[c] - PZ[b]))
        k = math.sqrt(w["sm"]) * 1.6
        rows += [nrow] * 3
        cols += [a, b, c]
        vals += [k / l0, -k / l0 - k / l1, k / l1]
        rhs.append(0)
        nrow += 1
    if w["kind"] == "rail" or w["cls"] <= 6:  # also damp grade
        k = 0.35 if w["kind"] != "rail" else 1.6
        for a, b in zip(idx, idx[1:]):
            l0 = max(0.5, math.hypot(PX[b] - PX[a], PZ[b] - PZ[a]))
            rows += [nrow] * 2
            cols += [a, b]
            vals += [k * 3 / l0, -k * 3 / l0]
            rhs.append(0)
            nrow += 1

# crossings: bridge over X
segs, meta = [], []
for wi, w in enumerate(RW):
    for a, b in zip(w["pts"], w["pts"][1:]):
        segs.append(LineString([(PX[a], PZ[a]), (PX[b], PZ[b])]))
        meta.append((wi, a, b))
tree = STRtree(segs)
CROSS = []  # (ba, bb, bt, la, lb, lt, need)  or below fixed height
for si, (wi, a, b) in enumerate(meta):
    w = RW[wi]
    if not w["bridge"]:
        continue
    for sj in tree.query(segs[si]):
        wj, c, d = meta[sj]
        o = RW[wj]
        if wj == wi or o["bridge"] and o["layer"] >= w["layer"] or {a, b} & {c, d}:
            continue
        ip = segs[si].intersection(segs[sj])
        if ip.is_empty or ip.geom_type != "Point":
            continue
        t1 = segs[si].project(ip) / max(segs[si].length, 1e-6)
        t2 = segs[sj].project(ip) / max(segs[sj].length, 1e-6)
        need = 6.8 if o["kind"] == "rail" else 5.6 if o["drv"] else 3.4
        if w["viaduct"]:
            need = 14.0
        CROSS.append((a, b, t1, c, d, t2, need))
print("grade separated crossings", len(CROSS))
for w in RW:
    if w["viaduct"]:  # deck level: the old railway formation, ~21 m over the stream
        for i in w["pts"]:
            target[i] = VLEVEL
            tw[i] = 60.0
    elif w["cls"] in (12, 30) and w["sm"] == 2500:  # old formation next to the abutments stays level with the deck
        for i in w["pts"]:
            if math.hypot(PX[i] - 692, PZ[i] - 283) < 125:
                target[i], tw[i] = VLEVEL, 25.0


def solve(active):
    r, c, v, b = list(rows), list(cols), list(vals), list(rhs)
    n = nrow
    for (a, bb, t1, cc, d, t2, need) in active:
        k = 30.0
        r += [n] * 4
        c += [a, bb, cc, d]
        v += [k * (1 - t1), k * t1, -k * (1 - t2), -k * t2]
        b.append(k * (need + 0.15))
        n += 1
    for i in range(len(PX)):
        r.append(n)
        c.append(i)
        v.append(math.sqrt(tw[i]))
        b.append(math.sqrt(tw[i]) * target[i])
        n += 1
    M = sp.csr_matrix((v, (r, c)), shape=(n, len(PX)))
    return spl.spsolve((M.T @ M + sp.identity(len(PX)) * 1e-9).tocsc(), M.T @ np.array(b))


active = []
ph = solve(active)
for it in range(4):
    bad = [x for x in CROSS if x not in active and
           (ph[x[0]] * (1 - x[2]) + ph[x[1]] * x[2]) - (ph[x[3]] * (1 - x[5]) + ph[x[4]] * x[5]) < x[6]]
    if not bad:
        break
    active += bad
    ph = solve(active)
gap = [(ph[x[0]] * (1 - x[2]) + ph[x[1]] * x[2]) - (ph[x[3]] * (1 - x[5]) + ph[x[4]] * x[5]) - x[6] for x in CROSS]
print("active crossings", len(active), "worst clearance miss %.2f" % (min(gap) if gap else 0))

# ---------------------------------------------------------------- water bodies
WATER = []
wcls = np.zeros(cover.shape, bool)
for t, p in AREAS:
    if t.get("natural") == "water" or t.get("landuse") == "basin":
        if p.area < 40 or t.get("intermittent") == "yes" and p.area < 200:
            continue
        p = p.intersection(WORLD)
        for g in getattr(p, "geoms", [p]):
            if g.geom_type == "Polygon" and not any(g.representative_point().within(o["p"]) and abs(o["p"].area - g.area) < 5 for o in WATER):
                WATER.append(dict(p=g.simplify(0.4), name=t.get("name", "")))
for wb in WATER:
    p = wb["p"]
    ring = np.array(p.exterior.segmentize(8).coords)
    lv = np.percentile(sample(hgt, ring[:, 0], ring[:, 1]), 12)
    if wb["name"] == "Peca-tó":
        lv = min(lv, 126.5)
    wb["level"] = float(lv)
    b = p.buffer(26).bounds
    ix0, ix1 = max(0, int((b[0] - X0) / CELL)), min(NX, int((b[2] - X0) / CELL) + 2)
    iz0, iz1 = max(0, int((b[1] - Z0) / CELL)), min(NZ, int((b[3] - Z0) / CELL) + 2)
    im = Image.new("1", ((ix1 - ix0) * 4, (iz1 - iz0) * 4), 0)
    d = ImageDraw.Draw(im)
    f4 = lambda pts: [(((x - X0) / CELL - ix0 + 0.5) * 4, ((z - Z0) / CELL - iz0 + 0.5) * 4) for x, z in pts]
    d.polygon(f4(p.exterior.coords), fill=1)
    for r in p.interiors:
        d.polygon(f4(r.coords), fill=0)
    m = np.array(im)
    din = ndi.distance_transform_edt(m)[2::4, 2::4] * CELL / 4
    dout = ndi.distance_transform_edt(~m)[2::4, 2::4] * CELL / 4
    depth = min(3.2, 0.5 + math.sqrt(p.area) / 25)
    sub = hgt[iz0:iz1, ix0:ix1]
    inside = din > 0
    k = np.clip(1 - dout / 24, 0, 1) ** 1.5
    shore = lv + 0.35 + dout * 0.06
    outside = np.where(sub < shore, sub * (1 - k) + np.maximum(sub, shore) * k, sub * (1 - k) + np.minimum(sub, shore + dout * 0.12) * k)
    sub[:] = np.where(inside, lv - 0.15 - np.minimum(depth, din * 0.17), outside)
print("water bodies", len(WATER), [(w_["name"], round(w_["level"], 1)) for w_ in WATER if w_["name"]])

# ---------------------------------------------------------------- streams: carve a channel
SOUT = []
for ls, nm, tun in STREAMS:
    co = np.array(ls.segmentize(6).coords)
    h = ndi.gaussian_filter1d(sample(hgt, co[:, 0], co[:, 1]), 2, mode="nearest")
    up = np.minimum.accumulate(h)
    dn = np.maximum.accumulate(h[::-1])[::-1]
    lev = (up + dn) / 2 if h[0] >= h[-1] else (np.maximum.accumulate(h) + np.minimum.accumulate(h[::-1])[::-1]) / 2
    lev = np.minimum(lev, h + 0.2) - 0.75
    wide = 3.2 if nm else 2.0
    SOUT.append((co, lev, wide, nm, tun))
    if tun:
        continue
    b = ls.buffer(14).bounds
    ix0, ix1 = max(0, int((b[0] - X0) / CELL)), min(NX, int((b[2] - X0) / CELL) + 2)
    iz0, iz1 = max(0, int((b[1] - Z0) / CELL)), min(NZ, int((b[3] - Z0) / CELL) + 2)
    P = np.stack([GX[iz0:iz1, ix0:ix1].ravel(), GZ[iz0:iz1, ix0:ix1].ravel()], -1)
    dd, k = cKDTree(np.array(ls.segmentize(2).coords)).query(P, distance_upper_bound=13)
    ok = np.isfinite(dd)
    kk = cKDTree(co).query(P[ok])[1]
    sub = hgt[iz0:iz1, ix0:ix1].ravel()
    bed = lev[kk] - 0.45
    f = np.clip((dd[ok] - 2.2) / 8.0, 0, 1)
    f = f * f * (3 - 2 * f)
    sub[ok] = np.minimum(sub[ok], bed * (1 - f) + np.maximum(sub[ok], bed) * f)
    hgt[iz0:iz1, ix0:ix1] = sub.reshape(iz1 - iz0, ix1 - ix0)


def carve_streams(keep=None):
    """(Re)cut the beds; `keep` holds 0..1 per grid vertex where a road embankment must survive (culverts)."""
    for co, lev, wide, nm, tun in SOUT:
        if tun:
            continue
        ls = LineString(co)
        b = ls.buffer(14).bounds
        ix0, ix1 = max(0, int((b[0] - X0) / CELL)), min(NX, int((b[2] - X0) / CELL) + 2)
        iz0, iz1 = max(0, int((b[1] - Z0) / CELL)), min(NZ, int((b[3] - Z0) / CELL) + 2)
        P = np.stack([GX[iz0:iz1, ix0:ix1].ravel(), GZ[iz0:iz1, ix0:ix1].ravel()], -1)
        dd_, _ = cKDTree(np.array(ls.segmentize(2).coords)).query(P, distance_upper_bound=11)
        ok = np.isfinite(dd_)
        kk_ = cKDTree(co).query(P[ok])[1]
        sub = hgt[iz0:iz1, ix0:ix1].ravel()
        bed = lev[kk_] - 0.5
        f = np.clip((dd_[ok] - 3.0) / 7.0, 0, 1)
        new = np.minimum(sub[ok], bed * (1 - f) + np.maximum(sub[ok], bed) * f)
        if keep is not None:
            kp = keep[iz0:iz1, ix0:ix1].ravel()[ok]
            new = new * (1 - kp) + sub[ok] * kp
        sub[ok] = new
        hgt[iz0:iz1, ix0:ix1] = sub.reshape(iz1 - iz0, ix1 - ix0)


print("streams", len(SOUT))

# ---------------------------------------------------------------- stamp road + rail formation into the terrain
SX, SZ, SH, SW, SF = [], [], [], [], []
for w in RW:
    if w["bridge"] or w["tunnel"]:
        continue
    imp = w["cls"] <= 10 or w["kind"] != "road" or w["cls"] in (12, 13)
    hw = w["w"] / 2 + (1.4 if w["cls"] <= 6 or w["kind"] == "rail" else 0.8)
    m = 16.0 if w["cls"] <= 6 or w["kind"] == "rail" else 9.0 if imp else 4.0
    for a, b in zip(w["pts"], w["pts"][1:]):
        d = math.hypot(PX[b] - PX[a], PZ[b] - PZ[a])
        k = max(1, int(d / 2.5))
        for j in range(k):
            f = j / k
            if w["cls"] in (12, 14, 15, 16, 30) and ph[a] > 163:  # keep the viaduct's vaulted abutments free of fill
                r_ = np.array([PX[a] * (1 - f) + PX[b] * f, PZ[a] * (1 - f) + PZ[b] * f]) - VA
                if -27 < r_ @ vd < L + 27 and abs(r_ @ vn) < 26:
                    continue
            SX.append(PX[a] * (1 - f) + PX[b] * f)
            SZ.append(PZ[a] * (1 - f) + PZ[b] * f)
            SH.append(ph[a] * (1 - f) + ph[b] * f)
            SW.append(hw)
            SF.append(7.0 if w["kind"] == "formation" and abs(PX[a] - 692) < 110 else m)
SX, SZ, SH, SW, SF = map(np.array, (SX, SZ, SH, SW, SF))
near = np.zeros((NZ, NX), bool)
near[np.clip(np.round((SZ - Z0) / CELL).astype(int), 0, NZ - 1), np.clip(np.round((SX - X0) / CELL).astype(int), 0, NX - 1)] = True
near = ndi.binary_dilation(near, iterations=5)
pts = np.stack([GX[near], GZ[near]], -1)
kt = cKDTree(np.stack([SX, SZ], -1))
dd, kk = kt.query(pts, k=10, workers=-1)
w_ = np.clip(1 - (dd - SW[kk]) / SF[kk], 0, 1)
w_ = w_ * w_ * (3 - 2 * w_)
p6 = w_ ** 6 + 1e-9
rh = (SH[kk] * p6).sum(1) / p6.sum(1)
mx = w_.max(1)
hgt[near] = hgt[near] * (1 - mx) + rh * mx
print("road samples", len(SX))

# road cover classes
img = Image.fromarray(cover.astype(np.uint8))
drw = ImageDraw.Draw(img)
for w in sorted(RW, key=lambda w: -w["cls"]):
    if w["bridge"] or w["kind"] == "formation":
        continue
    cls = C["ballast"] if w["kind"] == "rail" else C["path"] if (w["unp"] or w["cls"] >= 12) else C["road"]
    wpx = max(1, int(round((w["w"] + (1.5 if w["cls"] <= 10 else 0)) / CELL)))
    drw.line(px([NODES[n][:2] for n in w["ns"]]), fill=cls, width=wpx)
for t, p in BUILDINGS:
    if p.area > 30:
        drw.polygon(px(p.exterior.coords), fill=C["building"])
cover = np.array(img)

# ---------------------------------------------------------------- road graph export
use = defaultdict(int)
RW = [w for w in RW if w["kind"] != "formation"]
for w in RW:
    for j, n in enumerate(w["ns"]):
        use[n] += 2 if j in (0, len(w["ns"]) - 1) else 1
names, name_i = [""], {"": 0}


def nidx(s):
    if s not in name_i:
        name_i[s] = len(names)
        names.append(s)
    return name_i[s]


gnodes, gid, gedges = [], {}, []


def gnode(n):
    if n not in gid:
        gid[n] = len(gnodes)
        t = NODES[n][2]
        f = 1 if t.get("highway") == "traffic_signals" else 2 if t.get("highway") == "crossing" else \
            4 if t.get("highway") in ("give_way", "stop") else 0
        gnodes.append([q(NODES[n][0]), q(NODES[n][1]), f])
    return gid[n]


for w in RW:
    start = 0
    ns = w["ns"]
    for j in range(1, len(ns)):
        if j == len(ns) - 1 or use[ns[j]] > 1:
            part = ns[start:j + 1]
            start = j
            coords = [NODES[n][:2] for n in part]
            if len(part) > 2 and not w["bridge"]:
                coords = list(LineString(coords).simplify(0.12).coords)
            flat = []
            for x, z in coords:
                flat += [q(x), q(z)]
            fl = (1 if w["drv"] else 0) | (2 if w["wlk"] else 0) | (4 if w["bridge"] else 0) | (8 if w["unp"] else 0) | \
                 (16 if w["one"] == 1 else 0) | (32 if w["one"] == -1 else 0) | (64 if w["tunnel"] else 0) | \
                 (128 if w["priv"] else 0) | (256 if w["rb"] else 0) | (512 if w["viaduct"] else 0) | (1024 if w["main"] else 0)
            e = [gnode(part[0]), gnode(part[-1]), w["cls"], round(w["w"] * 10), fl, w["spd"], nidx(w["name"]), w["lanes"], flat]
            if w["bridge"]:
                e.append([q(float(ph[pid[n]])) for n in part])
            gedges.append(e)
print("graph nodes", len(gnodes), "edges", len(gedges))

# ---------------------------------------------------------------- buildings
road_edges = [(LineString([(e[8][k] / 10, e[8][k + 1] / 10) for k in range(0, len(e[8]), 2)]), e) for e in gedges
              if e[2] <= 10 or e[2] == 13]
street_edges = [r for r in road_edges if r[1][6]]
rt = STRtree([r[0] for r in road_edges])
st = STRtree([r[0] for r in street_edges])
btree = STRtree([p for _, p in BUILDINGS])


def rects_of(poly):
    """Cover a (near) rectilinear footprint with 1-5 rectangles; returns angle + rects or None."""
    co = np.array(poly.exterior.coords)[:-1]
    d = np.roll(co, -1, 0) - co
    l = np.hypot(d[:, 0], d[:, 1])
    a = np.arctan2(d[:, 1], d[:, 0]) * 4
    ang = math.atan2((np.sin(a) * l ** 1.5).sum(), (np.cos(a) * l ** 1.5).sum()) / 4
    c, s_ = math.cos(-ang), math.sin(-ang)
    o = co.mean(0)
    r = (co - o) @ np.array([[c, s_], [-s_, c]])

    def cluster(v):
        v = np.sort(v)
        out = [[v[0]]]
        for x in v[1:]:
            (out[-1].append(x) if x - out[-1][-1] < 0.9 else out.append([x]))
        return [float(np.mean(g)) for g in out]

    xs, ys = cluster(r[:, 0]), cluster(r[:, 1])
    if len(xs) < 2 or len(ys) < 2 or len(xs) > 14 or len(ys) > 14:
        return None
    rp = Polygon(r)
    if not rp.is_valid:
        return None
    nx_, ny_ = len(xs) - 1, len(ys) - 1
    ins = np.zeros((nx_, ny_), bool)
    area = 0
    for i in range(nx_):
        for j in range(ny_):
            cell = box(xs[i], ys[j], xs[i + 1], ys[j + 1])
            if rp.intersection(cell).area > 0.55 * cell.area:
                ins[i, j] = True
                area += cell.area
    if area == 0 or rp.symmetric_difference(unary_union([box(xs[i], ys[j], xs[i + 1], ys[j + 1]) for i in range(nx_) for j in range(ny_) if ins[i, j]])).area > 0.16 * poly.area:
        return None
    unc = ins.copy()
    out = []
    for _ in range(5):
        best = None
        for i0 in range(nx_):
            for i1 in range(i0, nx_):
                for j0 in range(ny_):
                    for j1 in range(j0, ny_):
                        if not ins[i0:i1 + 1, j0:j1 + 1].all():
                            break
                        ww, hh = xs[i1 + 1] - xs[i0], ys[j1 + 1] - ys[j0]
                        gain = sum((xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]) for i in range(i0, i1 + 1) for j in range(j0, j1 + 1) if unc[i, j])
                        sc = gain + 0.12 * ww * hh
                        if gain > 0 and (best is None or sc > best[0]):
                            best = (sc, i0, i1, j0, j1, gain)
        if best is None or best[5] < 0.02 * poly.area:
            break
        _, i0, i1, j0, j1, _g = best
        unc[i0:i1 + 1, j0:j1 + 1] = False
        cx, cy = (xs[i0] + xs[i1 + 1]) / 2, (ys[j0] + ys[j1 + 1]) / 2
        wx, wy = xs[i1 + 1] - xs[i0], ys[j1 + 1] - ys[j0]
        c2, s2 = math.cos(ang), math.sin(ang)
        out.append([q(o[0] + cx * c2 - cy * s2), q(o[1] + cx * s2 + cy * c2), q(wx), q(wy)])
    return ang, out


TYPES = ["house", "shed", "apartments", "commercial", "industrial", "church", "chapel", "school", "castle", "garage",
         "greenhouse", "roof", "public", "ruins", "tank"]
barr = []
bout = []
old_core = [Point(-1000, 1000).buffer(520), Point(440, -430).buffer(300)]
for bi, (t, p) in enumerate(BUILDINGS):
    if not WORLD.contains(p):
        continue
    kind = t["building"]
    ar = p.area
    c = p.representative_point()
    iz, ix = int((c.y - Z0) / CELL), int((c.x - X0) / CELL)
    if kind in ("church",):
        ty = "church"
    elif kind == "chapel":
        ty = "chapel"
    elif t.get("historic") == "castle":
        ty = "castle"
    elif kind in ("school", "kindergarten"):
        ty = "school"
    elif kind in ("industrial", "warehouse", "construction", "service") and ar > 60:
        ty = "industrial"
    elif kind in ("retail", "commercial", "supermarket"):
        ty = "commercial"
    elif kind in ("apartments", "residential"):
        ty = "apartments"
    elif kind == "public" or t.get("amenity") in ("townhall", "clinic", "community_centre", "theatre"):
        ty = "public"
    elif kind == "garage":
        ty = "garage"
    elif kind == "greenhouse":
        ty = "greenhouse"
    elif kind == "roof":
        ty = "roof"
    elif kind == "storage_tank":
        ty = "tank"
    elif kind in ("ruins", "bunker"):
        ty = "ruins"
    elif kind in ("shed", "stable", "wine_cellar") or ar < 26:
        ty = "shed"
    elif kind in ("house", "detached", "semidetached_house"):
        ty = "house"
    else:
        lu = np.bincount(cover[max(0, iz - 6):iz + 7, max(0, ix - 6):ix + 7].ravel(), minlength=24)
        ind = lu[C["industrial"]] + lu[C["parking"]] > lu[C["garden"]] + lu[C["allotments"]]
        ty = "industrial" if (ar > 420 and ind) or ar > 900 else "commercial" if ind and ar > 60 else \
            "apartments" if ar > 480 else "house" if ar >= 34 else "shed"
    pp = p.simplify(0.25)
    if pp.geom_type != "Polygon" or len(pp.exterior.coords) < 4:
        pp = p
    if pp.exterior.is_ccw:
        pp = Polygon(list(pp.exterior.coords)[::-1])
    co = list(pp.exterior.coords)[:-1]
    lv = t.get("building:levels")
    lv = int(float(lv)) if lv and re.match(r"^[\d.]+$", lv) else 0
    if not lv:
        r = rng.random()
        old = any(o.contains(c) for o in old_core)
        lv = {"house": 1 if ar < 60 else (1 if r < (0.85 if old else 0.55) else 2), "apartments": 2 if ar < 500 else 3,
              "commercial": 1 if ar < 300 else 2, "industrial": 2, "school": 2, "castle": 2, "public": 2}.get(ty, 1)
    rr = rects_of(pp) if ty not in ("tank",) else None
    big = ar > 700 or ty in ("industrial", "greenhouse", "roof")
    if rr is None or (big and ty not in ("castle", "school", "church")) or (ty == "apartments" and rng.random() < 0.4):
        roof = 0  # flat
        if rr is None and ar < 420 and ty in ("house", "shed", "chapel", "apartments"):
            mr = pp.minimum_rotated_rectangle
            if mr.geom_type == "Polygon" and pp.area > 0.72 * mr.area:
                m = np.array(mr.exterior.coords)
                e0, e1 = m[1] - m[0], m[2] - m[1]
                rr = (math.atan2(e0[1], e0[0]), [[q(mr.centroid.x), q(mr.centroid.y), q(np.hypot(*e0)), q(np.hypot(*e1))]])
                roof = 1
    else:
        sq = min(rr[1][0][2:]) / max(rr[1][0][2:])
        roof = 2 if (sq > 0.72 and rng.random() < 0.6) or ty == "castle" else 3 if rng.random() < 0.12 else 1
        if ty in ("shed", "garage"):
            roof = 4 if rng.random() < 0.6 else 1  # lean-to
    # address + front door on the wall that faces the closest street
    j = st.nearest(c)
    sname = t.get("addr:street") or (street_edges[j][1] and names[street_edges[j][1][6]] if street_edges[j][0].distance(c) < 90 else "")
    j = rt.nearest(c)
    foot = road_edges[j][0].interpolate(road_edges[j][0].project(c))
    best = None
    for k in range(len(co)):
        a, b = np.array(co[k]), np.array(co[(k + 1) % len(co)])
        L_ = np.hypot(*(b - a))
        if L_ < 1.6:
            continue
        n = np.array([(b - a)[1], -(b - a)[0]]) / L_
        m = (a + b) / 2
        if pp.contains(Point(m + n * 0.3)):
            n = -n
        out_pt = Point(m + n * 1.4)
        if any(BUILDINGS[o][1].contains(out_pt) for o in btree.query(out_pt) if o != bi):
            continue
        to = np.array([foot.x, foot.y]) - m
        sc = float(n @ (to / (np.hypot(*to) + 1e-6))) * 1.0 + min(L_, 8) * 0.06
        if best is None or sc > best[0]:
            best = (sc, m, math.atan2(n[0], n[1]))
    if best is None:
        a, b = np.array(co[0]), np.array(co[1])
        best = (0, (a + b) / 2, 0.0)
    hs = sample(hgt, [x for x, _ in co], [y for _, y in co])
    base = float(np.min(hs)) * 0.35 + float(np.mean(hs)) * 0.65
    base = min(base, float(np.min(hs)) + 0.9)
    bout.append([TYPES.index(ty), lv, roof, q(base), q(best[1][0]), q(best[1][1]), int(round(math.degrees(best[2]))),
                 nidx(sname), t.get("addr:housenumber", ""), [q(v) for xy_ in co for v in xy_],
                 [round(rr[0] * 1000)] + [v for r_ in rr[1] for v in r_] if rr else [], nidx(t.get("name", ""))])
    # terrain pad so floors do not float
    x0_, z0_, x1_, z1_ = pp.bounds
    ix0, ix1 = int((x0_ - X0) / CELL), int((x1_ - X0) / CELL) + 2
    iz0, iz1 = int((z0_ - Z0) / CELL), int((z1_ - Z0) / CELL) + 2
    for a in range(iz0, iz1):
        for b in range(ix0, ix1):
            dpp = pp.distance(Point(gx[b], gz[a]))
            if dpp < 4 and not (ty in ("shed", "ruins")):
                k = 1 - dpp / 4
                hgt[a, b] = hgt[a, b] * (1 - k * 0.8) + (base - 0.12) * k * 0.8
print("buildings out", len(bout), np.bincount([b[0] for b in bout], minlength=len(TYPES)), "roofs", np.bincount([b[2] for b in bout]))

# roads win over building pads: re-stamp the carriageway core
core = near.copy()
mx2 = np.clip(1 - (dd - SW[kk]) / 2.5, 0, 1).max(1)
hgt[near] = hgt[near] * (1 - mx2) + rh * mx2
keep = np.zeros_like(hgt)
keep[near] = np.clip(1 - (dd - SW[kk]) / 2.0, 0, 1).max(1)
carve_streams(keep)

# ---------------------------------------------------------------- features
F = {}
F["water"] = [dict(n=w_["name"], l=round(w_["level"], 2), o=[q(v) for c_ in list(w_["p"].exterior.coords)[:-1] for v in c_],
                   h=[[q(v) for c_ in list(r.coords)[:-1] for v in c_] for r in w_["p"].interiors]) for w_ in WATER]
F["streams"] = [dict(n=nm, w=wd, p=[v for (x, z), l in zip(co, lev) for v in (q(x), q(z), q(float(l)))]) for co, lev, wd, nm, tun in SOUT if not tun]
F["cliffs"] = [dict(n=nm, h=hh, p=[q(v) for c_ in ls.coords for v in c_]) for ls, hh, nm in CLIFFS]

BK = {"fence": 0, "hedge": 1, "wall": 2, "retaining_wall": 2, "guard_rail": 3, "jersey_barrier": 3}
F["barriers"] = []
road_core = unary_union([LineString([NODES[n][:2] for n in w["ns"]]).buffer(1.1, cap_style=2) for w in RW if w["cls"] <= 16 and w["wlk"] or w["drv"]])
rc_tree = STRtree(list(road_core.geoms))
rc_list = list(road_core.geoms)
for wid, (nd, t) in WAYS.items():
    k = BK.get(t.get("barrier"))
    if k is None or t.get("natural") == "cliff":
        continue
    p = way_pts(wid)
    if len(p) < 2:
        continue
    ls = LineString(p).intersection(WORLD)
    if ls.is_empty:
        continue
    for rj in rc_tree.query(ls):  # leave gates where ways pass through a fence
        ls = ls.difference(rc_list[rj])
    for g in getattr(ls, "geoms", [ls]):
        if g.geom_type == "LineString" and g.length > 1.5:
            F["barriers"].append([k, [q(v) for c_ in g.simplify(0.15).coords for v in c_]])

in_world = lambda x, z: X0 + 5 < x < X0 + W - 5 and Z0 + 5 < z < Z0 + H - 5
F["trees"], F["benches"], F["lamps"], F["poles"], F["towers"], F["masts"], F["bins"] = [], [], [], [], [], [], []
F["crosses"], F["busStops"], F["spots"], F["stones"], F["hunting"], F["boards"], F["springs"] = [], [], [], [], [], [], []
for nid, (x, z, t) in NODES.items():
    if not t or not in_world(x, z):
        continue
    P2 = [q(x), q(z)]
    if t.get("natural") == "tree":
        F["trees"].append(P2 + [1 if t.get("leaf_type") == "needleleaved" else 0])
    if t.get("amenity") == "bench":
        F["benches"].append(P2)
    if t.get("amenity") in ("waste_basket", "recycling"):
        F["bins"].append(P2)
    if t.get("amenity") == "hunting_stand":
        F["hunting"].append(P2)
    if t.get("highway") == "street_lamp":
        F["lamps"].append(P2)
    if t.get("power") == "pole":
        F["poles"].append(P2)
    if t.get("power") == "tower":
        F["towers"].append(P2)
    if t.get("power") == "catenary_mast":
        F["masts"].append(P2)
    if t.get("historic") in ("wayside_cross", "wayside_shrine"):
        F["crosses"].append(P2 + [0 if t["historic"] == "wayside_cross" else 1, t.get("name", "")])
    if t.get("natural") in ("stone", "rock"):
        F["stones"].append(P2)
    if t.get("natural") == "spring" or t.get("amenity") == "drinking_water":
        F["springs"].append(P2 + [t.get("name", "")])
    if t.get("tourism") == "information" and t.get("information") in ("board", "map", "guidepost"):
        F["boards"].append(P2 + [1 if t["information"] == "guidepost" else 0, t.get("name", "")])
    if t.get("highway") == "bus_stop":
        j = rt.nearest(Point(x, z))
        f = road_edges[j][0].interpolate(road_edges[j][0].project(Point(x, z)))
        F["busStops"].append(P2 + [int(round(math.degrees(math.atan2(f.x - x, f.y - z)))), t.get("name", ""), 1 if t.get("shelter") == "yes" else 0])
for wid, (nd, t) in WAYS.items():
    if t.get("natural") == "tree_row":
        ls = LineString(way_pts(wid)) if len(way_pts(wid)) > 1 else None
        if ls:
            for d in np.arange(0, ls.length, 7.5):
                p = ls.interpolate(d)
                if in_world(p.x, p.y):
                    F["trees"].append([q(p.x), q(p.y), 0])
F["power"] = []
for wid, (nd, t) in WAYS.items():
    if t.get("power") in ("line", "minor_line") and t.get("location") != "underground":
        p = [c_ for c_ in way_pts(wid) if in_world(*c_)]
        if len(p) > 1:
            F["power"].append([0 if t["power"] == "line" else 1, [q(v) for c_ in p for v in c_]])

# synthetic utility poles with lamps where OSM has none: documented approximation
lamp_tree = [tuple(a) for a in np.array([[a[0] / 10, a[1] / 10] for a in F["lamps"] + F["poles"]])]
lamp_kd = cKDTree(np.array(lamp_tree))
bkd = STRtree([p for _, p in BUILDINGS])
syn = []
for ls, e in road_edges:
    if e[2] not in (5, 6, 7, 8, 9) or e[4] & 4 or ls.length < 24:
        continue
    d = 14.0
    side = 1 if (e[0] + e[1]) % 2 else -1
    while d < ls.length - 8:
        p, p2 = ls.interpolate(d), ls.interpolate(min(ls.length, d + 1))
        dx, dz = p2.x - p.x, p2.y - p.y
        l = math.hypot(dx, dz) or 1
        o = e[3] / 20 + 1.1
        x, z = p.x - dz / l * o * side, p.y + dx / l * o * side
        d += 38
        if not in_world(x, z):
            continue
        cc = cover[int((p.y - Z0) / CELL) - 3:int((p.y - Z0) / CELL) + 4, int((p.x - X0) / CELL) - 3:int((p.x - X0) / CELL) + 4]
        if (cc == C["garden"]).sum() + (cc == C["building"]).sum() + (cc == C["park"]).sum() < 6:
            continue
        if lamp_kd.query((x, z))[0] < 26 or (syn and min((a - x) ** 2 + (b - z) ** 2 for a, b, _ in syn[-60:]) < 600):
            continue
        pt = Point(x, z)
        if road_core.distance(pt) < 0.6 or any(BUILDINGS[k][1].distance(pt) < 0.7 for k in bkd.query(pt.buffer(1))):
            continue
        syn.append((x, z, math.degrees(math.atan2(p.x - x, p.y - z))))
F["street"] = [[q(a), q(b), int(round(c_))] for a, b, c_ in syn]
print("synthetic lamp poles", len(syn))

# parking spots
spots = []
for t, p in AREAS:
    if t.get("amenity") == "parking_space" and p.area < 40:
        m = np.array(p.minimum_rotated_rectangle.exterior.coords)
        e0, e1 = m[1] - m[0], m[2] - m[1]
        e_ = e0 if np.hypot(*e0) > np.hypot(*e1) else e1
        spots.append((p.centroid.x, p.centroid.y, math.degrees(math.atan2(e_[0], e_[1]))))
kd = cKDTree(np.array([[a, b] for a, b, _ in spots])) if spots else None
service = unary_union([LineString([NODES[n][:2] for n in w["ns"]]).buffer(max(1.6, w["w"] / 2), cap_style=2) for w in RW if w["drv"]])
for t, p in AREAS:
    if t.get("amenity") == "parking" and p.area > 60 and WORLD.contains(p) and t.get("parking") not in ("underground", "multi-storey"):
        m = np.array(p.minimum_rotated_rectangle.exterior.coords)
        e0, e1 = m[1] - m[0], m[3] - m[0]
        if np.hypot(*e0) < np.hypot(*e1):
            e0, e1 = e1, e0
        l0, l1 = np.hypot(*e0), np.hypot(*e1)
        u0, u1 = e0 / l0, e1 / l1
        rows_ = [2.7] if l1 < 12 else [v for v in np.concatenate([[2.7], np.arange(13.6, l1 - 2, 16.4), np.arange(18.8, l1 - 2, 16.4), [l1 - 2.7]])]
        kept = []
        for v in rows_:
            if any(abs(v - k_) < 5 for k_ in kept) or v > l1 - 2.2:
                continue
            kept.append(v)
            for a in np.arange(1.6, l0 - 1.2, 2.75):
                c_ = m[0] + u0 * a + u1 * v
                pt = Point(c_)
                cell = Polygon([c_ + u0 * 1.1 + u1 * 2.3, c_ - u0 * 1.1 + u1 * 2.3, c_ - u0 * 1.1 - u1 * 2.3, c_ + u0 * 1.1 - u1 * 2.3])
                if p.buffer(0.4).contains(cell) and not service.intersects(cell) and (kd is None or kd.query(c_)[0] > 3):
                    spots.append((c_[0], c_[1], math.degrees(math.atan2(u1[0], u1[1]))))
F["spots"] = [[q(a), q(b), int(round(c_))] for a, b, c_ in spots if in_world(a, b)]
print("parking spots", len(F["spots"]))

# ground areas drawn crisply near the player
F["areas"] = []
AK = {"pitch": 1, "parking": 2, "playground": 3, "plaza": 4, "cemetery": 5, "industrial": 6, "park": 7, "track": 8}
for t, p in AREAS:
    k = None
    if t.get("leisure") in ("pitch", "playground", "track"):
        k = AK["track" if t["leisure"] == "track" else t["leisure"]]
    elif t.get("amenity") == "parking":
        k = 2
    elif t.get("highway") in ("pedestrian",) and t.get("area") == "yes":
        k = 4
    elif t.get("landuse") == "cemetery":
        k = 5
    if k and WORLD.contains(p):
        F["areas"].append([k, t.get("sport", ""), t.get("surface", ""), t.get("name", ""), [q(v) for c_ in list(p.simplify(0.2).exterior.coords)[:-1] for v in c_]])
F["pools"] = [[q(v) for c_ in list(p.exterior.coords)[:-1] for v in c_] for t, p in AREAS if t.get("leisure") == "swimming_pool" and WORLD.contains(p)]

# points of interest. Personal names of doctors etc. are dropped on purpose.
F["pois"] = []
SKIP = {"parking_space", "bench", "waste_basket", "hunting_stand", "vending_machine", "parcel_locker", "bicycle_parking", "trolley_bay",
        "recycling", "game_feeding", "telephone", "drinking_water", "post_box", "shelter", "grave_yard", "driving_school", "company", "it",
        "accountant", "insurance", "estate_agent", "construction_company", "association", "ngo", "coworking", "information", "picnic_table", "nature_reserve"}
GEN = {"doctors": "Orvosi rendelő", "dentist": "Fogászat", "veterinary": "Állatorvos"}
items = [(x, z, t) for x, z, t in NODES.values() if t] + [(p.representative_point().x, p.representative_point().y, t) for t, p in AREAS]
bpolys = [Polygon([(b[9][k] / 10, b[9][k + 1] / 10) for k in range(0, len(b[9]), 2)]) for b in bout]
bst = STRtree(bpolys)
seen = set()
for x, z, t in items:
    if not in_world(x, z):
        continue
    for key in ("shop", "amenity", "tourism", "leisure", "historic", "craft", "natural", "railway", "place"):
        v = t.get(key)
        if not v or v in SKIP:
            continue
        if key in ("natural",) and v not in ("peak", "cave_entrance", "spring"):
            continue
        if key == "railway" and v != "station" or key == "place" and v not in ("suburb", "neighbourhood", "locality", "quarter", "hamlet", "town"):
            continue
        if key == "leisure" and v in ("pitch", "swimming_pool", "garden", "track", "outdoor_seating") and not t.get("name"):
            continue
        nm = t.get("name", "")
        if v in GEN:
            nm = GEN[v]
        if not nm and v not in ("atm", "toilets", "viewpoint", "playground", "fuel", "pharmacy", "cafe", "restaurant", "supermarket", "convenience", "picnic_site"):
            continue
        k = (v, nm, round(x / 25), round(z / 25))
        if k in seen:
            continue
        seen.add(k)
        pt = Point(x, z)
        bi = -1
        if key not in ("natural", "place") and v not in ("viewpoint", "picnic_site", "playground", "peak", "memorial", "wayside_cross", "artwork", "archaeological_site"):
            cand = [c_ for c_ in bst.query(pt.buffer(30)) if bout[c_][0] not in (1, 9, 10, 11, 14) or bpolys[c_].contains(pt)]
            cand.sort(key=lambda c_: bpolys[c_].distance(pt))
            if cand and bpolys[cand[0]].distance(pt) < 28:
                bi = int(cand[0])
        F["pois"].append([key, v, nm, q(x), q(z), bi])
        break
print("pois", len(F["pois"]))

# bus lines
# The town loop strings together real stops (by name + side of the street) in the order the KanyarGO town bus visits districts.
LINES = {"Kék járat": [("Biatorbágy, vasútállomás", 786, -632), ("Biatorbágy, Vendel tér", 423, -361), ("Biatorbágy, Vasút utca", 165, 343),
                       ("Biatorbágy, Kolozsvári utca", -352, 675), ("Biatorbágy, Orvosi rendelő", -834, 846), ("Biatorbágy, Szentháromság tér", -1133, 1028),
                       ("Biatorbágy, Kálvin tér", -910, 1543), ("Barackvirág utca", -476, 1461), ("Patak utca", -116, 1150)],
         "Zöld járat": [("Biatorbágy, Fő tér", 26, 62), ("Akácfa utca", -313, -189), ("Meserét Óvoda", -543, -315), ("Juhász Gyula utca", -896, -499),
                        ("Hunyadi u", -883, 413), ("Csicsergő Óvoda", -1168, 802), ("Biatorbágy, Orvosi rendelő", -875, 864), ("Jókai utca", -412, 255), ("Faluház", 82, 102),
                        ("Biatorbágy, Völgyhíd", 663, 221), ("Biatorbágy, Meggyfa utca", 926, 52)]}
F["busLines"] = []
for ln, st_ in LINES.items():
    out = []
    for nm, x, z in st_:
        k = min(range(len(F["busStops"])), key=lambda i: abs(F["busStops"][i][0] / 10 - x) + abs(F["busStops"][i][1] / 10 - z))
        assert F["busStops"][k][3] == nm, (nm, F["busStops"][k])
        out.append(k)
    F["busLines"].append([ln, out])
F["viaduct"] = dict(level=VLEVEL, decks=[[[q(v) for v in p_] for p_ in d_] for d_ in (
    [way_pts(407308256)[0], way_pts(172569172)[0], way_pts(172569172)[1], way_pts(407308251)[1]],
    [way_pts(407308258)[1], way_pts(77008117)[0], way_pts(77008117)[1], way_pts(407308260)[1]])])
F["rels"] = []
for rid, (mem, t) in RELS.items():
    if t.get("place") in ("suburb",) or rid in (113461, 11132336, 7640421):
        for p in rel_polys(mem):
            p = p.simplify(6)
            F["rels"].append([t.get("name", ""), 1 if rid == 113461 else 0, [q(v) for c_ in list(p.exterior.coords)[:-1] for v in c_]])

# ---------------------------------------------------------------- write
os.makedirs(OUT, exist_ok=True)
hi = np.clip(np.round(hgt / 0.02), 0, 65535).astype(np.uint16)
cv = np.zeros((NZ, NX), np.uint8)
cv[:-1, :-1] = cover
Image.fromarray(np.stack([hi >> 8, hi & 255, cv], -1).astype(np.uint8), "RGB").save(os.path.join(OUT, "terrain.png"), optimize=True)
hx = np.arange(161) * 250.0 - 20000 + 230
hz = np.arange(161) * 250.0 - 20000 + 1420
HX, HZ = np.meshgrid(hx, hz)
dsm = ndi.gaussian_filter(dem, 3)
hor = dem_at(HX.ravel(), HZ.ravel(), dsm).reshape(161, 161)
ho = np.round(hor * 10).astype(np.uint16)
Image.fromarray(np.stack([ho >> 8, ho & 255, ho * 0], -1).astype(np.uint8), "RGB").save(os.path.join(OUT, "horizon.png"), optimize=True)


def dump(name, obj):
    with open(os.path.join(OUT, name), "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))


dump("roads.json", dict(names=names, nodes=gnodes, edges=gedges))
dump("buildings.json", dict(types=TYPES, list=bout))
dump("features.json", F)
dump("meta.json", dict(x0=X0, z0=Z0, w=W, h=H, cell=CELL, chunk=CHUNK, nx=NX, nz=NZ, unit=0.02, lat0=LAT0, lon0=LON0, kx=KX, ky=KY,
                       horizon=dict(n=161, step=250, x0=float(hx[0]), z0=float(hz[0])), cover=C,
                       attribution="Map data © OpenStreetMap contributors (ODbL). Elevation: SRTM / Mapzen Terrain Tiles."))
pickle.dump(dict(hgt=hgt, cover=cover), open(os.path.join(CACHE, "debug.pkl"), "wb"))
for f in sorted(os.listdir(OUT)):
    print(f, os.path.getsize(os.path.join(OUT, f)) // 1024, "KB")
