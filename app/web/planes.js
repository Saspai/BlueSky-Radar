// Aircraft built from their real dimensions: an outline for the flat map, and a solid
// model for the 3D view, drawn with WebGL into a canvas of its own.
// Model axes: x to the right wing, y to the nose, z up; metres, (0,0,0) in the middle.

// [type designators, length, span, body diameter, sweep in degrees, engines, extras]
// Engines: u under the wing, r at the tail, t under the wing and one in the fin, p propellers, j inside, 0 none.
// Extras: T high tail, H high wing, W winglets, D two decks, B hump (747), n large engines,
//         V two fins, R rotor, Q drone, X delta wing. Designators like EA32 are from the BlueSky scenarios.
const TABLE = [
  ['A318', 31.4, 34.1, 3.95, 25, 'u2', 'W'], ['A319', 33.8, 35.8, 3.95, 25, 'u2', 'W'], ['A19N', 33.8, 35.8, 3.95, 25, 'u2', 'Wn'],
  ['A320|EA32|A32', 37.6, 35.8, 3.95, 25, 'u2', 'W'], ['A20N', 37.6, 35.8, 3.95, 25, 'u2', 'Wn'],
  ['A321', 44.5, 35.8, 3.95, 25, 'u2', 'W'], ['A21N', 44.5, 35.8, 3.95, 25, 'u2', 'Wn'],
  ['BCS1|A221', 35, 35.1, 3.7, 25, 'u2', 'Wn'], ['BCS3|A223', 38.7, 35.1, 3.7, 25, 'u2', 'Wn'],
  ['A30.|A3ST|EA30', 54.1, 44.8, 5.64, 28, 'u2'], ['A310|EA31', 46.7, 43.9, 5.64, 28, 'u2', 'W'],
  ['A332|A337', 58.8, 60.3, 5.64, 30, 'u2', 'W'], ['A333|EA33|A330', 63.7, 60.3, 5.64, 30, 'u2', 'W'], ['A338', 58.8, 64, 5.64, 30, 'u2', 'Wn'], ['A339', 63.7, 64, 5.64, 30, 'u2', 'Wn'],
  ['A342', 59.4, 60.3, 5.64, 30, 'u4', 'W'], ['A343|EA34|A340', 63.7, 60.3, 5.64, 30, 'u4', 'W'], ['A345', 67.9, 63.5, 5.64, 31, 'u4', 'W'], ['A346', 75.3, 63.5, 5.64, 31, 'u4', 'W'],
  ['A359|A350', 66.8, 64.8, 5.96, 32, 'u2', 'Wn'], ['A35K', 73.8, 64.8, 5.96, 32, 'u2', 'Wn'], ['A38.', 72.7, 79.8, 7.14, 33.5, 'u4', 'D'],
  ['B70.|K35.|C135|E3..|B720', 44, 41, 3.76, 35, 'u4'], ['B71.', 37.8, 28.5, 3.4, 24.5, 'r2', 'T'], ['B72.', 46.7, 32.9, 3.76, 32, 'r3', 'T'],
  ['B731|B732', 30.5, 28.4, 3.76, 25, 'u2'], ['B733', 33.4, 28.9, 3.76, 25, 'u2'], ['B734', 36.5, 28.9, 3.76, 25, 'u2'], ['B735|B736', 31.1, 31, 3.76, 25, 'u2'],
  ['B737|B73S', 33.6, 35.8, 3.76, 25, 'u2', 'W'], ['B738|B73.', 39.5, 35.8, 3.76, 25, 'u2', 'W'], ['B739', 42.1, 35.8, 3.76, 25, 'u2', 'W'],
  ['B37M', 35.6, 35.9, 3.76, 25, 'u2', 'Wn'], ['B38M', 39.5, 35.9, 3.76, 25, 'u2', 'Wn'], ['B39M|B3XM', 43, 35.9, 3.76, 25, 'u2', 'Wn'],
  ['B748', 76.3, 68.4, 6.5, 37.5, 'u4', 'Bn'], ['B74S', 56.3, 59.6, 6.5, 37.5, 'u4', 'B'], ['B741|B742|B743', 70.6, 59.6, 6.5, 37.5, 'u4', 'B'], ['B74.|BLCF', 70.7, 64.4, 6.5, 37.5, 'u4', 'BW'],
  ['B753', 54.5, 38, 3.76, 25, 'u2'], ['B75.', 47.3, 38, 3.76, 25, 'u2', 'W'], ['B762', 48.5, 47.6, 5.03, 31.5, 'u2'], ['B764', 61.4, 51.9, 5.03, 31.5, 'u2'], ['B76.|K46', 54.9, 47.6, 5.03, 31.5, 'u2', 'W'],
  ['B772', 63.7, 60.9, 6.2, 31.6, 'u2', 'n'], ['B77L', 63.7, 64.8, 6.2, 31.6, 'u2', 'n'], ['B773', 73.9, 60.9, 6.2, 31.6, 'u2', 'n'], ['B77W', 73.9, 64.8, 6.2, 31.6, 'u2', 'n'], ['B77.', 63.7, 60.9, 6.2, 31.6, 'u2', 'n'], ['B779', 76.7, 71.8, 6.2, 31.6, 'u2', 'n'],
  ['B788|B787', 56.7, 60.1, 5.8, 32.2, 'u2', 'n'], ['B789', 62.8, 60.1, 5.8, 32.2, 'u2', 'n'], ['B78X', 68.3, 60.1, 5.8, 32.2, 'u2', 'n'],
  ['C919', 38.9, 35.8, 3.96, 25, 'u2', 'Wn'], ['AJ27|C909', 33.5, 27.3, 3.3, 25, 'r2', 'TW'], ['MC23', 42.2, 35.9, 4.06, 25, 'u2', 'n'], ['T204|T214', 46, 42, 3.8, 28, 'u2', 'W'], ['T154', 48, 37.6, 3.8, 35, 'r3', 'T'],
  ['B52.?', 48.5, 56.4, 3.8, 35, 'u4', 'H'], ['IL96|IL86', 55.3, 60.1, 6.08, 30, 'u4', 'W'], ['IL62', 53.1, 43.2, 3.8, 32.5, 'r4', 'T'], ['SU95|SU75', 29.9, 27.8, 3.4, 25, 'u2'],
  ['MD11', 61.6, 51.7, 6.02, 35, 't', 'W'], ['DC10|K10', 55.5, 50.4, 6.02, 35, 't'], ['L101', 54.2, 47.3, 5.97, 35, 't'], ['DC8.', 45.9, 43.4, 3.7, 30, 'u4'],
  ['MD9.', 46.5, 32.9, 3.4, 24.5, 'r2', 'T'], ['MD8.', 45, 32.9, 3.4, 24.5, 'r2', 'T'], ['DC9.?|DC93', 36.4, 28.5, 3.4, 24, 'r2', 'T'],
  ['E170|E70', 29.9, 26, 3.2, 26, 'u2', 'W'], ['E75.|E175', 31.7, 28.7, 3.2, 26, 'u2', 'W'], ['E190|E90', 36.2, 28.7, 3.2, 26, 'u2', 'W'], ['E195', 38.7, 28.7, 3.2, 26, 'u2', 'W'], ['E290', 36.2, 33.7, 3.2, 26, 'u2', 'n'], ['E295', 41.5, 35.1, 3.2, 26, 'u2', 'n'],
  ['E135|E35L|E13.', 26.3, 20, 2.28, 22.7, 'r2', 'T'], ['E145|E45.|E14.', 29.9, 20, 2.28, 22.7, 'r2', 'T'],
  ['CRJ1|CRJ2|CRJ', 26.8, 21.2, 2.7, 25, 'r2', 'TW'], ['CRJ7', 32.5, 23.2, 2.7, 26, 'r2', 'TW'], ['CRJ9', 36.4, 24.9, 2.7, 26, 'r2', 'TW'], ['CRJX', 39.1, 26.2, 2.7, 26, 'r2', 'TW'],
  ['F100|FK10', 35.5, 28.1, 3.3, 17.5, 'r2', 'T'], ['F70|FK70', 30.9, 28.1, 3.3, 17.5, 'r2', 'T'], ['F28|FK28', 29.6, 25.1, 3.3, 16, 'r2', 'T'],
  ['B461|B462|B463|BA46|B46.|RJ..|RJ1H', 28.6, 26.3, 3.56, 15, 'u4', 'TH'],
  ['AT4.', 22.7, 24.6, 2.87, 2, 'p2', 'TH'], ['AT7.|MA60|AT8.', 27.2, 27.1, 2.87, 2, 'p2', 'TH'], ['DH8A|DH8B|DH8', 22.3, 25.9, 2.7, 2, 'p2', 'TH'], ['DH8C', 25.7, 27.4, 2.7, 2, 'p2', 'TH'], ['DH8D', 32.8, 28.4, 2.7, 2, 'p2', 'TH'],
  ['F50|FK50|F27', 25.3, 29, 2.7, 2, 'p2', 'H'], ['SF34|SB20', 19.7, 21.4, 2.3, 4, 'p2'], ['JS31|JS32|JS41|SW4|E120|B190', 18, 18, 2, 3, 'p2', 'T'], ['D228|DHC6|L410|Y12|AN28|SC7|C212', 15.6, 18.5, 1.9, 0, 'p2', 'H'], ['D328|J328', 21.3, 21, 2.4, 2, 'p2', 'TH'],
  ['AN2[46]|AN3.|AN14', 23.8, 29.2, 2.9, 4, 'p2', 'H'], ['C130|C30J|AN12|Y8|L382', 31, 40, 4.3, 2, 'p4', 'H'], ['A400', 45.1, 42.4, 5.6, 15, 'p4', 'TH'], ['P3|IL18|L188', 35, 33, 3.5, 3, 'p4'], ['C295|CN35|C27.|G222', 24, 26.5, 2.9, 2, 'p2', 'H'],
  ['IL76|A50|Y20|C141', 46.6, 50.5, 4.8, 25, 'u4', 'TH'], ['A124|A225|AN22', 69, 73.3, 7.3, 30, 'u4', 'H'], ['C17', 53, 51.8, 6.8, 25, 'u4', 'THW'], ['C5M?', 75.3, 67.9, 7.6, 25, 'u4', 'TH'], ['A148|A158|A178', 29.1, 28.9, 3.35, 25, 'u2', 'TH'],
  ['GLF[456]|GL[57]T|GLEX|GA[5678]C|G280|GALX', 29.5, 28.6, 2.6, 33, 'r2', 'TW'], ['CL[36].|F2TH|FA20|FA10|E550|E545|C750|C700|H25.|HA4T|GLF[23]|ASTR|G150|C68.|LJ[4567].', 19.5, 19.5, 2.3, 27, 'r2', 'TW'],
  ['FA[5678]X|F900|FA50|FA6X|FA7X', 22.5, 24.5, 2.5, 30, 'r3', 'TW'], ['LJ[23].|LJ', 14.8, 12, 1.6, 13, 'r2', 'T'], ['C2[56].|C5[0156].|C55.|C56X|C650|C51.|E5[05]P|PC24|PRM1|BE40|HDJT|SF50|EA50|MU30|FA', 14.5, 15.5, 1.7, 8, 'r2', 'T'],
  ['C208|C08T|PC6T|KODI|DHC[23]', 12.7, 15.9, 1.7, 0, 'p1', 'H'], ['PC12', 14.4, 16.3, 1.6, 3, 'p1', 'TW'], ['TBM.|PC7|PC21|PC9|P46T|PA46|P46.|EPIC', 10.4, 12.8, 1.4, 2, 'p1'],
  ['BE20|B350|BE30|BE10|BE9.|BE99|P180', 13.5, 16.8, 1.5, 4, 'p2', 'T'], ['BE5.|BE76|PA3.|PA44|PA27|C3[1-4].|C4[0-4].|DA42|DA62|P68|AC..|PA23|P06T', 9.6, 12, 1.4, 2, 'p2'],
  ['C1[5-9].|C20.|C21.|C72R|C82.|AA5|BL8|J3|PA18|HUSK|CH7.|MAUL|M7|C42|P92|A22', 8.4, 11, 1.2, 0, 'p1', 'H'], ['P28.|PA2.|SR2.|S22T|DA40|DA20|DV20|BE3.|BE23|M20.|RV..?|AA1|TB..|DR40|G115|GA8|PA32|P32.|PA24|COL.|LNC.|BE33|Z42|AQUI|SIRA', 8, 11, 1.2, 1, 'p1'],
  ['GLID|AS[2W].|DG..|LS..?|VENT|ARCU|DISC|NIMB|ASK.|S10S|S12', 7, 17, 0.7, 0, '0', 'T'],
  ['EUFI|RFAL|MIR2|J10|JAS39|GRIP', 15.6, 11, 1.8, 50, 'j', 'X'], ['F16|F35|T38|F5|HAWK|M346|L39|T50|A4|AJET|M339|ALPH', 14.5, 10, 1.7, 38, 'j'], ['F15|F18.?|F22|SU..|MG..|TOR|F14|A10', 18.5, 13, 2.2, 40, 'j', 'V'],
  ['EC..|AS[356].|H\\d..?|R22|R44|R66|S76|S92|S61|S64|B06.?|B[24][0-9T].?|A1[0136]9|AW\\d*|UH.*|MI..?|NH90|LYNX|GAZL|EH10|PUMA|TIGR|AH\\d*|CH\\d\\d|MD[56].|BK17|B105|KA..|V22|EXPL|G2CA|EN..|ALO.', 11, 11.5, 2, 0, '0', 'R'],
  ['MAVIC.*|MNET.*|PHAN.*|AMZN.*|HORSE.*|MTRX.*|M600.*|Q.*|DRON|UAV', 1.2, 1.2, 0.35, 0, '0', 'Q'],
].map(([re, len, span, dia, sweep, eng, extra = '']) => ({ re: new RegExp(`^(?:${re})$`, 'i'), key: re, len, span, dia, sweep, eng, extra }));

const pick = code => TABLE.find(t => t.re.test(code));
const A320 = pick('A320');
// ADS-B emitter categories, for aircraft that do not tell their type
const CATEGORY = { A1: 'P28A', A2: 'C56X', A3: 'A320', A4: 'B752', A5: 'A333', A6: 'F16', A7: 'EC35', B1: 'GLID', B4: 'C42', B6: 'DRON' };
export function planeOf(code, cat, like) {
  const t = pick(code || '') || pick(CATEGORY[cat] || '') || pick(like || '') || A320;
  t.scale ??= Math.max(0.62, Math.min(1.42, Math.sqrt(Math.max(t.len, t.span) / 37.6)));
  return t;
}

// ---- geometry shared by the outline and the model. fat: thicker than real, small icons need it
function layout(t, fat) {
  const has = c => t.extra.includes(c), L = t.len, half = t.span / 2, r = t.dia / 2 * fat, kind = t.eng[0], jet = 'urtj'.includes(kind);
  const out = { L, half, r, kind, has, surfaces: [], pods: [], props: [] }, big = L / 2;
  const tan = Math.tan(t.sweep * Math.PI / 180);
  if (has('R') || has('Q')) return out;
  const taper = has('X') ? 0.08 : jet ? 0.26 : 0.55, ratio = has('X') ? 2.6 : kind === 'j' ? 3.4 : kind === '0' ? 21 : jet ? 9.3 : kind === 'p' && t.span > 16 ? 11 : 7.6;
  const mean = t.span / ratio * (1 + (fat - 1) * 0.8), root = 2 * mean / (1 + taper), tip = root * taper;
  const at = kind === 'r' ? 0.555 : kind === 'j' ? 0.56 : kind === 'p' && t.eng === 'p1' ? 0.36 : kind === '0' ? 0.36 : 0.46;
  const front = big - L * at + half * 0.4 * tan + mean * 0.3;           // leading edge at the centre line
  const wz = has('H') ? r * 0.85 : -r * 0.5, up = has('H') ? (jet ? -0.04 : 0.01) : kind === 'j' ? 0 : 0.095;
  const lead = x => front - x * tan, high = x => wz + x * up;
  // Surface: root and tip as [x, y of the leading edge, z, chord]
  const wing = { mat: 1, a: [0, front, wz, root], b: [half, lead(half), high(half), tip], thick: 0.11, pair: true };
  out.surfaces.push(wing);
  if (has('W')) { const h = t.span * 0.045; out.surfaces.push({ mat: 1, a: [half, lead(half), high(half), tip], b: [half + h * 0.35, lead(half) - h * 0.8, high(half) + h, tip * 0.45], thick: 0.09, pair: true, small: true }); }
  const fin = t.span * (kind === '0' ? 0.085 : kind === 'j' ? 0.24 : jet ? 0.165 : t.span > 16 ? 0.17 : 0.14), end = -big, fr = fin * (jet ? 1.05 : 0.85), slope = jet ? 0.85 : 0.5;
  const fy = end + fr * 1.12, fz = r * 0.55;
  if (has('V')) out.surfaces.push({ mat: 2, a: [r * 0.9, fy + fin * 0.3, r * 0.4, fr], b: [r * 1.5, fy - fin * 0.5, r * 0.4 + fin, fr * 0.4], thick: 0.08, pair: true, flat: true });
  else out.surfaces.push({ mat: 2, a: [0, fy, fz, fr], b: [0, fy - fin * slope, fz + fin, fr * 0.42], thick: 0.1, flat: true });
  if (!has('X')) {
    const hs = t.span * (kind === '0' ? 0.09 : kind === 'j' ? 0.3 : jet ? 0.18 : 0.17), hc = hs * (jet ? 0.62 : 0.5) * (1 + (fat - 1) * 0.6);
    const hy = has('T') ? fy - fin * slope + hc * 0.15 : end + hc * 1.25 + (jet ? L * 0.02 : 0), hz = has('T') ? fz + fin : r * 0.35;
    out.surfaces.push({ mat: 1, a: [0, hy, hz, hc], b: [hs, hy - hs * (jet ? Math.max(0.5, tan * 1.1) : 0.12), hz + (has('T') ? 0 : hs * 0.08), hc * 0.42], thick: 0.1, pair: true });
  }
  // Engines: [x, y of the front, z, radius, length]
  const n = +t.eng[1] || 0, er = t.dia * (has('n') ? 0.31 : n === 4 ? 0.23 : 0.25) * fat;
  const under = x => { const len = er * 3.6, side = has('H') ? -1.05 : -1.15; out.pods.push([x, lead(x) + len * 0.62, high(x) + er * side, er, len, true]); };
  if (kind === 'u') { if (n === 4) { under(half * 0.36); under(half * 0.64); } else under(Math.max(half * 0.32, r + er * 1.15)); }
  if (kind === 't') under(half * 0.33);
  if (kind === 'r') { const len = er * 4.4; out.pods.push([r + er * 1.05, end + L * 0.3, r * 0.25, er, len, true]); if (n === 4) out.pods.push([r + er * 3.1, end + L * 0.3, r * 0.25, er, len, true]); }
  if (kind === 't' || t.eng === 'r3') out.pods.push([0, end + fr * 1.15, r * 1.15, er * 0.95, fr * 1.2, false]);
  if (kind === 'p') {
    const pr = t.span * (n === 1 ? 0.095 : n === 4 ? 0.055 : 0.068), nr = Math.max(t.dia * 0.16 * fat, pr * 0.22);
    if (n === 1) out.props.push([0, big * 1.005, 0, pr]);
    else for (const x of n === 4 ? [half * 0.28, half * 0.56] : [Math.max(half * 0.28, pr + r * 1.08)]) {
      const len = root * 1.25, y = lead(x) + len * 0.45; out.pods.push([x, y, high(x) - nr * (has('H') ? 0.6 : 0), nr, len, true]); out.props.push([x, y * 1.0 + 0.02 * L, high(x) - nr * (has('H') ? 0.6 : 0), pr, true]);
    }
  }
  return out;
}
// Body sections from nose to tail: [y, half width, half height, centre height]
function body(t, g) {
  const { L, r, has } = g, d = 2 * r, big = L / 2, kind = g.kind, small = t.dia < 1.5, nose = has('R') ? 0 : kind === 'j' ? 3.2 : kind === 'p' && t.eng === 'p1' ? 0.75 : 1.45, tail = Math.min(kind === 'j' ? 2 : 3.1 * d, L * (small ? 0.62 : 0.36));
  const N = nose * d, tall = has('D') ? 1.22 : 1;
  const s = [[big, 0.07, 0.07, -0.12], [big - N * 0.1, 0.36, 0.34, -0.1], [big - N * 0.32, 0.66, 0.62, -0.06], [big - N * 0.62, 0.88, 0.88, -0.02], [big - N, 1, tall, 0]];
  if (has('B')) { s[3] = [big - N * 0.62, 0.9, 1.1, 0.16]; s[4] = [big - N, 1, 1.3, 0.24]; s.push([big - L * 0.3, 1, 1.28, 0.22], [big - L * 0.38, 1, 1, 0]); }
  const end = kind === 'j' ? 0.62 : 0.14;
  s.push([tail - big, 1, tall, 0], [tail * 0.5 - big, kind === 'j' ? 0.9 : 0.66, (kind === 'j' ? 0.85 : 0.68) * tall, kind === 'j' ? 0 : 0.26], [tail * 0.18 - big, (0.34 + end) / 1.5, (0.36 + end) / 1.5, kind === 'j' ? 0 : 0.5], [-big, end, end, kind === 'j' ? 0 : 0.6]);
  return s.map(([y, w, h, z]) => [y, w * r, h * r, z * r]);
}

// ---- flat icon: nose up in a 32x32 box like an SVG, every part with the same winding
const outlines = new Map();
export function outline(t) {
  let p = outlines.get(t.key); if (p) return p;
  const g = layout(t, t.dia / t.len < 0.1 ? 1.4 : 1.22), k = 28.5 / Math.max(t.len, t.span), parts = [];
  const poly = pts => { let a = 0; pts.forEach(([x, y], i) => { const [u, v] = pts[(i + 1) % pts.length]; a += x * v - u * y; }); parts.push(a < 0 ? pts.reverse() : pts); };
  const both = pts => { poly(pts); poly(pts.map(([x, y]) => [-x, y])); };
  const round = (x, y, r) => poly(Array.from({ length: 14 }, (_, i) => [x + r * Math.cos(i * Math.PI / 7), y + r * Math.sin(i * Math.PI / 7)]));
  const bar = (x, y, dx, dy, w) => { const l = Math.hypot(dx, dy), u = -dy / l * w, v = dx / l * w; poly([[x - dx + u, y - dy + v], [x + dx + u, y + dy + v], [x + dx - u, y + dy - v], [x - dx - u, y - dy - v]]); };
  if (g.has('Q')) { const a = t.span * 0.34; bar(0, 0, a, a, 0.05); bar(0, 0, a, -a, 0.05); round(0, 0, 0.2); for (const x of [-a, a]) for (const y of [-a, a]) round(x, y, 0.2); }
  else if (g.has('R')) { const w = t.span / 2, y = 1.2; poly([[0, 5], [1.1, 3.9], [1.35, 2], [1, -0.4], [0.35, -1.6], [0.3, -5.6], [-0.3, -5.6], [-0.35, -1.6], [-1, -0.4], [-1.35, 2], [-1.1, 3.9]]); bar(0, y, w * 0.71, w * 0.71, 0.22); bar(0, y, w * 0.71, -w * 0.71, 0.22); bar(0, -5.2, 1.4, 0, 0.3); }
  else {
    const s = body(t, g); poly([...s.map(([y, w]) => [w, y]), ...s.map(([y, w]) => [-w, y]).reverse()]);
    for (const f of g.surfaces) if (f.pair && !f.small) both([[f.a[0], f.a[1]], [f.b[0], f.b[1]], [f.b[0], f.b[1] - f.b[3]], [f.a[0], f.a[1] - f.a[3]]]);
    for (const [x, y, , r, len, pair] of g.pods) (pair ? both : poly)([[x - r, y], [x + r, y], [x + r * 0.75, y - len], [x - r * 0.75, y - len]]);
    for (const [x, y, , r, pair] of g.props) for (const s of pair ? [1, -1] : [1]) bar(x * s, y, r, 0, Math.max(0.12, t.span * 0.008));
  }
  p = new Path2D(parts.map(q => 'M' + q.map(([x, y]) => `${(x * k).toFixed(2)} ${(-y * k).toFixed(2)}`).join('L') + 'Z').join(''));
  outlines.set(t.key, p); return p;
}

// ---- solid model: triangles with [position, normal, material]; size 1 = the longest side
// Materials: 0 body, 1 wing, 2 fin, 3 engine, 4 dark (windscreen, inlets), 5 propeller
function mesh(t) {
  const g = layout(t, 1.14), out = [], k = 1 / Math.max(t.len, t.span);
  const tri = (a, b, c, m, na, nb, nc) => {
    const u = b.map((v, i) => v - a[i]), v = c.map((w, i) => w - a[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; if (Math.hypot(...n) < 1e-9) return;
    for (const [p, q] of [[a, na], [b, nb], [c, nc]]) { const w = q || n, l = Math.hypot(...w) || 1; out.push(p[0] * k, p[1] * k, p[2] * k, w[0] / l, w[1] / l, w[2] / l, m); }
  };
  const quad = (a, b, c, d, m, n = []) => { tri(a, b, c, m, n[0], n[1], n[2]); tri(a, c, d, m, n[0], n[2], n[3]); };
  // Tube through sections [y, half width, half height, z], around x
  const tube = (s, x0, N, m, dark) => {
    const P = (q, i) => { const w = (i + 0.5) / N * 2 * Math.PI; return [x0 + q[1] * Math.sin(w), q[0], q[3] + q[2] * Math.cos(w)]; }, Z = i => { const w = (i + 0.5) / N * 2 * Math.PI; return [Math.sin(w), 0, Math.cos(w)]; };
    for (let j = 0; j + 1 < s.length; j++) for (let i = 0; i < N; i++) {
      const a = s[j], b = s[j + 1], tilt = (b[1] - a[1]) / Math.max(0.01, a[0] - b[0]), n0 = Z(i), n1 = Z(i + 1); n0[1] = n1[1] = tilt;
      quad(P(a, i), P(a, i + 1), P(b, i + 1), P(b, i), dark?.(j, i) ? 4 : m, [n0, n1, n1, n0]);
    }
    for (const [q, dir] of [[s[0], 1], [s.at(-1), -1]]) for (let i = 1; i + 1 < N; i++) { const n = [0, dir, 0]; tri(P(q, 0), P(q, i), P(q, i + 1), m === 3 ? 4 : m, n, n, n); }
  };
  const surface = (f, s) => {
    const sec = ([x, y, z, c]) => { const h = c * f.thick / 2, o = f.flat ? [h, 0] : [0, h]; return [[x * s, y, z], [x * s + o[0], y - c * 0.35, z + o[1]], [x * s, y - c, z], [x * s - o[0], y - c * 0.35, z - o[1]]]; };
    const A = sec(f.a), B = sec(f.b);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4, mid = f.flat ? [i < 2 ? 1 : -1, i % 3 ? -0.1 : 0.35, 0] : [0, i % 3 ? -0.06 : 0.3, i < 2 ? 1 : -1]; quad(A[i], A[j], B[j], B[i], f.mat, [mid, mid, mid, mid]); }
    quad(B[0], B[1], B[2], B[3], f.mat);
  };
  const blade = (x, y, z, r, w, axis) => { for (let i = 0; i < 2; i++) { const a = i * Math.PI / 2 + 0.6, c = Math.cos(a) * r, s = Math.sin(a) * r, u = -Math.sin(a) * w, v = Math.cos(a) * w; const q = (p, o) => axis ? [x + p, y + o, z] : [x + p, y, z + o], n = axis ? [0, 0, 1] : [0, 1, 0]; quad(q(c + u, s + v), q(-c + u, -s + v), q(-c - u, -s - v), q(c - u, s - v), 5, [n, n, n, n]); } };
  if (g.has('Q')) { const a = t.span * 0.34; tube([[0.25, 0.05, 0.04, 0], [0.15, 0.17, 0.09, 0], [-0.15, 0.17, 0.09, 0], [-0.25, 0.05, 0.04, 0]], 0, 8, 0); for (const x of [-a, a]) for (const y of [-a, a]) { quad([0, 0.04, 0], [x, y + 0.04, 0.03], [x, y - 0.04, 0.03], [0, -0.04, 0], 1); blade(x, y, 0.09, 0.26, 0.035, true); } }
  else if (g.has('R')) {
    tube([[5, 0.15, 0.15, -0.5], [4.5, 0.75, 0.7, -0.4], [3.4, 1.15, 1.15, -0.1], [1.6, 1.25, 1.35, 0], [-0.2, 0.95, 1.1, 0.2], [-1.5, 0.35, 0.4, 0.6], [-5.6, 0.16, 0.2, 0.8]], 0, 10, 0, (j, i) => j > 0 && j < 3 && (i < 3 || i > 5));
    surface({ mat: 2, a: [0, -4.5, 0.7, 1], b: [0, -5.6, 2.3, 0.6], thick: 0.15, flat: true }, 1); for (const s of [1, -1]) surface({ mat: 1, a: [0, -3.9, 0.8, 0.7], b: [1.3, -4, 0.8, 0.6], thick: 0.12 }, s);
    tube([[1.7, 0.2, 0.2, 1.6], [0.7, 0.2, 0.2, 1.6]], 0, 6, 3); blade(0, 1.2, 2, t.span / 2, 0.2, true);
    for (const x of [-1.1, 1.1]) tube([[3, 0.09, 0.09, -1.9], [-1, 0.09, 0.09, -1.9]], x, 5, 3);
  } else {
    tube(body(t, g), 0, 12, 0, (j, i) => j === 2 && (i < 2 || i > 8) && g.kind !== '0' || g.kind === '0' && j === 3 && (i < 3 || i > 8));
    for (const f of g.surfaces) { surface(f, 1); if (f.pair) surface(f, -1); }
    for (const [x, y, z, r, len, pair] of g.pods) for (const s of pair ? [1, -1] : [1]) tube([[y, r * 0.88, r * 0.88, z], [y - len * 0.2, r, r, z], [y - len * 0.6, r * 0.92, r * 0.92, z], [y - len, r * 0.5, r * 0.5, z]], x * s, 9, 3);
    for (const [x, y, z, r, pair] of g.props) for (const s of pair ? [1, -1] : [1]) blade(x * s, y, z, r, t.span * 0.006 + 0.03, false);
  }
  return out;
}

const VS = `#version 300 es
in vec3 pos; in vec3 nor; in float mat; in vec3 at; in vec3 mx; in vec3 my; in vec3 mz; in vec4 tint;
uniform vec4 view; uniform vec2 off; uniform float rim; out vec4 c;
void main() {
  vec3 p = mx * pos.x + my * pos.y + mz * pos.z;                         // pixels: right, up, towards the viewer
  vec2 s = at.xy + vec2(p.x, -p.y) + off;
  float near = rim > 0.5 ? -0.49 : clamp(p.z / length(mx), -0.48, 0.48);
  gl_Position = vec4(s.x * view.x - 1.0, 1.0 - s.y * view.y, 1.0 - 2.0 * (at.z + near) * view.z, 1.0);
  if (rim > 0.5) { c = vec4(0.04, 0.055, 0.08, 0.85 * tint.a); return; }
  vec3 n = normalize(mx * nor.x + my * nor.y + mz * nor.z); if (mat > 4.5 && n.z < 0.0) n = -n;
  float light = 0.5 + 0.55 * max(0.0, dot(n, normalize(vec3(-0.35, 0.8, 0.5)))) + 0.16 * max(0.0, n.z);
  vec3 k = tint.rgb;
  if (mat < 0.5) k = mix(k, vec3(1.0), 0.3); else if (mat < 1.5) k *= 0.97; else if (mat < 2.5) k *= 1.0; else if (mat < 3.5) k *= 0.72; else if (mat < 4.5) k = vec3(0.07, 0.1, 0.14); else k = mix(k, vec3(1.0), 0.5);
  c = vec4(min(k * light, 1.0), tint.a);
}`;
const FS = `#version 300 es
precision mediump float; in vec4 c; out vec4 o; void main() { o = vec4(c.rgb * c.a, c.a); }`;
const STRIDE = 16;       // numbers per aircraft: place 3, axes 9, colour 4

export class Planes {
  constructor() {
    this.canvas = document.createElement('canvas'); this.models = new Map(); this.lost = false;
    this.canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    this.canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.models.clear(); this.setup(); });
    this.setup();
  }
  setup() {
    const gl = this.gl = this.canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true }); if (!gl) return;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error(gl.getShaderInfoLog(s)); return s; };
    const p = this.prog = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    ['pos', 'nor', 'mat', 'at', 'mx', 'my', 'mz', 'tint'].forEach((n, i) => gl.bindAttribLocation(p, i, n)); gl.linkProgram(p);
    this.u = Object.fromEntries(['view', 'off', 'rim'].map(n => [n, gl.getUniformLocation(p, n)])); this.inst = gl.createBuffer();
  }
  get ready() { return !!this.gl && !this.lost; }
  model(t) {
    let m = this.models.get(t.key); if (m) return m;
    const gl = this.gl, data = new Float32Array(mesh(t)), vao = gl.createVertexArray(), buf = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    [[0, 3, 0], [1, 3, 12], [2, 1, 24]].forEach(([i, n, o]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 28, o); });
    for (let i = 3; i < 8; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, 1); }
    m = { vao, n: data.length / 7 }; this.models.set(t.key, m); return m;
  }
  // list, far to near: {t, x, y, size, frame, dir, pitch, bank, rgb, alpha}; frame: screen vectors of east, north and up
  render(list, W, H, dpr) {
    const gl = this.gl, w = Math.round(W * dpr), h = Math.round(H * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const groups = new Map(); list.forEach((a, i) => { let g = groups.get(a.t); if (!g) groups.set(a.t, g = []); g.push([a, i + 1]); });
    const data = new Float32Array(list.length * STRIDE), draws = []; let o = 0;
    for (const [t, rows] of groups) {
      draws.push([this.model(t), o, rows.length]);
      for (const [a, rank] of rows) {
        const f = a.frame, r1 = [f[0], f[2], f[4]], r2 = [-f[1], -f[3], -f[5]];                // right and up on the screen, in east, north, up
        const r3 = [r1[1] * r2[2] - r1[2] * r2[1], r1[2] * r2[0] - r1[0] * r2[2], r1[0] * r2[1] - r1[1] * r2[0]];
        const sh = Math.sin(a.dir), ch = Math.cos(a.dir), sp = Math.sin(a.pitch), cp = Math.cos(a.pitch), sb = Math.sin(a.bank), cb = Math.cos(a.bank);
        const F = [sh * cp, ch * cp, sp], R0 = [ch, -sh, 0], U0 = [-sh * sp, -ch * sp, cp];
        const R = R0.map((v, i) => v * cb - U0[i] * sb), U = U0.map((v, i) => v * cb + R0[i] * sb);
        data.set([a.x, a.y, rank], o * STRIDE);
        [R, F, U].forEach((v, i) => data.set([r1, r2, r3].map(r => (r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) * a.size), o * STRIDE + 3 + 3 * i));
        data.set([a.rgb[0] / 255, a.rgb[1] / 255, a.rgb[2] / 255, a.alpha ?? 1], o * STRIDE + 12); o++;
      }
    }
    gl.useProgram(this.prog); gl.bindBuffer(gl.ARRAY_BUFFER, this.inst); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.uniform4f(this.u.view, 2 / W, 2 / H, 1 / (list.length + 2), 0);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const pass = () => { for (const [m, from, n] of draws) {
      gl.bindVertexArray(m.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
      [[3, 3, 0], [4, 3, 3], [5, 3, 6], [6, 3, 9], [7, 4, 12]].forEach(([i, c, at]) => gl.vertexAttribPointer(i, c, gl.FLOAT, false, STRIDE * 4, (from * STRIDE + at) * 4));
      gl.drawArraysInstanced(gl.TRIANGLES, 0, m.n, n);
    } };
    gl.uniform1f(this.u.rim, 1);
    for (const [x, y] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-0.7, -0.7], [0.7, 0.7]]) { gl.uniform2f(this.u.off, x, y); pass(); }
    gl.uniform1f(this.u.rim, 0); gl.uniform2f(this.u.off, 0, 0); pass(); gl.bindVertexArray(null);
    return this.canvas;
  }
}
