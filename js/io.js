/* 내보내기·가져오기·공유 링크, 내 위치, 단축키, 시작 */
'use strict';

/* export / import / share */
const safeName = s => (s || 'plan').replace(/[\\/:*?"<>|#&'%]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'plan';
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
/* 폴더 목록: 맨 위 폴더는 '이름', 하위 폴더는 ['이름', 상위 폴더의 번호]. 번호는 이 목록의 순서이고 상위가 늘 먼저 나온다 */
const packFolders = fs => fs.map(f => { const i = fs.findIndex(g => g.id === f.parent); return i < 0 ? f.name : [f.name, i]; });
function unpackFolders(list, extra) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const [name, up] = Array.isArray(x) ? x : [x];
    out.push(typeof name === 'string' && name ? { id: uid(), name: name.slice(0, 40), ...extra, ...(Number.isInteger(up) && out[up] ? { parent: out[up].id } : {}) } : null);
  }
  return out;
}
function toGeoJSON(p) {
  const lf = folderTree(p, 'line'), sf = folderTree(p, 'station');
  const inFolder = (fs, o) => { const i = fs.findIndex(f => f.id === o.folder); return i < 0 ? {} : { folder: fs[i].name, folder_index: i }; };
  return {
    type: 'FeatureCollection', nimbyPlanner: { version: 1, name: p.name, view: p.view, ...(lf.length ? { folders: packFolders(lf) } : {}), ...(sf.length ? { stationFolders: packFolders(sf) } : {}) },
    features: [
      ...p.lines.map(l => ({ type: 'Feature', properties: { kind: 'line', name: l.name, color: l.color, stroke: l.color, 'stroke-width': 4, length_m: Math.round(lineLen(l.pts)), ...(l.spec ? { segment_specs: packSpec(l) } : {}), ...inFolder(lf, l) }, geometry: { type: 'LineString', coordinates: l.pts.map(q => [r5(q[1]), r5(q[0])]) } })),
      ...p.stations.map(s => ({ type: 'Feature', properties: { kind: 'station', name: s.name, radius_m: CATCH_R, ...(popReady(s) ? { population_2_5km: s.pop } : {}), ...inFolder(sf, s) }, geometry: { type: 'Point', coordinates: [r5(s.lng), r5(s.lat)] } }))
    ]
  };
}
/* 구간 사양을 같은 값끼리 묶은 [구간 수, 선로 수, 최고속도, 상태]. 정하지 않은 값은 0, 상태만 -1 */
const packSpec = l => runsOf(l).map(({ a, b, s }) => [b - a, s.n || 0, s.v || 0, s.b ?? -1]);
function unpackSpec(l, runs) {
  if (!Array.isArray(runs) || runs.some(r => !Array.isArray(r) || !Number.isInteger(r[0]) || r[0] < 1) || runs.reduce((n, r) => n + r[0], 0) !== l.pts.length - 1) return; // 구간 수가 맞지 않으면 엉뚱한 곳에 붙으니 쓰지 않는다
  putSpec(l, runs.flatMap(([k, n, v, b]) => Array.from({ length: k }, () => cleanSpec({ n, v, b }))));
}
const okLL = c => Array.isArray(c) && isFinite(c[0]) && isFinite(c[1]) && Math.abs(c[1]) <= 90 && Math.abs(c[0]) <= 180;
function fromGeoJSON(gj, fallback) {
  const meta = gj && gj.nimbyPlanner || {};
  const p = newPlan(String(meta.name || fallback || '불러온 계획').slice(0, 50));
  if (meta.view && isFinite(meta.view.lat) && isFinite(meta.view.lng) && isFinite(meta.view.z)) p.view = { lat: +meta.view.lat, lng: +meta.view.lng, z: clamp(+meta.view.z, 3, 19) };
  const fl = { line: unpackFolders(meta.folders), station: unpackFolders(meta.stationFolders, { kind: 'station' }) };
  const folders = [...fl.line, ...fl.station].filter(Boolean);
  if (folders.length) p.folders = folders;
  const toFolder = (kind, pr) => { const f = Number.isInteger(pr.folder_index) ? fl[kind][pr.folder_index] : fl[kind].find(f => f && f.name === pr.folder); return f ? { folder: f.id } : {}; }; // 번호가 없던 때의 파일은 이름으로 찾는다
  const feats = gj.type === 'FeatureCollection' ? gj.features || [] : gj.type === 'Feature' ? [gj] : [];
  const addLine = (coords, pr) => {
    const pts = (coords || []).filter(okLL).map(c => [+c[1], +c[0]]);
    if (pts.length < 2) return;
    const c = pr.color || pr.stroke;
    p.lines.push({ id: uid(), name: String(pr.name || (p.lines.length + 1) + '호선').slice(0, 40), color: okColor(c) ? c.toLowerCase() : COLORS[p.lines.length % COLORS.length], pts, ...toFolder('line', pr) });
    unpackSpec(p.lines[p.lines.length - 1], pr.segment_specs);
  };
  for (const f of feats) {
    const g = f && f.geometry, pr = (f && f.properties) || {};
    if (!g) continue;
    if (g.type === 'LineString') addLine(g.coordinates, pr);
    else if (g.type === 'MultiLineString') (g.coordinates || []).forEach(c => addLine(c, pr));
    else if (g.type === 'Point' && okLL(g.coordinates)) {
      const st = { id: uid(), name: String(pr.name || '역 ' + (p.stations.length + 1)).slice(0, 40), lat: +g.coordinates[1], lng: +g.coordinates[0], ...toFolder('station', pr) };
      if (Number.isFinite(pr.population_2_5km) && pr.population_2_5km >= 0) { st.pop = Math.round(pr.population_2_5km); st.popKey = stKey(st); } // 내보낼 때 적어 둔 값이라 다시 계산하지 않는다
      p.stations.push(st);
    }
  }
  return p;
}
function addImported(p) {
  if (!p.lines.length && !p.stations.length) return toast('불러올 선로나 역이 없어요');
  const known = new Map(Object.values(store.plans).flatMap(q => q.stations.filter(popReady).map(s => [s.popKey, s.pop]))); // 저장된 계획에서 같은 자리 역의 인구를 가져온다(공유 링크에는 인구가 없다)
  for (const s of p.stations) if (!popReady(s) && known.has(stKey(s))) { s.popKey = stKey(s); s.pop = known.get(s.popKey); }
  store.plans[p.id] = p; p.updated = Date.now(); switchPlan(p);
  toast(`'${p.name}' 불러옴 · ${planStats(p)}`, 3500);
}
$('#file').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const p = fromGeoJSON(JSON.parse(await f.text()), f.name.replace(/\.(geo)?json$/i, '')); closeModal(); addImported(p); }
  catch { toast('GeoJSON 파일을 읽지 못했어요'); }
});
const b64u = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = str => { const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4)); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
async function encodePlan(p) {
  const lf = folderTree(p, 'line'), sf = folderTree(p, 'station'), at = (fs, o) => fs.findIndex(f => f.id === o.folder);
  const json = JSON.stringify({ v: 1, n: p.name, w: p.view ? [p.view.lat, p.view.lng, p.view.z] : null, l: p.lines.map(l => [l.name, l.color, l.pts.map(q => [r5(q[0]), r5(q[1])]), ...(l.spec ? [at(lf, l), packSpec(l)] : at(lf, l) >= 0 ? [at(lf, l)] : [])]), s: p.stations.map(s => [s.name, r5(s.lat), r5(s.lng), ...(at(sf, s) >= 0 ? [0, at(sf, s)] : [])]), ...(lf.length ? { f: packFolders(lf) } : {}), ...(sf.length ? { g: packFolders(sf) } : {}) }); // 선로의 4번째 칸(폴더 번호)은 사양이 있는데 폴더가 없으면 -1, 5번째 칸은 구간 사양. 역의 4번째 칸은 옛 링크의 반경 자리라 0으로 비워 둔다
  const raw = new TextEncoder().encode(json);
  if (window.CompressionStream) {
    try { const buf = await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer(); return 'z' + b64u(new Uint8Array(buf)); } catch {}
  }
  return 'j' + b64u(raw);
}
async function decodePlan(str) {
  let bytes = unb64u(str.slice(1));
  if (str[0] === 'z') bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  const d = JSON.parse(new TextDecoder().decode(bytes));
  const gj = { type: 'FeatureCollection', nimbyPlanner: { name: d.n, view: d.w ? { lat: d.w[0], lng: d.w[1], z: d.w[2] } : null, folders: d.f, stationFolders: d.g }, features: [
    ...(d.l || []).map(l => ({ type: 'Feature', properties: { name: l[0], color: l[1], folder_index: l[3], segment_specs: l[4] }, geometry: { type: 'LineString', coordinates: (l[2] || []).map(q => [q[1], q[0]]) } })),
    ...(d.s || []).map(s => ({ type: 'Feature', properties: { name: s[0], ...(s[3] ? { radius_m: s[3], radius_custom: true } : {}), folder_index: s[4] }, geometry: { type: 'Point', coordinates: [s[2], s[1]] } }))] };
  return fromGeoJSON(gj, '공유받은 계획');
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; }
  catch {
    const ta = document.createElement('textarea'); ta.value = t; ta.style.cssText = 'position:fixed;opacity:0;top:0'; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch {} ta.remove(); return ok;
  }
}
async function shareLink() {
  const url = shareURL || location.href.split('#')[0] + '#p=' + await encodePlan(plan);
  if (navigator.share && matchMedia('(pointer:coarse)').matches) {
    try { await navigator.share({ title: plan.name, text: `${plan.name} (${planStats(plan)})`, url }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
  }
  const ok = await copyText(url);
  mbox.innerHTML = mhead('링크로 보내기') + `<p class="tip" style="margin-top:0">${ok ? '링크를 복사했어요. ' : ''}이 링크를 다른 기기에서 열면 계획을 새 계획으로 불러올 수 있어요. 링크 길이 ${fmtInt(url.length)}자.</p><textarea class="copy" readonly>${esc(url)}</textarea><div class="acts"><button class="btn pri" data-act="copyagain">${ico('copy')}다시 복사</button><button class="btn" data-act="back">메뉴로</button></div>`;
  mbox.querySelector('[data-act=back]').onclick = () => { mbox.innerHTML = menuHTML(); };
}
async function checkHash() {
  const m = location.hash.match(/^#p=([A-Za-z0-9_-]+)$/);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const p = await decodePlan(m[1]);
    openModal(mhead('공유받은 계획') + `<p><b>${esc(p.name)}</b><br><span class="tip">${planStats(p)}</span></p><p class="tip">새 계획으로 추가돼요. 지금 계획은 그대로 남아요.</p><div class="acts"><button class="btn" data-act="mclose">무시</button><button class="btn pri" id="takeShared">${ico('down')}불러오기</button></div>`, '공유받은 계획');
    $('#takeShared').onclick = () => { closeModal(); addImported(p); };
  } catch { toast('공유 링크를 읽지 못했어요'); }
}

/* locate */
let meMarker = null;
$('#locBtn').addEventListener('click', () => {
  if (!navigator.geolocation) return toast('이 브라우저는 위치를 지원하지 않아요');
  toast('위치 찾는 중…', 8000);
  navigator.geolocation.getCurrentPosition(p => {
    const ll = [p.coords.latitude, p.coords.longitude];
    if (meMarker) meMarker.remove();
    meMarker = L.marker(ll, { interactive: false, keyboard: false, icon: L.divIcon({ className: 'hd', html: '<div class="me"></div>', iconSize: [16, 16] }) }).addTo(map);
    map.setView(ll, Math.max(map.getZoom(), 14)); $('#toast').hidden = true;
  }, () => toast('위치를 가져오지 못했어요. 브라우저 권한을 확인하세요.'), { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
});

/* keyboard */
document.addEventListener('keydown', e => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  if (e.key === 'Escape') {
    if (!modal.hidden) return closeModal();
    if (typing) return e.target.blur();
    if (mode === 'line') return cancelDraft();
    if (mode === 'spec') { if (!boxing && !specSel.size) return setMode('pan'); boxing ? setBoxing(false) : clearPick(); return pickChanged(); }
    if (sel) { sel = null; renderAll(); }
    return;
  }
  if (typing || !modal.hidden) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); }
  else if (e.key === 'Enter' && mode === 'line') finishDraft();
  else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) {
    e.preventDefault();
    const act = sel.type === 'line' ? (sel.v != null ? 'delpt' : 'delline') : 'delst';
    sheet.querySelector(`[data-act=${act}]`)?.click();
  }
  else if (!e.ctrlKey && !e.metaKey && !e.altKey && ['1', '2', '3', '4'].includes(e.key)) setMode(['pan', 'station', 'line', 'spec'][+e.key - 1]);
});
addEventListener('resize', debounce(() => {
  if (!sel || sel.type !== 'line') return;
  const l = getLine(sel.id), k = l && l.id + ':' + JSON.stringify(l.pts);
  if (l && profCache.has(k)) showProfile(l, profCache.get(k));
}, 200));

/* boot */
if (location.hash === '#debug') window.__nrp = { S, map, get sel() { return sel; }, repaintTerrain, paintTerrain, loadDem, get popClient() { return popClient; } };
applyLayers();
renderAll();
checkHash();
if (!plan.lines.length && !plan.stations.length && !location.hash) setTimeout(() => toast('아래 ‘선로’로 그리기 시작하세요. 지도를 길게 누르면 그 지점의 고도와 인구밀도가 보여요.', 6000), 600);
