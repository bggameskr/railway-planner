/* 선로·역 목록 창, 폴더 */
'use strict';

/* 창은 위(제목·탭), 가운데(.lpane: 따로 스크롤되는 목록), 아래(버튼)로 나뉜다. 위와 아래는 선로·역 탭이 함께 쓴다. */
let listTab = 'line';
const listTop = { line: 0, station: 0 };
const KIND = { line: '선로', station: '역' };
const byName = (a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true });
const itemsOf = kind => kind === 'line' ? plan.lines : [...plan.stations].sort(byName);
const lwin = (head, body, foot, id = '') => `<div class="lwin">${head}<div class="lpane"${id}>${body}</div>${foot}</div>`;

function lineRow(l) {
  return `<button class="prow" data-line="${esc(l.id)}"><span class="dot" style="--c:${l.color}"></span><span class="nm">${esc(l.name)}</span><small>${fmtKm(lineLen(l.pts))} · 역 ${plan.stations.filter(s => onLine(l, s)).length}</small></button>`;
}
function stationRow(s) {
  return `<button class="prow" data-st="${esc(s.id)}"><span class="dot st"></span><span class="stl"><span class="nm">${esc(s.name) || '(이름 없음)'}</span>${linesAtStation(s).map(l => `<span class="ltag" style="background:${l.color};color:${inkOn(l.color)}">${esc(l.name)}</span>`).join('')}</span><small data-sp="${esc(s.id)}">${popReady(s) ? fmtPop(s.pop) : '…'}</small></button>`;
}
function rowsHTML(kind) {
  const items = itemsOf(kind), folders = foldersOf(plan, kind), loose = items.filter(o => !getFolder(o.folder)), shut = plan.shut || [];
  const row = kind === 'line' ? lineRow : stationRow, sum = ls => fmtKm(ls.reduce((s, l) => s + lineLen(l.pts), 0));
  const group = f => {
    const subs = childFolders(plan, kind, f.id), own = items.filter(o => o.folder === f.id), open = !shut.includes(f.id);
    const ids = new Set([f, ...folderTree(plan, kind, f.id)].map(g => g.id)), all = items.filter(o => ids.has(o.folder)); // 하위 폴더에 든 것까지 센다
    return `<div class="frow"><button class="prow" data-fold="${esc(f.id)}" aria-expanded="${open}"><span class="chev">${ico('chev')}</span>${ico('folder')}<span class="nm">${esc(f.name)}</span><small>${!all.length ? '비어 있음' : kind === 'line' ? `${sum(all)} · 노선 ${all.length}` : `역 ${all.length}`}</small></button><button class="ib" data-act="fedit" data-folder="${esc(f.id)}" aria-label="${esc(f.name)} 폴더 편집">${ico('edit')}</button></div>
      ${open && (subs.length || own.length) ? `<div class="fbody">${subs.map(group).join('')}${own.map(row).join('')}</div>` : ''}`;
  };
  const groups = childFolders(plan, kind).map(group).join('');
  const tip = !items.length ? `아직 ${KIND[kind]}${kind === 'line' ? '가' : '이'} 없어요. 아래 도구에서 ${kind === 'line' ? '선로를 골라 그려' : '역을 골라 놓아'} 보세요.` : kind === 'line' ? `총 ${sum(items)}` : '이름순 · 반경 2.5 km 인구';
  return `<p class="tip">${tip}</p>${groups}${folders.length && loose.length ? '<h3>폴더 없음</h3>' : ''}${loose.map(row).join('')}`;
}
const anyOpen = kind => foldersOf(plan, kind).some(f => !(plan.shut || []).includes(f.id));
function listHTML() {
  const tab = k => `<button data-tab="${k}" aria-pressed="${listTab === k}">${KIND[k]} ${itemsOf(k).length}</button>`;
  return lwin(mhead('선로·역 목록') + `<div class="seg" role="group" aria-label="목록 종류">${tab('line')}${tab('station')}</div>`,
    rowsHTML(listTab), `<div class="acts"><button class="btn" data-act="fnew">${ico('plus')}새 폴더</button>${foldersOf(plan, listTab).length ? `<button class="btn" data-act="foldall">${anyOpen(listTab) ? '모두 접기' : '모두 펼치기'}</button>` : ''}</div>`, ' id="list"');
}
/* isNew: 아직 계획에 없는 폴더. '만들기'를 눌러야 입력한 내용으로 한 번에 만든다 */
function folderHTML(f, isNew) {
  const kind = kindOf(f), items = itemsOf(kind), ups = parentChoices(f);
  const row = o => { const g = getFolder(o.folder); return `<label class="prow"><input type="checkbox" data-pick="${esc(o.id)}"${g === f ? ' checked' : ''}><span class="dot${kind === 'line' ? `" style="--c:${o.color}` : ' st'}"></span><span class="nm">${esc(o.name) || '(이름 없음)'}</span><small>${g && g !== f ? esc(folderPath(g)) + '에 있음' : ''}</small></label>`; };
  return lwin(mhead(`${KIND[kind]} 폴더 ${isNew ? '만들기' : '편집'}`) + `<label class="fld"><span>이름</span><input type="text" id="fname" data-folder="${esc(f.id)}" value="${esc(f.name)}" maxlength="40" enterkeyhint="done"></label>
    ${ups.length ? `<label class="fld"><span>상위 폴더</span><select id="fup"><option value="">없음</option>${ups.map(g => `<option value="${esc(g.id)}"${g.id === f.parent ? ' selected' : ''}>${esc(folderPath(g))}</option>`).join('')}</select></label>` : ''}
    <h3>넣을 ${KIND[kind]}</h3>`,
    items.length ? items.map(row).join('') : `<p class="tip">아직 ${KIND[kind]}${kind === 'line' ? '가' : '이'} 없어요.</p>`,
    isNew ? '<div class="acts"><button class="btn" data-act="flist">취소</button><button class="btn pri" data-act="fmake">만들기</button></div>'
    : `<div class="acts"><button class="btn" data-act="flist">목록으로</button><button class="btn danger" data-act="fdel" data-folder="${esc(f.id)}">${ico('trash')}폴더 삭제</button></div>
    <p class="tip">폴더를 삭제해도 안에 있던 ${KIND[kind]}${kind === 'line' ? '와' : '과'} 폴더는 ${parentOf(plan, f) ? '상위 폴더에' : '그대로'} 남아요.</p>`);
}
function keepTop() { const p = $('#list'); if (p) listTop[listTab] = p.scrollTop; }
function showList() { mbox.innerHTML = listHTML(); $('#list').scrollTop = listTop[listTab]; }
/* 되돌리기로 계획이 바뀌었을 때 열려 있는 목록을 다시 그린다 */
function refreshList() { if (!modal.hidden && $('#list')) { keepTop(); showList(); } }
$('#listBtn').addEventListener('click', () => { openModal('', '선로·역 목록'); showList(); });

function pickFromList(type, o, pts) {
  closeModal(); if (!o) return;
  if (mode !== 'pan') setMode('pan');
  sel = type === 'line' ? { type, id: o.id, v: null } : { type, id: o.id };
  renderAll(); fitTo(pts(o));
}
mbox.addEventListener('click', e => {
  const hit = k => e.target.closest(`[data-${k}]`)?.dataset[k];
  let id;
  keepTop();
  if (id = hit('line')) return pickFromList('line', getLine(id), l => l.pts);
  if (id = hit('st')) return pickFromList('station', getStation(id), s => { const b = L.latLng(s.lat, s.lng).toBounds(CATCH_R * 2); return [b.getSouthWest(), b.getNorthEast()]; });
  if (id = hit('tab')) { listTab = id; showList(); return; }
  if (id = hit('fold')) {
    const shut = plan.shut || [];
    plan.shut = shut.includes(id) ? shut.filter(x => x !== id) : [...shut, id];
    persist(); showList(); mbox.querySelector(`[data-fold="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }); return;
  }
  const act = hit('act'), f = getFolder(hit('folder'));
  if (act === 'flist') showList();
  else if (act === 'foldall') {
    const ids = foldersOf(plan, listTab).map(g => g.id), rest = (plan.shut || []).filter(x => !ids.includes(x)); // 다른 탭의 폴더는 그대로 둔다
    plan.shut = anyOpen(listTab) ? [...rest, ...ids] : rest;
    persist(); showList(); mbox.querySelector('[data-act=foldall]').focus({ preventScroll: true });
  }
  else if (act === 'fedit' && f) mbox.innerHTML = folderHTML(f);
  else if (act === 'fnew') {
    mbox.innerHTML = folderHTML({ id: '', name: folderName('', listTab), ...(listTab === 'station' ? { kind: 'station' } : {}) }, true); $('#fname').select();
  }
  else if (act === 'fmake') {
    const b4 = snapshot(), nf = { id: uid(), name: $('#fname').value, ...(listTab === 'station' ? { kind: 'station' } : {}) };
    plan.folders = [...foldersOf(plan), nf]; setParent(nf, $('#fup')?.value);
    for (const c of mbox.querySelectorAll('[data-pick]:checked')) { const o = listTab === 'line' ? getLine(c.dataset.pick) : getStation(c.dataset.pick); if (o) setFolder(o, nf.id); }
    for (let g = nf; g = parentOf(plan, g);) if (plan.shut) plan.shut = plan.shut.filter(x => x !== g.id); // 접힌 폴더 안에 만들어도 보이게
    commit(b4); showList();
    const b = mbox.querySelector(`[data-fold="${CSS.escape(nf.id)}"]`); b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'nearest' });
  }
  else if (act === 'fdel' && f) {
    const b4 = snapshot(), up = parentOf(plan, f)?.id, subs = childFolders(plan, kindOf(f), f.id);
    for (const o of [...plan.lines, ...plan.stations]) if (o.folder === f.id) setFolder(o, up);
    plan.folders = plan.folders.filter(x => x !== f);
    for (const g of subs) setParent(g, up);
    if (plan.shut) plan.shut = plan.shut.filter(x => x !== f.id);
    commit(b4); showList();
    toast(`'${f.name}' 폴더 삭제됨`, 4000, mode !== 'line'); // 그리는 중에는 되돌리기가 마지막 점을 지운다
  }
});
mbox.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'fname') {
    const f = getFolder(t.dataset.folder); if (!f) return;
    const b4 = snapshot(); f.name = t.value = folderName(t.value, kindOf(f), parentOf(plan, f)?.id, f); commit(b4);
  } else if (t.id === 'fup') {
    const f = getFolder($('#fname').dataset.folder); if (!f) return;
    const b4 = snapshot(); setParent(f, t.value); commit(b4);
    mbox.innerHTML = folderHTML(f); $('#fup').focus();
  } else if (t.dataset.pick) {
    const f = getFolder($('#fname').dataset.folder); if (!f) return;
    const o = kindOf(f) === 'line' ? getLine(t.dataset.pick) : getStation(t.dataset.pick), b4 = snapshot(); if (!o) return;
    setFolder(o, t.checked ? f.id : null); commit(b4);
    t.closest('label').querySelector('small').textContent = '';
  }
});
mbox.addEventListener('keydown', e => { if (e.target.id === 'fname' && e.key === 'Enter' && !e.isComposing) e.target.blur(); });
