// 서울 맛집 뽑기 — 서울 확장: 25개 구 중 하나를 골라 불러오기 (구별 JSON 파일)

// ── 고정 값 ─────────────────────────────
const CATS = [            // PRD 3-3 업종 8분류 (화면 순서)
  ['korean', '한식'], ['meat', '고기'], ['sashimi', '횟집'], ['chinese', '중식'],
  ['snack', '분식'], ['western', '일식·양식'], ['cafe', '카페·브런치'], ['etc', '기타'],
];
const CAT_NAME = Object.fromEntries(CATS);
const AGES = [['old', '노포'], ['mid', '보통'], ['new', '신상']];
const AGE_NAME = Object.fromEntries(AGES);
const DONG_PREVIEW = 15;  // F1-4: 처음에 보여 줄 동 개수
const DECADES = [         // F4-4 개업 연대
  ['d1980', '1980년대 이전'], ['d1990', '1990년대'], ['d2000', '2000년대'],
  ['d2010', '2010년대'], ['d2020', '2020년대'],
];
const DECADE_NAME = Object.fromEntries(DECADES);
const decadeOf = y => y < 1990 ? 'd1980' : 'd' + Math.min(2020, Math.floor(y / 10) * 10);

// ── 상태 ─────────────────────────────
const state = { dong: 'all', cat: 'all', age: 'all', decade: 'all' };
const near = { on: false, radius: 1000, lat: null, lng: null };   // F6 (위치는 저장하지 않음)
const RADII = [[500, '500m'], [1000, '1km'], [2000, '2km']];
let index = null;         // data/index.json (25개 구 목록)
let data = null;          // 지금 고른 구의 데이터 (예: data/mapo.json)
const guCache = new Map();
const GU_KEY = 'mapofood.gu';
let list = [];            // 가게 목록 (age, year 계산해서 붙임)
let showAllDong = false;
let recentDate = '';      // 기준일 1년 전 (신상 기준)

const $ = id => document.getElementById(id);

// ── 데이터 읽기 ─────────────────────────────
function showLoadError(retry) {
  const s = $('status');
  s.hidden = false;
  s.className = 'status error';
  s.innerHTML = '데이터를 불러오지 못했어요. <button type="button" class="ghost" id="btnRetry">다시 시도</button>';
  $('btnRetry').onclick = () => { s.className = 'status'; s.textContent = '데이터를 불러오는 중…'; retry(); };
}

async function load() {
  try {
    const res = await fetch('data/index.json');
    if (!res.ok) throw new Error(res.status);
    index = await res.json();
  } catch (e) { return showLoadError(load); }
  let saved = null;
  try { saved = localStorage.getItem(GU_KEY); } catch (e) {}
  const first = index.gu.find(g => g.slug === saved) || index.gu.find(g => g.slug === 'mapo') || index.gu[0];
  await loadGu(first.slug);
}

// 구 하나 불러오기 — 한 번 받은 구는 기억해 두고 다시 받지 않음
async function loadGu(slug) {
  const g = index.gu.find(x => x.slug === slug);
  const st = $('status');
  st.hidden = false; st.className = 'status'; st.textContent = `${g.name} 데이터를 불러오는 중…`;
  try {
    if (!guCache.has(slug)) {
      const res = await fetch(`data/${slug}.json`);
      if (!res.ok) throw new Error(res.status);
      guCache.set(slug, await res.json());
    }
  } catch (e) { return showLoadError(() => loadGu(slug)); }
  data = guCache.get(slug);
  prepare();
  state.dong = 'all';                    // 동 목록은 구마다 달라요
  showAllDong = false;
  lastId = null;
  try { localStorage.setItem(GU_KEY, slug); } catch (e) {}
  const short = g.name.length > 2 ? g.name.replace(/구$/, '') : g.name;
  $('btnGu').firstChild.textContent = short;
  $('btnGu').setAttribute('aria-label', `지역: ${g.name} (바꾸기)`);
  $('panelTag').textContent = `🧾 ${g.name} 음식점 공공데이터로 골라요`;
  document.title = `${g.name} · 서울 맛집 뽑기`;
  if (near.on) setDistances();
  st.hidden = true;
  renderSource();
  renderNear();
  render();
}

// 연식(노포/보통/신상)은 데이터 기준일로 계산 (PRD 3-4)
function prepare() {
  const base = new Date(data.baseDate);
  const y20 = new Date(base); y20.setFullYear(base.getFullYear() - 20);
  const y1 = new Date(base); y1.setFullYear(base.getFullYear() - 1);
  const old = y20.toISOString().slice(0, 10), recent = y1.toISOString().slice(0, 10);
  recentDate = recent;
  list = data.restaurants.map(r => ({
    ...r,
    year: Number(r.since.slice(0, 4)),
    decade: decadeOf(Number(r.since.slice(0, 4))),
    age: r.since <= old ? 'old' : r.since > recent ? 'new' : 'mid',
  }));
}

// ── 거르기: skip에 넣은 조건은 빼고 검사 (F1-2 칩 개수용) ──
function matches(r, skip = '') {
  if (near.on && (r.dist == null || r.dist > near.radius)) return false;   // F6-2
  if (skip !== 'dong' && state.dong !== 'all' && r.dong !== state.dong) return false;
  if (skip !== 'cat' && state.cat !== 'all' && r.cat !== state.cat) return false;
  if (skip !== 'age' && state.age !== 'all' && r.age !== state.age) return false;
  if (skip !== 'decade' && state.decade !== 'all' && r.decade !== state.decade) return false;
  return true;
}
function countBy(skip, key) {
  const c = { all: 0 };
  for (const r of list) {
    if (!matches(r, skip)) continue;
    c.all++;
    c[r[key]] = (c[r[key]] || 0) + 1;
  }
  return c;
}
function candidates() { return list.filter(r => matches(r)); }

// ── 그리기 ─────────────────────────────
function chip(label, n, on, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'chip' + (on ? ' on' : '') + (n === 0 ? ' zero' : '');
  b.setAttribute('aria-pressed', on);
  b.innerHTML = `<span></span><span class="n">${n.toLocaleString()}</span>`;
  b.firstChild.textContent = label;
  b.onclick = onClick;
  return b;
}

function renderChips(boxId, items, current, key, counts) {
  const box = $(boxId);
  box.replaceChildren(
    chip('전체', counts.all, current === 'all', () => setFilter(key, 'all')),
    ...items.map(([v, label]) => chip(label, counts[v] || 0, current === v, () => setFilter(key, v))),
  );
}

function render() {
  // ① 어디서 — data.zones는 가게 많은 순
  const dCount = countBy('dong', 'dong');
  let zones = data.zones;
  const btnMore = $('btnMoreDong');
  if (zones.length > DONG_PREVIEW) {
    btnMore.hidden = false;
    btnMore.textContent = showAllDong ? '접기 ▴' : `더 보기 (${zones.length - DONG_PREVIEW}개) ▾`;
    if (!showAllDong) {
      zones = zones.slice(0, DONG_PREVIEW);
      if (state.dong !== 'all' && !zones.includes(state.dong)) zones = [...zones, state.dong]; // 고른 동은 항상 보이게
    }
  }
  renderChips('chipsDong', zones.map(z => [z, z]), state.dong, 'dong', dCount);
  // ② 무엇을
  renderChips('chipsCat', CATS, state.cat, 'cat', countBy('cat', 'cat'));
  // ③ 어떤 가게
  renderChips('chipsAge', AGES, state.age, 'age', countBy('age', 'age'));
  // 연대 거르기 표시 (F4-4)
  const tag = $('decadeTag');
  tag.replaceChildren();
  if (state.decade !== 'all') {
    const t = chip(`연대: ${DECADE_NAME[state.decade]} ✕`, candidates().length, true, () => setFilter('decade', 'all'));
    t.classList.add('tag');
    t.setAttribute('aria-label', '연대 거르기 해제');
    tag.append(t);
  }
  renderAgeBar();
  renderStats();
  // 하단 바 (F2)
  const n = candidates().length;
  $('matchCount').textContent = n.toLocaleString();
  $('matchText').textContent = n === 0 ? '조건을 넓혀 보세요' : '조건에 맞는 가게';
  $('btnDraw').disabled = n === 0;   // F2-2
}

// ── F3 연식 요약: 연식 조건만 빼고 센 값 ──
function renderAgeBar() {
  const c = countBy('age', 'age');
  const total = c.all || 1;
  const bar = $('ageBar'), legend = $('ageLegend');
  bar.classList.toggle('picked', state.age !== 'all');
  bar.replaceChildren(...AGES.filter(([k]) => c[k]).map(([k, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = k + (state.age === k ? ' on' : '');
    const pct = Math.round(c[k] / total * 100);
    b.style.flex = `${c[k]} 1 0`;
    b.textContent = pct >= 20 ? `${label} ${pct}%` : pct >= 6 ? `${pct}%` : '';   // 좁은 칸은 숫자만
    b.title = `${label} ${c[k].toLocaleString()}곳 (${pct}%)`;
    b.setAttribute('aria-label', b.title);
    b.onclick = () => setFilter('age', state.age === k ? 'all' : k);
    return b;
  }));
  legend.innerHTML = AGES.map(([k, label]) =>
    `<span><i style="background:var(--${k})"></i>${label} <b>${(c[k] || 0).toLocaleString()}</b>곳 (${Math.round((c[k] || 0) / total * 100)}%)</span>`).join('');
}

// ── F4 우리 동네 통계 ──
function bars(boxId, rows, current, key) {
  const max = Math.max(1, ...rows.map(r => r[2]));
  $(boxId).replaceChildren(...rows.map(([v, label, n]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'bar' + (current === v ? ' on' : '');
    b.setAttribute('aria-pressed', current === v);
    b.innerHTML = `<span class="lab"></span><span class="track"><span class="fill" style="width:${n / max * 100}%"></span></span><span class="val">${n.toLocaleString()}</span>`;
    b.firstChild.textContent = label;
    b.title = `${label} ${n.toLocaleString()}곳`;
    b.onclick = () => setFilter(key, current === v ? 'all' : v);   // F4-3: 다시 누르면 전체
    return b;
  }));
}

function renderStats() {
  // 막대그래프 3개 — 각 그래프는 자기 조건만 빼고 센다 (칩과 같은 규칙)
  const dc = countBy('dong', 'dong');
  let dongRows = data.zones.map(z => [z, z, dc[z] || 0]).sort((a, b) => b[2] - a[2]).slice(0, 10);
  if (state.dong !== 'all' && !dongRows.some(r => r[0] === state.dong)) dongRows.push([state.dong, state.dong, dc[state.dong] || 0]);
  bars('chartDong', dongRows, state.dong, 'dong');
  const cc = countBy('cat', 'cat');
  bars('chartCat', CATS.map(([k, l]) => [k, l, cc[k] || 0]).sort((a, b) => b[2] - a[2]), state.cat, 'cat');
  const yc = countBy('decade', 'decade');
  bars('chartDecade', DECADES.map(([k, l]) => [k, l, yc[k] || 0]), state.decade, 'decade');

  // 요약 문장 4줄 — 지금 조건에 맞는 가게 기준
  const now = candidates();
  const box = $('summary');
  if (!now.length) { box.innerHTML = '<li>조건에 맞는 가게가 없어요.</li>'; return; }
  const top = (key, names) => {
    const c = {};
    for (const r of now) c[r[key]] = (c[r[key]] || 0) + 1;
    const [k, n] = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
    return [names ? names[k] : k, n];
  };
  const [topDong, nDong] = top('dong');
  const [topCat, nCat] = top('cat', CAT_NAME);
  const oldest = now.reduce((a, b) => (b.since < a.since ? b : a));
  const fresh = now.filter(r => r.since > recentDate).length;
  const esc = t => t.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  box.innerHTML = [
    state.dong === 'all'
      ? `가게가 가장 많은 동은 <strong>${topDong}</strong> (${nDong.toLocaleString()}곳)`
      : `<strong>${state.dong}</strong>에 조건에 맞는 가게 ${now.length.toLocaleString()}곳`,
    `가장 많은 업종은 <strong>${topCat}</strong> (${nCat.toLocaleString()}곳, ${Math.round(nCat / now.length * 100)}%)`,
    `가장 오래된 가게는 <strong>${oldest.year}년</strong>부터 영업한 「${esc(oldest.name)}」`,
    `최근 1년 사이 새로 생긴 가게 <strong>${fresh.toLocaleString()}곳</strong>`,
  ].map(t => `<li>${t}</li>`).join('');
}

function renderSource() {
  $('source').innerHTML = `
    <p>데이터: 공공데이터포털 행정안전부 일반음식점 인허가 정보 (기준일 ${data.baseDate}) · ${data.name} 영업 중 ${data.count.toLocaleString()}곳 · 서울 ${index.gu.length}개 구 ${index.gu.reduce((n, g) => n + g.count, 0).toLocaleString()}곳</p>
    <p>업종은 인허가 업태, 개업 연도는 인허가일 기준이라 실제와 다를 수 있고, 폐업한 가게가 남아 있을 수 있어요.</p>
    <p>이 앱은 교육용 예제입니다.</p>`;
}

function setFilter(key, value) {
  state[key] = value;
  render();
}

// ── F5 뽑기 ─────────────────────────────
let lastId = null;        // 바로 전에 뽑힌 가게 (F5-2)
let lastFocus = null;     // 카드를 닫으면 돌아갈 버튼
let rollTimer = null;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function pick() {
  const pool = candidates();
  if (!pool.length) return null;
  const choices = pool.length > 1 ? pool.filter(r => r.id !== lastId) : pool;
  const r = choices[Math.floor(Math.random() * choices.length)];
  lastId = r.id;
  return { r, total: pool.length };
}

function draw() {
  const got = pick();
  if (!got) return;
  $('overlay').hidden = false;
  document.body.style.overflow = 'hidden';
  $('rolling').hidden = false;
  $('result').hidden = true;
  $('card').focus();
  clearTimeout(rollTimer);
  rollTimer = setTimeout(() => showResult(got.r, got.total), reduceMotion ? 0 : 1000);   // F5-1: 약 1초
}

// 카카오맵 길찾기 링크 (키 필요 없음, F5-4)
function routeUrl(r) {
  if (r.lat != null && r.lng != null) {
    const name = r.name.replace(/,/g, ' ');   // 쉼표는 링크 구분자라 공백으로
    return `https://map.kakao.com/link/to/${encodeURIComponent(name)},${r.lat},${r.lng}`;
  }
  return `https://map.kakao.com/?q=${encodeURIComponent(`서울 ${data.name} ` + r.addr.split(',')[0])}`;
}

function distanceText(r) {
  if (!near.on || r.dist == null) return null;
  return r.dist < 1000 ? `약 ${Math.round(r.dist / 10) * 10}m` : `약 ${(r.dist / 1000).toFixed(1)}km`;
}

function showResult(r, total) {
  $('rolling').hidden = true;
  $('result').hidden = false;
  $('cardName').textContent = r.name;
  const badge = (text, cls = '') => { const s = document.createElement('span'); s.className = 'badge ' + cls; s.textContent = text; return s; };
  $('cardBadges').replaceChildren(
    badge(CAT_NAME[r.cat]),
    badge(AGE_NAME[r.age], r.age),
    badge(`${r.year}년 개업`),
  );
  $('cardAddr').textContent = `서울 ${data.name} ` + r.addr;
  const tel = $('cardTel');
  if (r.tel) {
    const a = document.createElement('a');
    a.href = 'tel:' + r.tel.replace(/[^0-9]/g, '');
    a.textContent = r.tel;
    tel.replaceChildren(a);
  } else {
    tel.innerHTML = '<span class="none">전화번호 정보 없음</span>';
  }
  const dist = distanceText(r);
  $('cardDist').hidden = $('cardDistLabel').hidden = !dist;
  $('cardDist').textContent = dist || '';
  $('cardRoute').href = routeUrl(r);
  $('cardPool').textContent = `조건에 맞는 ${total.toLocaleString()}곳 중에서 뽑았어요`;
  $('cardRoute').focus();
}

function closeCard() {
  clearTimeout(rollTimer);
  $('overlay').hidden = true;
  document.body.style.overflow = '';
  (lastFocus || $('btnDraw')).focus();
}

$('btnDraw').onclick = () => { lastFocus = $('btnDraw'); draw(); };
$('btnAgain').onclick = draw;
$('btnClose').onclick = closeCard;
$('overlay').addEventListener('click', e => { if (e.target === $('overlay')) closeCard(); });   // F5-5 배경
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('overlay').hidden) closeCard();                                // F5-5 Esc
  if (e.key === 'Tab' && !$('overlay').hidden) {                                              // 카드 안에서만 Tab 이동
    const f = [...$('card').querySelectorAll('a[href], button:not([disabled])')].filter(el => el.offsetParent);
    if (!f.length) { e.preventDefault(); return; }
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});

// ── F6 내 주변 맛집 ─────────────────────────────
// 두 지점 사이 거리(m) — 하버사인 공식 (F6-5)
function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function nearMessage(text, warn = false) {
  const m = $('nearMsg');
  m.textContent = text;
  m.classList.toggle('warn', warn);
}

function renderNear() {
  $('btnNear').setAttribute('aria-pressed', near.on);
  $('btnNear').textContent = near.on ? '📍 내 주변 맛집 ✕' : '📍 내 주변 맛집';
  const box = $('chipsRadius');
  box.hidden = !near.on;
  if (near.on) {
    box.replaceChildren(...RADII.map(([m, label]) => {
      const n = list.filter(r => r.dist != null && r.dist <= m).length;
      return chip(label, n, near.radius === m, () => { near.radius = m; renderNear(); render(); });
    }));
    nearMessage(`현재 위치(${data.name})에서 ${RADII.find(r => r[0] === near.radius)[1]} 안의 가게만 보여 줘요. (다른 구·좌표 없는 가게는 빠져요)`);
  }
}

function nearOff(msg = '', warn = false) {
  near.on = false;
  for (const r of list) r.dist = null;
  renderNear();
  nearMessage(msg, warn);
  render();
}

function setDistances() {
  for (const r of list) r.dist = r.lat == null ? null : haversine(near.lat, near.lng, r.lat, r.lng);
}

// 지금 위치가 어느 구인지 — 구 범위(bbox) 안에 있는 구 중 중심이 가장 가까운 구
function guAt(lat, lng) {
  const pad = 0.004;   // 약 400m 여유
  const inside = index.gu.filter(g => g.bbox &&
    lat >= g.bbox[0] - pad && lat <= g.bbox[2] + pad && lng >= g.bbox[1] - pad && lng <= g.bbox[3] + pad);
  const pool = inside.length ? inside : index.gu.filter(g => g.center);
  const best = pool.map(g => [g, haversine(lat, lng, g.center[0], g.center[1])]).sort((a, b) => a[1] - b[1])[0];
  if (!best) return null;
  if (!inside.length && best[1] > 8000) return null;   // 서울에서 멀리 떨어짐
  return best[0];
}

function nearOn() {
  if (!('geolocation' in navigator)) return nearOff('이 브라우저는 위치 기능을 지원하지 않아요.', true);
  const btn = $('btnNear');
  btn.disabled = true;
  nearMessage('위치를 확인하는 중…');
  navigator.geolocation.getCurrentPosition(async pos => {
    btn.disabled = false;
    const { latitude: lat, longitude: lng } = pos.coords;
    const g = guAt(lat, lng);
    if (!g) return nearOff('서울 밖에 계셔서 주변 가게가 없어요.', true);   // F6-4
    Object.assign(near, { on: true, lat, lng });
    if (g.slug !== data.slug) await loadGu(g.slug);                       // 내가 있는 구로 이동
    setDistances();
    renderNear();
    render();
  }, () => {
    btn.disabled = false;
    nearOff('위치를 확인할 수 없어요. 브라우저의 위치 권한을 확인해 주세요.', true);   // F6-3
  }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
}

// ── 구 고르기 ─────────────────────────────
function openGuPicker() {
  const box = $('guList');
  box.replaceChildren(...index.gu.map(g => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gu' + (g.slug === data.slug ? ' on' : '');
    b.setAttribute('aria-pressed', g.slug === data.slug);
    b.innerHTML = '<b></b><span></span>';
    b.firstChild.textContent = g.name;
    b.lastChild.textContent = g.count.toLocaleString() + '곳';
    b.onclick = async () => { closeGuPicker(); if (near.on) nearOff(); await loadGu(g.slug); };
    return b;
  }));
  $('guPicker').hidden = false;
  document.body.style.overflow = 'hidden';
  (box.querySelector('.on') || box.firstChild).focus();
}
function closeGuPicker() {
  $('guPicker').hidden = true;
  document.body.style.overflow = '';
  $('btnGu').focus();
}
$('btnGu').onclick = openGuPicker;
$('btnGuClose').onclick = closeGuPicker;
$('guPicker').addEventListener('click', e => { if (e.target === $('guPicker')) closeGuPicker(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('guPicker').hidden) closeGuPicker(); });

$('btnNear').onclick = () => (near.on ? nearOff() : nearOn());

// ── F7 테마 ─────────────────────────────
const THEMES = [['light', '기본'], ['dark', '다크'], ['warm', '따뜻한 색']];
function applyTheme(t) {
  if (t === 'light') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  $('themeName').textContent = THEMES.find(x => x[0] === t)[1];
}
let theme = document.documentElement.dataset.theme || 'light';
if (!THEMES.some(x => x[0] === theme)) theme = 'light';
applyTheme(theme);
$('btnTheme').onclick = () => {
  const i = THEMES.findIndex(x => x[0] === theme);
  theme = THEMES[(i + 1) % THEMES.length][0];
  applyTheme(theme);
  try { localStorage.setItem('mapofood.theme', theme); } catch (e) { /* 저장 못 해도 동작 */ }
};

// ── 버튼 연결 ─────────────────────────────
$('btnStats').onclick = () => $('h-stats').scrollIntoView({ behavior: 'smooth', block: 'start' });
$('btnMoreDong').onclick = () => { showAllDong = !showAllDong; render(); };
$('btnReset').onclick = () => {
  Object.assign(state, { dong: 'all', cat: 'all', age: 'all', decade: 'all' });
  showAllDong = false;
  if (near.on) nearOff(); else render();     // F7-3: 내 주변도 끄기
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

load();

