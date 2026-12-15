// Reads airway files into legs: [airway, fix, lat, lon, fix, lat, lon, lowFL, highFL]
import { T } from './i18n.js';

const FIELDS = {
  airway: ['airway', 'route', 'awy', 'name', 'ident', 'txtdesig', 'code_airway', '航路', '航线', '航路名', '航路代号', '航路名称'],
  seq: ['seq', 'sequence', 'order', 'no', 'index', '序号', '顺序'],
  fix: ['fix', 'point', 'waypoint', 'wpt', 'code_point', '航路点', '点名', '报告点'],
  lat: ['lat', 'latitude', 'y', '纬度'],
  lon: ['lon', 'lng', 'long', 'longitude', 'x', '经度'],
  from: ['from', 'from_fix', 'start', 'code_point_start', '起点', '起始点'],
  lat1: ['from_lat', 'lat1', 'start_lat', 'geo_lat_start_accuracy', '起点纬度'],
  lon1: ['from_lon', 'lon1', 'start_lon', 'geo_long_start_accuracy', '起点经度'],
  to: ['to', 'to_fix', 'end', 'code_point_end', '终点', '结束点'],
  lat2: ['to_lat', 'lat2', 'end_lat', 'geo_lat_end_accuracy', '终点纬度'],
  lon2: ['to_lon', 'lon2', 'end_lon', 'geo_long_end_accuracy', '终点经度'],
  low: ['low', 'lower', 'min_fl', 'low_fl', '下限'],
  up: ['up', 'upper', 'high', 'max_fl', 'high_fl', '上限'],
};

// Decimal degrees, or degrees-minutes-seconds such as N400430, 1163550E, 40°04'30"N
export function coord(text, isLat) {
  const s = String(text).trim().toUpperCase();
  if (/^[+-]?\d+(\.\d+)?$/.test(s) && Math.abs(+s) <= (isLat ? 90 : 180)) return +s;
  const hemi = /[NSEW]/.exec(s)?.[0]; if (!hemi) return NaN;
  const body = s.replace(/[NSEW]/, '').trim();
  let parts = body.split(/[^\d.]+/).filter(Boolean).map(Number);
  if (parts.length === 1) {
    const m = new RegExp(`^(\\d{${isLat ? 2 : 3}})(\\d{2})(\\d{2}(?:\\.\\d+)?)?$`).exec(body);
    if (m) parts = [m[1], m[2], m[3] || 0].map(Number);
  }
  const v = parts[0] + (parts[1] || 0) / 60 + (parts[2] || 0) / 3600;
  return /[SW]/.test(hemi) ? -v : v;
}
const fl = (v, fallback) => { const m = /\d+/.exec(v ?? ''); return m ? +m[0] : fallback; };

function splitCsv(line, sep) {
  const out = []; let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (quoted && line[i + 1] === '"') { cur += c; i++; } else quoted = !quoted; }
    else if (c === sep && !quoted) { out.push(cur.trim()); cur = ''; }
    else cur += c;
  }
  return [...out, cur.trim()];
}

function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  const sep = [',', '\t', ';'].sort((a, b) => lines[0].split(b).length - lines[0].split(a).length)[0];
  const head = splitCsv(lines[0], sep).map(h => h.toLowerCase().replace(/\s+/g, '_'));
  const col = {};
  for (const [k, names] of Object.entries(FIELDS)) col[k] = head.findIndex(h => names.includes(h));
  const rows = lines.slice(1).map(l => splitCsv(l, sep));
  const get = (row, k) => col[k] < 0 ? undefined : row[col[k]];
  const has = (...keys) => keys.every(k => col[k] >= 0);
  const legs = []; let skipped = 0;
  const add = leg => { if ([leg[2], leg[3], leg[5], leg[6]].every(Number.isFinite)) legs.push(leg); else skipped++; };
  if (has('airway', 'lat1', 'lon1', 'lat2', 'lon2')) {
    for (const r of rows) add([get(r, 'airway'), get(r, 'from') || '', coord(get(r, 'lat1'), true), coord(get(r, 'lon1'), false),
      get(r, 'to') || '', coord(get(r, 'lat2'), true), coord(get(r, 'lon2'), false), fl(get(r, 'low'), 0), fl(get(r, 'up'), 660)]);
  } else if (has('airway', 'lat', 'lon')) {
    const groups = new Map();
    for (const r of rows) { const k = get(r, 'airway'); groups.has(k) ? groups.get(k).push(r) : groups.set(k, [r]); }
    for (const [name, g] of groups) {
      if (col.seq >= 0) g.sort((a, b) => get(a, 'seq') - get(b, 'seq'));
      for (let i = 1; i < g.length; i++) {
        const [a, b] = [g[i - 1], g[i]];
        add([name, get(a, 'fix') || '', coord(get(a, 'lat'), true), coord(get(a, 'lon'), false),
          get(b, 'fix') || '', coord(get(b, 'lat'), true), coord(get(b, 'lon'), false), fl(get(b, 'low'), 0), fl(get(b, 'up'), 660)]);
      }
    }
  } else throw new Error(T('CSV 缺少必要的列：airway、fix、lat、lon'));
  return { legs, skipped };
}

function parseGeoJson(data) {
  const legs = []; let n = 0;
  for (const f of data.type === 'FeatureCollection' ? data.features : [data]) {
    const g = f.geometry || f, props = f.properties || {};
    const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    if (!lines.length) continue;
    const byName = keys => { const k = Object.keys(props).find(p => keys.includes(p.toLowerCase()) && props[p] != null); return k && props[k]; };
    const name = String(byName(FIELDS.airway) ?? f.id ?? T('航路{0}', ++n));
    const fixes = Array.isArray(props.fixes) ? props.fixes : [];
    for (const line of lines) for (let i = 1; i < line.length; i++) {
      const first = i === 1 ? byName(FIELDS.from) : '', last = i === line.length - 1 ? byName(FIELDS.to) : '';
      legs.push([name, String(fixes[i - 1] ?? first ?? ''), line[i - 1][1], line[i - 1][0],
        String(fixes[i] ?? last ?? ''), line[i][1], line[i][0], fl(byName(FIELDS.low), 0), fl(byName(FIELDS.up), 660)]);
    }
  }
  return { legs, skipped: 0 };
}

// X-Plane awy.dat, version 640: FROM lat lon TO lat lon dir low high NAME[-NAME]
function parseXplane(text) {
  const seen = new Set(), legs = [];
  for (const line of text.split(/\r?\n/)) {
    const p = line.trim().split(/\s+/);
    if (p.length < 10 || ![1, 2, 4, 5, 7, 8].every(i => Number.isFinite(+p[i]))) continue;
    for (const name of p[9].split('-')) {
      const key = [name, ...[p[0] + p[1], p[3] + p[4]].sort()].join();
      if (seen.has(key)) continue;
      seen.add(key);
      legs.push([name, p[0], +p[1], +p[2], p[3], +p[4], +p[5], +p[7], +p[8]]);
    }
  }
  return { legs, skipped: 0 };
}

export async function readAirwayFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { text = new TextDecoder('gb18030').decode(bytes); }   // Excel on Chinese Windows
  text = text.replace(/^﻿/, '');
  let result;
  if (/^\s*[{[]/.test(text)) {
    try { result = parseGeoJson(JSON.parse(text)); } catch { throw new Error(T('GeoJSON 内容无法解析')); }
  } else if (/\.dat$/i.test(file.name)) result = parseXplane(text);
  else result = parseCsv(text);
  if (!result.legs.length) throw new Error(T('文件里没有找到可用的航段'));
  if (result.legs.some(l => Math.abs(l[2]) > 90 || Math.abs(l[5]) > 90 || Math.abs(l[3]) > 180 || Math.abs(l[6]) > 180))
    throw new Error(T('坐标超出范围，请确认使用的是 WGS84 经纬度'));
  return result;
}

// Combines built-in and imported legs. Segments shared by several airways are drawn once.
export function buildNetwork(builtin, imports, hidden = []) {
  const skip = new Set(hidden);
  const fixes = builtin.fixes.slice(), index = new Map(), byName = new Map(), segs = new Map();
  fixes.forEach((f, i) => index.set(f.join(), i));
  const fix = (n, la, lo) => { const f = [n, +la.toFixed(4), +lo.toFixed(4)], k = f.join(); if (!index.has(k)) { index.set(k, fixes.length); fixes.push(f); } return index.get(k); };
  const add = (name, a, b, low, up, src) => {
    byName.has(name) ? byName.get(name).push([a, b, low, up, src]) : byName.set(name, [[a, b, low, up, src]]);
    const k = a < b ? `${a},${b}` : `${b},${a}`, s = segs.get(k);
    if (!s) segs.set(k, { a, b, names: [name], low, up, src });
    else { if (!s.names.includes(name)) s.names.push(name); s.low = Math.min(s.low, low); s.up = Math.max(s.up, up); s.src ||= src; }
  };
  builtin.legs.forEach(([name, a, b, low, up], i) => { if (!skip.has(i)) add(name, a, b, low, up, 0); });
  for (const legs of Object.values(imports))
    for (const [name, f, la0, lo0, t, la1, lo1, low, up] of legs) add(name.toUpperCase(), fix(f, la0, lo0), fix(t, la1, lo1), low, up, 1);
  const features = [...segs.values()].map(s => {
    const [, la0, lo0] = fixes[s.a], [, la1, lo1] = fixes[s.b];
    const lo2 = lo1 + 360 * Math.round((lo0 - lo1) / 360);
    return { type: 'Feature', geometry: { type: 'LineString', coordinates: [[lo0, la0], [lo2, la1]] },
      properties: { names: s.names.join(' / '), low: s.low, up: s.up, src: s.src, a: s.a } };
  });
  return { fixes, byName, geojson: { type: 'FeatureCollection', features } };
}

// The same airway name is used in different parts of the world: return the
// connected part that contains (or is nearest to) the given fix or position.
export function traceAirway(net, name, startFix, near) {
  const legs = net.byName.get(name); if (!legs) return null;
  const adj = new Map();
  for (const l of legs) for (const [p, q] of [[l[0], l[1]], [l[1], l[0]]]) adj.has(p) ? adj.get(p).push(q) : adj.set(p, [q]);
  if (!adj.has(startFix)) {
    const d = i => { const f = net.fixes[i]; return Math.hypot(f[1] - near[0], (((f[2] - near[1] + 540) % 360) - 180) * Math.cos(near[0] * Math.PI / 180)); };
    startFix = [...adj.keys()].reduce((m, i) => d(i) < d(m) ? i : m);
  }
  const part = new Set([startFix]), todo = [startFix];
  while (todo.length) for (const n of adj.get(todo.pop())) if (!part.has(n)) { part.add(n); todo.push(n); }
  const ends = [...part].filter(i => new Set(adj.get(i)).size === 1);
  const order = [], seen = new Set(), stack = [ends[0] ?? startFix];
  while (stack.length) {
    const i = stack.pop(); if (seen.has(i)) continue;
    seen.add(i); order.push(i);
    stack.push(...adj.get(i).filter(n => !seen.has(n)));
  }
  const used = legs.filter(l => part.has(l[0]));
  return { name, order, legs: used, low: Math.min(...used.map(l => l[2])), up: Math.max(...used.map(l => l[3])), imported: used.some(l => l[4]) };
}
