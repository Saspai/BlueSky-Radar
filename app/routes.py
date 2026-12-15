"""Airline routes (OpenFlights): which city pairs are flown, and flights on them."""
import json
import random
from pathlib import Path

import bluesky as bs

from airways import bearing, dist_nm

DATA = Path(__file__).resolve().parent / 'data' / 'airline_routes.json'
MAX_SPAWN = 300
JET, PROP = (280, 340), (200, 190)      # cruise CAS [kt], typical cruise level

# IATA equipment codes of the route data -> ICAO type
TYPES = {
    '318': 'A318', '319': 'A319', '320': 'A320', '32S': 'A320', '32A': 'A320', '321': 'A321', '32B': 'A321',
    '330': 'A333', '332': 'A332', '333': 'A333', '340': 'A343', '342': 'A343', '343': 'A343', '345': 'A345',
    '346': 'A346', '380': 'A388', '388': 'A388', '717': 'B712', '733': 'B733', '734': 'B734', '735': 'B735',
    '736': 'B736', '737': 'B737', '73G': 'B737', '73W': 'B737', '738': 'B738', '73H': 'B738', '739': 'B739',
    '73J': 'B739', '744': 'B744', '747': 'B744', '74H': 'B748', '752': 'B752', '757': 'B752', '75W': 'B752',
    '753': 'B753', '762': 'B762', '763': 'B763', '767': 'B763', '76W': 'B763', '764': 'B764', '772': 'B772',
    '777': 'B772', '77L': 'B77L', '773': 'B773', '77W': 'B77W', '787': 'B788', '788': 'B788', '789': 'B789',
    'E70': 'E170', 'E75': 'E75L', 'E7W': 'E75L', 'E90': 'E190', 'E95': 'E195', 'ER4': 'E145', 'ERJ': 'E145',
    'CRJ': 'CRJ2', 'CR2': 'CRJ2', 'CR7': 'CRJ7', 'CR9': 'CRJ9', 'M80': 'MD82', 'M83': 'MD83', 'M88': 'MD88',
    '100': 'F100', 'F70': 'F70', 'AT7': 'AT72', 'ATR': 'AT72', 'AT5': 'AT45', 'AT4': 'AT45', 'DH4': 'DH8D',
    'DH8': 'DH8D', 'DH3': 'DH8C', 'DHT': 'DHC6', 'SF3': 'SF34',
}
PROPS = {'AT72', 'AT45', 'DH8D', 'DH8C', 'DHC6', 'SF34'}


class Routes:
    def __init__(self):
        data = json.loads(DATA.read_text('utf-8')) if DATA.exists() else dict(airlines={}, routes={})
        self.airlines = data['airlines']
        db = bs.navdb
        self.pos = {i: (float(la), float(lo)) for i, la, lo in zip(db.aptid, db.aptlat, db.aptlon)}
        # Only airports that BlueSky knows can be flown to
        self.routes = {o: {d: v for d, v in dests.items() if d in self.pos}
                       for o, dests in data['routes'].items() if o in self.pos}
        self.flights = {}       # callsign -> destination, for flights created here

    def table(self, airport):
        return [(d, sorted(v[0] for v in lines)) for d, lines in sorted(self.routes.get(airport, {}).items())]

    def create(self, orig, dest, airline=None, fraction=0.0):
        """Create one flight: departing (fraction 0) or somewhere on its way."""
        lines = self.routes.get(orig, {}).get(dest)
        if not lines:
            raise ValueError('no such airline route')
        code, equip = next((v for v in lines if v[0] == airline), None) or random.choice(lines)
        p, q = self.pos[orig], self.pos[dest]
        total = float(dist_nm(*p, *q))
        kind = TYPES.get(equip) or ('AT72' if total < 200 else 'A320' if total < 2300 else 'A333')
        speed, level = PROP if kind in PROPS else JET
        # Short flights do not reach the full cruise level; even/odd by direction
        level = min(level, max(80, int(total / 20) * 10 + 60)) // 20 * 20
        track = float(bearing(*p, *q))
        level += 10 if track >= 0 else 0
        while (acid := f'{code}{random.randint(1, 4999)}') in bs.traf.id:
            pass
        lat, lon = self.between(p, q, fraction)
        hdg = float(bearing(lat, lon, *q)) % 360
        alt = f'FL{level}' if fraction else '1500'
        commands = [f'CRE {acid} {kind} {lat:.5f} {lon:.5f} {hdg:.0f} {alt} {speed if fraction else 180}',
                    f'ORIG {acid} {orig}', f'ALT {acid} FL{level}', f'SPD {acid} {speed}', f'DEST {acid} {dest}']
        bs.stack.process([(c, b'radar') for c in commands])
        if acid in bs.traf.id:
            self.flights[acid] = dest
        return acid

    @staticmethod
    def between(p, q, f):
        """Point at fraction f of the great circle from p to q."""
        import numpy as np
        a, b = (np.array([np.cos(np.radians(la)) * np.cos(np.radians(lo)),
                          np.cos(np.radians(la)) * np.sin(np.radians(lo)), np.sin(np.radians(la))])
                for la, lo in (p, q))
        w = np.arccos(np.clip(a @ b, -1, 1))
        v = (np.sin((1 - f) * w) * a + np.sin(f * w) * b) / np.sin(w)
        return float(np.degrees(np.arcsin(v[2]))), float(np.degrees(np.arctan2(v[1], v[0])))

    def populate(self, count, south, west, north, east):
        """Create flights on real routes that start or end in the given area."""
        def inside(code):
            la, lo = self.pos[code]
            return south <= la <= north and (lo - west) % 360 <= east - west
        near = {code for code in self.pos if inside(code)}
        pairs = [(o, d, len(v)) for o, dests in self.routes.items() for d, v in dests.items()
                 if (o in near or d in near) and dist_nm(*self.pos[o], *self.pos[d]) > 80]
        if not pairs:
            return 0
        picked = random.choices(pairs, weights=[p[2] for p in pairs], k=min(count, MAX_SPAWN))
        for orig, dest, _ in picked:
            self.create(orig, dest, fraction=random.uniform(0.1, 0.85))
        return len(picked)

    def remove_arrived(self):
        index = {acid: i for i, acid in enumerate(bs.traf.id)}
        self.flights = {acid: dest for acid, dest in self.flights.items() if acid in index}
        # Indices change with every deletion, so first collect, then delete
        arrived = [acid for acid, dest in self.flights.items()
                   if bs.traf.ap.dest[index[acid]] == dest and dist_nm(
                       float(bs.traf.lat[index[acid]]), float(bs.traf.lon[index[acid]]), *self.pos[dest]) < 4]
        for acid in arrived:
            bs.stack.process([(f'DEL {acid}', b'radar')])
            del self.flights[acid]
