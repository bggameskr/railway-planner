/* 역 주변 지명: OSM 벡터 타일(OpenFreeMap)에서 이름을 글자로 읽는다 */
'use strict';

/* ---------- vector tile (MVT) ---------- */
/* 지명에 필요한 것만 읽는다: 레이어 이름, 점의 좌표, 글자로 된 속성 */
function pbf(b, pos = 0, end = b.length) {
  const varint = () => { let v = 0, m = 1, c; do { c = b[pos++]; v += (c & 127) * m; m *= 128; } while (c & 128 && pos < end); return v; };
  return {
    varint, more: () => pos < end,
    each(f) { // f(필드 번호, 하위 메시지 또는 숫자)
      while (pos < end) {
        const t = varint(), w = t % 8;
        if (w === 0) f(t >> 3, varint());
        else if (w === 2) { const n = varint(); f(t >> 3, pbf(b, pos, pos + n)); pos += n; }
        else if (w === 1) pos += 8; else if (w === 5) pos += 4; else throw new Error('pbf');
      }
    },
    text: () => new TextDecoder().decode(b.subarray(pos, end))
  };
}
const zig = v => v % 2 ? -(v + 1) / 2 : v / 2;
function tilePoints(buf, want) {
  const out = [];
  pbf(buf).each((f, layer) => {
    if (f !== 3) return;
    let name = '', extent = 4096; const feats = [], keys = [], vals = [];
    layer.each((k, v) => {
      if (k === 1) name = v.text(); else if (k === 2) feats.push(v); else if (k === 3) keys.push(v.text()); else if (k === 5) extent = v;
      else if (k === 4) { let s = null; v.each((t, x) => { if (t === 1) s = x.text(); }); vals.push(s); }
    });
    if (!want.includes(name)) return;
    for (const ft of feats) {
      let type = 0, tags = null, geom = null;
      ft.each((k, v) => { if (k === 2) tags = v; else if (k === 3) type = v; else if (k === 4) geom = v; });
      if (type !== 1 || !tags || !geom) continue;
      const p = {}; while (tags.more()) { const k = keys[tags.varint()], v = vals[tags.varint()]; if (v) p[k] = v; }
      geom.varint(); // MoveTo
      out.push({ layer: name, p, x: zig(geom.varint()) / extent, y: zig(geom.varint()) / extent });
    }
  });
  return out;
}

/* ---------- places around a station ---------- */
const OFM = 'https://tiles.openfreemap.org/planet';
const NEAR_R = 1500, FAR_R = 5000; // 동네와 역은 1.5 km, 읍·면·도시 이름은 5 km까지 찾는다
const BIG = ['city', 'town', 'village', 'borough', 'suburb'], SKIP = ['continent', 'country', 'state', 'province'];
let ofmURL = null; // 타일 주소에는 자료 날짜가 들어 있어 먼저 물어본다
async function getOK(url) { const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); return r; }
async function placesIn(z, lat, lng, r) {
  const n = 2 ** z, dLat = r / 110574, dLng = r / (111320 * Math.cos(lat * RAD));
  const X = g => Math.floor((g + 180) / 360 * n), Y = a => clamp(Math.floor((1 - Math.asinh(Math.tan(clamp(a, -85, 85) * RAD)) / Math.PI) / 2 * n), 0, n - 1);
  const jobs = [], url = await ofmURL;
  for (let x = X(lng - dLng); x <= X(lng + dLng); x++) for (let y = Y(lat + dLat); y <= Y(lat - dLat); y++) {
    jobs.push(getOK(url.replace('{z}', z).replace('{x}', ((x % n) + n) % n).replace('{y}', y)).then(r => r.arrayBuffer())
      .then(b => tilePoints(new Uint8Array(b), ['place', 'poi']).map(o => ({ ...o, at: [Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + o.y) / n))) / RAD, (x + o.x) / n * 360 - 180] }))));
  }
  return (await Promise.all(jobs)).flat();
}
async function findPlaces(lat, lng) {
  ofmURL ||= getOK(OFM).then(r => r.json()).then(j => j.tiles[0]);
  let found;
  try { found = (await Promise.all([placesIn(14, lat, lng, NEAR_R), placesIn(12, lat, lng, FAR_R / 2)])).flat(); }
  catch (e) { ofmURL = null; throw e; }
  const seen = new Map();
  for (const { layer, p, at } of found) {
    const st = layer === 'poi'; if (!p.name || (st ? p.class !== 'railway' : SKIP.includes(p.class))) continue;
    const d = hav([lat, lng], at), big = !st && BIG.includes(p.class), k = st + p.name;
    if (d > (big ? FAR_R : NEAR_R) || (seen.has(k) && seen.get(k).d <= d)) continue;
    const sub = [p['name:ko'], p['name:en'], p['name:latin']].find(v => v); // 한국어 이름이 없으면 읽는 법을 알 수 있게 로마자를 보인다
    seen.set(k, { name: p.name, sub: sub && sub !== p.name ? sub : '', st, big, d });
  }
  let extra = 3;
  return [...seen.values()].sort((a, b) => a.d - b.d).filter((o, i) => i < 12 || (o.big && extra-- > 0));
}

/* ---------- station panel ---------- */
const nearCache = new Map(); // stKey → 지명 배열, 불러오는 중이면 null, 실패하면 'err'
let nearOpen = false; // 펼쳐 두면 다음 역에서도 펼친 채로 보인다
function nearBody(s) {
  const v = nearCache.get(stKey(s));
  if (v === 'err') return '<div class="acts"><button class="btn" data-act="nretry">지명을 불러오지 못했어요. 다시 시도</button></div>';
  if (!v) return '<p class="tip">지명 불러오는 중…</p>';
  if (!v.length) return '<p class="tip">근처에 이름이 있는 곳이 없어요.</p>';
  return `<div class="chips">${v.map(o => `<button class="btn" data-act="ncopy" data-name="${esc(o.name)}">${esc(o.name)}<small>${[o.st ? '역' : '', esc(o.sub), fmtKm(o.d)].filter(Boolean).join(' · ')}</small></button>`).join('')}</div><p class="tip" style="margin-top:0">누르면 이름을 복사해요.</p>`;
}
const nearHTML = s => `<details id="near"${nearOpen ? ' open=""' : ''}><summary>주변 지명</summary><div id="nearBody">${nearBody(s)}</div></details>`;
async function loadNear(s) {
  const key = stKey(s); if (nearCache.has(key)) return;
  nearCache.set(key, null);
  try { nearCache.set(key, await findPlaces(s.lat, s.lng)); } catch { nearCache.set(key, 'err'); }
  const cur = sel && sel.type === 'station' && getStation(sel.id), box = $('#nearBody');
  if (cur && box && stKey(cur) === key) box.innerHTML = nearBody(cur);
}
