/* 지도, 기본 지도(OSM), 높이맵, 인구밀도, 역세권 인구 계산 */
'use strict';

/* ---------- map ---------- */
const mapEl = $('#map');
const v0 = plan.view || { lat: 37.5547, lng: 126.9707, z: 11 };
const map = L.map(mapEl, { zoomControl: false, worldCopyJump: true, tapHold: true, minZoom: 3, maxZoom: 19 }).setView([v0.lat, v0.lng], v0.z);
map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
L.control.scale({ imperial: false, position: 'topleft' }).addTo(map);
for (const [n, z, pe] of [['terrain', 250, 0], ['pop', 260, 0], ['catch', 390, 0], ['lines', 410, 1], ['tags', 610, 0], ['stations', 620, 1], ['handles', 640, 1]]) {
  const p = map.createPane(n); p.style.zIndex = z; if (!pe) p.style.pointerEvents = 'none';
}

/* A page opened as a local file sends no Referer, which OSM's tile servers reject (403).
   For that case tiles are fetched with an X-Requested-With app name, as OSM's tile policy allows. */
const APP_ID = 'NIMBY-Rails-Planner/1.1 (personal map, local file)';
const LOCAL = location.protocol === 'file:' || location.origin === 'null';
const OsmLayer = L.TileLayer.extend({
  createTile(coords, done) {
    if (!LOCAL) return L.TileLayer.prototype.createTile.call(this, coords, done);
    const img = document.createElement('img'); img.alt = ''; img.setAttribute('role', 'presentation');
    const ctl = window.AbortController ? new AbortController() : null; img._ctl = ctl;
    fetch(this.getTileUrl(coords), { headers: { 'X-Requested-With': APP_ID }, signal: ctl && ctl.signal })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); })
      .then(b => {
        const u = URL.createObjectURL(b);
        img.onload = () => { URL.revokeObjectURL(u); done(null, img); };
        img.onerror = () => { URL.revokeObjectURL(u); done(new Error('decode'), img); };
        img.src = u;
      })
      .catch(err => { if (!err || err.name !== 'AbortError') done(err, img); });
    return img;
  }
});
let osmErrors = 0;
const baseLayer = new OsmLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19, errorTileUrl: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
});

/* terrain: AWS Terrain Tiles (terrarium) decoded and coloured in the browser */
const TERR = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
const demCache = new Map(), demPending = new Map();
function loadDem(z, x, y) {
  const n = 1 << z; x = ((x % n) + n) % n;
  if (y < 0 || y >= n) return Promise.resolve(null);
  const key = z + '/' + x + '/' + y, hit = demCache.get(key);
  if (hit) { demCache.delete(key); demCache.set(key, hit); return Promise.resolve(hit); }
  if (demPending.has(key)) return demPending.get(key);
  const p = new Promise(res => {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => {
      demPending.delete(key);
      try {
        const c = document.createElement('canvas'); c.width = c.height = 256;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536);
        for (let i = 0, j = 0; i < 65536; i++, j += 4) h[i] = d[j] * 256 + d[j + 1] + d[j + 2] / 256 - 32768;
        const t = { h, z, x, y };
        demCache.set(key, t); if (demCache.size > 90) demCache.delete(demCache.keys().next().value);
        res(t);
      } catch { res(null); }
    };
    img.onerror = () => { demPending.delete(key); res(null); };
    img.src = TERR(z, x, y);
  });
  demPending.set(key, p); return p;
}
async function elevAt(lat, lng, z = 14) {
  const n = 2 ** z, s = Math.sin(clamp(lat, -85, 85) * RAD);
  const xf = (lng + 180) / 360 * n, yf = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  const tx = Math.floor(xf), ty = Math.floor(yf), t = await loadDem(z, tx, ty);
  if (!t) return null;
  const px = (xf - tx) * 256 - .5, py = (yf - ty) * 256 - .5;
  const x0 = clamp(Math.floor(px), 0, 255), y0 = clamp(Math.floor(py), 0, 255), x1 = Math.min(255, x0 + 1), y1 = Math.min(255, y0 + 1);
  const fx = clamp(px - x0, 0, 1), fy = clamp(py - y0, 0, 1), H = t.h;
  return (H[y0 * 256 + x0] * (1 - fx) + H[y0 * 256 + x1] * fx) * (1 - fy) + (H[y1 * 256 + x0] * (1 - fx) + H[y1 * 256 + x1] * fx) * fy;
}

/* grayscale heightmap, drawn with multiply. Mode 'slope': flat ground white, steep ground dark.
   Mode 'height': low ground white, high ground dark. Slope reuses the same neighbour differences as the shading. */
const G_LO = 255, G_HI = 70;
function boxBlur(src, r) {
  const W = 256, tmp = new Float32Array(65536), out = new Float32Array(65536), n = 2 * r + 1;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { let a = 0; for (let d = -r; d <= r; d++) a += src[y * W + clamp(x + d, 0, W - 1)]; tmp[y * W + x] = a / n; }
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { let a = 0; for (let d = -r; d <= r; d++) a += tmp[clamp(y + d, 0, W - 1) * W + x]; out[y * W + x] = a / n; }
  return out;
}
function paintTerrain(canvas, t) {
  const ctx = canvas.getContext('2d'), im = ctx.createImageData(256, 256), o = im.data, h = t.h;
  const T = S.terrain, slopeMode = T.mode !== 'height', lo = T.min, span = Math.max(1, T.max - T.min), step = T.contour, sh = T.shade;
  const smax = Math.max(1, T.slopeMax) / 100;
  const n = 2 ** t.z, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (t.y + .5) / n)));
  const mpp = 40075016.686 * Math.cos(lat) / (256 * n);
  // at high zoom the DEM is upsampled from ~30 m data and stair-stepped: smooth before taking gradients
  const br = t.z >= 14 ? 2 : t.z >= 12 ? 1 : 0;
  const H = br ? (t.sm || (t.sm = boxBlur(h, br))) : h;
  const ve = Math.min(12, 1 + mpp / 40);
  const cz = Math.SQRT1_2, sz = Math.SQRT1_2, ca = Math.cos(135 * RAD), sa = Math.sin(135 * RAD);
  for (let y = 0; y < 256; y++) {
    const yu = y ? y - 1 : 0, yd = y < 255 ? y + 1 : 255, ky = 1 / ((yd - yu) * mpp);
    for (let x = 0; x < 256; x++) {
      const i = y * 256 + x, v = h[i], xl = x ? x - 1 : 0, xr = x < 255 ? x + 1 : 255;
      const gx = (H[y * 256 + xr] - H[y * 256 + xl]) / ((xr - xl) * mpp), gy = (H[yd * 256 + x] - H[yu * 256 + x]) * ky;
      let gv;
      if (v <= 0) gv = 255;
      else if (slopeMode) gv = G_LO - clamp(Math.sqrt(gx * gx + gy * gy) / smax, 0, 1) * (G_LO - G_HI);
      else gv = G_LO - clamp((v - lo) / span, 0, 1) * (G_LO - G_HI);
      if (sh > 0) {
        const dx = gx * ve, dy = gy * ve;
        const hs = (cz + sz * (-dx * ca + dy * sa)) / Math.sqrt(1 + dx * dx + dy * dy) / cz;
        gv *= clamp(1 + sh * (hs - 1), .3, 1.35);
      }
      if (step > 0 && v > 0) {
        const vr = h[y * 256 + xr], vd = h[yd * 256 + x], bi = Math.floor(v / step);
        if (bi !== Math.floor(vr / step) || bi !== Math.floor(vd / step)) gv *= Math.floor(Math.max(v, vr, vd) / step) % 5 === 0 ? .42 : .66;
      }
      const j = i * 4; o[j] = o[j + 1] = o[j + 2] = gv; o[j + 3] = 255;
    }
  }
  ctx.putImageData(im, 0, 0);
}
const Terrain = L.GridLayer.extend({
  createTile(coords, done) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    loadDem(coords.z, coords.x, coords.y).then(t => { if (t) { c._dem = t; paintTerrain(c, t); } done(null, c); });
    return c;
  }
});
const terrain = new Terrain({ pane: 'terrain', maxNativeZoom: 15, maxZoom: 19, keepBuffer: 1, attribution: '지형 <a href="https://registry.opendata.aws/terrain-tiles/">AWS</a>' });
function repaintTerrain() {
  if (!map.hasLayer(terrain)) return;
  for (const c of mapEl.querySelectorAll('.leaflet-pane canvas')) if (c._dem) paintTerrain(c, c._dem);
}
const repaintSoon = debounce(repaintTerrain, 120);
baseLayer.on('tileunload', e => { if (e.tile && e.tile._ctl) e.tile._ctl.abort(); });
baseLayer.on('tileerror', () => { if (++osmErrors === 6) toast('기본 지도 타일을 불러오지 못하고 있어요. 네트워크나 확장 프로그램(광고 차단 등)을 확인해 주세요.', 6000); });
baseLayer.on('tileload', () => { osmErrors = 0; });

/* population: WorldPop 100 m density, rendered by Esri's image service */
const POP_SVC = 'https://worldpop.arcgis.com/arcgis/rest/services/WorldPop_Population_Density_100m/ImageServer';
const POP_1KM = 'https://worldpop.arcgis.com/arcgis/rest/services/WorldPop_Population_Density_1km/ImageServer';
const POP_1KM_MAXZ = 9; // 이 확대 수준 이하에서는 1km 자료로 빠르게 그림
const POP_TIME = 1577836800000; // 2020
const POP_PX = 8.333314043231382e-4; // degrees per pixel
/* linear colour scale: POP_LO..S.pop.max split into POP_BINS equal steps on a turbo-like ramp */
const POP_LO = 100, POP_BINS = 48;
const TURBO = ['#4454c4', '#4490fe', '#1fc8de', '#29efa2', '#7eff55', '#c1f334', '#f1ca3a', '#fe922a', '#ea4f0d', '#7a0403'];
function turboAt(t) {
  const x = clamp(t, 0, 1) * (TURBO.length - 1), i = Math.min(TURBO.length - 2, Math.floor(x)), f = x - i;
  const a = [1, 3, 5].map(k => parseInt(TURBO[i].slice(k, k + 2), 16)), b = [1, 3, 5].map(k => parseInt(TURBO[i + 1].slice(k, k + 2), 16));
  return a.map((v, k) => Math.round(v + (b[k] - v) * f));
}
const TURBO_CSS = `linear-gradient(90deg,${TURBO.map((c, i) => `${c} ${(i / (TURBO.length - 1) * 100).toFixed(1)}%`).join(',')})`;
/* The server returns each pixel's density step as a grey code (R = step 1..48). The browser then
   paints it with the colour ramp and an alpha ramp: sparse areas nearly transparent, dense cores strong,
   so the heightmap and the map stay visible. If the browser may not read the pixels (no CORS),
   it falls back to server-coloured tiles with one uniform opacity. */
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const MOSAIC = JSON.stringify({ multidimensionalDefinition: [{ variableName: '', dimensionName: 'StdTime', values: [POP_TIME] }] });
let popClient = true;
const popRules = {};
function popRule(kind) {
  const mx = Math.max(POP_LO * POP_BINS + 1000, S.pop.max), key = kind + mx;
  if (popRules[key]) return popRules[key];
  const edges = [POP_LO]; for (let k = 1; k < POP_BINS; k++) edges.push(Math.round(mx * k / POP_BINS)); edges.push(1e7);
  const bins = edges.slice(0, -1);
  return (popRules[key] = JSON.stringify({
    rasterFunction: 'Colormap',
    rasterFunctionArguments: {
      Colormap: bins.map((e, k) => [k + 1, ...(kind === 'code' ? [k + 1, k + 1, k + 1] : turboAt(k / (POP_BINS - 1)))]),
      Raster: { rasterFunction: 'Remap', rasterFunctionArguments: { InputRanges: bins.flatMap((e, k) => [e, edges[k + 1]]), OutputValues: bins.map((e, k) => k + 1), NoDataRanges: [-1e9, POP_LO], AllowUnmatched: false }, outputPixelType: 'U8' }
    }
  }));
}
const PAL = new Uint8ClampedArray((POP_BINS + 1) * 4);
function buildPal() {
  for (let k = 1; k <= POP_BINS; k++) {
    const t = (k - 1) / (POP_BINS - 1), c = turboAt(t);
    PAL.set([c[0], c[1], c[2], Math.round(255 * S.pop.opacity * (0.14 + 0.86 * Math.pow(t, 0.8)))], k * 4);
  }
}
buildPal();
function paintPop(c) {
  const ctx = c.getContext('2d'), im = ctx.createImageData(c.width, c.height), o = im.data, b = c._bins;
  for (let i = 0, j = 0; i < b.length; i++, j += 4) { const k = b[i]; if (k) { const q = k * 4; o[j] = PAL[q]; o[j + 1] = PAL[q + 1]; o[j + 2] = PAL[q + 2]; o[j + 3] = PAL[q + 3]; } }
  ctx.putImageData(im, 0, 0);
}
function repaintPop() { buildPal(); for (const c of map.getPane('pop').querySelectorAll('canvas')) if (c._bins) paintPop(c); }
function popURL(layer, c, kind) {
  const ts = layer.getTileSize(), nwP = c.scaleBy(ts), seP = nwP.add(ts), crs = L.CRS.EPSG3857;
  const nw = crs.project(layer._map.unproject(nwP, c.z)), se = crs.project(layer._map.unproject(seP, c.z));
  return (c.z <= POP_1KM_MAXZ ? POP_1KM : POP_SVC) + '/exportImage?' + new URLSearchParams({
    bbox: [nw.x, se.y, se.x, nw.y].map(v => v.toFixed(1)).join(','), bboxSR: 3857, imageSR: 3857,
    size: ts.x + ',' + ts.y, format: 'png32', noData: '0', time: POP_TIME,
    interpolation: 'RSP_NearestNeighbor', renderingRule: popRule(kind), f: 'image'
  });
}
function setPopMode(client) {
  if (popClient === client) return;
  popClient = client; pop.setOpacity(client ? 1 : S.pop.opacity * 0.6);
  if (map.hasLayer(pop)) pop.redraw();
}
/* 최근에 본 타일의 단계 번호(장당 256 KB). 되돌아왔을 때 느린 서버에 다시 묻지 않는다 */
const binCache = new Map(), BIN_MAX = 60;
const PopLayer = L.GridLayer.extend({
  createTile(coords, done) {
    const ts = this.getTileSize(), c = document.createElement('canvas'); c.width = ts.x; c.height = ts.y;
    const client = popClient, url = popURL(this, coords, client ? 'code' : 'color'), old = client && binCache.get(url);
    if (old) {
      binCache.delete(url); binCache.set(url, old); // 최근 것으로
      c._bins = old; paintPop(c); Promise.resolve().then(() => done(null, c)); return c;
    }
    const img = new Image(); c._img = img;
    if (client) img.crossOrigin = 'anonymous';
    img.onload = () => {
      const ctx = c.getContext('2d', { willReadFrequently: client });
      ctx.drawImage(img, 0, 0, c.width, c.height);
      if (client) {
        try {
          const d = ctx.getImageData(0, 0, c.width, c.height).data, bins = new Uint8Array(c.width * c.height);
          for (let i = 0, j = 0; i < bins.length; i++, j += 4) if (d[j + 3] > 0) bins[i] = d[j];
          c._bins = bins; paintPop(c);
          binCache.set(url, bins); if (binCache.size > BIN_MAX) binCache.delete(binCache.keys().next().value);
        } catch { ctx.clearRect(0, 0, c.width, c.height); setPopMode(false); }
      }
      done(null, c);
    };
    img.onerror = () => {
      if (client && popClient) { // could be CORS: see whether the same tile loads without it
        const probe = new Image(); probe.onload = () => setPopMode(false); probe.src = popURL(this, coords, 'color');
      }
      done(new Error('pop tile'), c);
    };
    img.src = url;
    return c;
  }
});
const pop = new PopLayer({ pane: 'pop', tileSize: 512, maxNativeZoom: 14, maxZoom: 19, keepBuffer: 0, updateWhenZooming: false, attribution: '인구 <a href="https://www.worldpop.org/">WorldPop</a>' });
pop.on('tileunload', e => { const im = e.tile && e.tile._img; if (im) { im.onload = im.onerror = null; im.src = BLANK; } });

/* loading indicator: population tiles can take several seconds, especially zoomed out */
const popPending = new Set();
/* 역 인구 계산: 기다리는 역, 계산 중인 역, 실패한 역. popTotal은 이번에 한꺼번에 계산하는 역의 수 */
const popQueue = new Set(), popRunning = new Set(), popFailed = new Set();
let popBusy = 0, popTotal = 0;
const popKey = e => e.coords ? e.coords.x + ':' + e.coords.y + ':' + e.coords.z : '';
const showPopLoad = () => {
  const n = popTotal > 2 ? `${popTotal - popQueue.size - popBusy}/${popTotal}` : ''; // 역 한두 개는 정보 패널의 '계산 중…'으로 충분하다
  $('#popLoad').hidden = !popPending.size && !n; $('#popLoad').classList.toggle('cnt', !!n); $('#popN').textContent = n;
};
pop.on('tileloadstart', e => { popPending.add(popKey(e)); showPopLoad(); });
for (const ev of ['tileload', 'tileerror', 'tileabort', 'tileunload']) pop.on(ev, e => { popPending.delete(popKey(e)); showPopLoad(); });
pop.on('remove', () => { popPending.clear(); showPopLoad(); });
const popRedraw = debounce(() => { if (map.hasLayer(pop)) pop.redraw(); }, 350);

let jsonpN = 0;
function jsonp(url) {
  return new Promise((res, rej) => {
    const cb = '__nrp' + (++jsonpN), s = document.createElement('script');
    const end = v => { clearTimeout(t); delete window[cb]; s.remove(); v ? res(v) : rej(new Error('jsonp')); };
    const t = setTimeout(() => end(null), 15000);
    window[cb] = v => end(v); s.onerror = () => end(null);
    s.src = url + '&callback=' + cb; document.head.appendChild(s);
  });
}
async function arcgis(op, params) {
  const url = POP_SVC + '/' + op + '?' + new URLSearchParams(params);
  let j;
  try { const r = await fetch(url); if (!r.ok) throw new Error(r.status); j = await r.json(); }
  catch { j = await jsonp(url); }
  if (j && j.error) throw new Error(j.error.message || 'arcgis');
  return j;
}
async function popDensityAt(lat, lng) {
  const j = await arcgis('identify', { geometry: JSON.stringify({ x: lng, y: lat, spatialReference: { wkid: 4326 } }), geometryType: 'esriGeometryPoint', mosaicRule: MOSAIC, returnGeometry: false, returnCatalogItems: false, f: 'json' });
  const v = parseFloat(j && j.value); return isFinite(v) ? v : 0;
}
const popCache = new Map();
async function catchmentPop(lat, lng, r) {
  const key = `${r5(lat)},${r5(lng)},${r}`;
  if (popCache.has(key)) return popCache.get(key);
  const j = await arcgis('computeStatisticsHistograms', { geometry: JSON.stringify({ rings: [circleRing(lat, lng, r)], spatialReference: { wkid: 4326 } }), geometryType: 'esriGeometryPolygon', mosaicRule: MOSAIC, f: 'json' });
  const st = j && j.statistics && j.statistics[0];
  let v = 0;
  if (st && st.count) {
    const km2 = (POP_PX * (st.skipX || 1) * 111.32 * Math.cos(lat * RAD)) * (POP_PX * (st.skipY || 1) * 110.574);
    v = st.mean * st.count * km2;
  }
  popCache.set(key, v); return v;
}

function queuePop(...list) {
  for (const s of list) if (!popReady(s) && !popRunning.has(s.id) && !popQueue.has(s.id)) { popQueue.add(s.id); popTotal++; }
  pumpPop(); // 다 넣은 뒤에 시작해야 보이는 역부터 고를 수 있다
}
/* 다음에 계산할 역: 선택한 역, 화면에 보이는 역, 나머지 순서 */
function nextPop() {
  if (sel && popQueue.has(sel.id)) return sel.id;
  const b = map.getBounds(), s = plan.stations.find(s => popQueue.has(s.id) && b.contains([s.lat, s.lng]));
  return s ? s.id : popQueue.values().next().value;
}
function pumpPop() {
  while (popBusy < 2 && popQueue.size) {
    const id = nextPop(), s = getStation(id); popQueue.delete(id);
    if (!s || popReady(s)) { popTotal--; continue; } // 지웠거나 다른 계획의 역
    const key = stKey(s); popBusy++; popRunning.add(id);
    catchmentPop(s.lat, s.lng, CATCH_R).then(v => {
      const cur = getStation(id);
      if (cur && stKey(cur) === key) { cur.pop = Math.round(v); cur.popKey = key; popFailed.delete(id); persist(); }
    }, () => { popFailed.add(id); })
      .finally(() => { popBusy--; popRunning.delete(id); refreshStationPop(id); pumpPop(); });
  }
  if (!popBusy && !popQueue.size) popTotal = 0;
  showPopLoad();
}
function ensureAllPop() { queuePop(...plan.stations.filter(s => !popReady(s) && !popFailed.has(s.id))); }
const popText = s => popReady(s) ? '약 ' + fmtInt(s.pop) : popFailed.has(s.id) ? '실패' : '계산 중…';
function stationLabel(s) { return esc(s.name) + (popReady(s) ? `<small>${fmtPop(s.pop)}</small>` : ''); }
function refreshStationPop(id) {
  const s = getStation(id); if (!s) return;
  if (stationLayers.has(id)) setLabel(stationLayers.get(id), s);
  if (isSel('station', id)) {
    const e = $('#cpop'); if (e) e.textContent = popText(s);
    const r = sheet.querySelector('[data-act=cpop]'); if (r) r.hidden = !popFailed.has(id);
  }
  for (const e of document.querySelectorAll(`[data-sp="${id}"]`)) e.textContent = popReady(s) ? fmtPop(s.pop) : '…';
}

function setLayerOn(layer, on) { if (on && !map.hasLayer(layer)) layer.addTo(map); else if (!on && map.hasLayer(layer)) map.removeLayer(layer); }
function applyLayers() {
  setLayerOn(baseLayer, S.base.on); baseLayer.setOpacity(S.base.opacity);
  map.getPane('tilePane').style.filter = S.base.gray > 0 ? `grayscale(${S.base.gray})` : '';
  setLayerOn(terrain, S.terrain.on); terrain.setOpacity(S.terrain.opacity);
  setLayerOn(pop, S.pop.on); pop.setOpacity(popClient ? 1 : S.pop.opacity * 0.6);
  renderCatch();
}
