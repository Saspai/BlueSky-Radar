"""Positions of real aircraft from public ADS-B networks.

Only the area shown on the map is requested, and only while a browser asks for
it. All services are free for personal, non-commercial use:
  adsb.fi      aircraft within 250 nm of a point (1 request per second)
  adsb.lol     the same as a fallback (500 requests per day), and the track of a single flight
  OpenSky      the whole world, for a zoomed-out map (400 credits per day)
  adsbdb.com   origin and destination that belong to a callsign, for the selected flight

Altitudes are pressure altitudes (1013.25 hPa), as flight levels are.
"""
import gzip
import json
import math
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from callsigns import Callsigns

AGENT = 'bluesky-radar/1.0'
NEAR_TTL = {'adsb.fi': 2.5, 'adsb.lol': 10.0}       # [s] between updates of the same area
WORLD_TTL = 60.0        # [s] one world request costs 4 of the 400 daily credits
MAX_RADIUS = 250        # [nm] limit of the services
DETAIL_TTL = 120.0
PAUSE = 10, 300         # [s] a source is not used after an error: the first time, and at most

SOURCES = {
    'adsb.fi': 'https://opendata.adsb.fi/api/v3/lat/{lat}/lon/{lon}/dist/{r}',
    'adsb.lol': 'https://api.adsb.lol/v2/point/{lat}/{lon}/{r}',
}
LINKS = {'adsb.fi': 'https://adsb.fi', 'adsb.lol': 'https://adsb.lol', 'OpenSky': 'https://opensky-network.org'}


class LiveError(Exception):
    """Shown to the user."""


def get_json(url, timeout=15):
    req = urllib.request.Request(url, headers={'User-Agent': AGENT, 'Accept-Encoding': 'gzip'})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        body = res.read()
        if res.headers.get('Content-Encoding') == 'gzip' or body[:2] == b'\x1f\x8b':
            body = gzip.decompress(body)
    return json.loads(body)


def number(value, default=0.0):
    return value if isinstance(value, (int, float)) and math.isfinite(value) else default


def text(value):
    # '@' is how an aircraft without a callsign fills that field
    return value.replace('@', '').strip()[:40] if isinstance(value, str) else ''


def pressures(rows):
    """Air pressure at sea level as set by the crews of low aircraft: [[lat, lon, hPa], ...].

    High up everybody uses 1013.25 hPa, so there only other values say something."""
    seen = [(a['lat'], a['lon'], a['qnh']) for a in rows if a.get('qnh') and not a['ground'] and 940 <= a['qnh'] <= 1060
            and (a['alt'] < 3000 or (a['alt'] < 18000 and abs(a['qnh'] - 1013.25) > 0.8))][:250]
    out = []
    for lat, lon, qnh in seen:
        c = math.cos(math.radians(lat))
        close = sorted(q for la, lo, q in seen if math.hypot(la - lat, (lo - lon) * c) < 1.5)
        if abs(qnh - close[len(close) // 2]) < 5:       # without wrong settings
            out.append((lat, lon, qnh))
    cells = {}
    for lat, lon, qnh in out:
        cells.setdefault((round(lat * 2), round(lon * 2)), []).append(qnh)
    return [[la / 2, lo / 2, sorted(v)[len(v) // 2]] for (la, lo), v in cells.items()]


class LiveFeed:
    def __init__(self):
        self.lock = threading.Lock()        # one request at a time, which also keeps the rate down
        self.last_call = 0.0
        self.near = (None, 0.0, None)       # area, time, result
        self.world = (0.0, None)
        self.blocked = {}                   # source -> time until which it is not used
        self.failed = {}                    # source -> errors since it last worked
        self.types = {}                     # hex -> (type, registration); OpenSky has neither
        self.details = {}
        self.routes = Callsigns()

    # ---------------------------------------------------------------- positions
    def aircraft(self, lat, lon, radius, box):
        """All aircraft in the area: {source, link, age, every, ac: [...]}."""
        with self.lock:
            if radius > MAX_RADIUS * 1.3:
                result, fetched = self.get_world(), self.world[0]
                south, west, north, east = box
                span = min(360.0, (east - west) % 360 or 360.0)
                rows = [a for a in result['ac'] if south <= a['lat'] <= north and
                        (span >= 359 or (a['lon'] - west) % 360 <= span)]
                result = dict(result, ac=rows)
            else:
                # Small map movements re-use the same request
                r = int(min(MAX_RADIUS, math.ceil(radius / 25) * 25 + 25))
                result, fetched = self.get_near((round(lat, 1), round(lon, 1), r)), self.near[1]
            return dict(result, wait=round(time.time() - fetched, 1))

    def get_near(self, area):
        if self.near[0] == area and time.time() - self.near[1] < NEAR_TTL[self.near[2]['source']]:
            return self.near[2]
        for name, url in SOURCES.items():
            if self.blocked.get(name, 0) > time.time():
                continue
            time.sleep(max(0.0, self.last_call + 1.1 - time.time()))
            self.last_call = time.time()
            try:
                data = get_json(url.format(lat=area[0], lon=area[1], r=area[2]))
            except (OSError, ValueError) as e:
                self.pause(name, e)
                continue
            self.failed.pop(name, None)
            rows = [self.from_readsb(a) for a in data.get('ac') or data.get('aircraft') or []]
            result = dict(source=name, link=LINKS[name], every=3 if name == 'adsb.fi' else 10, ac=[a for a in rows if a])
            result['qnh'] = pressures(result['ac'])
            self.add_routes(result['ac'])
            self.near = (area, time.time(), result)
            return result
        raise LiveError('实时数据源暂时无法访问，稍后会自动重试')

    def add_routes(self, rows, load=True):
        for a in rows:
            a['orig'], a['dest'] = self.routes.find(a['call'], a['lat'], a['lon'], a['trk'], a['gs'], load) or ('', '')

    def pause(self, name, error):
        """Wait longer after every error in a row, or as long as the service asks for."""
        n = self.failed[name] = self.failed.get(name, 0) + 1
        wait = min(PAUSE[1], PAUSE[0] * 2 ** min(n - 1, 8))
        if isinstance(error, urllib.error.HTTPError):
            asked = (error.headers or {}).get('Retry-After') or ''
            if asked.isdigit():
                wait = min(PAUSE[1], max(wait, int(asked)))
        self.blocked[name] = time.time() + wait
        print(f'{time.strftime("%H:%M:%S")} Live data: {name}: {error}, next try in {wait} s')

    def from_readsb(self, a):
        # Category C: airport vehicles and obstacles
        if not isinstance(a.get('lat'), (int, float)) or not isinstance(a.get('lon'), (int, float)) \
                or str(a.get('category') or '').startswith('C'):
            return None
        ground = a.get('alt_baro') == 'ground'
        alt = 0 if ground else number(a.get('alt_baro'), number(a.get('alt_geom')))
        kind, reg, code = text(a.get('t')), text(a.get('r')), text(a.get('hex'))
        if kind or reg:
            self.types[code] = kind, reg
        return dict(
            hex=code, call=text(a.get('flight')), reg=reg, type=kind, desc=text(a.get('desc')),
            lat=round(a['lat'], 5), lon=round(a['lon'], 5), alt=round(alt), gs=round(number(a.get('gs'))),
            trk=round(number(a.get('track'), number(a.get('true_heading'), number(a.get('calc_track')))), 1),
            vs=round(number(a.get('baro_rate'), number(a.get('geom_rate')))),
            ground=ground, age=round(number(a.get('seen_pos')), 1), squawk=text(a.get('squawk')),
            # Wind as derived on board; unreliable in a turn
            wind=(a['wd'], a['ws']) if 'wd' in a and 'ws' in a and abs(number(a.get('roll'))) < 4
            and number(a.get('tas')) > 120 else None,
            turn=a.get('track_rate'), cat=text(a.get('category')),
            emergency='' if a.get('emergency') in (None, 'none') else text(a.get('emergency')),
            ias=a.get('ias'), mach=a.get('mach'), selalt=a.get('nav_altitude_mcp'),
            qnh=number(a.get('nav_qnh'), None))

    def get_world(self):
        if self.world[1] and time.time() - self.world[0] < WORLD_TTL:
            return self.world[1]
        if self.blocked.get('OpenSky', 0) < time.time():
            try:
                data = get_json('https://opensky-network.org/api/states/all?extended=1', 30)
            except (OSError, ValueError) as e:
                limited = isinstance(e, urllib.error.HTTPError) and e.code == 429
                self.blocked['OpenSky'] = time.time() + (1800 if limited else 60)
                print(f'OpenSky: {e}')
            else:
                rows = []
                now = data.get('time') or time.time()
                for s in data.get('states') or []:
                    if s[5] is None or s[6] is None or (len(s) > 17 and s[17] in (16, 17, 18, 19, 20)):
                        continue
                    kind, reg = self.types.get(s[0], ('', ''))
                    rows.append(dict(
                        hex=s[0], call=text(s[1]), reg=reg, type=kind, desc='',
                        lat=round(s[6], 4), lon=round(s[5], 4), alt=0 if s[8] else round(number(s[7], number(s[13])) / 0.3048),
                        gs=round(number(s[9]) * 1.94384), trk=round(number(s[10]), 1),
                        vs=round(number(s[11]) * 196.85), ground=bool(s[8]),
                        age=round(max(0.0, now - (s[3] or now)), 1), squawk=text(s[14]), emergency=''))
                self.add_routes(rows, load=False)       # hundreds of airlines: only what is there already
                self.world = (time.time(), dict(source='OpenSky', link=LINKS['OpenSky'], every=60, ac=rows, qnh=[]))
                return self.world[1]
        raise LiveError('大范围数据暂不可用（每天有次数限制），请放大地图查看')

    # ------------------------------------------------------------- one aircraft
    def detail(self, code, call):
        """Track of the current flight, and where it comes from and goes to."""
        key = code, call
        hit = self.details.get(key)
        if hit and time.time() - hit[0] < DETAIL_TTL:
            return hit[1]
        result = dict(trail=self.track(code), route=self.route(call) if call else None)
        if len(self.details) > 200:
            self.details.clear()
        self.details[key] = time.time(), result
        return result

    @staticmethod
    def track(code):
        rows = []
        for part in ('full', 'recent'):
            try:
                data = get_json(f'https://api.adsb.lol/1/trace/{part}/{urllib.parse.quote(code)}')
                start = data['timestamp']
                end = rows[-1][0] if rows else 0
                rows += [(start + p[0], p) for p in data['trace'] if start + p[0] > end]
            except (OSError, ValueError, KeyError):
                pass    # no history for this aircraft: the map still builds its own
        # The history covers a day, keep the last flight only
        first = 0
        for i in range(1, len(rows)):
            (t0, p0), (t1, p1) = rows[i - 1], rows[i]
            if int(p1[6] or 0) & 2 or t1 - t0 > 4 * 3600 or (p0[3] == 'ground' and p1[3] != 'ground'):
                first = i
        out, last, speed = [], 0, 0
        for t, p in rows[first:]:
            if t - last < 10 and len(rows) - first > 300:
                continue
            last = t
            speed = number(p[4], speed)         # not every point has one
            alt = 0 if p[3] == 'ground' else number(p[3], out[-1][2] if out else 0)
            out.append((p[1], p[2], alt, speed, round(t)))
        return out[::max(1, len(out) // 900)]

    @staticmethod
    def route(call):
        try:
            data = get_json(f'https://api.adsbdb.com/v0/callsign/{urllib.parse.quote(call)}')
            r = data['response']['flightroute']
            end = lambda a: dict(code=text(a['icao_code']), iata=text(a['iata_code']), name=text(a['municipality']),
                                 lat=float(a['latitude']), lon=float(a['longitude']))
            return dict(orig=end(r['origin']), dest=end(r['destination']),
                        airline=text((r.get('airline') or {}).get('name')))
        except (OSError, ValueError, KeyError, TypeError):
            return None     # unknown callsign
