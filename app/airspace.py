"""Airspaces of the world with their vertical limits, from openAIP (CC BY-NC 4.0).

openAIP publishes one OpenAir file per country. A file is downloaded when the map
first shows that country, and then kept in cache/airspace for a month.
Run this file to rebuild data/airspace_index.json (which country covers what).
"""
import http.client
import json
import re
import threading
import time
import urllib.request
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
CACHE, INDEX = HERE / 'cache' / 'airspace', HERE / 'data' / 'airspace_index.json'
SOURCE = 'https://storage.openaip.net/openaip-system-exports/{}_asp_v2.txt'
CELL = 4                    # degrees
KEEP = 30 * 86400           # seconds until a file is downloaded again
FORMAT = 1                  # of the files in the cache
UNLIMITED = 99900           # ft; FL999 in the data
SPECIAL = {'P', 'R', 'Q', 'TSA', 'TRA', 'MTA', 'WARNING', 'ALERT'}
TYPES = {'CTR': 'ctr', 'MATZ': 'ctr', 'ATZ': 'ctr', 'TMA': 'tma', 'CTA': 'cta', 'ACCSEC': 'cta', 'AWY': 'cta',
         'FIR': 'fir', 'UIR': 'fir'}


def category(kind, cls, name):
    """What an area is to a controller. Countries code the same thing differently."""
    if kind in SPECIAL:
        return 'special'
    out = TYPES.get(kind, 'other')
    if kind == 'CTR' and (cls in 'BC' and ' CTR' not in f' {name}' and 'CONTROL ZONE' not in name
                          or re.search(r'\bAPP(ROACH)?\b|[A-Z]{4}AP(P|\d)', name)):
        return 'tma'                        # class B and C shelves, Chinese approach sectors
    if kind in ('CTR', 'CTA') and re.match(r'[A-Z]{4}AR\d', name):
        return 'cta'
    if kind == 'NONE' and re.search(r'\b(ACA|PCA|TCA)\b', name):
        return 'tma'                        # Japan
    if kind == 'NONE' and cls == 'D':
        return 'ctr'
    if kind == 'ATZ' and cls == 'G' or kind == 'CTA' and cls in 'EG' and cls:
        return 'other'
    return out


def limit(text):
    """'FL95', '3000ft AMSL', '700ft AGL', 'GND' -> feet, above ground?"""
    m = re.match(r'FL\s*(\d+)', text)
    if m:
        return int(m[1]) * 100, False
    m = re.match(r'(\d+)\s*(ft|m)\s*(AMSL|AGL)?', text)
    if m:
        return round(int(m[1]) * (3.28084 if m[2] == 'm' else 1)), m[3] == 'AGL'
    return (0, True) if text.startswith(('GND', 'SFC')) else (None, False)


def simplify(pts, tolerance=0.0012):
    """Douglas-Peucker on a closed ring."""
    n = len(pts)
    if n < 6:
        return pts
    scale = np.array([np.cos(np.radians(pts[:, 1].mean())), 1.0])
    p = pts * scale
    keep = np.zeros(n, bool)
    far = int(np.argmax(((p - p[0]) ** 2).sum(1)))
    keep[[0, far, n - 1]] = True
    todo = [(0, far), (far, n - 1)]
    while todo:
        a, b = todo.pop()
        if b - a < 2:
            continue
        d, q = p[b] - p[a], p[a + 1:b] - p[a]
        length = np.hypot(*d)
        off = np.abs(d[0] * q[:, 1] - d[1] * q[:, 0]) / length if length > 1e-12 else np.hypot(q[:, 0], q[:, 1])
        i = int(np.argmax(off))
        if off[i] > tolerance:
            keep[a + 1 + i] = True
            todo += [(a, a + 1 + i), (a + 1 + i, b)]
    return pts[keep]


def parse(text, country, ground=lambda lat, lon: 0):
    """OpenAir text -> list of areas. ground() gives the terrain level in ft."""
    out = []
    point = re.compile(r'^DP (\d+):(\d+):(\d+(?:\.\d+)?) ([NS])\s+(\d+):(\d+):(\d+(?:\.\d+)?) ([EW])', re.M)
    for n, block in enumerate(re.split(r'\n(?=AC )', text.replace('\r', ''))):
        if not block.startswith('AC '):
            continue
        tag = dict(re.findall(r'^(A[CYNLH]) (.*)$', block, re.M))
        cls, kind, name = tag['AC'].strip(), tag.get('AY', 'NONE').strip(), tag.get('AN', '').strip()
        cls = '' if cls == 'UNC' else cls
        pts = np.array([((int(d) + int(e) / 60 + float(f) / 3600) * (-1 if g == 'W' else 1),
                         (int(a) + int(b) / 60 + float(c) / 3600) * (-1 if s == 'S' else 1))
                        for a, b, c, s, d, e, f, g in point.findall(block)], float)
        low, high = tag.get('AL', '').strip(), tag.get('AH', '').strip()
        (lo, lo_agl), (hi, hi_agl) = limit(low), limit(high)
        if len(pts) < 4 or lo is None or hi is None:
            continue
        pts[:, 0] = np.degrees(np.unwrap(np.radians(pts[:, 0])))      # across 180 degrees
        pts = simplify(pts)
        if np.allclose(pts[0], pts[-1]):
            pts = pts[:-1]
        if len(pts) < 3:
            continue
        x, y = pts[:, 0] * np.cos(np.radians(pts[:, 1].mean())), pts[:, 1]
        x, y = x - x[0], y - y[0]
        area = abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2 * 3600
        if (lo_agl and lo) or (hi_agl and hi):
            level = ground(pts[:, 1].mean(), pts[:, 0].mean())
            lo, hi = lo + level * bool(lo_agl and lo), hi + level * bool(hi_agl and hi)
        if hi <= lo or area < 0.05:
            continue
        out.append(dict(
            id=f'{country}{n}', n=name[:60], k=category(kind, cls, name.upper()), t=kind, c=cls, lo=int(lo), hi=int(hi),
            l=low, h='UNL' if hi >= UNLIMITED else high, a=round(area, 1),
            b=[round(float(v), 3) for v in (*pts[:, ::-1].min(0), *pts[:, ::-1].max(0))],      # s, w, n, e
            p=[round(float(v), 4) for v in pts.ravel()]))
    return out


def fetch(country):
    req = urllib.request.Request(SOURCE.format(country), headers={'User-Agent': 'BlueSky-Radar/1.0'})
    for left in (2, 1, 0):          # large files on a slow line are sometimes cut off
        try:
            with urllib.request.urlopen(req, timeout=60) as res:
                return res.read().decode('utf-8', 'replace')
        except (http.client.IncompleteRead, ConnectionError, TimeoutError):
            if not left:
                raise
            time.sleep(1)


class Airspaces:
    def __init__(self):
        self.ground = None          # set when BlueSky's airports are there
        self.index = json.loads(INDEX.read_text()) if INDEX.exists() else {}
        self.areas, self.state = {}, {}         # by country; 'busy' or time of the next try
        self.lock = threading.Lock()
        self.slots = threading.Semaphore(3)

    def set_airports(self, lat, lon, elev_ft):
        lat, lon, elev = (np.asarray(v, float) for v in (lat, lon, elev_ft))

        def ground(la, lo):
            d = np.abs(lat - la) + np.abs(lon - lo) * np.cos(np.radians(la))
            i = int(np.argmin(d))
            return float(elev[i]) if d[i] < 1.0 else 0.0
        self.ground = ground

    def countries(self, box):
        s, w, n, e = box
        rows = range(int(s // CELL), int(n // CELL) + 1)
        cols = {c % (360 // CELL) for c in range(int(w // CELL), int(e // CELL) + 1)}
        return [cc for cc, cells in self.index.items() if any(r in rows and c in cols for r, c in cells)]

    def load(self, cc):
        path = CACHE / f'{cc}.json'
        try:
            with self.slots:
                old = None
                if path.exists():
                    old = json.loads(path.read_text('utf-8'))
                    old = old['areas'] if old.get('format') == FORMAT else None
                if old is not None:
                    self.areas[cc] = old
                if old is None or time.time() - path.stat().st_mtime > KEEP:
                    areas = parse(fetch(cc), cc, self.ground)
                    CACHE.mkdir(parents=True, exist_ok=True)
                    tmp = path.with_suffix('.tmp')
                    tmp.write_text(json.dumps(dict(format=FORMAT, areas=areas), ensure_ascii=False), 'utf-8')
                    tmp.replace(path)
                    self.areas[cc] = areas
            self.state[cc] = float('inf')
        except Exception as e:      # this area has no airspaces for now; try again later
            print(f'Airspaces of {cc}: {e}')
            self.state[cc] = time.time() + 120

    def query(self, box, kinds, smallest, most=900):
        """Areas of some kinds in a box; smallest: the least useful size in degrees."""
        s, w, n, e = box
        found, wait, failed = [], [], []
        for cc in self.countries(box):
            with self.lock:
                state = self.state.get(cc, 0)
                if state != 'busy' and state < time.time() and self.ground:
                    self.state[cc] = state = 'busy'
                    threading.Thread(target=self.load, args=(cc,), daemon=True).start()
            if cc not in self.areas:
                (wait if state == 'busy' else failed).append(cc.upper())
            for a in self.areas.get(cc, ()):
                b = a['b']
                if a['k'] not in kinds or b[0] > n or b[2] < s or max(b[2] - b[0], b[3] - b[1]) < smallest:
                    continue
                if any(b[1] + t <= e and b[3] + t >= w for t in (-360, 0, 360)):
                    found.append(a)
        total = len(found)
        if total > most:
            found = sorted(found, key=lambda a: -a['a'])[:most]
        return dict(areas=found, total=total, wait=wait, failed=failed)


def build_index():
    page = urllib.request.urlopen('http://download.xcsoar.org/repository', timeout=60).read().decode('utf-8', 'replace')
    index = json.loads(INDEX.read_text()) if INDEX.exists() else {}     # goes on where it stopped
    for cc in sorted(set(re.findall(r'exports/(\w\w)_asp_v2', page)) - index.keys()):
        try:
            text = fetch(cc)
        except (OSError, http.client.HTTPException) as e:
            print(cc, e)
            continue
        cells = set()
        for a in parse(text, cc):
            b = a['b']
            if a['k'] == 'fir' and b[3] - b[1] > 60:
                continue            # oceanic
            cells |= {(r, c % (360 // CELL)) for r in range(int(b[0] // CELL), int(b[2] // CELL) + 1)
                      for c in range(int(b[1] // CELL), int(b[3] // CELL) + 1)}
        if cells:
            index[cc] = sorted(cells)
        print(cc, len(text) // 1000, 'kB', len(cells), 'cells', flush=True)
        INDEX.write_text(json.dumps(index, separators=(',', ':')))
        time.sleep(0.3)


if __name__ == '__main__':
    build_index()
