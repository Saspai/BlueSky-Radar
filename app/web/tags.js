// What the labels say: altitudes the way controllers write them, and the fields a label can have.
import { T } from './i18n.js';

// ------------------------------------------------------------------ altitudes
// All altitudes in this program are pressure altitudes (1013.25 hPa). Above the transition altitude
// they are shown as they are: FL350. Below it aircraft use the local pressure: A090 is 9,000 ft.
const pad = n => String(n).padStart(3, '0');
const surface = hpa => 145366.45 * (1 - (hpa / 1013.25) ** 0.190284);      // pressure altitude of sea level, ft

// Transition altitudes differ by country, and in Europe even by airport. These are the usual ones
const REGIONS = [   // south, north, west, east, ft
  [14, 84, -170, -50, 18000],                                   // North America
  [24, 43, 124.5, 146, 14000], [43, 46, 139, 146, 14000],       // Japan, Korea
  [21.9, 22.7, 113.4, 114.6, 9000],                             // Hong Kong, Macau
  [21.5, 25.5, 119.3, 122.5, 11000],                            // Taiwan
  [18, 54, 108, 135, 9850], [23, 54, 98, 108, 9850], [35.5, 50, 74, 98, 9850],   // China, 3,000 m
  [35, 72, -25, 40, 5000],                                      // Europe
  [-48, -34, 165, 180, 13000],                                  // New Zealand
];
export const TRANSITIONS = [0, 3000, 5000, 6000, 9000, 9850, 11000, 14000, 18000];
export const transition = (lat, lon, fixed) => +fixed || REGIONS.find(r => lat >= r[0] && lat < r[1] && lon >= r[2] && lon < r[3])?.[4] || 10000;

// Pressure at sea level from the settings of low aircraft nearby: [lat, lon, hPa]
let reports = [], known = new Map();
export function setPressure(list) { if (list !== reports) { reports = list || []; known = new Map(); } }
export function pressureAt(lat, lon) {
  if (!reports.length) return null;
  const key = `${Math.round(lat * 4)},${Math.round(lon * 4)}`;
  if (known.has(key)) return known.get(key);
  // Weighted median: some crews have not set their altimeter yet
  const list = []; let weight = 0;
  const c = Math.cos(lat * Math.PI / 180);
  for (const [la, lo, q] of reports) {
    const d = Math.hypot(la - lat, (((lo - lon + 540) % 360) - 180) * c);
    if (d < 2.5) { const w = 1 / (d + 0.2) ** 2; list.push([q, w]); weight += w; }
  }
  list.sort((a, b) => a[0] - b[0]);
  let rest = weight / 2; const q = list.find(v => (rest -= v[1]) <= 0)?.[0] ?? null;
  known.set(key, q); return q;
}
// {text: 'A090', ft: altitude to show in feet, qnh: pressure used or null}
export function level(alt, lat, lon, fixed) {
  const qnh = pressureAt(lat, lon), ft = qnh ? alt - surface(qnh) : alt, h = Math.round(ft / 100);
  return h * 100 <= transition(lat, lon, fixed) ? { text: `A${pad(Math.max(0, h))}`, ft: Math.round(ft), qnh } : { text: `FL${pad(Math.round(alt / 100))}`, ft: Math.round(alt), qnh: null };
}
// An altitude as set on the autopilot panel, which is not a pressure altitude when it is low
export const panelLevel = (ft, lat, lon, fixed) => { const h = Math.round(ft / 100); return (h * 100 <= transition(lat, lon, fixed) ? 'A' : 'FL') + pad(h); };
// Input such as FL350, A090, 9000 to a pressure altitude, ft
export function toPressure(text, lat, lon, fixed) {
  const m = /^(FL|A)?(\d+(?:\.\d+)?)$/.exec(text); if (!m) return NaN;
  const ft = m[1] ? m[2] * 100 : +m[2], qnh = pressureAt(lat, lon);
  return Math.round(m[1] === 'FL' || !qnh || (!m[1] && ft > transition(lat, lon, fixed)) ? ft : ft + surface(qnh));
}

// -------------------------------------------------------------------- labels
// name, example, text for an aircraft ('' when not known). `alt` formats an altitude at its position
const arrow = a => a.vs > 200 ? '↑' : a.vs < -200 ? '↓' : '';
const deg = v => pad(Math.round(v) % 360 || 360);
export const FIELDS = {
  type: [T('机型'), 'B77W', a => a.type || ''],
  alt: [T('高度和升降'), 'FL350↑', (a, alt) => a.ground ? 'GND' : alt(a.alt) + arrow(a)],
  sel: [T('指令高度'), '→FL370', (a, alt, sel) => {
    if (!(a.selalt > 0) || a.ground) return '';
    const now = alt(a.alt), goal = sel(a), n = s => +s.replace(/\D/g, '');
    return now[0] === goal[0] && Math.abs(n(now) - n(goal)) < 2 ? '' : `→${goal}`;      // it is there
  }],
  gs: [T('地速（节）'), '450', a => String(Math.round(a.gs))],
  ias: [T('表速'), 'I280', a => a.ias > 0 && !a.ground ? `I${Math.round(a.ias)}` : ''],
  mach: [T('马赫数'), 'M.84', a => a.mach > 0.4 && !a.ground ? `M${a.mach.toFixed(2).replace(/^0/, '')}` : ''],
  trk: [T('航迹角'), 'T085', a => `T${deg(a.trk)}`],
  vs: [T('升降率（英尺/分）'), '+1800', a => Math.abs(a.vs) >= 100 && !a.ground ? `${a.vs > 0 ? '+' : '−'}${Math.abs(Math.round(a.vs / 100) * 100)}` : ''],
  route: [T('起飞–落地机场'), 'EHAM–KJFK', a => a.orig && a.dest ? `${a.orig}–${a.dest}` : a.dest ? `→${a.dest}` : a.orig ? `${a.orig}→` : ''],
  squawk: [T('ASSR 应答机编码'), '2237', a => a.squawk || ''],
  reg: [T('注册号'), 'PH-BVA', a => a.reg && a.reg !== a.id ? a.reg : ''],
};
export const PRESETS = {
  short: [T('简洁'), { alt: 2, gs: 2 }],
  normal: [T('标准'), { alt: 2, gs: 2, route: 3, squawk: 4 }],
  full: [T('完整'), { type: 1, alt: 2, sel: 2, gs: 2, route: 3, squawk: 3, ias: 4, mach: 4, trk: 4 }],
};
// Lines of text; the first starts with the callsign
export function tagLines(a, where, alt, sel) {
  const lines = [[a.id], [], [], []];
  for (const k in FIELDS) if (where[k]) { const s = FIELDS[k][2](a, alt, sel); if (s) lines[where[k] - 1].push(s); }
  return lines.filter(l => l.length).map(l => l.join(' '));
}
export const sample = where => {
  const lines = [['DAL47'], [], [], []];
  for (const k in FIELDS) if (where[k]) lines[where[k] - 1].push(FIELDS[k][1]);
  return lines.filter(l => l.length).map(l => l.join(' '));
};
export const ALARMS = { 7500: T('劫机'), 7600: T('通信失效'), 7700: T('紧急情况') };
