/* 고도 프로필, 아래 정보 패널, 토스트·대화상자, 레이어 메뉴, 계획 메뉴 */
'use strict';

/* ---------- profile ---------- */
const profCache = new Map();
async function computeProfile(l) {
  const key = l.id + ':' + JSON.stringify(l.pts);
  if (profCache.has(key)) return profCache.get(key);
  const pts = l.pts, segs = []; let tot = 0;
  for (let i = 1; i < pts.length; i++) { const d = hav(pts[i - 1], pts[i]); segs.push(d); tot += d; }
  const N = clamp(Math.ceil(tot / 30) + 1, 2, 1200), step = tot / (N - 1 || 1);
  const z = tot > 80000 ? 12 : tot > 20000 ? 13 : 14;
  const samp = []; let si = 0, acc = 0;
  for (let k = 0; k < N; k++) {
    const target = k * step;
    while (si < segs.length - 1 && acc + segs[si] < target) { acc += segs[si]; si++; }
    const f = segs[si] ? clamp((target - acc) / segs[si], 0, 1) : 0, a = pts[si], b = pts[si + 1] || a;
    samp.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  const raw = await Promise.all(samp.map(p => elevAt(p[0], p[1], z)));
  if (raw.every(v => v == null)) throw new Error('dem');
  let lastOk = raw.find(v => v != null);
  const h0 = raw.map(v => (v == null ? lastOk : (lastOk = v)));
  const h = h0.map((v, i) => (h0[Math.max(0, i - 1)] + v + h0[Math.min(N - 1, i + 1)]) / 3);
  const w = Math.max(1, Math.round(200 / (step || 1)));
  let maxG = 0, at = 0, climb = 0, fall = 0;
  for (let i = 0; i + w < N; i++) { const g = Math.abs(h[i + w] - h[i]) / (w * step); if (g > maxG) { maxG = g; at = (i + w / 2) * step; } }
  if (N <= w) { maxG = Math.abs(h[N - 1] - h[0]) / (tot || 1); at = tot / 2; }
  for (let i = 1; i < N; i++) { const d = h[i] - h[i - 1]; if (d > 0) climb += d; else fall -= d; }
  const pr = { tot, step, h, min: Math.min(...h), max: Math.max(...h), maxG, at, climb, fall };
  profCache.set(key, pr); return pr;
}
function profileSVG(pr, l, W) {
  const H = 132, L0 = 38, R0 = 8, T0 = 8, B0 = 20, iw = W - L0 - R0, ih = H - T0 - B0;
  let lo = pr.min, hi = pr.max; if (hi - lo < 20) { const m = (hi + lo) / 2; lo = m - 10; hi = m + 10; }
  const pad = (hi - lo) * .08; lo -= pad; hi += pad;
  const X = d => L0 + d / (pr.tot || 1) * iw, Y = v => T0 + (1 - (v - lo) / (hi - lo)) * ih;
  const pts = pr.h.map((v, i) => `${X(i * pr.step).toFixed(1)},${Y(v).toFixed(1)}`);
  const ticks = [lo + pad, (lo + hi) / 2, hi - pad].map(v => `<text class="ax" x="${L0 - 5}" y="${Y(v) + 3.5}" text-anchor="end">${Math.round(v)}</text><line x1="${L0}" x2="${W - R0}" y1="${Y(v)}" y2="${Y(v)}" stroke="currentColor" stroke-opacity=".12"/>`).join('');
  const sts = stationsOnLine(l).map(o => `<line x1="${X(o.along)}" x2="${X(o.along)}" y1="${T0}" y2="${T0 + ih}" stroke="currentColor" stroke-opacity=".45" stroke-dasharray="2 3"/><circle cx="${X(o.along)}" cy="${T0 + ih}" r="3" style="fill:var(--panel)" stroke="currentColor" stroke-width="1.5"/>`).join('');
  const steep = `<line x1="${X(pr.at)}" x2="${X(pr.at)}" y1="${T0}" y2="${T0 + ih}" stroke="${l.color}" stroke-width="2" stroke-opacity=".6"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="고도 프로필">${ticks}
    <path d="M${X(0)},${T0 + ih} L${pts.join(' L')} L${X(pr.tot)},${T0 + ih} Z" fill="${l.color}" fill-opacity=".18"/>
    <polyline points="${pts.join(' ')}" fill="none" stroke="${l.color}" stroke-width="2" stroke-linejoin="round"/>${steep}${sts}
    <text class="ax" x="${L0}" y="${H - 5}">0</text><text class="ax" x="${W - R0}" y="${H - 5}" text-anchor="end">${fmtKm(pr.tot)}</text>
    <text class="ax" x="${L0 - 5}" y="${T0 - 1}" text-anchor="end">m</text></svg>`;
}
const onLine = (l, s) => l.pts.some(p => Math.abs(p[0] - s.lat) < 2e-5 && hav(p, [s.lat, s.lng]) < 1.5); // 위도 차이(약 2 m)로 먼저 거른다. 목록은 모든 역과 모든 점을 비교한다
function nearLines(st) {
  return plan.lines.filter(l => !onLine(l, st)).map(l => ({ l, ...projOnLine([st.lat, st.lng], l.pts) })).filter(o => o.off < 500).sort((a, b) => a.off - b.off).slice(0, 3);
}
function attachStation(st, o) {
  const l = o.l, A = l.pts[o.i], B = l.pts[o.i + 1];
  let q = [A[0] + (B[0] - A[0]) * o.t, A[1] + (B[1] - A[1]) * o.t], at = -1;
  if (hav(q, A) < 1.5) { q = A.slice(); at = o.i; } else if (hav(q, B) < 1.5) { q = B.slice(); at = o.i + 1; }
  const old = [st.lat, st.lng];
  for (const x of plan.lines) x.pts.forEach((p, i) => { if (hav(p, old) < 1.5) x.pts[i] = q.slice(); });
  st.lat = q[0]; st.lng = q[1];
  if (at >= 0) l.pts[at] = q.slice(); else addPt(l, o.i + 1, q.slice());
}
function stationsOnLine(l) {
  return plan.stations.filter(s => onLine(l, s)).map(s => ({ s, ...projOnLine([s.lat, s.lng], l.pts) })).sort((a, b) => a.along - b.along);
}
function linesAtStation(s) { return plan.lines.filter(l => onLine(l, s)); }

/* ---------- sheet ---------- */
const sheet = $('#sheet');
/* 폴더를 고르는 칸. 누르면 list.js의 pickFolder가 접을 수 있는 폴더 목록을 연다 */
function folderField(label, id, folder) {
  return `<div class="fld"><span>${label}</span><button class="fpick" id="${id}" data-value="${folder ? esc(folder.id) : ''}" aria-label="${label} 고르기: ${folder ? esc(folderPath(folder)) : '없음'}"><span>${folder ? esc(folderPath(folder)) : '없음'}</span>${ico('chev')}</button></div>`;
}
const folderRow = (kind, o) => foldersOf(plan, kind).length ? folderField('폴더', 'ofold', getFolder(o.folder)) : '';
function renderSheet() {
  let html = '';
  if (mode === 'line' && draft) {
    const ext = draft.ext && getLine(draft.ext), base = ext ? ext.pts.length : 0, joined = draft.pts.slice(base).filter(stationAt).length;
    html = `<p class="hint"><b>${ext ? esc(ext.name) + ' 이어 그리기' : '선로 그리기'}</b>지도를 탭해 점을 찍으세요. 역과 기존 선로 근처를 탭하면 그 위치에 붙어요.</p>
      <div class="stats"><div><b>${draft.pts.length - base}</b><span>새 점${joined ? ` · 역 ${joined}` : ''}</span></div><div><b>${fmtKm(lineLen(draft.pts))}</b><span>${ext ? '전체 길이' : '길이'}</span></div><div><b>${fmtKm(draft.pts.length > 1 ? hav(draft.pts[draft.pts.length - 2], draft.pts[draft.pts.length - 1]) : 0)}</b><span>마지막 구간</span></div></div>
      <div class="acts"><button class="btn" data-act="dpop" ${draft.pts.length <= base ? 'disabled' : ''}>마지막 점 지우기</button><button class="btn" data-act="dcancel">그만두기</button><button class="btn pri" data-act="dfinish">${ico('check')}완료</button></div>`;
  } else if (sel && sel.type === 'line' && getLine(sel.id)) {
    const l = getLine(sel.id), len = lineLen(l.pts), on = stationsOnLine(l);
    let gaps = '';
    if (on.length) gaps = `<details><summary>역 목록 · 거리 · 인구 (${on.length}개 역)</summary><ul class="plist">${on.map((o, i) => `<li><span>${esc(o.s.name)} <small data-sp="${o.s.id}" style="color:var(--mute)">${popReady(o.s) ? fmtPop(o.s.pop) : '…'}</small></span><span>${i ? '+' + fmtKm(o.along - on[i - 1].along) + ' · ' : ''}${fmtKm(o.along)}</span></li>`).join('')}</ul></details>`;
    html = `<div class="hrow"><span class="dot" style="--c:${l.color}"></span><input id="nm" value="${esc(l.name)}" maxlength="40" aria-label="노선 이름"><button class="ib" data-act="close" aria-label="닫기">${ico('x')}</button></div>
      <div class="sw" role="group" aria-label="노선 색">${COLORS.map(c => `<button data-act="color" data-c="${c}" style="--c:${c}" aria-pressed="${c === l.color}" aria-label="색 ${c}"></button>`).join('')}</div>
      ${folderRow('line', l)}
      <div class="stats"><div><b>${fmtKm(len)}</b><span>길이</span></div><div><b>${on.length}</b><span>지나는 역</span></div><div><b>${l.pts.length}</b><span>꺾임점</span></div></div>
      <div id="prof"><button class="btn" data-act="prof">${ico('chart')}고도 프로필·경사 보기</button></div>${gaps}${specDetails(l)}
      <div class="acts">${sel.v != null ? `<button class="btn danger" data-act="delpt">${ico('trash')}선택한 점 지우기</button>` : ''}<button class="btn" data-act="extend">${ico('ext')}이어 그리기</button><button class="btn" data-act="reverse">${ico('rev')}방향 뒤집기</button><button class="btn" data-act="spline">${ico('spec')}구간 사양 정하기</button><button class="btn" data-act="fit">${ico('fit')}전체 보기</button><button class="btn danger" data-act="delline">${ico('trash')}노선 삭제</button></div>
      <p class="tip">점을 끌어 옮기고, 점 사이의 작은 점을 끌거나 탭하면 새 점이 생겨요. 점을 탭하면 선택돼요.</p>`;
  } else if (sel && sel.type === 'station' && getStation(sel.id)) {
    const s = getStation(sel.id), ls = linesAtStation(s);
    html = `<div class="hrow"><span class="dot st"></span><input id="nm" value="${esc(s.name)}" maxlength="40" aria-label="역 이름"><button class="ib" data-act="close" aria-label="닫기">${ico('x')}</button></div>
      ${nearHTML(s)}
      ${folderRow('station', s)}
      <div class="stats"><div><b id="elev">…</b><span>고도</span></div><div><b id="cpop">${popText(s)}</b><span>반경 2.5 km 인구</span></div><div><b>${ls.length}</b><span>지나는 노선</span></div></div>
      ${ls.length ? `<p class="tip" style="margin-top:0">${ls.map(l => `<span class="dot" style="--c:${l.color};display:inline-block;width:10px;height:10px;margin-right:4px"></span>${esc(l.name)}`).join(' &nbsp; ')}</p>` : ''}
      ${nearLines(s).length ? `<div class="acts">${nearLines(s).map(o => `<button class="btn" data-act="attach" data-line="${o.l.id}"><span class="dot" style="--c:${o.l.color};width:12px;height:12px"></span>${esc(o.l.name)}에 편입 (${fmtKm(o.off)})</button>`).join('')}</div>` : ''}
      <div class="acts"><button class="btn" data-act="cpop" ${popFailed.has(s.id) ? '' : 'hidden'}>${ico('pop')}인구 다시 계산</button><button class="btn danger" data-act="delst">${ico('trash')}역 삭제</button></div>
      <p class="tip">편입 버튼을 누르거나 역을 끌어 선로 가까이 놓으면 그 선로에 편입돼요. 편입된 선로는 역을 옮길 때 함께 움직여요. 인구는 역을 만들거나 옮기면 바로 계산해요.</p>`;
    elevAt(s.lat, s.lng).then(h => { const e = $('#elev'); if (e && isSel('station', s.id)) e.textContent = h == null ? '?' : Math.round(h) + ' m'; });
  } else if (mode === 'spec') {
    html = specSheet();
  } else if (mode === 'station') {
    html = `<p class="hint"><b>역</b>빈 곳을 탭하면 역이 생기고, 선로 위를 탭하면 그 선로에 편입된 역이 생겨요. 기존 역을 탭하면 이름을 바꾸거나 끌어서 옮길 수 있어요.${placeFolder() ? ` 새 역은 '${esc(folderPath(placeFolder()))}' 폴더에 들어가요.` : ''}</p>`;
  }
  sheet.hidden = !html;
  if (sheet.innerHTML !== html) sheet.innerHTML = html;
  syncSpecForm();
  if (nearOpen && sel && sel.type === 'station' && getStation(sel.id)) loadNear(getStation(sel.id));
  if (sel && sel.type === 'line') { const l = getLine(sel.id), k = l && l.id + ':' + JSON.stringify(l.pts); if (l && profCache.has(k)) showProfile(l, profCache.get(k)); }
}
function showProfile(l, pr) {
  const box = $('#prof'); if (!box) return;
  const W = Math.max(240, box.clientWidth || sheet.clientWidth - 28);
  box.innerHTML = profileSVG(pr, l, W) + `<div class="stats"><div><b>${(pr.maxG * 100).toFixed(1)}%</b><span>최대 경사*</span></div><div><b>${Math.round(pr.min)}–${Math.round(pr.max)}</b><span>고도 범위 m</span></div><div><b class="sm">↑${Math.round(pr.climb)} ↓${Math.round(pr.fall)}</b><span>오르내림 m</span></div></div><p class="tip" style="margin-top:-4px">*200m 구간 평균, 지형 기준(교량·터널 제외). 세로선은 가장 가파른 곳, 점선은 역.</p>`;
}
sheet.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act, l = sel && sel.type === 'line' && getLine(sel.id), s = sel && sel.type === 'station' && getStation(sel.id);
  if (act === 'dpop') undo();
  else if (act === 'dcancel') cancelDraft();
  else if (act === 'dfinish') finishDraft();
  else if (act === 'close') { sel = null; renderAll(); }
  else if (act === 'color' && l) { const b4 = snapshot(); l.color = b.dataset.c; commit(b4); }
  else if (act === 'reverse' && l) { const b4 = snapshot(); flipLine(l); sel.v = null; commit(b4); toast('방향을 뒤집었어요. 이어 그리기는 이제 반대쪽 끝에서 시작해요.'); }
  else if (act === 'extend' && l) { draft = { pts: l.pts.map(p => p.slice()), ext: l.id }; sel = null; setMode('line'); }
  else if (act === 'fit' && l) fitTo(l.pts);
  else if (act === 'attach' && s) {
    const o = nearLines(s).find(x => x.l.id === b.dataset.line);
    if (o) { const b4 = snapshot(); attachStation(s, o); commit(b4); toast(`${o.l.name}에 편입했어요`); }
  }
  else if (act === 'delpt' && l && sel.v != null) {
    if (l.pts.length <= 2) return toast('선로에는 점이 두 개 이상 있어야 해요. 노선 삭제를 쓰세요.');
    const b4 = snapshot(); delPt(l, sel.v); sel.v = null; commit(b4);
  }
  else if (act === 'delline' && l) { const b4 = snapshot(); plan.lines = plan.lines.filter(x => x !== l); sel = null; commit(b4); toast(`${l.name} 삭제됨`, 4000, true); }
  else if (act === 'delst' && s) { const b4 = snapshot(); plan.stations = plan.stations.filter(x => x !== s); sel = null; commit(b4); toast(`${s.name} 삭제됨`, 4000, true); }
  else if (act === 'prof' && l) {
    b.disabled = true; b.textContent = '지형 불러오는 중…';
    try { const pr = await computeProfile(l); if (isSel('line', l.id)) showProfile(l, pr); }
    catch { b.disabled = false; b.textContent = '지형을 불러오지 못했어요. 다시 시도'; }
  }
  else if (act === 'cpop' && s) { popFailed.delete(s.id); b.hidden = true; if ($('#cpop')) $('#cpop').textContent = '계산 중…'; queuePop(s); }
  else if (act === 'ncopy') toast(await copyText(b.dataset.name) ? `'${b.dataset.name}' 복사했어요` : '복사하지 못했어요');
  else if (act === 'nretry' && s) { nearCache.delete(stKey(s)); $('#nearBody').innerHTML = nearBody(s); loadNear(s); }
});
sheet.addEventListener('toggle', e => { // toggle은 위로 전달되지 않아 capture로 받는다
  if (e.target.id !== 'near') return;
  nearOpen = e.target.open;
  const s = sel && sel.type === 'station' && getStation(sel.id); if (nearOpen && s) loadNear(s);
}, true);
let nameBefore = null;
sheet.addEventListener('focusin', e => { if (e.target.id === 'nm') nameBefore = snapshot(); });
sheet.addEventListener('input', e => {
  if (e.target.id !== 'nm' || !sel) return;
  const o = sel.type === 'line' ? getLine(sel.id) : getStation(sel.id); if (!o) return;
  o.name = e.target.value.slice(0, 40);
  if (sel.type === 'station' && stationLayers.has(o.id)) setLabel(stationLayers.get(o.id), o);
});
sheet.addEventListener('change', e => {
  if (e.target.id === 'nm' && nameBefore) { const b4 = nameBefore; nameBefore = null; commitQuiet(b4); }
});
sheet.addEventListener('keydown', e => { if (e.target.id === 'nm' && e.key === 'Enter') e.target.blur(); });
function fitTo(pts) {
  if (!pts.length) return;
  const wide = innerWidth >= 760;
  map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [wide ? 410 : 30, 80], paddingBottomRight: [wide ? 70 : 30, wide ? 110 : Math.min(innerHeight * .5, 360)], maxZoom: 16 });
}

/* ---------- toolbar, toast, modal ---------- */
for (const b of document.querySelectorAll('[data-mode]')) b.addEventListener('click', () => setMode(b.dataset.mode));
$('#undo').addEventListener('click', undo);
$('#redo').addEventListener('click', redo);
let toastT;
function toast(msg, ms = 2600, withUndo = false) {
  const t = $('#toast'); t.innerHTML = `<span>${esc(msg)}</span>${withUndo ? '<button type="button">되돌리기</button>' : ''}`;
  if (withUndo) t.querySelector('button').onclick = () => { undo(); t.hidden = true; };
  t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms);
}
const modal = $('#modal'), mbox = $('#mbox');
let onModalClose = null;
function openModal(html, label) { mbox.innerHTML = html; mbox.setAttribute('aria-label', label); modal.hidden = false; mbox.scrollTop = 0; }
function closeModal() { modal.hidden = true; mbox.innerHTML = ''; if (onModalClose) { const f = onModalClose; onModalClose = null; f(); } }
modal.addEventListener('click', e => { if (e.target === modal || e.target.closest('[data-act=mclose]')) closeModal(); });
const mhead = t => `<div class="mhead"><h2>${t}</h2><button class="ib" data-act="mclose" aria-label="닫기">${ico('x')}</button></div>`;

/* layers panel */
const getPath = k => k.split('.').reduce((o, p) => o[p], S);
function setPath(k, v) { const p = k.split('.'), last = p.pop(); p.reduce((o, q) => o[q], S)[last] = v; }
function fld(label, k, min, max, step, fmt = v => v) {
  return `<label class="fld"><span>${label}</span><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${getPath(k)}"><output data-o="${k}">${fmt(getPath(k))}</output></label>`;
}
const pct = v => Math.round(v * 100) + '%';
const popLegend = () => `<span>${POP_LO}</span><span>${fmtInt(S.pop.max / 2)}</span><span>${fmtInt(S.pop.max)} 이상</span>`;
function layersHTML() {
  const T = S.terrain;
  return mhead('지도 레이어') +
    `<label class="fld"><span>선로 색</span><select data-k="line.by" data-str="1"><option value="color">노선 색</option><option value="speed" ${S.line.by === 'speed' ? 'selected' : ''}>최고속도</option></select></label>
    <h3>기본 지도 <label class="sw2"><input type="checkbox" data-k="base.on" ${S.base.on ? 'checked' : ''} aria-label="기본 지도 켜기"><i></i></label></h3>
    ${fld('불투명도', 'base.opacity', 0.1, 1, 0.05, pct)}${fld('흑백', 'base.gray', 0, 1, 0.05, pct)}
    <h3>높이맵 <label class="sw2"><input type="checkbox" data-k="terrain.on" ${T.on ? 'checked' : ''} aria-label="높이맵 켜기"><i></i></label></h3>
    ${fld('불투명도', 'terrain.opacity', 0.1, 1, 0.05, pct)}${fld('음영', 'terrain.shade', 0, 1, 0.05, pct)}
    <label class="fld"><span>흑백 기준</span><select data-k="terrain.mode" data-str="1"><option value="slope" ${T.mode !== 'height' ? 'selected' : ''}>경사 (평지는 밝게)</option><option value="height" ${T.mode === 'height' ? 'selected' : ''}>고도 (낮은 곳은 밝게)</option></select></label>
    ${T.mode !== 'height' ? `${fld('가장 진하게', 'terrain.slopeMax', 5, 60, 1, v => v + '%')}
    <div class="ramp" style="background:linear-gradient(90deg,#fff,#464646);box-shadow:inset 0 0 0 1px var(--line)"></div><div class="rlab" id="trlab"><span>평지 0%</span><span>${T.slopeMax}% 이상</span></div>` :
    `<div class="fld"><span>색 범위</span><input type="number" data-k="terrain.min" value="${T.min}" step="10" inputmode="numeric" aria-label="최저 고도"><span>–</span><input type="number" data-k="terrain.max" value="${T.max}" step="10" inputmode="numeric" aria-label="최고 고도"><span style="color:var(--mute)">m</span></div>
    <div class="chips">${[[0, 100], [0, 300], [0, 800], [0, 2000], [0, 5000]].map(([a, b]) => `<button class="btn" data-range="${a},${b}">${a}–${fmtInt(b)}</button>`).join('')}<button class="btn pri" data-act="auto">화면 기준 자동</button></div>
    <div class="ramp" style="background:linear-gradient(90deg,#fff,#464646);box-shadow:inset 0 0 0 1px var(--line)"></div><div class="rlab" id="trlab"><span>${fmtInt(T.min)} m 이하</span><span>${fmtInt(T.max)} m 이상</span></div>`}
    <label class="fld"><span>등고선</span><select data-k="terrain.contour">${[0, 2, 5, 10, 20, 50, 100, 200].map(v => `<option value="${v}" ${v === T.contour ? 'selected' : ''}>${v ? v + ' m 간격 (5칸마다 굵게)' : '없음'}</option>`).join('')}</select></label>
    <h3>인구밀도 <label class="sw2"><input type="checkbox" data-k="pop.on" ${S.pop.on ? 'checked' : ''} aria-label="인구밀도 켜기"><i></i></label></h3>
    ${fld('진하기', 'pop.opacity', 0.1, 1, 0.05, pct)}${fld('색 최대값', 'pop.max', 5000, 60000, 1000, fmtInt)}
    <div class="ramp" style="background:${TURBO_CSS}"></div><div class="rlab" id="prlab">${popLegend()}</div>
    <p class="tip" style="margin-top:4px">명/km², 선형 눈금. 밀도가 낮을수록 투명하게 그려서 아래 지도와 높이맵이 보여요. 진하기는 가장 밀집한 곳의 불투명도예요. 100명/km² 미만은 표시하지 않고, 많이 축소하면 빨리 불러오려고 1km 자료를 써요.${popClient ? '' : '<br><b>지금은 서버가 픽셀 읽기를 막아서 밀도별 투명도 없이 그리고 있어요.</b>'}</p>
    <h3>역세권 원 <label class="sw2"><input type="checkbox" data-k="catchment.on" ${S.catchment.on ? 'checked' : ''} aria-label="역세권 원 켜기"><i></i></label></h3>
    <p class="tip" style="margin-top:0">모든 역에 반경 2.5 km 원을 그려요. 역 인구도 이 범위로 계산해요.</p>
    <div class="acts"><button class="btn" data-act="lreset">레이어 설정 기본값으로</button></div>
    <p class="src">지도 © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> 기여자 · 지형 <a href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</a> (SRTM 등, 대략 30m) · 인구 <a href="https://www.worldpop.org/">WorldPop</a> 2020 100m·1km (CC BY 4.0), Esri 이미지 서비스 경유 · 주변 지명 <a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a>.<br>NIMBY Rails 게임은 GHSL 인구 데이터를 써서 실제 게임의 인구 분포·역세권 수치와는 다를 수 있어요.</p>`;
}
$('#layersBtn').addEventListener('click', () => openModal(layersHTML(), '지도 레이어'));
function onSetting(k) {
  saveSettings();
  if (k.startsWith('terrain.') && k !== 'terrain.on' && k !== 'terrain.opacity') repaintSoon();
  if (k === 'pop.max') popRedraw();
  if (k === 'line.by') renderLines();
  if (k === 'pop.opacity' && popClient) repaintPop();
  applyLayers();
}
mbox.addEventListener('input', e => {
  const k = e.target.dataset.k; if (!k) return;
  const t = e.target;
  let v = t.type === 'checkbox' ? t.checked : t.dataset.str ? t.value : Number(t.value);
  if (t.type !== 'checkbox' && !t.dataset.str && !isFinite(v)) return;
  if (k === 'terrain.min' || k === 'terrain.max') { if (t.value === '') return; v = clamp(Math.round(v), -500, 9000); }
  setPath(k, v);
  const o = mbox.querySelector(`[data-o="${k}"]`); if (o) o.textContent = k === 'terrain.slopeMax' ? v + '%' : k === 'pop.max' ? fmtInt(v) : pct(v);
  if (k === 'terrain.slopeMax') { const r = mbox.querySelector('#trlab'); if (r) r.innerHTML = `<span>평지 0%</span><span>${v}% 이상</span>`; }
  if (k === 'terrain.mode') { onSetting(k); const top = mbox.scrollTop; mbox.innerHTML = layersHTML(); mbox.scrollTop = top; return; }
  if (k === 'pop.max') { const r = mbox.querySelector('#prlab'); if (r) r.innerHTML = popLegend(); }
  if (k === 'terrain.min' || k === 'terrain.max') { const r = mbox.querySelector('#trlab'); if (r) r.innerHTML = `<span>${fmtInt(S.terrain.min)} m 이하</span><span>${fmtInt(S.terrain.max)} m 이상</span>`; }
  onSetting(k);
});
function setRange(a, b) {
  if (b <= a) b = a + 10;
  S.terrain.min = a; S.terrain.max = b; onSetting('terrain.min');
  if (!modal.hidden && mbox.querySelector('[data-k="terrain.mode"]')) { const top = mbox.scrollTop; mbox.innerHTML = layersHTML(); mbox.scrollTop = top; }
}
async function autoRange() {
  const z = clamp(Math.round(map.getZoom()), 3, 15), b = map.getBounds(), n = 2 ** z;
  const P = ll => map.project(ll, z).divideBy(256);
  const nw = P(b.getNorthWest()), se = P(b.getSouthEast());
  const x0 = Math.floor(nw.x), x1 = Math.floor(se.x), y0 = Math.max(0, Math.floor(nw.y)), y1 = Math.min(n - 1, Math.floor(se.y));
  const jobs = [];
  for (let x = x0; x <= x1 && jobs.length < 64; x++) for (let y = y0; y <= y1 && jobs.length < 64; y++) jobs.push(loadDem(z, x, y).then(t => [t, x, y]));
  const vals = [];
  for (const [t, x, y] of await Promise.all(jobs)) {
    if (!t) continue;
    for (let py = 0; py < 256; py += 4) for (let px = 0; px < 256; px += 4) {
      const gx = x + px / 256, gy = y + py / 256;
      if (gx < nw.x || gx > se.x || gy < nw.y || gy > se.y) continue;
      const v = t.h[py * 256 + px]; if (v > 0) vals.push(v);
    }
  }
  if (vals.length < 10) return toast('이 화면에서는 육지 고도를 찾지 못했어요');
  vals.sort((a, b) => a - b);
  const lo = vals[Math.floor(vals.length * .02)], hi = vals[Math.floor(vals.length * .98)];
  const st = hi - lo > 1000 ? 100 : hi - lo > 200 ? 20 : 5;
  setRange(Math.floor(lo / st) * st, Math.ceil(hi / st) * st);
  toast(`색 범위를 ${fmtInt(S.terrain.min)}–${fmtInt(S.terrain.max)} m로 맞췄어요`);
}
mbox.addEventListener('click', e => {
  const r = e.target.closest('[data-range]'); if (r) { const [a, b] = r.dataset.range.split(',').map(Number); setRange(a, b); return; }
  const a = e.target.closest('[data-act]'); if (!a) return;
  if (a.dataset.act === 'auto') autoRange();
  if (a.dataset.act === 'lreset') {
    for (const k in DEFAULTS) S[k] = DEFAULTS[k] && typeof DEFAULTS[k] === 'object' ? { ...DEFAULTS[k] } : DEFAULTS[k];
    saveSettings(); applyLayers(); repaintTerrain(); repaintPop(); popRedraw(); renderLines(); renderSheet();
    const top = mbox.scrollTop; mbox.innerHTML = layersHTML(); mbox.scrollTop = top; toast('레이어 설정을 기본값으로 되돌렸어요');
  }
});

/* plan menu */
function planStats(p) { return `노선 ${p.lines.length} · 역 ${p.stations.length}`; }
function menuHTML() {
  const plans = Object.values(store.plans).sort((a, b) => b.updated - a.updated);
  return mhead('계획') +
    `<label class="fld"><span>이름</span><input type="text" id="pname" value="${esc(plan.name)}" maxlength="50"></label>
    <h3>공유·백업</h3>
    <div class="acts" style="margin-top:0"><button class="btn" data-act="share">${ico('share')}링크로 보내기</button><button class="btn" data-act="export">${ico('down')}GeoJSON 저장</button><button class="btn" data-act="import">${ico('up')}파일 불러오기</button></div>
    <p class="tip">계획은 이 브라우저에 자동 저장돼요. 휴대폰에서 그린 걸 PC로 옮길 땐 링크로 보내거나 GeoJSON 파일을 쓰세요.</p>
    <h3>저장된 계획</h3>
    ${plans.map(p => `<button class="prow" data-plan="${p.id}" aria-current="${p.id === plan.id}"><span class="nm">${esc(p.name)}</span><small>${planStats(p)} · ${new Date(p.updated).toLocaleDateString('ko-KR')}</small></button>`).join('')}
    <div class="acts"><button class="btn" data-act="pnew">${ico('plus')}새 계획</button><button class="btn" data-act="pdup">${ico('copy')}복제</button><button class="btn danger" data-act="pdel">${ico('trash')}이 계획 삭제</button></div>`;
}
let shareURL = null;
function prepShare() { shareURL = null; const p = plan; encodePlan(p).then(c => { if (p === plan) shareURL = location.href.split('#')[0] + '#p=' + c; }); }
function openMenu() { openModal(menuHTML(), '계획 메뉴'); prepShare(); }
$('#menuBtn').addEventListener('click', openMenu);
function switchPlan(p) {
  if (mode === 'line') { draft = null; }
  mode = 'pan'; sel = null; draft = null; clearPick(); hist.undo.length = hist.redo.length = 0;
  plan = p; persist();
  popQueue.clear(); popTotal = popBusy; showPopLoad(); // 이전 계획에서 기다리던 역은 그만둔다
  for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === 'pan'));
  mapEl.classList.remove('drawing'); map.doubleClickZoom.enable();
  if (p.view) map.setView([p.view.lat, p.view.lng], p.view.z);
  else { const pts = [...p.lines.flatMap(l => l.pts), ...p.stations.map(s => [s.lat, s.lng])]; if (pts.length) fitTo(pts); }
  renderAll();
}
mbox.addEventListener('change', e => { if (e.target.id === 'pname') { plan.name = e.target.value.trim().slice(0, 50) || '이름 없는 계획'; save(); prepShare(); } });
mbox.addEventListener('click', async e => {
  const pb = e.target.closest('[data-plan]');
  if (pb) { const p = store.plans[pb.dataset.plan]; if (p && p !== plan) { switchPlan(p); toast(`'${p.name}' 열림`); } closeModal(); return; }
  const a = e.target.closest('[data-act]'); if (!a) return;
  const act = a.dataset.act;
  if (['pnew', 'pdup', 'pdelyes'].includes(act)) setTimeout(prepShare, 0);
  if (act === 'pnew') { const n = Object.keys(store.plans).length + 1; const p = newPlan('새 계획 ' + n); const c = map.getCenter(); p.view = { lat: r5(c.lat), lng: r5(c.lng), z: map.getZoom() }; store.plans[p.id] = p; switchPlan(p); mbox.innerHTML = menuHTML(); }
  else if (act === 'pdup') { const p = JSON.parse(JSON.stringify(plan)); p.id = uid(); p.name = plan.name + ' 사본'; p.updated = Date.now(); store.plans[p.id] = p; switchPlan(p); mbox.innerHTML = menuHTML(); toast('사본을 만들었어요'); }
  else if (act === 'pdel') {
    mbox.innerHTML = mhead('계획 삭제') + `<p>'${esc(plan.name)}' (${planStats(plan)})을 지울까요? 되돌릴 수 없어요. 필요하면 먼저 GeoJSON으로 저장하세요.</p><div class="acts"><button class="btn" data-act="pdelno">취소</button><button class="btn pri" data-act="pdelyes">${ico('trash')}삭제</button></div>`;
  }
  else if (act === 'pdelno') mbox.innerHTML = menuHTML();
  else if (act === 'pdelyes') {
    delete store.plans[plan.id];
    let next = Object.values(store.plans).sort((a, b) => b.updated - a.updated)[0];
    if (!next) { next = newPlan('내 철도망'); store.plans[next.id] = next; }
    switchPlan(next); mbox.innerHTML = menuHTML(); toast('계획을 삭제했어요');
  }
  else if (act === 'export') { download(safeName(plan.name) + '.geojson', JSON.stringify(toGeoJSON(plan), null, 1), 'application/geo+json'); }
  else if (act === 'import') $('#file').click();
  else if (act === 'share') shareLink();
  else if (act === 'copyagain') { const ta = mbox.querySelector('textarea'); ta.select(); copyText(ta.value).then(ok => toast(ok ? '복사했어요' : '길게 눌러 직접 복사하세요')); }
});
