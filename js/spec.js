/* 구간 사양(선로 수·최고속도·상태): 최고속도 보기, '사양' 모드에서 여러 구간을 골라 한꺼번에 정하기 */
'use strict';

/* 저장 형식과 점을 더하고 뺄 때의 처리는 store.js의 specAt, addPt, delPt에 있다 */
const TRACKS = [1, 2, 3, 4], SPEEDS = [80, 100, 120, 150, 200, 250, 300, 350];
const trackName = n => ({ 1: '단선', 2: '복선', 4: '복복선' })[n] || n + '선';
const specText = s => [s.n && trackName(s.n), s.v && s.v + ' km/h', s.b === 1 ? '지어짐' : s.b === 0 ? '계획' : ''].filter(Boolean).join(' · ') || '미지정';
/* 속도 등급: [이 속도까지, 색, 범례 글자] */
const SPEED_CLASS = [[80, '#2b59c3', '80 이하'], [120, '#0aa2c0', '81–120'], [160, '#2f9e44', '121–160'], [200, '#c9a800', '161–200'], [260, '#f07300', '201–260'], [320, '#d3182a', '261–320'], [Infinity, '#8420a8', '321 이상']];
const NO_SPEED = '#87909a';
const speedClass = v => SPEED_CLASS.findIndex(c => v <= c[0]);
const speedColor = v => v ? SPEED_CLASS[speedClass(v)][1] : NO_SPEED;
const trackWeight = n => !n ? 4 : n === 1 ? 3 : n === 2 ? 5 : n === 3 ? 6.5 : n === 4 ? 8 : 10;
const specView = () => mode === 'spec' || S.line.by === 'speed';
const segCount = l => l.pts.length - 1;

/* 사양이 같은 구간끼리 이어 붙인 [{ a, b, s }]. a와 b는 시작과 끝 점의 번호 */
const specKey = s => `${s.n || ''},${s.v || ''},${s.b ?? ''}`;
function runsOf(l, extra = () => '') {
  const out = []; let last = null;
  for (let i = 0; i < segCount(l); i++) {
    const s = specAt(l, i), k = specKey(s) + '|' + extra(i);
    if (k === last) out[out.length - 1].b = i + 1; else { out.push({ a: i, b: i + 1, s, x: extra(i) }); last = k; }
  }
  return out;
}
const specBody = (l, r) => L.polyline(l.pts.slice(r.a, r.b + 1), { pane: 'lines', color: speedColor(r.s.v), weight: trackWeight(r.s.n), interactive: false, ...(r.s.b === 0 ? { dashArray: '9 6', lineCap: 'butt' } : {}) });
/* 최고속도 보기에서 노선 하나를 이루는 층들 */
function specLine(l, on) {
  const rs = runsOf(l);
  return [...rs.map(r => L.polyline(l.pts.slice(r.a, r.b + 1), { pane: 'lines', color: on ? '#16191d' : '#fff', weight: trackWeight(r.s.n) + (on ? 6 : 3), opacity: .92, interactive: false })), ...rs.map(r => specBody(l, r))];
}

/* ---------- 범례와 지도 위 글자 ---------- */
const gTags = L.layerGroup().addTo(map);
function renderLegend() {
  const box = $('#spLegend'); box.hidden = !specView(); if (box.hidden) return;
  const used = new Set(); let none = false, planned = false;
  for (const l of plan.lines) for (let i = 0; i < segCount(l); i++) { const s = specAt(l, i); s.v ? used.add(speedClass(s.v)) : none = true; if (s.b === 0) planned = true; }
  const row = (c, t) => `<span><i style="--c:${c}"></i>${t}</span>`;
  box.innerHTML = `<b>최고속도 km/h</b>${SPEED_CLASS.map((c, i) => used.has(i) ? row(c[1], c[2]) : '').join('')}${none ? row(NO_SPEED, '미지정') : ''}<small>굵을수록 선로가 많음${planned ? '<br>점선은 계획' : ''}</small>`;
}
const tagText = s => [s.n && trackName(s.n), s.v].filter(Boolean).join(' ');
/* 화면에 보이는 부분의 가운데쯤에 사양을 적는다. 역 이름, 범례, 먼저 놓은 글자와 겹치면 자리를 옮겨 보고, 그래도 없으면 건너뛴다 */
function renderTags() {
  gTags.clearLayers(); if (!specView()) return;
  const view = L.bounds(map.containerPointToLayerPoint([0, 0]), map.containerPointToLayerPoint(map.getSize())), boxes = [], box = (x, y, w, h) => L.bounds([x, y], [x + w, y + h]);
  if (!stationsHidden()) for (const { s } of stationsInView().values()) { const p = map.latLngToLayerPoint([s.lat, s.lng]); boxes.push(box(p.x - 9, p.y - 10, 18 + (map.getZoom() >= 11 && s.name ? s.name.length * 12 + 42 : 0), 20)); }
  const lg = $('#spLegend').getBoundingClientRect(), lp = map.containerPointToLayerPoint([lg.left, lg.top]); boxes.push(box(lp.x, lp.y, lg.width, lg.height));
  let count = 0;
  for (const l of plan.lines) for (const r of l.spec ? runsOf(l) : []) {
    const text = tagText(r.s); if (!text) continue;
    const parts = []; let len = 0;
    for (let i = r.a, A = map.latLngToLayerPoint(l.pts[i]); i < r.b; i++) {
      const B = map.latLngToLayerPoint(l.pts[i + 1]), c = L.LineUtil.clipSegment(A, B, view); A = B;
      if (c) { const d = c[0].distanceTo(c[1]); parts.push([c, d]); len += d; }
    }
    if (len < 70) continue;
    const w = text.length * 5 + 10; let at, me;
    for (const f of [.5, .35, .65, .2, .8]) {
      let left = len * f; at = null;
      for (const [[p, q], d] of parts) { if (left <= d) { at = p.add(q.subtract(p).multiplyBy(d ? left / d : 0)); break; } left -= d; }
      me = at && L.bounds(at.subtract([w, 11]), at.add([w, 11]));
      if (me && !boxes.some(b => b.intersects(me))) break;
      at = null;
    }
    if (!at) continue;
    boxes.push(me);
    gTags.addLayer(L.marker(map.layerPointToLatLng(at), { pane: 'tags', interactive: false, keyboard: false, icon: L.divIcon({ className: 'sptag', html: `<span style="--c:${speedColor(r.s.v)}">${text}</span>`, iconSize: [0, 0] }) }));
    if (++count >= 200) return;
  }
}
map.on('moveend', renderTags);

/* ---------- 구간 고르기 ---------- */
const specSel = new Map(); // 노선 id → 고른 구간 번호(Set). 점의 번호가 바뀌면 그 노선은 뺀다(store.js의 restore)
let specUnit = 'st', boxing = false;
const UNIT = { pt: '점 사이', st: '역간', line: '노선 전체' };
const gPick = L.layerGroup().addTo(map);
/* 구간 i가 든 단위의 [시작 점, 끝 점] */
function unitAt(l, i) {
  if (specUnit === 'line') return [0, segCount(l)];
  let a = i, b = i + 1;
  if (specUnit === 'st') { while (a > 0 && !stationAt(l.pts[a])) a--; while (b < segCount(l) && !stationAt(l.pts[b])) b++; }
  return [a, b];
}
function pickSegs(l, a, b, on = true) {
  const set = specSel.get(l.id) || new Set();
  for (let i = a; i < b; i++) on ? set.add(i) : set.delete(i);
  set.size ? specSel.set(l.id, set) : specSel.delete(l.id);
}
function pickedSegs() { const out = []; for (const l of plan.lines) for (const i of specSel.get(l.id) || []) if (i < segCount(l)) out.push([l, i]); return out; }
function renderPick() {
  gPick.clearLayers(); if (mode !== 'spec') return;
  for (const l of plan.lines) {
    const set = specSel.get(l.id); if (!set) continue;
    const rs = runsOf(l, i => set.has(i) ? 1 : 0).filter(r => r.x);
    for (const [col, add] of [['#16191d', 11], ['#fff', 5]]) for (const r of rs) gPick.addLayer(L.polyline(l.pts.slice(r.a, r.b + 1), { pane: 'lines', color: col, weight: trackWeight(r.s.n) + add, interactive: false }));
    for (const r of rs) gPick.addLayer(specBody(l, r));
  }
}
function pickChanged() { renderPick(); renderSheet(); }
/* 누른 곳에서 가장 가까운 구간. 겹쳐 있으면 위에 그려진 노선을 고른다. 선로도 역도 없는 빈 곳(empty)이면 선택을 모두 푼다 */
function specTap(ll, empty) {
  if (guardClick()) return;
  const P = map.latLngToLayerPoint(ll); let best = null, bd = 18;
  for (const l of plan.lines) {
    let A = map.latLngToLayerPoint(l.pts[0]);
    for (let i = 0; i < segCount(l); i++) {
      const B = map.latLngToLayerPoint(l.pts[i + 1]), d = L.LineUtil.pointToSegmentDistance(P, A, B); A = B;
      if (best && best.l === l ? d < bd : d <= bd) { bd = d; best = { l, i }; }
    }
  }
  if (!best) { if (empty && specSel.size) { clearPick(); pickChanged(); } return; }
  const [a, b] = unitAt(best.l, best.i), set = specSel.get(best.l.id); let all = !!set;
  for (let i = a; all && i < b; i++) all = set.has(i);
  pickSegs(best.l, a, b, !all); pickChanged();
}
function clearPick() { specSel.clear(); setBoxing(false); }

/* 네모로 고르기: 지도를 덮은 #boxer 위에서 한 번 끌면 안에 다 들어온 구간을 더한다 */
const boxer = $('#boxer'), boxRect = boxer.firstElementChild;
let boxFrom = null;
function setBoxing(on) { boxing = on; boxFrom = null; boxer.hidden = !on; boxRect.hidden = true; }
boxer.addEventListener('pointerdown', e => { if (!e.isPrimary || e.button) return; boxFrom = [e.clientX, e.clientY]; boxer.setPointerCapture(e.pointerId); });
boxer.addEventListener('pointermove', e => {
  if (!boxFrom || !e.isPrimary) return;
  const [x, y] = boxFrom; boxRect.hidden = false;
  boxRect.style.cssText = `left:${Math.min(x, e.clientX)}px;top:${Math.min(y, e.clientY)}px;width:${Math.abs(x - e.clientX)}px;height:${Math.abs(y - e.clientY)}px`;
});
boxer.addEventListener('pointercancel', () => setBoxing(true));
boxer.addEventListener('pointerup', e => {
  if (!boxFrom || !e.isPrimary) return;
  const from = boxFrom, to = [e.clientX, e.clientY]; boxFrom = null; dragGuard = Date.now();
  if (Math.hypot(from[0] - to[0], from[1] - to[1]) < 10) return setBoxing(true); // 탭만 한 것
  const r = mapEl.getBoundingClientRect(), at = p => map.containerPointToLatLng([p[0] - r.left, p[1] - r.top]), b = L.latLngBounds(at(from), at(to));
  let n = 0;
  for (const l of plan.lines) {
    const inside = l.pts.map(p => b.contains(p)); if (!inside.includes(true)) continue;
    for (let i = 0; i < segCount(l);) { const [s, t] = unitAt(l, i); if (inside.slice(s, t + 1).every(Boolean)) { pickSegs(l, s, t); n++; } i = t; }
  }
  setBoxing(false); pickChanged();
  if (!n) toast('네모 안에 다 들어온 구간이 없어요');
});

/* 목록에서 고르기: 폴더나 노선을 통째로 */
function specListHTML() {
  const row = l => `<label class="prow"><input type="checkbox" data-sline="${esc(l.id)}"><span class="dot" style="--c:${l.color}"></span><span class="nm">${esc(l.name)}</span><small>${fmtKm(lineLen(l.pts))}</small></label>`;
  const group = f => {
    const own = plan.lines.filter(l => l.folder === f.id), subs = childFolders(plan, 'line', f.id).map(group).filter(x => x.n), n = subs.reduce((a, x) => a + x.n, own.length);
    return { n, html: `<div class="frow"><input type="checkbox" data-sfold aria-label="${esc(f.name)} 폴더 전체"><button class="prow" data-fold="${esc(f.id)}" aria-expanded="${!isShut(f)}"><span class="chev">${ico('chev')}</span>${ico('folder')}<span class="nm">${esc(f.name)}</span><small>노선 ${n}</small></button></div><div class="fbody"${isShut(f) ? ' hidden' : ''}>${subs.map(x => x.html).join('')}${own.map(row).join('')}</div>` };
  };
  const groups = childFolders(plan, 'line').map(group).filter(x => x.n), loose = plan.lines.filter(l => !getFolder(l.folder));
  return lwin(mhead('목록에서 고르기'), `<div id="slist">${groups.map(x => x.html).join('')}${groups.length && loose.length ? '<h3>폴더 없음</h3>' : ''}${loose.map(row).join('') || (groups.length ? '' : '<p class="tip">아직 선로가 없어요.</p>')}</div>`,
    `<div class="acts"><button class="btn pri" data-act="mclose">완료</button>${groups.length ? foldAllBtn('line') : ''}</div>`);
}
function syncSpecList() {
  const set = (c, n, all) => { c.checked = all > 0 && n === all; c.indeterminate = n > 0 && n < all; };
  for (const c of mbox.querySelectorAll('[data-sline]')) set(c, specSel.get(c.dataset.sline)?.size || 0, segCount(getLine(c.dataset.sline)));
  for (const c of mbox.querySelectorAll('[data-sfold]')) { const own = [...c.closest('.frow').nextElementSibling.querySelectorAll('[data-sline]')]; set(c, own.filter(x => x.checked).length + (own.some(x => x.indeterminate) ? .5 : 0), own.length); }
}
mbox.addEventListener('change', e => {
  const t = e.target, one = t.dataset.sline;
  if (one === undefined && t.dataset.sfold === undefined) return;
  for (const c of one !== undefined ? [t] : t.closest('.frow').nextElementSibling.querySelectorAll('[data-sline]')) { const l = getLine(c.dataset.sline); pickSegs(l, 0, segCount(l), t.checked); }
  syncSpecList(); pickChanged();
});

/* ---------- 패널 ---------- */
/* 고른 구간이 모두 같은 값이면 그 값, 모두 비었으면 undefined, 섞였으면 null */
function pickedValue(k) { const vs = new Set(pickedSegs().map(([l, i]) => specAt(l, i)[k])); return vs.size > 1 ? null : [...vs][0]; }
const SPEC_FIELDS = [['n', '선로 수', TRACKS, trackName, 99], ['v', '최고속도', SPEEDS, v => v, 999], ['b', '상태', [1, 0], v => v ? '지어짐' : '계획']];
function specSheet() {
  const segs = pickedSegs();
  const fields = !segs.length ? '' : SPEC_FIELDS.map(([k, label, vals, name, max]) => `<div class="spf"><span>${label}</span><div class="chips" role="group" aria-label="${label}">${vals.map(v => `<button class="btn" data-act="spset" data-f="${k}" data-v="${v}">${name(v)}</button>`).join('')}${max ? `<input type="number" data-spin="${k}" min="1" max="${max}" step="1" inputmode="numeric" placeholder="직접" aria-label="${label} 직접 입력">` : `<small data-mix="${k}"></small>`}</div></div>`).join('');
  return `<p class="hint"><b>${segs.length ? `${fmtInt(segs.length)}구간 · ${fmtKm(segs.reduce((s, [l, i]) => s + hav(l.pts[i], l.pts[i + 1]), 0))} 고름` : '구간 사양'}</b>${segs.length ? '값을 누르면 바로 적용돼요. 다시 누르면 지워져요.' : '선로를 탭해 구간을 고르세요. 여러 개를 고를 수 있고, 다시 탭하면 빠져요.'}</p>
    ${fields}
    <div class="seg" role="group" aria-label="고르는 단위">${Object.keys(UNIT).map(u => `<button data-act="spunit" data-u="${u}" aria-pressed="${u === specUnit}">${UNIT[u]}</button>`).join('')}</div>
    <div class="acts"><button class="btn${boxing ? ' pri' : ''}" data-act="spbox" aria-pressed="${boxing}">${boxing ? '지도를 끌어 네모를 그리세요' : '네모로 고르기'}</button><button class="btn" data-act="splist">목록에서 고르기</button>${segs.length ? '<button class="btn" data-act="spclear">선택 해제</button>' : ''}</div>`;
}
/* 누른 값 표시만 바꾼다. 패널을 다시 그리면 입력 칸을 벗어나며 누른 버튼이 사라진다 */
function syncSpecForm() {
  if (mode !== 'spec') return;
  for (const [k] of SPEC_FIELDS) {
    const v = pickedValue(k);
    for (const b of sheet.querySelectorAll(`[data-f=${k}]`)) b.setAttribute('aria-pressed', v != null && Number(b.dataset.v) === v);
    const mix = sheet.querySelector(`[data-mix=${k}]`), inp = sheet.querySelector(`[data-spin=${k}]`);
    if (mix) mix.textContent = v === null ? '여러 값' : '';
    if (inp) { inp.value = v ?? ''; inp.placeholder = v === null ? '여러 값' : '직접'; }
  }
}
function applySpec(k, v) {
  const b4 = snapshot();
  for (const [l, i] of pickedSegs()) setSpec(l, i, { [k]: v });
  commitQuiet(b4); syncSpecForm();
}
sheet.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act;
  if (act === 'spset') applySpec(b.dataset.f, b.getAttribute('aria-pressed') === 'true' ? undefined : Number(b.dataset.v));
  else if (act === 'spunit') { specUnit = b.dataset.u; renderSheet(); }
  else if (act === 'spbox') { setBoxing(!boxing); renderSheet(); }
  else if (act === 'spclear') { clearPick(); pickChanged(); }
  else if (act === 'splist') { setBoxing(false); openModal(specListHTML(), '목록에서 고르기'); syncSpecList(); renderSheet(); }
  else if (act === 'spline' && sel && sel.type === 'line') { const l = getLine(sel.id); setMode('spec'); pickSegs(l, 0, segCount(l)); pickChanged(); }
});
sheet.addEventListener('change', e => {
  const k = e.target.dataset.spin; if (!k) return;
  const t = e.target, v = Math.round(Number(t.value));
  if (t.value === '') { if (!t.validity.badInput && pickedValue(k) != null) applySpec(k, undefined); return; }
  if (v >= 1 && v <= Number(t.max)) return applySpec(k, v);
  toast(`1부터 ${t.max}까지 넣을 수 있어요`); syncSpecForm();
});
sheet.addEventListener('keydown', e => { if (e.target.dataset.spin && e.key === 'Enter') e.target.blur(); });

/* 노선 패널의 사양 목록 */
function specDetails(l) {
  if (!l.spec) return '';
  let km = 0;
  const along = [0]; for (let i = 1; i < l.pts.length; i++) along.push(km += hav(l.pts[i - 1], l.pts[i]));
  const at = i => esc(stationAt(l.pts[i])?.name || '') || (i ? fmtKm(along[i]) : '0 km'), rs = runsOf(l);
  return `<details><summary>구간 사양 (${rs.length})</summary><ul class="plist">${rs.map(r => `<li><span>${at(r.a)} – ${at(r.b)}<br><small style="color:var(--mute)">${specText(r.s)}</small></span><span>${fmtKm(along[r.b] - along[r.a])}</span></li>`).join('')}</ul></details>`;
}
