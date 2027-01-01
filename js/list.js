/* 선로·역 목록 창, 폴더 */
'use strict';

/* 창은 위(제목·탭), 가운데(.lpane: 따로 스크롤되는 목록), 아래(버튼)로 나뉜다. 위와 아래는 선로·역 탭이 함께 쓴다. */
let listTab = 'line';
const listTop = { line: 0, station: 0 };
const KIND = { line: '선로', station: '역' };
const nameOrder = new Intl.Collator('ko', { numeric: true }), byName = (a, b) => nameOrder.compare(a.name, b.name);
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
/* 접힌 상태(plan.shut)는 목록, 폴더 만들기·편집, 폴더 고르기 화면이 함께 쓴다 */
const isShut = f => (plan.shut || []).includes(f.id);
const anyOpen = kind => foldersOf(plan, kind).some(f => !isShut(f));
const foldAllBtn = kind => `<button class="btn" data-act="foldall" data-kind="${kind}" data-shut="${anyOpen(kind) ? 1 : ''}">${anyOpen(kind) ? '모두 접기' : '모두 펼치기'}</button>`;
function listHTML() {
  const tab = k => `<button data-tab="${k}" aria-pressed="${listTab === k}">${KIND[k]} ${itemsOf(k).length}</button>`;
  return lwin(mhead('선로·역 목록') + `<div class="seg" role="group" aria-label="목록 종류">${tab('line')}${tab('station')}</div>`,
    rowsHTML(listTab), `<div class="acts"><button class="btn" data-act="fnew">${ico('plus')}새 폴더</button>${foldersOf(plan, listTab).length ? foldAllBtn(listTab) : ''}</div>`, ' id="list"');
}
/* 넣을 선로·역 고르기: 이 폴더에 든 것을 먼저, 나머지는 지금 든 폴더별로 묶어 보여 준다. 접은 폴더도 체크를 잃지 않게 숨기기만 한다 */
function picksHTML(f, kind, items) {
  const row = o => `<label class="prow"><input type="checkbox" data-pick="${esc(o.id)}"${f.id && o.folder === f.id ? ' checked' : ''}><span class="dot${kind === 'line' ? `" style="--c:${o.color}` : ' st'}"></span><span class="nm">${esc(o.name) || '(이름 없음)'}</span></label>`;
  const group = g => {
    const own = g === f ? [] : items.filter(o => o.folder === g.id), subs = childFolders(plan, kind, g.id).map(group).filter(x => x.n), n = subs.reduce((a, x) => a + x.n, own.length);
    return { n, html: `<div class="frow"><button class="prow" data-fold="${esc(g.id)}" aria-expanded="${!isShut(g)}"><span class="chev">${ico('chev')}</span>${ico('folder')}<span class="nm">${esc(g.name)}</span><small>${kind === 'line' ? '노선' : '역'} ${n}</small></button></div><div class="fbody"${isShut(g) ? ' hidden' : ''}>${subs.map(x => x.html).join('')}${own.map(row).join('')}</div>` };
  };
  const mine = items.filter(o => f.id && o.folder === f.id), groups = childFolders(plan, kind).map(group).filter(x => x.n), loose = items.filter(o => !getFolder(o.folder));
  return (mine.length ? '<h3>이 폴더</h3>' + mine.map(row).join('') : '') + (mine.length && groups.length ? '<h3>다른 폴더</h3>' : '') + groups.map(x => x.html).join('')
    + (loose.length && (mine.length || groups.length) ? '<h3>폴더 없음</h3>' : '') + loose.map(row).join('');
}
/* isNew: 아직 계획에 없는 폴더. '만들기'를 눌러야 입력한 내용으로 한 번에 만든다 */
function folderHTML(f, isNew) {
  const kind = kindOf(f), items = itemsOf(kind), picks = picksHTML(f, kind, items), fold = picks.includes('data-fold=') ? foldAllBtn(kind) : '';
  return lwin(mhead(`${KIND[kind]} 폴더 ${isNew ? '만들기' : '편집'}`) + `<label class="fld"><span>이름</span><input type="text" id="fname" data-folder="${esc(f.id)}" value="${esc(f.name)}" maxlength="40" enterkeyhint="done"></label>
    ${parentChoices(f).length ? folderField('상위 폴더', 'fup', parentOf(plan, f)) : ''}
    <h3>넣을 ${KIND[kind]}</h3>`,
    items.length ? picks : `<p class="tip">아직 ${KIND[kind]}${kind === 'line' ? '가' : '이'} 없어요.</p>`,
    isNew ? `<div class="acts"><button class="btn" data-act="flist">취소</button><button class="btn pri" data-act="fmake">만들기</button>${fold}</div>`
    : `<div class="acts"><button class="btn" data-act="flist">목록으로</button><button class="btn danger" data-act="fdel" data-folder="${esc(f.id)}">${ico('trash')}폴더 삭제</button>${fold}</div>
    <p class="tip">폴더를 삭제해도 안에 있던 ${KIND[kind]}${kind === 'line' ? '와' : '과'} 폴더는 ${parentOf(plan, f) ? '상위 폴더에' : '그대로'} 남아요.</p>`);
}
/* 폴더 고르기: folders 가운데 하나(또는 '없음')를 골라 onPick(폴더 id 또는 '')으로 넘긴다. 폴더 만들기·편집 화면 위에서 열면 그 화면을 그대로 두었다가 되돌린다 */
let picker = null;
function pickFolder(title, kind, folders, current, onPick) {
  const under = modal.hidden ? null : { nodes: [...mbox.childNodes], top: mbox.querySelector('.lpane').scrollTop };
  const row = (id, name, icon) => `<button class="prow" data-into="${esc(id)}" aria-current="${id === current}">${icon}<span class="nm">${esc(name)}</span>${id === current ? ico('check') : ''}</button>`;
  const group = f => {
    const subs = childFolders(plan, kind, f.id).filter(g => folders.includes(g));
    return `<div class="frow">${subs.length ? `<button class="ib" data-fold="${esc(f.id)}" aria-expanded="${!isShut(f)}" aria-label="${esc(f.name)}의 하위 폴더"><span class="chev">${ico('chev')}</span></button>` : '<span class="ib"></span>'}${row(f.id, f.name, ico('folder'))}</div>${subs.length ? `<div class="fbody"${isShut(f) ? ' hidden' : ''}>${subs.map(group).join('')}</div>` : ''}`;
  };
  const tree = childFolders(plan, kind).filter(f => folders.includes(f)).map(group).join(''), now = getFolder(current);
  const html = lwin(mhead(title).replace('mclose', 'pback') + `<p class="tip">지금: ${now ? esc(folderPath(now)) : '없음'}</p>`,
    `<div class="frow"><span class="ib"></span>${row('', '없음', '')}</div>${tree}`,
    `<div class="acts"><button class="btn" data-act="pback">취소</button>${tree.includes('data-fold=') ? foldAllBtn(kind) : ''}</div>`);
  if (under) { mbox.replaceChildren(); mbox.innerHTML = html; } else openModal(html, title);
  picker = { onPick, back() { picker = null; if (!under) return closeModal(); mbox.replaceChildren(...under.nodes); mbox.querySelector('.lpane').scrollTop = under.top; syncFold(); } };
  syncFold(); mbox.querySelector('[data-into][aria-current=true]')?.scrollIntoView({ block: 'nearest' });
}
/* 목록이 아닌 화면에서 접힌 상태를 화면에 맞춘다. 체크한 것이 남도록 다시 그리지 않는다 */
function syncFold() {
  let open = false;
  for (const b of mbox.querySelectorAll('[data-fold]')) {
    const shut = isShut({ id: b.dataset.fold }); open ||= !shut;
    b.setAttribute('aria-expanded', !shut); b.closest('.frow').nextElementSibling.hidden = shut;
  }
  const all = mbox.querySelector('[data-act=foldall]'); if (all) { all.dataset.shut = open ? 1 : ''; all.textContent = open ? '모두 접기' : '모두 펼치기'; }
}
sheet.addEventListener('click', e => {
  if (!e.target.closest('#ofold') || !sel) return;
  const type = sel.type, o = type === 'line' ? getLine(sel.id) : getStation(sel.id); if (!o) return;
  pickFolder('폴더 고르기', type, foldersOf(plan, type), getFolder(o.folder)?.id || '', id => {
    const b4 = snapshot(); setFolder(o, id);
    if (plan.placed?.id === o.id) plan.placed.folder = o.folder;
    commit(b4);
  });
});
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
  if (picker && (id = hit('into')) !== undefined) { const { onPick, back } = picker; back(); onPick(id); return; }
  if (e.target.closest('#fup')) {
    const btn = $('#fup'), f = getFolder($('#fname').dataset.folder);
    return pickFolder('상위 폴더 고르기', f ? kindOf(f) : listTab, f ? parentChoices(f) : foldersOf(plan, listTab), btn.dataset.value, v => {
      if (!f) { btn.closest('.fld').outerHTML = folderField('상위 폴더', 'fup', getFolder(v)); $('#fup').focus(); return; }
      const b4 = snapshot(); setParent(f, v); commit(b4);
      mbox.innerHTML = folderHTML(f); $('#fup').focus();
    });
  }
  if (id = hit('tab')) { listTab = id; showList(); return; }
  if (id = hit('fold')) {
    const shut = plan.shut || [];
    plan.shut = shut.includes(id) ? shut.filter(x => x !== id) : [...shut, id];
    persist(); if (!$('#list')) return syncFold();
    showList(); mbox.querySelector(`[data-fold="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }); return;
  }
  const act = hit('act'), f = getFolder(hit('folder'));
  if (act === 'flist') showList();
  else if (act === 'pback') picker.back();
  else if (act === 'foldall') {
    const ids = foldersOf(plan, hit('kind')).map(g => g.id), rest = (plan.shut || []).filter(x => !ids.includes(x)); // 다른 탭의 폴더는 그대로 둔다
    plan.shut = hit('shut') ? [...rest, ...ids] : rest;
    persist(); if (!$('#list')) return syncFold();
    showList(); mbox.querySelector('[data-act=foldall]').focus({ preventScroll: true });
  }
  else if (act === 'fedit' && f) mbox.innerHTML = folderHTML(f);
  else if (act === 'fnew') {
    mbox.innerHTML = folderHTML({ id: '', name: folderName('', listTab), ...(listTab === 'station' ? { kind: 'station' } : {}) }, true); $('#fname').select();
  }
  else if (act === 'fmake') {
    const b4 = snapshot(), nf = { id: uid(), name: $('#fname').value, ...(listTab === 'station' ? { kind: 'station' } : {}) };
    plan.folders = [...foldersOf(plan), nf]; setParent(nf, $('#fup')?.dataset.value);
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
  } else if (t.dataset.pick) {
    const f = getFolder($('#fname').dataset.folder); if (!f) return;
    const o = kindOf(f) === 'line' ? getLine(t.dataset.pick) : getStation(t.dataset.pick), b4 = snapshot(); if (!o) return;
    setFolder(o, t.checked ? f.id : null); commit(b4);
  }
});
mbox.addEventListener('keydown', e => { if (e.target.id === 'fname' && e.key === 'Enter' && !e.isComposing) e.target.blur(); });
