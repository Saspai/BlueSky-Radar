"""BlueSky Radar: runs a BlueSky simulation and serves a live web map of it.

The simulation runs in the main thread. HTTP requests are handled in other
threads and never touch simulation state directly: they submit small jobs that
the main loop executes between two simulation steps.
"""
import argparse
import datetime
import json
import mimetypes
import os
import queue
import re
import signal
import sys
import threading
import time
import webbrowser
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import numpy as np

# Import no BlueSky submodules here: those read the settings on import, and
# would pick the slow Python geo functions when loaded before bs.init().
import bluesky as bs

from airspace import Airspaces
from airways import Planner
from live import LiveError, LiveFeed
from routes import Routes
from twin import Twin
from wind import Wind

WEB = Path(__file__).resolve().parent / 'web'
IMPORTS = Path(__file__).resolve().parent / 'imported_airways.json'
MAX_IMPORT_LEGS = 200000
SNAPSHOT_DT = 0.25      # [s] wall-clock interval between traffic snapshots
TRAIL_DT = 5.0          # [s] simulated time between two trail points
TRAIL_MAX = 900         # trail is thinned when it grows beyond this
TRAILS_PERIOD = 1800     # [s] simulated time of the trails sent for all aircraft
SPEEDS = (1, 2, 5, 10, 20, 50)
ft, kts, nm = 0.3048, 0.514444, 1852.0     # [m], [m/s], [m]
fpm = ft / 60.0                             # [m/s]
WP_PRIORITY = {'VOR': 0, 'TACAN': 1, 'DME': 1, 'NDB': 2}


def dumps(obj):
    """Compact JSON bytes, accepting numpy scalars and arrays."""
    def default(o):
        if isinstance(o, np.ndarray):
            return o.tolist()
        if isinstance(o, np.generic):
            return o.item()
        return str(o)
    return json.dumps(obj, default=default, separators=(',', ':'), ensure_ascii=False).encode()


def rounded(values, digits):
    """Array to a list of finite, rounded numbers (NaN is not valid JSON)."""
    return np.round(np.nan_to_num(np.asarray(values, dtype=float)), digits).tolist()


def checked_points(points):
    """Waypoints from the browser: [name, lat, lon, altitude in ft or None, speed or None]."""
    out = []
    for name, lat, lon, alt, spd in points:
        name, lat, lon = str(name).upper(), float(lat), float(lon)
        alt, spd = (None if v is None else float(v) for v in (alt, spd))
        if not re.fullmatch(r'[A-Z0-9_-]{1,16}', name) or not (abs(lat) <= 89 and abs(lon) <= 180) \
                or not (alt is None or 0 <= alt <= 60000) or not (spd is None or 0 < spd < 400):
            raise ValueError('bad request')
        out.append((name, lat, lon, alt, spd))
    if len(out) > 200:
        raise ValueError('bad request')
    return out


class Hub:
    """Distributes server-sent events to all connected browsers."""
    def __init__(self):
        self.lock = threading.Lock()
        self.clients = set()

    def add(self):
        q = queue.Queue(maxsize=60)
        with self.lock:
            self.clients.add(q)
        return q

    def remove(self, q):
        with self.lock:
            self.clients.discard(q)

    def publish(self, event, data):
        with self.lock:
            clients = list(self.clients)
        if not clients:
            return
        msg = b'event: ' + event.encode() + b'\ndata: ' + dumps(data) + b'\n\n'
        for q in clients:
            try:
                q.put_nowait(msg)
            except queue.Full:
                pass  # slow browser: skip, the next snapshot is complete anyway


class Radar:
    """Owns the simulation loop and everything derived from simulation state."""
    def __init__(self, scenario, live):
        self.hub = Hub()
        self.twin = None
        self.scenario = scenario
        self.errors = 0
        self.jobs = queue.Queue()
        self.trails = {}
        self.trail_simt = -TRAIL_DT
        self.epoch = 0
        self.view = None
        self.want_cd = True
        self.rate = 0.0
        self.log = deque(maxlen=100)
        self.rate_ref = (time.time(), 0.0)
        bs.net.send = self.on_sim_message
        self.scenarios = self.list_scenarios()
        self.airports = self.airport_table()
        db = bs.navdb
        Handler.airspaces.set_airports(db.aptlat, db.aptlon, np.asarray(db.aptelev, float) / ft)
        fixes, legs = self.airway_table()
        self.airways = dumps(dict(fixes=fixes, legs=legs))
        self.planner = Planner(fixes, legs)
        self.routes = Routes()
        live.routes.airports = self.routes.pos
        self.next_arrival_check = 0.0
        self.twin = Twin(self, live)
        self.wind = Wind(self)
        self.imports = self.load_imports()
        for legs in self.imports.values():
            self.add_to_navdb(legs)
        if self.imports:
            self.planner.set_network(self.imports)
        if scenario:
            bs.stack.stack(f'IC {scenario}')
        else:
            bs.stack.stack('CDMETHOD ON')

    # ---------------------------------------------------------------- main loop
    def run(self):
        from bluesky.core.walltime import Timer
        next_snap = 0.0
        while bs.sim.state != bs.END:
            while True:
                try:
                    func, box, done = self.jobs.get_nowait()
                except queue.Empty:
                    break
                try:
                    box['result'] = func()
                except Exception as e:  # reported to the browser, sim continues
                    box['error'] = f'{type(e).__name__}: {e}'
                done.set()
            Timer.update_timers()
            self.wind.update()
            bs.sim.update()
            self.twin.update()
            self.planner.update()
            if time.time() >= self.next_arrival_check:
                self.next_arrival_check = time.time() + 0.5
                self.routes.remove_arrived()
            self.record_trails()
            now = time.time()
            if now >= next_snap:
                next_snap = now + SNAPSHOT_DT
                self.hub.publish('snap', self.snapshot(now))

    def call(self, func, timeout=10.0):
        """Run func in the simulation thread and return its result."""
        box, done = {}, threading.Event()
        self.jobs.put((func, box, done))
        if not done.wait(timeout):
            raise TimeoutError('simulation is not responding')
        if 'error' in box:
            raise RuntimeError(box['error'])
        return box['result']

    # ------------------------------------------------- messages from simulation
    def on_sim_message(self, topic, data='', to_group=b''):
        topic = topic.decode() if isinstance(topic, bytes) else topic
        if topic == 'ECHO':
            self.echo(data.get('text', ''), data.get('flags', 0))
        elif topic == 'STACK':
            # GUI commands in scenario files end up here
            self.gui_command(data)
        elif topic == 'RESET':
            self.trails.clear()
            self.planner.reset()
            if self.twin:       # not yet during start-up
                self.twin.clear()
                self.wind.reset()
            self.trail_simt = -TRAIL_DT
            self.epoch += 1
            self.view = None
            self.rate_ref = (time.time(), 0.0)
            for legs in self.imports.values():   # a reset reloads the original navdb
                self.add_to_navdb(legs)
            if self.want_cd:
                bs.stack.process([('CDMETHOD ON', b'radar')])

    def echo(self, text, flags=0):
        entry = dict(text=str(text), error=bool(flags))
        self.errors += bool(flags)
        self.log.append(entry)
        self.hub.publish('echo', entry)

    def gui_command(self, cmdline):
        """Handle the map-related GUI commands. Returns True when handled."""
        parts = [p for p in re.split(r'[\s,]+', cmdline.strip()) if p]
        if not parts or parts[0].upper() != 'PAN' or len(parts) < 2:
            return False
        pos = None
        try:
            pos = (float(parts[1]), float(parts[2]))
        except (ValueError, IndexError):
            name = parts[1].upper()
            idx = bs.traf.id2idx(name)
            if isinstance(idx, int) and idx >= 0:
                pos = (float(bs.traf.lat[idx]), float(bs.traf.lon[idx]))
            elif name in bs.navdb.aptid:
                i = bs.navdb.aptid.index(name)
                pos = (float(bs.navdb.aptlat[i]), float(bs.navdb.aptlon[i]))
            elif name in bs.navdb.wpid:
                i = bs.navdb.wpid.index(name)
                pos = (float(bs.navdb.wplat[i]), float(bs.navdb.wplon[i]))
        if pos is None:
            return False
        self.view = dict(lat=pos[0], lon=pos[1], epoch=self.epoch)
        self.hub.publish('view', self.view)
        return True

    # -------------------------------------------------------------- live traffic
    def record_trails(self):
        if bs.sim.simt - self.trail_simt < TRAIL_DT:
            return
        self.trail_simt = bs.sim.simt
        t = bs.traf
        rows = zip(t.id, rounded(t.lat, 5), rounded(t.lon, 5),
                   rounded(t.alt / ft, 0), rounded(t.gs / kts, 0))
        alive = {}
        for acid, lat, lon, alt, gs in rows:
            trail = self.trails.get(acid) or []
            # A large jump means the callsign was re-used or the aircraft was moved
            if trail and abs(trail[-1][0] - lat) > 1.0:
                trail = []
            trail.append((lat, lon, alt, gs, round(bs.sim.simt)))
            if len(trail) > TRAIL_MAX:
                half = TRAIL_MAX // 2
                trail = trail[:half:2] + trail[half:]
            alive[acid] = trail
        self.trails = alive

    def recent_trails(self):
        """Recent positions of all aircraft, for a browser that just connected."""
        start = bs.sim.simt - TRAILS_PERIOD
        return dict(epoch=self.epoch, trails={
            acid: [(p[0], p[1], p[2], p[4]) for p in trail if p[4] >= start]
            for acid, trail in self.trails.items()})

    def snapshot(self, now=None):
        t, cd = bs.traf, bs.traf.cd
        squawk, selalt = self.twin.tags()
        if now is not None:
            t0, simt0 = self.rate_ref
            if now - t0 >= 2.0:
                self.rate = max(0.0, (bs.sim.simt - simt0) / (now - t0))
                self.rate_ref = (now, bs.sim.simt)
        los = {frozenset(p) for p in cd.lospairs_unique}
        conflicts, seen = [], set()
        for i, pair in enumerate(cd.confpairs):
            key = frozenset(pair)
            if key in seen or i >= len(cd.tcpa):
                continue
            seen.add(key)
            conflicts.append((pair[0], pair[1], round(float(cd.tcpa[i])),
                              round(float(cd.dcpa[i]) / nm, 1), key in los))
        conflicts.sort(key=lambda c: (not c[4], c[2]))
        return dict(
            epoch=self.epoch, simt=round(bs.sim.simt, 2),
            utc=(datetime.datetime.now(datetime.timezone.utc) if self.twin.active
                 else bs.sim.utc).strftime('%Y-%m-%d %H:%M:%S'), twin=self.twin.state(),
            wind=self.wind.state(),
            state=bs.sim.state, speed=bs.sim.dtmult, ff=bs.sim.ffmode,
            rate=round(self.rate, 1), scen=bs.stack.get_scenname(),
            onairway=len(self.planner.via), autoroute=self.planner.auto,
            cd=self.cd_active(), conflicts=conflicts[:200], nconf=len(conflicts),
            id=t.id, type=t.type, orig=t.ap.orig, dest=t.ap.dest,
            lat=rounded(t.lat, 5), lon=rounded(t.lon, 5),
            alt=rounded(t.alt / ft, 0), gs=rounded(t.gs / kts, 0),
            trk=rounded(t.trk, 1), vs=rounded(t.vs / fpm, 0),
            ias=rounded(t.cas / kts, 0), mach=rounded(t.M, 2), squawk=squawk, selalt=selalt,
            shapes=self.shapes())

    @staticmethod
    def cd_active():
        from bluesky.traffic.asas import ConflictDetection
        return ConflictDetection.selected() is not ConflictDetection

    @staticmethod
    def shapes():
        from bluesky.tools import areafilter
        out = []
        for name, shape in areafilter.basic_shapes.items():
            raw = shape.raw
            # Areas without limits are flat
            top, bottom = getattr(shape, 'top', 1e9), getattr(shape, 'bottom', -1e9)
            levels = [round(max(0.0, float(v)) / ft) for v in (bottom, top)] if 0 < top < 1e8 else None
            out.append(dict(name=name, kind=raw['shape'], levels=levels,
                            coords=[float(c) for c in raw['coordinates']]))
        return out

    def flight(self, acid):
        idx = bs.traf.id2idx(acid)
        if not isinstance(idx, int) or idx < 0:
            return None
        t = bs.traf
        rte = t.ap.route[idx]
        selspd = float(t.selspd[idx])
        num = lambda v, scale=1.0: None if float(v) < 0 else round(float(v) / scale)
        return dict(
            id=acid, type=t.type[idx], orig=t.ap.orig[idx], dest=t.ap.dest[idx],
            cas=round(float(t.cas[idx]) / kts), tas=round(float(t.tas[idx]) / kts),
            mach=round(float(t.M[idx]), 3), hdg=round(float(t.hdg[idx])),
            selalt=round(float(t.selalt[idx]) / ft),
            selspd=round(selspd, 2) if selspd < 2 else round(selspd / kts),
            lnav=bool(t.swlnav[idx]), vnav=bool(t.swvnav[idx]),
            flown=round(float(t.distflown[idx]) / nm, 1),
            via=self.planner.via.get(acid), twin=self.twin.about(acid),
            wind=self.wind.at_aircraft(idx),
            trail=self.trails.get(acid, []),
            route=dict(active=rte.iactwp, wps=[
                dict(name=n, lat=float(la), lon=float(lo), alt=num(al, ft), spd=float(sp) if sp > 0 else None,
                     end=kind in (rte.orig, rte.dest))
                for n, la, lo, al, sp, kind in zip(rte.wpname, rte.wplat, rte.wplon, rte.wpalt, rte.wpspd, rte.wptype)]))

    # ----------------------------------------------------------- navigation data
    @staticmethod
    def airport_table():
        db = bs.navdb
        return dumps([
            (i, n, round(float(la), 4), round(float(lo), 4), int(ty), str(co).upper(),
             round(float(rw)), round(float(el) / ft))
            for i, n, la, lo, ty, co, rw, el in zip(
                db.aptid, db.aptname, db.aptlat, db.aptlon, db.aptype,
                db.aptco, db.aptmaxrwy, db.aptelev)])

    @staticmethod
    def airway_table():
        """BlueSky's own airways: fixes, and legs that refer to them by index."""
        db = bs.navdb
        fixes, index, legs = [], {}, {}

        def fix(name, lat, lon):
            key = (name, round(float(lat), 4), round(float(lon), 4))
            if key not in index:
                index[key] = len(fixes)
                fixes.append(key)
            return index[key]
        for name, f, la0, lo0, t, la1, lo1, low, up in zip(
                db.awid, db.awfromwpid, db.awfromlat, db.awfromlon,
                db.awtowpid, db.awtolat, db.awtolon, db.awlowfl, db.awupfl):
            a, b = fix(f, la0, lo0), fix(t, la1, lo1)
            # The database lists every leg from both of its ends
            legs.setdefault((name, min(a, b), max(a, b)), (int(low), int(up)))
        return fixes, [k + v for k, v in legs.items()]

    @staticmethod
    def load_imports():
        try:
            return json.loads(IMPORTS.read_text('utf-8'))
        except FileNotFoundError:
            return {}
        except ValueError:
            print(f'Ignoring unreadable {IMPORTS.name}')
            return {}

    def import_airways(self, name, legs):
        """Store legs [airway, fix, lat, lon, fix, lat, lon, low FL, high FL]."""
        name = str(name)[:120]
        if not name or not 0 < len(legs) <= MAX_IMPORT_LEGS:
            raise ValueError('no usable airway legs')
        clean = []
        for aw, f, la0, lo0, t, la1, lo1, low, up in legs:
            pos = [float(v) for v in (la0, lo0, la1, lo1)]
            if not (abs(pos[0]) <= 90 and abs(pos[2]) <= 90 and abs(pos[1]) <= 180 and abs(pos[3]) <= 180):
                raise ValueError('coordinate out of range')
            clean.append([str(aw)[:24], str(f)[:24], pos[0], pos[1],
                          str(t)[:24], pos[2], pos[3], int(low), int(up)])
        self.imports[name] = clean
        self.save_imports()
        self.add_to_navdb(clean)
        self.planner.set_network(self.imports)
        self.echo(f'Imported {len(clean)} airway legs from {name}')
        return True

    def remove_import(self, name):
        self.imports.pop(name, None)
        self.save_imports()
        self.planner.set_network(self.imports)
        return True

    def save_imports(self):
        tmp = IMPORTS.with_suffix('.tmp')
        tmp.write_bytes(dumps(self.imports))
        tmp.replace(IMPORTS)

    @staticmethod
    def add_to_navdb(legs):
        """Make imported fixes and airways usable in BlueSky commands."""
        db = bs.navdb

        def extend(attr, values):
            old = getattr(db, attr)
            if isinstance(old, np.ndarray):
                setattr(db, attr, np.concatenate([old, np.asarray(values, dtype=old.dtype)]))
            else:
                old.extend(values)
        known = set(zip(db.wpid, np.round(db.wplat, 3).tolist(), np.round(db.wplon, 3).tolist()))
        new = {}
        for leg in legs:
            for f, la, lo in (leg[1:4], leg[4:7]):
                key = (f.upper(), round(la, 3), round(lo, 3))
                if f and not f.isdigit() and key not in known:
                    new[key] = (f.upper(), la, lo)
        fixes = list(new.values())
        extend('wpid', [f[0] for f in fixes])
        extend('wplat', [f[1] for f in fixes])
        extend('wplon', [f[2] for f in fixes])
        extend('wptype', ['FIX'] * len(fixes))
        extend('wpdesc', ['Imported'] * len(fixes))
        for attr in ('wpelev', 'wpvar', 'wpfreq'):
            extend(attr, [0.0] * len(fixes))
        # Like the original data, list each leg from both ends
        both = legs + [[g[0], *g[4:7], *g[1:4], *g[7:]] for g in legs]
        for i, attr in enumerate(('awid', 'awfromwpid', 'awfromlat', 'awfromlon', 'awtowpid',
                                  'awtolat', 'awtolon', 'awlowfl', 'awupfl')):
            extend(attr, [g[i].upper() if isinstance(g[i], str) else g[i] for g in both])
        extend('awndir', [2] * len(both))

    @staticmethod
    def waypoints(south, west, north, east, limit=500):
        db = bs.navdb
        lat, lon = np.asarray(db.wplat), np.asarray(db.wplon)
        idx = np.flatnonzero((lat >= south) & (lat <= north) & (lon >= west) & (lon <= east))
        order = sorted(idx.tolist(), key=lambda i: WP_PRIORITY.get(db.wptype[i], 3))
        return [(db.wpid[i], db.wptype[i], round(float(lat[i]), 4), round(float(lon[i]), 4))
                for i in order[:limit]]

    @staticmethod
    def find_waypoint(name, limit=8):
        db = bs.navdb
        return [(db.wpid[i], db.wptype[i], float(db.wplat[i]), float(db.wplon[i]))
                for i, n in enumerate(db.wpid) if n == name][:limit]

    @staticmethod
    def list_scenarios():
        base = Path(bs.resource(bs.settings.scenario_path))
        return sorted((p.relative_to(base).as_posix() for p in base.rglob('*')
                       if p.suffix.lower() == '.scn'), key=str.lower)

    # ------------------------------------------------------------------ commands
    def command(self, cmdline):
        for line in filter(None, (part.strip() for part in cmdline.split(';'))):
            if self.gui_command(line):
                continue
            taken = None
            if self.twin.active:
                taken, clock = self.twin.command_target(line)
                if clock:
                    self.echo('实时仿真与真实时间同步，不能暂停或改变速度', 1)
                    continue
                if taken:
                    self.twin.take(taken)
            errors = self.errors
            bs.stack.process([(line, b'radar')])
            if taken and self.errors > errors:
                self.twin.give_back(taken)      # nothing was changed
        return True

    def route(self, acid, mode, airway=None, points=None):
        idx = bs.traf.id2idx(acid)
        if not isinstance(idx, int) or idx < 0:
            raise ValueError('no such flight')
        if mode == 'edit':
            checked_points(points)          # before a live aircraft is taken over
        taken = self.twin.take(acid)
        if taken and mode not in ('follow', 'edit') and not bs.traf.ap.dest[idx]:
            self.twin.give_back(acid)       # there is nowhere to go
            return dict(ok=False)
        if mode == 'airways':
            ok = self.planner.plan(idx)
            if taken and not ok:
                self.twin.give_back(acid)
            return dict(ok=ok)
        if mode == 'resume':
            self.planner.engage(idx)
        elif mode == 'direct':
            self.planner.direct(idx)
        elif mode == 'edit':
            self.planner.edit(idx, checked_points(points))
        elif mode == 'follow' and points:
            self.planner.follow(idx, str(airway), points)
        else:
            raise ValueError('unknown mode')
        return dict(ok=True)

    def depart(self, orig, dest):
        acid = self.routes.create(orig, dest)
        idx = bs.traf.id2idx(acid)
        # Right away: the DEST command has enabled VNAV, which would end the climb
        if not (self.planner.auto and self.planner.plan(idx)):
            self.planner.engage(idx)
        self.start()
        return acid

    def populate(self, count, box):
        n = self.routes.populate(count, *box)
        self.start()
        return n

    @staticmethod
    def start():
        if bs.sim.state == bs.INIT:
            bs.sim.op()

    def control(self, action, value=None):
        if self.twin.active and action in ('pause', 'play', 'speed'):
            raise ValueError('real time')
        if action == 'pause':
            bs.sim.hold()
        elif action == 'play':
            mult = bs.sim.dtmult
            bs.sim.op()
            bs.sim.set_dtmult(mult)  # op() resets the speed
        elif action == 'speed':
            if value not in SPEEDS:
                raise ValueError('unsupported speed')
            if bs.sim.ffmode:
                bs.sim.op()
            bs.sim.set_dtmult(float(value))
        elif action == 'load':
            if value not in self.scenarios:
                raise ValueError('unknown scenario')
            self.scenario = value
            bs.stack.process([(f'IC {value}', b'radar')])
        elif action == 'twin':          # real traffic, or a new area for it
            self.twin.start(value['lat'], value['lon'], value['r'])
        elif action == 'twin-stop':
            bs.stack.process([(f'IC {self.scenario}' if self.scenario else 'RESET', b'radar')])
        elif action == 'real':          # one aircraft, or all of them
            return self.twin.give_back(str(value)) if value else self.twin.give_back_all()
        elif action == 'wind':
            self.wind.switch(bool(value))
        elif action == 'autoroute':
            self.planner.set_auto(bool(value))
        elif action == 'cd':
            self.want_cd = bool(value)
            bs.stack.process([('CDMETHOD ' + ('ON' if value else 'OFF'), b'radar')])
        else:
            raise ValueError('unknown action')
        self.rate_ref = (time.time(), bs.sim.simt)
        return True


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    radar: Radar = None
    live = LiveFeed()
    airspaces = Airspaces()
    hosts = ()

    def log_message(self, *args):
        pass

    def local_request(self):
        """Refuse other websites: they could otherwise command the simulator."""
        if self.headers.get('Host', '').lower() not in self.hosts:
            return False
        origin = self.headers.get('Origin')
        return origin is None or urlsplit(origin).netloc in self.hosts

    def reply(self, body, ctype='application/json', status=200, cache='no-store'):
        self.send_response(status)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', cache)
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        self.wfile.write(body)

    def fail(self, status, text):
        self.reply(dumps(dict(error=text)), status=status)

    def do_GET(self):
        if not self.local_request():
            return self.fail(403, 'forbidden')
        url = urlsplit(self.path)
        query = {k: v[0] for k, v in parse_qs(url.query).items()}
        radar = self.radar
        try:
            if url.path == '/api/stream':
                return self.stream()
            if url.path == '/api/airports':
                return self.reply(radar.airports)
            if url.path == '/api/airways':
                return self.reply(radar.airways)
            if url.path == '/api/imports':
                return self.reply(radar.call(lambda: dumps(dict(
                    files=radar.imports, hidden=sorted(radar.planner.hidden)))))
            if url.path == '/api/airlines':
                return self.reply(dumps(radar.routes.airlines))
            if url.path == '/api/routes':
                return self.reply(dumps(radar.routes.table(query.get('airport', ''))))
            if url.path == '/api/scenarios':
                return self.reply(dumps(radar.scenarios))
            if url.path == '/api/flight':
                acid = query.get('id', '')
                data = radar.call(lambda: radar.flight(acid))
                if data and data['twin'] and data['twin']['looking']:
                    radar.twin.lookup(acid, wait=False)
                return self.reply(dumps(data)) if data else self.fail(404, 'no such flight')
            if url.path == '/api/live':
                q = {k: float(query[k]) for k in ('lat', 'lon', 'r', 's', 'w', 'n', 'e')}
                if not (abs(q['lat']) <= 90 and abs(q['lon']) <= 180 and q['r'] > 0):
                    raise ValueError
                return self.reply(dumps(self.live.aircraft(
                    q['lat'], q['lon'], q['r'], (q['s'], q['w'], q['n'], q['e']))))
            if url.path == '/api/live/flight':
                code, call = query['hex'].lower(), query.get('call', '').upper()
                if not re.fullmatch(r'~?[0-9a-f]{6}', code) or not re.fullmatch(r'[A-Z0-9]{0,8}', call):
                    raise ValueError
                return self.reply(dumps(self.live.detail(code, call)))
            if url.path == '/api/airspace':
                box = [float(query[k]) for k in ('s', 'w', 'n', 'e')]
                if not (-90 <= box[0] < box[2] <= 90 and -540 <= box[1] < box[3] <= 540 and box[3] - box[1] <= 120):
                    raise ValueError
                return self.reply(dumps(self.airspaces.query(
                    box, set(query.get('k', '').split(',')), float(query.get('min', 0)))))
            if url.path == '/api/wind':
                return self.reply(dumps(radar.wind.grid()))
            if url.path == '/api/trails':
                return self.reply(radar.call(lambda: dumps(radar.recent_trails())))
            if url.path == '/api/waypoints':
                box = [float(query[k]) for k in ('s', 'w', 'n', 'e')]
                return self.reply(dumps(radar.call(lambda: radar.waypoints(*box))))
            if url.path == '/api/waypoint':
                name = query.get('name', '').upper()
                return self.reply(dumps(radar.call(lambda: radar.find_waypoint(name))))
        except LiveError as e:
            return self.fail(503, str(e))
        except (KeyError, ValueError):
            return self.fail(400, 'bad request')
        except (RuntimeError, TimeoutError) as e:
            return self.fail(500, str(e))
        self.static(url.path)

    def do_POST(self):
        length = int(self.headers.get('Content-Length') or 0)
        limit = 40_000_000 if self.path == '/api/import' else 65536
        if length > limit:
            self.close_connection = True
            return self.fail(413, 'file too large')
        body = self.rfile.read(length)
        if not self.local_request() or \
                not self.headers.get('Content-Type', '').startswith('application/json'):
            self.close_connection = True
            return self.fail(403, 'forbidden')
        radar = self.radar
        try:
            data = json.loads(body)
            # The destination decides where an aircraft goes when it leaves the real data
            if radar.twin.active and self.path == '/api/route':
                radar.twin.lookup(str(data['id']))
            if radar.twin.active and self.path == '/api/command':
                for line in str(data['cmd']).split(';'):
                    if acid := radar.twin.command_target(line)[0]:
                        radar.twin.lookup(acid)
            if self.path == '/api/command':
                radar.call(lambda: radar.command(str(data['cmd'])))
            elif self.path == '/api/control':
                radar.call(lambda: radar.control(data['action'], data.get('value')), 30.0)
            elif self.path == '/api/route':
                return self.reply(dumps(radar.call(lambda: radar.route(
                    data['id'], data['mode'], data.get('airway'), data.get('points')))))
            elif self.path == '/api/depart':
                return self.reply(dumps(radar.call(lambda: dict(id=radar.depart(data['orig'], data['dest'])))))
            elif self.path == '/api/populate':
                box = [float(data[k]) for k in ('s', 'w', 'n', 'e')]
                return self.reply(dumps(radar.call(
                    lambda: dict(count=radar.populate(int(data['count']), box)), 60.0)))
            elif self.path == '/api/import':
                radar.call(lambda: radar.import_airways(data['name'], data['legs']), 60.0)
            elif self.path == '/api/import/remove':
                radar.call(lambda: radar.remove_import(data['name']))
            else:
                return self.fail(404, 'not found')
        except (KeyError, ValueError, TypeError):
            return self.fail(400, 'bad request')
        except (RuntimeError, TimeoutError) as e:
            return self.fail(500, str(e))
        self.reply(b'{"ok":true}')

    def stream(self):
        radar = self.radar
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Connection', 'close')
        self.end_headers()
        self.close_connection = True
        q = radar.hub.add()
        try:
            hello = dict(log=list(radar.log), view=radar.view, speeds=SPEEDS)
            self.wfile.write(b'event: hello\ndata: ' + dumps(hello) + b'\n\n')
            self.wfile.flush()
            while True:
                try:
                    msg = q.get(timeout=10)
                except queue.Empty:
                    msg = b': keep-alive\n\n'
                self.wfile.write(msg)
                self.wfile.flush()
        except OSError:
            pass  # browser went away
        finally:
            radar.hub.remove(q)

    def static(self, path):
        target = (WEB / (path.lstrip('/') or 'index.html')).resolve()
        if not target.is_relative_to(WEB) or not target.is_file():
            return self.fail(404, 'not found')
        # The registry of Windows may hold other types for these
        ctype = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
                 '.html': 'text/html'}.get(target.suffix) or \
            mimetypes.guess_type(target.name)[0] or 'application/octet-stream'
        if ctype.startswith('text/'):
            ctype += '; charset=utf-8'
        cache = 'max-age=86400' if 'vendor' in target.parts else 'no-store'
        self.reply(target.read_bytes(), ctype, cache=cache)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = sys.platform != 'win32'   # there it would allow two servers on one port

    def handle_error(self, request, client_address):
        pass  # dropped browser connections are normal


def fix_circle_areas():
    """Let circular areas work with the compiled geo functions.

    Circle.checkInside() passes the positions of all aircraft at once, but the
    compiled kwikdist() only takes single numbers and raises an error, which
    would end the simulation. The Python version accepts arrays.
    """
    from bluesky.tools import shapes        # after bs.init()
    from bluesky.tools.geo import _geo
    shapes.kwikdist = _geo.kwikdist


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--workdir', required=True, help='BlueSky folder (with scenario/ in it)')
    ap.add_argument('--scenario', default='demo.scn', help="scenario to load, or 'none'")
    ap.add_argument('--port', type=int, default=8642)
    ap.add_argument('--no-browser', action='store_true')
    ap.add_argument('--host', default='127.0.0.1', help='address to listen on; 0.0.0.0 opens it to your network')
    ap.add_argument('--allow', default=os.environ.get('RADAR_ALLOW', ''),
                    help='addresses typed in the browser, besides localhost: 192.168.1.10:8642,nas.local:8642')
    args = ap.parse_args()

    # Claim the port first: loading the navigation data takes a few seconds
    try:
        httpd = Server((args.host, args.port), Handler)
    except OSError:
        sys.exit(f'Port {args.port} is in use. Is BlueSky Radar already running? '
                 'Use --port to pick another one.')
    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, signal.default_int_handler)
    bs.init(mode='sim', detached=True, workdir=str(Path(args.workdir).resolve()))
    fix_circle_areas()
    radar = Radar(None if args.scenario.lower() == 'none' else args.scenario, Handler.live)
    Handler.radar = radar
    Handler.hosts = {f'127.0.0.1:{args.port}', f'localhost:{args.port}',
                     *(h.strip().lower() for h in args.allow.split(',') if h.strip())}
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    url = f'http://localhost:{args.port}/'
    print(f'\nBlueSky Radar: {url}   (Ctrl+C to stop)', flush=True)
    if not args.no_browser:
        webbrowser.open(url)
    try:
        radar.run()
    except KeyboardInterrupt:
        pass
    httpd.shutdown()


if __name__ == '__main__':
    main()
