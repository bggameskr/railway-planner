/* 공통 도우미, 아이콘, 거리·투영 계산 */
'use strict';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const fmtInt = n => Math.round(n).toLocaleString('ko-KR');
const fmtKm = m => m >= 1000 ? (m / 1000).toFixed(m >= 100000 ? 0 : m >= 10000 ? 1 : 2) + ' km' : Math.round(m) + ' m';
const r5 = v => Math.round(v * 1e5) / 1e5;
const okColor = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
/* 노선 색 위에 얹을 글자색: 노랑처럼 밝은 색에만 검은 글자 */
function inkOn(c) {
  const [r, g, b] = [1, 3, 5].map(i => { const v = parseInt(c.slice(i, i + 2), 16) / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
  return .2126 * r + .7152 * g + .0722 * b > .3 ? '#16191d' : '#ffffff';
}
const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };
const COLORS = ['#d6312b', '#1f6fd1', '#1e9e4a', '#f0a400', '#8a3fb8', '#0097a7', '#ef6c00', '#6d4c41', '#d81b77', '#546e7a'];
const ICO = {
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  ext: '<path d="M4 18 10 10l4 3 6-8"/><path d="M15 5h5v5"/>',
  rev: '<path d="M7 4 3 8l4 4"/><path d="M3 8h13a4 4 0 0 1 0 8h-2"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  chart: '<path d="M3 19h18"/><path d="m4 15 5-6 4 3 7-8"/>',
  pop: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14a5 5 0 0 1 6 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V5a1 1 0 0 1 1-1h11"/>',
  down: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  up: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="m8.2 10.8 7.6-3.6M8.2 13.2l7.6 3.6"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13 7 4 4"/>',
  spec: '<path d="M8 3v18M16 3v18M5 7h14M5 12h14M5 17h14"/>',
  chev: '<path d="m9 6 6 6-6 6"/>'
};
const ico = n => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[n]}</svg>`;

/* geometry */
const RAD = Math.PI / 180;
function hav(a, b) {
  const dLat = (b[0] - a[0]) * RAD, dLng = (b[1] - a[1]) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(s)));
}
function lineLen(pts) { let s = 0; for (let i = 1; i < pts.length; i++) s += hav(pts[i - 1], pts[i]); return s; }
function projOnLine(p, pts) {
  const kx = Math.cos(p[0] * RAD) * 111320, ky = 110574;
  let best = { off: Infinity, along: 0 }, acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const ax = (a[1] - p[1]) * kx, ay = (a[0] - p[0]) * ky, bx = (b[1] - p[1]) * kx, by = (b[0] - p[0]) * ky;
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    const t = L2 ? clamp(-(ax * dx + ay * dy) / L2, 0, 1) : 0;
    const off = Math.hypot(ax + t * dx, ay + t * dy), seg = hav(a, b);
    if (off < best.off) best = { off, along: acc + t * seg, i, t };
    acc += seg;
  }
  return best;
}
function circleRing(lat, lng, r, n = 40) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = 2 * Math.PI * i / n;
    out.push([r5(lng + r * Math.sin(a) / (111320 * Math.cos(lat * RAD))), r5(lat + r * Math.cos(a) / 110574)]);
  }
  return out;
}
