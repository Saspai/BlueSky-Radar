// Reference data: aircraft types and silhouettes, airlines, altitude colours.
import { T } from './i18n.js';
import { planeOf } from './planes.js';

// [pattern, name, similar type]. First match wins; the shapes are in planes.js; the two-letter "EAxx",
// "Fxx" and "B73x" codes are the legacy types used by the BlueSky scenarios.
const TYPES = [
  [/^A38/, '空客 A380', 'A343'],
  [/^(A34|EA34)/, '空客 A340', 'A343'],
  [/^(A33|EA33)/, '空客 A330', 'A333'],
  [/^A35/, '空客 A350', 'A333'],
  [/^(A30|EA30)/, '空客 A300', 'A333'],
  [/^(A31\d?|EA31)$/, null, 'A320'],
  [/^(A32|A2|EA32)/, '空客 A320 系列', 'A320'],
  [/^(A1|A19N|BCS)/, '空客小型客机', 'A320'],
  [/^(B74|B747)/, '波音 747', 'A343'],
  [/^(B77|B777)/, '波音 777', 'A333'],
  [/^(B78|B787)/, '波音 787', 'A333'],
  [/^(B76|B767)/, '波音 767', 'A333'],
  [/^(B75|B757)/, '波音 757', 'A320'],
  [/^(B73|B3\dM)/, '波音 737', 'A320'],
  [/^B72/, '波音 727', 'CRJ9'],
  [/^B71/, '波音 717', 'CRJ9'],
  [/^(MD11|DC10)/, '麦道 MD-11 / DC-10', 'A333'],
  [/^MD/, '麦道 MD-80 / 90', 'CRJ9'],
  [/^DC9/, '麦道 DC-9', 'CRJ9'],
  [/^(BA46|B46|RJ\d)/, 'BAe 146 / Avro RJ', 'A320'],
  [/^(FK10|F100)/, '福克 100', 'CRJ9'],
  [/^(FK70|F70)/, '福克 70', 'CRJ9'],
  [/^(FK28|F28)/, '福克 F28', 'CRJ9'],
  [/^(FK50|F50)/, '福克 50', 'AT76'],
  [/^AT[47]/, 'ATR 42 / 72', 'AT76'],
  [/^DH8/, 'Dash 8', 'AT76'],
  [/^SF34/, '萨博 340', 'AT76'],
  [/^D228/, '道尼尔 228', 'AT76'],
  [/^(CRJ|E1[347]|E45)/, '支线喷气机', 'CRJ9'],
  [/^E(1[79]|[27]|29)/, '巴航工业 E 系列', 'A320'],
  [/^(C5|C6|C7|LJ|GL|FA|F2TH)/, '公务机', 'CRJ9'],
  [/^C1[5-8]/, '塞斯纳轻型飞机', 'C172'],
  [/^(EC|AS|H\d|R22|R44|S76|B06)/, '直升机', 'EC35'],
  [/^(M600|MAVIC|MNET|PHAN|AMZN|HORSE|MTRX)/i, '无人机', 'DRON'],
];

const typeCache = new Map();
export function typeInfo(code, cat = '') {
  const key = `${code}|${cat}`;
  let info = typeCache.get(key);
  if (!info) {
    const upper = code.toUpperCase(), hit = TYPES.find(([re]) => re.test(upper)), plane = planeOf(upper, cat, hit?.[2]);
    let name = hit ? hit[1] : null;
    if (upper === 'EA31' || upper === 'A310') name = '空客 A310';
    else if (/^A31/.test(upper)) name = '空客 A320 系列';
    info = { name: name && T(name), plane, scale: plane.scale };
    typeCache.set(key, info);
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
export function altRgb(alt) {
  let i = 1;
  while (i < STOPS.length - 1 && alt > STOPS[i][0]) i++;
  const [a0, c0] = STOPS[i - 1], [a1, c1] = STOPS[i];
  // Quantised, so that only a few icon sprites are needed
  const f = Math.round(Math.min(1, Math.max(0, (alt - a0) / (a1 - a0))) * 6) / 6;
  return c0.map((v, k) => Math.round(v + (c1[k] - v) * f));
}
export const altColor = alt => `rgb(${altRgb(alt).join(',')})`;
export const ALT_GRADIENT = `linear-gradient(90deg, ${STOPS.map(([a, c]) => `rgb(${c}) ${(a / 430).toFixed(0)}%`).join(', ')})`;

export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const titleCase = s => s.toLowerCase().replace(/(^|[\s\-/(.])\p{L}/gu, c => c.toUpperCase());
