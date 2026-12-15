// Reference data: aircraft types and silhouettes, airlines, altitude colours.
import { T } from './i18n.js';

// Silhouettes are drawn nose-up around (0,0) in a 32x32 box.
export const SHAPES = {
  jet: 'M0-14C1.3-14 2-12 2-9.5V-4L14 5V8L2 4.2V9.5L6 12.6V14.8L0 13.2-6 14.8V12.6L-2 9.5V4.2L-14 8V5L-2-4V-9.5C-2-12-1.3-14 0-14Z',
  heavy: 'M0-16C1.7-16 2.5-13.8 2.5-11V-5L6-2.3V-4.6H8.2V-.6L16 5.4V8.2L2.5 4.4V10L7 13.4V15.6L0 14-7 15.6V13.4L-2.5 10V4.4L-16 8.2V5.4L-8.2-.6V-4.6H-6V-2.3L-2.5-5V-11C-2.5-13.8-1.7-16 0-16Z',
  quad: 'M0-16C1.7-16 2.5-13.8 2.5-11V-5.4L5-3.5V-5.8H7V-2L10.3.5V-1.8H12.3V2L16 4.9V7.7L2.5 4.4V10L7 13.4V15.6L0 14-7 15.6V13.4L-2.5 10V4.4L-16 7.7V4.9L-12.3 2V-1.8H-10.3V.5L-7-2V-5.8H-5V-3.5L-2.5-5.4V-11C-2.5-13.8-1.7-16 0-16Z',
  rear: 'M0-15C1.2-15 1.9-13 1.9-10.5V-2L12.5 5V7.6L1.9 4.6V6.2H4.4V10.4H1.9L5.6 13V15L0 13.8-5.6 15V13L-1.9 10.4H-4.4V6.2H-1.9V4.6L-12.5 7.6V5L-1.9-2V-10.5C-1.9-13-1.2-15 0-15Z',
  prop: 'M0-12C1.3-12 1.9-10.5 1.9-8.5V-3.4H4.6V-6.4H7V-3.4L14-2.6V.4L1.9 1.6V8.6L5.6 10.4V12.6L0 11.8-5.6 12.6V10.4L-1.9 8.6V1.6L-14 .4V-2.6L-7-3.4V-6.4H-4.6V-3.4L-1.9-3.4V-8.5C-1.9-10.5-1.3-12 0-12Z',
  light: 'M-3.5-10H3.5V-8.8H1.5V-5H12V-1.4L1.5-.6 1 7H4.6V9.4H-4.6V7H-1L-1.5-.6-12-1.4V-5H-1.5V-8.8H-3.5Z',
  heli: 'M-1-13H1V-5.5C2.6-4.6 3-2.8 3-.8 3 1.8 2.2 3.2 1 4V11H3.4V13H-3.4V11H-1V4C-2.2 3.2-3 1.8-3-.8-3-2.8-2.6-4.6-1-5.5ZM-12-2H12V0H-12Z',
};

// [pattern, name, silhouette, scale]. First match wins; the two-letter "EAxx",
// "Fxx" and "B73x" codes are the legacy types used by the BlueSky scenarios.
const TYPES = [
  [/^A38/, '空客 A380', 'quad', 1.25],
  [/^(A34|EA34)/, '空客 A340', 'quad', 1.15],
  [/^(A33|EA33)/, '空客 A330', 'heavy', 1.1],
  [/^A35/, '空客 A350', 'heavy', 1.12],
  [/^(A30|EA30)/, '空客 A300', 'heavy', 1.05],
  [/^(A31\d?|EA31)$/, null, 'jet', 1],
  [/^(A32|A2|EA32)/, '空客 A320 系列', 'jet', 1],
  [/^(A1|A19N|BCS)/, '空客小型客机', 'jet', 0.95],
  [/^(B74|B747)/, '波音 747', 'quad', 1.2],
  [/^(B77|B777)/, '波音 777', 'heavy', 1.15],
  [/^(B78|B787)/, '波音 787', 'heavy', 1.12],
  [/^(B76|B767)/, '波音 767', 'heavy', 1.05],
  [/^(B75|B757)/, '波音 757', 'jet', 1.05],
  [/^(B73|B3\dM)/, '波音 737', 'jet', 1],
  [/^B72/, '波音 727', 'rear', 1],
  [/^B71/, '波音 717', 'rear', 0.95],
  [/^(MD11|DC10)/, '麦道 MD-11 / DC-10', 'heavy', 1.1],
  [/^MD/, '麦道 MD-80 / 90', 'rear', 1],
  [/^DC9/, '麦道 DC-9', 'rear', 0.95],
  [/^(BA46|B46|RJ\d)/, 'BAe 146 / Avro RJ', 'jet', 0.9],
  [/^(FK10|F100)/, '福克 100', 'rear', 0.95],
  [/^(FK70|F70)/, '福克 70', 'rear', 0.9],
  [/^(FK28|F28)/, '福克 F28', 'rear', 0.9],
  [/^(FK50|F50)/, '福克 50', 'prop', 0.9],
  [/^AT[47]/, 'ATR 42 / 72', 'prop', 0.9],
  [/^DH8/, 'Dash 8', 'prop', 0.95],
  [/^SF34/, '萨博 340', 'prop', 0.85],
  [/^D228/, '道尼尔 228', 'prop', 0.75],
  [/^(CRJ|E1[347]|E45)/, '支线喷气机', 'rear', 0.9],
  [/^E(1[79]|[27]|29)/, '巴航工业 E 系列', 'jet', 0.92],
  [/^(C5|C6|C7|LJ|GL|FA|F2TH)/, '公务机', 'rear', 0.8],
  [/^C1[5-8]/, '塞斯纳轻型飞机', 'light', 0.75],
  [/^(EC|AS|H\d|R22|R44|S76|B06)/, '直升机', 'heli', 0.85],
  [/^(M600|MAVIC|MNET|PHAN|AMZN|HORSE|MTRX)/i, '无人机', 'heli', 0.6],
];

const typeCache = new Map();
export function typeInfo(code) {
  let info = typeCache.get(code);
  if (!info) {
    const hit = TYPES.find(([re]) => re.test(code.toUpperCase()));
    info = hit ? { name: hit[1], shape: hit[2], scale: hit[3] } : { name: null, shape: 'jet', scale: 0.95 };
    if (code.toUpperCase() === 'EA31' || code.toUpperCase() === 'A310') info = { name: '空客 A310', shape: 'heavy', scale: 1 };
    else if (/^A31/i.test(code)) info.name = '空客 A320 系列';
    if (info.name) info.name = T(info.name);
    typeCache.set(code, info);
  }
  return info;
}

const AIRLINES = {
  AF: '法国航空', AFR: '法国航空', AY: '芬兰航空', FIN: '芬兰航空', AZ: '意大利航空',
  BA: '英国航空', BAW: '英国航空', CA: '中国国际航空', CCA: '中国国际航空', CI: '中华航空',
  CX: '国泰航空', CPA: '国泰航空', CY: '塞浦路斯航空', CZ: '中国南方航空', CSN: '中国南方航空',
  DL: '达美航空', DAL: '达美航空', EK: '阿联酋航空', UAE: '阿联酋航空', EL: null,
  EXY: '南非快运', EZY: '易捷航空', FR: '瑞安航空', RYR: '瑞安航空', HV: '泛航航空', TRA: '泛航航空',
  IB: '伊比利亚航空', IBE: '伊比利亚航空', IR: '伊朗航空', JL: '日本航空', JAL: '日本航空',
  JU: '塞尔维亚航空', KE: '大韩航空', KAL: '大韩航空', KL: '荷兰皇家航空', KLM: '荷兰皇家航空',
  KLC: '荷航城市短途', KM: '马耳他航空', KU: '科威特航空', LH: '汉莎航空', DLH: '汉莎航空',
  LO: '波兰航空', LX: '瑞士国际航空', LY: '以色列航空', MS: '埃及航空', MU: '中国东方航空',
  CES: '中国东方航空', NH: '全日空', OA: '奥林匹克航空', OK: '捷克航空', OS: '奥地利航空',
  PS: '乌克兰国际航空', QR: '卡塔尔航空', QTR: '卡塔尔航空', RG: '巴西里约格朗德航空',
  RJ: '皇家约旦航空', SA: '南非航空', SK: '北欧航空', SAS: '北欧航空', SN: '布鲁塞尔航空',
  SQ: '新加坡航空', SIA: '新加坡航空', SU: '俄罗斯航空', TG: '泰国国际航空', TK: '土耳其航空',
  THY: '土耳其航空', TP: '葡萄牙航空', TU: '突尼斯航空', UA: '美国联合航空', UAL: '美国联合航空',
};
export function airline(id) {
  const m = /^([A-Z]{3})\d|^([A-Z]{2})\d/.exec(id);
  const name = m && AIRLINES[m[1] || m[2]];
  return name ? T(name) : null;
}

// Altitude colour scale, ft -> rgb
const STOPS = [[0, [255, 112, 67]], [8000, [255, 202, 40]], [18000, [102, 217, 120]],
  [28000, [41, 182, 246]], [36000, [124, 116, 255]], [43000, [224, 92, 230]]];
export function altColor(alt) {
  let i = 1;
  while (i < STOPS.length - 1 && alt > STOPS[i][0]) i++;
  const [a0, c0] = STOPS[i - 1], [a1, c1] = STOPS[i];
  // Quantised, so that only a few icon sprites are needed
  const f = Math.round(Math.min(1, Math.max(0, (alt - a0) / (a1 - a0))) * 6) / 6;
  return `rgb(${c0.map((v, k) => Math.round(v + (c1[k] - v) * f)).join(',')})`;
}
export const ALT_GRADIENT = `linear-gradient(90deg, ${STOPS.map(([a, c]) => `rgb(${c}) ${(a / 430).toFixed(0)}%`).join(', ')})`;

export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const titleCase = s => s.toLowerCase().replace(/(^|[\s\-/(.])\p{L}/gu, c => c.toUpperCase());
