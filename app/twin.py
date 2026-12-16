"""Simulation of the real traffic in one area.

Every airborne aircraft that the ADS-B networks see becomes a BlueSky aircraft.
It is kept on its real position until somebody gives it an instruction: from
then on BlueSky flies it, while all others stay with the real data.

The feed is read in a thread of its own. Everything else runs in the simulation
thread, except lookup(), which waits for the network and is called by requests.
"""
import re
import threading
import time
import traceback

import numpy as np

import bluesky as bs

from airways import dist_nm
from live import MAX_RADIUS, LiveError
from wind import OBS_AGE, vector

FT, KTS, FPM, NM = 0.3048, 0.514444, 0.3048 / 60, 1852.0
POLL = 3.0              # [s] between two requests for the area
LOST = 60.0             # [s] without a position: the aircraft has landed or left
COAST = 45.0            # [s] longest extrapolation of one position
BLEND = 1.5             # [s] a new position is approached gradually

# Commands that only show something, and those that make no sense in real time
PASSIVE = {'POS', 'LISTRTE', 'DUMPRTE', 'SSD', 'DIST', 'TRAIL', 'GROUP', 'UNGROUP', 'CRE', 'LABEL',
           'COLOR', 'COLOUR', 'INFO', 'HELP', 'ECHO', 'SHOWROUTE', 'PERFSTATS', 'GETWIND', 'METRICS'}
NO_ARGUMENT = {'DEL', 'DELRTE'}
CLOCK = {'FF', 'DTMULT', 'DT', 'HOLD', 'OP', 'REALTIME', 'BENCHMARK', 'TIME', 'DATE', 'FIXDT'}

# BlueSky has performance data for a few dozen types; others fly like the nearest one
SIMILAR = (
    (('A34', 'A35K', 'B74', 'A124', 'C5M', 'C17', 'MD11'), 'B744'), (('A38',), 'A388'), (('A35',), 'A359'),
    (('B77W', 'B773'), 'B77W'), (('B77',), 'B772'), (('B78',), 'B789'),
    (('A33', 'A30', 'A31', 'B76', 'IL96'), 'A333'),
    (('A318', 'A319', 'A19N', 'BCS'), 'A319'), (('A321', 'A21N'), 'A321'), (('A32', 'A20N', 'C919'), 'A320'),
    (('B73', 'B3', 'B75', 'MD8', 'MD9', 'P8'), 'B738'),
    (('E19', 'E29', 'F100', 'F70', 'B71', 'SU95', 'ARJ', 'AJ27', 'RJ'), 'E190'),
    (('E17', 'E75', 'CRJ', 'E13', 'E14', 'E35L'), 'E75L'),
    (('AT4', 'AT7', 'DH8', 'SF34', 'D328', 'A400', 'C130', 'C30J', 'C295', 'CN35', 'SB20', 'JS'), 'AT76'),
)
# Speed envelope [kt CAS], climb rate [fpm] and ceiling [ft] of what has no data at all
LIGHT, ROTOR, TURBOPROP = (45, 200, 1200, 20000), (1, 170, 1500, 18000), (80, 280, 2500, 35000)
PISTONS = {'C150', 'C152', 'C162', 'C170', 'C172', 'C177', 'C182', 'C72R', 'C82R', 'C82S', 'C206', 'C210', 'P28A',
           'P28B', 'P28R', 'P32R', 'P32T', 'PA44', 'PA34', 'PA46', 'DA20', 'DA40', 'DA42', 'DA62', 'DR40', 'HR20',
           'SR20', 'SR22', 'A210', 'BR23', 'RV7', 'RV8', 'G115', 'GLID', 'ULAC', 'SKRA', 'CLON', 'TB20', 'TB10',
           'BE35', 'BE36', 'BE58', 'BE76', 'M20P', 'M20T', 'AA5', 'SPIT', 'BN2T', 'TOBA'}


def performance(kind, category, known):
    """BlueSky type that comes closest, and an envelope where that is not close."""
    if category in ('A7', 'B4', 'B6') or re.match(r'(EC[1-7]|AS[356]|A1[0-9]{2}$|B06|B4[0-9]{2}$|S76|R22|R44|R66|H60|NH90)', kind):
        return 'C550', ROTOR
    if kind in PISTONS or category in ('B1', 'A0') or \
            category == 'A1' and not re.match('C25|C5[0-9]|E5|PC|TBM|BE[2-9]|EA5|SF5|HDJ', kind):
        return 'C550', LIGHT
    if re.match('PC|TBM|BE[2-9]|B350|C208|P180', kind):
        return 'C550', TURBOPROP
    if kind.lower() in known:
        return kind, None
    for prefixes, model in SIMILAR:
        if kind.startswith(prefixes):
            return model, None
    return {'A5': 'B772', 'A4': 'B738', 'A3': 'A320'}.get(category, 'C550'), None


def command_table():
    from bluesky.stack.cmdparser import Command     # after bs.init()
    return Command.cmddict


def widen(i, **envelope):
    """Set limits of BlueSky's OpenAP performance model for some aircraft."""
    names = dict(low=('vminic', 'vminer', 'vminap', 'vminto'), high=('vmaxic', 'vmaxer', 'vmaxap'),
                 climb=('vsmax',), sink=('vsmin',), ceiling=('hmax',), mach=('mmo',))
    if 'climb' in envelope:
        envelope['sink'] = -envelope['climb']
    for key, value in envelope.items():
        for name in names[key]:
            if hasattr(bs.traf.perf, name):
                getattr(bs.traf.perf, name)[i] = value


class Flight:
    __slots__ = ('hex', 'acid', 'own', 'gone', 'lat', 'lon', 'alt', 'trk', 'gs', 'vs', 'turn', 'selalt',
                 'time', 'dlat', 'dlon', 'dalt', 'dtime', 'call', 'reg', 'desc', 'squawk', 'route', 'shown', 'wind', 'ends', 'panel')

    def __init__(self, code, acid):
        self.hex, self.acid = code, acid
        self.own = self.gone = self.shown = False
        self.dlat = self.dlon = self.dalt = self.dtime = 0.0
        self.wind = self.ends = None
        self.route = None       # not looked up yet; False: unknown

    def at(self, now):
        """Where the real aircraft is now, from its last report."""
        dt = min(COAST, max(0.0, now - self.time))
        # Half of the turn gives the mean direction since the report
        trk = np.radians(self.trk + self.turn * min(dt, 12.0) / 2)
        nm = self.gs * dt / 3600
        alt = self.alt + self.vs / 60 * min(dt, 20.0)
        if self.selalt is not None and (self.selalt - self.alt) * (self.selalt - alt) < 0:
            alt = self.selalt       # levels off there
        return (self.lat + nm / 60 * np.cos(trk),
                self.lon + nm / 60 * np.sin(trk) / max(0.05, np.cos(np.radians(self.lat))),
                max(0.0, alt), (self.trk + self.turn * min(dt, 12.0)) % 360)


class Twin:
    def __init__(self, radar, live):
        self.radar, self.live = radar, live
        self.active = False
        self.flights, self.ids = {}, {}         # by transponder address, by callsign
        self.area, self.version = None, 0
        self.inbox = None
        self.qnh = []
        self.source = self.link = self.problem = ''
        self.lock = threading.Lock()
        threading.Thread(target=self.poll, daemon=True).start()

    # ------------------------------------------------------------- start and stop
    def start(self, lat, lon, radius):
        area = (float(lat), float(lon), float(np.clip(radius, 30, MAX_RADIUS)))
        if not (abs(area[0]) <= 85 and abs(area[1]) <= 180):
            raise ValueError('bad area')
        if not self.active:
            self.clear()
            bs.stack.process([('RESET', b'radar')])     # ends a running twin, so before the next line
            self.active = True
            bs.sim.setutc('UTC')
            bs.sim.op()
        self.area, self.version = area, self.version + 1
        self.radar.wind.next_box = 0.0
        self.problem = ''

    def clear(self):
        self.active = False
        self.flights, self.ids, self.inbox, self.source, self.qnh = {}, {}, None, '', []
        self.radar.planner.hold = set()

    # ----------------------------------------------------------------- live feed
    def poll(self):
        while True:
            time.sleep(0.2)
            # Nobody is watching: do not load the free services
            if not self.active or not self.radar.hub.clients:
                continue
            (lat, lon, radius), version = self.area, self.version
            begin = time.time()
            try:
                # The feed adds a margin to the radius, which update() cuts off again
                data = self.live.aircraft(lat, lon, min(radius, MAX_RADIUS), None)
                with self.lock:
                    self.inbox = version, time.time() - data['wait'], data
                self.problem = ''
            except LiveError as e:
                self.problem = str(e)
            except Exception as e:      # keep the thread alive whatever the service returns
                self.problem = '实时数据无法读取，正在重试'
                print(f'Live simulation: {type(e).__name__}: {e}')
            while time.time() - begin < POLL and version == self.version and self.active:
                time.sleep(0.1)

    def update(self):
        """Called from the main loop after every simulation step."""
        if not self.active:
            return
        try:
            self.follow_feed()
        except Exception:       # strange data must not end the simulation
            self.problem = '部分实时数据无法处理'
            traceback.print_exc()

    def follow_feed(self):
        with self.lock:
            inbox, self.inbox = self.inbox, None
        index = {acid: i for i, acid in enumerate(bs.traf.id)}
        for f in self.flights.values():
            if not f.gone and f.acid not in index:
                f.gone = True           # deleted by the user, or arrived
        if inbox and inbox[0] == self.version:
            self.receive(inbox[1], inbox[2], index)
            index = {acid: i for i, acid in enumerate(bs.traf.id)}
        now = time.time()
        rows = []
        for f in self.flights.values():
            i = index.get(f.acid)
            if f.own or f.gone or i is None:
                continue
            if f.route and not f.shown:
                f.shown = True
                bs.traf.ap.orig[i], bs.traf.ap.dest[i] = f.route['orig']['code'], f.route['dest']['code']
            elif f.ends and not f.route and bs.traf.ap.dest[i] != f.ends[1]:
                bs.traf.ap.orig[i], bs.traf.ap.dest[i] = f.ends
            lat, lon, alt, trk = f.at(now)
            rest = np.exp(-(now - f.dtime) / BLEND)
            rows.append((i, lat + f.dlat * rest, lon + f.dlon * rest, alt + f.dalt * rest, trk, f.gs, f.vs))
        if rows:
            self.put(np.array(rows))

    @staticmethod
    def put(rows):
        """Overrule what BlueSky's autopilot made of the aircraft in this step."""
        t, i = bs.traf, rows[:, 0].astype(int)
        t.lat[i], t.lon[i] = rows[:, 1], (rows[:, 2] + 180) % 360 - 180
        t.coslat[i] = np.cos(np.radians(rows[:, 1]))
        t.alt[i] = t.selalt[i] = rows[:, 3] * FT
        t.trk[i] = t.ap.trk[i] = rows[:, 4]
        t.gs[i] = speed = rows[:, 5] * KTS
        north, east = speed * np.cos(np.radians(rows[:, 4])), speed * np.sin(np.radians(rows[:, 4]))
        t.gsnorth[i], t.gseast[i] = north, east
        # What the aircraft flies through the air follows from that and the wind
        vn, ve = t.wind.getdata(t.lat[i], t.lon[i], t.alt[i])
        airborne = (t.alt[i] > 50 * FT) & (speed > 40 * KTS)
        vn, ve = vn * airborne, ve * airborne
        t.windnorth[i], t.windeast[i] = vn, ve
        t.tas[i] = np.hypot(north - vn, east - ve)
        t.hdg[i] = np.degrees(np.arctan2(east - ve, north - vn)) % 360
        t.vs[i] = rows[:, 6] * FPM
        t.swlnav[i] = t.swvnav[i] = False
        from bluesky.tools.aero import vtas2cas, vtas2mach
        t.cas[i], t.M[i] = vtas2cas(t.tas[i], t.alt[i]), vtas2mach(t.tas[i], t.alt[i])
        t.selspd[i] = t.cas[i]

    def receive(self, fetched, data, index):
        self.source, self.link, self.qnh = data['source'], data['link'], data['qnh']
        lat0, lon0, radius = self.area
        new = []
        for r in data['ac']:
            f = self.flights.get(r['hex'])
            if r['ground'] or dist_nm(lat0, lon0, r['lat'], r['lon']) > radius:
                continue
            seen = fetched - r['age']
            if f is None:
                if r['age'] > 30:
                    continue
                f = Flight(r['hex'], self.callsign(r, index))
                self.flights[f.hex] = self.ids[f.acid] = f
                new.append((f, r))
                old = None
            else:
                if seen <= f.time + 0.2:
                    continue            # nothing new was heard
                old = f.at(time.time())
                rest = np.exp(-(time.time() - f.dtime) / BLEND)
            f.lat, f.lon, f.alt, f.trk, f.gs, f.vs = (float(r[k]) for k in ('lat', 'lon', 'alt', 'trk', 'gs', 'vs'))
            f.turn = float(np.clip(r.get('turn') or 0.0, -4, 4)) if f.gs > 60 else 0.0
            sel = r.get('selalt')
            f.panel = f.selalt = float(sel) if isinstance(sel, (int, float)) and sel > 500 else None
            if f.panel and r.get('qnh') and abs(r['qnh'] - 1013.25) > 0.8:
                # Set with the local pressure; positions are pressure altitudes
                f.selalt += 145366.45 * (1 - (r['qnh'] / 1013.25) ** 0.190284)
            f.time = seen
            if r.get('wind'):
                f.wind = seen, f.alt, f.lat, f.lon, *r['wind']
            f.ends = (r['orig'], r['dest']) if r.get('dest') else f.ends
            for k in ('call', 'reg', 'desc', 'squawk'):
                if r.get(k) or not hasattr(f, k):
                    setattr(f, k, r.get(k, ''))
            if old is not None:
                # Continue from where it is drawn; far off, it is better to jump
                at = f.at(time.time())
                gap = old[0] + f.dlat * rest - at[0], old[1] + f.dlon * rest - at[1], old[2] + f.dalt * rest - at[2]
                near = abs(gap[0]) < 0.03 and abs(gap[1]) < 0.06 and abs(gap[2]) < 1500
                f.dlat, f.dlon, f.dalt = gap if near else (0.0, 0.0, 0.0)
                f.dtime = time.time()
        if new:
            self.create(new)
        # Landed, out of range, or outside a new area
        now, drop = time.time(), []
        for f in list(self.flights.values()):
            lost = now - f.time > LOST or dist_nm(lat0, lon0, f.lat, f.lon) > radius + 8
            if lost and not f.own:
                if not f.gone:
                    drop.append(f.acid)
                self.forget(f)
        if drop:
            alive = {acid: i for i, acid in enumerate(bs.traf.id)}
            bs.traf.delete(np.array(sorted(alive[a] for a in drop if a in alive)))
        self.holds()

    def wind_reports(self):
        """[altitude, lat, lon, north, east] of recent wind reports."""
        now, out = time.time(), []
        for f in self.flights.values():
            if f.wind and now - f.wind[0] < OBS_AGE:
                _, alt, lat, lon, direction, speed = f.wind
                out.append((alt, lat, lon, *vector(direction, speed)))
        return out

    def holds(self):
        self.radar.planner.hold = {f.acid for f in self.flights.values() if not f.own}

    def forget(self, f):
        self.flights.pop(f.hex, None)
        self.ids.pop(f.acid, None)

    def callsign(self, r, index):
        """Unique name that BlueSky's command line accepts."""
        clean = lambda s: re.sub(r'[^A-Z0-9]', '', (s or '').upper())
        for name in (clean(r['call']), clean(r['reg']), 'X' + clean(r['hex'])):
            if len(name) > 2 and re.search('[A-Z]', name) and name not in index and name not in self.ids \
                    and name not in command_table():
                return name
        return f'X{clean(r["hex"])}{len(self.ids)}'

    @staticmethod
    def create(new):
        from bluesky.tools.aero import vtas2cas
        t, groups = bs.traf, {}
        known = t.perf.coeff.actypes_fixwing if hasattr(t.perf, 'coeff') else ()
        for f, r in new:
            groups.setdefault(performance(r['type'], r.get('cat', ''), known), []).append((f, r))
        # BlueSky gives all aircraft of one call the performance of the last one
        for (model, envelope), members in groups.items():
            n = len(members)
            col = lambda k: np.array([float(r[k]) for _, r in members])
            alt = np.maximum(0.0, col('alt')) * FT
            t.cre([f.acid for f, _ in members], model if model.lower() in known else 'B738',
                  col('lat'), col('lon'), col('trk'), alt, vtas2cas(np.maximum(1.0, col('gs')) * KTS, alt))
            t.type[-n:] = [r['type'] for _, r in members]       # show the real type
            if envelope:
                low, high, climb, ceiling = envelope
                widen(slice(-n, None), low=low * KTS, high=high * KTS, climb=climb * FPM, ceiling=ceiling * FT)

    # -------------------------------------------------------- leaving the real data
    def command_target(self, line):
        """(callsign, is clock command) for a command line; callsign of a live
        aircraft if this line is going to change its flight."""
        words = [w for w in re.split(r'[\s,]+', line.strip().upper()) if w]
        if not words:
            return None, False
        table = command_table()
        if words[0] in table:
            name, acid, args = words[0], words[1] if len(words) > 1 else '', words[2:]
        else:
            name, acid, args = words[1] if len(words) > 1 else 'POS', words[0], words[2:]
        cmd = table.get(name)
        name = cmd.name.upper() if cmd else name
        if name in CLOCK:
            return None, True
        f = self.ids.get(acid)
        if not cmd or not f or f.own or f.gone or name in PASSIVE or not args and name not in NO_ARGUMENT:
            return None, False
        return acid, False

    def lookup(self, acid, wait=True):
        """Find origin and destination; may take a few seconds."""
        f = self.ids.get(acid)
        if not f or f.route is not None:
            return
        if not wait:
            threading.Thread(target=self.lookup, args=(acid,), daemon=True).start()
            return
        route = self.live.route(f.call) if re.fullmatch(r'[A-Z]{2,3}[0-9][A-Z0-9]{0,5}', f.call) else None
        if route:
            o, d = route['orig'], route['dest']
            whole = dist_nm(o['lat'], o['lon'], d['lat'], d['lon'])
            flown = dist_nm(o['lat'], o['lon'], f.lat, f.lon) + dist_nm(f.lat, f.lon, d['lat'], d['lon'])
            # Callsigns are re-used: drop a route that this aircraft is clearly not flying
            if flown > whole * 1.2 + 80 or not {o['code'], d['code']} <= self.radar.routes.pos.keys():
                route = None
        if not route and f.ends:
            (o, d), pos = f.ends, self.radar.routes.pos
            route = {k: dict(code=c, lat=pos[c][0], lon=pos[c][1]) for k, c in (('orig', o), ('dest', d))}
        f.route = route or False

    def take(self, acid):
        """Hand a live aircraft over to BlueSky. Returns True if it was live."""
        f, i = self.ids.get(acid), bs.traf.id2idx(acid)
        if not self.active or not f or f.own or f.gone or not isinstance(i, int) or i < 0:
            return False
        t, radar = bs.traf, self.radar
        f.own = True
        self.holds()
        lat, lon, alt, trk = f.at(time.time())
        # Levels off where the crew has selected, if that is known and still ahead
        level = f.selalt if f.selalt is not None and (f.selalt - alt) * f.vs > 0 and abs(f.vs) > 200 else alt
        t.selalt[i], t.selvs[i] = level * FT, 0.0
        t.selspd[i], t.ap.trk[i] = t.cas[i], trk
        # It is flying like this, so the similar type must be able to as well
        p = t.perf
        if hasattr(p, 'vmaxer'):
            cas = float(t.cas[i])
            widen(i, low=min(float(p.vminer[i]), cas - 5 * KTS), high=max(float(p.vmaxer[i]), cas + 10 * KTS),
                  mach=max(float(p.mmo[i]), float(t.M[i]) + 0.02), ceiling=max(float(p.hmax[i]), float(t.alt[i]) + 1500 * FT))
        if f.route:
            o, d = f.route['orig']['code'], f.route['dest']['code']
            t.ap.orig[i] = t.ap.dest[i] = ''
            bs.stack.process([(f'ORIG {acid} {o}', b'radar'), (f'DEST {acid} {d}', b'radar')])
            radar.planner.tried[acid] = t.ap.dest[i]
            if not (radar.planner.auto and radar.planner.plan(i)):
                radar.planner.engage(i)
            radar.routes.flights[acid] = d      # removed on arrival
        return True

    def give_back(self, acid):
        """Return an aircraft to its real position."""
        f = self.ids.get(acid)
        if not f or not (f.own or f.gone):
            return False
        i, planner = bs.traf.id2idx(acid), self.radar.planner
        self.radar.routes.flights.pop(acid, None)
        for table in (planner.via, planner.tried):
            table.pop(acid, None)
        planner.climbing.discard(acid)
        self.radar.trails.pop(acid, None)
        if f.gone or time.time() - f.time > LOST:
            # The next report creates it again, if the real aircraft is still there
            if not f.gone and isinstance(i, int) and i >= 0:
                bs.traf.delete(i)
            self.forget(f)
        else:
            bs.traf.ap.route[i].__init__(acid)
            bs.traf.ap.orig[i] = bs.traf.ap.dest[i] = ''
            f.own = f.shown = False
            f.dlat = f.dlon = f.dalt = 0.0
        self.holds()
        return True

    def give_back_all(self):
        return sum([self.give_back(f.acid) for f in list(self.flights.values()) if f.own or f.gone])

    # ------------------------------------------------------------------ to browser
    def state(self):
        if not self.active:
            return None
        now, own = time.time(), []
        for f in self.flights.values():
            if f.own and not f.gone:
                real = None
                if now - f.time < LOST:
                    lat, lon, alt, trk = f.at(now)
                    real = round(float(lat), 5), round(float(lon), 5), round(float(alt)), round(float(trk), 1)
                own.append((f.acid, real))
        return dict(lat=self.area[0], lon=self.area[1], r=self.area[2], source=self.source, link=self.link,
                    error=self.problem, own=own, qnh=self.qnh, gone=sum(f.gone for f in self.flights.values()))

    def tags(self):
        """Transponder code and selected altitude of all aircraft, in BlueSky's order.

        For real aircraft this is the altitude as the crew has set it."""
        rows = [self.ids.get(acid) for acid in bs.traf.id]
        return ([f.squawk if f else '' for f in rows],
                [None if f and not f.own and f.panel is None else round(float(f.panel if f and not f.own else alt / FT))
                 for f, alt in zip(rows, bs.traf.selalt)])

    def about(self, acid):
        f = self.ids.get(acid) if self.active else None
        return f and dict(own=f.own, reg=f.reg, desc=f.desc, squawk=f.squawk, looking=f.route is None,
                          age=round(time.time() - f.time))
