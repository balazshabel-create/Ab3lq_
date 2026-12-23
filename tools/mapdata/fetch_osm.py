#!/usr/bin/env python3
"""Download the raw map sources for the Biatorbágy area into tools/mapdata/.cache/.

* OpenStreetMap vector data (ODbL) via the OSM API `map` call, in 20 small tiles.
  Overpass would be the natural choice, but every public mirror was down when the
  map was first built, so the pipeline does not depend on it.
* One SRTM/Terrain-Tiles "skadi" height tile (N47E018, 1 arc-second).

Already downloaded tiles are kept, so re-running is cheap and polite to the servers.
"""
import os
import subprocess
import time

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, ".cache")
SOUTH, NORTH, WEST, EAST = 47.4240, 47.4990, 18.7600, 18.8930
ROWS, COLS = 4, 5
UA = "town-sim-mapbuilder/0.1"
DEM = "https://s3.amazonaws.com/elevation-tiles-prod/skadi/N47/N47E018.hgt.gz"


def complete(path):
    if not os.path.exists(path) or os.path.getsize(path) < 500:
        return False
    with open(path, "rb") as f:
        f.seek(-20, 2)
        return b"</osm>" in f.read()


def curl(url, out):
    return subprocess.run(
        ["curl", "-sS", "-m", "180", "--compressed", "-A", UA, "-o", out, "-w", "%{http_code}", url],
        capture_output=True, text=True).stdout


def main():
    os.makedirs(CACHE, exist_ok=True)
    for r in range(ROWS):
        for c in range(COLS):
            s = SOUTH + (NORTH - SOUTH) * r / ROWS
            n = SOUTH + (NORTH - SOUTH) * (r + 1) / ROWS
            w = WEST + (EAST - WEST) * c / COLS
            e = WEST + (EAST - WEST) * (c + 1) / COLS
            out = os.path.join(CACHE, f"m_{r}_{c}.osm")
            for attempt in range(4):
                if complete(out):
                    break
                url = f"https://api.openstreetmap.org/api/0.6/map?bbox={w:.5f},{s:.5f},{e:.5f},{n:.5f}"
                print(os.path.basename(out), curl(url, out), flush=True)
                time.sleep(1 + 4 * attempt)
            else:
                raise SystemExit(f"could not download {out}")
    dem = os.path.join(CACHE, "N47E018.hgt.gz")
    if not os.path.exists(dem):
        print("dem", curl(DEM, dem))


if __name__ == "__main__":
    main()
