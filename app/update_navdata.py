"""Downloads open airway and airline route data for BlueSky Radar.

- US airways: FAA Aeronautical Information Services (updated every 56 days)
- Airline routes: OpenFlights (historical, June 2014; Open Database License)

Run it again to refresh the data, then restart BlueSky Radar.
"""
import csv
import io
import json
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
FAA = 'https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services'
OPENFLIGHTS = 'https://raw.githubusercontent.com/jpatokal/openflights/master/data'
NAME = 'FAA 美国航路'


def download(url):
    with urllib.request.urlopen(url, timeout=60) as res:
        return res.read()


def faa_layer(layer, fields, geometry):
    """All rows of a FAA layer; the service returns them in pages."""
    rows, size = [], 1000
    while True:
        query = urllib.parse.urlencode(dict(
            where='1=1', outFields=fields, returnGeometry=str(geometry).lower(), outSR=4326,
            orderByFields='OBJECTID', resultOffset=len(rows), resultRecordCount=size, f='json'))
        page = json.loads(download(f'{FAA}/{layer}/FeatureServer/0/query?{query}'))
        if 'error' in page:
            raise RuntimeError(f"{layer}: {page['error']}")
        rows += page['features']
        print(f'\r{layer}: {len(rows)}', end='', flush=True)
        if not page['features'] or not page.get('exceededTransferLimit'):
            print()
            return rows


def flight_level(value, unit, fallback):
    """Altitude limit as flight level; the FAA uses 999999 for 'not specified'."""
    if value is None or not 0 < value < 99999:
        return fallback
    return round(value if unit == 'FL' else value / 100)


def faa_airways():
    fixes = {}
    for layer in ('DesignatedPoints', 'NAVAIDSystem'):
        for row in faa_layer(layer, 'GLOBAL_ID,IDENT', False):
            fixes[row['attributes']['GLOBAL_ID']] = row['attributes']['IDENT']
    legs, unnamed = [], 0
    for row in faa_layer('ATS_Route', 'IDENT,LEVEL_,MAA_VAL,MAA_UOM,MEA_E_VAL,MEA_E_UOM,'
                         'MEA_W_VAL,MEA_W_UOM,STARTPT_ID,ENDPT_ID', True):
        a = row['attributes']
        lines = (row.get('geometry') or {}).get('paths') or []
        if not a['IDENT'] or not lines:
            continue
        (lon0, lat0), (lon1, lat1) = lines[0][0][:2], lines[-1][-1][:2]
        names = [fixes.get(a[k]) or '' for k in ('STARTPT_ID', 'ENDPT_ID')]
        unnamed += names.count('')
        high = a['LEVEL_'] == 'H'
        low = min(flight_level(a['MEA_E_VAL'], a['MEA_E_UOM'], 999),
                  flight_level(a['MEA_W_VAL'], a['MEA_W_UOM'], 999))
        low = (180 if high else 0) if low == 999 else low
        up = max(low, flight_level(a['MAA_VAL'], a['MAA_UOM'], 450 if high else 180))
        legs.append([a['IDENT'].strip(), names[0], round(lat0, 6), round((lon0 + 180) % 360 - 180, 6),
                     names[1], round(lat1, 6), round((lon1 + 180) % 360 - 180, 6), low, up])
    print(f'{len(legs)} legs, {len({g[0] for g in legs})} airways, {unnamed} leg ends without a name')
    return legs


def airline_routes():
    def table(name):
        return csv.reader(io.StringIO(download(f'{OPENFLIGHTS}/{name}.dat').decode('utf-8')))
    airports = {r[0]: r[5] for r in table('airports') if len(r[5]) == 4}
    airlines = {r[0]: (r[4], r[1]) for r in table('airlines') if len(r[4]) == 3 and r[4].isalpha()}
    routes, used = {}, {}
    for r in table('routes'):
        line, orig, dest = airlines.get(r[1]), airports.get(r[3]), airports.get(r[5])
        if not line or not orig or not dest or orig == dest or r[6] == 'Y' or r[7] != '0':
            continue    # incomplete, code share, or with stops
        used[line[0]] = line[1]
        pair = routes.setdefault(orig, {}).setdefault(dest, [])
        if line[0] not in [p[0] for p in pair]:
            pair.append([line[0], (r[8].split() or [''])[0]])
    print(f'{sum(map(len, routes.values()))} city pairs, {len(used)} airlines')
    return dict(airlines=used, routes=routes)


def main():
    (HERE / 'data').mkdir(exist_ok=True)
    (HERE / 'data' / 'airline_routes.json').write_text(
        json.dumps(airline_routes(), ensure_ascii=False, separators=(',', ':')), 'utf-8')
    store = HERE / 'imported_airways.json'
    imports = json.loads(store.read_text('utf-8')) if store.exists() else {}
    imports[NAME] = faa_airways()
    store.write_text(json.dumps(imports, ensure_ascii=False, separators=(',', ':')), 'utf-8')
    print('Done. Restart BlueSky Radar to use the new data.')


if __name__ == '__main__':
    main()
