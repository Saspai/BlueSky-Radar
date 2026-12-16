"""Finds routes over the airway network and puts them in BlueSky's flight plans."""
import time
from collections import OrderedDict

import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra

import bluesky as bs

NM, FT = 1852.0, 0.3048
UPPER_FL = 245          # boundary between lower and upper airspace
CONNECT_NM = 60.0       # normal distance between an airport/aircraft and the network
CONNECT_MAX = 150.0     # ... and where nothing is nearer than that
OFF_AIRWAY = 1.2        # cost of a mile flown off the airways
WRONG_LEVEL = 2.0       # cost of a mile on an airway for another altitude band
MAX_DETOUR = 1.6        # fly direct when the airways need a longer detour


def dist_nm(lat0, lon0, lat1, lon1):
    la0, la1 = np.radians(lat0), np.radians(lat1)
    h = np.sin((la1 - la0) / 2) ** 2 + \
        np.cos(la0) * np.cos(la1) * np.sin(np.radians(np.subtract(lon1, lon0)) / 2) ** 2
    return 2 * 3440.065 * np.arcsin(np.minimum(1.0, np.sqrt(h)))


def bearing(lat0, lon0, lat1, lon1):
    la0, la1, dlon = np.radians(lat0), np.radians(lat1), np.radians(np.subtract(lon1, lon0))
    return np.degrees(np.arctan2(np.sin(dlon) * np.cos(la1),
                                 np.cos(la0) * np.sin(la1) - np.sin(la0) * np.cos(la1) * np.cos(dlon)))


class Planner:
    def __init__(self, fixes, legs):
        self.base = fixes, legs
        self.auto = True
        self.set_network({})
        self.reset()

    def reset(self):
        self.tried = {}         # callsign -> destination for which a route was sought
        self.via = {}           # callsign -> description of the route in use
        self.climbing = set()   # callsigns that get VNAV once at cruise level
        self.todo = OrderedDict()
        self.next_scan = 0.0
        self.hold = set()       # callsigns that follow real data: no routes for these

    # ------------------------------------------------------------------ network
    def set_network(self, imports):
        """Build the graph from BlueSky's airways plus the imported ones."""
        fixes, legs = list(self.base[0]), list(self.base[1])
        index = {(n, round(la, 3), round(lo, 3)): i for i, (n, la, lo) in enumerate(fixes)}

        def fix(name, lat, lon):
            key = (name.upper(), round(lat, 3), round(lon, 3))
            if key not in index:
                index[key] = len(fixes)
                fixes.append((name.upper(), lat, lon))
            return index[key]
        for rows in imports.values():
            for aw, f, la0, lo0, t, la1, lo1, low, up in rows:
                legs.append((aw.upper(), fix(f, la0, lo0), fix(t, la1, lo1), low, up))
        self.hidden = self.superseded(fixes, legs)
        legs = [g for i, g in enumerate(legs) if i not in self.hidden]
        self.fixes = fixes
        self.lat = np.array([f[1] for f in fixes])
        self.lon = np.array([f[2] for f in fixes])
        a, b = np.array([g[1] for g in legs]), np.array([g[2] for g in legs])
        low, up = np.array([g[3] for g in legs]), np.array([g[4] for g in legs])
        dist = np.maximum(0.01, dist_nm(self.lat[a], self.lon[a], self.lat[b], self.lon[b]))
        self.names = {}
        for (name, i, j, *_), ok in zip(legs, a != b):
            if ok:
                self.names.setdefault((min(i, j), max(i, j)), []).append(name)
        self.edges = {}
        for band, fits in (('high', up > UPPER_FL), ('low', low < UPPER_FL)):
            # csr_matrix adds up duplicate entries, so keep the cheapest of each pair
            cost = np.where(fits, dist, dist * WRONG_LEVEL)
            order = np.argsort(cost, kind='stable')
            pairs = np.minimum(a, b)[order] * len(fixes) + np.maximum(a, b)[order]
            _, first = np.unique(pairs, return_index=True)
            keep = order[first]
            self.edges[band] = a[keep], b[keep], cost[keep]
        self.solved = OrderedDict()
        self.tried = {}

    def superseded(self, fixes, legs):
        """Original legs that are replaced by an imported airway of the same name.

        Names are re-used around the world, so only legs near the imported one count.
        """
        own = len(self.base[1])
        new = {}
        for name, a, b, *_ in legs[own:]:
            new.setdefault(name, set()).update((a, b))
        hidden = set()
        for name, points in new.items():
            new[name] = np.array([fixes[i][1:] for i in points], dtype=float)
        for i, (name, a, b, *_) in enumerate(legs[:own]):
            if name in new:
                lat, lon = new[name].T
                if min(dist_nm(*fixes[k][1:], lat, lon).min() for k in (a, b)) < 100:
                    hidden.add(i)
        return hidden

    def solve(self, dest, band):
        """Cost and next fix towards the destination, for every fix."""
        key = (round(dest[0], 4), round(dest[1], 4), band)
        if key not in self.solved:
            d = dist_nm(dest[0], dest[1], self.lat, self.lon)
            near = np.flatnonzero(d <= CONNECT_NM)
            if not near.size:
                near = np.argsort(d)[:5]
                near = near[d[near] <= CONNECT_MAX]
            n = len(self.fixes)
            a, b, cost = self.edges[band]
            graph = csr_matrix((np.concatenate([cost, np.maximum(0.01, d[near] * OFF_AIRWAY)]),
                                (np.concatenate([a, near]), np.concatenate([b, np.full(near.size, n)]))),
                               shape=(n + 1, n + 1))
            total, nxt = dijkstra(graph, directed=False, indices=n, return_predecessors=True)
            self.solved[key] = total[:n], nxt
            if len(self.solved) > 30:
                self.solved.popitem(last=False)
        return self.solved[key]

    def find(self, pos, trk, dest, band):
        """Fix indices from the aircraft position to the destination, or None."""
        direct = float(dist_nm(*pos, *dest))
        if direct < CONNECT_NM:
            return None
        total, nxt = self.solve(dest, band)
        d = dist_nm(*pos, self.lat, self.lon)
        turn = np.abs((bearing(*pos, self.lat, self.lon) - trk + 180) % 360 - 180)
        for radius in (CONNECT_NM, CONNECT_MAX):
            ok = np.flatnonzero((d > 5) & (d <= radius) & np.isfinite(total))
            if ok.size:
                break
        else:
            return None
        score = d[ok] * OFF_AIRWAY + turn[ok] / 6 + total[ok]
        i, path = int(ok[np.argmin(score)]), []
        while 0 <= i < len(self.fixes) and len(path) < 400:
            path.append(i)
            i = int(nxt[i])
        length = d[path[0]] + sum(
            dist_nm(self.lat[p], self.lon[p], self.lat[q], self.lon[q]) for p, q in zip(path, path[1:]))
        length += dist_nm(self.lat[path[-1]], self.lon[path[-1]], *dest)
        return path if len(path) > 1 and length <= MAX_DETOUR * direct else None

    def describe(self, path):
        """Flight-plan notation: entry fix, airway, fix, airway, ..., exit fix."""
        out, i = [self.fixes[path[0]][0] or '-'], 0
        while i < len(path) - 1:
            best, reach = None, i
            for name in self.names.get((min(path[i], path[i + 1]), max(path[i], path[i + 1])), []):
                j = i + 1
                while j < len(path) - 1 and name in self.names.get(
                        (min(path[j], path[j + 1]), max(path[j], path[j + 1])), []):
                    j += 1
                if j > reach:
                    best, reach = name, j
            if best is None:
                break
            out += [best, self.fixes[path[reach]][0] or '-']
            i = reach
        return ' '.join(out)

    # -------------------------------------------------------------- flight plans
    def write(self, idx, points):
        """Replace everything between origin and destination by the given points:
        (name, lat, lon), and optionally altitude [m] and speed as BlueSky stores them."""
        rte = bs.traf.ap.route[idx]
        keep = [(rte.wpname[i], rte.wplat[i], rte.wplon[i], rte.wptype[i], rte.wpalt[i], rte.wpspd[i])
                for i in range(len(rte.wpname)) if rte.wptype[i] in (rte.orig, rte.dest)]
        rte.__init__(bs.traf.id[idx])
        orig = [w for w in keep if w[3] == rte.orig]
        dest = [w for w in keep if w[3] == rte.dest]
        middle = [(n or 'WP', la, lo, rte.wpnav, *(more or (-999., -999.))) for n, la, lo, *more in points]
        for name, la, lo, kind, alt, spd in orig + middle + dest:
            if kind == rte.wpnav:
                name = rte.get_available_name(rte.wpname, name, 3)
            rte.insert_wpt_data(len(rte.wpname), name, la, lo, kind, alt, spd)
        rte.nwp = len(rte.wpname)
        if rte.nwp == len(orig):
            bs.traf.swlnav[idx] = bs.traf.swvnav[idx] = False       # nothing to follow: keep the heading
            return
        rte.calcfp()
        rte.iactwp = len(orig)
        # direct() leaves these two as they were for the previous route
        bs.traf.actwp.next_qdr[idx] = rte.getnextqdr()
        bs.traf.actwp.swlastwp[idx] = rte.iactwp == rte.nwp - 1
        rte.direct(idx, rte.wpname[rte.iactwp])
        self.engage(idx)

    def engage(self, idx):
        """Follow the flight plan. BlueSky's VNAV stops a climb at every waypoint
        when the destination is below, so it is only switched on after the climb."""
        rte = bs.traf.ap.route[idx]
        limits = any(alt >= 0 and kind == rte.wpnav for alt, kind in zip(rte.wpalt[max(0, rte.iactwp):], rte.wptype[max(0, rte.iactwp):]))
        climbing = not limits and bs.traf.selalt[idx] > bs.traf.alt[idx] + 100 * FT
        bs.traf.swlnav[idx] = True
        bs.traf.swvnav[idx] = not climbing
        if climbing:
            self.climbing.add(bs.traf.id[idx])
        else:
            self.climbing.discard(bs.traf.id[idx])

    def finish_climbs(self):
        for acid in list(self.climbing):
            idx = bs.traf.id2idx(acid)
            if not isinstance(idx, int) or idx < 0 or not bs.traf.swlnav[idx]:
                self.climbing.discard(acid)     # gone, or under manual control
                continue
            alt, dest = bs.traf.alt[idx] / FT, self.destination(idx)
            left = 1e9 if dest is None else float(
                dist_nm(float(bs.traf.lat[idx]), float(bs.traf.lon[idx]), *dest))
            # A descent at 3 degrees takes about a mile per 318 ft
            if alt > bs.traf.selalt[idx] / FT - 50 or left < alt / 318 + 5:
                self.climbing.discard(acid)
                bs.stack.process([(f'VNAV {acid} ON', b'radar')])

    def destination(self, idx):
        rte = bs.traf.ap.route[idx]
        if bs.traf.ap.dest[idx] and rte.wpname and rte.wptype[-1] == rte.dest:
            return rte.wplat[-1], rte.wplon[-1]
        return None

    def plan(self, idx):
        """Route one aircraft over the airways. Returns False if it stays direct."""
        acid, dest = bs.traf.id[idx], self.destination(idx)
        self.tried[acid] = bs.traf.ap.dest[idx]
        if dest is None:
            return False
        fl = max(bs.traf.alt[idx], bs.traf.selalt[idx]) / FT / 100
        path = self.find((float(bs.traf.lat[idx]), float(bs.traf.lon[idx])), float(bs.traf.trk[idx]),
                         dest, 'high' if fl > UPPER_FL else 'low')
        if path is None:
            if self.via.pop(acid, None):
                self.write(idx, [])
            return False
        self.write(idx, [self.fixes[i] for i in path])
        self.via[acid] = self.describe(path)
        return True

    def follow(self, idx, name, points):
        """Fly along one specific airway, given as an ordered list of fixes."""
        lat, lon = (np.array([float(p[k]) for p in points]) for k in (1, 2))
        pos = float(bs.traf.lat[idx]), float(bs.traf.lon[idx])
        trk, dest = float(bs.traf.trk[idx]), self.destination(idx)
        d = dist_nm(*pos, lat, lon)
        turn = np.abs((bearing(*pos, lat, lon) - trk + 180) % 360 - 180)
        first = int(np.argmin(d + turn / 3 + np.where(d < 3, 1000, 0)))
        if dest is not None:
            last = int(np.argmin(dist_nm(*dest, lat, lon)))
        else:   # no destination: take the direction that needs the smallest turn
            def angle(j):
                if not 0 <= j < len(points):
                    return 999.0
                leg = bearing(lat[first], lon[first], lat[j], lon[j])
                return abs((leg - trk + 180) % 360 - 180)
            last = len(points) - 1 if angle(first + 1) <= angle(first - 1) else 0
        step = 1 if last >= first else -1
        chosen = points[first:last + step if last + step >= 0 else None:step]
        self.write(idx, [(str(p[0]).upper(), float(p[1]), float(p[2])) for p in chosen])
        acid = bs.traf.id[idx]
        self.tried[acid] = bs.traf.ap.dest[idx]
        self.via[acid] = f'{chosen[0][0] or "-"} {name} {chosen[-1][0] or "-"}'

    def direct(self, idx):
        """Leave the airways and fly straight to the destination."""
        acid = bs.traf.id[idx]
        self.via.pop(acid, None)
        self.tried[acid] = bs.traf.ap.dest[idx]
        self.write(idx, [])

    def edit(self, idx, points):
        """Fly the waypoints that the user has put together: (name, lat, lon, altitude [ft] or None, speed or None)."""
        acid = bs.traf.id[idx]
        self.via.pop(acid, None)                        # no longer ours to change
        self.tried[acid] = bs.traf.ap.dest[idx]
        for flights in self.todo.values():
            flights.discard(acid)
        self.write(idx, [(n, la, lo, -999. if alt is None else alt * FT, -999. if spd is None else spd)
                         for n, la, lo, alt, spd in points])

    def set_auto(self, on):
        self.auto = on
        self.todo.clear()
        if on:
            self.tried = {}
        else:
            for acid in list(self.via):
                idx = bs.traf.id2idx(acid)
                if isinstance(idx, int) and idx >= 0:
                    self.direct(idx)
            self.via = {}

    def update(self):
        """Called from the main loop: plans a few new flights at a time."""
        now = time.time()
        if now >= self.next_scan:
            self.next_scan = now + 1.0
            alive = set(bs.traf.id)
            for table in (self.tried, self.via):
                for acid in table.keys() - alive:
                    del table[acid]
            self.finish_climbs()
            if self.auto:
                for idx, (acid, dest) in enumerate(zip(bs.traf.id, bs.traf.ap.dest)):
                    if not dest or acid in self.hold or self.tried.get(acid) == dest:
                        continue
                    rte = bs.traf.ap.route[idx]
                    # Leave routes alone that the scenario or the user has specified
                    if acid in self.via or all(t in (rte.orig, rte.dest) for t in rte.wptype):
                        self.todo.setdefault(dest, set()).add(acid)
        end = now + 0.03
        while self.todo and time.time() < end:
            _, flights = self.todo.popitem(last=False)
            for acid in flights:
                idx = bs.traf.id2idx(acid)
                if isinstance(idx, int) and idx >= 0:
                    self.plan(idx)
