/* 저장(localStorage), 레이어 설정, 되돌리기 기록 */
'use strict';

/* ---------- storage ---------- */
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }
};
const KEY_PLANS = 'nrplan.plans.v1', KEY_SET = 'nrplan.settings.v1';
const DEFAULTS = {
  base: { on: true, opacity: 1, gray: 0 },
  terrain: { on: true, opacity: 0.5, mode: 'slope', slopeMax: 30, min: 0, max: 150, contour: 20, shade: 0.5 },
  pop: { on: true, opacity: 0.8, max: 30000 },
  catchment: { on: true },
  line: { by: 'color' }, // 선로 색: 'color'(노선 색) | 'speed'(최고속도)
  ver: 4
};
function deepMerge(base, over) {
  const o = { ...base };
  if (over && typeof over === 'object') for (const k in base) {
    if (!(k in over)) continue;
    if (base[k] && typeof base[k] === 'object') o[k] = deepMerge(base[k], over[k]);
    else if (typeof over[k] === typeof base[k]) o[k] = over[k];
  }
  return o;
}
const rawSet = LS.get(KEY_SET, {}) || {};
const oldVer = rawSet.ver || 1;
if (oldVer < 2) delete rawSet.catchment;                          // v2: 역세권 기본 2.5 km, 원 표시 켬
if (oldVer < 3 && rawSet.terrain) rawSet.terrain.shade = 0.5;     // v3: 흑백 높이맵, 음영 50%
const S = deepMerge(DEFAULTS, rawSet);
if (oldVer < 4) { S.pop.opacity = DEFAULTS.pop.opacity; LS.set(KEY_SET, S); } // v4: 인구 불투명도 = 가장 밀집한 곳 기준
const fmtR = m => m >= 1000 ? (m / 1000).toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + ' km' : Math.round(m) + ' m';
const CATCH_R = 2500; // 역세권 반경 (고정)
const radiusOf = () => CATCH_R;
const fmtPop = n => n >= 10000 ? (n / 10000).toFixed(n >= 100000 ? 0 : 1) + '만' : fmtInt(n);
const stKey = s => r5(s.lat) + ',' + r5(s.lng);
const popReady = s => !!s && s.popKey === stKey(s) && isFinite(s.pop);
const saveSettings = debounce(() => LS.set(KEY_SET, S), 300);

function newPlan(name) { return { id: uid(), name, updated: Date.now(), view: null, lines: [], stations: [] }; }
let store = LS.get(KEY_PLANS, null);
if (!store || typeof store.plans !== 'object' || !Object.keys(store.plans).length) {
  const p = newPlan('내 철도망'); store = { current: p.id, plans: { [p.id]: p } };
}
let plan = store.plans[store.current] || Object.values(store.plans)[0];
let warnedStorage = false;
function persist() {
  store.current = plan.id; store.plans[plan.id] = plan;
  if (!LS.set(KEY_PLANS, store) && !warnedStorage) { warnedStorage = true; toast('이 브라우저에 저장할 수 없어요. 메뉴의 내보내기로 백업해 두세요.', 5000); }
}
function save() { plan.updated = Date.now(); persist(); }

/* history */
const hist = { undo: [], redo: [] };
const snapshot = () => JSON.stringify({ lines: plan.lines, stations: plan.stations, folders: plan.folders });
function commit(before) {
  if (before === snapshot()) { renderAll(); return; }
  hist.undo.push(before); if (hist.undo.length > 150) hist.undo.shift();
  hist.redo.length = 0; save(); renderAll();
}
function commitQuiet(before) {
  if (before === snapshot()) return;
  hist.undo.push(before); if (hist.undo.length > 150) hist.undo.shift();
  hist.redo.length = 0; save(); renderLines(); renderStations(); updateUndo();
}
function restore(s) {
  const d = JSON.parse(s), was = new Map(plan.lines.map(l => [l.id, l])); plan.lines = d.lines; plan.stations = d.stations;
  if (d.folders) plan.folders = d.folders; else delete plan.folders;
  if (sel && !(sel.type === 'line' ? getLine(sel.id) : getStation(sel.id))) sel = null;
  if (sel && sel.type === 'line' && sel.v != null && sel.v >= getLine(sel.id).pts.length) sel.v = null;
  for (const id of [...specSel.keys()]) if (JSON.stringify(getLine(id)?.pts) !== JSON.stringify(was.get(id)?.pts)) specSel.delete(id); // 점이 달라지면 고른 구간의 번호가 맞지 않는다
  save(); renderAll(); refreshList();
}
function undo() {
  if (mode === 'line' && draft) { const base = draft.ext ? (getLine(draft.ext)?.pts.length || 0) : 0; if (draft.pts.length > base) { do draft.pts.pop(); while (draft.pts.length > base && viaPts.has(draft.pts[draft.pts.length - 1])); renderDraft(); renderSheet(); updateUndo(); } return; }
  if (!hist.undo.length) return; hist.redo.push(snapshot()); restore(hist.undo.pop());
}
function redo() { if (mode === 'line' || !hist.redo.length) return; hist.undo.push(snapshot()); restore(hist.redo.pop()); }

const getLine = id => plan.lines.find(l => l.id === id);
const getStation = id => plan.stations.find(s => s.id === id);
/* 구간 사양: 선로의 spec은 점과 점 사이마다 { n?: 선로 수, v?: 최고속도 km/h, b?: 1 지어짐 | 0 계획 } 또는 빈 칸이고, i번째 칸이 pts[i]와 pts[i+1] 사이다.
   spec도, 그 안의 칸과 값도 모두 없을 수 있다(미지정). 점의 번호가 달라지는 일은 꼭 addPt, delPt, flipLine으로 해야 사양이 밀리지 않는다 */
const NO_SPEC = Object.freeze({});
const specAt = (l, i) => l.spec?.[i] || NO_SPEC;
function cleanSpec(s) {
  const o = {};
  if (Number.isInteger(s?.n) && s.n >= 1 && s.n <= 99) o.n = s.n;
  if (Number.isInteger(s?.v) && s.v >= 1 && s.v <= 999) o.v = s.v;
  if (s?.b === 0 || s?.b === 1) o.b = s.b;
  return Object.keys(o).length ? o : null;
}
const fullSpec = l => Array.from({ length: l.pts.length - 1 }, (_, i) => l.spec?.[i] || null);
function putSpec(l, list) { if (list.some(Boolean)) l.spec = list; else delete l.spec; }
function setSpec(l, i, change) { const list = l.spec?.length === l.pts.length - 1 ? l.spec : fullSpec(l); list[i] = cleanSpec({ ...list[i], ...change }); putSpec(l, list); }
/* 구간 안에 점을 더하면 나뉜 두 구간이 같은 사양을 갖는다 */
function addPt(l, i, p) { const list = l.spec && fullSpec(l); l.pts.splice(i, 0, p); if (list) { list.splice(i, 0, list[i - 1] && { ...list[i - 1] }); putSpec(l, list); } }
/* 점을 지우면 합쳐진 구간은 더 길던 쪽의 사양을 갖는다 */
function delPt(l, i) {
  const list = l.spec && fullSpec(l), p = l.pts, inner = i > 0 && i < p.length - 1;
  if (list) { const keep = inner && hav(p[i - 1], p[i]) >= hav(p[i], p[i + 1]) ? list[i - 1] : list[i]; inner ? list.splice(i - 1, 2, keep) : list.splice(i ? i - 1 : 0, 1); }
  p.splice(i, 1); if (list) putSpec(l, list);
}
function flipLine(l) { const list = l.spec && fullSpec(l); l.pts.reverse(); if (list) l.spec = list.reverse(); }
/* 폴더: plan.folders [{ id, name, kind?, parent? }]와 선로·역의 folder(폴더 id). 모두 없을 수 있고, kind가 없으면 선로 폴더, parent(상위 폴더 id)가 없으면 맨 위 폴더다.
   접은 폴더는 plan.shut에 둔다(되돌리기 대상 아님). */
const kindOf = f => f.kind === 'station' ? 'station' : 'line';
const foldersOf = (p, kind) => (p.folders || []).filter(f => !kind || kindOf(f) === kind);
const getFolder = id => foldersOf(plan).find(f => f.id === id);
const parentOf = (p, f) => foldersOf(p, kindOf(f)).find(g => g.id === f.parent);
const childFolders = (p, kind, up) => foldersOf(p, kind).filter(f => parentOf(p, f)?.id === up); // up이 없으면 맨 위 폴더들
const folderTree = (p, kind, up) => childFolders(p, kind, up).flatMap(f => [f, ...folderTree(p, kind, f.id)]); // 상위 폴더가 늘 하위보다 먼저 나온다
const folderPath = f => { const up = parentOf(plan, f); return (up ? folderPath(up) + ' › ' : '') + f.name; };
function setFolder(o, id) { if (getFolder(id)) o.folder = id; else delete o.folder; }
/* 새 역이 들어갈 폴더: 마지막으로 놓은 역이 지금 든 폴더. plan.placed { id, folder }는 그 역이 지워져도 폴더를 기억한다(되돌리기 대상 아님) */
function placeFolder() {
  const p = plan.placed, s = p && plan.stations.find(x => x.id === p.id), f = p && getFolder(s ? s.folder : p.folder);
  return f && kindOf(f) === 'station' ? f : undefined;
}
/* 같은 상위 폴더 안에서 겹치지 않는 이름 */
function folderName(name, kind, up, skip) {
  const base = name.trim().slice(0, 40) || '새 폴더'; let n = base, i = 2;
  while (childFolders(plan, kind, up).some(f => f !== skip && f.name === n)) n = base + ' ' + i++;
  return n;
}
/* 상위 폴더 바꾸기. 자기 자신이나 자기 하위 폴더 안으로는 넣지 않는다 */
const parentChoices = f => { const own = folderTree(plan, kindOf(f), f.id); return folderTree(plan, kindOf(f)).filter(g => g !== f && !own.includes(g)); };
function setParent(f, id) {
  if (parentChoices(f).some(g => g.id === id)) f.parent = id; else { id = undefined; delete f.parent; }
  f.name = folderName(f.name, kindOf(f), id, f);
}
function nextColor() { const used = new Set(plan.lines.map(l => l.color)); return COLORS.find(c => !used.has(c)) || COLORS[plan.lines.length % COLORS.length]; }
function nextLineName() { let n = plan.lines.length + 1; while (plan.lines.some(l => l.name === n + '호선')) n++; return n + '호선'; }
function nextStationName() { let n = plan.stations.length + 1; while (plan.stations.some(s => s.name === '역 ' + n)) n++; return '역 ' + n; }
