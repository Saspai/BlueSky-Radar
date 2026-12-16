import * as maplibregl from './vendor/maplibre-gl.mjs';
import { typeInfo, airline, altColor, altColor as altitudeColor, altRgb, ALT_GRADIENT, esc, titleCase } from './data.js';
import { T, reason, lang, setLang } from './i18n.js';
import { Planes, outline } from './planes.js';
import { Space, inside, CEILING } from './space3d.js';
import { FIELDS, PRESETS, TRANSITIONS, ALARMS, level, panelLevel, toPressure, transition, setPressure, tagLines, sample } from './tags.js';
import { between, closest, crossing, HORIZON } from './ruler.js';
import { readAirwayFile, buildNetwork, traceAirway } from './airways.js';

const $ = s => document.querySelector(s);
const OP = 2, HOLD = 1;             // BlueSky simulation states
const num = n => Math.round(n).toLocaleString('en-US');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ------------------------------------------------------------------ settings
const prefs = Object.assign({
  base: 'dark', color: 'alt', labels: true, airports: true, waypoints: false, airways: true, live: false, awLevel: 'all', trail: 5, windFl: 340, d3: false, vex: 5, air2: false, air3: true, airKinds: ['ctr', 'tma', 'special', 'own'], airLow: 0, airHigh: 660, shapes: true, vectors: false, tag: PRESETS.normal[1], transition: 0,
}, JSON.parse(localStorage.getItem('radar') || '{}'));
const savePrefs = () => localStorage.setItem('radar', JSON.stringify(prefs));
const at = (alt, a) => level(alt, a.lat, a.lon, prefs.transition).text;      // FL350 or A090
// Selected altitude: what the crew of a real aircraft set is on the local pressure already
const selected = a => S.live || (S.twin && !a.own) ? panelLevel(a.selalt, a.lat, a.lon, prefs.transition) : at(a.selalt, a);
const NO_FILTER = { altMin: 0, altMax: 600, gsMin: 0, gsMax: 700, text: '', type: '', airport: '', phase: '' };
let filter = { ...NO_FILTER };

const S = {
  snap: null, ac: new Map(), simAc: null, live: false, twin: false, keepView: false, liveAt: 0, epoch: null, view: null, framed: false,
  airports: [], byCode: new Map(), waypoints: [], wpBox: null,
  sel: null, flight: null, airport: null, airway: null, net: null, builtin: null, imports: {}, airlines: {}, routes: null, lastFlight: null, follow: false, hover: null,
  d3: false, areas: [], areaBox: null, area: null, stack: [], sketch: null,
  picks: new Map(), ruler: null, lines: [], edit: null, panel: null, log: [], scenarios: [], speeds: [], lastSnap: 0, interval: 260, conf: new Map(), dirty: true,
};

// ----------------------------------------------------------------------- map
const BASES = { dark: T('深色'), positron: T('浅色'), liberty: T('地形街道'), satellite: T('卫星影像') };
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const BLANK = { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#17202b' } }] };
const SATELLITE = {
  version: 8, glyphs: GLYPHS,
  sources: { sat: {
    type: 'raster', tileSize: 256, maxzoom: 18,
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
  } },
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#0b1a2a' } }, { id: 'sat', type: 'raster', source: 'sat' }],
};

const map = new maplibregl.Map({
  container: 'map', style: BLANK, center: [4.76, 52.31], zoom: 6.5, minZoom: 1.5, maxZoom: 17,
  fadeDuration: 100, maxPitch: 80, attributionControl: { compact: true },
  localIdeographFontFamily: '"PingFang SC", "Microsoft YaHei", sans-serif',
  ...(lang === 'zh' && { locale: { 'Map.Title': '地图', 'AttributionControl.ToggleAttribution': '显示或隐藏地图来源', 'ScaleControl.NauticalMiles': '海里' } }),
});
const turnable = on => { for (const h of [map.dragRotate, map.touchPitch]) on ? h.enable() : h.disable(); for (const h of [map.touchZoomRotate, map.keyboard]) on ? h.enableRotation() : h.disableRotation(); };
turnable(false);
const space = new Space(map);
map.addControl(new maplibregl.ScaleControl({ unit: 'nautical' }), 'bottom-left');

async function setBase(name) {
  prefs.base = name; savePrefs(); S.dirty = true;
  if (name === 'satellite') return map.setStyle(SATELLITE, { diff: false });
  try {
    const res = await fetch(`https://tiles.openfreemap.org/styles/${name}`);
    if (!res.ok) throw new Error(res.status);
    const style = await res.json();
    if (prefs.base !== name) return;
    // Place names in the chosen language where the map data has them
    const names = (lang === 'zh' ? ['name:zh-Hans', 'name:zh', 'name:latin', 'name'] : ['name:en', 'name:latin', 'name']).map(k => ['get', k]);
    for (const l of style.layers) {
      const field = l.type === 'symbol' && l.layout?.['text-field'];
      if (field && JSON.stringify(field).includes('name'))
        l.layout['text-field'] = ['coalesce', ...names];
    }
    if (name === 'dark') for (const l of style.layers) {   // clearer land/sea contrast
      if (l.type === 'background') l.paint = { 'background-color': '#242d39' };
      else if (l.id === 'water') l.paint = { 'fill-color': '#10202f' };
      else if (l.type === 'line' && /boundary/.test(l.id)) l.paint = { ...l.paint, 'line-color': '#5d6f86' };
      else if (l.type === 'symbol') l.paint = { ...l.paint, 'text-color': '#8d9bad', 'text-halo-color': '#1a212b' };
    }
    map.setStyle(style, { diff: false });
  } catch {
    map.setStyle(BLANK, { diff: false });
    toast(T('底图加载失败（需要联网），航班仍会正常显示'), true);
  }
}

// ------------------------------------------------------------------- airways
// Drawn by the map itself, because there are tens of thousands of segments
const AW_LEVELS = { all: T('全部'), high: T('高空'), low: T('低空'), imported: T('仅导入') };
const awFilter = () => ({
  all: null, high: ['>', ['get', 'up'], 245], low: ['<', ['get', 'low'], 245], imported: ['==', ['get', 'src'], 1],
})[prefs.awLevel];
function addAirwayLayers() {
  if (!S.net || map.getSource('airways')) return;
  const color = ['case', ['==', ['get', 'src'], 1], light() ? '#b4168f' : '#ff7ad9', light() ? '#6b7785' : '#8794a6'];
  map.addSource('airways', { type: 'geojson', data: S.net.geojson, tolerance: 0.2 });
  const under = map.getLayer('space') ? 'space' : undefined;
  map.addLayer({ id: 'airways', type: 'line', source: 'airways', minzoom: 4, paint: {
    'line-color': color, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 4, 0.12, 7, 0.28, 9, 0.5],
    'line-width': ['case', ['==', ['get', 'src'], 1], 2, 1],
  } }, under);
  if (map.getStyle().glyphs) map.addLayer({ id: 'airway-names', type: 'symbol', source: 'airways', minzoom: 7.5,
    layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'names'], 'text-size': 10, 'text-font': ['Noto Sans Regular'] },
    paint: { 'text-color': color, 'text-halo-color': light() ? '#fff' : '#141b24', 'text-halo-width': 1.5 } }, under);
  styleAirways();
}
function styleAirways() {
  for (const id of ['airways', 'airway-names']) if (map.getLayer(id)) {
    map.setLayoutProperty(id, 'visibility', prefs.airways ? 'visible' : 'none');
    map.setFilter(id, awFilter());
  }
}
map.on('style.load', () => { dressGround(); addAirwayLayers(); if (!map.getLayer('space')) map.addLayer(space.layer()); });
async function loadAirways() {
  try {
    const get = url => fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
    S.builtin ||= await get('/api/airways');
    const extra = await get('/api/imports');
    S.imports = extra.files;
    S.net = buildNetwork(S.builtin, S.imports, extra.hidden);
    const src = map.getSource('airways');
    if (src) src.setData(S.net.geojson); else if (map.isStyleLoaded()) addAirwayLayers(); else map.once('idle', addAirwayLayers);
  } catch (e) { toast(T('航路数据加载失败：{0}', reason(e.message)), true); }
}
async function importFiles(files) {
  for (const file of files) {
    try {
      const { legs, skipped } = await readAirwayFile(file);
      if (!await post('/api/import', { name: file.name, legs })) continue;
      prefs.airways = true; savePrefs();
      await loadAirways(); styleAirways(); renderPanel(true);
      const la = [], lo = []; for (const l of legs) { la.push(l[2], l[5]); lo.push(l[3], l[6]); }
      const min = v => v.reduce((a, b) => Math.min(a, b)), max = v => v.reduce((a, b) => Math.max(a, b));
      setFollow(false);
      map.fitBounds([[min(lo), min(la)], [max(lo), max(la)]], { padding: 90, maxZoom: 9, duration: 900 });
      toast(T('已导入 {0} 条航路、{1} 个航段', new Set(legs.map(l => l[0])).size, num(legs.length)) + (skipped ? T('，跳过 {0} 行无效数据', skipped) : ''));
    } catch (e) { toast(T('{0}：{1}', file.name, e.message), true); }
  }
}
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files.length) importFiles(e.dataTransfer.files); });

function selectAirway(name, startFix, near) {
  const c = map.getCenter(), aw = S.net && traceAirway(S.net, name, startFix, near || [c.lat, c.lng]);
  if (!aw) return;
  const last = S.sel || S.lastFlight;
  select(null); S.airway = aw; detail.hidden = false;
  const f = aw.order.map(i => S.net.fixes[i]);
  const nm = aw.legs.reduce((t, l) => { const a = S.net.fixes[l[0]], b = S.net.fixes[l[1]]; return t + distNm(a[1], a[2], b[1], b[2]); }, 0);
  detail.innerHTML = `
    <div class="head"><div><h2>${esc(name)}</h2>${aw.imported ? T('导入的航路') : T('航路（单条）')}</div><button class="x" data-act="close" aria-label="${T('关闭')}">×</button></div>
    <div class="grid"><div><small>${T('高度范围')}</small><b>FL${String(aw.low).padStart(3, '0')} – ${aw.up}</b></div><div><small>${T('总长')}</small><b>${T('{0} 海里', num(nm))}</b></div></div>
    <div class="actions" style="padding-top:12px"><button data-act="whole-airway">${T('查看全程')}</button>${!S.live && S.ac.has(last) ? `<button data-act="follow-airway" data-id="${esc(last)}">${T('{0} 沿此飞行', esc(last))}</button>` : ''}</div>
    <h3>${T('航路点（{0}）', f.length)}</h3><div>${f.map(p => `<button class="row" data-goto="${p[1]},${p[2]}" data-keep="1"><span>${esc(p[0] || T('未命名'))}</span><small>${p[1].toFixed(3)}, ${p[2].toFixed(3)}</small></button>`).join('')}</div>`;
}
function fitAirway() {
  const f = S.airway.order.map(i => S.net.fixes[i]), la = f.map(p => p[1]), l0 = f[0][2];
  const lo = f.map(p => p[2] + 360 * Math.round((l0 - p[2]) / 360));
  map.fitBounds([[Math.min(...lo), Math.min(...la)], [Math.max(...lo), Math.max(...la)]], { padding: innerWidth > 760 ? { left: cardSpace(), right: 110, top: 100, bottom: 130 } : 60, maxZoom: 10, duration: 800 });
}
function drawAirway() {
  if (!S.airway || !S.net) return;
  ctx.strokeStyle = '#ffc31f'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  for (const [a, b] of S.airway.legs) {
    const p = S.net.fixes[a], q = S.net.fixes[b];
    path([xy(p[1], p[2]), xy(q[1], q[2])]); ctx.stroke();
  }
  ctx.font = `600 11px ${FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  for (const i of S.airway.order) {
    const f = S.net.fixes[i], p = xy(f[1], f[2]);
    if (p.x < -60 || p.y < 0 || p.x > W || p.y > H) continue;
    ctx.beginPath(); ctx.arc(p.x, p.y, 3.5, 0, 7); ctx.fillStyle = '#ffc31f'; ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#14181f'; ctx.stroke();
    if (f[0] && free(p.x + 6, p.y - 7, f[0].length * 7.5 + 4, 14)) {
      placed.push([p.x + 6, p.y - 7, f[0].length * 7.5 + 4, 14]);
      text(f[0], p.x + 8, p.y, light() ? '#4a3800' : '#ffe08a', light() ? '#fffc' : '#10151ccc');
    }
  }
}

// ------------------------------------------------------------------- overlay
const canvas = $('#overlay'), ctx = canvas.getContext('2d');
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = window.devicePixelRatio || 1; W = innerWidth; H = innerHeight;
  canvas.width = W * DPR; canvas.height = H * DPR; S.dirty = true;
}
addEventListener('resize', resize); resize();

const sprites = new Map();
function sprite(plane, color, size) {
  const key = `${plane.key}|${color}|${size}|${DPR}`;
  let c = sprites.get(key);
  if (!c) {
    c = document.createElement('canvas');
    const px = size + 8;
    c.width = c.height = px * DPR;
    const g = c.getContext('2d');
    g.scale(DPR, DPR); g.translate(px / 2, px / 2); g.scale(size / 32, size / 32);
    g.lineJoin = 'round'; g.lineWidth = 2 * 32 / size; g.strokeStyle = 'rgba(12,16,22,.85)'; g.fillStyle = color;
    g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 3 * DPR; g.shadowOffsetY = 1.5 * DPR;
    const shape = outline(plane);
    g.stroke(shape); g.shadowColor = 'transparent'; g.fill(shape);
    if (sprites.size > 1500) sprites.clear();
    sprites.set(key, c);
  }
  return c;
}

// Longitude nearest to the map centre, so traffic stays visible across 180°
let centerLng = 0;
const near = lon => lon + 360 * Math.round((centerLng - lon) / 360);
const project = (lat, lon, alt = 0) => S.d3 && space.matrix ? space.project(lat, near(lon), alt, W, H) : map.project([near(lon), clamp(lat, -85, 85)]);

function matches(a) {
  const f = filter;
  if (a.alt < f.altMin * 100 || (f.altMax < 600 && a.alt > f.altMax * 100)) return false;
  if (a.gs < f.gsMin || (f.gsMax < 700 && a.gs > f.gsMax)) return false;
  if (f.text && !a.id.startsWith(f.text)) return false;
  if (f.type && a.type !== f.type) return false;
  if (f.airport && a.orig !== f.airport && a.dest !== f.airport) return false;
  if (f.phase === 'climb' && a.vs < 200) return false;
  if (f.phase === 'descend' && a.vs > -200) return false;
  if (f.phase === 'level' && Math.abs(a.vs) >= 200) return false;
  if (f.phase === 'own' && S.twin && !a.own) return false;
  if (f.phase === 'conflict' && !S.conf.has(a.id)) return false;
  return true;
}
const filtering = () => Object.keys(NO_FILTER).some(k => filter[k] !== NO_FILTER[k]);

function path(points) {
  ctx.beginPath();
  let gap = true;                              // points behind the camera in 3D
  for (const p of points) { if (!p.off) gap ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y); gap = !!p.off; }
}

// Great-circle points between two positions
function greatCircle(la1, lo1, la2, lo2) {
  const r = Math.PI / 180, v = (a, o) => [Math.cos(a * r) * Math.cos(o * r), Math.cos(a * r) * Math.sin(o * r), Math.sin(a * r)];
  const a = v(la1, lo1), b = v(la2, lo2);
  const w = Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1));
  if (w < 1e-6 || w > 3.1) return [[la1, lo1], [la2, lo2]];
  const n = Math.max(1, Math.ceil(w / 0.03)), out = [];
  let prev = lo1;
  for (let i = 0; i <= n; i++) {
    const p = Math.sin((1 - i / n) * w) / Math.sin(w), q = Math.sin(i / n * w) / Math.sin(w);
    const x = p * a[0] + q * b[0], y = p * a[1] + q * b[1], z = p * a[2] + q * b[2];
    let lon = Math.atan2(y, x) / r;
    lon += 360 * Math.round((prev - lon) / 360); prev = lon;
    out.push([Math.atan2(z, Math.hypot(x, y)) / r, lon]);
  }
  return out;
}
function distNm(la1, lo1, la2, lo2) {
  const r = Math.PI / 180;
  const h = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Live trails of all aircraft. That is too many points for map.project(), so they
// are kept in Mercator units [0..1]; the map never rotates, which leaves a scaling.
const TRAILS = { 0: T('不显示'), 2: T('2 分'), 5: T('5 分'), 15: T('15 分'), 30: T('30 分') };
const TRAIL_STEP = 5;                         // simulated seconds between two points
const mercX = lon => lon / 360 + 0.5;
const mercY = lat => 0.5 - Math.log(Math.tan(Math.PI / 4 + clamp(lat, -85, 85) * Math.PI / 360)) / (2 * Math.PI);
const trailPoint = (lat, lon, alt, t) => ({ x: mercX(lon), y: mercY(lat), lat, lon, alt, color: altColor(alt), t });

function extendTrail(a, simt) {
  const last = a.trail.at(-1);
  if (last && simt - last.t < TRAIL_STEP) return;
  if (last && Math.abs(last.lat - a.lat) > 1) a.trail = [];      // callsign re-used or moved
  a.trail.push(trailPoint(a.lat, a.lon, a.alt, simt));
  if (a.trail[0].t < simt - 1900) a.trail = a.trail.filter(p => p.t >= simt - 1800);
}
async function loadTrails() {
  const d = await fetch('/api/trails').then(r => r.ok ? r.json() : null).catch(() => null);
  if (!d || d.epoch !== S.epoch) return;
  for (const [id, pts] of Object.entries(d.trails)) {
    const a = S.ac.get(id); if (!a) continue;
    const old = pts.map(p => trailPoint(...p)), end = old.at(-1)?.t ?? -1;
    a.trail = [...old, ...a.trail.filter(p => p.t > end)];
  }
  S.dirty = true;
}
function drawTrails() {
  if (S.d3) return drawTrails3();
  const minutes = +prefs.trail; if (!minutes || !(S.snap || S.live)) return;
  const size = 512 * 2 ** map.getZoom(), c = map.getCenter();
  const left = mercX(c.lng) * size - W / 2, top = mercY(c.lat) * size - H / 2;
  const now = S.live ? Date.now() / 1000 : S.snap.simt, period = minutes * 60, start = now - period;
  const strokes = new Map();                  // one path per colour and age: few canvas calls
  for (const a of S.ac.values()) {
    if (!a.vis || a.id === S.sel || S.picks.has(a.id) || !a.trail.length) continue;   // the selected flight shows its full track
    const mx = mercX(a.lo), my = mercY(a.la), shift = Math.round(mercX(c.lng) - mx);
    let px = (mx + shift) * size - left, py = my * size - top;
    if (px < -W || px > 2 * W || py < -H || py > 2 * H) continue;
    for (let i = a.trail.length - 1; i >= 0; i--) {              // from the aircraft backwards
      const p = a.trail[i]; if (p.t < start) break;
      const x = (p.x + shift + Math.round(mx - p.x)) * size - left, y = p.y * size - top;
      if (i && Math.abs(x - px) + Math.abs(y - py) < 1.5) continue;
      const age = Math.min(3, Math.floor((now - p.t) / period * 4)), key = prefs.color === 'alt' ? p.color : '#ffc31f';
      let set = strokes.get(key); if (!set) strokes.set(key, set = []);
      const line = set[age] ||= new Path2D();
      line.moveTo(px, py); line.lineTo(x, y);
      px = x; py = y;
    }
  }
  ctx.lineCap = 'butt'; ctx.lineWidth = map.getZoom() < 5 ? 1.2 : 2;
  for (const [color, set] of strokes) set.forEach((line, age) => {
    ctx.globalAlpha = [0.85, 0.62, 0.4, 0.2][age]; ctx.strokeStyle = color; ctx.stroke(line);
  });
  ctx.globalAlpha = 1;
}

const light = () => prefs.base === 'positron' || prefs.base === 'liberty';
function text(str, x, y, color, halo) {
  ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = halo; ctx.strokeText(str, x, y);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}

const FONT = 'system-ui, -apple-system, "PingFang SC", sans-serif';
let placed = [];
const free = (x, y, w, h) => !placed.some(b => x < b[0] + b[2] && x + w > b[0] && y < b[1] + b[3] && y + h > b[1]);
let screen = [], airportHits = [];
let shown = 0;

function draw(now) {
  centerLng = map.getCenter().lng;
  if (S.d3 && space.matrix) space.aim(map.getCenter().lat, centerLng);
  const zoom = map.getZoom();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, W, H);
  placed = []; airportHits = [];
  if (prefs.shapes && !S.live) drawShapes();
  if (S.snap?.twin && !S.live) drawArea(S.snap.twin);
  drawWind();

  // Positions first: everything else refers to them
  screen = []; shown = 0;
  for (const a of S.ac.values()) {
    const f = clamp((now - a.t0) / a.dur, 0, S.live ? 1.6 : 1);   // real data may come late: keep flying
    a.la = a.la0 + (a.tla - a.la0) * f; a.lo = a.lo0 + (a.tlo - a.lo0) * f;
    a.dir = a.dir0 + (((a.trk - a.dir0 + 540) % 360) - 180) * Math.min(1, f);
    a.vis = a.id === S.sel || S.picks.has(a.id) || measured(a) || S.edit?.id === a.id || (matches(a) && !(a.ground && zoom < 9.5));
    if (!a.vis) continue;
    const p = project(a.la, a.lo, S.d3 ? height(a) : 0);
    if (p.off || p.x < -40 || p.y < -40 || p.x > W + 40 || p.y > H + 40) continue;
    a.x = p.x; a.y = p.y; a.w = p.w; screen.push(a);
    if (p.x >= 0 && p.x <= W && p.y >= 52 && p.y <= H) shown++;
  }
  if (S.d3) { screen.sort((a, b) => b.w - a.w); drawStalks(); }
  const sel = S.ac.get(S.sel);
  for (const p of S.picks.values()) if (p.id !== S.sel) drawPick(p);
  if (sel) drawFlightPath(sel);
  drawTrails();
  drawRoutes();
  drawAirway();
  drawConflicts(zoom);
  const solid = S.d3 && space.matrix && (planes ||= new Planes()).ready, size0 = clamp(13 + (zoom - 3.5) * 4, 13, solid ? 60 : 34) * (solid ? 1.25 : 1) * (S.ac.size > 1500 && zoom < 6 ? 0.8 : 1);
  for (const a of screen) { a.r = size0 * typeInfo(a.type, a.cat).scale * 0.42 * (solid ? nearness(a) : 1); placed.push([a.x - a.r, a.y - a.r, a.r * 2, a.r * 2]); }
  // With many aircraft this list gets long; icons only block labels when it matters
  if (placed.length > 600) placed = [];
  drawRuler();
  drawNav(zoom);
  drawAreaNames();
  drawSketch();

  if (solid) drawSolid(size0, sel);
  else { drawGhosts(size0);
  for (const a of screen) {
    if (a === sel) continue;
    drawAircraft(a, size0, S.picks.get(a.id)?.color || (prefs.color === 'alt' ? altColor(a.alt) : '#ffc31f'));
  }
  if (sel && screen.includes(sel)) drawAircraft(sel, size0 * 1.15, '#ff4d4d');
  }
  if (prefs.labels) drawLabels(zoom, sel);
  drawReadings();
  drawEdit();
}

// ---- wind: barbs on a fixed screen grid, for one flight level
const WIND_FL = { 0: T('不显示'), 50: 'FL050', 100: 'FL100', 180: 'FL180', 240: 'FL240', 340: 'FL340', 390: 'FL390' };
let windBusy = false;
async function loadWind() {
  const w = S.snap?.wind;
  if (S.live || !w?.ready || !+prefs.windFl || windBusy || (S.wind?.version === w.version && S.wind.epoch === S.epoch)) return;
  windBusy = true;
  const d = await fetch('/api/wind').then(r => r.ok ? r.json() : null).catch(() => null);
  if (d) { S.wind = { ...d, epoch: S.epoch }; S.dirty = true; }
  setTimeout(() => { windBusy = false; }, 1500);
}
function windAt(alt, lat, lon) {
  const w = S.wind, mid = (w.lons[0] + w.lons.at(-1)) / 2;
  lon = ((lon - mid + 540) % 360 + 360) % 360 - 180 + mid;
  if (lat < w.lats[0] || lat > w.lats.at(-1) || lon < w.lons[0] || lon > w.lons.at(-1)) return null;
  const pos = (v, ax) => { const x = clamp((v - ax[0]) / (ax[1] - ax[0]), 0, ax.length - 1.000001), i = Math.floor(x); return [i, x - i]; };
  const [k, fk] = pos(alt, w.alts), [j, fj] = pos(lat, w.lats), [i, fi] = pos(lon, w.lons);
  let n = 0, e = 0;
  for (const [a, wa] of [[k, 1 - fk], [k + 1, fk]]) for (const [b, wb] of [[j, 1 - fj], [j + 1, fj]]) for (const [c, wc] of [[i, 1 - fi], [i + 1, fi]]) {
    const f = wa * wb * wc; n += f * w.north[a][b][c]; e += f * w.east[a][b][c];
  }
  return [n, e];
}
function drawWind() {
  if (S.d3) return drawWind3();
  if (S.live || !S.snap?.wind?.ready || !+prefs.windFl || S.wind?.epoch !== S.epoch) return;
  const step = 84, size = 512 * 2 ** map.getZoom(), c = map.getCenter(), alt = prefs.windFl * 100;
  const cx = mercX(c.lng) * size, cy = mercY(c.lat) * size;
  const ox = ((cx - W / 2) % step + step) % step, oy = ((cy - H / 2) % step + step) % step;   // moves with the map
  ctx.save(); ctx.strokeStyle = ctx.fillStyle = light() ? '#2b6f77' : '#63b8c2'; ctx.globalAlpha = 0.75; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
  for (let x = step / 2 - ox; x < W + step; x += step) for (let y = step / 2 - oy; y < H + step; y += step) {
    const lon = ((x - W / 2 + cx) / size - 0.5) * 360;
    const lat = Math.atan(Math.exp((0.5 - (y - H / 2 + cy) / size) * 2 * Math.PI)) * 360 / Math.PI - 90;
    const v = windAt(alt, lat, lon); if (!v) continue;
    ctx.save(); ctx.translate(x, y); barb(v, lat); ctx.restore();
  }
  ctx.restore();
}
function barb(v, lat) {
    let kt = Math.round(Math.hypot(v[0], v[1]) / 5) * 5;
    if (kt < 5) { ctx.beginPath(); ctx.arc(0, 0, 3, 0, 7); ctx.stroke(); return; }
    ctx.rotate(Math.atan2(-v[1], -v[0]));       // shaft points to where the wind comes from
    const flip = lat < 0 ? -1 : 1;                                              // feathers are on the left in the south
    ctx.beginPath(); ctx.moveTo(0, 12); ctx.lineTo(0, -14);
    let h = -14;
    for (; kt >= 50; kt -= 50) { ctx.moveTo(0, h); ctx.lineTo(9 * flip, h + 1); ctx.lineTo(0, h + 6); h += 7; }
    if (h === -14 && kt < 10) h += 4;
    for (; kt >= 10; kt -= 10) { ctx.moveTo(0, h); ctx.lineTo(9 * flip, h - 4); h += 4; }
    if (kt >= 5) { ctx.moveTo(0, h); ctx.lineTo(5 * flip, h - 2); }
    ctx.stroke();
}

// Area whose real traffic is simulated
function drawArea(t) {
  const pts = [];
  for (let i = 0; i < 90; i++) {
    const w = i * Math.PI / 45, la = t.lat + t.r / 60 * Math.cos(w);
    pts.push(xy(la, t.lon + t.r / 60 * Math.sin(w) / Math.cos((la + t.lat) / 2 * Math.PI / 180)));
  }
  path(pts); ctx.closePath();
  ctx.strokeStyle = light() ? '#4a76a8' : '#6f9ccc'; ctx.lineWidth = 1.2; ctx.setLineDash([8, 5]); ctx.stroke(); ctx.setLineDash([]);
}
// Where changed aircraft are in reality. solid: list that takes them as models
function drawGhosts(size0, solid) {
  const grey = light() ? '#5f6b7a' : '#aab4c2';
  for (const a of S.ac.values()) {
    if (!a.real || !a.vis || S.live) continue;
    const p = project(a.real[0], a.real[1], a.real[2]), q = xy(a.la, a.lo, height(a));
    if (Math.hypot(p.x - q.x, p.y - q.y) < 4) continue;
    const info = typeInfo(a.type, a.cat), size = Math.round(size0 * info.scale * 0.85), px = size + 8;
    ctx.globalAlpha = 0.75; ctx.strokeStyle = grey; ctx.lineWidth = 1.2; ctx.setLineDash([3, 4]);
    ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(p.x, p.y); ctx.stroke(); ctx.setLineDash([]);
    if (solid) {
      if (!p.off) solid.push({ t: info.plane, x: p.x, y: p.y, w: p.w, size: size * clamp(space.center / p.w, 0.55, 1.7), frame: space.frame(a.real[0], near(a.real[1]), a.real[2], W, H), dir: a.real[3] * Math.PI / 180, pitch: 0, bank: 0, rgb: rgb(grey), alpha: 0.6 });
      ctx.globalAlpha = 1; continue;
    }
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(a.real[3] * Math.PI / 180);
    ctx.drawImage(sprite(info.plane, grey, size), -px / 2, -px / 2, px, px); ctx.restore(); ctx.globalAlpha = 1;
  }
}

// Predicted position in one minute
function drawVector(a, color) {
  if (!prefs.vectors || !(a.gs > 0)) return;
  const d = a.gs / 60 / 60, r = a.trk * Math.PI / 180;
  const p = project(a.la + d * Math.cos(r), a.lo + d * Math.sin(r) / Math.cos(a.la * Math.PI / 180), Math.max(0, a.alt + a.vs));
  ctx.strokeStyle = color; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(p.x, p.y); ctx.stroke();
}
function drawAircraft(a, size0, color) {
  const info = typeInfo(a.type, a.cat), size = Math.round(size0 * info.scale);
  drawVector(a, color);
  const img = sprite(info.plane, color, size), px = size + 8;
  ctx.save(); ctx.translate(a.x, a.y);
  if (S.d3) { const z = nearness(a); ctx.transform(...space.plane(a.la, near(a.lo), height(a), W, H), 0, 0); ctx.scale(z, z); }
  ctx.rotate(a.dir * Math.PI / 180);
  ctx.drawImage(img, -px / 2, -px / 2, px, px);
  ctx.restore();
}

// Aircraft as solid models in the 3D view. They bank in turns and point up or down along their path
let planes = null;
function drawSolid(size0, sel) {
  const list = [], RAD = Math.PI / 180;
  drawGhosts(size0, list);
  for (const a of screen) {
    const hot = a === sel, pick = S.picks.get(a.id), color = hot ? [255, 77, 77] : pick ? rgb(pick.color) : prefs.color === 'alt' ? altRgb(a.alt) : [255, 195, 31], info = typeInfo(a.type, a.cat);
    drawVector(a, `rgb(${color})`);
    // The path is as steep on the screen as the exaggerated heights make it
    const climb = a.ground || a.gs < 40 ? 0 : clamp(Math.atan(prefs.vex * a.vs / (a.gs * 101.27)), -0.5, 0.5);
    a.nose = (a.nose ?? climb) + (climb - (a.nose ?? climb)) * 0.12; a.roll = (a.roll || 0) + ((a.ground ? 0 : a.bank || 0) - (a.roll || 0)) * 0.12;
    list.push({ t: info.plane, x: a.x, y: a.y, w: hot ? -1 : a.w, size: size0 * info.scale * nearness(a) * (hot ? 1.15 : 1), frame: space.frame(a.la, near(a.lo), height(a), W, H), dir: a.dir * RAD, pitch: a.nose, bank: a.roll, rgb: color });
  }
  if (!list.length) return;
  list.sort((p, q) => q.w - p.w);
  ctx.drawImage(planes.render(list, W, H, DPR), 0, 0, W, H);
}
// Bank angle of a turn, from how fast the track changes [deg/s]
function bankOf(a, rate) {
  const bank = Math.abs(rate) < 0.08 ? 0 : clamp(Math.atan(a.gs * 0.5144 * rate * Math.PI / 180 / 9.81), -0.6, 0.6);
  a.bank = (a.bank || 0) * 0.6 + bank * 0.4;
}

const widths = new Map();
function textWidth(s, bold) {
  const key = (bold ? '!' : '') + s.replace(/\d/g, '0');             // digits are equally wide, near enough
  let w = widths.get(key);
  if (w === undefined) {
    if (widths.size > 5000) widths.clear();
    ctx.font = bold ? `600 12px ${FONT}` : `11px ${FONT}`; widths.set(key, w = ctx.measureText(key.replace(/^!/, '')).width);
  }
  return w;
}
function drawLabels(zoom, sel) {
  const always = a => a === sel || a === S.hover || a.own || S.picks.has(a.id) || measured(a) || S.conf.get(a.id)?.los || ALARMS[a.squawk];
  const all = zoom >= 5.8 || screen.length <= 45;
  const full = zoom >= 8 || screen.length <= 20;
  const order = a => (a === sel ? 0 : a === S.hover ? 1 : S.picks.has(a.id) ? 1.2 : a.own ? 1.5 : S.conf.has(a.id) ? 2 : a.labeled ? 3 : 4);
  const list = screen.filter(a => all || always(a)).sort((a, b) => order(a) - order(b));
  const keep = new Set();
  ctx.textBaseline = 'top'; ctx.textAlign = 'left';
  for (const a of list) {
    const pick = S.picks.get(a.id), lines = full || a === sel || a === S.hover || pick || measured(a) ? tagLines(a, prefs.tag, v => at(v, a), selected) : [a.id];
    const w = Math.max(...lines.map((l, i) => textWidth(l, !i))) + 10, h = lines.length * 14 + 3;
    // Try four sides and keep the previous one when it is still free
    const r = a.r + 4, sides = [[r, -h / 2], [-r - w, -h / 2], [-w / 2, r], [-w / 2, -r - h]];
    const tries = a.side ? [a.side, 0, 1, 2, 3] : [0, 1, 2, 3];
    const side = tries.find(i => free(a.x + sides[i][0], a.y + sides[i][1], w, h)) ?? (a === sel || a === S.hover || pick || measured(a) ? 0 : -1);
    if (side < 0) continue;
    a.side = side; keep.add(a);
    const x = a.x + sides[side][0], y = a.y + sides[side][1];
    placed.push([x, y, w, h]);
    const red = S.conf.get(a.id)?.los || ALARMS[a.squawk], fill = pick ? pick.color : a === sel ? '#ffc31f' : red ? '#ff5c5c' : a.own ? '#7445d8' : 'rgba(17,21,28,.8)';
    ctx.fillStyle = fill;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 4); ctx.fill();
    if (a === sel && pick) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); }
    const dark = a === sel || red || pick;
    ctx.font = `600 12px ${FONT}`; ctx.fillStyle = dark ? '#17130a' : '#fff'; ctx.fillText(lines[0], x + 5, y + 2);
    ctx.font = `11px ${FONT}`; ctx.fillStyle = dark ? '#17130a' : '#c3ccd8';
    for (let i = 1; i < lines.length; i++) ctx.fillText(lines[i], x + 5, y + 2 + i * 14);
  }
  for (const a of S.ac.values()) a.labeled = keep.has(a);
}

function drawFlightPath(a) {
  const f = S.flight;
  if (!f || f.id !== a.id) return;
  const trail = f.trail.map(p => ({ ...xy(p[0], p[1], p[2]), alt: p[2] }));
  trail.push({ ...xy(a.la, a.lo, height(a)), alt: a.alt });
  drawCurtain(a, f);
  ctx.lineCap = 'round';
  path(trail); ctx.strokeStyle = 'rgba(10,14,20,.55)'; ctx.lineWidth = 6; ctx.stroke();
  // Join points with the same colour into one stroke
  const own = S.picks.get(a.id)?.color, altColor = own ? () => own : altitudeColor;
  ctx.lineWidth = 3;
  for (let i = 1; i < trail.length;) {
    const color = altColor(trail[i].alt);
    const part = [trail[i - 1]];
    while (i < trail.length && altColor(trail[i].alt) === color) part.push(trail[i++]);
    path(part); ctx.strokeStyle = color; ctx.stroke();
  }
  // Remaining route
  const wps = f.route.wps.slice(Math.max(0, f.route.active));
  if (f.route.active < 0 || !wps.length || S.edit?.id === a.id) return;
  let prev = [a.la, a.lo];
  const line = [];
  for (const w of wps) { line.push(...greatCircle(prev[0], prev[1], w.lat, w.lon)); prev = [w.lat, w.lon]; }
  ctx.setLineDash([2, 7]); ctx.lineWidth = 2.5; ctx.strokeStyle = light() ? '#20507f' : '#dfe8f3';
  const levels = profile(a, line);
  path(line.map((p, i) => xy(p[0], p[1], levels[i]))); ctx.stroke(); ctx.setLineDash([]);
  ctx.font = `11px ${FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  wps.forEach((w, i) => {
    const p = xy(w.lat, w.lon, levels.at(w)); if (p.off) return;
    ctx.beginPath(); ctx.arc(p.x, p.y, i ? 3.5 : 5, 0, 7);
    ctx.fillStyle = i ? '#fff' : '#ffc31f'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#14181f'; ctx.stroke();
    text(w.name, p.x + 9, p.y, light() ? '#14283d' : '#fff', light() ? '#ffffffcc' : '#10151ccc');
  });
}
// ---- tracks of several aircraft at once, each in its own colour
const PICK_COLORS = ['#4dd0e1', '#ff9e6d', '#b6e36b', '#f48fb1', '#9fa8ff', '#ffe082', '#80cbc4', '#d7a6f5', '#e0b48a', '#90caf9', '#f5f5f5', '#a5d6a7'];
function togglePick(id, on) {
  if (!S.ac.has(id) || S.picks.has(id) === on) return;
  if (S.picks.has(id)) S.picks.delete(id);
  else {
    if (S.picks.size >= PICK_COLORS.length) return toast(T('最多同时显示 {0} 架的航迹', PICK_COLORS.length), true);
    const used = new Set([...S.picks.values()].map(p => p.color)), p = { id, color: PICK_COLORS.find(c => !used.has(c)), trail: [] };
    S.picks.set(id, p); loadPick(p);
  }
  showPicks();
}
// Clicked with Shift or ⌘: the flight that is open already belongs to the choice as well
function addPick(id) {
  if (S.sel && S.sel !== id && !S.picks.size) togglePick(S.sel, true);
  togglePick(id);
}
function clearPicks() { if (S.picks.size) { S.picks.clear(); showPicks(); } }
async function loadPick(p) {
  const a = S.ac.get(p.id), live = S.live; p.trail = [];
  const call = /^[A-Z0-9]{2,8}$/.test(a.call) ? a.call : '';
  const d = await fetch(live ? `/api/live/flight?hex=${encodeURIComponent(a.hex)}&call=${call}` : `/api/flight?id=${encodeURIComponent(p.id)}`).then(r => r.ok ? r.json() : null).catch(() => null);
  if (S.picks.get(p.id) !== p || S.live !== live) return;
  const end = d?.trail?.at(-1)?.[4] ?? -1;
  p.trail = [...d?.trail || [], ...p.trail.filter(t => t[4] > end)]; S.dirty = true;
}
// Continue the tracks with what has come in since
function growPicks() {
  let gone = false;
  for (const p of S.picks.values()) {
    const a = S.ac.get(p.id); if (!a) { S.picks.delete(p.id); gone = true; continue; }
    const end = p.trail.at(-1)?.[4] ?? -1;
    for (let i = Math.max(0, a.trail.findIndex(t => t.t > end)); i < a.trail.length; i++) { const t = a.trail[i]; if (t.t > end) p.trail.push([t.lat, t.lon, t.alt, a.gs, t.t]); }
  }
  if (gone) showPicks();
}
function showPicks() {
  const box = $('#picks'), n = S.picks.size; box.hidden = !n; S.dirty = true;
  setHtml(box, `<span>${T('航迹（条）')} ${n}</span><button data-picks="fit">${T('全部显示')}</button><button data-picks="clear">${T('清除')}</button>${[...S.picks.values()].map(p => `<span class="pick" style="--c:${p.color}"><button data-flight="${esc(p.id)}">${esc(p.id)}</button><button data-unpick="${esc(p.id)}" aria-label="${T('移除 {0}', esc(p.id))}">×</button></span>`).join('')}`);
  detail.querySelector('[data-act=pin]')?.setAttribute('aria-pressed', S.picks.has(S.sel));
  if (S.panel === 'flights') renderPanel(true);
}
$('#picks').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.unpick) togglePick(b.dataset.unpick, false);
  if (b.dataset.picks === 'clear') clearPicks();
  if (b.dataset.picks === 'fit') {
    const pts = [...S.picks.values()].flatMap(p => { const a = S.ac.get(p.id); return [...p.trail, [a.lat, a.lon]]; });
    const lon0 = pts[0][1], la = pts.map(p => p[0]), lo = pts.map(p => lon0 + ((p[1] - lon0 + 540) % 360) - 180);
    setFollow(false);
    map.fitBounds([[Math.min(...lo), Math.min(...la)], [Math.max(...lo), Math.max(...la)]], { padding: innerWidth > 760 ? { left: detail.hidden ? 80 : cardSpace(), right: 110, top: 130, bottom: 130 } : { left: 40, right: 70, top: 110, bottom: detail.hidden ? 110 : innerHeight * 0.55 }, maxZoom: 11, duration: 800 });
  }
});

// ---- route editor: the waypoints ahead of one aircraft, changed on the map or in its card
const mod180 = d => ((d + 540) % 360) - 180;
const coordName = (la, lo) => {          // 5223N00456E, as in a flight plan
  const part = (v, w, p, n) => { const m = Math.round(Math.abs(v) * 60); return String(Math.floor(m / 60)).padStart(w, '0') + String(m % 60).padStart(2, '0') + (v < 0 ? n : p); };
  return part(la, 2, 'N', 'S') + part(mod180(lo), 3, 'E', 'W');
};
const editEnd = () => {                  // the destination always stays the last point
  const a = S.ac.get(S.edit.id), w = S.flight?.id === a?.id && S.flight.route.wps.at(-1), p = a && S.byCode.get(a.dest);
  return w?.end && S.flight.route.active >= 0 ? { name: w.name, la: w.lat, lo: w.lon, end: true } : p ? { name: p[0], la: p[2], lo: p[3], end: true } : null;
};
const editPath = () => { const a = S.ac.get(S.edit.id), end = editEnd(); return [{ la: a.la, lo: a.lo, plane: true }, ...S.edit.pts, ...(end ? [end] : [])]; };
const pathLength = pts => pts.slice(1).reduce((n, p, i) => n + distNm(pts[i].la, pts[i].lo, p.la, p.lo), 0);

function startEdit() {
  const a = S.ac.get(S.sel), f = S.flight; if (!a || S.live || f?.id !== a.id) return;
  if (S.ruler) setRuler(false); if (S.sketch) stopSketch(); setFollow(false);
  const from = Math.max(0, f.route.active);
  const pts = f.route.active < 0 ? [] : f.route.wps.map((w, i) => ({ name: w.name, la: w.lat, lo: w.lon, alt: w.alt, spd: w.spd, i, end: w.end })).filter(w => w.i >= from && !w.end);
  S.edit = { id: a.id, pts, undo: [], before: null, hot: null, drag: null }; S.edit.before = pathLength(editPath());
  detail.classList.add('editing'); S.dirty = true; loadWaypoints(); renderFlight(); detail.scrollTop = 0;
}
function stopEdit() {
  if (!S.edit) return;
  S.edit = null; detail.classList.remove('editing'); map.getCanvas().style.cursor = ''; S.dirty = true; renderFlight();
}
const remember = () => { const e = S.edit; e.undo.push(e.pts.map(p => ({ ...p }))); if (e.undo.length > 60) e.undo.shift(); };
function edited() { S.dirty = true; renderEdit(); }
// Nearest named point on the screen, or the bare position
function snap(x, y, free) {
  const ll = map.unproject([x, y]), la = ll.lat, lo = mod180(ll.lng);
  if (!free) {
    const reach = 13, o = map.unproject([x + reach, y + reach]), dla = Math.abs(o.lat - ll.lat) * 1.6 + 1e-6, dlo = Math.abs(o.lng - ll.lng) * 1.6 + 1e-6;
    let best = null, d0 = reach;
    const look = (name, pla, plo) => {
      if (Math.abs(pla - la) > dla || Math.abs(mod180(plo - lo)) > dlo) return;
      name = String(name || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 12); if (!name) return;
      const q = { la: pla, lo: plo }, s = xy(pla, plo, heightOf({ ...q, point: true })), d = Math.hypot(s.x - x, s.y - y); if (d < d0) { d0 = d; best = { name, ...q }; }
    };
    for (const w of S.waypoints) look(w[0], w[2], w[3]);
    for (const f of S.net?.fixes || []) look(f[0], f[1], f[2]);
    for (const p of S.airports) look(p[0], p[2], p[3]);
    if (best) return best;
  }
  return { name: coordName(la, lo), la: +la.toFixed(5), lo: +lo.toFixed(5) };
}
function cheapest(p) {                   // leg where the point adds the least distance
  const path = editPath(); let at = path.length - 1, least = path.at(-1).end || path.length > 1 ? Infinity : 0;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1], more = distNm(a.la, a.lo, p.la, p.lo) + distNm(p.la, p.lo, b.la, b.lo) - distNm(a.la, a.lo, b.la, b.lo);
    if (more < least) { least = more; at = i; }
  }
  // Without a destination the route can also go on behind its last point
  const last = path.at(-1); if (!last.end && (path.length === 1 || distNm(last.la, last.lo, p.la, p.lo) < least)) at = path.length - 1;
  return at;
}
function addPoint(p, at = cheapest(p)) {
  const e = S.edit; if (e.pts.length >= 150) return; remember();
  e.pts.splice(at, 0, { ...p, alt: null, spd: null }); e.hot = at; edited();
}
function removePoint(i) { remember(); S.edit.pts.splice(i, 1); S.edit.hot = null; edited(); }

const editScreen = () => editPath().map(p => {
  if (!p.plane) p.point = true;          // stands on the ground
  return { p, ...xy(p.la, p.lo, p.plane ? height(S.ac.get(S.edit.id)) : heightOf(p)) };
});
// What is under the pointer: {point: i} or {leg: i}
function editHit(x, y, reach = 11) {
  const s = editScreen(); let best = null, d0 = reach + 2;
  s.forEach((q, i) => { if (!i || q.off || q.p.end) return; const d = Math.hypot(q.x - x, q.y - y); if (d < d0) { d0 = d; best = { point: i - 1 }; } });
  if (best) return best;
  d0 = reach - 3;
  for (let i = 0; i < s.length - 1; i++) {
    const line = greatCircle(s[i].p.la, s[i].p.lo, s[i + 1].p.la, s[i + 1].p.lo).map((c, k, all) => k === 0 ? s[i] : k === all.length - 1 ? s[i + 1] : xy(c[0], c[1], 0));
    for (let k = 0; k < line.length - 1; k++) {
      const a = line[k], b = line[k + 1]; if (a.off || b.off) continue;
      const l = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1, t = clamp(((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / l, 0, 1), d = Math.hypot(a.x + t * (b.x - a.x) - x, a.y + t * (b.y - a.y) - y);
      if (d < d0 && Math.hypot(x - s[0].x, y - s[0].y) > 14) { d0 = d; best = { leg: i }; }
    }
  }
  return best;
}
function editPress(e) {
  const E = S.edit; if (!E || (e.originalEvent.button ?? 0) || e.originalEvent.touches?.length > 1) return;
  const h = editHit(e.point.x, e.point.y, e.originalEvent.touches ? 18 : 11); if (!h) return;
  e.preventDefault();                    // the map stays where it is
  const start = e.point, touch = !!e.originalEvent.touches, box = map.getCanvas().getBoundingClientRect(); let moved = false;
  const move = q => {
    const t = q.touches?.[0] || q, x = t.clientX - box.left, y = t.clientY - box.top;
    if (S.edit !== E || (!moved && Math.hypot(x - start.x, y - start.y) < 4)) return;
    if (!moved) {
      moved = true; remember();
      if (h.leg !== undefined) { E.pts.splice(h.leg, 0, { name: '', la: 0, lo: 0, alt: null, spd: null }); h.point = h.leg; }
      E.hot = h.point; E.drag = h.point;
    }
    const p = E.pts[h.point]; if (!p) return;
    Object.assign(p, snap(x, y, q.altKey), { i: undefined, gkey: null }); S.dirty = true; renderEdit();
  };
  const up = () => {
    for (const [k, f] of events) removeEventListener(k, f);
    if (S.edit !== E) return;
    E.drag = null; E.skip = performance.now();      // the click that follows adds nothing
    if (!moved && h.point !== undefined) E.hot = E.hot === h.point ? null : h.point;
    else if (!moved && h.leg !== undefined) addPoint(snap(start.x, start.y), h.leg);
    edited();
  };
  const events = touch ? [['touchmove', move], ['touchend', up], ['touchcancel', up]] : [['mousemove', move], ['mouseup', up]];
  for (const [k, f] of events) addEventListener(k, f);
}
map.on('mousedown', editPress); map.on('touchstart', editPress);
map.on('contextmenu', e => { if (!S.edit) return; e.preventDefault(); const h = editHit(e.point.x, e.point.y); if (h?.point !== undefined) removePoint(h.point); });

function drawEdit() {
  const E = S.edit, a = E && S.ac.get(E.id); if (!a || a.la === undefined) return;
  const s = editScreen(), old = S.flight?.id === a.id && S.flight.route.active >= 0 ? S.flight.route.wps.slice(S.flight.route.active) : [];
  const leg = (p, q, P, Q) => greatCircle(p.la, p.lo, q.la, q.lo).map((c, k, all) => k === 0 ? P : k === all.length - 1 ? Q : xy(c[0], c[1], 0));
  if (old.length) {                      // the route as it is now
    let p = { la: a.la, lo: a.lo }; const line = [];
    for (const w of old) { line.push(...greatCircle(p.la, p.lo, w.lat, w.lon).map(c => xy(c[0], c[1], 0))); p = { la: w.lat, lo: w.lon }; }
    path(line); ctx.strokeStyle = light() ? '#44536688' : '#dfe8f366'; ctx.lineWidth = 1.5; ctx.setLineDash([2, 6]); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.lineCap = ctx.lineJoin = 'round';
  for (let i = 0; i < s.length - 1; i++) {
    path(leg(s[i].p, s[i + 1].p, s[i], s[i + 1])); ctx.strokeStyle = 'rgba(10,14,20,.6)'; ctx.lineWidth = 6; ctx.stroke(); ctx.strokeStyle = '#ff7ad9'; ctx.lineWidth = 3; ctx.stroke();
  }
  ctx.font = `600 11px ${FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  const names = [];
  s.forEach((q, i) => {
    if (!i || q.off) return;
    const hot = E.hot === i - 1, alt = q.p.alt != null ? ` ${level(q.p.alt, q.p.la, q.p.lo, prefs.transition).text}` : '';
    ctx.beginPath(); ctx.arc(q.x, q.y, hot ? 8 : 6, 0, 7); ctx.fillStyle = q.p.end ? '#ffc31f' : hot ? '#ff7ad9' : '#fff'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = q.p.end ? '#14181f' : hot ? '#fff' : '#a8107c'; ctx.stroke();
    const name = q.p.name + alt, r = [q.x + 12, q.y - 7, textWidth(name, true), 14];
    if (!hot && names.some(n => r[0] < n[0] + n[2] && n[0] < r[0] + r[2] && r[1] < n[1] + n[3] && n[1] < r[1] + r[3])) return;
    names.push(r); text(name, q.x + 12, q.y, light() ? '#14283d' : '#fff', light() ? '#ffffffdd' : '#10151cdd');
  });
}
function renderEdit() {
  const E = S.edit, a = E && S.ac.get(E.id), box = $('#d-wps'); if (!a || !box) return;
  const pts = editPath(), total = pathLength(pts), diff = total - E.before, min = a.gs > 60 ? Math.round(total / a.gs * 60) : 0;
  let html = `<h3>${T('编辑航路')}</h3>
    <div class="edit-sum"><b>${T('{0} 海里', num(total))}</b> ${Math.abs(diff) >= 1 ? `<small>${diff > 0 ? '+' : '−'}${num(Math.abs(diff))}</small>` : ''}${min ? `<small>${T('约 {0} 分（总计）', min)}</small>` : ''}</div>
    <div class="actions"><button data-edit="save" class="go">${T('保存并执行')}</button><button data-edit="undo" ${E.undo.length ? '' : 'disabled'}>${T('撤销')}</button><button data-edit="stop">${T('取消')}</button></div>
    <form class="edit-add"><input placeholder="${T('加入航路点，例如 EHAM')}" autocomplete="off" spellcheck="false" aria-label="${T('加入航路点，例如 EHAM')}"><button>${T('加入')}</button></form>
    <ol class="wps edit">${pts.slice(1).map((p, i) => {
      const leg = `<small>${num(distNm(pts[i].la, pts[i].lo, p.la, p.lo))}</small>`;
      return p.end ? `<li><span>${esc(p.name)}</span>${leg}<small>${T('目的地')}</small></li>`
        : `<li class="${E.hot === i ? 'act' : ''}"><button data-edit="hot" data-i="${i}">${esc(p.name)}</button>${leg}<input data-wpalt="${i}" value="${p.alt != null ? level(p.alt, p.la, p.lo, prefs.transition).text : ''}" placeholder="${T('高度')}" aria-label="${T('{0} 的高度', esc(p.name))}"><button class="x" data-edit="drop" data-i="${i}" aria-label="${T('移除 {0}', esc(p.name))}">×</button></li>`;
    }).join('') || `<li><small>${T('还没有航路点')}</small></li>`}</ol>
    <div class="note">${T('拖动圆点可移动，拖动线可插入，点地图可加点，右键点圆点可删除。会自动吸附到附近的航路点，按住 Alt 可取消吸附。高度可不填。')}</div>`;
  if (box._html === html) return;
  const input = box.querySelector('.edit-add input'), typing = document.activeElement === input, value = input?.value, sel = [input?.selectionStart, input?.selectionEnd];
  if (document.activeElement?.dataset?.wpalt !== undefined && box.contains(document.activeElement)) return;      // not while an altitude is typed
  setHtml(box, html);
  const now = box.querySelector('.edit-add input'); if (value) now.value = value; if (typing) { now.focus(); now.setSelectionRange(...sel); }
}
// The aircraft keeps flying while its route is edited: forget what it has passed
function editTick() {
  const E = S.edit; if (!E) return;
  const r = S.flight?.id === E.id && S.flight.route;
  if (r) while (E.drag === null && E.pts[0]?.i !== undefined && E.pts[0].i < r.active) { E.pts.shift(); E.hot = E.hot > 0 ? E.hot - 1 : null; }
  renderEdit();
}
async function addNamed(name) {
  const E = S.edit, own = S.byCode.get(name);
  const list = [...(own ? [[name, '', own[2], own[3]]] : []), ...await fetch(`/api/waypoint?name=${encodeURIComponent(name)}`).then(r => r.ok ? r.json() : []).catch(() => [])];
  for (const f of S.net?.fixes || []) if (f[0] === name) list.push([name, '', f[1], f[2]]);
  if (S.edit !== E) return;
  if (!list.length) return toast(T('没有找到“{0}”', name), true);
  const path = editPath(), far = w => Math.min(...path.map(p => distNm(p.la, p.lo, w[2], w[3])));      // names are used more than once in the world
  const w = list.sort((p, q) => far(p) - far(q))[0];
  addPoint({ name, la: w[2], lo: w[3] });
  const input = $('#d-wps .edit-add input'); if (input) { input.value = ''; input.focus(); }
  if (!map.getBounds().contains([near(w[3]), w[2]])) map.easeTo({ center: [near(w[3]), w[2]], duration: 600 });
}
let editSaving = false;
async function saveEdit() {
  const E = S.edit; if (!E || editSaving) return;
  if (!E.pts.length && !editEnd()) return toast(T('至少要有一个航路点'), true);
  editSaving = true;
  try {
    const res = await fetch('/api/route', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: E.id, mode: 'edit', points: E.pts.map(p => [p.name, p.la, mod180(p.lo), p.alt ?? null, p.spd ?? null]) }) });
    const d = await res.json(); if (!res.ok) throw new Error(d.error);
    if (S.edit === E) stopEdit();
    toast(T('{0} 按新航路飞行', E.id)); loadFlight();
  } catch (e) { toast(T('操作失败：{0}', reason(e.message)), true); }
  editSaving = false;
}
$('#detail').addEventListener('click', e => {
  const b = e.target.closest('[data-edit]'); if (!b) return;
  const i = +b.dataset.i;
  switch (b.dataset.edit) {
    case 'start': startEdit(); break;
    case 'save': document.activeElement?.blur(); saveEdit(); break;
    case 'stop': stopEdit(); break;
    case 'undo': if (S.edit.undo.length) { S.edit.pts = S.edit.undo.pop(); S.edit.hot = null; edited(); } break;
    case 'drop': removePoint(i); break;
    case 'hot': { const p = S.edit.pts[i]; S.edit.hot = i; map.easeTo({ center: [near(p.lo), p.la], duration: 500 }); edited(); }
  }
});
$('#detail').addEventListener('change', e => {
  const i = e.target.dataset.wpalt; if (i === undefined || !S.edit?.pts[i]) return;
  const p = S.edit.pts[i], v = e.target.value.trim().toUpperCase(), ft = v ? toPressure(v, p.la, p.lo, prefs.transition) : null;
  if (v && !(ft >= 0 && ft <= 60000)) { e.target.value = ''; return toast(T('请输入数字，例如 280、FL300 或 A090'), true); }
  remember(); S.edit.pts[i].alt = ft; e.target.blur(); edited();
});

// ---- ruler: lines between two aircraft, or an aircraft and a point
const RULER_MAX = 6, clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const pointEnd = (la, lo, name, ft) => ({ la, lo, name, ft, point: true, gs: 0, trk: 0, vs: 0, alt: 0 });
const endName = e => e.point ? e.name : e.id;
const measured = a => S.ruler?.from === a || S.lines.some(l => l.a === a || l.b === a);
const heightOf = e => !S.d3 ? 0 : e.point ? (e.ft ?? groundAt(e)) : height(e);
function setRuler(on) {
  if (on && S.sketch) stopSketch(); if (on) stopEdit();
  S.ruler = on ? { from: null } : null; map.getCanvas().style.cursor = on ? 'crosshair' : '';
  $('#measure').setAttribute('aria-pressed', on); showLines();
}
function rulerPoint(e) {
  const a = hit(e.point), p = a ? null : hitAirport(e.point), { lng, lat } = e.lngLat;
  const end = a || (p ? pointEnd(p[2], p[3], p[0], p[7]) : pointEnd(lat, lng, `${Math.abs(lat).toFixed(2)}${lat < 0 ? 'S' : 'N'} ${Math.abs(e.lngLat.wrap().lng).toFixed(2)}${e.lngLat.wrap().lng < 0 ? 'W' : 'E'}`));
  const from = S.ruler.from;
  if (!from) S.ruler.from = end;
  else if (end === from || (end.point && from.point && between(end, from).nm < 0.02)) S.ruler.from = null;       // clicked again: start over
  else {
    S.ruler.from = null;
    if (!S.lines.some(l => (l.a === from && l.b === end) || (l.a === end && l.b === from))) { if (S.lines.length >= RULER_MAX) S.lines.shift(); S.lines.push({ a: from, b: end }); }
  }
  showLines();
}
function clearLines() { S.lines = []; if (S.ruler) S.ruler.from = null; showLines(); }
function checkLines() {      // an aircraft has gone
  const here = e => e.point || S.ac.get(e.id) === e, n = S.lines.length;
  S.lines = S.lines.filter(l => here(l.a) && here(l.b));
  const lost = S.ruler?.from && !here(S.ruler.from); if (lost) S.ruler.from = null;
  if (lost || n !== S.lines.length) showLines();
}
function showLines() {
  const box = $('#ruler'); box.hidden = !S.ruler && !S.lines.length; S.dirty = true;
  const hint = !S.ruler ? T('测距') : S.ruler.from ? T('从 {0} 到：点第二架飞机', esc(endName(S.ruler.from))) : T('测距：点第一架飞机，也可以点机场或地图');
  setHtml(box, `<span>${hint}</span>${S.lines.map((l, i) => `<span class="pick" style="--c:#ffd166"><button data-line="${i}">${esc(endName(l.a))} – ${esc(endName(l.b))}</button><button data-unline="${i}" aria-label="${T('移除 {0}', esc(`${endName(l.a)} – ${endName(l.b)}`))}">×</button></span>`).join('')}${S.lines.length ? `<button data-ruler="clear">${T('清除')}</button>` : ''}${S.ruler ? `<button data-ruler="done">${T('完成')}</button>` : ''}`);
}
$('#measure').onclick = () => setRuler(!S.ruler);
$('#ruler').addEventListener('click', e => {
  const d = e.target.closest('button')?.dataset; if (!d) return;
  if (d.unline) { S.lines.splice(+d.unline, 1); showLines(); }
  if (d.ruler === 'clear') clearLines();
  if (d.ruler === 'done') setRuler(false);
  if (d.line) {
    const { a, b } = S.lines[+d.line], lo = a.lo + ((b.lo - a.lo + 540) % 360) - 180; setFollow(false);
    map.fitBounds([[Math.min(a.lo, lo), Math.min(a.la, b.la)], [Math.max(a.lo, lo), Math.max(a.la, b.la)]], { padding: innerWidth > 760 ? { left: 310, right: 130, top: 150, bottom: 140 } : { left: 50, right: 90, top: 130, bottom: 130 }, maxZoom: 11, duration: 800 });
  }
});
// Real crews set their altitude on the local pressure; here everything is a pressure altitude
const goalOf = a => a.point || !(a.selalt > 0) ? null : S.live || (S.twin && !a.own) ? toPressure(String(Math.round(a.selalt)), a.lat, a.lon, prefs.transition) : a.selalt;
const flying = a => a.point ? a : { la: a.la, lo: a.lo, trk: a.trk, gs: a.ground ? 0 : a.gs, alt: a.alt, vs: a.ground ? 0 : a.vs, goal: goalOf(a) };
function measure(l) {
  const now = performance.now();
  if (!l.at || now - l.at > 250) {         // the search takes a moment, the line itself moves with every picture
    const a = flying(l.a), b = flying(l.b); l.at = now;
    l.cpa = a.gs > 30 || b.gs > 30 ? closest(a, b) : null;
    l.risk = !l.cpa || l.a.point || l.b.point || l.a.ground || l.b.ground ? 0 : l.cpa.nm < 5 && l.cpa.dalt < 950 ? 2 : l.cpa.nm < 10 && l.cpa.dalt < 1950 ? 1 : 0;
  }
  return l;
}
function readings(l) {
  const { a, b, cpa } = l, d = between(a, b), back = between(b, a).bearing, deg = v => String(Math.round(v) % 360 || 360).padStart(3, '0'), planes = !a.point && !b.point;
  const out = [`${d.nm < 100 ? d.nm.toFixed(1) : num(d.nm)} ${T('海里（单位）')}  ${deg(d.bearing)}° / ${deg(back)}°`];
  if (planes) {
    const dalt = Math.round((b.alt - a.alt) / 100) * 100;
    out.push(T('高度差 {0} ft · 夹角 {1}°', `${dalt > 0 ? '↑' : dalt < 0 ? '↓' : ''}${num(Math.abs(dalt))}`, Math.round(crossing(a, b))));
  }
  if (!cpa) return out;
  if (cpa.steady && cpa.t > 60 || cpa.steady && !cpa.closing) out.push(T('距离基本不变'));
  else if (!cpa.closing) out.push(T('正在远离'));
  else if (cpa.end) out.push(T('{0} 分钟内不会相遇', HORIZON / 60));
  else out.push(planes ? T('{0} 后最近：{1} 海里，高差 {2} ft', clock(cpa.t), cpa.nm.toFixed(1), num(Math.round(cpa.dalt / 100) * 100)) : T('{0} 后最近：{1} 海里', clock(cpa.t), cpa.nm.toFixed(1)));
  return out;
}
const RISK = () => light() ? ['#8a5a00', '#b84a00', '#c01818'] : ['#ffd166', '#ff9f43', '#ff5c5c'];
function drawRuler() {
  ctx.lineCap = 'round';
  const line = (a, b, ha, hb) => {
    const pts = greatCircle(a.la, a.lo, b.la, b.lo), n = Math.max(1, Math.ceil(12 / (pts.length - 1))), out = [];
    for (let i = 0; i < pts.length - 1; i++) for (let k = i ? 1 : 0; k <= n; k++) { const f = k / n, g = (i + f) / (pts.length - 1); out.push(xy(pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f, ha + (hb - ha) * g)); }
    return out;
  };
  for (const l of S.lines) {
    const { a, b } = l; if (a.la === undefined || b.la === undefined) continue;
    const { cpa } = measure(l), c = RISK()[l.risk], pts = line(a, b, heightOf(a), heightOf(b));
    path(pts); ctx.strokeStyle = 'rgba(10,14,20,.5)'; ctx.lineWidth = 4; ctx.stroke(); ctx.strokeStyle = c; ctx.lineWidth = 1.8; ctx.stroke();
    if (cpa?.closing && !cpa.end && !cpa.steady) {      // where both are when they are closest
      const ends = [[a, cpa.a], [b, cpa.b]].map(([from, to]) => [from, from.point ? null : line(from, to, heightOf(from), S.d3 ? to.alt : 0)]);
      ctx.setLineDash([2, 6]); ctx.lineWidth = 1.6;
      for (const [, p] of ends) if (p) { path(p); ctx.stroke(); const q = p.at(-1); if (!q.off) { ctx.setLineDash([]); ctx.beginPath(); ctx.arc(q.x, q.y, 4, 0, 7); ctx.fillStyle = c; ctx.fill(); ctx.setLineDash([2, 6]); } }
      ctx.setLineDash([]);
    }
    for (const e of [a, b]) if (e.point) dot(e, c);
    const seen = pts.filter(p => !p.off && p.x > 20 && p.x < W - 20 && p.y > 120 && p.y < H - 80), m = seen[seen.length >> 1]; l.box = null;
    if (!m) continue;
    const lines = readings(l), w = Math.max(...lines.map(t => textWidth(t, false))) + 14, h = lines.length * 15 + 5;
    const x = clamp(m.x - w / 2, 6, Math.max(6, W - w - 6)), y = m.y - h / 2;
    l.box = { x, y, w, h, lines, c }; placed.push([x, y, w, h]);
  }
  const f = S.ruler?.from;
  if (f?.la !== undefined) {
    const p = xy(f.la, f.lo, heightOf(f)), to = S.hover || S.ruler.mouse, c = RISK()[0];
    if (f.point) dot(f, c); else if (!p.off) { ctx.beginPath(); ctx.arc(p.x, p.y, 16, 0, 7); ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.stroke(); }
    if (to && !p.off) { ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(to.x, to.y); ctx.strokeStyle = c; ctx.lineWidth = 1.5; ctx.setLineDash([6, 5]); ctx.stroke(); ctx.setLineDash([]); }
  }
}
function dot(e, c) {
  const q = xy(e.la, e.lo, heightOf(e)); if (q.off) return;
  ctx.beginPath(); ctx.arc(q.x, q.y, 4.5, 0, 7); ctx.fillStyle = c; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#14181f'; ctx.stroke();
}
function drawReadings() {
  ctx.textBaseline = 'top'; ctx.textAlign = 'left';
  for (const { box: b } of S.lines) if (b) {
    ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, 4); ctx.fillStyle = light() ? 'rgba(255,255,255,.93)' : 'rgba(17,21,28,.92)'; ctx.fill(); ctx.strokeStyle = b.c; ctx.lineWidth = 1.5; ctx.stroke();
    b.lines.forEach((t, i) => { ctx.font = `${i ? '' : '600 '}11px ${FONT}`; ctx.fillStyle = i === b.lines.length - 1 && i ? b.c : light() ? '#14181f' : '#f1f4f8'; ctx.fillText(t, b.x + 7, b.y + 4 + i * 15); });
  }
}

// Full track of a pinned aircraft, all in its own colour
function drawPick(p) {
  const a = S.ac.get(p.id); if (!a || a.la === undefined) return;
  const pts = p.trail.map(t => xy(t[0], t[1], t[2])); pts.push(xy(a.la, a.lo, height(a)));
  drawCurtain(a, p, p.color);
  ctx.lineCap = ctx.lineJoin = 'round';
  path(pts); ctx.strokeStyle = 'rgba(10,14,20,.55)'; ctx.lineWidth = 5.5; ctx.stroke(); ctx.strokeStyle = p.color; ctx.lineWidth = 2.8; ctx.stroke();
}
const xy = (lat, lon, alt) => { const p = project(lat, lon, alt); return { x: p.x, y: p.y, off: p.off }; };

function drawConflicts(zoom) {
  if (!S.snap || S.live) return;
  for (const [i, j, t, , los] of S.snap.conflicts) {
    const a = S.ac.get(i), b = S.ac.get(j);
    if (!a?.vis || !b?.vis) continue;
    const p = xy(a.la, a.lo, height(a)), q = xy(b.la, b.lo, height(b)); if (p.off || q.off) continue;
    ctx.strokeStyle = los ? '#ff5c5c' : '#ff9f43'; ctx.lineWidth = los ? 2.5 : 1.5;
    ctx.setLineDash(los ? [] : [5, 5]);
    ctx.globalAlpha = los || t < 60 || i === S.sel || j === S.sel ? 1 : t < 150 ? 0.6 : 0.28;  // distant warnings fade
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); ctx.setLineDash([]);
    const r = clamp(12 + (zoom - 5) * 3, 10, 26);
    for (const c of [p, q]) { ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, 7); ctx.stroke(); }
    ctx.globalAlpha = 1;
  }
}

function drawNav(zoom) {
  const b = viewBox(), s = b.getSouth(), n = b.getNorth(), w = b.getWest(), e = b.getEast();
  const within = (la, lo) => la >= s && la <= n && near(lo) >= w && near(lo) <= e;
  const ink = light() ? '#1d4e89' : '#8ec5ff', halo = light() ? '#ffffffd0' : '#0d1218d0';
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  const used = S.sel && S.flight ? [S.flight.orig, S.flight.dest] : [];
  if (prefs.airports || S.airport) {
    const level = zoom >= 9.5 ? 3 : zoom >= 7.5 ? 2 : zoom >= 4.8 ? 1 : 0;
    ctx.font = `600 11px ${FONT}`;
    for (const p of S.airports) {
      const sel = p[0] === S.airport || used.includes(p[0]);
      if (!sel && (!prefs.airports || p[4] > level) || !within(p[2], p[3])) continue;
      const q = xy(p[2], p[3], p[7]), r = sel ? 6 : p[4] === 1 ? 4.5 : 3.5;
      ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, 7);
      ctx.fillStyle = sel ? '#ffc31f' : halo; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = sel ? '#14181f' : ink; ctx.stroke();
      airportHits.push([q.x, q.y, p]);
      if ((sel || zoom >= 5.5) && free(q.x + 7, q.y - 7, 34, 14)) {
        placed.push([q.x + 7, q.y - 7, 34, 14]);
        text(p[0], q.x + 9, q.y, sel ? '#ffc31f' : ink, sel ? '#10151c' : halo);
      }
    }
  }
  if ((prefs.waypoints || S.edit) && zoom >= 7) {
    ctx.font = `10px ${FONT}`;
    const c = light() ? '#55617a' : '#9fb0c4';
    for (const [name, kind, la, lo] of S.waypoints) {
      if (zoom < 9 && kind === 'FIX' || !within(la, lo)) continue;
      const q = xy(la, lo);
      ctx.beginPath(); ctx.moveTo(q.x, q.y - 4); ctx.lineTo(q.x + 4, q.y + 3); ctx.lineTo(q.x - 4, q.y + 3); ctx.closePath();
      ctx.strokeStyle = c; ctx.lineWidth = 1.2; ctx.stroke();
      if (kind !== 'FIX') { ctx.fillStyle = c; ctx.fill(); }
      const width = name.length * 6.5 + 4;
      if (free(q.x + 5, q.y - 6, width, 12)) { placed.push([q.x + 5, q.y - 6, width, 12]); text(name, q.x + 7, q.y, c, halo); }
    }
  }
}

function drawShapes() {
  for (const sh of S.snap?.shapes || []) {
    const c = sh.coords; let pts = [];
    if (sh.kind === 'BOX') pts = [[c[0], c[1]], [c[0], c[3]], [c[2], c[3]], [c[2], c[1]]];
    else if (sh.kind === 'CIRCLE') for (let i = 0; i < 72; i++) {
      const t = i * Math.PI / 36, r = c[2] / 60;
      pts.push([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t) / Math.cos(c[0] * Math.PI / 180)]);
    } else for (let i = 0; i + 1 < c.length; i += 2) pts.push([c[i], c[i + 1]]);
    if (!pts.length) continue;
    const scr = pts.map(p => xy(p[0], p[1]));
    path(scr);
    if (sh.kind !== 'LINE') { ctx.closePath(); ctx.fillStyle = 'rgba(120,170,230,.05)'; ctx.fill(); }
    ctx.strokeStyle = light() ? '#4a76a8' : '#6f9ccc'; ctx.lineWidth = 1.2; ctx.setLineDash([8, 5]); ctx.stroke(); ctx.setLineDash([]);
    ctx.font = `11px ${FONT}`; ctx.textBaseline = 'bottom'; ctx.textAlign = 'left';
    text(sh.name, scr[0].x + 4, scr[0].y - 3, light() ? '#2f5d90' : '#9cc3ee', light() ? '#fffc' : '#0d1218d0');
  }
}

let lastShown = -1;
function frame(now) {
  const moving = S.live || S.snap?.state === OP || now - S.lastSnap < 600;
  if (S.follow) {
    const a = S.ac.get(S.sel);
    if (a?.la !== undefined) {
      const p = project(a.la, a.lo);
      if (innerWidth <= 760) p.y += detail.offsetHeight / 2;   // stay above the bottom sheet
      map.setCenter(map.unproject(p));
    }
  }
  // In 3D a moving map calls draw() itself, right after it was painted
  if ((moving || S.dirty || map.isMoving()) && !(S.d3 && map.isMoving())) { S.dirty = false; draw(now); }
  if (shown !== lastShown) { lastShown = shown; $('#nvisible').textContent = shown; }
  requestAnimationFrame(frame);
}
map.on('move', () => { S.dirty = true; });
map.on('render', () => { if (S.d3) draw(performance.now()); });

// ----------------------------------------------------------------- live data
function onSnap(d) {
  const now = performance.now();
  if (S.lastSnap) S.interval = clamp(S.interval * 0.8 + (now - S.lastSnap) * 0.2, 100, 1200);
  S.lastSnap = now; S.snap = d;
  if (S.live) { if (d.epoch !== S.epoch) { S.epoch = d.epoch; S.simAc.clear(); S.framed = false; } S.simAc.clear(); S.trailEpoch = null; return; }
  if (d.epoch !== S.epoch) {        // another scenario was loaded
    S.epoch = d.epoch; S.ac.clear(); clearPicks(); clearLines(); S.framed = !!d.twin && S.keepView; S.keepView = false; select(null);
  }
  const own = new Map(d.twin?.own), q = JSON.stringify(d.twin?.qnh || []);
  if (q !== S.qnhKey) { S.qnhKey = q; setPressure(d.twin?.qnh || []); }
  if (!!d.twin !== S.twin) { S.twin = !!d.twin; showMode(); renderPanel(true); }
  S.conf = new Map();
  for (const [a, b, t, dist, los] of d.conflicts) {
    for (const [me, other] of [[a, b], [b, a]])
      if (!S.conf.has(me)) S.conf.set(me, { other, t, dist, los });
  }
  const alive = new Set(d.id);
  for (const id of S.ac.keys()) if (!alive.has(id)) S.ac.delete(id);
  d.id.forEach((id, i) => {
    let a = S.ac.get(id);
    const lat = d.lat[i], lon = d.lon[i];
    if (!a) { a = { id, la: lat, lo: lon, dir: d.trk[i], trail: [] }; S.ac.set(id, a); }
    else if (Math.abs(a.la - lat) > 2) { a.la = lat; a.lo = lon; }
    // Glide from where the aircraft is drawn now to its newest position
    a.la0 = a.la; a.lo0 = a.lo + 360 * Math.round((lon - a.lo) / 360); a.dir0 = ((a.dir % 360) + 360) % 360;
    a.t0 = now; a.dur = S.interval * 1.15;
    const dt = d.simt - (a.simt ?? d.simt); if (dt > 0) bankOf(a, ((d.trk[i] - a.trk + 540) % 360 - 180) / dt);
    a.simt = d.simt;
    a.lat = a.tla = lat; a.lon = a.tlo = lon; a.alt = d.alt[i]; a.gs = d.gs[i]; a.trk = d.trk[i]; a.vs = d.vs[i];
    a.type = d.type[i]; a.orig = d.orig[i]; a.dest = d.dest[i];
    a.ias = d.ias?.[i]; a.mach = d.mach?.[i]; a.squawk = d.squawk?.[i]; a.selalt = d.selalt?.[i];
    if (a.own && !own.has(id)) { a.trail = []; a.la0 = a.la = lat; a.lo0 = a.lo = lon; const p = S.picks.get(id); if (p) loadPick(p); }   // back to its real position
    a.own = own.has(id); a.real = own.get(id) || null;
    extendTrail(a, d.simt);
  });
  if (S.trailEpoch !== d.epoch) { S.trailEpoch = d.epoch; loadTrails(); }
  if (S.sel && !S.ac.has(S.sel)) { toast(T('{0} 已离开仿真', S.sel)); select(null); }
  growPicks(); checkLines();
  if (!S.framed && d.twin) { S.framed = true; frameArea(d.twin); }
  if (!S.framed && d.id.length) { S.framed = true; frameTraffic(); }
  S.dirty = true;
  if (d.wind.on !== S.windOn || d.wind.ready !== S.windReady) { S.windOn = d.wind.on; S.windReady = d.wind.ready; if (S.panel === 'layers') renderPanel(true); }
  loadWind();
  const key = JSON.stringify(d.shapes); if (key !== S.shapeKey) { S.shapeKey = key; showAreas(); }
  renderBar();
}

function frameArea(t) {
  const dy = t.r / 60, dx = dy / Math.cos(t.lat * Math.PI / 180);
  map.fitBounds([[t.lon - dx, t.lat - dy], [t.lon + dx, t.lat + dy]], { padding: { top: 70, bottom: 90, left: 20, right: 60 }, duration: 0 });
}

// Opening view: where the scenario pans to, otherwise the bulk of the traffic
function frameTraffic(all = false) {
  if (!all && !S.live && S.view && S.view.epoch === S.epoch) return map.jumpTo({ center: [S.view.lon, S.view.lat], zoom: 6.8 });
  const list = [...S.ac.values()].filter(matches);
  if (!list.length) return;
  const cut = all ? 0 : 0.08;
  const span = k => { const v = list.map(a => a[k]).sort((x, y) => x - y), i = Math.floor(v.length * cut); return [v[i], v[v.length - 1 - i]]; };
  const [s, n] = span('lat'), [w, e] = span('lon');
  map.fitBounds([[w, s], [e, n]], { padding: { top: 100, bottom: 120, left: 60, right: 90 }, maxZoom: 9, duration: all ? 800 : 0 });
}

function connect() {
  const es = new EventSource('/api/stream');
  es.addEventListener('hello', e => {
    const d = JSON.parse(e.data);
    S.trailEpoch = null;                      // (re)connected: fill gaps in the trails
    S.log = d.log.map(l => ({ ...l })); S.view = d.view; S.speeds = d.speeds;
    $('#speeds').innerHTML = d.speeds.map(s => `<button data-speed="${s}">${s}×</button>`).join('');
    renderPanel(true);
  });
  es.addEventListener('snap', e => onSnap(JSON.parse(e.data)));
  es.addEventListener('view', e => {
    S.view = JSON.parse(e.data);
    if (S.view.epoch === S.epoch && S.framed && !S.live) { S.follow = false; map.flyTo({ center: [S.view.lon, S.view.lat], duration: 900 }); }
  });
  es.addEventListener('echo', e => {
    const l = JSON.parse(e.data);
    S.log.push(l); if (S.log.length > 200) S.log.shift();
    if (S.panel === 'console') renderPanel(true);
    else if (l.error && !S.live) toast(T(shortPath(l.text)), true);
  });
  es.onerror = () => { $('#date').textContent = T('连接已断开，正在重连'); };
}
const shortPath = s => s.replace(/\/[^'"\n]*\/scenario\//g, 'scenario/');

async function post(url, body) {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error((await res.json()).error);
    return true;
  } catch (err) { toast(T('操作失败：{0}', reason(err.message)), true); return false; }
}
async function routeFlight(id, how) {
  try {
    const res = await fetch('/api/route', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...how }) });
    const d = await res.json();
    if (!res.ok) throw new Error(d.error);
    if (!d.ok) return toast(T('没有找到适合 {0} 的航路：需要先设置目的地，且距离不能太近', id), true);
    if (S.sel !== id) select(id); else loadFlight();
    toast(T({ direct: '{0} 改为直飞目的地', resume: '{0} 恢复按航路飞行' }[how.mode] || '{0} 已加入航路', id));
  } catch (e) { toast(T('操作失败：{0}', reason(e.message)), true); }
}
const control = (action, value) => post('/api/control', { action, value });
const command = cmd => { S.log.push({ text: `> ${cmd}`, input: true }); return post('/api/command', { cmd }); };

// ------------------------------------------------------------------- top bar
function renderBar() {
  const d = S.snap;
  $('#ntotal').textContent = S.ac.size;
  const [date, time] = d.utc.split(' ');
  $('#clock').textContent = time;
  if (d.twin) {
    const t = d.twin, err = t.error && d.id.length < 1 ? T(t.error) : t.error ? T('数据中断，正在重试') : '';
    setHtml($('#twin-info'), err ? `<span class="bad">${esc(err)}</span>` : t.source ? `${T('跟随真实数据')} <a href="${esc(t.link)}" target="_blank" rel="noopener">${esc(t.source)}</a><small>${t.own.length ? T('已自定义 {0} 架', t.own.length) : d.id.length ? T('尚未自定义任何飞机') : T('此范围内没有收到飞机')}${t.gone ? T('，移除 {0} 架', t.gone) : ''}</small>` : T('正在获取真实飞机…'));
  }
  const behind = d.state === OP && !d.ff && d.rate > 0 && d.rate < d.speed * 0.8;
  $('#date').textContent = d.state === OP ? (behind ? T('实际 {0}×', d.rate) : `${date} UTC`) : d.state === HOLD ? T('已暂停') : T('等待航班');
  const paused = d.state !== OP;
  $('#play').classList.toggle('paused', paused);
  $('#play').setAttribute('aria-label', paused ? T('继续') : T('暂停'));
  for (const b of document.querySelectorAll('[data-speed]')) b.classList.toggle('on', !d.ff && +b.dataset.speed === d.speed);
  $('#scenario').textContent = d.scen || T('选择场景');
  const pill = $('#conflict-pill'), los = d.conflicts.filter(c => c[4]).length;
  pill.hidden = !d.nconf;
  setHtml(pill, los ? `${los}<span class="wide">${T(' 起间隔丢失', los)}</span>` : `${d.nconf}<span class="wide">${T(' 起冲突预警', d.nconf)}</span>`);
  document.querySelector('.tools [data-panel=filters]').style.color = filtering() && S.panel !== 'filters' ? 'var(--accent)' : '';
}
$('#play').onclick = () => control(S.snap?.state === OP ? 'pause' : 'play');
$('#speeds').onclick = e => e.target.dataset.speed && control('speed', +e.target.dataset.speed);
$('#zoom-in').onclick = () => map.zoomIn();
$('#zoom-out').onclick = () => map.zoomOut();
$('#fit').onclick = () => { setFollow(false); frameTraffic(true); };

let toastTimer;
function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg; t.classList.toggle('err', err); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, err ? 6000 : 3000);
}

// -------------------------------------------------------------------- search
const airportName = code => { const p = S.byCode.get(code); return p ? titleCase(p[1]) : ''; };
function remaining(nm, min) {
  const m = Math.round(min || 0);
  return T('剩余 {0} 海里', num(nm)) + (!m ? '' : m >= 60 ? T(' · 约 {0} 小时 {1} 分', Math.floor(m / 60), m % 60) : T(' · 约 {0} 分', m));
}
const carrier = id => airline(id) || S.airlines[id.slice(0, 3)] || null;
const flightSub = a => [carrier(a.id) || (S.live && a.id !== a.reg && a.reg), typeInfo(a.type, a.cat).name || a.type, a.dest && `→ ${a.dest}`].filter(Boolean).join(' · ');
let searchSeq = 0;
async function search() {
  const box = $('#results'), raw = $('#search').value.trim(), q = raw.toUpperCase(), seq = ++searchSeq;
  if (!q) { box.hidden = true; return; }
  const rank = s => s === q ? 0 : s.startsWith(q) ? 1 : 2;
  const flights = [...S.ac.values()].filter(a => a.id.includes(q) || a.type.startsWith(q) || carrier(a.id)?.toUpperCase().includes(q))
    .sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id)).slice(0, 8);
  const airports = S.airports.filter(p => p[0].startsWith(q) || (q.length > 2 && p[1].toUpperCase().includes(q)))
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[4] - b[4]).slice(0, 6);
  const airways = /\d/.test(q) && S.net ? [...S.net.byName.keys()].filter(n => n.startsWith(q)).sort((a, b) => a.length - b.length || a.localeCompare(b)).slice(0, 5) : [];
  const show = wps => {
    box.innerHTML = flights.map(a => `<button class="row" data-flight="${esc(a.id)}"><span>${esc(a.id)}<small>${esc(flightSub(a))}</small></span><small>${T('航班（单个）')}</small></button>`).join('')
      + airports.map(p => `<button class="row" data-airport="${esc(p[0])}"><span>${esc(titleCase(p[1]))}<small>${esc(p[0])}</small></span><small>${T('机场（单个）')}</small></button>`).join('')
      + airways.map(n => `<button class="row" data-airway="${esc(n)}"><span>${esc(n)}</span><small>${T('航路（单条）')}</small></button>`).join('')
      + wps.map(w => `<button class="row" data-goto="${w[2]},${w[3]}"><span>${esc(w[0])}<small>${w[2].toFixed(2)}, ${w[3].toFixed(2)}</small></span><small>${esc(w[1])}</small></button>`).join('')
      || `<div class="empty">${T('没有找到“{0}”', esc(raw))}</div>`;
    box.hidden = false;
  };
  show([]);
  if (/^[A-Z0-9]{2,5}$/.test(q)) {
    const wps = await fetch(`/api/waypoint?name=${q}`).then(r => r.json()).catch(() => []);
    if (seq === searchSeq && wps.length) show(wps);
  }
}
$('#search').oninput = search;
$('#search').onfocus = search;
$('#search').onkeydown = e => {
  if (e.key === 'Enter') $('#results .row')?.click();
  if (e.key === 'Escape') { $('#results').hidden = true; e.target.blur(); }
  if (e.key === 'ArrowDown') { e.preventDefault(); $('#results .row')?.focus(); }
};
addEventListener('click', e => { if (!e.target.closest('.search')) $('#results').hidden = true; });

// One handler for every "go to this thing" element in the page
addEventListener('click', e => {
  const el = e.target.closest('[data-flight],[data-airport],[data-goto],[data-airway]');
  if (!el) return;
  $('#results').hidden = true;
  if (el.dataset.flight && (e.shiftKey || e.metaKey)) addPick(el.dataset.flight);
  else if (el.dataset.flight) select(el.dataset.flight, true);
  else if (el.dataset.airway) { selectAirway(el.dataset.airway); fitAirway(); }
  else if (el.dataset.airport) selectAirport(el.dataset.airport, true);
  else { const [la, lo] = el.dataset.goto.split(',').map(Number); setFollow(false); map.flyTo({ center: [lo, la], zoom: 9, duration: 900 }); }
});

// -------------------------------------------------------------------- panels
const TITLES = { tag: T('标牌与高度'), space: T('空域与 3D'), layers: T('地图与图层'), filters: T('筛选航班'), flights: T('航班'), conflicts: T('冲突告警'), console: T('BlueSky 命令'), scenarios: T('加载场景') };
const check = (key, label) => `<label class="check"><input type="checkbox" data-pref="${key}" ${prefs[key] ? 'checked' : ''}>${label}</label>`;
let sortKey = 'id';

const VIEWS = {
  tag: () => {
    const same = p => JSON.stringify(Object.entries(p).sort()) === JSON.stringify(Object.entries(prefs.tag).filter(v => v[1]).sort());
    const c = map.getCenter(), auto = transition(c.lat, c.wrap().lng);
    return `<div class="pad">
      <div class="tag-sample">${sample(prefs.tag).map((l, i) => i ? `<span>${esc(l)}</span>` : `<b>${esc(l)}</b>`).join('')}</div>
      <div class="seg">${Object.entries(PRESETS).map(([k, [name, p]]) => `<button data-preset="${k}" class="${same(p) ? 'on' : ''}">${name}</button>`).join('')}</div>
      <div class="field"><small>${T('每项内容放在第几行；航班号总在第 1 行')}</small><div class="tag-fields">${Object.entries(FIELDS).map(([k, [name, eg]]) => `<label><span>${name}<small>${esc(eg)}</small></span><select data-tag="${k}" aria-label="${name}">${[0, 1, 2, 3, 4].map(n => `<option value="${n}" ${(prefs.tag[k] || 0) === n ? 'selected' : ''}>${n ? T('第 {0} 行', n) : T('隐藏')}</option>`).join('')}</select></label>`).join('')}</div>
        <small>${T('地图放大后显示完整标牌，缩小时只显示航班号。没有数据的项目会自动省略；模拟生成的飞机没有 ASSR 编码。')}</small></div>
      <label class="field"><small>${T('过渡高度：以上显示 FL350，以下显示 A090')}</small><select data-transition>${TRANSITIONS.map(v => `<option value="${v}" ${+prefs.transition === v ? 'selected' : ''}>${v ? `${num(v)} ft` : T('按地区自动（此处 {0} ft）', num(auto))}</option>`).join('')}</select>
        <small>${T('FL 按标准气压 1013 hPa；A 用附近低空飞机设定的 QNH 修正。各地的自动值是常用值，个别机场不同。')}</small></label></div>`;
  },
  space: () => spacePanel(),
  layers: () => `<div class="pad">
    <div class="field"><small>${T('底图')}</small><div class="basemaps">${Object.entries(BASES).map(([k, v]) => `<button data-base="${k}" aria-pressed="${prefs.base === k}">${v}</button>`).join('')}</div></div>
    <div class="field"><small>${T('飞机颜色')}</small><div class="basemaps"><button data-color="alt" aria-pressed="${prefs.color === 'alt'}">${T('按高度')}</button><button data-color="plain" aria-pressed="${prefs.color !== 'alt'}">${T('统一黄色')}</button></div></div>
    <div><div class="legend" style="background:${ALT_GRADIENT}"></div><div class="legend-text"><span>${T('地面')}</span><span>FL215</span><span>FL430</span></div></div>
    <div class="field"><small>${T(S.live ? '实时航迹' : '实时航迹（仿真时间）')}</small><div class="seg">${Object.entries(TRAILS).map(([k, v]) => `<button data-trail="${k}" class="${+prefs.trail === +k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
    ${S.live ? '' : windField()}
    <div class="basemaps"><span class="mid">${check('labels', T('航班标签'))}</span><button data-panel-go="tag">${T('自定义标牌…')}</button></div>${check('airports', T('机场'))}${check('waypoints', T('航路点（放大后显示）'))}${check('airways', T('航路'))}
    <div class="seg">${Object.entries(AW_LEVELS).map(([k, v]) => `<button data-aw="${k}" class="${prefs.awLevel === k ? 'on' : ''}">${v}</button>`).join('')}</div>${check('vectors', T('1 分钟预测线'))}${S.live ? '' : check('shapes', T('场景区域'))}
    <div class="field"><small>${T('导入航路文件')}</small><button data-act="pick-file">${T('选择文件…')}</button>
      <small>${T('支持 GeoJSON、CSV（列：airway, seq, fix, lat, lon）和 X-Plane awy.dat（640 格式），也可以直接拖到地图上。')}</small></div>
    ${Object.entries(S.imports).map(([n, legs]) => `<div class="imported"><span>${esc(T(n))}<small>${T('{0} 个航段', num(legs.length))}</small></span><button data-unimport="${esc(n)}">${T('移除')}</button></div>`).join('')}
  <div class="note">BlueSky Radar ${$('#version').textContent}</div></div>`,
  filters: () => {
    const types = [...new Set([...S.ac.values()].map(a => a.type).filter(Boolean))].sort();
    const phases = { '': T('全部阶段'), climb: T('爬升中'), level: T('平飞'), descend: T('下降中'), ...(S.live ? {} : { conflict: T('有冲突') }), ...(S.twin && !S.live ? { own: T('自定义飞行') } : {}) };
    return `<div class="pad">
      <div class="field"><small>${T('高度（飞行高度层，百英尺）')}</small><div class="range"><input type="number" data-f="altMin" value="${filter.altMin}" min="0" max="600" step="10" aria-label="${T('最低高度')}"><span>${T('至')}</span><input type="number" data-f="altMax" value="${filter.altMax}" min="0" max="600" step="10" aria-label="${T('最高高度')}"></div></div>
      <div class="field"><small>${T('地速（节）')}</small><div class="range"><input type="number" data-f="gsMin" value="${filter.gsMin}" min="0" max="700" step="10" aria-label="${T('最低地速')}"><span>${T('至')}</span><input type="number" data-f="gsMax" value="${filter.gsMax}" min="0" max="700" step="10" aria-label="${T('最高地速')}"></div></div>
      <label class="field"><small>${T('航班号开头')}</small><input data-f="text" value="${esc(filter.text)}" placeholder="${T('例如 KL')}"></label>
      <label class="field"><small>${T('起飞或到达机场')}</small><input data-f="airport" value="${esc(filter.airport)}" placeholder="${T('例如 EHAM')}"></label>
      <label class="field"><small>${T('机型')}</small><select data-f="type"><option value="">${T('全部机型')}</option>${types.map(t => `<option value="${esc(t)}" ${t === filter.type ? 'selected' : ''}>${esc(t)} ${typeInfo(t).name || ''}</option>`).join('')}</select></label>
      <label class="field"><small>${T('飞行阶段')}</small><select data-f="phase">${Object.entries(phases).map(([k, v]) => `<option value="${k}" ${k === filter.phase ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <button data-act="clear-filter">${T('清除筛选')}</button></div>`;
  },
  flights: () => {
    const list = [...S.ac.values()].filter(matches).sort((a, b) => sortKey === 'id' ? a.id.localeCompare(b.id) : b[sortKey] - a[sortKey]);
    const sorts = { id: T('航班号'), alt: T('高度'), gs: T('地速') };
    const simOnly = S.live ? '' : `<label class="check"><input type="checkbox" data-autoroute ${S.snap?.autoroute ? 'checked' : ''}><span>${T('有目的地的航班自动沿航路飞行')}<small style="display:block">${T('目前 {0} 架在航路上', S.snap?.onairway || 0)}</small></span></label><div class="field"><small>${T('在当前地图范围内按真实航线生成航班')}</small><div class="basemaps"><button data-populate="50">${T('生成 {0} 架', 50)}</button><button data-populate="200">${T('生成 {0} 架', 200)}</button></div></div>`;
    const mine = S.twin && !S.live && (S.snap.twin.own.length || S.snap.twin.gone)
      ? `<div class="field"><small>${T('已自定义 {0} 架', S.snap.twin.own.length)}${S.snap.twin.gone ? T('，移除 {0} 架', S.snap.twin.gone) : ''}</small>${S.snap.twin.own.length ? `<div class="chips">${S.snap.twin.own.map(([id]) => `<button data-flight="${esc(id)}">${esc(id)}</button>`).join('')}</div>` : ''}<button data-real-all>${T('全部恢复实时数据')}</button></div>` : '';
    return `<div class="pad">${mine}${simOnly}<div class="seg">${Object.entries(sorts).map(([k, v]) => `<button data-sort="${k}" class="${k === sortKey ? 'on' : ''}">${v}</button>`).join('')}</div><small>${T('按住 Shift 或 ⌘ 点击飞机，可同时显示多条航迹；按住 Shift 拖动可框选。')}</small></div>`
      + (list.slice(0, 200).map(a => `<button class="row ${a.id === S.sel ? 'sel' : ''}" ${S.picks.has(a.id) ? `style="box-shadow:inset 4px 0 ${S.picks.get(a.id).color}"` : ''} data-flight="${esc(a.id)}"><span>${esc(a.id)}<small>${esc(flightSub(a))}</small></span><span class="num">${a.ground ? T('地面') : at(a.alt, a)}<small>${Math.round(a.gs)} kt</small></span></button>`).join('')
        || `<div class="empty">${T('没有符合条件的航班')}</div>`)
      + (list.length > 200 ? `<div class="empty">${T('共 {0} 架，显示前 200 架', list.length)}</div>` : '');
  },
  conflicts: () => {
    const d = S.snap;
    return `<div class="pad"><label class="check"><input type="checkbox" data-cd ${d?.cd ? 'checked' : ''}>${T('冲突检测（5 海里 / 1,000 英尺）')}</label></div>`
      + (d?.conflicts.map(([a, b, t, dist, los]) => `<button class="row" data-pair="${esc(a)},${esc(b)}"><span>${esc(a)} – ${esc(b)}<small>${T('最近距离 {0} 海里', dist)}</small></span><span class="num ${los ? 'los' : ''}">${los ? T('间隔丢失') : `${Math.floor(Math.max(0, t) / 60)}:${String(Math.max(0, t) % 60).padStart(2, '0')}<small>${T('后最接近')}</small>`}</span></button>`).join('')
        || `<div class="empty">${d?.cd ? T('目前没有冲突') : T('冲突检测已关闭')}</div>`);
  },
  console: () => `<div class="log">${S.log.map(l => `<div class="${l.error ? 'err' : l.input ? 'in' : ''}">${esc(T(shortPath(l.text)))}</div>`).join('') || `<span class="muted">${T('例如：CRE KL123 B738 52 4 90 FL200 280')}</span>`}</div>`,
  scenarios: () => `<div class="pad"><input data-scn-filter placeholder="${T('筛选场景')}" value="${esc(scnFilter)}"></div><div id="scn-list">${scenarioRows()}</div>`,
};
let scnFilter = '';
function windField() {
  const w = S.snap?.wind || {};
  const note = w.error ? `<span class="bad">${esc(T(w.error))}</span>` : !w.on ? T('关闭时按无风计算') : !w.ready ? T('正在获取…')
    : `${T('预报：')}<a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>${w.reports ? T('，并用 {0} 架飞机的实测风修正', num(w.reports)) : ''}`;
  return `<label class="check"><input type="checkbox" data-wind ${w.on ? 'checked' : ''}><span>${T('真实风影响飞行')}<small style="display:block">${note}</small></span></label>`
    + (w.on ? `<div class="field"><small>${T('在地图上显示风（飞行高度层）')}</small><div class="seg wrap">${Object.entries(WIND_FL).map(([k, v]) => `<button data-windfl="${k}" class="${+prefs.windFl === +k ? 'on' : ''}">${v.replace('FL', '')}</button>`).join('')}</div></div>` : '');
}
const scenarioRows = () => S.scenarios.filter(s => s.toLowerCase().includes(scnFilter.toLowerCase()))
  .map(s => { const i = s.lastIndexOf('/'); return `<button class="row" data-scenario="${esc(s)}"><span>${esc(s.slice(i + 1).replace(/\.scn$/i, ''))}${i > 0 ? `<small>${esc(s.slice(0, i))}</small>` : ''}</span></button>`; }).join('')
  || `<div class="empty">${T('没有匹配的场景')}</div>`;

const panel = $('#panel');
let pointerDown = false, bodyHtml = '';
addEventListener('pointerdown', () => { pointerDown = true; });
addEventListener('pointerup', () => setTimeout(() => { pointerDown = false; }, 50));
addEventListener('pointercancel', () => { pointerDown = false; });

function openPanel(name) {
  S.panel = S.panel === name ? null : name;
  for (const b of document.querySelectorAll('.tools [data-panel]')) b.classList.toggle('on', b.dataset.panel === S.panel);
  panel.hidden = !S.panel;
  if (!S.panel) return;
  panel.innerHTML = `<header><h2>${TITLES[name]}</h2><button class="x" data-act="close-panel" aria-label="${T('关闭')}">×</button></header><div class="body"></div>`
    + (name === 'console' ? `<form id="cmd-form"><input id="cmd" placeholder="${T('输入命令')}" autocomplete="off" spellcheck="false" aria-label="${T('命令')}"><button>${T('执行')}</button></form>` : '');
  bodyHtml = '';
  renderPanel(true);
  if (name === 'console') $('#cmd').focus();
}
function renderPanel(force = false) {
  if (!S.panel || (!force && pointerDown)) return;
  const html = VIEWS[S.panel]();
  if (html === bodyHtml) return;          // keeps scroll position and focus
  bodyHtml = html;
  panel.querySelector('.body').innerHTML = html;
  const log = panel.querySelector('.log');
  if (log) log.scrollTop = log.scrollHeight;
}
for (const b of document.querySelectorAll('[data-panel]')) b.addEventListener('click', () => openPanel(b.dataset.panel));

panel.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  spaceClick(d);
  if (d.base) { setBase(d.base); renderPanel(true); }
  if (d.panelGo) return openPanel(d.panelGo);
  if (d.preset) { prefs.tag = { ...PRESETS[d.preset][1] }; prefs.labels = true; savePrefs(); S.dirty = true; renderPanel(true); }
  if (d.color) { prefs.color = d.color; savePrefs(); S.dirty = true; renderPanel(true); }
  if (d.populate) populate(+d.populate);
  if ('realAll' in d) control('real').then(ok => { if (ok) { toast(T('全部飞机已恢复实时数据')); setTimeout(() => renderPanel(true), 500); } });
  if (d.windfl) { prefs.windFl = +d.windfl; savePrefs(); S.dirty = true; loadWind(); renderPanel(true); }
  if (d.trail) { prefs.trail = +d.trail; savePrefs(); S.dirty = true; renderPanel(true); }
  if (d.aw) { prefs.awLevel = d.aw; prefs.airways = true; savePrefs(); styleAirways(); renderPanel(true); }
  if (d.act === 'pick-file') {
    const i = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: '.geojson,.json,.csv,.txt,.dat' });
    i.onchange = () => importFiles(i.files); i.click();
  }
  if (d.unimport) post('/api/import/remove', { name: d.unimport }).then(async ok => {
    if (!ok) return;
    if (S.airway) select(null);
    await loadAirways(); renderPanel(true);
  });
  if (d.sort) { sortKey = d.sort; renderPanel(true); }
  if (d.scenario) { openPanel('scenarios'); toast(T('正在加载 {0}', d.scenario)); control('load', d.scenario); }
  if (d.act === 'clear-filter') { filter = { ...NO_FILTER }; S.dirty = true; renderPanel(true); }
  if (d.act === 'close-panel') openPanel(S.panel);
  if (d.pair) {
    const [a, c] = d.pair.split(',').map(i => S.ac.get(i));
    if (!a || !c) return;
    select(a.id);
    map.fitBounds([[Math.min(a.lon, c.lon), Math.min(a.lat, c.lat)], [Math.max(a.lon, c.lon), Math.max(a.lat, c.lat)]], { padding: 220, maxZoom: 10, duration: 800 });
  }
});
panel.addEventListener('input', e => {
  const t = e.target, d = t.dataset;
  spaceInput(t);
  if (d.pref) { prefs[d.pref] = t.checked; savePrefs(); S.dirty = true; loadWaypoints(); styleAirways(); }
  if (d.tag) { prefs.tag = { ...prefs.tag, [d.tag]: +t.value }; prefs.labels = true; savePrefs(); S.dirty = true; renderPanel(true); panel.querySelector(`[data-tag=${d.tag}]`)?.focus(); }
  if ('transition' in d) { prefs.transition = +t.value; savePrefs(); S.dirty = true; renderFlight(); renderLive(); }
  if ('autoroute' in d) control('autoroute', t.checked);
  if ('wind' in d) control('wind', t.checked);
  if ('cd' in d) control('cd', t.checked);
  if ('scnFilter' in d) { scnFilter = t.value; $('#scn-list').innerHTML = scenarioRows(); }
  if (d.f) {
    filter[d.f] = t.type === 'number' ? (t.value === '' ? NO_FILTER[d.f] : +t.value) : d.f === 'type' || d.f === 'phase' ? t.value : t.value.trim().toUpperCase();
    S.dirty = true;
  }
});
const history = []; let hpos = 0;
panel.addEventListener('submit', e => {
  e.preventDefault();
  const i = $('#cmd'), v = i.value.trim(); if (!v) return;
  history.push(v); hpos = history.length; i.value = '';
  command(v); renderPanel(true);
});
panel.addEventListener('keydown', e => {
  if (e.target.id !== 'cmd' || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
  e.preventDefault(); hpos = clamp(hpos + (e.key === 'ArrowUp' ? -1 : 1), 0, history.length); e.target.value = history[hpos] || '';
});

// -------------------------------------------------------------- detail panel
const detail = $('#detail');
// The card can be dragged by its title; a double click brings it back. On a phone it stays at the bottom
const cardSpace = () => prefs.card ? 80 : 310;
function placeCard() {
  const c = innerWidth > 760 && prefs.card; detail.classList.toggle('moved', !!c);
  if (!c) return detail.style.cssText = '';
  const x = clamp(c.x, 0, Math.max(0, innerWidth - 264)), y = clamp(c.y, 56, Math.max(56, innerHeight - 90));
  detail.style.cssText = `left:${x}px;top:${y}px;max-height:${innerHeight - y - 10}px`;
}
placeCard(); addEventListener('resize', placeCard);
detail.addEventListener('pointerdown', e => {
  if (innerWidth <= 760 || e.button || !e.target.closest('.head') || e.target.closest('button')) return;
  const r = detail.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top, x0 = e.clientX, y0 = e.clientY;
  let moved = false;
  const move = q => {
    if (!moved && Math.hypot(q.clientX - x0, q.clientY - y0) < 4) return;
    moved = true; detail.classList.add('dragging'); prefs.card = { x: q.clientX - dx, y: q.clientY - dy }; placeCard();
  };
  const up = () => { for (const [k, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) removeEventListener(k, f); detail.classList.remove('dragging'); if (moved) savePrefs(); };
  for (const [k, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) addEventListener(k, f);
});
detail.addEventListener('dblclick', e => { if (e.target.closest('.head') && !e.target.closest('button')) { prefs.card = null; savePrefs(); placeCard(); } });
function setFollow(on) {
  S.follow = on && !!S.sel;
  detail.querySelector('[data-act=follow]')?.setAttribute('aria-pressed', S.follow);
}
async function loadFlight() {
  const id = S.sel; if (!id || S.live) return;
  const f = await fetch(`/api/flight?id=${encodeURIComponent(id)}`).then(r => r.ok ? r.json() : null).catch(() => null);
  if (f && S.sel === id) { S.flight = f; S.dirty = true; renderFlight(); }
}
function select(id, pan = false) {
  const a = id && S.ac.get(id); if (S.edit && S.edit.id !== id) stopEdit();
  S.sel = a ? id : null; if (a && !S.live) S.lastFlight = id; S.airport = null; S.airway = null; S.follow = false; S.dirty = true; if (S.area) { S.area = null; showAreas(); }
  detail.hidden = !a;
  if (!a) { S.flight = null; return; }
  if (S.flight?.id !== id) S.flight = null;
  if (pan) map.flyTo({ center: [a.lon, a.lat], zoom: Math.max(map.getZoom(), 7), duration: 900 });
  if (S.live) return showLive(a);
  const info = typeInfo(a.type, a.cat);
  detail.innerHTML = `
    <div class="head"><div><h2>${esc(id)}</h2>${esc([carrier(id), info.name ? T('{0}（{1}）', info.name, a.type) : a.type].filter(Boolean).join(' · '))}</div><button class="x" data-act="close" aria-label="${T('关闭')}">×</button></div>
    <div id="d-live"></div>
    <div class="actions"><button data-act="follow" aria-pressed="false">${T('跟随')}</button><button data-act="center">${T('居中')}</button><button data-act="whole">${T('查看全程')}</button><button data-act="pin" aria-pressed="${S.picks.has(a.id)}" title="${T('保留这条航迹，再选其他飞机')}">${T('多选')}</button></div>
    <div id="d-grid" class="grid"></div>
    <h3>${T('高度与地速')}</h3><canvas class="chart" id="d-chart"></canvas>
    <div class="keys"><span><i style="background:#4fc3f7"></i>${T('高度')}</span><span><i style="background:#ffc31f"></i>${T('地速')}</span></div>
    <h3>${T('管制指令')}</h3>
    <div class="cmds">
      <form data-cmd="ALT"><small>${T('高度（指令）')}</small><input placeholder="FL300" title="${T('FL300 或 A090')}" aria-label="${T('目标高度')}"></form>
      <form data-cmd="SPD"><small>${T('速度 kt')}</small><input inputmode="decimal" placeholder="280" aria-label="${T('目标速度')}"></form>
      <form data-cmd="HDG"><small>${T('航向 °')}</small><input inputmode="numeric" placeholder="090" aria-label="${T('目标航向')}"></form>
      <form data-cmd="DEST" style="grid-column:1/-1"><small>${T('目的地（机场或航路点）')}</small><input placeholder="${T('例如 EHAM')}" aria-label="${T('目的地')}"></form>
    </div>
    <div class="actions"><button data-edit="start">${T('编辑航路')}</button></div>
    <div class="actions"><button data-act="airways">${T('沿航路飞行（按钮）')}</button><button data-act="direct">${T('直飞目的地')}</button></div>
    <div class="actions"><button data-act="lnav">${T('恢复航路')}</button><button data-act="delete" class="danger">${T('移除航班')}</button></div>
    <div id="d-wps"></div>`;
  renderFlight(); loadFlight();
}

// FL350 or A090 in large type, with the feet, metres and the pressure that was used
function altCell(a, cell) {
  if (a.ground) return cell(T('高度'), T('地面'));
  const l = level(a.alt, a.lat, a.lon, prefs.transition);
  return cell(T('高度'), l.text, `${num(l.ft)} ft · ${T('{0} 米', num(l.ft * 0.3048))}${l.qnh ? `<br>QNH ${Math.round(l.qnh)}` : ''}`);
}
const setHtml = (el, html) => { if (el && el._html !== html) { el._html = html; el.innerHTML = html; } };
function renderFlight() {
  const a = S.ac.get(S.sel), f = S.flight; if (!a || S.live) return;
  const end = (code, fallback) => `<b>${esc(code || '—')}</b><small>${esc(code ? airportName(code) : fallback)}</small>`;
  let progress = '', sub = '';
  const to = f?.route.wps.length && a.dest ? f.route.wps.at(-1) : S.byCode.has(a.dest) ? { lat: S.byCode.get(a.dest)[2], lon: S.byCode.get(a.dest)[3] } : null;
  if (f && to) {
    let left = 0, p = [a.lat, a.lon];
    const wps = f.route.active >= 0 && f.route.wps.length ? f.route.wps.slice(f.route.active) : [to];
    for (const w of wps) { left += distNm(p[0], p[1], w.lat, w.lon); p = [w.lat, w.lon]; }
    const o = S.byCode.get(a.orig), done = o ? distNm(o[2], o[3], a.lat, a.lon) : f.flown;
    const min = a.gs > 30 ? left / a.gs * 60 : null;
    progress = `<div class="progress"><i style="width:${(100 * done / Math.max(1, done + left)).toFixed(1)}%"></i></div>`;
    sub = `<div class="sub"><small>${T('已飞 {0} 海里', num(done))}</small><small>${remaining(left, min)}</small></div>`;
  }
  const c = S.conf.get(a.id);
  const t = f?.twin, off = a.real ? distNm(a.lat, a.lon, a.real[0], a.real[1]) : 0;
  const twin = !S.twin || !t ? '' : t.own
    ? `<div class="twin-state own"><span><b>${T('自定义飞行')}</b><small>${a.real ? T('偏离真实位置 {0} 海里，真实高度 {1}', off < 10 ? off.toFixed(1) : num(off), at(a.real[2], a)) : T('真实飞机已无信号')}</small></span><button data-act="real">${T('恢复实时')}</button></div>`
    : `<div class="twin-state"><span><b>${T('跟随实时数据')}</b><small>${T('下达任何指令后，改为按指令飞行')}</small></span></div>`;
  const alert = c ? `<div class="alert ${c.los ? '' : 'warn'}">${T(c.los ? '已与 {0} 丢失安全间隔' : '将与 {0} 在 {1} 秒后接近至 {2} 海里', `<button data-flight="${esc(c.other)}">${esc(c.other)}</button>`, Math.max(0, c.t), c.dist)}</div>` : '';
  setHtml($('#d-live'), `${twin}<div class="route"><div>${end(a.orig, S.twin ? T('未知') : T('未设置起飞地'))}</div><span aria-hidden="true">✈</span><div>${end(a.dest, S.twin ? T('未知') : T('未设置目的地'))}</div></div>${progress}${sub}${alert}`);
  const cell = (k, v, s = '') => `<div><small>${k}</small><b>${v}</b><small>${s}</small></div>`;
  setHtml($('#d-grid'), altCell(a, cell)
    + cell(T('垂直速度'), `${a.vs > 0 ? '+' : ''}${num(a.vs)} fpm`, a.vs > 200 ? T('爬升') : a.vs < -200 ? T('下降') : T('平飞'))
    + cell(T('地速'), `${Math.round(a.gs)} kt`, T('{0} 公里/时', num(a.gs * 1.852)))
    + cell(T('航迹'), `${String(Math.round(a.trk) % 360).padStart(3, '0')}°`, f ? T('航向 {0}°', String(f.hdg % 360).padStart(3, '0')) : '')
    + cell(T('指示空速'), f ? `${f.cas} kt` : '…', f ? T('马赫 {0}', f.mach.toFixed(2)) : '')
    + (a.squawk ? cell(T('应答机'), esc(a.squawk), ALARMS[a.squawk] || 'ASSR') : '') + airCell(a) + (f?.wind ? cell(T('风'), `${String(f.wind[0]).padStart(3, '0')}° / ${f.wind[1]} kt`, Math.abs(f.wind[2]) < 3 ? T('侧风') : T(f.wind[2] > 0 ? '顺风 {0} kt' : '逆风 {0} kt', Math.abs(f.wind[2]))) + cell(T('真空速'), `${f.tas} kt`, T('地速 {0} kt', Math.round(a.gs))) : '')
    + cell(T('指令高度'), f ? (t && !t.own ? (a.selalt ? selected(a) : '—') : at(f.selalt, a)) : '…', f ? (t && !t.own ? T('真实数据') : f.lnav ? T('沿航路飞行') : T('按航向飞行')) : ''));
  if (S.edit) return editTick();
  if (!f) return;
  drawChart(f.trail);
  setHtml($('#d-wps'), f.route.wps.length ? `<h3>${T('航路')}</h3>${f.via ? `<div class="via">${esc(f.via)}</div>` : ''}<ol class="wps">${f.route.wps.map((w, i) => `<li class="${i === f.route.active ? 'act' : ''}"><span>${esc(w.name)}</span><span>${w.alt ? level(w.alt, w.lat, w.lon, prefs.transition).text : ''}</span></li>`).join('')}</ol>` : '');
}

function drawChart(trail) {
  const c = $('#d-chart'); if (!c) return;
  const w = c.clientWidth, h = c.clientHeight, g = c.getContext('2d');
  c.width = w * DPR; c.height = h * DPR; g.scale(DPR, DPR);
  g.font = `11px ${FONT}`; g.fillStyle = '#a3aebd';
  if (trail.length < 2) { g.fillText(T('正在积累数据…'), 4, h / 2); return; }
  const t0 = trail[0][4], t1 = trail.at(-1)[4];
  for (const [k, color, min] of [[2, '#4fc3f7', 2000], [3, '#ffc31f', 40]]) {
    const v = trail.map(p => p[k]); let lo = Math.min(...v), hi = Math.max(...v);
    if (hi - lo < min) { const m = (hi + lo) / 2; lo = m - min / 2; hi = m + min / 2; }
    g.beginPath();
    trail.forEach((p, i) => { const x = (p[4] - t0) / (t1 - t0) * w, y = h - 6 - (p[k] - lo) / (hi - lo) * (h - 26) - (k === 2 ? 0 : 2); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.strokeStyle = color; g.lineWidth = 2; g.lineJoin = 'round'; g.stroke();
  }
  const peak = k => num(Math.max(...trail.map(p => p[k])));
  g.fillText(T('最高 {0} · 最快 {1} kt', `FL${String(Math.round(Math.max(...trail.map(p => p[2])) / 100)).padStart(3, '0')}`, peak(3)), 0, 10);
  const m = Math.round((t1 - t0) / 60), label = m ? T('近 {0} 分钟', m) : T('近 {0} 秒', t1 - t0);
  g.textAlign = 'right'; g.fillText(label, w, 10);
}

function selectAirport(code, pan = false) {
  const p = S.byCode.get(code); if (!p) return;
  select(null); S.airport = code; S.routes = null; detail.hidden = false;
  if (pan) map.flyTo({ center: [p[3], p[2]], zoom: Math.max(map.getZoom(), 8), duration: 900 });
  detail.innerHTML = `
    <div class="head"><div><h2>${esc(titleCase(p[1]))}</h2>${esc(p[0])}</div><button class="x" data-act="close" aria-label="${T('关闭')}">×</button></div>
    <div class="grid"><div><small>${T('最长跑道')}</small><b>${T('{0} 米', num(p[6]))}</b></div><div><small>${T('标高')}</small><b>${num(p[7])} ft</b></div></div>
    <div id="d-ap"></div><div id="d-routes"></div>`;
  if (!S.live) renderAirport();
  loadRoutes(code);
}
async function loadRoutes(code) {
  const rows = await fetch(`/api/routes?airport=${code}`).then(r => r.json()).catch(() => []);
  if (S.airport !== code) return;
  S.routes = rows; S.dirty = true;
  if (!rows.length) return;
  $('#d-routes').innerHTML = `<h3>${T('通航城市（{0}）', rows.length)}</h3><div class="note">${T('航线数据：OpenFlights（2014 年，ODbL），仅供仿真')}</div>`
    + rows.map(([d, lines]) => `<div class="row"><span>${esc(d)} ${esc(airportName(d))}<small>${esc(lines.map(l => airline(l + '1') || S.airlines[l] || l).join(T('、')))}</small></span>${S.live ? '' : `<button data-depart="${esc(d)}">${T('起飞')}</button>`}</div>`).join('');
}
async function depart(orig, dest) {
  const res = await fetch('/api/depart', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orig, dest }) });
  const d = await res.json();
  toast(res.ok ? T('{0} 已从 {1} 起飞，前往 {2}', d.id, orig, dest) : T('操作失败：{0}', reason(d.error)), !res.ok);
}
async function populate(count) {
  const b = viewBox();
  const body = { count, s: Math.max(-90, b.getSouth()), n: Math.min(90, b.getNorth()), w: b.getWest(), e: Math.min(b.getEast(), b.getWest() + 359.9) };
  const res = await fetch('/api/populate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await res.json();
  toast(!res.ok ? T('操作失败：{0}', reason(d.error)) : d.count ? T('已按真实航线生成 {0} 架航班', d.count) : T('当前地图范围内没有航线数据'), !res.ok);
}
function drawRoutes() {
  const p = S.airport && S.byCode.get(S.airport); if (!p || !S.routes) return;
  ctx.lineWidth = 1.2; ctx.strokeStyle = light() ? 'rgba(160,90,0,.5)' : 'rgba(255,195,31,.42)';
  for (const [d] of S.routes) {
    const q = S.byCode.get(d); if (!q) continue;
    path(greatCircle(p[2], near(p[3]), q[2], q[3])
      .map(c => xy(c[0], c[1]))); ctx.stroke();
  }
}
function renderAirport() {
  const p = S.byCode.get(S.airport); if (!p || pointerDown || S.live) return;
  const all = [...S.ac.values()], d = a => distNm(a.lat, a.lon, p[2], p[3]);
  const row = (a, right) => `<button class="row" data-flight="${esc(a.id)}"><span>${esc(a.id)}<small>${esc(flightSub(a))}</small></span><span class="num">${right}</span></button>`;
  const arr = all.filter(a => a.dest === S.airport).map(a => [a, d(a)]).sort((x, y) => x[1] - y[1]);
  const dep = all.filter(a => a.orig === S.airport).map(a => [a, d(a)]).sort((x, y) => x[1] - y[1]);
  const list = (title, rows, f) => `<h3>${T('{0}（{1}）', title, rows.length)}</h3>${rows.slice(0, 30).map(f).join('') || `<div class="empty">${T('暂无航班')}</div>`}`;
  setHtml($('#d-ap'), list(T('到达'), arr, ([a, n]) => row(a, `${a.gs > 30 ? T('约 {0} 分', Math.round(n / a.gs * 60)) : '—'}<small>${T('{0} 海里', num(n))}</small>`))
    + list(T('出发'), dep, ([a, n]) => row(a, `${a.ground ? T('地面') : at(a.alt, a)}<small>${T('{0} 海里', num(n))}</small>`)));
}

detail.addEventListener('click', e => {
  const go = e.target.closest('[data-depart]'); if (go) return depart(S.airport, go.dataset.depart);
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = S.ac.get(S.sel);
  switch (b.dataset.act) {
    case 'close': select(null); break;
    case 'follow': setFollow(!S.follow); break;
    case 'pin': togglePick(S.sel); break;
    case 'center': if (a) map.flyTo({ center: [a.lon, a.lat], duration: 700 }); break;
    case 'real': control('real', S.sel).then(ok => { if (ok) { toast(T('{0} 已恢复实时数据', S.sel)); setTimeout(loadFlight, 400); } }); break;
    case 'lnav': routeFlight(S.sel, { mode: 'resume' }); break;
    case 'delete':
      if (b.dataset.sure) { command(`DEL ${S.sel}`); if (S.twin) toast(T('{0} 已移除，可在“航班”面板恢复', S.sel)); break; }
      b.dataset.sure = 1; b.textContent = T('再点一次确认');
      setTimeout(() => { delete b.dataset.sure; b.textContent = T('移除航班'); }, 3000);
      break;
    case 'whole-airway': fitAirway(); break;
    case 'follow-airway': {
      const points = S.airway.order.map(i => S.net.fixes[i]);
      routeFlight(b.dataset.id, { mode: 'follow', airway: S.airway.name, points });
      break;
    }
    case 'airways': routeFlight(S.sel, { mode: 'airways' }); break;
    case 'direct': routeFlight(S.sel, { mode: 'direct' }); break;
    case 'whole': {
      if (!a || !S.flight) break;
      setFollow(false);
      const pts = [[a.lat, a.lon], ...S.flight.trail, ...S.flight.route.wps.map(w => [w.lat, w.lon])];
      const o = S.byCode.get(a.orig); if (o) pts.push([o[2], o[3]]);
      const la = pts.map(p => p[0]), lo = pts.map(p => p[1]);
      map.fitBounds([[Math.min(...lo), Math.min(...la)], [Math.max(...lo), Math.max(...la)]],
        { padding: innerWidth > 760 ? { left: cardSpace(), right: 110, top: 100, bottom: 130 } : { left: 40, right: 70, top: 80, bottom: innerHeight * 0.55 }, maxZoom: 11, duration: 800 });
    }
  }
});
detail.addEventListener('submit', async e => {
  e.preventDefault();
  const i = e.target.querySelector('input'), v = i.value.trim().toUpperCase();
  if (e.target.matches('.edit-add')) { if (/^[A-Z0-9]{2,8}$/.test(v)) addNamed(v); else toast(T('请输入机场或航路点代码'), true); return; }
  if (e.target.dataset.cmd === 'DEST') { if (!/^[A-Z0-9]{2,8}$/.test(v)) return toast(T('请输入机场或航路点代码'), true); }
  else if (!(e.target.dataset.cmd === 'ALT' ? /^(FL|A)?\d+$/ : /^\d+(\.\d+)?$/).test(v)) return toast(T('请输入数字，例如 280、FL300 或 A090'), true);
  const ac = S.ac.get(S.sel), goal = e.target.dataset.cmd === 'ALT' && ac ? toPressure(v, ac.lat, ac.lon, prefs.transition) : v;
  const cmd = `${e.target.dataset.cmd} ${S.sel} ${goal}`;
  if (await command(cmd)) { i.value = ''; toast(T('已发送：{0}', `${e.target.dataset.cmd} ${S.sel} ${v}`)); loadFlight(); }
});

const nmWide = z => W * (2 * Math.PI * 6378137 / 512 / 1852) * Math.cos(map.getCenter().lat * Math.PI / 180) / 2 ** z;     // width of the screen
// ------------------------------------------------------------ airspaces and 3D
const KINDS = {
  ctr: [T('塔台管制区'), '#4fc3f7', '#0277bd'], tma: [T('进近、终端区'), '#66d978', '#1b7f3b'], cta: [T('区域管制区'), '#b39dff', '#5b3fa8'],
  special: [T('禁区、限制区、危险区'), '#ff6b6b', '#c01818'], other: [T('其他（跳伞、滑翔、无线电区等）'), '#ffca28', '#8a6400'], fir: [T('飞行情报区'), '#a3b4c8', '#465466'],
  own: [T('自建空域'), '#ff7ad9', '#a8107c'], scen: [T('场景区域'), '#6f9ccc', '#2f5d90'],
};
const TYPE_NAMES = { CTR: T('管制地带'), TMA: T('终端管制区'), CTA: T('管制区'), ACCSEC: T('区域管制扇区'), ATZ: T('机场交通地带'), MATZ: T('军用机场交通地带'), FIR: T('飞行情报区'), P: T('禁区'), R: T('限制区'), Q: T('危险区'),
  TSA: T('临时隔离区'), TRA: T('临时保留区'), MTA: T('军事训练区'), WARNING: T('警告区'), ALERT: T('警戒区'), RMZ: T('无线电强制区'), TMZ: T('应答机强制区'), GSEC: T('滑翔区'), ASRA: T('航空运动区'), FIS: T('飞行情报服务扇区'), OFR: T('飞越限制区'), OWN: T('自建空域'), SCEN: T('场景区域') };
const airOn = () => S.d3 ? prefs.air3 : prefs.air2;
const areaColor = k => KINDS[k][light() ? 2 : 1];
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const ownAreas = () => JSON.parse(localStorage.getItem('radar-areas') || '[]');
const flLabel = (ft, raw) => ft === 0 || /^GND/.test(raw || '') ? T('地面') : raw === 'UNL' ? T('未设上限') : raw || (ft >= 10000 ? `FL${String(Math.round(ft / 100)).padStart(3, '0')}` : `${num(ft)}ft`);

// Part of the world around the centre: getBounds() reaches to the horizon in 3D
function viewBox() {
  const b = map.getBounds(); if (!S.d3) return b;
  const c = map.getCenter(), dy = Math.max(nmWide(map.getZoom()) * 0.8, 5) / 60, dx = dy / Math.cos(c.lat * Math.PI / 180);
  return new maplibregl.LngLatBounds([Math.max(b.getWest(), c.lng - dx), Math.max(b.getSouth(), c.lat - dy, -85)], [Math.min(b.getEast(), c.lng + dx), Math.min(b.getNorth(), c.lat + dy, 85)]);
}

// ---- terrain
function dressGround() {
  const on = S.d3;
  for (const id of ['dem', 'dem2']) if (on && !map.getSource(id)) map.addSource(id, { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 12,
    tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], attribution: '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Terrain Tiles</a>' });
  map.setTerrain(on ? { source: 'dem', exaggeration: prefs.vex } : null);
  if (on && !map.getLayer('hills') && prefs.base !== 'satellite') {
    const first = map.getStyle().layers.find(l => l.type === 'symbol' || l.id === 'airways' || l.id === 'space')?.id;
    map.addLayer({ id: 'hills', type: 'hillshade', source: 'dem2', paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': light() ? '#5a6472' : '#05080d', 'hillshade-highlight-color': light() ? '#ffffff' : '#51617a', 'hillshade-accent-color': '#000000' } }, first);
  } else if (!on && map.getLayer('hills')) map.removeLayer('hills');
  map.setSky(on ? (light() ? { 'sky-color': '#7db5e8', 'horizon-color': '#e6f0f8', 'fog-color': '#e6f0f8' }
    : { 'sky-color': '#0a1422', 'horizon-color': '#33475f', 'fog-color': '#1a2431' }) : undefined);
  space.k = on ? prefs.vex : 0;
}
function set3d(on, view) {
  if (on === S.d3) return;
  prefs.d3 = on; savePrefs(); $('#b3d').setAttribute('aria-pressed', on);
  const enter = () => { S.d3 = on; if (map.isStyleLoaded() || map.getLayer('space')) dressGround(); turnable(on); space.matrix = null; showAreas(); loadAreas(); S.dirty = true; renderPanel(true); };
  if (on) { enter(); map.easeTo({ pitch: 62, bearing: -18, duration: 1400, zoom: Math.max(map.getZoom(), 6.6), ...view }); }
  else {
    turnable(false); S.leaving = true;
    map.easeTo({ pitch: 0, bearing: 0, duration: 900 });
    map.once('moveend', () => { S.leaving = false; if (prefs.d3) return; if (map.getPitch() || map.getBearing()) map.jumpTo({ pitch: 0, bearing: 0 }); enter(); });
  }
}
$('#b3d').onclick = () => { if (!S.leaving) set3d(!S.d3); };

// Terrain height below an aircraft, ft
function groundAt(a) {
  const key = `${a.la.toFixed(2)},${a.lo.toFixed(2)}`;
  if (a.gkey !== key || a.gwait) {
    const v = map.queryTerrainElevation([a.lo, a.la]);
    a.gkey = key; a.gwait = v === null; a.gnd = v === null ? 0 : Math.max(0, v / prefs.vex / 0.3048);
  }
  return a.gnd;
}
const height = a => S.d3 ? (a.ground ? groundAt(a) : a.alt) : 0;
const nearness = a => clamp(space.center / a.w, 0.55, 1.7);

// Vertical line from every aircraft to the ground below it
function drawStalks() {
  const groups = new Map();
  for (const a of screen) {
    if (a.ground) continue;
    const q = project(a.la, a.lo, Math.min(a.alt, groundAt(a))); if (q.off) continue;
    const c = a.id === S.sel ? '#ff4d4d' : light() ? '#33445a' : '#b8c6d8', p = groups.get(c) || new Path2D(); groups.set(c, p);
    p.moveTo(a.x, a.y); p.lineTo(q.x, q.y); p.moveTo(q.x + 2, q.y); p.ellipse(q.x, q.y, 2, 1.2, 0, 0, 7);
  }
  ctx.lineWidth = 1; ctx.globalAlpha = 0.5; for (const [c, p] of groups) { ctx.strokeStyle = c; ctx.stroke(p); } ctx.globalAlpha = 1;
}
function drawTrails3() {
  const minutes = +prefs.trail; if (!minutes || !(S.snap || S.live) || !space.matrix) return;
  const now = S.live ? Date.now() / 1000 : S.snap.simt, period = minutes * 60, start = now - period, strokes = new Map();
  for (const a of screen) {
    if (a.id === S.sel || S.picks.has(a.id)) continue;
    const t = a.trail, step = Math.max(1, Math.ceil(t.length / 90));
    let prev = a;
    for (let i = t.length - 1; i >= 0 && t[i].t >= start; i -= step) {
      const p = project(t[i].lat, t[i].lon, t[i].alt); if (p.off) break;
      if (Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y) < 1.5) continue;
      const age = Math.min(3, Math.floor((now - t[i].t) / period * 4)), key = prefs.color === 'alt' ? t[i].color : '#ffc31f';
      let set = strokes.get(key); if (!set) strokes.set(key, set = []);
      const line = set[age] ||= new Path2D();
      line.moveTo(prev.x, prev.y); line.lineTo(p.x, p.y);
      prev = p;
    }
  }
  ctx.lineWidth = 2; ctx.lineCap = 'butt';
  for (const [c, set] of strokes) set.forEach((line, age) => { ctx.globalAlpha = [0.85, 0.62, 0.4, 0.2][age]; ctx.strokeStyle = c; ctx.stroke(line); });
  ctx.globalAlpha = 1;
}
// Wall between the flown track of a selected flight and the ground
function drawCurtain(a, f, color = S.picks.get(a.id)?.color || '#ffc31f') {
  if (!S.d3) return;
  const pts = [...f.trail, [a.la, a.lo, height(a)]], step = Math.ceil(pts.length / 150);
  ctx.fillStyle = color; ctx.globalAlpha = 0.16; ctx.beginPath();
  for (let i = pts.length - 1; i > 0; i -= step) {
    const p = pts[i], q = pts[Math.max(0, i - step)], c = [xy(p[0], p[1], p[2]), xy(q[0], q[1], q[2]), xy(q[0], q[1], 0), xy(p[0], p[1], 0)];
    if (c.some(v => v.off)) continue;
    c.forEach((v, j) => j ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y)); ctx.closePath();
  }
  ctx.fill(); ctx.globalAlpha = 1;
}
// Expected height along the remaining route: to the instructed level, then a 3 degree descent
function profile(a, line) {
  const out = line.map(() => 0); out.at = () => 0; if (!S.d3) return out;
  const p = S.byCode.get(a.dest), goal = (S.live ? a.selalt : S.flight?.id === a.id && S.flight.selalt) || a.alt, dist = [0];
  for (let i = 1; i < line.length; i++) dist.push(dist[i - 1] + distNm(line[i - 1][0], line[i - 1][1], line[i][0], line[i][1]));
  const end = p && line.length ? dist.at(-1) : Infinity;
  for (let i = 0; i < line.length; i++) {
    const change = Math.min(Math.abs(goal - a.alt), dist[i] * 250), level = a.alt + Math.sign(goal - a.alt) * change;
    out[i] = Math.max(0, Math.min(level, p ? p[7] + (end - dist[i]) * 318 : level));
  }
  out.at = w => out[line.findIndex(q => Math.abs(q[0] - w.lat) < 1e-6 && Math.abs(((q[1] - w.lon + 540) % 360) - 180) < 1e-6)] ?? a.alt;
  return out;
}
function drawWind3() {
  if (S.live || !S.snap?.wind?.ready || !+prefs.windFl || S.wind?.epoch !== S.epoch || !space.matrix) return;
  const step = 90 / (512 * 2 ** Math.round(map.getZoom())), c = map.getCenter(), cx = Math.round(mercX(c.lng) / step), cy = Math.round(mercY(c.lat) / step), alt = prefs.windFl * 100;
  ctx.strokeStyle = ctx.fillStyle = light() ? '#2b6f77' : '#63b8c2'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
  for (let i = -9; i <= 9; i++) for (let j = -9; j <= 9; j++) {
    const lon = ((cx + i) * step - 0.5) * 360, lat = Math.atan(Math.exp((0.5 - (cy + j) * step) * 2 * Math.PI)) * 360 / Math.PI - 90;
    if (!(Math.abs(lat) < 84)) continue;
    const p = project(lat, lon, alt), v = !p.off && p.x > -20 && p.y > 0 && p.x < W + 20 && p.y < H && windAt(alt, lat, lon); if (!v) continue;
    const z = nearness(p);
    ctx.save(); ctx.globalAlpha = 0.6; ctx.translate(p.x, p.y); ctx.transform(...space.plane(lat, near(lon), alt, W, H), 0, 0); ctx.scale(z, z); barb(v, lat); ctx.restore();
  }
}

// ---- airspaces
let areaTimer = 0, areaSeq = 0;
async function loadAreas() {
  clearTimeout(areaTimer);
  const zoom = map.getZoom(), kinds = prefs.airKinds.filter(k => k !== 'own');
  if (!airOn() || zoom < 4.3 || !kinds.length) { if (S.areas.length || S.areaBox) { S.areas = []; S.areaBox = null; showAreas(); } S.areaNote = airOn() && zoom < 4.3 ? T('放大地图后显示空域') : ''; renderSpaceNote(); return; }
  const b = viewBox(), [s, w, n, e] = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()], key = kinds.join(), old = S.areaBox;
  if (old && !old.wait && old.key === key && Math.abs(old.zoom - zoom) < 0.8 && s >= old.s && w >= old.w && n <= old.n && e <= old.e) return;
  const dy = (n - s) * 0.35, dx = Math.min(30, (e - w) * 0.35), seq = ++areaSeq;
  const box = { s: Math.max(-90, s - dy), w: Math.max(-540, w - dx), n: Math.min(90, n + dy), e: Math.min(540, e + dx, w - dx + 119) };
  try {
    const q = new URLSearchParams({ ...box, k: key, min: ((e - w) / 130).toFixed(4) });
    const res = await fetch(`/api/airspace?${q}`), d = await res.json();
    if (seq !== areaSeq) return;
    if (!res.ok) throw new Error(d.error);
    S.areas = d.areas; S.areaBox = { ...box, key, zoom, wait: d.wait.length > 0 };
    S.areaNote = d.wait.length ? T('正在下载 {0} 的空域数据…', d.wait.join(T('、'))) : d.failed.length ? T('{0} 的空域数据下载失败，稍后重试', d.failed.join(T('、'))) : d.total > d.areas.length ? T('这里有 {0} 个空域，显示最大的 {1} 个', num(d.total), d.areas.length) : '';
    showAreas();
    if (d.wait.length || d.failed.length) areaTimer = setTimeout(() => { S.areaBox = null; loadAreas(); }, d.wait.length ? 1500 : 60000);
  } catch { S.areaNote = T('空域数据暂时无法读取'); }
  renderSpaceNote();
}
function visibleAreas() {
  const out = airOn() ? [...S.areas, ...(prefs.airKinds.includes('own') ? ownAreas() : [])].filter(a => a.hi > prefs.airLow * 100 && (prefs.airHigh >= 660 || a.lo < prefs.airHigh * 100)) : [];
  if (S.d3 && prefs.shapes && !S.live) for (const sh of S.snap?.shapes || []) {        // areas of the scenario, when they have limits
    if (!sh.levels || sh.kind === 'LINE') continue;
    const c = sh.coords, p = [];
    if (sh.kind === 'BOX') p.push(c[1], c[0], c[3], c[0], c[3], c[2], c[1], c[2]);
    else if (sh.kind === 'CIRCLE') for (let i = 0; i < 64; i++) { const t = i * Math.PI / 32, r = c[2] / 60; p.push(c[1] + r * Math.sin(t) / Math.cos(c[0] * Math.PI / 180), c[0] + r * Math.cos(t)); }
    else for (let i = 0; i + 1 < c.length; i += 2) p.push(c[i + 1], c[i]);
    out.push({ id: `scen-${sh.name}-${sh.coords.join()}`, n: sh.name, k: 'scen', t: 'SCEN', c: '', lo: sh.levels[0], hi: sh.levels[1], a: 1e4, p });
  }
  return out;
}
// Limits given above ground (AGL) need the terrain, which only the 3D view has
const isAGL = t => /AGL/.test(t || '');
function aboveGround(a) {
  if (!isAGL(a.l) && !isAGL(a.h)) return;
  a.lo0 ??= a.lo; a.hi0 ??= a.hi;
  const v = S.d3 ? map.queryTerrainElevation([(a.b[1] + a.b[3]) / 2, (a.b[0] + a.b[2]) / 2]) : 0;
  if (v === null) return;
  const g = Math.max(0, v / prefs.vex / 0.3048);
  a.lo = a.lo0 + (isAGL(a.l) ? g : 0); a.hi = Math.max(a.lo + 50, a.hi0 + (isAGL(a.h) ? g : 0));
}
map.on('idle', () => {
  if (S.d3 && S.shownAreas?.some(a => { if (a.lo0 === undefined) return false; const was = a.hi + a.lo; aboveGround(a); return Math.abs(a.hi + a.lo - was) > 100; })) showAreas();
});
function showAreas() {
  const list = visibleAreas();
  for (const a of list) {
    if (!a.b) { const lo = a.p.filter((v, i) => i % 2 === 0), la = a.p.filter((v, i) => i % 2); a.b = [Math.min(...la), Math.min(...lo), Math.max(...la), Math.max(...lo)]; }
    aboveGround(a);
    a.rgb = rgb(areaColor(a.k)); a.hot = a.id === S.area?.id;
  }
  list.sort((a, b) => a.hot - b.hot);
  S.shownAreas = list; space.k = S.d3 ? prefs.vex : 0; space.set(list); S.dirty = true; renderSpaceNote();
}
const wrapTo = (lon, b) => lon + 360 * Math.round(((b[1] + b[3]) / 2 - lon) / 360);
const areasAt = (lat, lon) => (S.shownAreas || []).filter(a => lat >= a.b[0] && lat <= a.b[2] && inside(a.p, wrapTo(lon, a.b), lat));
function areasAtPointer(e) {
  if (S.d3) return space.pick(e.point.x, e.point.y, W, H);
  return areasAt(e.lngLat.lat, e.lngLat.lng).sort((a, b) => a.a - b.a);
}
function drawAreaNames() {
  if (!airOn() || !S.shownAreas) return;
  ctx.font = `11px ${FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  const halo = light() ? '#ffffffd0' : '#0d1218d0';
  let left = 45;
  for (const a of [...S.shownAreas].reverse()) {
    if (!left) break;
    const top = Math.min(a.hi, CEILING), p = project((a.b[0] + a.b[2]) / 2, (a.b[1] + a.b[3]) / 2, top), q = project((a.b[0] + a.b[2]) / 2, a.b[3], top), r = project((a.b[0] + a.b[2]) / 2, a.b[1], top);
    if (p.off || q.off || r.off || p.x < 0 || p.x > W || p.y < 60 || p.y > H) continue;
    const name = a.n, limits = `${flLabel(a.lo, a.l)} – ${flLabel(a.hi, a.h)}`, w = Math.max(name.length, limits.length) * 6.6 + 6;
    if (!a.hot && (Math.hypot(q.x - r.x, q.y - r.y) < w * 0.9 || !free(p.x - w / 2, p.y - 14, w, 28))) continue;
    placed.push([p.x - w / 2, p.y - 14, w, 28]); left--;
    const c = areaColor(a.k);
    text(name, p.x, p.y - 7, c, halo); text(limits, p.x, p.y + 7, c, halo);
  }
  ctx.textAlign = 'left';
}

// ---- details of one airspace, with a section through everything at that spot
function selectArea(a, found, spot) {
  select(null); S.area = a; detail.hidden = false;
  const at = !S.d3 || !inside(a.p, wrapTo(spot.lng, a.b), spot.lat) ? null : [spot.lat, spot.lng];
  const here = at ? areasAt(...at) : found;
  S.stack = [...new Set([a, ...found, ...here])].sort((p, q) => p.lo - q.lo || p.hi - q.hi).slice(0, 14);
  showAreas();
  const top = Math.max(5000, ...S.stack.map(s => Math.min(s.hi, CEILING))), lanes = [];
  const blocks = S.stack.map(s => {
    const hi = Math.min(s.hi, CEILING); let i = lanes.findIndex(l => l <= s.lo); if (i < 0) i = lanes.push(0) - 1; lanes[i] = hi;
    return [s, i, hi];
  });
  const kind = [TYPE_NAMES[a.t] || a.t, a.c && T('{0} 类', a.c)].filter(Boolean).join(' · ');
  detail.innerHTML = `
    <div class="head"><div><h2>${esc(a.n || T('未命名空域'))}</h2>${esc(kind === 'NONE' ? KINDS[a.k][0] : kind.replace('NONE', KINDS[a.k][0]))}</div><button class="x" data-act="close" aria-label="${T('关闭')}">×</button></div>
    <div class="grid"><div><small>${T('下限')}</small><b>${esc(flLabel(a.lo, a.l))}</b><small>${T('约 {0} 米', num((a.lo0 ?? a.lo) * 0.3048))}</small></div><div><small>${T('上限')}</small><b>${esc(flLabel(a.hi, a.h))}</b><small>${a.hi >= 99000 ? '' : T('约 {0} 米', num((a.hi0 ?? a.hi) * 0.3048))}</small></div></div>
    <div class="actions" style="padding-top:12px"><button data-act="area-fit">${T('查看全貌')}</button>${S.d3 ? '' : `<button data-act="area-3d">${T('3D 查看')}</button>`}${a.k === 'own' ? `<button data-act="area-del" class="danger">${T('删除')}</button>` : ''}</div>
    <h3>${T('此处的空域剖面')}</h3><div class="section">${[0, 0.25, 0.5, 0.75, 1].map(f => `<i style="bottom:${f * 100}%">${f ? `FL${String(Math.round(top * f / 100)).padStart(3, '0')}` : T('地面')}</i>`).join('')}<div>${blocks.map(([s, i, hi]) => `<button data-area="${esc(s.id)}" title="${esc(`${s.n} ${flLabel(s.lo, s.l)} – ${flLabel(s.hi, s.h)}`)}" class="${s === a ? 'sel' : ''}" style="--c:${areaColor(s.k)};left:${i / lanes.length * 100}%;width:calc(${100 / lanes.length}% - 2px);bottom:${s.lo / top * 100}%;height:${Math.max(2.5, (hi - s.lo) / top * 100)}%"><span>${esc(s.n)}</span></button>`).join('')}</div></div>
    <div id="d-inside"></div>
    <div class="note" style="padding-top:8px">${a.k === 'own' || a.k === 'scen' ? '' : T('空域数据：openAIP（CC BY-NC 4.0），不可用于真实飞行')}</div>`;
  renderArea();
}
function renderArea() {
  const a = S.area; if (!a || pointerDown) return;
  const list = [...S.ac.values()].filter(x => !x.ground && x.alt >= a.lo && x.alt <= a.hi && x.lat >= a.b[0] && x.lat <= a.b[2] && inside(a.p, wrapTo(x.lon, a.b), x.lat)).sort((x, y) => y.alt - x.alt);
  setHtml($('#d-inside'), `<h3>${T('空域内的飞机（{0}）', list.length)}</h3>${list.slice(0, 40).map(x => `<button class="row" data-flight="${esc(x.id)}"><span>${esc(x.id)}<small>${esc(flightSub(x))}</small></span><span class="num">${at(x.alt, x)}<small>${Math.round(x.gs)} kt</small></span></button>`).join('') || `<div class="empty">${T('目前没有飞机')}</div>`}`);
}
function airCell(a) {
  if (!airOn() || a.ground) return '';
  const list = areasAt(a.lat, a.lon).filter(s => a.alt >= s.lo && a.alt <= s.hi).sort((p, q) => p.a - q.a);
  return `<div class="wide-cell"><small>${T('所在空域')}</small><b>${list.length ? esc(list.slice(0, 3).map(s => s.n).join(T('、'))) : T('不在已显示的空域内')}</b><small>${list.length > 3 ? T('另有 {0} 个', list.length - 3) : ''}</small></div>`;
}
function fitArea(a) {
  const b = a.b, span = Math.max(b[2] - b[0], (b[3] - b[1]) * Math.cos(b[0] * Math.PI / 180)) * 60;
  map.easeTo({ center: [(b[1] + b[3]) / 2, (b[0] + b[2]) / 2], zoom: clamp(Math.log2(nmWide(0) / Math.max(4, span * 2.4)), 4.5, 13), duration: 900 });
}
detail.addEventListener('click', e => {
  const id = e.target.closest('[data-area]')?.dataset.area, act = e.target.closest('[data-act]')?.dataset.act;
  if (id) { const s = S.stack.find(x => x.id === id), st = S.stack; if (s) { const c = [(s.b[0] + s.b[2]) / 2, (s.b[1] + s.b[3]) / 2]; selectArea(s, st, { lat: c[0], lng: c[1] }); } }
  if (!S.area) return;
  if (act === 'area-fit') fitArea(S.area);
  if (act === 'area-3d') { const a = S.area, st = S.stack; prefs.air3 = true; set3d(true); selectArea(a, st, { lat: 0, lng: 0 }); fitArea(a); }
  if (act === 'area-del') { localStorage.setItem('radar-areas', JSON.stringify(ownAreas().filter(a => a.id !== S.area.id))); select(null); showAreas(); renderPanel(true); toast(T('已删除自建空域')); }
});

// ---- own airspaces
function sketchPoint(p) { S.sketch.p.push(+p.lng.toFixed(5), +p.lat.toFixed(5)); S.dirty = true; const at = panel.querySelector('.body')?.scrollTop; renderPanel(true); if (at) panel.querySelector('.body').scrollTop = at; }
function stopSketch() { S.sketch = null; map.getCanvas().style.cursor = ''; S.dirty = true; renderPanel(true); }
function drawSketch() {
  const k = S.sketch; if (!k) return;
  const pts = []; for (let i = 0; i < k.p.length; i += 2) pts.push(xy(k.p[i + 1], k.p[i], S.d3 ? Math.max(0, map.queryTerrainElevation([k.p[i], k.p[i + 1]]) / prefs.vex / 0.3048 || 0) : 0));
  const c = areaColor('own'); path(pts); if (pts.length > 2 && !pts.some(p => p.off)) { ctx.closePath(); ctx.fillStyle = `${c}30`; ctx.fill(); }
  ctx.strokeStyle = ctx.fillStyle = c; ctx.lineWidth = 2; ctx.stroke(); for (const p of pts) if (!p.off) ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
}
const toFeet = v => { const m = /^(FL)?\s*(\d+)\s*(M|FT)?$/i.exec(v.trim()); return m ? Math.round(m[1] ? m[2] * 100 : /^m$/i.test(m[3] || '') ? m[2] / 0.3048 : +m[2]) : NaN; };
function finishSketch() {
  const k = S.sketch, lo = toFeet(k.lo || '0'), hi = toFeet(k.hi || '');
  if (k.p.length < 6) return toast(T('至少要在地图上点 3 个点'), true);
  if (!(lo >= 0 && hi > lo && hi <= 99000)) return toast(T('请检查上下限，例如 3000、FL195 或 900m，上限要高于下限'), true);
  const lat = k.p[1] * Math.PI / 180; let area = 0;
  for (let i = 0, j = k.p.length - 2; i < k.p.length; j = i, i += 2) area += (k.p[j] * k.p[i + 1] - k.p[i] * k.p[j + 1]) * Math.cos(lat) * 1800;
  const a = { id: `own-${Date.now()}`, n: k.n || T('自建空域'), k: 'own', t: 'OWN', c: '', lo, hi, l: k.lo && lo ? k.lo.toUpperCase() : 'GND', h: k.hi.toUpperCase(), a: Math.abs(area), p: k.p };
  localStorage.setItem('radar-areas', JSON.stringify([...ownAreas(), a]));
  if (!prefs.airKinds.includes('own')) prefs.airKinds.push('own');
  prefs[S.d3 ? 'air3' : 'air2'] = true; savePrefs(); stopSketch(); showAreas(); toast(T('已建立空域“{0}”', a.n));
}

// ---- panel
const renderSpaceNote = () => { const el = $('#space-note'); if (el) el.textContent = spaceNote(); };
const spaceNote = () => !airOn() ? '' : S.areaNote || T('显示 {0} 个空域，点击可看详情', num(S.shownAreas?.length || 0));
function spacePanel() {
  const seg = (key, list, now) => `<div class="seg">${list.map(([v, t]) => `<button data-${key}="${v}" class="${String(now) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  const k = S.sketch, own = ownAreas();
  return `<div class="pad">
    <div class="field"><small>${T('视图')}</small>${seg('view3', [[0, T('平面')], [1, '3D']], +S.d3)}</div>
    ${S.d3 ? `<div class="field"><small>${T('高度放大（地形、空域、飞机一起放大）')}</small>${seg('vex', [[1, '1×'], [3, '3×'], [5, '5×'], [10, '10×'], [20, '20×']], prefs.vex)}</div>
    <div class="field"><small>${T('视角')}</small><div class="seg wrap"><button data-cam="45,0">${T('俯瞰')}</button><button data-cam="66,0">${T('斜看')}</button><button data-cam="80,0">${T('侧看')}</button><button data-cam=",-45">${T('左转')}</button><button data-cam=",45">${T('右转')}</button><button data-cam="north">${T('朝北')}</button></div><small>${T('按住鼠标右键拖动，可自由旋转和倾斜；触屏用两指。')}</small></div>` : ''}
    <label class="check"><input type="checkbox" data-air ${airOn() ? 'checked' : ''}><span>${T('显示空域')}<small style="display:block" id="space-note">${esc(spaceNote())}</small></span></label>
    <div class="kinds">${Object.entries(KINDS).filter(([n]) => n !== 'scen').map(([n, [label]]) => `<label class="check"><input type="checkbox" data-kind="${n}" ${prefs.airKinds.includes(n) ? 'checked' : ''}><i style="background:${areaColor(n)}"></i>${label}</label>`).join('')}</div>
    <div class="field"><small>${T('只看这个高度范围内的空域（飞行高度层）')}</small><div class="range"><input type="number" data-airlv="airLow" value="${prefs.airLow}" min="0" max="660" step="10" aria-label="${T('最低高度')}"><span>${T('至')}</span><input type="number" data-airlv="airHigh" value="${prefs.airHigh}" min="0" max="660" step="10" aria-label="${T('最高高度')}"></div></div>
    ${k ? `<div class="field sketch"><small>${T('新建空域：在地图上依次点出边界（已点 {0} 个）', k.p.length / 2)}</small><input data-sk="n" value="${esc(k.n)}" placeholder="${T('名称')}" aria-label="${T('名称')}"><div class="range"><input data-sk="lo" value="${esc(k.lo)}" placeholder="${T('下限 0')}" aria-label="${T('下限')}"><span>${T('至')}</span><input data-sk="hi" value="${esc(k.hi)}" placeholder="${T('上限 FL195')}" aria-label="${T('上限')}"></div><small>${T('可写 3000（英尺）、FL195 或 900m')}</small><div class="seg wrap"><button data-sketch="done">${T('完成')}</button><button data-sketch="undo">${T('撤销一点')}</button><button data-sketch="stop">${T('取消')}</button></div></div>`
      : `<button data-sketch="new">${T('新建空域…')}</button>`}
    ${own.length ? `<div class="chips">${own.map(a => `<button data-ownarea="${esc(a.id)}">${esc(a.n)}</button>`).join('')}</div>` : ''}
    <small>${T('空域数据：')}<a href="https://www.openaip.net" target="_blank" rel="noopener">openAIP</a>${T('（CC BY-NC 4.0，社区维护，可能不完整）。不可用于真实飞行。')}</small>
  </div>`;
}
function spaceClick(d) {
  if (d.view3) set3d(d.view3 === '1');
  if (d.vex) { prefs.vex = +d.vex; savePrefs(); for (const a of S.ac.values()) a.gkey = null; dressGround(); showAreas(); renderPanel(true); }
  if (d.cam) { const [p, b] = d.cam.split(','); map.easeTo(d.cam === 'north' ? { bearing: 0 } : { pitch: p ? +p : map.getPitch(), bearing: map.getBearing() + +b, duration: 700 }); }
  if (d.sketch === 'new') { if (S.ruler) setRuler(false); stopEdit(); S.sketch = { p: [], n: '', lo: '', hi: '' }; map.getCanvas().style.cursor = 'crosshair'; renderPanel(true); panel.querySelector('.sketch')?.scrollIntoView({ block: 'end' }); }
  if (d.sketch === 'undo') { S.sketch.p.splice(-2); S.dirty = true; renderPanel(true); }
  if (d.sketch === 'stop') stopSketch();
  if (d.sketch === 'done') finishSketch();
  if (d.ownarea) { const a = ownAreas().find(x => x.id === d.ownarea); if (a) { if (!airOn()) prefs[S.d3 ? 'air3' : 'air2'] = true; if (!prefs.airKinds.includes('own')) prefs.airKinds.push('own'); savePrefs(); showAreas(); const s = S.shownAreas.find(x => x.id === a.id); if (s) { selectArea(s, [s], { lat: 0, lng: 0 }); fitArea(s); } renderPanel(true); } }
}
function spaceInput(t) {
  const d = t.dataset;
  if ('air' in d) { prefs[S.d3 ? 'air3' : 'air2'] = t.checked; savePrefs(); showAreas(); loadAreas(); }
  if (d.kind) { prefs.airKinds = t.checked ? [...prefs.airKinds, d.kind] : prefs.airKinds.filter(k => k !== d.kind); savePrefs(); showAreas(); loadAreas(); }
  if (d.airlv) { prefs[d.airlv] = t.value === '' ? (d.airlv === 'airLow' ? 0 : 660) : +t.value; savePrefs(); showAreas(); }
  if (d.sk) S.sketch[d.sk] = t.value;
}

// ------------------------------------------------------------- map interaction
function hit(pt) {
  let best = null, d0 = 20;
  for (const a of screen) { const d = Math.hypot(a.x - pt.x, a.y - pt.y); if (d < Math.max(12, a.r) && d < d0) { best = a; d0 = d; } }
  return best;
}
const hitAirway = pt => prefs.airways && map.getLayer('airways') &&
  map.queryRenderedFeatures([[pt.x - 4, pt.y - 4], [pt.x + 4, pt.y + 4]], { layers: ['airways'] })[0]?.properties;
const hitAirport = pt => airportHits.find(h => Math.hypot(h[0] - pt.x, h[1] - pt.y) < 10)?.[2];
map.on('click', e => {
  if (S.sketch) return sketchPoint(e.lngLat);
  if (S.ruler) return rulerPoint(e);
  if (S.edit) { if (!(performance.now() - S.edit.skip < 400)) addPoint(snap(e.point.x, e.point.y, e.originalEvent.altKey)); return; }
  const a = hit(e.point), more = e.originalEvent.shiftKey || e.originalEvent.metaKey;
  if (more) { if (a) addPick(a.id); return; }
  if (a) return select(a.id);
  const p = hitAirport(e.point); if (p) return selectAirport(p[0]);
  const found = S.d3 && airOn() ? areasAtPointer(e) : [];           // in 3D airways lie under the airspaces
  if (found.length) return selectArea(found[0], found, e.lngLat);
  const w = hitAirway(e.point); if (w) return selectAirway(w.names.split(' / ')[0], w.a);
  const flat = !S.d3 && airOn() ? areasAtPointer(e) : [];
  if (flat.length) return selectArea(flat[0], flat, e.lngLat);
  select(null);
});
// Drag with Shift: all aircraft in the box
map.boxZoom.disable();
map.on('mousedown', e => {
  if (!e.originalEvent.shiftKey || e.originalEvent.button || S.sketch || S.ruler || S.edit) return;
  e.preventDefault();                         // the map stays where it is
  const box = $('#box'), p = e.point;
  const area = q => [Math.min(p.x, q.clientX), Math.min(p.y, q.clientY), Math.abs(q.clientX - p.x), Math.abs(q.clientY - p.y)];
  const move = q => { const [x, y, w, h] = area(q); box.hidden = w + h < 8; box.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px`; };
  const up = q => {
    removeEventListener('mousemove', move); removeEventListener('mouseup', up); box.hidden = true;
    const [x, y, w, h] = area(q); if (w + h < 8) return;
    const found = screen.filter(a => a.x >= x && a.x <= x + w && a.y >= y && a.y <= y + h && !S.picks.has(a.id)), room = PICK_COLORS.length - S.picks.size;
    found.slice(0, room).forEach(a => togglePick(a.id, true));
    if (found.length > room) toast(T('框内有 {0} 架，最多同时显示 {1} 架的航迹', found.length, PICK_COLORS.length), true);
  };
  addEventListener('mousemove', move); addEventListener('mouseup', up);
});
map.on('mousemove', e => {
  const a = hit(e.point), p = a ? null : hitAirport(e.point), tip = $('#tip');
  S.hover = a; S.dirty = true; if (S.ruler) S.ruler.mouse = e.point;
  map.getCanvas().style.cursor = S.edit ? (editHit(e.point.x, e.point.y) ? 'grab' : 'crosshair') : S.ruler || S.sketch ? 'crosshair' : a || p ? 'pointer' : '';
  tip.hidden = !(a && a.id !== S.sel) && !p;
  if (tip.hidden) return;
  tip.innerHTML = a ? `<b>${esc(a.id)}</b> ${esc(typeInfo(a.type, a.cat).name || a.type)}<br><small>${a.ground ? T('地面') : at(a.alt, a)} · ${Math.round(a.gs)} kt${a.squawk ? ` · ${esc(a.squawk)}` : ''}${a.orig || a.dest ? ` · ${esc(a.orig || '?')} → ${esc(a.dest || '?')}` : ''}</small>`
    : `<b>${esc(p[0])}</b> ${esc(titleCase(p[1]))}`;
  tip.style.left = `${Math.min(e.point.x + 18, W - tip.offsetWidth - 8)}px`;
  tip.style.top = `${Math.min(e.point.y + 18, H - tip.offsetHeight - 8)}px`;
});
map.on('mouseout', () => { S.hover = null; if (S.ruler) S.ruler.mouse = null; $('#tip').hidden = true; });
map.on('dragstart', () => setFollow(false));

async function loadWaypoints() {
  if (!(prefs.waypoints || S.edit) || map.getZoom() < 7) return;
  const b = viewBox(), key = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map(v => v.toFixed(3));
  if (S.wpBox === key.join()) return;
  S.wpBox = key.join();
  const [s, w, n, e] = key;
  S.waypoints = await fetch(`/api/waypoints?s=${s}&w=${w}&n=${n}&e=${e}`).then(r => r.json()).catch(() => []);
  S.dirty = true;
}
map.on('moveend', () => { loadAreas(); if (!S.follow) loadWaypoints(); if (S.live) pollLive(S.follow ? 1500 : 150); });

addEventListener('keydown', e => {
  if (e.target.matches('input, select')) return;
  if (e.key === '/') { e.preventDefault(); $('#search').focus(); }
  if (e.key === 'Escape' && S.sketch) return stopSketch();
  if (e.key === 'Escape' && S.edit) return stopEdit();
  if ((e.key === 'Delete' || e.key === 'Backspace') && S.edit?.hot != null) return removePoint(S.edit.hot);
  if (e.key.toLowerCase() === 'z' && (e.metaKey || e.ctrlKey) && S.edit?.undo.length) { e.preventDefault(); S.edit.pts = S.edit.undo.pop(); S.edit.hot = null; return edited(); }
  if (e.key === 'Escape' && S.ruler) { if (S.ruler.from) { S.ruler.from = null; return showLines(); } return setRuler(false); }
  if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey && !e.altKey) return setRuler(!S.ruler);
  if (e.key === 'Escape') S.panel ? openPanel(S.panel) : S.sel || S.airport || S.airway || S.area ? select(null) : clearPicks();
  if (e.key === ' ' && !S.live && !S.twin && !e.target.matches('button')) { e.preventDefault(); $('#play').click(); }
});

// --------------------------------------------------------------- real aircraft
// Positions come from public ADS-B networks, through our own server.
let liveTimer = 0, liveBusy = false, liveNext = 0;
let leaving = 0;
async function chooseMode(mode) {
  const on = S.live ? 'live' : S.twin ? 'twin' : 'sim';
  if (mode === on) return;
  if (mode === 'live') return setMode(true);
  if (mode === 'twin' && !S.snap?.twin) {
    S.keepView = true;
    if (!await setArea()) { S.keepView = false; return; }
    toast(areaCapped ? T('范围最大为 250 海里，已取画面中心') : T('真实飞机正在进入仿真'));
  }
  if (mode === 'sim' && S.snap?.twin) {
    if (S.snap.twin.own.length && performance.now() - leaving > 4000) {   // instructions would be lost
      leaving = performance.now();
      return toast(T('离开会丢失 {0} 架飞机的自定义飞行，再点一次“仿真”确认', S.snap.twin.own.length), true);
    }
    if (!await control('twin-stop')) return;
  }
  setMode(false);
}
let areaCapped = false;
function setArea() {
  const b = viewBox(), c = map.getCenter().wrap();
  const r = Math.max(distNm(c.lat, c.lng, clamp(b.getNorth(), -85, 85), c.lng), distNm(c.lat, c.lng, c.lat, Math.min(b.getEast(), c.lng + 90)));
  areaCapped = r > 260;
  return control('twin', { lat: clamp(c.lat, -80, 80), lon: c.lng, r: Math.round(clamp(r, 30, 250)) });
}
$('#twin-area').onclick = async () => { if (await setArea()) toast(areaCapped ? T('范围最大为 250 海里，已取画面中心') : T('仿真范围已更新')); };
function setMode(live) {
  if (live === S.live) return;
  select(null); clearPicks(); clearLines();
  if (['conflicts', 'console', 'scenarios'].includes(S.panel)) openPanel(S.panel);
  S.live = prefs.live = live; savePrefs();
  if (live) { S.simAc = S.ac; S.ac = new Map(); S.conf = new Map(); } else { S.ac = S.simAc; S.simAc = null; }
  showMode(); renderPanel(true); S.dirty = true;
  if (live) pollLive(0); else clearTimeout(liveTimer);
}
function showMode() {
  document.body.classList.toggle('live', S.live);
  $('#live-bar').hidden = !S.live; $('#sim-bar').hidden = S.live;
  if (S.live) $('#conflict-pill').hidden = true;
  const mode = S.live ? 'live' : S.twin ? 'twin' : 'sim';
  document.body.classList.toggle('twin', mode === 'twin');
  for (const b of document.querySelectorAll('[data-mode]')) b.classList.toggle('on', b.dataset.mode === mode);
  $('#ntotal').textContent = S.ac.size;
}
document.querySelector('.mode').onclick = e => e.target.dataset.mode && chooseMode(e.target.dataset.mode);

function pollLive(delay) {
  const at = performance.now() + delay;
  if (liveBusy) { liveNext = delay < 1000 ? 1 : 0; return; }      // the running request schedules the next
  clearTimeout(liveTimer);
  liveTimer = setTimeout(fetchLive, Math.max(0, at - performance.now()));
}
async function fetchLive() {
  if (!S.live) return;
  if (document.hidden) return pollLive(3000);
  liveBusy = true; liveNext = 0;
  const b = viewBox(), c = map.getCenter().wrap();
  const half = Math.max(distNm(c.lat, c.lng, clamp(b.getNorth(), -89, 89), b.getEast()), distNm(c.lat, c.lng, clamp(b.getSouth(), -89, 89), b.getWest()));
  const wide = b.getEast() - b.getWest() > 60;
  const q = new URLSearchParams({ lat: c.lat.toFixed(3), lon: c.lng.toFixed(3), r: Math.round(wide ? 5000 : Math.max(10, half)),
    s: Math.max(-90, b.getSouth() - 2).toFixed(2), n: Math.min(90, b.getNorth() + 2).toFixed(2),
    w: (b.getWest() - 2).toFixed(2), e: Math.min(b.getEast() + 2, b.getWest() + 358).toFixed(2) });
  let every = 5;
  try {
    const res = await fetch(`/api/live?${q}`), d = await res.json();
    if (!S.live) return;
    if (!res.ok) throw new Error(d.error);
    every = d.every > 10 ? 15 : d.every;
    onLive(d);
  } catch (e) {
    $('#live-info').textContent = reason(e.message); every = 10;
  } finally {
    liveBusy = false;
    if (S.live) pollLive(liveNext ? 100 : every * 1000);
  }
}
function onLive(d) {
  const now = performance.now(), time = Date.now() / 1000, dur = (d.every > 10 ? 15 : d.every) * 1000;
  const names = new Map([...S.ac.values()].map(a => [a.hex, a]));
  setPressure(d.qnh); S.qnhKey = null;
  for (const r of d.ac) {
    const age = Math.min(90, r.age + d.wait);
    let a = names.get(r.hex);
    // Everything is drawn where it should be now, not where it was last heard
    const ahead = s => {
      const nm = r.ground || r.gs < 30 ? 0 : r.gs * s / 3600, t = r.trk * Math.PI / 180;
      return [r.lat + nm / 60 * Math.cos(t), r.lon + nm / 60 * Math.sin(t) / Math.max(0.05, Math.cos(r.lat * Math.PI / 180))];
    };
    if (!a) {
      let id = r.call || r.reg || r.hex.toUpperCase();
      if (S.ac.has(id)) id = `${id}/${r.hex.toUpperCase()}`;
      const [la, lo] = ahead(age);
      a = { id, hex: r.hex, la, lo, dir: r.trk, trail: [], orig: '', dest: '' };
      S.ac.set(id, a);
    }
    const [tla, tlo] = ahead(age + dur / 1000);
    if (Math.abs(a.la - tla) > 1) { a.la = tla; a.lo = tlo; }
    a.la0 = a.la; a.lo0 = a.lo + 360 * Math.round((tlo - a.lo) / 360); a.dir0 = ((a.dir % 360) + 360) % 360;
    a.t0 = now; a.dur = dur; a.tla = tla; a.tlo = tlo;
    const type = r.type || a.type || '', seen = time - age;
    const gap = seen - (a.seen || seen);
    if (typeof r.turn === 'number') bankOf(a, r.turn); else if (gap > 1 && a.trk !== undefined) bankOf(a, gap > 20 ? 0 : ((r.trk - a.trk + 540) % 360 - 180) / gap);
    Object.assign(a, r, { type, reg: r.reg || a.reg, desc: r.desc || a.desc, seen: Math.max(seen, a.seen || 0) });
    if (a.route) [a.orig, a.dest] = a.route;                 // looked up for this flight alone
    if (!a.trail.length || seen > a.trail.at(-1).t) extendTrail(a, seen);
  }
  for (const [id, a] of S.ac) if (time - a.seen > (d.every > 10 ? 200 : 75)) S.ac.delete(id);
  if (S.sel && !S.ac.has(S.sel)) { toast(T('{0} 的信号已丢失', S.sel)); select(null); }
  growPicks(); checkLines();
  S.dirty = true;
  $('#ntotal').textContent = S.ac.size;
  setHtml($('#live-info'), `${T('数据：')}<a href="${esc(d.link)}" target="_blank" rel="noopener">${esc(d.source)}</a><small>${d.every > 10 ? T('每分钟更新，放大后更快') : T('每 {0} 秒更新', d.every)}</small>`);
  renderLive();
}

async function showLive(a) {
  const info = typeInfo(a.type, a.cat);
  S.flight = { id: a.id, trail: [], route: { active: -1, wps: [] } };
  detail.innerHTML = `
    <div class="head"><div><h2>${esc(a.id)}</h2>${esc([carrier(a.id), a.desc ? titleCase(a.desc) : info.name, a.type, a.reg].filter(Boolean).join(' · ')) || T('机型未知')}</div><button class="x" data-act="close" aria-label="${T('关闭')}">×</button></div>
    <div id="d-live"><div class="empty">${T('正在查询航线…')}</div></div>
    <div class="actions"><button data-act="follow" aria-pressed="false">${T('跟随')}</button><button data-act="center">${T('居中')}</button><button data-act="whole">${T('查看全程')}</button><button data-act="pin" aria-pressed="${S.picks.has(a.id)}" title="${T('保留这条航迹，再选其他飞机')}">${T('多选')}</button></div>
    <div id="d-grid" class="grid"></div>
    <h3>${T('高度与地速')}</h3><canvas class="chart" id="d-chart"></canvas>
    <div class="keys"><span><i style="background:#4fc3f7"></i>${T('高度')}</span><span><i style="background:#ffc31f"></i>${T('地速')}</span></div>
    <div class="note">${T('历史航迹：adsb.lol · 起降机场按航班号推断（adsbdb.com），可能有误')}</div>`;
  renderLive();
  const call = /^[A-Z0-9]{2,8}$/.test(a.call) ? a.call : '';
  const d = await fetch(`/api/live/flight?hex=${encodeURIComponent(a.hex)}&call=${call}`).then(r => r.ok ? r.json() : null).catch(() => null);
  if (S.sel !== a.id || !S.live) return;
  let route = d?.route;
  if (route) {   // callsigns are re-used: drop a route that the aircraft is clearly not flying
    const { orig: o, dest: t } = route, whole = distNm(o.lat, o.lon, t.lat, t.lon);
    if (distNm(o.lat, o.lon, a.lat, a.lon) + distNm(a.lat, a.lon, t.lat, t.lon) > whole * 1.2 + 80) route = null;
  }
  const end = code => { const p = S.byCode.get(code); return p && { code, iata: '', name: titleCase(p[1]), lat: p[2], lon: p[3] }; };
  if (route) { a.route = [route.orig.code, route.dest.code]; [a.orig, a.dest] = a.route; }
  else if (end(a.orig) && end(a.dest)) route = { orig: end(a.orig), dest: end(a.dest) };
  S.flight = { id: a.id, trail: d?.trail || [], info: route, loaded: true,
    route: route && !a.ground ? { active: 0, wps: [{ name: route.dest.code, lat: route.dest.lat, lon: route.dest.lon }] } : { active: -1, wps: [] } };
  S.dirty = true; renderLive();
}
function renderLive() {
  const a = S.ac.get(S.sel), f = S.flight; if (!a || !S.live || !f) return;
  const last = f.trail.at(-1);
  if (f.loaded && (!last || a.seen - last[4] > 4)) f.trail.push([a.lat, a.lon, a.alt, a.gs, Math.round(a.seen)]);
  const r = f.info, cell = (k, v, s = '') => `<div><small>${k}</small><b>${v}</b><small>${s}</small></div>`;
  let top = `<div class="empty">${f.loaded ? T('起降机场未知') : T('正在查询航线…')}</div>`;
  if (r) {
    const done = distNm(r.orig.lat, r.orig.lon, a.lat, a.lon), left = distNm(a.lat, a.lon, r.dest.lat, r.dest.lon), min = a.gs > 250 || (a.gs > 60 && left < 60) ? left / a.gs * 60 : 0;   // the speed after take-off says nothing yet
    const end = e => `<b>${esc(e.iata || e.code)}</b><small>${esc(e.name)}</small>`;
    top = `<div class="route"><div>${end(r.orig)}</div><span aria-hidden="true">✈</span><div>${end(r.dest)}</div></div>
      <div class="progress"><i style="width:${(100 * done / Math.max(1, done + left)).toFixed(1)}%"></i></div>
      <div class="sub"><small>${T('距起飞地 {0} 海里', num(done))}</small><small>${remaining(left, min)}</small></div>`;
  }
  const alarm = ALARMS[a.squawk];
  if (alarm) top += `<div class="alert">${T('应答机编码 {0}：{1}', esc(a.squawk), alarm)}</div>`;
  setHtml($('#d-live'), top);
  setHtml($('#d-grid'), altCell(a, cell)
    + cell(T('垂直速度'), a.ground ? '—' : `${a.vs > 0 ? '+' : ''}${num(a.vs)} fpm`, a.ground ? '' : a.vs > 200 ? T('爬升') : a.vs < -200 ? T('下降') : T('平飞'))
    + cell(T('地速'), `${Math.round(a.gs)} kt`, T('{0} 公里/时', num(a.gs * 1.852)))
    + cell(T('航迹'), `${String(Math.round(a.trk) % 360).padStart(3, '0')}°`, a.selalt ? T('设定高度 {0}', selected(a)) : '')
    + cell(T('指示空速'), a.ias ? `${Math.round(a.ias)} kt` : '—', a.mach ? T('马赫 {0}', a.mach.toFixed(2)) : '')
    + cell(T('应答机'), esc(a.squawk || '—'), T('{0} 秒前收到', Math.max(0, Math.round(Date.now() / 1000 - a.seen)))) + airCell(a));
  drawChart(f.trail);
}
setInterval(() => { if (S.live) $('#live-clock').textContent = new Date().toISOString().slice(11, 19); }, 500);

if (lang === 'en') $('#lang').innerHTML = '<span lang="zh-CN">中文</span>';
$('#lang').onclick = () => setLang(lang === 'zh' ? 'en' : 'zh');

// --------------------------------------------------------------------- start
setInterval(() => {
  if (S.sel) loadFlight();
  if (S.airport) renderAirport();
  if (S.area) renderArea();
  if (S.panel === 'flights' || S.panel === 'conflicts') renderPanel();
}, 1000);
setBase(BASES[prefs.base] ? prefs.base : 'dark');
fetch('/api/airports').then(r => r.json()).then(d => { S.airports = d; S.byCode = new Map(d.map(p => [p[0], p])); S.dirty = true; });
showMode();
if (prefs.d3) set3d(true, { duration: 0 });
if (prefs.live) setMode(true);
loadAirways();
fetch('/api/airlines').then(r => r.json()).then(d => { S.airlines = d; });
fetch('/api/scenarios').then(r => r.json()).then(d => { S.scenarios = d; renderPanel(true); });
connect();
requestAnimationFrame(frame);
