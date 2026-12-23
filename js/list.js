/* 선로·역 목록 창, 선로 폴더 */
'use strict';

let listTab = 'line';
const keepScroll = html => { const top = mbox.scrollTop; mbox.innerHTML = html; mbox.scrollTop = top; };

function lineRow(l) {
  return `<button class="prow" data-line="${esc(l.id)}"><span class="dot" style="--c:${l.color}"></span><span class="nm">${esc(l.name)}</span><small>${fmtKm(lineLen(l.pts))} · 역 ${plan.stations.filter(s => onLine(l, s)).length}</small></button>`;
}
function linesHTML() {
  const folders = foldersOf(plan), loose = plan.lines.filter(l => !getFolder(l.folder)), shut = plan.shut || [];
  const sum = ls => fmtKm(ls.reduce((s, l) => s + lineLen(l.pts), 0));
  const groups = folders.map(f => {
    const ls = plan.lines.filter(l => l.folder === f.id), open = !shut.includes(f.id);
    return `<div class="frow"><button class="prow" data-fold="${esc(f.id)}" aria-expanded="${open}"><span class="chev">${ico('chev')}</span>${ico('folder')}<span class="nm">${esc(f.name)}</span><small>${ls.length ? `${ls.length}개 · ${sum(ls)}` : '비어 있음'}</small></button><button class="ib" data-act="fedit" data-folder="${esc(f.id)}" aria-label="${esc(f.name)} 폴더 편집">${ico('edit')}</button></div>
      ${open && ls.length ? `<div class="fbody">${ls.map(lineRow).join('')}</div>` : ''}`;
  }).join('');
  return `${plan.lines.length ? `<p class="tip">총 ${sum(plan.lines)}</p>` : '<p class="tip">아직 선로가 없어요. 아래 도구에서 선로를 골라 그려 보세요.</p>'}
    ${groups}${folders.length && loose.length ? '<h3>폴더 없음</h3>' : ''}${loose.map(lineRow).join('')}
    <div class="acts"><button class="btn" data-act="fnew">${ico('plus')}새 폴더</button></div>`;
}
function stationsHTML() {
  if (!plan.stations.length) return '<p class="tip">아직 역이 없어요. 아래 도구에서 역을 골라 놓아 보세요.</p>';
  const sts = [...plan.stations].sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));
  return `<p class="tip">이름순 · 반경 2.5 km 인구</p>` + sts.map(s => `<button class="prow" data-st="${esc(s.id)}"><span class="dot st"></span><span class="nm">${esc(s.name) || '(이름 없음)'}</span><span class="dots">${linesAtStation(s).map(l => `<span class="dot" style="--c:${l.color}" title="${esc(l.name)}"></span>`).join('')}</span><small data-sp="${esc(s.id)}">${popReady(s) ? fmtPop(s.pop) : '…'}</small></button>`).join('');
}
function listHTML() {
  const tab = (k, name, n) => `<button data-tab="${k}" aria-pressed="${listTab === k}">${name} ${n}</button>`;
  return mhead('선로·역 목록') + `<div class="seg" role="group" aria-label="목록 종류">${tab('line', '선로', plan.lines.length)}${tab('station', '역', plan.stations.length)}</div>
    <div id="list">${listTab === 'line' ? linesHTML() : stationsHTML()}</div>`;
}
function folderHTML(f) {
  return mhead('폴더 편집') + `<label class="fld"><span>이름</span><input type="text" id="fname" data-folder="${esc(f.id)}" value="${esc(f.name)}" maxlength="40" enterkeyhint="done"></label>
    <h3>넣을 선로</h3>
    ${plan.lines.length ? plan.lines.map(l => { const o = getFolder(l.folder); return `<label class="prow"><input type="checkbox" data-pick="${esc(l.id)}"${o === f ? ' checked' : ''}><span class="dot" style="--c:${l.color}"></span><span class="nm">${esc(l.name)}</span><small>${o && o !== f ? esc(o.name) + '에 있음' : ''}</small></label>`; }).join('') : '<p class="tip" style="margin:0">아직 선로가 없어요.</p>'}
    <div class="acts"><button class="btn" data-act="flist">목록으로</button><button class="btn danger" data-act="fdel" data-folder="${esc(f.id)}">${ico('trash')}폴더 삭제</button></div>
    <p class="tip">폴더를 삭제해도 선로는 그대로 남아요.</p>`;
}
/* 되돌리기로 계획이 바뀌었을 때 열려 있는 목록을 다시 그린다 */
function refreshList() { if (!modal.hidden && $('#list')) keepScroll(listHTML()); }
$('#listBtn').addEventListener('click', () => openModal(listHTML(), '선로·역 목록'));

function pickFromList(type, o, pts) {
  closeModal(); if (!o) return;
  if (mode !== 'pan') setMode('pan');
  sel = type === 'line' ? { type, id: o.id, v: null } : { type, id: o.id };
  renderAll(); fitTo(pts(o));
}
mbox.addEventListener('click', e => {
  const hit = k => e.target.closest(`[data-${k}]`)?.dataset[k];
  let id;
  if (id = hit('line')) return pickFromList('line', getLine(id), l => l.pts);
  if (id = hit('st')) return pickFromList('station', getStation(id), s => { const b = L.latLng(s.lat, s.lng).toBounds(CATCH_R * 2); return [b.getSouthWest(), b.getNorthEast()]; });
  if (id = hit('tab')) { listTab = id; mbox.innerHTML = listHTML(); mbox.scrollTop = 0; return; }
  if (id = hit('fold')) {
    const shut = plan.shut || [];
    plan.shut = shut.includes(id) ? shut.filter(x => x !== id) : [...shut, id];
    persist(); keepScroll(listHTML()); mbox.querySelector(`[data-fold="${CSS.escape(id)}"]`)?.focus(); return;
  }
  const act = hit('act'), f = getFolder(hit('folder'));
  if (act === 'flist') mbox.innerHTML = listHTML();
  else if (act === 'fedit' && f) { mbox.innerHTML = folderHTML(f); mbox.scrollTop = 0; }
  else if (act === 'fnew') {
    const b4 = snapshot(), nf = { id: uid(), name: folderName('') };
    plan.folders = [...foldersOf(plan), nf]; commit(b4);
    mbox.innerHTML = folderHTML(nf); mbox.scrollTop = 0; $('#fname').select();
  }
  else if (act === 'fdel' && f) {
    const b4 = snapshot();
    for (const l of plan.lines) if (l.folder === f.id) delete l.folder;
    plan.folders = plan.folders.filter(x => x !== f);
    if (plan.shut) plan.shut = plan.shut.filter(x => x !== f.id);
    commit(b4); mbox.innerHTML = listHTML();
    toast(`'${f.name}' 폴더 삭제됨`, 4000, mode !== 'line'); // 그리는 중에는 되돌리기가 마지막 점을 지운다
  }
});
mbox.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'fname') {
    const f = getFolder(t.dataset.folder); if (!f) return;
    const b4 = snapshot(); f.name = t.value = folderName(t.value, f); commit(b4);
  } else if (t.dataset.pick) {
    const l = getLine(t.dataset.pick), b4 = snapshot(); if (!l) return;
    setLineFolder(l, t.checked ? $('#fname').dataset.folder : null); commit(b4);
    t.closest('label').querySelector('small').textContent = '';
  }
});
mbox.addEventListener('keydown', e => { if (e.target.id === 'fname' && e.key === 'Enter' && !e.isComposing) e.target.blur(); });
