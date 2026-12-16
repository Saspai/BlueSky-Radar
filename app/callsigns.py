"""Origin and destination by callsign, from the standing data of Virtual Radar
Server (CC0). There is one table for each airline, which is downloaded when a
flight of that airline first shows up and kept in cache/callsigns for a week.
"""
import csv
import io
import math
import queue
import re
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

CACHE = Path(__file__).resolve().parent / 'cache' / 'callsigns'
URL = 'https://raw.githubusercontent.com/vradarserver/standing-data/main/routes/schema-01/{0}/{1}-all.csv'
KEEP = 7 * 86400.0
RETRY = 600.0           # [s] after a failed download
FLIGHT = re.compile(r'([A-Z]{3})0*([0-9][A-Z0-9]{0,4})')


def course(lat1, lon1, lat2, lon2):
    """Distance [nm] and initial bearing [rad]."""
    a, b, d = math.radians(lat1), math.radians(lat2), math.radians(lon2 - lon1)
    h = math.sin((b - a) / 2) ** 2 + math.cos(a) * math.cos(b) * math.sin(d / 2) ** 2
    return (2 * 3440.065 * math.asin(min(1.0, math.sqrt(h))),
            math.atan2(math.sin(d) * math.cos(b), math.cos(a) * math.sin(b) - math.sin(a) * math.cos(b) * math.cos(d)))


class Callsigns:
    def __init__(self):
        self.tables = {}        # airline -> {callsign: 'EHAM-KJFK'}; None while it is on its way
        self.retry = {}
        self.airports = {}      # code -> (lat, lon), set when BlueSky has loaded them
        self.todo = queue.Queue()
        threading.Thread(target=self.work, daemon=True).start()

    def find(self, call, lat, lon, trk, gs, load=True):
        """(origin, destination) of a flight, or None when it is not known."""
        m = FLIGHT.fullmatch(call or '')
        if not m or not self.airports:
            return None
        airline = m[1]
        if airline not in self.tables:
            if load and self.retry.get(airline, 0) < time.time():
                self.tables[airline] = None
                self.todo.put(airline)
            return None
        table = self.tables[airline]
        stops = table and table.get(airline + m[2])
        return self.leg(stops.split('-'), lat, lon, trk, gs) if stops else None

    def leg(self, stops, lat, lon, trk, gs):
        """The part of the route that the aircraft can be on. Callsigns are re-used
        and tables go out of date, so a route that does not fit is dropped."""
        best = None
        for o, d in zip(stops, stops[1:]):
            if o == d or o not in self.airports or d not in self.airports:
                continue
            p, q = self.airports[o], self.airports[d]
            whole, done, (left, bearing) = course(*p, *q)[0], course(*p, lat, lon)[0], course(lat, lon, *q)
            detour = (done + left - whole) / (whole + 1)
            if done + left > whole * 1.2 + 80:
                continue
            ahead = math.cos(bearing - math.radians(trk))
            # Close to an airport it may fly in any direction
            if gs > 150 and min(done, left) > 80 and ahead < 0:
                continue
            score = detour - (0.5 * ahead if gs > 150 else 0)
            if best is None or score < best[0]:
                best = score, (o, d)
        return best and best[1]

    # ------------------------------------------------------------------ tables
    def work(self):
        while True:
            airline = self.todo.get()
            try:
                self.tables[airline] = self.load(airline)
            except Exception as e:          # offline, or a strange file
                print(f'Routes of {airline}: {e}')
                self.retry[airline] = time.time() + RETRY
                self.tables.pop(airline, None)

    @staticmethod
    def load(airline):
        path = CACHE / f'{airline}.csv'
        body = path.read_bytes() if path.exists() else None
        if body is None or time.time() - path.stat().st_mtime > KEEP:
            try:
                req = urllib.request.Request(URL.format(airline[0], airline), headers={'User-Agent': 'bluesky-radar/1.0'})
                with urllib.request.urlopen(req, timeout=20) as res:
                    body = res.read()
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    body = b''              # no table for this airline
                elif body is None:
                    raise
            except OSError:
                if body is None:
                    raise                   # an old table is better than none
            else:
                time.sleep(0.2)
            CACHE.mkdir(parents=True, exist_ok=True)
            path.write_bytes(body)
        rows = csv.DictReader(io.StringIO(body.decode('utf-8-sig')))
        return {r['Callsign']: r['AirportCodes'] for r in rows if r.get('AirportCodes')}
