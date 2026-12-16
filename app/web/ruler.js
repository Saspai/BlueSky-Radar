// Distance, bearing and closest approach between two ends: aircraft, or points that do not move.
// An end is {la, lo, trk [deg], gs [kt], alt [ft], vs [fpm], goal [ft] or null where it levels off}.
const R = 3440.065, RAD = Math.PI / 180;

export function between(a, b) {
  const p = a.la * RAD, q = b.la * RAD, d = (b.lo - a.lo) * RAD;
  const h = Math.sin((q - p) / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin(d / 2) ** 2;
  const bearing = (Math.atan2(Math.sin(d) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(d)) / RAD + 360) % 360;
  return { nm: 2 * R * Math.asin(Math.min(1, Math.sqrt(h))), bearing };
}

// Both fly on along a great circle with the speed they have now
function mover(a) {
  const la = a.la * RAD, lo = a.lo * RAD, t = (a.trk || 0) * RAD, w = (a.gs || 0) / 3600 / R;
  const p = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
  const n = [-Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la)], e = [-Math.sin(lo), Math.cos(lo), 0];
  const d = n.map((v, i) => v * Math.cos(t) + e[i] * Math.sin(t));
  return s => { const c = Math.cos(w * s), k = Math.sin(w * s); return p.map((v, i) => v * c + d[i] * k); };
}
function altitude(a, s) {
  const v = (a.alt || 0) + (a.vs || 0) / 60 * s;
  if (a.goal != null && (a.goal - a.alt) * (a.goal - v) < 0) return a.goal;
  return Math.min(Math.max(v, 0), Math.max(a.alt || 0, 45000));
}
const place = v => ({ la: Math.asin(Math.max(-1, Math.min(1, v[2]))) / RAD, lo: Math.atan2(v[1], v[0]) / RAD });

export const HORIZON = 3600;      // [s] nobody flies straight on for longer
// {t [s], nm, dalt [ft], a, b: places then, closing: whether they come closer, end: still closing at the horizon}
export function closest(a, b) {
  const p = mover(a), q = mover(b);
  const gap = s => { const u = p(s), v = q(s); return Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]); };
  let best = 0, least = gap(0);
  const step = 10;
  for (let s = step; s <= HORIZON; s += step) { const g = gap(s); if (g < least) { least = g; best = s; } }
  let lo = Math.max(0, best - step), hi = Math.min(HORIZON, best + step);
  for (let i = 0; i < 40; i++) { const m = lo + (hi - lo) / 3, n = hi - (hi - lo) / 3; if (gap(m) < gap(n)) hi = n; else lo = m; }
  const t = (lo + hi) / 2, u = place(p(t)), v = place(q(t));
  return { t, nm: 2 * R * Math.asin(Math.min(1, gap(t) / 2)), dalt: Math.abs(altitude(a, t) - altitude(b, t)), a: { ...u, alt: altitude(a, t) }, b: { ...v, alt: altitude(b, t) },
    closing: t > 1, end: t > HORIZON - 1, steady: Math.abs(gap(60) - gap(0)) * R < 0.05 };
}
// Angle between two tracks, 0 (same way) to 180 (head-on)
export const crossing = (a, b) => Math.abs(((a.trk - b.trk + 540) % 360) - 180);
