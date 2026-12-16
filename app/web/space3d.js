// Airspace volumes as a WebGL layer of the map, and the projection of points at an altitude.
// Positions are Web Mercator [0..1]; heights are multiplied by the vertical exaggeration.

const CIRC = 2 * Math.PI * 6371008.8, FT = 0.3048;
export const CEILING = 46000;                 // ft; areas without an upper limit are drawn up to here
const mx = lon => lon / 360 + 0.5;
const my = lat => 0.5 - Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * Math.PI / 360)) / (2 * Math.PI);
const mz = (ft, lat) => ft * FT / (CIRC * Math.cos(lat * Math.PI / 180));

// Ear clipping; returns corner numbers of triangles
function triangulate(p) {
  const n = p.length / 2, out = []; if (n < 3) return out;
  let area = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) area += p[2 * j] * p[2 * i + 1] - p[2 * i] * p[2 * j + 1];
  const ring = [...Array(n).keys()]; if (area < 0) ring.reverse();
  const turn = (a, b, c) => (p[2 * b] - p[2 * a]) * (p[2 * c + 1] - p[2 * a + 1]) - (p[2 * b + 1] - p[2 * a + 1]) * (p[2 * c] - p[2 * a]);
  let i = 0, fails = 0;
  while (ring.length > 3 && fails <= ring.length) {
    const m = ring.length, a = ring[(i + m - 1) % m], b = ring[i % m], c = ring[(i + 1) % m], t = turn(a, b, c);
    let ear = t > 0;
    if (ear) for (const q of ring) {
      if (q === a || q === b || q === c) continue;
      if (turn(a, b, q) >= 0 && turn(b, c, q) >= 0 && turn(c, a, q) >= 0
        && !(p[2 * q] === p[2 * a] && p[2 * q + 1] === p[2 * a + 1]) && !(p[2 * q] === p[2 * c] && p[2 * q + 1] === p[2 * c + 1])) { ear = false; break; }
    }
    if (ear || t === 0) { if (ear) out.push(a, b, c); ring.splice(i % m, 1); fails = 0; i = i % m; } else { i = (i + 1) % m; fails++; }
  }
  if (ring.length === 3) out.push(...ring);
  return out;
}

function invert(m) {
  const a = [...m], inv = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], at = (r, c) => c * 4 + r;
  for (let c = 0; c < 4; c++) {
    let s = c; for (let r = c + 1; r < 4; r++) if (Math.abs(a[at(r, c)]) > Math.abs(a[at(s, c)])) s = r;
    for (let k = 0; k < 4; k++) for (const v of [a, inv]) [v[at(c, k)], v[at(s, k)]] = [v[at(s, k)], v[at(c, k)]];
    const d = a[at(c, c)]; if (!d) return null;
    for (let k = 0; k < 4; k++) { a[at(c, k)] /= d; inv[at(c, k)] /= d; }
    for (let r = 0; r < 4; r++) if (r !== c) { const f = a[at(r, c)]; if (f) for (let k = 0; k < 4; k++) { a[at(r, k)] -= f * a[at(c, k)]; inv[at(r, k)] -= f * inv[at(c, k)]; } }
  }
  return inv;
}

export const inside = (p, lon, lat) => {       // p: flat ring of lon, lat
  let hit = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
    if ((p[i + 1] > lat) !== (p[j + 1] > lat) && lon < (p[j] - p[i]) * (lat - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) hit = !hit;
  return hit;
};

const VS = `#version 300 es
in vec3 pos; in vec4 color; uniform mat4 m; out vec4 c;
void main() { gl_Position = m * vec4(pos, 1.0); c = color; }`;
const FS = `#version 300 es
precision mediump float; in vec4 c; out vec4 o;
void main() { o = vec4(c.rgb * c.a, c.a); }`;

export class Space {
  constructor(map) { this.map = map; this.k = 0; this.matrix = null; this.shapes = new Map(); this.list = []; this.data = null; this.fresh = false; }

  layer() {
    const self = this;
    return {
      id: 'space', type: 'custom', renderingMode: '3d',
      onAdd(map, gl) {
        const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
        const prog = gl.createProgram();
        gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
        gl.bindAttribLocation(prog, 0, 'pos'); gl.bindAttribLocation(prog, 1, 'color'); gl.linkProgram(prog);
        const part = () => {
          const vao = gl.createVertexArray(), buf = gl.createBuffer();
          gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
          gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 16, 12);
          gl.bindVertexArray(null);
          return { vao, buf, n: 0 };
        };
        self.gl = { prog, u: gl.getUniformLocation(prog, 'm'), faces: part(), lines: part() }; self.fresh = true;
      },
      onRemove(map, gl) { const g = self.gl; if (g) { gl.deleteProgram(g.prog); for (const p of [g.faces, g.lines]) { gl.deleteBuffer(p.buf); gl.deleteVertexArray(p.vao); } } self.gl = null; },
      render(gl, args) {
        const m = self.matrix = Float64Array.from(args.defaultProjectionData.mainMatrix), g = self.gl, d = self.data;
        if (!d || !g) return;
        if (self.fresh) {
          for (const part of ['faces', 'lines']) { gl.bindBuffer(gl.ARRAY_BUFFER, g[part].buf); gl.bufferData(gl.ARRAY_BUFFER, d[part], gl.STATIC_DRAW); g[part].n = d[part].byteLength / 16; }
          self.fresh = false;
        }
        const [ox, oy] = d.origin, rel = new Float32Array(16);       // relative to the data: single precision is enough then
        for (let r = 0; r < 4; r++) { rel[r] = m[r]; rel[4 + r] = m[4 + r]; rel[8 + r] = m[8 + r] * self.k; rel[12 + r] = m[r] * ox + m[4 + r] * oy + m[12 + r]; }
        gl.useProgram(g.prog); gl.uniformMatrix4fv(g.u, false, rel);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        self.k ? gl.enable(gl.DEPTH_TEST) : gl.disable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
        gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
        for (const [p, mode] of [[g.faces, gl.TRIANGLES], [g.lines, gl.LINES]]) { gl.bindVertexArray(p.vao); gl.drawArrays(mode, 0, p.n); }
        gl.bindVertexArray(null);
      },
    };
  }

  // areas: {id, p, lo, hi, rgb, hot}
  set(areas) {
    this.list = areas; this.map.triggerRepaint();
    if (!areas.length) { this.data = null; return; }
    const ox = mx(areas[0].p[0]), oy = my(areas[0].p[1]);
    const build = fill => {
      let n = 0, f = null, b = null;
      const v = (x, y, z, c, a) => { if (f) { const i = n * 4; f[i] = x; f[i + 1] = y; f[i + 2] = z; const j = n * 16 + 12; b[j] = c[0]; b[j + 1] = c[1]; b[j + 2] = c[2]; b[j + 3] = a; } n++; };
      fill(v); const buf = new ArrayBuffer(n * 16); f = new Float32Array(buf); b = new Uint8Array(buf); n = 0; fill(v);
      return buf;
    };
    const geo = areas.map(a => {
      let s = this.shapes.get(a.id);
      if (!s || s.p !== a.p) {
        const n = a.p.length / 2, x = [], y = [], u = [], corner = [];
        for (let i = 0; i < n; i++) { x.push(mx(a.p[2 * i])); y.push(my(a.p[2 * i + 1])); u.push(mz(1, a.p[2 * i + 1])); }
        for (let i = 0; i < n; i++) {
          const h = (i + n - 1) % n, j = (i + 1) % n, t = Math.atan2(y[j] - y[i], x[j] - x[i]) - Math.atan2(y[i] - y[h], x[i] - x[h]);
          corner.push(Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) > 0.42);      // circles have no corners
        }
        s = { p: a.p, n, x, y, u, corner, tri: triangulate(x.flatMap((v, i) => [v, y[i]])) };
        if (this.shapes.size > 6000) this.shapes.clear();
        this.shapes.set(a.id, s);
      }
      return [a, s, Math.min(a.hi, CEILING)];
    });
    // Many areas behind each other must not hide the map
    const thin = Math.max(0.2, Math.min(1, Math.sqrt(12 / geo.length)));
    const faces = build(v => {
      for (const [a, s, hi] of geo) {
        const c = a.rgb, side = a.hot ? 90 : 34 * thin, cap = a.hot ? 60 : 18 * thin;
        for (const i of s.tri) v(s.x[i] - ox, s.y[i] - oy, a.lo * s.u[i], c, cap);
        for (const i of s.tri) v(s.x[i] - ox, s.y[i] - oy, hi * s.u[i], c, cap);
        for (let i = 0, j = s.n - 1; i < s.n; j = i++) {
          const q = (k, h) => v(s.x[k] - ox, s.y[k] - oy, h * s.u[k], c, side);
          q(j, a.lo); q(i, a.lo); q(i, hi); q(j, a.lo); q(i, hi); q(j, hi);
        }
      }
    });
    const lines = build(v => {
      for (const [a, s, hi] of geo) {
        const c = a.rgb, w = a.hot ? 255 : 60 + 100 * thin, q = (k, h) => v(s.x[k] - ox, s.y[k] - oy, h * s.u[k], c, w);
        for (let i = 0, j = s.n - 1; i < s.n; j = i++) { q(j, a.lo); q(i, a.lo); if (this.k) { q(j, hi); q(i, hi); if (s.corner[i]) { q(i, a.lo); q(i, hi); } } }
      }
    });
    this.data = { origin: [ox, oy], faces, lines }; this.fresh = true;
  }

  // Screen position of a point; w grows with the distance. off: behind the camera
  project(lat, lon, ft, W, H) {
    const m = this.matrix, x = mx(lon), y = my(lat), z = mz(ft, lat) * this.k;
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (w < 1e-9 || !(w > this.near())) return { x: -1e5, y: -1e5, w, off: true };
    return { x: ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) * W / 2, y: (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * H / 2, w };
  }
  near() { return this.center * 0.05; }
  aim(lat, lon) { const m = this.matrix; this.center = m[3] * mx(lon) + m[7] * my(lat) + m[15]; }     // distance of the map centre

  // How a horizontal plane at that point is seen: screen vectors for east and south, longest is 1
  plane(lat, lon, ft, W, H) {
    const d = 1e-5, dx = d * 360, p = this.project(lat, lon, ft, W, H), dy = dx * Math.cos(lat * Math.PI / 180);
    const e = this.project(lat, lon + dx, ft, W, H), s = this.project(lat - dy, lon, ft, W, H);
    let [a, b, c, f] = [e.x - p.x, e.y - p.y, s.x - p.x, s.y - p.y];
    const q = a * a + b * b + c * c + f * f, det = a * f - b * c, big = Math.sqrt((q + Math.sqrt(Math.max(0, q * q - 4 * det * det))) / 2) || 1;
    return [a / big, b / big, c / big, f / big];
  }

  // Screen vectors of east, north and up at that point, as if seen from far away. Up is not exaggerated
  frame(lat, lon, ft, W, H) {
    const d = 1e-5, dx = d * 360, c = Math.cos(lat * Math.PI / 180), p = this.project(lat, lon, ft, W, H);
    const e = this.project(lat, lon + dx, ft, W, H), n = this.project(lat + dx * c, lon, ft, W, H), u = this.project(lat, lon, ft + d / (mz(1, lat) * this.k), W, H);
    const f = [e.x - p.x, e.y - p.y, n.x - p.x, n.y - p.y, u.x - p.x, u.y - p.y], big = Math.hypot(f[0], f[2], f[4]) || 1;
    return f.map(v => v / big);
  }

  // Areas under a screen position, nearest first
  pick(px, py, W, H) {
    const inv = this.matrix && invert(this.matrix); if (!inv) return [];
    const un = z => { const v = [2 * px / W - 1, 1 - 2 * py / H, z, 1], o = [0, 1, 2, 3].map(r => inv[r] * v[0] + inv[4 + r] * v[1] + inv[8 + r] * v[2] + inv[12 + r] * v[3]); return [o[0] / o[3], o[1] / o[3], o[2] / o[3]]; };
    const A = un(-0.99), B = un(0.999), D = B.map((v, i) => v - A[i]), out = [];
    for (const a of this.list) {
      const s = this.shapes.get(a.id); if (!s) continue;
      const lo = a.lo * s.u[0] * this.k, hi = Math.min(a.hi, CEILING) * s.u[0] * this.k;
      let t0 = (hi - A[2]) / D[2], t1 = (lo - A[2]) / D[2]; if (t0 > t1) [t0, t1] = [t1, t0];
      t0 = Math.max(0, t0); t1 = Math.max(t0, t1);
      const x = A[0] + D[0] * t0, y = A[1] + D[1] * t0, ex = D[0] * (t1 - t0), ey = D[1] * (t1 - t0);
      let hit = false, best = Infinity;
      for (let i = 0, j = s.n - 1; i < s.n; j = i++) {
        if ((s.y[i] > y) !== (s.y[j] > y) && x < (s.x[j] - s.x[i]) * (y - s.y[i]) / (s.y[j] - s.y[i]) + s.x[i]) hit = !hit;
        const fx = s.x[i] - s.x[j], fy = s.y[i] - s.y[j], den = ex * fy - ey * fx; if (!den) continue;
        const u = ((s.x[j] - x) * fy - (s.y[j] - y) * fx) / den, v = ((s.x[j] - x) * ey - (s.y[j] - y) * ex) / den;
        if (u >= 0 && u <= 1 && v >= 0 && v <= 1) best = Math.min(best, u);
      }
      const t = hit ? t0 : t0 + best * (t1 - t0);
      if (Number.isFinite(t)) out.push([t, a]);
    }
    return out.sort((p, q) => p[0] - q[0] || p[1].a - q[1].a).map(o => o[1]);
  }
}
