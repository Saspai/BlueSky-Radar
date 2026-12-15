"""Real wind for the simulation.

Background: the weather model winds of Open-Meteo on pressure levels. Where real
aircraft report the wind they fly in, the field is corrected towards that.

Altitudes are pressure altitudes, as flight levels are, so the pressure levels
are placed at their height in the standard atmosphere and not at the real one.
Units: knots and feet in here, SI where BlueSky asks for it.
"""
import threading
import time
import urllib.error
import urllib.parse

import numpy as np

import bluesky as bs

from live import get_json

def getproxied(obj):
    from bluesky.core.entity import getproxied as inner     # after bs.init()
    return inner(obj)


KTS, FT = 0.514444, 0.3048
LEVELS = (1000, 925, 850, 700, 600, 500, 400, 300, 250, 200, 150, 100)     # [hPa]
ALTS = np.arange(0, 52001, 2000.0)      # [ft] levels of the field
MODEL_N = 9             # model points along the longest side, at most
FIELD_N = 25            # the same for the corrected field
REFRESH = 1800.0        # [s] between model requests; a forecast covers two hours
ANALYSE = 20.0          # [s] between corrections with aircraft reports
RADIUS, DEPTH = 50.0, 2000.0    # [nm], [ft] reach of one report
TRUST = 1.0             # weight of the model against reports at zero distance
OBS_AGE = 300.0         # [s]


def standard_altitude(hpa):
    p = np.asarray(hpa, float)
    return np.where(p > 226.32, 145366.45 * (1 - (p / 1013.25) ** 0.190284), 36089 + 20805.8 * np.log(226.32 / p))


def vector(direction, speed):
    """Wind from a direction to (north, east) components."""
    a = np.radians(direction)
    return -speed * np.cos(a), -speed * np.sin(a)


def polar(vn, ve):
    return (np.degrees(np.arctan2(ve, vn)) + 180) % 360, np.hypot(vn, ve)


class Field:
    """Wind on a regular grid; outside of it the nearest value is used."""
    def __init__(self, lats, lons, values):
        self.lats, self.lons, self.values = lats, lons, values      # values: (2, alt, lat, lon)
        self.mid = (lons[0] + lons[-1]) / 2

    def at(self, alt, lat, lon):
        """(north, east) in knots for arrays of positions."""
        lon = (np.asarray(lon) - self.mid + 180) % 360 - 180 + self.mid
        index = []
        for v, axis in ((alt, ALTS), (lat, self.lats), (lon, self.lons)):
            x = np.clip((np.asarray(v, float) - axis[0]) / (axis[1] - axis[0]), 0, len(axis) - 1 - 1e-9)
            index.append((x.astype(int), x - x.astype(int)))
        (k, fk), (j, fj), (i, fi) = index
        out = 0.0
        for dk, wk in ((0, 1 - fk), (1, fk)):
            for dj, wj in ((0, 1 - fj), (1, fj)):
                for di, wi in ((0, 1 - fi), (1, fi)):
                    out = out + wk * wj * wi * self.values[:, k + dk, j + dj, i + di]
        return out

    def resampled(self, n):
        lats, lons = axes((self.lats[0], self.lons[0], self.lats[-1], self.lons[-1]), n, 0.25)
        a, la, lo = np.meshgrid(ALTS, lats, lons, indexing='ij')
        return Field(lats, lons, self.at(a.ravel(), la.ravel(), lo.ravel()).reshape(2, *a.shape))

    def corrected(self, obs):
        """Pull the field towards reports [alt, lat, lon, north, east]."""
        obs = np.asarray(obs, float).reshape(-1, 5)
        out = Field(self.lats, self.lons, self.values.copy())
        if not len(obs):
            return out, 0
        lon = (obs[:, 2] - self.mid + 180) % 360 - 180 + self.mid
        inside = (obs[:, 1] >= self.lats[0]) & (obs[:, 1] <= self.lats[-1]) & (lon >= self.lons[0]) & (lon <= self.lons[-1])
        diff = obs[:, 3:].T - self.at(*obs[:, :3].T)
        good = inside & (np.hypot(*diff) < 45)      # more than that is a bad report
        if not good.any():
            return out, 0
        obs, lon, diff = obs[good], lon[good], diff[:, good]
        # The three directions are independent, which keeps this small
        wa = np.exp(-0.5 * ((ALTS[:, None] - obs[:, 0]) / DEPTH) ** 2)
        la, lo = np.meshgrid(self.lats, self.lons, indexing='ij')
        dy = (la[..., None] - obs[:, 1]) * 60
        dx = (lo[..., None] - lon) * 60 * np.cos(np.radians(obs[:, 1]))
        wh = np.exp(-0.5 * (dx * dx + dy * dy) / RADIUS ** 2)
        total = np.einsum('kn,jin->kji', wa, wh)
        for c in (0, 1):
            out.values[c] += np.einsum('kn,jin,n->kji', wa, wh, diff[c]) / (total + TRUST)
        return out, int(good.sum())


def axes(box, n, finest):
    south, west, north, east = box
    step = max(finest, (north - south) / (n - 1), (east - west) / (n - 1))
    return tuple(np.linspace(a, b, max(2, int(np.ceil((b - a) / step - 1e-6)) + 1)) for a, b in ((south, north), (west, east)))


def download(box):
    """Model wind for a box: [(time, Field), ...] for the next hours."""
    lats, lons = axes(box, MODEL_N, 0.5)
    la, lo = (g.ravel() for g in np.meshgrid(lats, lons, indexing='ij'))
    query = dict(
        latitude=','.join(f'{v:.2f}' for v in la), longitude=','.join(f'{(v + 180) % 360 - 180:.2f}' for v in lo),
        hourly=','.join(f'{name}_{p}hPa' for name in ('wind_speed', 'wind_direction') for p in LEVELS),
        wind_speed_unit='kn', timeformat='unixtime', timezone='UTC', forecast_hours=3)
    data = get_json('https://api.open-meteo.com/v1/forecast?' + urllib.parse.urlencode(query, safe=','), 30)
    if len(data) != len(la):
        raise ValueError('unexpected number of wind profiles')
    heights, out = standard_altitude(LEVELS), []
    times = data[0]['hourly']['time']
    for h, when in enumerate(times):
        values = np.empty((2, len(ALTS), len(la)))
        for i, point in enumerate(data):
            speed, direction = (np.array([point['hourly'][f'{name}_{p}hPa'][h] for p in LEVELS], float)
                                for name in ('wind_speed', 'wind_direction'))
            ok = np.isfinite(speed) & np.isfinite(direction)
            for c, v in enumerate(vector(direction, speed)):
                values[c, :, i] = np.interp(ALTS, heights[ok], v[ok])
        out.append((when, Field(lats, lons, values.reshape(2, len(ALTS), len(lats), len(lons)))))
    return out


class Wind:
    def __init__(self, radar):
        self.radar = radar
        self.wanted = dict(twin=True, sim=False)    # scenarios keep their own weather by default
        self.box = None
        self.model, self.model_box, self.fetched, self.retry = [], None, 0.0, 0.0
        self.field = None
        self.reports, self.used = [], 0
        self.version = 0
        self.problem = ''
        self.original = None
        self.last = None
        self.next_box = 0.0
        self.wake = threading.Event()
        threading.Thread(target=self.work, daemon=True).start()

    # ------------------------------------------------------------ simulation thread
    @property
    def mode(self):
        return 'twin' if self.radar.twin.active else 'sim'

    @property
    def on(self):
        return self.wanted[self.mode]

    def switch(self, on):
        self.wanted[self.mode] = on
        self.next_box = 0.0
        self.update()

    def reset(self):
        """BlueSky has cleared its wind field."""
        self.original = None
        self.box = self.field = None
        self.reports, self.next_box = [], 0.0

    def update(self):
        if not self.on:
            self.restore()
            self.box = None
            return
        now = time.time()
        if now >= self.next_box:
            self.next_box = now + 2
            self.cover_traffic()
            if self.radar.twin.active:
                self.reports = self.radar.twin.wind_reports()
        # BlueSky's proxy keeps copies of functions, which a reset would leave behind
        wind = getproxied(bs.traf.wind)
        if self.field is not None and wind.fn != self.north:
            # BlueSky evaluates these two functions when they are set
            self.original = {k: getattr(wind, k) for k in ('fn', 'fe', 'winddim')}
            wind.fn, wind.fe, wind.winddim = self.north, self.east, 3

    def restore(self):
        if self.original is not None:
            vars(getproxied(bs.traf.wind)).update(self.original)
            self.original = None

    def cover_traffic(self):
        """Choose an area that contains all aircraft, and change it rarely."""
        t, twin = bs.traf, self.radar.twin
        lat, lon = np.asarray(t.lat, float), np.asarray(t.lon, float)
        if twin.active:
            la, lo, r = twin.area
            dy, dx = r / 60, r / 60 / np.cos(np.radians(la))
            lat, lon = np.append(lat, [la - dy, la + dy]), np.append(lon, [lo - dx, lo + dx])
            mid = lo
        elif len(lat):
            a = np.radians(lon)
            mid = float(np.degrees(np.arctan2(np.sin(a).mean(), np.cos(a).mean())))
        else:
            self.box = None
            return
        lon = (lon - mid + 180) % 360 - 180 + mid
        s, w, n, e = lat.min(), lon.min(), lat.max(), lon.max()
        b = self.box
        if b:
            shift = 360 * round(((b[1] + b[3]) / 2 - (w + e) / 2) / 360)
            if b[0] <= s and b[2] >= n and b[1] <= w + shift and b[3] >= e + shift and \
                    (b[2] - b[0]) * (b[3] - b[1]) < 6 * max(4.0, (n - s) * (e - w)):
                return
        my, mx = max(1.0, 0.15 * (n - s)), max(1.5, 0.15 * (e - w))
        self.box = (max(-89.0, float(s - my)), float(w - mx), min(89.0, float(n + my)), float(min(e + mx, w - mx + 359)))
        f = self.field
        if f:       # the wind of another region is worse than none
            la, lo = (self.box[0] + self.box[2]) / 2, (self.box[1] + self.box[3]) / 2
            if not (f.lats[0] <= la <= f.lats[-1] and abs((lo - f.mid + 180) % 360 - 180) <= f.lons[-1] - f.mid):
                self.restore()
                self.field = None
        self.wake.set()

    def components(self, points):
        # BlueSky asks several times per step for the same positions
        if self.last is None or self.last[0] is not self.field or not np.array_equal(self.last[1], points):
            self.last = self.field, points, self.field.at(points[:, 0] / FT, points[:, 1], points[:, 2]) * KTS
        return self.last[2]

    def north(self, points):
        return self.components(points)[0]

    def east(self, points):
        return self.components(points)[1]

    def at_aircraft(self, i):
        """Direction, speed and tailwind [kt] for one aircraft."""
        t = bs.traf
        if t.wind.winddim == 0:
            return None
        vn, ve = t.wind.getdata(t.lat[i:i + 1], t.lon[i:i + 1], t.alt[i:i + 1])
        vn, ve, a = float(vn[0]) / KTS, float(ve[0]) / KTS, np.radians(float(t.trk[i]))
        direction, speed = polar(vn, ve)
        return round(float(direction)), round(float(speed)), round(float(vn * np.cos(a) + ve * np.sin(a)))

    # ----------------------------------------------------------- background thread
    def work(self):
        while True:
            self.wake.wait(ANALYSE)
            self.wake.clear()
            box, now = self.box, time.time()
            if box is None:
                continue
            try:
                if (box != self.model_box or now - self.fetched > REFRESH) and now >= self.retry:
                    self.retry = now + 20       # also limits how fast a growing area can ask
                    self.model, self.model_box, self.fetched = download(box), box, now
                    self.problem = ''
                if self.model and self.model_box == box:
                    self.analyse(now)
                elif box != self.model_box:
                    threading.Timer(max(1.0, self.retry - time.time()), self.wake.set).start()
            except (OSError, ValueError, KeyError, TypeError) as e:
                self.retry = now + (600 if isinstance(e, urllib.error.HTTPError) and e.code == 429 else 60)
                self.problem = '风数据暂时无法获取，稍后自动重试'
                print(f'Wind: {type(e).__name__}: {e}')

    def analyse(self, now):
        times = [t for t, _ in self.model]
        i = int(np.clip(np.searchsorted(times, now) - 1, 0, len(times) - 2))
        f = float(np.clip((now - times[i]) / (times[i + 1] - times[i]), 0, 1))
        a, b = self.model[i][1], self.model[i + 1][1]
        field = Field(a.lats, a.lons, (1 - f) * a.values + f * b.values).resampled(FIELD_N)
        field, used = field.corrected(self.reports)
        if self.box == self.model_box:
            self.field, self.used = field, used
            self.version += 1

    # ------------------------------------------------------------------ to browser
    def state(self):
        return dict(on=self.on, ready=self.on and self.field is not None, version=self.version,
                    reports=self.used, error=self.problem if self.on else '')

    def grid(self):
        f = self.field if self.on else None
        return f and dict(version=self.version, alts=ALTS, lats=np.round(f.lats, 4), lons=np.round(f.lons, 4),
                          north=np.round(f.values[0], 1), east=np.round(f.values[1], 1))
