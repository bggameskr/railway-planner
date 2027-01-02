/* 선로·역 그리기, 편집 손잡이, 스냅, 그리기 동작 */
'use strict';

/* ---------- state & rendering ---------- */
let mode = 'pan', sel = null, draft = null, rubber = null, dragGuard = 0;
const isSel = (type, id) => sel && sel.type === type && sel.id === id;
const gCatch = L.layerGroup().addTo(map), gLines = L.layerGroup().addTo(map), gStations = L.layerGroup().addTo(map);
const gHandles = L.layerGroup().addTo(map), gDraft = L.layerGroup().addTo(map);
const lineLayers = new Map(), stationLayers = new Map();

function renderLines() {
  gLines.clearLayers(); lineLayers.clear();
  for (const l of plan.lines) drawLine(l);
  renderPick(); renderLegend(); renderTags();
}
function drawLine(l) {
  const on = isSel('line', l.id), ls = [];
  if (specView()) ls.push(...specLine(l, on));
  else {
    const casing = L.polyline(l.pts, { pane: 'lines', color: '#fff', weight: on ? 12 : 8, opacity: .92, interactive: false });
    const body = L.polyline(l.pts, { pane: 'lines', color: l.color, weight: on ? 7 : 5, interactive: false });
    ls.push(casing, body);
  }
  const hit = L.polyline(l.pts, { pane: 'lines', color: '#000', opacity: 0, weight: 24, bubblingMouseEvents: false });
  hit.on('click', e => onLineClick(l, e));
  ls.push(hit); ls.forEach(p => gLines.addLayer(p)); lineLayers.set(l.id, ls);
}
/* 끄는 동안 선로 모양만 따라가게 한다 */
function liveLine(l) {
  const ls = lineLayers.get(l.id); if (!ls) return;
  if (!specView()) return ls.forEach(p => p.setLatLngs(l.pts));
  ls.forEach(p => gLines.removeLayer(p)); drawLine(l); // 사양 보기에서는 노선이 여러 조각이라 새로 그린다
}
/* In 선택 and 사양 mode stations are hidden once the scale bar reaches 30 km; while visible they can be selected in any mode. */
function stationsHidden() {
  if (mode !== 'pan' && mode !== 'spec') return false;
  const mpp = 40075016.686 * Math.cos(map.getCenter().lat * RAD) / (256 * 2 ** map.getZoom());
  return mpp * 100 >= 30000; // Leaflet's scale bar is 100 px wide
}
let stHiddenNow = null;
/* 역이 수백 개라 매번 다 지우고 만들면 몇 초씩 걸린다. 화면 근처의 역만 두고, 모양이 달라진 것만 바꾼다.
   key가 같으면 그대로 두므로 모양에 영향을 주는 값은 모두 key에 넣는다. */
function syncLayers(group, have, want, make) {
  for (const [id, ls] of have) if (want.get(id)?.key !== ls.key) { ls.forEach(l => group.removeLayer(l)); have.delete(id); }
  for (const [id, { s, key }] of want) if (!have.has(id)) { const ls = make(s); ls.key = key; ls.forEach(l => group.addLayer(l)); have.set(id, ls); }
}
/* 화면에서 m미터 안에 드는 역들 */
function stationsInView(m = 0) {
  const b = map.getBounds().pad(.3), y = m / 110574, x = m / (111320 * Math.cos(clamp(Math.max(Math.abs(b.getNorth()), Math.abs(b.getSouth())), 0, 85) * RAD));
  const n = b.getNorth() + y, s0 = b.getSouth() - y, e = b.getEast() + x, w = b.getWest() - x, want = new Map();
  for (const s of plan.stations) if (s.lat <= n && s.lat >= s0 && s.lng <= e && s.lng >= w) want.set(s.id, { s, key: `${s.lat},${s.lng},${isSel('station', s.id) ? 1 : 0}` });
  return want;
}
/* Leaflet은 이름표를 놓을 때마다 크기를 재는데 역이 많으면 그게 대부분의 시간이다. 세로 가운데 맞춤은 CSS(.st-label)에 맡긴다 */
const StLabel = L.Tooltip.extend({ _setPosition(pos) { L.DomUtil.setPosition(this._container, pos.add(this.options.offset).round()); } });
function setLabel(ls, s) {
  const html = s.name ? stationLabel(s) : '';
  if (ls.label === html) return;
  ls.label = html; ls[0].unbindTooltip();
  if (html) ls[0].bindTooltip(new StLabel({ permanent: true, direction: 'right', offset: [9, 0], className: 'st-label leaflet-tooltip-right' }).setContent(html));
}
function renderStations() {
  stHiddenNow = stationsHidden();
  const want = stHiddenNow ? new Map() : stationsInView();
  syncLayers(gStations, stationLayers, want, s => {
    const on = isSel('station', s.id);
    const m = L.circleMarker([s.lat, s.lng], { pane: 'stations', radius: on ? 8 : 6, color: on ? '#d6312b' : '#16191d', weight: 3, fillColor: '#fff', fillOpacity: 1, interactive: false });
    const hit = L.circleMarker([s.lat, s.lng], { pane: 'stations', radius: 16, stroke: false, fillColor: '#000', fillOpacity: 0, bubblingMouseEvents: false });
    hit.on('click', e => { const now = snapLL(e.latlng).s || getStation(s.id); if (now) onStationClick(now, e); }); // 누르는 범위가 겹치면 위에 그려진 역이 아니라 가장 가까운 역을 고른다
    return [m, hit];
  });
  for (const [id, { s }] of want) setLabel(stationLayers.get(id), s);
}
const catchLayers = new Map();
function renderCatch() {
  syncLayers(gCatch, catchLayers, !S.catchment.on || stationsHidden() ? new Map() : stationsInView(CATCH_R), s => [L.circle([s.lat, s.lng], isSel('station', s.id)
    ? { pane: 'catch', radius: radiusOf(s), color: '#d6312b', weight: 2.5, fillColor: '#d6312b', fillOpacity: .1, interactive: false }
    : { pane: 'catch', radius: radiusOf(s), color: '#16191d', weight: 1.5, opacity: .75, dashArray: '6 5', fillColor: '#fff', fillOpacity: .07, interactive: false })]);
}
const hIcon = (cls, color, size) => L.divIcon({ className: 'hd', html: `<div class="vh ${cls}" style="--c:${color}"></div>`, iconSize: [size, size] });
function guardClick() { return Date.now() - dragGuard < 350; }
function renderHandles() {
  gHandles.clearLayers();
  if (!sel) return;
  if (sel.type === 'line' && mode === 'pan') {
    const l = getLine(sel.id); if (!l) return;
    const live = () => liveLine(l);
    l.pts.forEach((p, i) => {
      const mk = L.marker(p, { pane: 'handles', draggable: true, keyboard: false, icon: hIcon((sel.v === i ? 'on' : '') + (stationAt(p) ? ' at' : ''), l.color, 34) });
      let before;
      mk.on('dragstart', () => { before = snapshot(); });
      mk.on('drag', () => { const ll = mk.getLatLng(); l.pts[i] = [ll.lat, ll.lng]; live(); });
      mk.on('dragend', () => { dragGuard = Date.now(); const ll = snapLL(mk.getLatLng(), { line: l.id }).ll; l.pts[i] = [ll.lat, ll.lng]; sel.v = i; commit(before); });
      mk.on('click', () => { if (guardClick()) return; sel.v = sel.v === i ? null : i; renderHandles(); renderSheet(); });
      gHandles.addLayer(mk);
    });
    for (let i = 0; i < l.pts.length - 1; i++) {
      const a = l.pts[i], b = l.pts[i + 1], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (map.latLngToLayerPoint(a).distanceTo(map.latLngToLayerPoint(b)) < 44) continue;
      const mk = L.marker(mid, { pane: 'handles', draggable: true, keyboard: false, icon: hIcon('mid', l.color, 28) });
      let before, inserted = false;
      mk.on('dragstart', () => { before = snapshot(); addPt(l, i + 1, mid.slice()); inserted = true; });
      mk.on('drag', () => { if (!inserted) return; const ll = mk.getLatLng(); l.pts[i + 1] = [ll.lat, ll.lng]; live(); });
      mk.on('dragend', () => { dragGuard = Date.now(); const ll = snapLL(mk.getLatLng(), { line: l.id }).ll; l.pts[i + 1] = [ll.lat, ll.lng]; sel.v = i + 1; commit(before); });
      mk.on('click', () => { if (guardClick()) return; const b4 = snapshot(); addPt(l, i + 1, mid.slice()); sel.v = i + 1; commit(b4); });
      gHandles.addLayer(mk);
    }
  } else if (sel.type === 'station' && (mode === 'pan' || mode === 'station')) {
    const s = getStation(sel.id); if (!s) return;
    const mk = L.marker([s.lat, s.lng], { pane: 'handles', draggable: true, keyboard: false, icon: hIcon('st', '#d6312b', 40) });
    let before, attached = [], touched = new Set();
    const place = (q, sn) => {
      s.lat = q.lat; s.lng = q.lng;
      for (const [l, i] of attached) l.pts[i] = [q.lat, q.lng];
      (stationLayers.get(s.id) || []).forEach(m => m.setLatLng(q));
      (catchLayers.get(s.id) || []).forEach(c => c.setLatLng(q));
      const ls = new Set(attached.map(a => a[0])); if (sn) ls.add(sn.line);
      for (const l of new Set([...ls, ...touched])) liveLine(l);
      if (!specView()) for (const l of plan.lines) (lineLayers.get(l.id) || [])[1]?.setStyle({ weight: sn && sn.line === l ? 9 : 5 });
    };
    mk.on('dragstart', () => {
      before = snapshot(); attached = [];
      for (const l of plan.lines) l.pts.forEach((p, i) => { if (hav(p, [s.lat, s.lng]) < 1.5) attached.push([l, i]); });
    });
    mk.on('drag', () => { const ll = mk.getLatLng(), sn = snapStation(ll, attached); place(sn ? sn.ll : ll, sn); });
    mk.on('click', () => {}); // keeps a tap on the handle from reaching the map (which would deselect)
    mk.on('dragend', () => {
      dragGuard = Date.now();
      const ll = mk.getLatLng(), sn = snapStation(ll, attached), q = sn ? sn.ll : ll;
      place(q, null);
      if (sn && sn.kind === 'segment') addPt(sn.line, sn.i + 1, [q.lat, q.lng]);
      commit(before);
      if (sn) toast(`${sn.line.name}에 편입했어요`);
    });
    gHandles.addLayer(mk);
  }
}
/* where a dragged station would attach: a vertex or a segment of a line it is not already part of */
function snapStation(ll, attached) {
  const P = map.latLngToLayerPoint(ll), mine = new Set(attached.map(a => a[0].id));
  let best = null, bd = 16;
  for (const l of plan.lines) {
    if (mine.has(l.id)) continue;
    for (const p of l.pts) { const d = map.latLngToLayerPoint(p).distanceTo(P); if (d < bd) { bd = d; best = { ll: L.latLng(p[0], p[1]), kind: 'vertex', line: l }; } }
  }
  if (best) return best;
  bd = 20;
  for (const l of plan.lines) {
    if (mine.has(l.id)) continue;
    for (let i = 0; i < l.pts.length - 1; i++) {
      const A = map.latLngToLayerPoint(l.pts[i]), B = map.latLngToLayerPoint(l.pts[i + 1]);
      const q = L.LineUtil.closestPointOnSegment(P, A, B), d = q.distanceTo(P);
      if (d < bd) { bd = d; best = { ll: map.layerPointToLatLng(q), kind: 'segment', line: l, i }; }
    }
  }
  return best;
}
const stationAt = p => plan.stations.find(s => Math.abs(p[0] - s.lat) < 2e-5 && hav(p, [s.lat, s.lng]) < 1.5); // 이 점에 편입된 역(onLine과 같은 기준)
function renderDraft() {
  gDraft.clearLayers(); rubber = null;
  if (mode !== 'line' || !draft) return;
  const ext = draft.ext && getLine(draft.ext), col = ext ? ext.color : nextColor();
  if (draft.pts.length) {
    gDraft.addLayer(L.polyline(draft.pts, { pane: 'lines', color: '#fff', weight: 9, opacity: .9, interactive: false }));
    gDraft.addLayer(L.polyline(draft.pts, { pane: 'lines', color: col, weight: 5, dashArray: '10 8', interactive: false }));
    const start = ext ? ext.pts.length - 1 : 0;
    draft.pts.forEach((p, i) => {
      if (i < start) return;
      const last = i === draft.pts.length - 1;
      // 역에 붙은 점은 역 표시를 덮지 않고 둘레에 노선 색 고리를 두른다
      if (stationAt(p)) return gDraft.addLayer(L.circleMarker(p, { pane: 'stations', radius: last ? 11 : 9.5, color: col, weight: last ? 5 : 4, fill: false, interactive: false }));
      gDraft.addLayer(L.circleMarker(p, { pane: 'stations', radius: last ? 7 : 4.5, color: col, weight: last ? 3 : 2, fillColor: '#fff', fillOpacity: 1, interactive: false }));
    });
  }
  rubber = L.polyline([], { pane: 'lines', color: col, weight: 2.5, dashArray: '4 6', interactive: false });
  gDraft.addLayer(rubber);
}
function renderAll() { renderCatch(); renderLines(); renderStations(); renderHandles(); renderDraft(); renderSheet(); updateUndo(); ensureAllPop(); }
function updateUndo() {
  if (mode === 'line' && draft) {
    const base = draft.ext ? (getLine(draft.ext)?.pts.length || 0) : 0;
    $('#undo').disabled = draft.pts.length <= base; $('#redo').disabled = true;
  } else { $('#undo').disabled = !hist.undo.length; $('#redo').disabled = !hist.redo.length; }
}

/* snapping (pixel distances on screen) */
function snapLL(ll, opt = {}) {
  const P = map.latLngToLayerPoint(ll);
  let best = null, bd = 22;
  for (const s of plan.stations) { const d = map.latLngToLayerPoint([s.lat, s.lng]).distanceTo(P); if (d < bd) { bd = d; best = { ll: L.latLng(s.lat, s.lng), kind: 'station', s }; } }
  if (best) return best;
  bd = 14;
  for (const l of plan.lines) {
    if (l.id === opt.line) continue;
    for (const p of l.pts) { const d = map.latLngToLayerPoint(p).distanceTo(P); if (d < bd) { bd = d; best = { ll: L.latLng(p[0], p[1]), kind: 'vertex' }; } }
  }
  if (best) return best;
  if (opt.segments) {
    bd = 16;
    for (const l of plan.lines) {
      if (l.id === opt.line) continue;
      for (let i = 0; i < l.pts.length - 1; i++) {
        const A = map.latLngToLayerPoint(l.pts[i]), B = map.latLngToLayerPoint(l.pts[i + 1]);
        const q = L.LineUtil.closestPointOnSegment(P, A, B), d = q.distanceTo(P);
        if (d < bd) { bd = d; best = { ll: map.layerPointToLatLng(q), kind: 'segment', line: l, i }; }
      }
    }
  }
  return best || { ll, kind: 'free' };
}

/* ---------- actions ---------- */
function setMode(m) {
  const prev = mode;
  if (mode === 'line' && m !== 'line' && draft) {
    const d = draft, base = d.ext ? (getLine(d.ext)?.pts.length || 0) : 0;
    draft = null;
    if (d.pts.length >= 2 && d.pts.length > base) { mode = m; sel = { type: 'line', id: applyDraft(d) }; }
  }
  if (sel && !(m === 'pan' || (m === 'station' && sel.type === 'station'))) sel = null;
  mode = m; if (prev !== 'spec' || m !== 'spec') clearPick();
  if (m === 'line' && !draft) draft = { pts: [], ext: null };
  map.doubleClickZoom[m === 'pan' ? 'enable' : 'disable']();
  mapEl.classList.toggle('drawing', m !== 'pan');
  for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === m));
  renderAll();
}
function applyDraft(d) {
  const b = snapshot(); let id;
  const ext = d.ext && getLine(d.ext);
  if (ext) { ext.pts = d.pts; id = ext.id; }
  else { const l = { id: uid(), name: nextLineName(), color: nextColor(), pts: d.pts }; plan.lines.push(l); id = l.id; }
  commit(b); return id;
}
function finishDraft() {
  if (!draft) return;
  const base = draft.ext ? (getLine(draft.ext)?.pts.length || 0) : 0;
  if (draft.pts.length < 2 || draft.pts.length <= base) { toast(draft.ext ? '새 점을 찍은 뒤 완료하세요' : '점을 두 개 이상 찍어 주세요'); return; }
  const d = draft; draft = null; const id = applyDraft(d);
  sel = { type: 'line', id }; setMode('pan');
}
function cancelDraft() { draft = null; setMode('pan'); }
/* 새로 그은 구간 a→b가 역 표시 위를 지나면 그 역의 위치를 지나는 순서대로 돌려준다. 이 점들이 선로에 들어가야 편입된다(onLine).
   축소해서 그릴 때 멀리 있는 역까지 끌려오지 않도록 편입 버튼과 같은 500 m 안의 역만 본다. */
const viaPts = new WeakSet(); // 탭하지 않고 이렇게 들어간 점. 마지막 점을 지울 때 함께 지운다
function stationsUnder(a, b) {
  const A = map.latLngToLayerPoint(a), B = map.latLngToLayerPoint(b), d = B.subtract(A), L2 = d.x * d.x + d.y * d.y, out = [];
  if (!L2) return out;
  for (const s of plan.stations) {
    const p = [s.lat, s.lng], P = map.latLngToLayerPoint(p), t = ((P.x - A.x) * d.x + (P.y - A.y) * d.y) / L2;
    if (t <= 0 || t >= 1 || P.distanceTo(A.add(d.multiplyBy(t))) > 8 || projOnLine(p, [a, b]).off >= 500) continue;
    if ([a, b, ...out.map(o => o.p)].some(q => hav(q, p) < 1.5)) continue;
    out.push({ p, t });
  }
  return out.sort((x, y) => x.t - y.t).map(o => o.p);
}
function addDraftPoint(ll) {
  if (!draft) return;
  const last = draft.pts[draft.pts.length - 1];
  const to = [ll.lat, ll.lng];
  if (last && map.latLngToLayerPoint(last).distanceTo(map.latLngToLayerPoint(ll)) < 3 && !(stationAt(to) && hav(last, to) >= 1.5)) return; // 같은 자리를 두 번 누른 것. 다른 역이면 가까워도 넣는다
  if (last) for (const p of stationsUnder(last, [ll.lat, ll.lng])) { viaPts.add(p); draft.pts.push(p); }
  draft.pts.push([ll.lat, ll.lng]); renderDraft(); renderSheet(); updateUndo();
}
function addStation(latlng) {
  const sn = snapLL(latlng, { segments: true });
  if (sn.kind === 'station') { sel = { type: 'station', id: sn.s.id }; renderAll(); return; }
  const b = snapshot(), ll = sn.ll;
  if (sn.kind === 'segment') addPt(sn.line, sn.i + 1, [ll.lat, ll.lng]);
  const s = { id: uid(), name: nextStationName(), lat: ll.lat, lng: ll.lng };
  setFolder(s, placeFolder()?.id); plan.placed = { id: s.id, folder: s.folder };
  plan.stations.push(s); sel = { type: 'station', id: s.id }; commit(b);
}
function onLineClick(l, e) {
  if (mode === 'line') return addDraftPoint(snapLL(e.latlng, { segments: true }).ll);
  if (mode === 'station') return addStation(e.latlng);
  if (mode === 'spec') return specTap(e.latlng);
  sel = { type: 'line', id: l.id, v: null }; renderAll();
}
function onStationClick(s, e) {
  if (mode === 'line') return addDraftPoint(L.latLng(s.lat, s.lng));
  if (mode === 'spec') return specTap(e.latlng);
  sel = { type: 'station', id: s.id }; renderAll();
}
map.on('click', e => {
  if (guardClick()) return;
  if (mode === 'line') addDraftPoint(snapLL(e.latlng).ll);
  else if (mode === 'station') addStation(e.latlng);
  else if (mode === 'spec') specTap(e.latlng, true);
  else if (sel) { sel = null; renderAll(); }
});
map.on('dblclick', () => {
  if (mode !== 'line' || !draft) return;
  finishDraft();
});
map.on('mousemove', e => { if (rubber && draft && draft.pts.length) rubber.setLatLngs([draft.pts[draft.pts.length - 1], e.latlng]); });
map.on('zoomend', () => {
  mapEl.classList.toggle('hide-labels', map.getZoom() < 11);
  if (stationsHidden() !== stHiddenNow) {
    if (stationsHidden() && sel && sel.type === 'station') { sel = null; renderAll(); }
    else { renderStations(); renderCatch(); }
  }
  if (sel) renderHandles();
});
mapEl.classList.toggle('hide-labels', map.getZoom() < 11);
map.on('moveend', () => { renderStations(); renderCatch(); }); // 새로 화면에 들어온 역을 그린다
map.on('moveend', debounce(() => { const c = map.getCenter(); plan.view = { lat: r5(c.lat), lng: r5(c.lng), z: map.getZoom() }; persist(); }, 400));

map.on('contextmenu', e => {
  if (mode !== 'pan') return;
  const box = document.createElement('div'); box.className = 'pinfo';
  box.innerHTML = `<b>이 지점</b><div><span>고도</span><span class="e">…</span></div><div><span>인구밀도</span><span class="p">…</span></div><button class="btn pri">${ico('plus')}여기에 역 만들기</button>`;
  box.querySelector('button').onclick = () => { map.closePopup(); addStation(e.latlng); };
  L.popup({ autoPanPaddingTopLeft: [20, 80] }).setLatLng(e.latlng).setContent(box).openOn(map);
  elevAt(e.latlng.lat, e.latlng.lng).then(h => { box.querySelector('.e').textContent = h == null ? '알 수 없음' : Math.round(h) + ' m'; });
  popDensityAt(e.latlng.lat, e.latlng.lng).then(v => { box.querySelector('.p').textContent = fmtInt(v) + '명/km²'; }, () => { box.querySelector('.p').textContent = '불러오지 못함'; });
});
