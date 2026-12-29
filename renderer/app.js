const api = window.law;

const $ = (id) => document.getElementById(id);
const qInput = $('q');
const listEl = $('list');
const listCount = $('listCount');
const welcome = $('welcome');
const docView = $('docView');
const historyView = $('historyView');
const wikiView = $('wikiView');
const wikiFrame = $('wikiFrame');
const WIKI_URL = 'https://wiki.nova-rp.com';
const histBody = $('histBody');
const histTitle = $('histTitle');
const histMeta = $('histMeta');
const histScroll = $('histScroll');
const docBody = $('docBody');
const docTitle = $('docTitle');
const docMeta = $('docMeta');
const docScroll = $('docScroll');
const statusEl = $('status');
const hotkeyKbd = $('hotkeyKbd');
const settingsPop = $('settingsPop');
const hotkeyInput = $('hotkeyInput');
const hotkeyError = $('hotkeyError');
const pinCheck = $('pinCheck');
const pinBtn = $('pinBtn');
const inLawBtn = $('inLawBtn');
const opacityRange = $('opacityRange');
const opacityValue = $('opacityValue');
const paletteRow = $('paletteRow');
const toastEl = $('toast');
const AUTHOR_ID = '327456868844699649';
const DONATE_URL = 'https://boosty.to/slayez/donate';
const AUTHOR_FALLBACK = { name: 'Slayez', username: 'slayez_ru', avatar: 'assets/author.png' };

let DOCS = [];
let INFO = { count: 0, updated: '' };
let SETTINGS = { hotkey: 'Alt+Q', pinOnBlur: false, opacity: 0.96, theme: 'nova', checkUpdates: true };
let appUpdateInfo = null;
let appUpdateBusy = false;
let results = [];
let query = '';
let active = 0;
let currentDoc = null;
let searchSeq = 0;
let debounce = null;
let toastTimer = null;
let mode = 'laws';
let typeFilter = 'all';
let statusFilter = 'all';
let searchHighlight = null;
let docFindMarks = [];
let docFindIndex = 0;
let commits = [];
let histActive = -1;
let histSelected = null;
let historyLoaded = false;
const commitCache = new Map();
let updateBusy = false;
let SERVER = 'nova-sa';
let SERVERS = [];

function iconUrl(s) {
  const p = String((s && s.icon) || '');
  if (!p) return '';
  if (/^(?:[a-z]+:)?\/\//i.test(p) || p.startsWith('data:')) return p;
  return '../' + p.replace(/^\.?\//, '');
}

function srv() {
  return SERVERS.find((s) => s.id === SERVER) || SERVERS[0] || {
    id: 'nova-sa', label: 'Nova RP · Horizon', short: 'Horizon', project: 'Nova RP',
    icon: 'assets/project-icons/icon-nova-horizon.svg', wiki: 'https://wiki.nova-rp.com',
    starKind: 'ban', currency: '$',
  };
}
function serverId() {
  return srv().id || 'nova-sa';
}
function isBanServer() {
  return srv().starKind === 'ban';
}
function isSprpServer() {
  return srv().starKind === 'sprp';
}
function isNovaServer() {
  return ['nova-sa', 'nova-mirage', 'nova-newera'].includes(serverId());
}
/* Расшифровка СПРП для RMRP (ПК РФ, ст. 7.3): аббревиатура неочевидна с первого взгляда. */
const SPRP_DECODE = 'СПРП — система приоритезации розыска преступников (ПК РФ, ст. 7.3)';

/* -------------------------------- helpers -------------------------------- */

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const escHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function normalizeText(s) {
  return s.toLowerCase().replace(/ё/g, 'е');
}

function queryTokens(q) {
  const raw = normalizeText(q);
  return (raw.match(/[\p{L}\p{N}]+/gu) || []).filter((t) => t.length >= 3 && !/^\d+$/.test(t));
}

function kindOf(title) {
  if (/конституц/i.test(title)) return 'Конституция';
  if (/кодекс/i.test(title)) return 'Кодекс';
  if (/^положение/i.test(title)) return 'Положение';
  return 'Закон';
}

function fmtDate(s) {
  if (!s) return '';
  const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : String(s);
}

function plural(n, one, few, many) {
  const a = Math.abs(Number(n)) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

function dateObj(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

function dayKey(iso) {
  const d = dateObj(iso);
  if (!d) return String(iso || '').slice(0, 10);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayLabel(iso) {
  const d = dateObj(iso);
  if (!d) return fmtDate(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function timeLabel(iso) {
  const d = dateObj(iso);
  if (!d) return '';
  return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

function cleanMessage(msg) {
  const s = String(msg || '').replace(/^\s*laws:\s*/i, '').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

function toast(text) {
  toastEl.textContent = text;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.hidden = true), 1700);
}

function infoCounts() {
  if (INFO.counts) return INFO.counts;
  const legal = INFO.lawsCount != null ? INFO.lawsCount : DOCS.filter((d) => d.kind !== 'rules').length;
  const rules = INFO.rulesCount != null ? INFO.rulesCount : DOCS.filter((d) => d.kind === 'rules').length;
  return {
    documents: INFO.count || DOCS.length,
    legal,
    rules,
    constitution: DOCS.filter((d) => d.docType === 'constitution').length,
    codes: DOCS.filter((d) => d.docType === 'code').length,
    laws: DOCS.filter((d) => d.docType === 'law').length,
    provisions: DOCS.filter((d) => d.docType === 'provision').length,
    articles: null,
  };
}

function countsText() {
  const c = infoCounts();
  return `${c.documents} документов · ${c.legal} правовых · ${c.rules} правил`;
}

function setPinPressed(v) {
  if (pinBtn) pinBtn.setAttribute('aria-pressed', String(!!v));
}

function fmtShortDate(v) {
  if (!v) return '';
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}.${m[2]}.${m[1]}`;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
}

function setStatus() {
  const parts = [];
  parts.push(countsText());
  if (INFO.updated) parts.push(fmtShortDate(INFO.updated));
  parts.push(INFO.source === 'github' ? 'база с GitHub' : 'поиск офлайн');
  statusEl.textContent = parts.join(' · ');
  setVersionLine();
}

function fmtVersion(v) {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString('ru-RU', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function setVersionLine() {
  const el = $('versionLine');
  if (!el) return;
  const src = INFO.source === 'github' ? 'с GitHub' : 'встроенная';
  el.textContent = `База ${src} · ${infoCounts().documents} документов${INFO.version ? ` · ${fmtVersion(INFO.version)}` : ''}`;
}

function setAuthor(a) {
  const av = $('authorAvatar');
  if (av && a.avatar) av.src = a.avatar;
  if ($('authorName')) $('authorName').textContent = a.name || AUTHOR_FALLBACK.name;
  if ($('authorTag')) $('authorTag').textContent = a.username ? '@' + a.username : '';
}

async function loadAuthor() {
  try {
    const cached = localStorage.getItem('nova.author');
    if (cached) setAuthor(JSON.parse(cached));
  } catch {}
  try {
    const res = await fetch(`https://japi.rest/discord/v1/user/${AUTHOR_ID}`, { cache: 'no-store' });
    if (!res.ok) return;
    const json = await res.json();
    const u = json && json.data;
    if (!u) return;
    const author = {
      name: u.global_name || u.username || AUTHOR_FALLBACK.name,
      username: u.username || AUTHOR_FALLBACK.username,
      avatar: u.avatar
        ? `https://cdn.discordapp.com/avatars/${AUTHOR_ID}/${u.avatar}.png?size=128`
        : 'assets/author.png',
    };
    setAuthor(author);
    localStorage.setItem('nova.author', JSON.stringify(author));
  } catch {}
}

const QUERY_HISTORY_KEY = 'nova.queryHistory.v1';
const DEFAULT_CHIPS = ['обыск', 'задержание', 'статья 6.2', 'ордер', 'применение оружия', 'права задержанного'];

function loadQueryHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(QUERY_HISTORY_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function recordQuery(q) {
  const t = String(q || '').trim().toLowerCase();
  if (t.length < 2) return;
  try {
    const hist = loadQueryHistory();
    hist[t] = (hist[t] || 0) + 1;
    const entries = Object.entries(hist).sort((a, b) => b[1] - a[1]).slice(0, 40);
    localStorage.setItem(QUERY_HISTORY_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {}
  renderWelcomeChips();
}

function renderWelcomeChips() {
  const box = $('exampleChips');
  if (!box) return;
  const recent = Object.entries(loadQueryHistory())
    .sort((a, b) => b[1] - a[1])
    .map(([q]) => q)
    .filter((q) => q.length >= 2);
  const chips = [...recent, ...DEFAULT_CHIPS]
    .filter((q, i, arr) => arr.indexOf(q) === i)
    .slice(0, 8);
  box.innerHTML = '';
  for (const q of chips) {
    const b = document.createElement('button');
    b.dataset.q = q;
    b.textContent = q;
    b.title = `Искать: ${q}`;
    box.appendChild(b);
  }
}

function setHotkeyLabels() {
  hotkeyKbd.textContent = SETTINGS.hotkey;
  hotkeyInput.value = SETTINGS.hotkey;
}

function applyAppearance() {
  const theme = ['nova', 'ocean', 'ember'].includes(SETTINGS.theme) ? SETTINGS.theme : 'nova';
  const opacity = Math.min(1, Math.max(0.55, Number(SETTINGS.opacity) || 0.96));
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.setProperty('--shell-alpha', opacity.toFixed(2));
  if (opacityRange) {
    opacityRange.value = String(Math.round(opacity * 100));
    opacityValue.textContent = `${Math.round(opacity * 100)}%`;
  }
  document.querySelectorAll('#paletteRow .palette').forEach((b) => {
    b.classList.toggle('active', b.dataset.theme === theme);
  });
}

/* --------------------------------- tabs ---------------------------------- */

function applyTabUi() {
  const s = srv();
  const hasWiki = Boolean(s.wiki);
  document.querySelectorAll('#tabs .tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === mode);
    if (b.dataset.tab === 'wiki') b.hidden = !hasWiki;
  });
  document.getElementById('app').classList.toggle('is-wiki', mode === 'wiki' && hasWiki);
  const isHistory = mode === 'history';
  $('welcomeTitle').textContent = isHistory
    ? `История изменений — ${s.label}`
    : mode === 'rules'
      ? (s.id === 'rmrp' ? 'Правила RMRP' : `Правила проекта ${s.project}`)
      : (s.id === 'rmrp' ? 'Поиск по законодательству RMRP' : `Поиск по законам ${s.name}`);
  $('exampleChips').hidden = isHistory;
  const banner = $('brandServer');
  if (banner) {
    banner.innerHTML = `<img src="${escHtml(iconUrl(s))}" alt="" class="brand-srv-ico"><span>${escHtml(s.label)}</span>`;
  }
  const brandLogo = $('brandLogo');
  if (brandLogo) brandLogo.hidden = false;
  const calcMeta = $('calcMeta');
  if (calcMeta) calcMeta.textContent = s.label;
  const calcAdminTab = $('calcTabAdmin');
  if (calcAdminTab) {
    calcAdminTab.title = s.id === 'rmrp'
      ? 'OOC: команды /demorgan, /ban, /mute, /warn по пунктам правил (только во вкладке «Правила»)'
      : 'OOC: команды /jail, /mute, /ban, /warn по пунктам правил (только во вкладке «Правила»)';
  }
  if (qInput) qInput.placeholder = s.id === 'rmrp'
    ? 'Поиск по законам и правилам RMRP — статья 38, обыск, задержание…'
    : `Поиск по законодательству ${s.name} — обыск, статья 6.2, задержание…`;
}

function ensureLawsTab() {
  if (mode !== 'history' && mode !== 'wiki') return;
  mode = 'laws';
  historyView.hidden = true;
  wikiView.hidden = true;
  docView.hidden = true;
  hidePanels();
  applyTabUi();
}

function setTab(tab) {
  mode = tab;
  historyView.hidden = true;
  docView.hidden = true;
  hidePanels();
  currentDoc = null;
  histSelected = null;
  applyTabUi();
  const s = srv();
  if (tab === 'wiki') {
    if (!s.wiki) {
      mode = 'laws';
      applyTabUi();
      return;
    }
    welcome.hidden = true;
    wikiView.hidden = false;
    if (!wikiFrame.src || wikiFrame.dataset.server !== s.id) {
      wikiFrame.dataset.server = s.id;
      wikiFrame.src = s.wiki || WIKI_URL;
    }
    qInput.blur();
    return;
  }
  wikiView.hidden = true;
  welcome.hidden = false;
  if (tab === 'history') {
    if (historyLoaded) renderHistory();
    else loadHistory();
  } else if (query.trim()) {
    doSearch(query);
  } else {
    renderBrowse();
  }
}

function histUpdateTitle(c) {
  const t = c && c.date ? Date.parse(c.date) : NaN;
  if (!Number.isFinite(t)) return 'Обновление законки';
  return `Обновление от ${dayLabel(c.date).toLowerCase()}, ${timeLabel(c.date)}`;
}

function histDays() {
  const byDay = new Map();
  const days = [];
  commits.forEach((c) => {
    const key = dayKey(c.date);
    let day = byDay.get(key);
    if (!day) {
      day = { key, date: c.date, url: c.url, commits: [] };
      byDay.set(key, day);
      days.push(day);
    }
    day.commits.push(c);
  });
  return days.filter((d) => d.commits.some((c) => c.realChanges == null || c.realChanges > 0));
}

function histDayTitle(day) {
  const t = day && day.date ? Date.parse(day.date) : NaN;
  if (!Number.isFinite(t)) return 'Обновление законки';
  return `Обновление от ${dayLabel(day.date).toLowerCase()}`;
}

function renderHistory() {
  const days = histDays();
  listCount.textContent = days.length ? `${days.length} ${plural(days.length, 'обновление', 'обновления', 'обновлений')}` : '';
  listEl.innerHTML = '';
  if (!days.length) {
    listEl.innerHTML = '<div class="empty">Изменений пока нет.</div>';
    return;
  }

  days.forEach((day, i) => {
    const n = day.commits.length;
    const head = document.createElement('div');
    head.className = 'hist-day';
    head.innerHTML = `<span>${escHtml(dayLabel(day.date))}</span>
      <span class="hist-day-count">${n} ${plural(n, 'обновление', 'обновления', 'обновлений')}</span>`;
    listEl.appendChild(head);

    const card = document.createElement('div');
    card.className = 'hist-card';
    card.dataset.i = String(i);
    card.style.setProperty('--i', String(Math.min(i, 8)));
    card.innerHTML = `
      <div class="hist-top">
        <span class="hist-time">${escHtml(timeLabel(day.date))}</span>
        <span class="hist-author">${n > 1 ? `${n} обновл. за день` : escHtml(day.commits[0].author || '')}</span>
      </div>
      <div class="hist-msg">${escHtml(histDayTitle(day))}</div>`;
    card.addEventListener('click', () => openDay(day, i));
    listEl.appendChild(card);
  });

  histActive = histSelected ? days.findIndex((d) => d.key === histSelected.key) : -1;
  setActive(histActive >= 0 ? histActive : 0);
}

function historyError(text) {
  listCount.textContent = '';
  listEl.innerHTML = `<div class="empty">${escHtml(text)}<br><button class="ghost small retry-btn" id="histRetry">Повторить</button></div>`;
  const b = $('histRetry');
  if (b) b.addEventListener('click', () => loadHistory(true));
}

function loadHistory(force) {
  if (historyLoaded && !force) {
    renderHistory();
    return;
  }
  listCount.textContent = 'загрузка…';
  listEl.innerHTML = '<div class="empty">Загружаю изменения с GitHub…</div>';
  api.lawHistory(40).then((res) => {
    if (mode !== 'history') return;
    if (!res || !res.ok) {
      historyError(res && res.error ? `Не удалось загрузить изменения: ${res.error}` : 'Не удалось загрузить изменения.');
      return;
    }
    commits = res.commits || [];
    historyLoaded = true;
    renderHistory();
  }).catch((e) => {
    if (mode === 'history') historyError(`Не удалось загрузить изменения: ${e.message || e}`);
  });
}

/* ------------------------------- history view ---------------------------- */

const LAW_KINDS = {
  added: { label: 'Новый закон', cls: 'added' },
  removed: { label: 'Удалён', cls: 'removed' },
  modified: { label: 'Изменён', cls: 'modified' },
};

function diffHtml(patch) {
  const lines = String(patch || '').split('\n');
  const max = 500;
  const out = [];
  for (let i = 0; i < Math.min(lines.length, max); i++) {
    const line = lines[i];
    let cls = '';
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff --git') || line.startsWith('index ')) cls = 'meta';
    else if (line.startsWith('+')) cls = 'add';
    else if (line.startsWith('-')) cls = 'del';
    else if (line.startsWith('@@')) cls = 'hunk';
    out.push(`<span class="dl ${cls}">${line ? escHtml(line) : ' '}</span>`);
  }
  if (lines.length > max) out.push(`<span class="dl hunk">… ещё ${lines.length - max} строк не показано</span>`);
  return out.join('');
}

function commitFileTitle(name) {
  return String(name || '').replace(/^(laws|rules)\//, '').replace(/\.md$/, '');
}

function isRuleFile(x) {
  return /^rules\//i.test(String((x && x.file) || ''));
}

function articlesCount(n) {
  return `${n} ${plural(n, 'статья', 'статьи', 'статей')}`;
}

function articleRow(a, type, file) {
  const sign = type === 'added' ? '+' : type === 'removed' ? '−' : '~';
  const gotoable = Boolean(file) && type !== 'removed';
  const head = `<div class="art-change ${type}${gotoable ? ' gotoable' : ''}"${gotoable ? ` data-goto-file="${escHtml(file)}" data-goto-num="${escHtml(String(a.num))}" title="Открыть статью в документе"` : ''}>
    <div class="art-change-head">
      <span class="art-sign">${sign}</span>
      <span class="art-change-num">ст. ${escHtml(String(a.num))}</span>
      <span class="art-change-title">${escHtml(a.title || '')}</span>
    </div>`;
  return type === 'changed' ? head : `${head}</div>`;
}

function replacedRow(a) {
  const chapter = a.oldChapter || a.newChapter
    ? `<div class="art-detail"><span class="ad-label">Глава</span><span class="ad-from">${escHtml(a.oldChapter || '—')}</span><span class="ad-arrow">→</span><span class="ad-to">${escHtml(a.newChapter || '—')}</span></div>`
    : '';
  return `<div class="art-change replaced">
    <div class="art-change-head">
      <span class="art-sign">↻</span>
      <span class="art-change-num">ст. ${escHtml(String(a.num))}</span>
      <span class="art-change-title">${escHtml(a.newTitle || '')}</span>
    </div>
    <div class="art-details">
      <div class="art-detail old-only"><span class="ad-label">Было название</span><span class="ad-from">${escHtml(a.oldTitle || '—')}</span></div>
      ${chapter}
    </div>
  </div>`;
}

function inlineWords(parts) {
  return (parts || []).map((p) => {
    if (p.type === 'del') return `<del>${escHtml(p.text)}</del>`;
    if (p.type === 'ins') return `<ins>${escHtml(p.text)}</ins>`;
    return escHtml(p.text);
  }).join('');
}

function detailHtml(d) {
  if (d.textChanged) {
    const lines = [];
    (d.pairs || []).forEach((p) => {
      if (p.words && p.words.length) {
        lines.push(`<div class="td-line pair"><span class="td-sign">~</span><span class="td-inline">${inlineWords(p.words)}</span></div>`);
      } else {
        if (p.from) lines.push(`<div class="td-line del"><span class="td-sign">−</span><span>${escHtml(p.from)}</span></div>`);
        if (p.to) lines.push(`<div class="td-line add"><span class="td-sign">+</span><span>${escHtml(p.to)}</span></div>`);
      }
    });
    (d.removed || []).forEach((s) => lines.push(`<div class="td-line del"><span class="td-sign">−</span><span>${escHtml(s)}</span></div>`));
    (d.added || []).forEach((s) => lines.push(`<div class="td-line add"><span class="td-sign">+</span><span>${escHtml(s)}</span></div>`));
    if (!lines.length) lines.push('<div class="td-line muted">Изменена формулировка или оформление.</div>');
    return `<div class="art-detail text">
      <span class="ad-label">${escHtml(d.label || 'Текст статьи')}</span>
      <div class="td-lines">${lines.join('')}</div>
    </div>`;
  }
  if (d.oldOnly) {
    return `<div class="art-detail old-only">
      <span class="ad-label">${escHtml(d.label || 'Было')}</span>
      <span class="ad-from">${escHtml(d.from || '—')}</span>
    </div>`;
  }
  return `<div class="art-detail">
    <span class="ad-label">${escHtml(d.label || '')}</span>
    <span class="ad-from">${escHtml(d.from || '—')}</span>
    <span class="ad-arrow">→</span>
    <span class="ad-to">${escHtml(d.to || '—')}</span>
  </div>`;
}

function artGroup(title, rows, count, collapsed) {
  return `<details class="art-group" ${collapsed ? '' : 'open'}>
    <summary class="art-group-title">${escHtml(title)} <span class="art-group-count">${count}</span></summary>
    ${rows}
  </details>`;
}

function docForChange(x) {
  if (!x) return null;
  const file = x.file || '';
  return DOCS.find((d) => d.file && d.file === file)
    || DOCS.find((d) => normalizeText(d.title) === normalizeText(x.title || ''))
    || null;
}

function lawChangeHtml(x) {
  const kind = LAW_KINDS[x.kind] ? x.kind : 'modified';
  const label = isRuleFile(x) && kind === 'added' ? 'Новое правило' : LAW_KINDS[kind].label;
  const ac = x.articleChanges || { added: [], removed: [], changed: [], replaced: [] };
  const added = ac.added || [];
  const removed = ac.removed || [];
  const changed = ac.changed || [];
  const replaced = ac.replaced || [];
  const totalChanges = added.length + removed.length + changed.length + replaced.length;
  const collapseGroups = totalChanges > 20;
  const targetDoc = docForChange(x);

  let body = '';
  if (kind === 'added') {
    body = `<div class="law-note">Добавлен в базу · ${articlesCount(x.articleCount || 0)}</div>`;
  } else if (kind === 'removed') {
    body = `<div class="law-note">Исключён из базы · было ${articlesCount(x.articleCount || 0)}</div>`;
  } else if (x.unavailable) {
    body = '<div class="law-note warn">Не удалось сравнить версии по статьям.</div>';
  } else {
    const hasArticles = totalChanges > 0;
    if (!hasArticles && x.formattingOnly) {
      body = '<div class="law-note">Изменено только оформление: обновились служебные ссылки (ctx/hash) или разметка. Текст закона не менялся.</div>';
    } else if (!hasArticles && x.metaOnly) {
      body = '<div class="law-note">Изменены только служебные данные документа (дата публикации, автор, состав постов). Текст закона не менялся.</div>';
    } else if (!hasArticles) {
      body = '<div class="law-note">Изменены общие положения или оформление закона.</div>';
      const tc = x.textChanges || {};
      if ((tc.removed || []).length || (tc.added || []).length || (tc.pairs || []).length) {
        body += `<div class="art-group open text-group">
          ${detailHtml({ label: 'Что изменилось в тексте', textChanged: true, pairs: tc.pairs, removed: tc.removed, added: tc.added })}
        </div>`;
      }
    } else if (totalChanges > 20) {
      body = '<div class="law-note">Закон сильно переработан: часть статей заменена или перенумерована.</div>';
    }
    if (added.length) {
      body += artGroup('Новые статьи', added.map((a) => articleRow(a, 'added', x.file)).join(''), added.length, collapseGroups);
    }
    if (removed.length) {
      body += artGroup('Удалённые статьи', removed.map((a) => articleRow(a, 'removed')).join(''), removed.length, collapseGroups);
    }
    if (changed.length) {
      const rows = changed.map((a) => `${articleRow(a, 'changed', x.file)}
        <div class="art-details">${(a.details || []).map(detailHtml).join('')}</div>
      </div>`).join('');
      body += artGroup('Изменённые статьи', rows, changed.length, collapseGroups);
    }
    if (replaced.length) {
      body += artGroup('Заменённые статьи', replaced.map(replacedRow).join(''), replaced.length, collapseGroups);
    }
  }

  const raw = x.patch
    ? `<details class="raw-diff"><summary>Построчный diff</summary><pre class="diff">${diffHtml(x.patch)}</pre></details>`
    : '';

  return `<section class="law-change ${kind}">
    <div class="law-head">
      <span class="law-badge ${kind}">${label}</span>
      <span class="law-title">${escHtml(x.title || commitFileTitle(x.file))}</span>
      ${targetDoc ? `<button class="law-open" data-file="${escHtml(x.file || '')}" title="Открыть закон">Открыть</button>` : ''}
    </div>
    ${body}
    ${raw}
  </section>`;
}

function renderCommit(c, titleOverride) {
  histTitle.textContent = titleOverride || histUpdateTitle(c);
  histMeta.innerHTML = [
    c.date ? `${escHtml(dayLabel(c.date))}, ${escHtml(timeLabel(c.date))}` : '',
    c.author ? escHtml(c.author) : '',
  ].filter(Boolean).join(' · ');

  const allChanges = Array.isArray(c.lawChanges) ? c.lawChanges : [];
  const changes = allChanges.filter((x) => !x.formattingOnly && !x.metaOnly);
  const hiddenTech = allChanges.length - changes.length;
  const kindRank = { added: 0, modified: 1, removed: 2 };
  const orderedChanges = changes
    .map((x, i) => ({ x, i }))
    .sort((a, b) => (kindRank[a.x.kind] ?? 1) - (kindRank[b.x.kind] ?? 1) || a.i - b.i)
    .map((v) => v.x);

  const newLaws = changes.filter((x) => x.kind === 'added').length;
  const modifiedLaws = changes.filter((x) => x.kind !== 'added' && x.kind !== 'removed').length;
  const removedLaws = changes.filter((x) => x.kind === 'removed').length;
  let addedArticles = 0;
  let removedArticles = 0;
  let changedArticles = 0;
  let replacedArticles = 0;
  changes.forEach((x) => {
    const s = x.summary || {};
    addedArticles += s.added || 0;
    removedArticles += s.removed || 0;
    changedArticles += s.changed || 0;
    replacedArticles += s.replaced || 0;
  });

  const chips = [];
  if (newLaws) chips.push(`${newLaws} ${plural(newLaws, 'новый документ', 'новых документа', 'новых документов')}`);
  if (modifiedLaws) chips.push(`${modifiedLaws} ${plural(modifiedLaws, 'изменённый документ', 'изменённых документа', 'изменённых документов')}`);
  if (removedLaws) chips.push(`${removedLaws} ${plural(removedLaws, 'удалённый документ', 'удалённых документа', 'удалённых документов')}`);
  if (addedArticles) chips.push(`+${addedArticles} ${plural(addedArticles, 'статья', 'статьи', 'статей')}`);
  if (removedArticles) chips.push(`−${removedArticles} ${plural(removedArticles, 'статья', 'статьи', 'статей')}`);
  if (changedArticles) chips.push(`~${changedArticles} ${plural(changedArticles, 'статья', 'статьи', 'статей')}`);
  if (replacedArticles) chips.push(`↻${replacedArticles} ${plural(replacedArticles, 'замена', 'замены', 'замен')}`);

  const summary = `<div class="change-summary">
    <div class="change-summary-title">Что изменилось</div>
    <div class="change-chips">${chips.length ? chips.map((t) => `<span class="change-chip">${t}</span>`).join('') : '<span class="change-chip muted">Нет изменений</span>'}</div>
  </div>`;

  const lawCards = orderedChanges.map(lawChangeHtml).join('');
  const emptyNote = hiddenTech
    ? 'Здесь только служебная информация (ссылки ctx/hash, оформление, даты и метаданные) — текст законов и правил не менялся.'
    : 'В этом обновлении нет изменений законов и правил.';

  histBody.innerHTML = `${summary}
    ${c.changesError ? `<div class="law-note warn">Не удалось полностью разобрать изменения: ${escHtml(c.changesError)}</div>` : ''}
    ${lawCards || `<div class="empty">${emptyNote}</div>`}`;
  histScroll.scrollTop = 0;
}

async function openDay(day, index) {
  if (index != null) setActive(index);
  histSelected = day;
  welcome.hidden = true;
  docView.hidden = true;
  historyView.hidden = false;
  histTitle.textContent = histDayTitle(day);
  histMeta.textContent = `${dayLabel(day.date)}, ${day.commits.length} ${plural(day.commits.length, 'обновление', 'обновления', 'обновлений')} за день · сравниваю статьи…`;
  histBody.innerHTML = '<div class="empty">Загружаю и сравниваю версии законов…</div>';
  try {
    const details = await Promise.all(day.commits.map(async (c) => {
      if (commitCache.has(c.sha)) return commitCache.get(c.sha);
      const res = await api.lawCommit(c.sha);
      if (!res || !res.ok) return { changesError: (res && res.error) || 'ошибка', lawChanges: [] };
      commitCache.set(c.sha, res.commit);
      return res.commit;
    }));
    if (!histSelected || histSelected.key !== day.key) return;
    const byFile = new Map();
    let firstError = '';
    for (const cm of details) {
      if (cm && cm.changesError && !firstError) firstError = cm.changesError;
      for (const x of (cm && cm.lawChanges) || []) {
        if (!byFile.has(x.file)) byFile.set(x.file, x);
      }
    }
    renderCommit(
      { date: day.date, author: '', lawChanges: [...byFile.values()], changesError: firstError },
      histDayTitle(day)
    );
  } catch (e) {
    if (!histSelected || histSelected.key !== day.key) return;
    histBody.innerHTML = `<div class="empty">Не удалось загрузить изменения: ${escHtml(e.message || e)}</div>`;
  }
}

function backFromHistory() {
  historyView.hidden = true;
  docView.hidden = true;
  welcome.hidden = false;
  histSelected = null;
  applyTabUi();
  if (mode === 'history') {
    if (commits.length) renderHistory();
    else loadHistory();
  }
  listEl.focus();
}

/* --------------------------------- update -------------------------------- */

function updateErrorText(msg) {
  const s = String(msg || '');
  if (/fetch failed|network|ENOTFOUND|ECONN|EAI_AGAIN|timeout/i.test(s)) return 'нет связи с GitHub';
  if (/404/.test(s)) return 'на GitHub ещё нет файла базы';
  if (/403|rate limit/i.test(s)) return 'GitHub временно ограничил запросы';
  return s || 'неизвестная ошибка';
}

function setUpdateBusy(busy) {
  updateBusy = busy;
  const b = $('updateBtn');
  if (b) b.classList.toggle('spinning', busy);
  const s = $('settingsUpdate');
  if (s) {
    s.disabled = busy;
    s.innerHTML = busy
      ? '<span class="update-ico spinning">⟳</span> Загружаю с GitHub…'
      : '<span class="update-ico">⟳</span> Обновить законку с GitHub';
  }
}

async function updateLaws() {
  if (updateBusy) return;
  setUpdateBusy(true);
  toast('Проверяю обновления на GitHub…');
  try {
    const res = await api.updateLaws();
    if (!res || !res.ok) {
      toast('Не удалось обновить: ' + updateErrorText(res && res.error));
      return;
    }
    INFO = res.info || INFO;
    const state = await api.getState();
    DOCS = state.docs || DOCS;
    INFO = state.info || INFO;
    await revalidateCalcState();
    setStatus();
    if (res.upToDate) {
      toast('Законка уже актуальна');
      return;
    }
    if (query.trim() && mode !== 'history') doSearch(query);
    else if (mode !== 'history') renderBrowse();
    historyLoaded = false;
    toast(`Законка обновлена: ${countsText()}`);
  } catch (e) {
    toast('Не удалось обновить: ' + updateErrorText(e.message || e));
  } finally {
    setUpdateBusy(false);
  }
}

if (api.onLawsAutoUpdated) {
  api.onLawsAutoUpdated(async () => {
    try {
      const state = await api.getState();
      DOCS = state.docs || DOCS;
      INFO = state.info || INFO;
      await revalidateCalcState();
      setStatus();
      setVersionLine();
      historyLoaded = false;
      if (mode !== 'history') {
        if (query.trim()) doSearch(query);
        else renderBrowse();
      }
      toast(`Законка обновлена автоматически: ${countsText()}`);
    } catch {}
  });
}


/* --------------------------------- browse -------------------------------- */

const RULE_SECTIONS = [
  'Общие правила',
  'Общие правила мероприятий',
  'Правила для государственных структур',
  'Правила для криминальных организаций',
  'Правила неофициальных организаций',
  'Правила проекта',
];

function docIco(d, isRules) {
  if (isRules) return { text: d.code || 'ПРВ', cls: 'rules', label: d.codeLabel || d.section || 'Правила' };
  if (d.docType === 'provision' || d.code === 'ПЛ') return { text: 'ПЛ', cls: 'пл', label: 'Положение' };
  if (d.docType === 'constitution' || d.code === 'КС') return { text: 'КС', cls: 'кс', label: 'Конституция' };
  if (d.docType === 'code' || (d.code && d.code !== 'Закон')) {
    return { text: d.code || 'К', cls: String(d.code || 'закон').toLowerCase(), label: d.codeLabel || 'Кодекс' };
  }
  return { text: '§', cls: 'закон', label: 'Закон' };
}

function renderBrowse() {
  const isRules = mode === 'rules';
  let pool = DOCS.filter((d) => (isRules ? d.kind === 'rules' : d.kind !== 'rules'));
  if (typeFilter && typeFilter !== 'all') pool = pool.filter((d) => d.docType === typeFilter);
  if (statusFilter === 'changed') pool = pool.filter((d) => d.revisedAt && d.publishedAt && d.revisedAt !== d.publishedAt);
  else if (statusFilter === 'current') pool = pool.filter((d) => !d.status || d.status === 'current');
  listCount.textContent = isRules ? `${pool.length} правил` : `${pool.length} правовых документов`;
  results = [];
  active = 0;
  listEl.innerHTML = '';

  const presentRuleSections = Array.from(new Set(DOCS.filter((d) => d.kind === 'rules').map((d) => d.section || '')));
  const ruleGroups = RULE_SECTIONS.filter((s) => presentRuleSections.includes(s))
    .concat(presentRuleSections.filter((s) => s && !RULE_SECTIONS.includes(s)));
  const groups = isRules
    ? ruleGroups.map((s) => [s, s]).concat([['', 'Прочее']])
    : [
        ['Конституция', 'Конституция'],
        ['Кодекс', 'Кодексы'],
        ['Закон', 'Законы'],
        ['Положение', 'Положения'],
      ];

  for (const [key, label] of groups) {
    const items = pool
      .filter((d) => (isRules ? (d.section || '') === key : kindOf(d.title) === key))
      .sort((a, b) => a.title.localeCompare(b.title, 'ru'));
    if (!items.length) continue;
    const head = document.createElement('div');
    head.className = 'section-label';
    head.textContent = label + ' · ' + items.length;
    listEl.appendChild(head);
    for (const d of items) {
      const row = document.createElement('div');
      row.className = 'doc-row';
      row.dataset.id = d.id;
      const ico = docIco(d, isRules);
      row.innerHTML = `
        <div class="doc-ico code-badge code-${escHtml(ico.cls)}" title="${escHtml(ico.label)}">${escHtml(ico.text)}</div>
        <div class="doc-name">${escHtml(d.title)}</div>
        <div class="doc-kind">${escHtml(isRules ? d.section || 'Правила' : kindOf(d.title))}</div>`;
      row.addEventListener('click', () => openDoc(d.id, null));
      listEl.appendChild(row);
    }
  }
  const openId = currentDoc && currentDoc.id;
  const rows = browseRows();
  const openIdx = openId ? rows.findIndex((r) => r.dataset.id === openId) : -1;
  selectRow(openIdx >= 0 ? openIdx : 0);
}

function browseRows() {
  return Array.from(listEl.querySelectorAll('.doc-row'));
}

/* --------------------------------- search -------------------------------- */

function doSearch(q) {
  query = q;
  const seq = ++searchSeq;
  if (!q.trim()) {
    renderBrowse();
    return;
  }
  api.search(q, { kind: 'all', type: typeFilter, status: statusFilter, limit: 60 }).then((res) => {
    if (seq !== searchSeq) return;
    results = res.results || [];
    searchHighlight = res.highlight || { tokens: queryTokens(q), phrases: [] };
    active = 0;
    renderResults(res);
  });
}

function starsText(n, max = 5) {
  const k = Math.max(0, Number(n) || 0);
  const cap = Math.max(max, k);
  return '★'.repeat(k) + '☆'.repeat(Math.max(0, cap - k));
}

const BAN_YEARS = [0, 5, 10, 15, 20, 27];
const BAN_DAYS = [0, 5, 10, 15, 20, 27];
function banText(stars, days) {
  if (!isBanServer()) {
    return isSprpServer() ? `розыск по СПРП ${'★'.repeat(stars || 0)}` : `розыск ${'★'.repeat(stars || 0)}`;
  }
  const y = BAN_YEARS[stars] || '—';
  const d = days || BAN_DAYS[stars] || 0;
  return d ? `${y} лет (${d} дн.)` : `${y} лет`;
}
function starChipText(stars) {
  if (isBanServer()) return `Госслужба ${BAN_YEARS[stars] || '—'} лет`;
  if (isSprpServer()) return `розыск по СПРП ${'★'.repeat(stars || 0)}`;
  if (isNovaServer()) return `Категория ${stars}★`;
  return `${'★'.repeat(stars || 0)} розыск`;
}
function starTitle(r) {
  const n = Number(r.stars) || 0;
  if (isBanServer()) return `Категория ${n}★ · запрет на госслужбу ${BAN_YEARS[n] || '—'} лет (${r.banDays || BAN_DAYS[n] || 0} дн.)`;
  if (isSprpServer()) return `${SPRP_DECODE}; ${n} ${plural(n, 'звезда', 'звезды', 'звёзд')} — приоритет розыска`;
  if (isNovaServer()) return `Категория по статье: ${n}★. Фактический розыск рассчитывается отдельно по минутам.`;
  return `${n} ${plural(n, 'звезда', 'звезды', 'звёзд')} розыска`;
}

function clipLine(s, max = 58) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, '') + '…' : t;
}

function hasArticleCustody(article) {
  const raw = String(article?.wantedPenaltyText || [article?.punishment, ...(article?.punishments || [])].filter(Boolean).join(' '));
  return Boolean(article?.term || article?.sentence || /(?:лишени[ея]|ограничени[ея])\s+свобод|арест/i.test(raw));
}
function articleCategory(article) {
  const provided = Number(article?.stars) || 0;
  if (provided > 0) return provided;
  if (serverId() === 'nova-newera' && article?.code === 'УК' && !article.requiresPart && article.sentence?.max != null) {
    return Number(window.RPCalcPolicy?.deriveStars?.(serverId(), Number(article.sentence.max), 0)) || 0;
  }
  return 0;
}
function wantedBoundsForArticle(article) {
  if (!isNovaServer() || !article || article.docType === 'rules' || article.requiresPart || !window.RPCalcEngine?.wantedStarsFromMinutes) return null;
  const raw = String(article.wantedPenaltyText || [article.punishment, ...(article.punishments || [])].filter(Boolean).join(' '));
  const conditional = /(?:либо|или)\s+/i.test(raw) && /штраф/i.test(raw);
  const {min,max} = article.term || {};
  if (min != null || max != null) {
    const tag = String(article.tag || '');
    const cap = isBanServer() ? (/ФЕДЕРАЛЬН/i.test(tag) ? 50 : /РЕГИОНАЛЬН/i.test(tag) ? 30 : null) : null;
    // Horizon's venue caps are server-specific.
    const uncertain = isBanServer() && cap === null && (max == null || Number(max) > 30);
    const calc = n => n == null ? null : RPCalcEngine.wantedStarsFromMinutes(cap == null ? n : Math.min(Number(n),cap));
    const lo = uncertain ? null : calc(min);
    const hi = calc(max);
    return lo > 0 || hi > 0 ? {min:lo,max:hi,uncertain,conditional,source:'calculated'} : null;
  }
  if (!isBanServer() && hasArticleCustody(article)) {
    const category = Math.min(5,articleCategory(article));
    if (category > 0) return {min:category,max:category,uncertain:false,conditional,source:'category'};
  }
  return null;
}
function wantedMinutesMissing(article) {
  return Boolean(isNovaServer() && !isBanServer() && article && article.docType !== 'rules' && !article.requiresPart && hasArticleCustody(article) && !wantedBoundsForArticle(article));
}
function wantedGameTerm(wanted) {
  return wanted && !isBanServer() && isNovaServer()
    ? {min:wanted.min == null ? null : wanted.min*10,max:wanted.max == null ? null : wanted.max*10}
    : null;
}
function sameBounds(a,b) {
  return a && b && a.min != null && a.max != null && b.min != null && b.max != null
    && Number(a.min)===Number(b.min) && Number(a.max)===Number(b.max);
}
function wantedText(min,max) {
  return formatBounds(min,max,n => `${n}★`);
}
function wantedMeter(min,max) {
  const exact = min != null && max != null && Number(min) === Number(max);
  const limit=isSprpServer()?Math.max(6,Number(min)||0,Number(max)||0):5;
  const filled = Math.max(0,Math.min(limit,Number(min) || 0));
  const possible = Math.max(filled,Math.min(limit,max == null ? filled : Number(max)));
  return `<span class="wanted-meter" aria-hidden="true">${Array.from({length:limit},(_,i)=>`<span class="${i<filled?'lit':i<possible&&!exact?'possible':'unlit'}">★</span>`).join('')}</span>`;
}
function horizonMemoHtml() {
  if (serverId() !== 'nova-sa') return '';
  return `<div class="srv-memo horizon-memo">
    <div class="srv-memo-title">Horizon — пересчёт сроков</div>
    <div class="srv-memo-grid">
      <span>1 месяц лишения свободы = <b>3 мин</b></span>
      <span>1 год лишения свободы = <b>30 мин</b></span>
      <span>КПЗ — до <b>30 мин</b></span>
      <span>Федеральная тюрьма — до <b>50 мин</b></span>
      <span>Практика розыска: <b>1★ за 10 мин</b>, максимум 5★</span>
    </div>
  </div>`;
}
function lawNotesHtml(doc) {
  if (!doc || !doc.notesHtml) return '';
  return `<div class="law-notes">
    <div class="law-notes-title">Комментарии законодателя</div>
    <div class="markdown law-notes-body">${doc.notesHtml}</div>
  </div>`;
}

function articleExplanationsHtml(doc, article, notesHtml, extra = '') {
  const notes = notesHtml || doc?.notesHtml || '';
  const practice = isBanServer() ? '<div class="article-practice">Розыск: 1★ за 10 реальных минут, максимум 5★.</div>' : '<div class="article-practice">Игровой срок: 10 минут за звезду, максимум 5★ / 50 минут. Срок по приговору учитывается отдельно.</div>';
  const memo = isBanServer() ? (notes ? practice : horizonMemoHtml()) : isNovaServer() ? practice : '';
  const content = memo + lawNotesHtml({notesHtml:notes}) + extra + docMetaCard(doc,article);
  return content ? `<details class="article-explanations"><summary>Пояснения${isNovaServer() ? ' и пересчёт' : ''}<span>Источник</span></summary><div class="article-explanations-body">${content}</div></details>` : '';
}
function penChips(r) {
  const chips = [];
  if (r.requiresPart) return '<div class="res-pen"><span class="pen-chip">Нужно выбрать часть статьи</span></div>';
  const puns = r.punishments && r.punishments.length ? r.punishments : r.punishment ? [r.punishment] : [];
  puns.forEach((p) => chips.push(`<span class="pen-chip">${escHtml(clipLine(p, 64))}</span>`));
  if (r.fine && !(r.punishment || '').includes(r.fine)) chips.push(`<span class="pen-chip fine">${escHtml(r.fine)}</span>`);
  const wanted = wantedBoundsForArticle(r);
  const game = wantedGameTerm(wanted);
  if (game) chips.push(`<span class="pen-chip term" title="${escHtml(r.term && !sameBounds(r.term,game) ? 'По норме: '+formatBounds(r.term.min,r.term.max,n=>n+' мин') : 'Игровой срок: 10 минут за звезду')}">${escHtml(formatBounds(game.min,game.max,n=>n+' мин'))} в игре</span>`);
  else if (r.term) chips.push(`<span class="pen-chip term">≈ ${escHtml(formatBounds(r.term.min,r.term.max,n => n+' мин'))}</span>`);
  if (wanted) chips.push(`<span class="pen-chip wanted horizon-wanted" title="${wanted.uncertain ? 'Место исполнения не определено; верхняя оценка' : 'Розыск по сроку исполнения: 1★ за 10 мин, максимум 5★'}">Розыск${wanted.conditional ? ' при сроке' : ''} ${escHtml(wantedText(wanted.min,wanted.max))}</span>`);
  if (!wanted && wantedMinutesMissing(r)) chips.push('<span class="pen-chip wanted-unknown" title="Фактические минуты не указаны. Розыск можно рассчитать по введённому сроку в калькуляторе.">Розыск: по минутам</span>');
  const category = articleCategory(r);
  if (category) chips.push(`<span class="pen-chip ${isBanServer() ? 'ban' : isNovaServer() ? 'category' : 'wanted'}" title="${escHtml(starTitle({...r,stars:category}))}">${escHtml(starChipText(category))}</span>`);
  return chips.length ? `<div class="res-pen">${chips.join('')}</div>` : '';
}

function lawPartsHtml(a) {
  const parts = (a && a.parts) || [];
  const rows = parts
    .filter((p) => p && (p.stars || p.punishment || p.fine || p.term || p.sentence))
    .map((p) => `<div class="law-part-row"><span class="law-part-label">${escHtml(p.label || '')}</span>${penChips({...p,code:a.code,docType:a.docType,tag:p.tag||a.tag})}</div>`);
  return rows.length ? `<div class="law-parts">${rows.join('')}</div>` : '';
}

function docBadge(docLike) {
  const code = String((docLike && docLike.code) || '');
  const label = String((docLike && docLike.codeLabel) || '');
  if (docLike && (docLike.kind === 'rules' || docLike.docKind === 'rules')) {
    return { text: code || 'ПРВ', cls: 'rules', label: label || docLike.section || 'Правила' };
  }
  if (docLike && docLike.docType === 'provision') return { text: code || 'ПЛ', cls: 'пл', label: label || 'Положение' };
  return { text: code || 'Закон', cls: (code || 'Закон').toLowerCase(), label: label || (code === 'КС' ? 'Конституция' : 'Закон') };
}

function lawArticleCard(doc, a) {
  const num = String(a.num || '');
  const articleId = articleIdentity(a);
  const title = a.displayTitle || a.title || `Статья ${num}`;
  const badge = docBadge(doc);
  /* Тело иногда совпадает с заголовком (статья целиком в одной строке) — не дублируем. */
  let bodyHtml = '';
  if (a.html) {
    const tmp = document.createElement('div');
    tmp.innerHTML = a.html;
    const bodyText = normalizeText(tmp.textContent || '').replace(/[^a-zа-я0-9]/g, '');
    const titleText = normalizeText(title).replace(/[^a-zа-я0-9]/g, '');
    if (!(bodyText && titleText && bodyText === titleText)) bodyHtml = a.html;
  }
  return `<section class="law-article" data-num="${escHtml(num)}" data-article-id="${escHtml(articleId)}">
    <div class="law-art-top">
      <span class="code-badge code-${escHtml(badge.cls)}" title="${escHtml(badge.label || badge.text)}">${escHtml(badge.text)}</span>
      <span class="art-num">ст. ${escHtml(num)}</span>
      ${a.stars && !isNovaServer() ? `<span class="res-stars">${escHtml(starsText(a.stars))}</span>` : ''}
      ${(['УК', 'ДК', 'АК', 'УПК'].includes(doc.code) || doc.docType === 'rules') ? `<button class="calc-add" data-calc-key="${escHtml(articleKey(doc.id, articleId))}" data-calc-doc="${escHtml(doc.id)}" data-calc-num="${escHtml(num)}" data-calc-article-id="${escHtml(articleId)}" type="button" title="Отметить ст. ${escHtml(num)} в калькуляторе" aria-label="Отметить ст. ${escHtml(num)} в калькуляторе">${inCalc(doc.id, articleId) ? '✓' : '+'}</button>` : ''}
    </div>
    <h3 class="law-art-title">${escHtml(title)}</h3>
    ${penChips({...a,code:doc.code,docType:doc.docType})}
    ${lawPartsHtml({...a,code:doc.code,docType:doc.docType})}
    ${bodyHtml ? `<div class="markdown law-art-text">${bodyHtml}</div>` : ''}
  </section>`;
}

function lawDocHtml(doc) {
  const parts = [];
  if (doc.introHtml) parts.push(`<div class="markdown law-intro">${doc.introHtml}</div>`);
  let chapter = '';
  for (const a of doc.articles) {
    if (a.chapter && a.chapter !== chapter) {
      chapter = a.chapter;
      parts.push(`<div class="law-chapter"><span>${escHtml(chapter)}</span></div>`);
    }
    parts.push(lawArticleCard(doc, a));
  }
  return `<div class="law-doc">${parts.join('')}</div>`;
}

function renderResults(res) {
  listCount.textContent = res.total ? res.total + ' найдено' : 'ничего';
  if (res.fuzzy) {
    const parts = Object.entries(res.fuzzy).map(([from, to]) => `${from} → ${to}`);
    listCount.textContent += ' · исправлено: ' + parts.join(', ');
  }
  listEl.innerHTML = '';

  if (!results.length) {
    listEl.innerHTML = `<div class="empty">По запросу <b>${escHtml(query)}</b> ничего не найдено.<br>Попробуйте другое слово или номер статьи.</div>`;
    if (!panelOpen()) showWelcome();
    return;
  }

  const groupOf = (r) => {
    if (r.kind === 'article') return r.docKind === 'rules' ? 'Статьи · Правила' : 'Статьи · Законы';
    if (r.kind === 'doc') return r.docKind === 'rules' ? 'Правила' : 'Законы';
    return 'Результаты';
  };
  const groupOrder = { 'Статьи · Законы': 0, 'Статьи · Правила': 1, 'Законы': 2, 'Правила': 3, 'Результаты': 4 };
  results.sort(
    (a, b) =>
      (groupOrder[groupOf(a)] ?? 9) - (groupOrder[groupOf(b)] ?? 9) ||
      (b.score || 0) - (a.score || 0) ||
      (a.codeOrder || 0) - (b.codeOrder || 0) ||
      String(a.num || '').localeCompare(String(b.num || ''), undefined, { numeric: true })
  );
  let lastGroup = '';
  const hl = res.highlight || searchHighlight || { tokens: queryTokens(query), phrases: [] };

  results.forEach((r, i) => {
    const group = groupOf(r);
    if (group !== lastGroup) {
      lastGroup = group;
      const head = document.createElement('div');
      head.className = 'result-group';
      head.textContent = group;
      listEl.appendChild(head);
    }
    const card = document.createElement('div');
    card.className = 'card';
    card.dataset.i = String(i);
    card.style.setProperty('--i', String(Math.min(i, 8)));
    const artBit = r.num ? `<span class="res-num">ст. ${escHtml(r.num)}</span>` : '';
    const starBit = r.stars && !isNovaServer() ? `<span class="res-stars" title="${escHtml(starTitle(r))}">${escHtml(starsText(r.stars, isSprpServer() ? Math.max(5, r.stars || 0) : 5))}</span>` : '';
    const sr = srv();
    const snipKey = normalizeText(r.snippet || '').replace(/[^a-zа-я0-9]/g, '').slice(0, 34);
    const titleKey = normalizeText(r.title || '').replace(/[^a-zа-я0-9]/g, '').slice(0, 34);
    const punKey = normalizeText(r.punishment || '').replace(/[^a-zа-я0-9]/g, '').slice(0, 40);
    const snipFlat = normalizeText(r.snippet || '').replace(/[^a-zа-я0-9]/g, '');
    const dupPun = punKey && snipFlat && (snipFlat.includes(punKey) || punKey.includes(snipFlat));
    const showSnip = r.snippet && !dupPun && !(snipKey && titleKey && (snipKey.startsWith(titleKey) || titleKey.startsWith(snipKey)));
    const badge = docBadge(r);
    card.innerHTML = `
      <div class="res-top">
        <span class="code-badge code-${escHtml(badge.cls)}" title="${escHtml(badge.label || badge.text)}">${escHtml(badge.text)}</span>
        ${artBit}
        ${starBit}
        ${r.kind === 'article' && r.num && sr && (['УК', 'ДК', 'АК', 'УПК'].includes(r.code) || r.docType === 'rules') ? `<button class="calc-add${inCalc(r.docId, articleIdentity(r)) ? ' in' : ''}" data-calc-key="${escHtml(articleKey(r.docId, articleIdentity(r)))}" type="button" title="Отметить ст. ${escHtml(r.num)} в калькуляторе" aria-label="Отметить ст. ${escHtml(r.num)} в калькуляторе">${inCalc(r.docId, articleIdentity(r)) ? '✓' : '+'}</button>` : ''}
      </div>
      <div class="res-title">${escHtml(r.title)}</div>
      ${penChips(r)}
      ${showSnip ? `<div class="res-snip">${escHtml(r.snippet)}</div>` : ''}
      <div class="res-foot">
        <span>${escHtml(r.docKind === 'rules' && r.section ? r.section : r.docTitle)}</span>
        ${r.chapter ? `<span class="res-chapter">${escHtml(r.chapter)}</span>` : ''}
      </div>`;
    const calcBtnEl = card.querySelector('.calc-add');
    if (calcBtnEl) {
      calcBtnEl.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleCalc(entryFromResult(r));
      });
    }
    const titleEl = card.querySelector('.res-title');
    if (titleEl) highlight(titleEl, hl.tokens || [], hl.phrases || []);
    const snipEl = card.querySelector('.res-snip');
    if (snipEl) highlight(snipEl, hl.tokens || [], hl.phrases || []);
    card.addEventListener('click', () => {
      setActive(i);
      openResult(r);
    });
    listEl.appendChild(card);
  });

  if (srv().wiki) {
    const wikiHint = document.createElement('div');
    wikiHint.className = 'empty wiki-suggest';
    wikiHint.innerHTML = `Не нашли в базе? <button class="ghost small" type="button">Открыть вики</button>`;
    wikiHint.querySelector('button').addEventListener('click', () => setTab('wiki'));
    listEl.appendChild(wikiHint);
  }

  if (!panelOpen()) showWelcome();
  setActive(0);
}

function openResult(r) {
  if (query.trim()) recordQuery(query);
  if (r && r.num) openArticle(r.docId, articleIdentity(r));
  else if (r) openDoc(r.docId, null);
}

/* ------------------------- калькулятор наказания ------------------------- */
/* Расчёт выполняется общим движком по политике конкретного сервера. */
const CALC_KEY = 'nova.calculator.v1';
const CALC_FLAGS_KEY = 'nova.calculator.flags.v1'; // совместимость при миграции
const CALC_OPTIONS_KEY = 'nova.calculator.options.v2';
const CALC_NOTICES_KEY = 'nova.calculator.notices.v2';
const ADMIN_KEY = 'nova.calculator.admin.v1';
const ADMIN_DEFAULT = { cmd: '', staticId: '', term: '', weapon: '1', byOn: false, nick: '', rtOn: false, rtTime: '16:15' };
let calcItems = [];
let calcFlags = {};
let calcOptions = { itemChoices: {}, adminChoices: {} };
let calcNotices = [];
let calcVerifying = false;
let calcVerified = true;
let calcValidationToken = 0;
const calcPending = new Set();

function articleIdentity(a) {
  return String(a?.articleId || a?.id || a?.num || '');
}
function articleKey(docId, articleId) {
  return String(docId) + '#' + String(articleId);
}
function scopedKey(base) {
  return serverId() === 'nova-sa' ? base : `${base}.${serverId()}`;
}
function readScoped(key, fallback) {
  try { return JSON.parse(localStorage.getItem(scopedKey(key)) || 'null') ?? fallback; }
  catch { return fallback; }
}
function writeScoped(key, value) {
  try { localStorage.setItem(scopedKey(key), JSON.stringify(value)); } catch {}
}
function saveAdmin() { writeScoped(ADMIN_KEY, adminState); }
function defaultAdminCmd() { return adminCmdDefs()[0]?.id || ''; }
function saveCalcOptions() { writeScoped(CALC_OPTIONS_KEY, calcOptions); }
function saveCalcNotices() { writeScoped(CALC_NOTICES_KEY, calcNotices); }
function noticeCalc(text) {
  if (!calcNotices.includes(text)) calcNotices.push(text);
  calcNotices = calcNotices.slice(-30);
  saveCalcNotices();
}
let adminState = { ...ADMIN_DEFAULT };
function loadCalcState() {
  calcValidationToken++;
  calcPending.clear();
  calcVerifying = false;
  calcVerified = false;
  const stored = readScoped(CALC_KEY, []);
  calcItems = Array.isArray(stored) ? stored.filter(e => e && typeof e === 'object' && e.docId != null && e.num != null) : [];
  const options = readScoped(CALC_OPTIONS_KEY, {});
  calcOptions = options && typeof options === 'object' && !Array.isArray(options)
    ? { ...options, itemChoices: options.itemChoices && typeof options.itemChoices === 'object' && !Array.isArray(options.itemChoices) ? options.itemChoices : {} }
    : { itemChoices: {} };
  calcOptions.adminChoices = calcOptions.adminChoices && typeof calcOptions.adminChoices === 'object' && !Array.isArray(calcOptions.adminChoices) ? calcOptions.adminChoices : {};
  const notices = readScoped(CALC_NOTICES_KEY, []);
  calcNotices = Array.isArray(notices) ? notices.filter(x => typeof x === 'string') : [];
  const legacy = readScoped(CALC_FLAGS_KEY, {});
  if (legacy && (legacy.rec || Object.values(legacy.mit || {}).some(Boolean))) {
    noticeCalc('Старые ручные процентные поправки отключены: неподтверждённые законом коэффициенты не применяются.');
  }
  calcFlags = {};
  writeScoped(CALC_FLAGS_KEY, calcFlags);
  const savedAdmin = readScoped(ADMIN_KEY, {});
  adminState = { ...ADMIN_DEFAULT, cmd: defaultAdminCmd(), ...(savedAdmin && typeof savedAdmin === 'object' ? savedAdmin : {}) };
  if (!adminCmdDefs().some(c => c.id === adminState.cmd)) adminState.cmd = defaultAdminCmd();
}

function entrySignature(e) {
  return JSON.stringify([e.code,e.docType,e.chapter||'',e.title||'',e.tag||'',e.punishment||'',e.punishments||[],e.fine||'',e.stars||0,e.term||null,e.sentence||null,e.parts||[],e.status||'current',e.punitive,e.requiresPart,e.fineRange||null,e.source||'']);
}
function calcItemDescription(e) {
  return `${e.label || e.code || 'Статья'} ${e.num}${e.chapter ? ' (' + e.chapter + ')' : ''}`;
}
function refreshCalcIfOpen() {
  updateCalcBadge();
  if ($('calcView') && !$('calcView').hidden) renderCalc();
}
async function revalidateCalcState() {
  const token = ++calcValidationToken;
  const server = serverId();
  const selected = calcItems.slice();
  calcVerifying = true;
  calcVerified = false;
  refreshCalcIfOpen();
  if (!selected.length) {
    calcVerifying = false; calcVerified = true;
    refreshCalcIfOpen(); return;
  }
  try {
    const docs = new Map(await Promise.all([...new Set(selected.map(e => String(e.docId)))].map(async id => [id, await api.getDoc(id)])));
    if (token !== calcValidationToken || server !== serverId()) return;
    const next = [];
    const choices = {};
    const adminChoices = {};
    let rulesChanged = false;
    for (const old of selected) {
      const doc = docs.get(String(old.docId));
      const all = Array.isArray(doc?.articles) ? doc.articles : [];
      let matches;
      if (old.articleId) {
        matches = all.filter(a => articleIdentity(a) === String(old.articleId));
        // Нестабильный номер из очень старого формата не считаем идентификатором.
        if (!matches.length && String(old.articleId) === String(old.num)) matches = all.filter(a => String(a.num) === String(old.num) && (!old.chapter || a.chapter === old.chapter));
      } else {
        matches = all.filter(a => String(a.num) === String(old.num) && (!old.chapter || a.chapter === old.chapter));
      }
      if (matches.length !== 1) {
        if (old.docType === 'rules') rulesChanged = true; else delete calcOptions.wantedMinutes;
        noticeCalc(`${calcItemDescription(old)}: ${matches.length ? 'номер неоднозначен; выберите нужную статью заново' : 'статья удалена или изменился её идентификатор; выберите актуальную статью'}.`);
        continue;
      }
      const fresh = entryFromArticle(doc, matches[0]);
      if (old.docType !== 'rules' && episodeOf(old)) fresh.episodeId = episodeOf(old);
      fresh.duplicateNum = all.filter(a => String(a.num) === String(fresh.num)).length > 1;
      const key = calcKeyOf(fresh);
      if (next.some(e => calcKeyOf(e) === key)) continue;
      const changed = entrySignature(old) !== entrySignature(fresh);
      if (changed) {
        if (old.docType === 'rules') rulesChanged = true; else delete calcOptions.wantedMinutes;
        noticeCalc(`${calcItemDescription(fresh)}: содержание или санкция обновлены; прежний выбор условий сброшен.`);
      } else {
        if (calcOptions.itemChoices[calcKeyOf(old)]) choices[key] = calcOptions.itemChoices[calcKeyOf(old)];
        for (const [cmd, map] of Object.entries(calcOptions.adminChoices || {})) {
          if (map?.[calcKeyOf(old)] != null) (adminChoices[cmd] ||= {})[key] = map[calcKeyOf(old)];
        }
      }
      next.push(fresh);
    }
    calcItems = next;
    calcOptions.itemChoices = choices;
    calcOptions.adminChoices = adminChoices;
    if (rulesChanged) { adminState.term = ''; saveAdmin(); }
    saveCalc();
    saveCalcOptions();
    calcVerified = true;
  } catch (err) {
    if (token !== calcValidationToken || server !== serverId()) return;
    noticeCalc('Не удалось сверить выбранные статьи с актуальной базой. Итог заблокирован; повторите проверку.');
  } finally {
    if (token === calcValidationToken && server === serverId()) {
      calcVerifying = false;
      refreshCalcIfOpen();
    }
  }
}
function calcNoticesHtml() {
  const pending = calcVerifying ? '<p role="status">Проверка статей по актуальной базе…</p>' : !calcVerified ? '<p role="alert">Актуальность статей не подтверждена.</p><button type="button" class="ghost small" data-calc-revalidate>Повторить проверку</button>' : '';
  if (!pending && !calcNotices.length) return '';
  return `<section class="calc-feedback calc-feedback-warn" aria-live="polite">${pending}${calcNotices.length ? `<ul>${calcNotices.map(n=>`<li>${escHtml(n)}</li>`).join('')}</ul><button type="button" class="ghost small" data-calc-dismiss>Скрыть уведомления</button>` : ''}</section>`;
}

/* Короткая подпись правил из названия документа: «Общие правила государственных
   структур» → ОПГС, «Общие положения сервера» → ОПС (служебные префиксы
   «Интересно»/«ВАЖНО» и короткие предлоги пропускаются). */
function rulesLabel(title) {
  const stop = new Set(['и', 'о', 'об', 'в', 'на', 'по', 'за', 'с', 'к', 'от', 'до', 'для']);
  const clean = String(title || '')
    .replace(/^(интересно|важно)\s+/i, '')
    .replace(/\[.*?\]/g, ' ')
    .replace(/[^\u0400-\u04FFA-Za-z0-9\s]/g, ' ');
  const letters = clean
    .split(/\s+/)
    .filter(Boolean)
    .filter((w) => !stop.has(w.toLowerCase()) && /[\u0400-\u04FF]/.test(w[0]))
    .map((w) => w[0].toUpperCase());
  return letters.slice(0, 6).join('') || 'ПРВ';
}

/* Подпись источника для калькулятора: у правил сначала код документа
   (как на бейдже в поиске), иначе инициалы названия. */
function calcLabel(code, title) {
  const c = String(code || '').trim();
  if (/^[А-ЯA-Z]{2,7}$/.test(c) && c !== 'Закон') return c;
  return rulesLabel(title);
}

function saveCalc() { writeScoped(CALC_KEY, calcItems); }

function adminCmdDefs() {
  return window.RPAdminCalc?.commands(serverId()) || [];
}
function adminCmdDef(cmd = adminState.cmd) {
  const defs = adminCmdDefs();
  return defs.find(c => c.id === cmd) || defs[0];
}
function calcBaseKey(e) {
  return String(e.id || articleKey(e.docId, e.articleId || e.num));
}
function episodeOf(e) {
  const id=String(e?.episodeId ?? '').trim();
  return id==='1' ? '' : id;
}
function calcKeyOf(e) {
  const episode=episodeOf(e);
  return calcBaseKey(e)+(episode ? '@episode:'+encodeURIComponent(episode) : '');
}
function inCalc(docId, articleId) {
  return calcItems.some(e => calcBaseKey(e) === articleKey(docId, articleId));
}
function nextEpisodeId() {
  const ids=calcItems.map(e=>Number(episodeOf(e))).filter(n=>Number.isSafeInteger(n)&&n>=2);
  return String(Math.max(1,...ids)+1);
}
function modifyEpisode(i, requested, duplicate=false) {
  if (calcVerifying || !calcVerified) { toast('Сначала подтвердите актуальность статей'); return; }
  const old=calcItems[i];
  if (!old || old.docType==='rules') return;
  const target=requested==='@new' ? nextEpisodeId() : String(requested||'');
  if (target && !/^[2-9]$|^[1-9][0-9]+$/.test(target)) return;
  const entry={...old};
  if(target) entry.episodeId=target; else delete entry.episodeId;
  const key=calcKeyOf(entry),oldKey=calcKeyOf(old);
  if (!duplicate && key===oldKey) return;
  if(calcItems.some((e,j)=>(duplicate||j!==i)&&calcKeyOf(e)===key)) {toast('Эта статья уже есть в этом эпизоде'); renderCalc(); return;}
  if(duplicate) {
    calcItems.splice(i+1,0,entry);
    // A new genuine episode may have different conditions; do not copy facts.
  } else {
    calcItems[i]=entry;
    if(calcOptions.itemChoices[oldKey]) calcOptions.itemChoices[key]=calcOptions.itemChoices[oldKey];
    delete calcOptions.itemChoices[oldKey];
  }
  delete calcOptions.wantedMinutes;
  saveCalc();saveCalcOptions();refreshCalcIfOpen();
}

function fmtMoney(n) {
  const cur = srv().currency || '$';
  const num = Math.round(n).toLocaleString('ru-RU');
  return cur === '$' ? `${num}$` : `${num} ${cur}`;
}

function formatBounds(min, max, format) {
  const hasMin = min != null && Number.isFinite(Number(min)), hasMax = max != null && Number.isFinite(Number(max));
  if (!hasMin && !hasMax) return 'Не определён';
  if (!hasMin) return 'до ' + format(Number(max));
  if (!hasMax) return 'от ' + format(Number(min));
  return Number(min) === Number(max) ? format(Number(min)) : format(Number(min)) + ' – ' + format(Number(max));
}
function fmtSentence(months) {
  if (months == null || !Number.isFinite(Number(months)) || months < 0) return 'Не определён';
  months = Math.round(Number(months)*10)/10;
  const years = Math.floor(months / 12);
  let rest = Math.round((months - years * 12) * 10) / 10;
  const parts = [];
  if (years > 0) parts.push(`${years} ${plural(years, 'год', 'года', 'лет')}`);
  if (rest > 0 || !parts.length) {
    const restTxt = Number.isInteger(rest) ? String(rest) : rest.toFixed(1).replace('.', ',');
    parts.push(`${restTxt} ${plural(Math.round(rest), 'месяц', 'месяца', 'месяцев')}`);
  }
  return parts.join(' ');
}

function calcTotals() {
  if (!window.RPCalcEngine || !window.RPCalcPolicy) return { complete: false, errors: ['Движок расчёта недоступен.'], warnings: [], alternatives: [], unresolved: [], info: [] };
  if (!calcVerified || calcVerifying) return { complete: false, errors: ['Сначала подтвердите актуальность статей.'], warnings: [], alternatives: [], unresolved: [], info: [] };
  try {
    const totals = window.RPCalcEngine.calculate({ serverId: serverId(), items: calcItems.filter(x => x.docType !== 'rules'), flags: {}, options: calcOptions, policy: window.RPCalcPolicy });
    const snapshot = Date.parse(window.RPCalcPolicy.SNAPSHOT);
    const version = Date.parse(INFO.version || INFO.updated || '');
    if (Number.isFinite(snapshot) && Number.isFinite(version) && version > snapshot) {
      totals.provisional = true;
      totals.warnings = [...(totals.warnings || []), `База новее проверенной политики от ${fmtDate(window.RPCalcPolicy.SNAPSHOT)}. Суммы предварительные: проверьте нормы о совокупности и пределах наказания.`];
    }
    return totals;
  } catch (err) {
    console.error(err);
    return { complete: false, errors: ['Не удалось рассчитать выбранные статьи.'], warnings: [], alternatives: [], unresolved: [], info: [] };
  }
}
function protocolItem(e) {
  const choice = calcOptions.itemChoices[calcKeyOf(e)] || {};
  const part = (e.parts || []).find(p => String(p.id) === String(choice.partId));
  return String(e.num) + (part ? ' (' + (part.label || part.id) + ')' : '') + (e.duplicateNum && e.chapter ? ' [' + e.chapter + ']' : '');
}

function protocolLine(totals=calcTotals()) {
  const accepted=new Set(Array.isArray(totals?.acceptedKeys) ? totals.acceptedKeys : []);
  if (!accepted.size || !totals?.complete || totals.authorized===false || totals.provisional) return '';
  const eligibleItems=calcItems.filter(e=>e.docType!=='rules'&&accepted.has(calcKeyOf(e)));
  const codeOrder = ['УК', 'ДК', 'АК', 'УПК'];
  const codes = [];
  for (const e of eligibleItems) {
    const c = e.code || 'УК';
    if (!codes.includes(c)) codes.push(c);
  }
  codes.sort((a, b) => {
    const ia = codeOrder.indexOf(a);
    const ib = codeOrder.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  const lines = [];
  for (const code of codes) {
    const items = eligibleItems.filter((e) => (e.code || 'УК') === code);
    if (!items.length) continue;
    lines.push(items.map(protocolItem).join(' ') + ' ' + code);
  }
  return lines.join('\n');
}

/* Отмеченные пункты именно правил (УК/ДК/АК в админ-команду не идут). */
function calcRulesItems() {
  return calcItems.filter((e) => e.docType === 'rules');
}

/* Вкладка калькулятора: «punish» — наказание по законам, «admin» — админка по правилам. */
let calcTab = 'punish';
try {
  if (localStorage.getItem('nova.calculator.tab.v1') === 'admin') calcTab = 'admin';
} catch {}
function setCalcTab(t) {
  calcTab = t === 'admin' ? 'admin' : 'punish';
  try {
    localStorage.setItem('nova.calculator.tab.v1', calcTab);
  } catch {}
}
function syncCalcHead() {
  const tp = $('calcTabPunish');
  const ta = $('calcTabAdmin');
  if (tp) tp.setAttribute('aria-pressed', String(calcTab !== 'admin'));
  if (ta) ta.setAttribute('aria-pressed', String(calcTab === 'admin'));
  const title = $('calcTitle');
  if (title) title.textContent = calcTab === 'admin' ? 'OOC · Команда' : 'IC · Наказание';
  const meta = $('calcMeta'); if (meta) meta.textContent = srv().label;
  const cp = $('calcCopy');
  if (cp) cp.hidden = calcTab === 'admin';
}

function calcRulesItemsForAdmin(cmd = adminState.cmd) {
  const choice = calcOptions.adminChoices?.[cmd] || {};
  return calcRulesItems().map(e=>({...e, adminOptionId: choice[calcKeyOf(e)]}));
}
function suggestRange(cmd) {
  return window.RPAdminCalc?.suggestRange(calcRulesItemsForAdmin(cmd), cmd, serverId()) || null;
}
function buildAdmin() {
  if (!window.RPAdminCalc) return { ok:false, command:'', errors:['Движок команд недоступен'], warnings:[], reason:'', range:null };
  if (!calcVerified || calcVerifying) return { ok:false, command:'', errors:['Проверьте актуальность статей'], warnings:[], reason:'', range:null };
  try {
    return window.RPAdminCalc.buildCommand({ items: calcRulesItemsForAdmin(), serverId: serverId(), ...adminState });
  } catch (err) {
    console.error(err);
    return { ok:false, command:'', errors:['Ошибка проверки команды'], warnings:[], reason:'', range:null };
  }
}
function feedbackList(values, cls, title) {
  const messages = (Array.isArray(values) ? values : []).map(v=>typeof v === 'string' ? v : String(v?.message || v?.label || '')).filter(Boolean);
  return messages.length ? `<div class="calc-feedback ${cls}" role="${cls === 'calc-feedback-error' ? 'alert' : 'status'}"><b>${escHtml(title)}</b><ul>${messages.map(v=>`<li>${escHtml(v)}</li>`).join('')}</ul></div>` : '';
}
function adminRangeHtml(r) {
  if (!r || !Array.isArray(r.items)) return '';
  return `<div class="admin-range-details"><b>Условия и варианты по пунктам</b>${r.items.map(item=>{
    const matches = calcRulesItems().filter(e=>String(e.docId)===String(item.docId)&&String(e.num)===String(item.num));
    const key = item.key || (matches.length===1 ? calcKeyOf(matches[0]) : '');
    const opts = Array.isArray(item.allOptions) ? item.allOptions : [];
    const selection = key && opts.length > 1 ? `<label class="calc-choice"><span>Вариант наказания</span><select data-admin-option-key="${escHtml(key)}"><option value="">Все допустимые варианты</option>${opts.map(o=>`<option value="${escHtml(String(o.id))}"${String(item.selectedOptionId)===String(o.id)?' selected':''}>${escHtml(String(o.text || o.condition || (o.indefinite ? 'Бессрочно' : 'Срок требует уточнения')))}</option>`).join('')}</select></label>` : '';
    return `<div class="admin-range-row"><b>${escHtml(String(item.label || 'Пункт'))} ${escHtml(String(item.num || ''))}</b>${selection}${(item.options || []).length ? `<ul>${item.options.map(o=>`<li>${escHtml(String(o.text || o.condition || (o.indefinite ? 'Бессрочно' : 'Срок требует уточнения')))}${o.condition && o.text && !String(o.text).includes(o.condition) ? ' · ' + escHtml(o.condition) : ''}</li>`).join('')}</ul>` : '<p>Для этой команды срок не определён.</p>'}</div>`;
  }).join('')}</div>`;
}
function adminBoundText(r, kind) {
  return r && Number.isFinite(r[kind]) ? String(r[kind]) : '—';
}
function adminFooterHtml(validation) {
  const validationHtml = feedbackList(validation.errors, 'calc-feedback-error', 'Команда не готова')
    + feedbackList(validation.warnings, 'calc-feedback-warn', 'Условия наказания');
  return validationHtml + adminRangeHtml(validation.range);
}
function refreshAdminPreview() {
  const def = adminCmdDef(adminState.cmd);
  const validation = buildAdmin();
  const pre = $('adminPreview');
  if (pre) pre.textContent = validation.ok ? validation.command : 'Заполните корректные данные и уточните условия.';
  const rs = $('adminReason');
  if (rs) rs.textContent = validation.reason || '(причина собирается из отмеченных правил)';
  const tr = $('adminTermRow');
  if (tr) tr.hidden = !def || def.noTerm;
  const wr = $('adminWeaponRow');
  if (wr) wr.hidden = !def || def.id !== 'jail';
  const lbl = $('adminTermLabel');
  if (lbl) lbl.textContent = def ? `Срок, ${def.unit || ''}` : 'Срок';
  const r = validation.range || suggestRange(adminState.cmd);
  const minEl = $('adminMinVal'); if (minEl) minEl.textContent = adminBoundText(r,'min');
  const maxEl = $('adminMaxVal'); if (maxEl) maxEl.textContent = adminBoundText(r,'max');
  for (const b of document.querySelectorAll('[data-admin-suggest]')) b.disabled = !r || !Number.isFinite(r[b.dataset.adminSuggest]);
  document.querySelectorAll('.term-card-unit').forEach(el => { el.textContent = r?.complete ? def?.unit || '' : 'требует уточнения'; });
  const f = $('adminFeedback'); if (f) f.innerHTML = adminFooterHtml(validation);
  const copy = $('adminCopyBtn'); if (copy) copy.disabled = !validation.ok;
}

function adminBuilderHtml() {
  const a = adminState;
  const defs = adminCmdDefs();
  if (!defs.length) return '<p class="calc-feedback calc-feedback-error">Движок команд недоступен.</p>';
  if (!defs.some((c) => c.id === a.cmd)) a.cmd = defs[0].id;
  const def = adminCmdDef(a.cmd);
  const cmdOpts = defs
    .map((c) => `<option value="${c.id}"${a.cmd === c.id ? ' selected' : ''}>${escHtml(c.label)}</option>`)
    .join('');
  const validation = buildAdmin();
  const r = validation.range || suggestRange(a.cmd);
  const unit = (def && def.unit) || 'мин';
  const noTerm = Boolean(def && def.noTerm);
  return `
  <div class="admin-card">
    <div class="admin-card-title">Команда для админки</div>
    <div class="admin-row2">
      <label class="admin-field"><span>Команда</span>
        <select data-admin="cmd" aria-label="Тип команды">${cmdOpts}</select>
      </label>
      <label class="admin-field"><span>Статик игрока</span>
        <input type="text" data-admin="staticId" value="${escHtml(String(a.staticId ?? ''))}" inputmode="numeric" pattern="[0-9]+" placeholder="напр. 12345" autocomplete="off" spellcheck="false" aria-label="Статик игрока">
      </label>
    </div>
    <div id="adminTermRow"${noTerm ? ' hidden' : ''}>
      <div class="admin-field-label" id="adminTermLabel">Срок, ${escHtml(unit)}</div>
      <div class="term-range">
        <button type="button" class="term-card" data-admin-suggest="min"${Number.isFinite(r?.min) ? '' : ' disabled'} title="Подставить минимальный суммарный срок по отмеченным статьям">
          <span class="term-card-label">Минимум по статьям</span>
          <b id="adminMinVal">${adminBoundText(r,'min')}</b>
          <span class="term-card-unit">${r?.complete ? escHtml(unit) : 'требует уточнения'}</span>
        </button>
        <button type="button" class="term-card" data-admin-suggest="max"${Number.isFinite(r?.max) ? '' : ' disabled'} title="Подставить максимальный суммарный срок по отмеченным статьям">
          <span class="term-card-label">Максимум по статьям</span>
          <b id="adminMaxVal">${adminBoundText(r,'max')}</b>
          <span class="term-card-unit">${r?.complete ? escHtml(unit) : 'требует уточнения'}</span>
        </button>
        <label class="admin-field term-own"><span>Свой срок</span>
          <input type="number" min="0" data-admin="term" value="${escHtml(String(a.term ?? ''))}" step="1" inputmode="numeric" placeholder="${escHtml(unit)}" aria-label="Свой срок наказания">
        </label>
      </div>
    </div>
    <label class="admin-field" id="adminWeaponRow"${def && def.id === 'jail' ? '' : ' hidden'}>
      <span>Изъять оружие</span>
      <select data-admin="weapon" aria-label="Изъять оружие при /jail: 1 — да, 0 — нет">
        <option value="1"${a.weapon !== '0' ? ' selected' : ''}>1 — да</option>
        <option value="0"${a.weapon === '0' ? ' selected' : ''}>0 — нет</option>
      </select>
    </label>
    <div class="admin-postfixes">
      <label class="check admin-check"><input type="checkbox" data-admin="byOn"${a.byOn ? ' checked' : ''}><span>постфикс «/ by Ник_админа»</span></label>
      <label class="admin-field"><span>Ник админа</span>
        <input type="text" data-admin="nick" value="${escHtml(String(a.nick ?? ''))}" placeholder="Nick_Name" autocomplete="off" spellcheck="false"${a.byOn ? '' : ' disabled'} aria-label="Ник админа для постфикса / by">
      </label>
      <label class="check admin-check"><input type="checkbox" data-admin="rtOn"${a.rtOn ? ' checked' : ''}><span>постфикс «(r-t HH:MM)» — по репорт-тикету</span></label>
      <label class="admin-field"><span>Время нарушения</span>
        <input type="time" data-admin="rtTime" value="${escHtml(String(a.rtTime ?? '16:15'))}"${a.rtOn ? '' : ' disabled'} aria-label="Время нарушения для постфикса r-t">
      </label>
    </div>
    <div class="admin-reason" id="adminReason">${escHtml(validation.reason || '(причина соберётся из отмеченных статей)')}</div>
    <pre class="calc-protocol admin-preview" id="adminPreview">${escHtml(validation.ok ? validation.command : 'Заполните корректные данные и уточните условия.')}</pre>
    <div id="adminFeedback">${adminFooterHtml(validation)}</div>
    <div class="calc-actions">
      <button class="ghost" id="adminCopyBtn" type="button"${validation.ok ? '' : ' disabled'}>Копировать команду</button>
    </div>
  </div>`;
}


function resetCalc() {
  calcItems = [];
  calcFlags = {};
  calcOptions = { itemChoices: {}, adminChoices: {} };
  calcNotices = [];
  calcValidationToken++; calcVerified = true; calcVerifying = false;
  adminState = { ...ADMIN_DEFAULT, cmd: defaultAdminCmd() };
  saveCalc();
  saveCalcOptions();
  saveCalcNotices();
  saveAdmin();
  updateCalcBadge();
  renderCalc();
  toast('Калькулятор сброшен');
}

function updateCalcBadge() {
  const b = $('calcCount');
  if (b) {
    b.hidden = !calcItems.length;
    b.textContent = String(calcItems.length);
  }
  const btn = $('calcBtn');
  if (btn) btn.classList.toggle('has-items', calcItems.length > 0);
  document.querySelectorAll('[data-calc-key]').forEach((el) => {
    const on = calcItems.some((e) => calcBaseKey(e) === el.dataset.calcKey);
    el.textContent = on ? '✓' : '+';
    el.classList.toggle('in', on);
  });
  const artBtn = $('calcArtBtn');
  if (artBtn && currentDoc && currentDoc.article) {
    const on = inCalc(currentDoc.id, articleIdentity(currentDoc.article));
    artBtn.textContent = on ? '✓ В калькуляторе' : '+ Калькулятор';
    artBtn.classList.toggle('in', on);
  }
}

async function toggleCalc(entry) {
  if (calcVerifying) { toast('Дождитесь проверки статей'); return; }
  const key = calcKeyOf(entry);
  let i = calcItems.findIndex(e => calcKeyOf(e) === key);
  if(i<0 && !episodeOf(entry)) i=calcItems.findIndex(e=>calcBaseKey(e)===calcBaseKey(entry));
  if (i >= 0) {
    const removedKey=calcKeyOf(calcItems[i]);
    calcItems.splice(i, 1);
    if (entry.docType !== 'rules') delete calcOptions.wantedMinutes;
    delete calcOptions.itemChoices[removedKey];
    for (const map of Object.values(calcOptions.adminChoices || {})) if (map) delete map[removedKey];
    if (entry.docType === 'rules') { adminState.term = ''; saveAdmin(); }
    toast(`Ст. ${entry.num} убрана из калькулятора`);
  } else {
    if (calcPending.has(key)) return;
    calcPending.add(key);
    const server = serverId(), token = calcValidationToken;
    try {
      const data = await api.getArticle(entry.docId, entry.articleId || entry.num);
      if (server !== serverId() || token !== calcValidationToken) return;
      if (!data?.doc || !data?.article) { toast('Статья не найдена или неоднозначна'); return; }
      const fresh = entryFromArticle(data.doc, data.article);
      const full = await api.getDoc(entry.docId);
      if (server !== serverId() || token !== calcValidationToken) return;
      if (Array.isArray(full?.articles)) fresh.duplicateNum = full.articles.filter(a=>String(a.num)===fresh.num).length > 1;
      if (calcItems.some(e => calcKeyOf(e) === calcKeyOf(fresh))) return;
      calcItems.push(fresh);
      if (fresh.docType !== 'rules') delete calcOptions.wantedMinutes;
      toast(`Ст. ${fresh.num} добавлена в калькулятор`);
    } catch (err) {
      toast('Не удалось получить актуальную статью');
      return;
    } finally { calcPending.delete(key); }
  }
  saveCalc();
  saveCalcOptions();
  refreshCalcIfOpen();
}

function entryFromResult(r) {
  return entryFromArticle({id:r.docId, code:r.code, docType:r.docType, title:r.docTitle, kind:r.docKind}, { ...r, id: articleIdentity(r) });
}

function entryFromArticle(doc, article) {
  const articleId = articleIdentity(article);
  const docId = String(doc.id);
  const docType = doc.docType || (doc.kind === 'rules' ? 'rules' : 'code');
  return {
    id: articleKey(docId, articleId),
    docId, articleId,
    num: String(article.num),
    chapter: article.chapter || '',
    duplicateNum: Boolean(article.duplicateNum || article.ambiguousNum),
    tag: article.tag || '',
    status: article.status || 'current',
    punitive: article.punitive,
    requiresPart: article.requiresPart,
    fineRange: article.fineRange || null,
    source: article.source || '',
    content: article.source || article.text || '',
    code: doc.code || 'УК',
    docType,
    label: docType === 'rules' ? calcLabel(doc.code, doc.title || '') : doc.code || '',
    title: article.title || '',
    punishment: article.punishment || '',
    punishments: article.punishments || [],
    fine: article.fine || '',
    stars: article.stars || 0,
    banDays: article.banDays || 0,
    term: article.term || null,
    sentence: article.sentence || null,
    parts: article.parts || [],
  };
}

function calcLawIdx() {
  return calcItems.map((e, i) => ({ e, i })).filter(({ e }) => e.docType !== 'rules');
}

function calcRulesIdx() {
  return calcItems.map((e, i) => ({ e, i })).filter(({ e }) => e.docType === 'rules');
}

function calcItemRow({ e, i }, totals = null) {
  const key = calcKeyOf(e);
  const selectedPart = (e.parts || []).find(p=>String(p.id) === String(calcOptions.itemChoices[key]?.partId));
  const shown = selectedPart || e;
  const roadSpeed=serverId()==='nova-sa'&&e.code==='ДК'&&e.num==='43';
  const applied=(totals?.items||[]).find(x=>x.key===key);
  const raw = roadSpeed?'Три категории превышения; сумма зависит от установленного диапазона.':(shown.punishments || []).join('; ') || shown.punishment || '';
  const detailChips = roadSpeed ? (applied?.fine ? `<span class="pen-badge">${escHtml(formatBounds(applied.fine.min,applied.fine.max,fmtMoney))}</span>` : '') : penChips({...shown, code:e.code, docType:e.docType, tag:shown.tag || e.tag, wantedPenaltyText:raw, punishments:[], punishment:raw ? '' : shown.punishment});
  const title = e.title || raw || 'Статья';
  const excluded = (totals?.excludedItems || []).find(x=>String(x.key)===key);
  const pendingExcluded = excluded && totals?.complete!==true && (totals?.unresolved||[]).some(k=>String(k).startsWith(key+':')||String(k).startsWith('@global:'));
  const episodeIds = [...new Set(calcLawIdx().map(({e})=>String(e.episodeId || '')).filter(Boolean))];
  const episodeNum = String(e.episodeId || '');
  const episodeOpts = episodeIds.map(id=>`<option value="${escHtml(id)}"${String(e.episodeId || '')===id?' selected':''}>Эпизод ${escHtml(id)}</option>`).join('');
  return `<div class="calc-item compact-calc-item ${excluded?'calc-item-excluded':''}">
    <span class="code-badge code-${escHtml(e.docType === 'rules' ? 'rules' : (e.code || 'ук').toLowerCase())}">${escHtml(e.docType === 'rules' ? (e.label || 'ПРВ') : (e.code || 'УК'))}</span>
    <div class="calc-item-main">
      <div class="calc-item-title" title="${escHtml(title)}"><b>${escHtml(e.num)}</b> · ${escHtml(title)}</div>
      ${e.docType!=='rules' && episodeIds.length ? `<span class="calc-episode-badge">Эпизод ${escHtml(episodeNum||'1')}</span>` : ''}
      ${excluded ? `<div class="calc-item-exclusion"><b>${pendingExcluded?'Пока не учтено':'Не учитывается'}</b> · ${escHtml(String(excluded.reason || excluded.label || 'Исключено из расчёта'))}</div>` : ''}
      ${e.duplicateNum && e.chapter ? `<div class="calc-item-context">${escHtml(e.chapter)}</div>` : ''}
      ${selectedPart ? `<div class="calc-item-context">${escHtml(selectedPart.label || selectedPart.id)}</div>` : ''}
      <div class="calc-item-sub">${raw ? `<span class="calc-raw" title="${escHtml(raw)}">${escHtml(clipLine(raw,120))}</span>` : ''} ${excluded?'':detailChips}</div>
    </div>
    <div class="calc-item-actions">
      ${e.docType!=='rules' ? `<details class="calc-episode-edit" data-episode-edit="${i}"><summary title="Эпизоды и повторное добавление" aria-label="Эпизоды и повторное добавление">⋯</summary><div class="calc-episode-actions"><label>Эпизод<select data-calc-episode="${i}" aria-label="Эпизод статьи ${escHtml(e.num)}"><option value="">Один эпизод (по умолчанию)</option>${episodeOpts}<option value="@new">Новый эпизод</option></select></label><button type="button" class="ghost small" data-calc-duplicate="${i}" title="Добавить эту статью как другой эпизод">+ Другой эпизод</button></div></details>` : ''}
      <button type="button" class="ghost small calc-source-btn" data-calc-open="${i}" title="Открыть статью" aria-label="Открыть статью ${escHtml(e.num)}">Текст</button>
      <button class="ghost icon calc-remove" data-calc-remove="${i}" title="Убрать из калькулятора" aria-label="Убрать ст. ${escHtml(e.num)} из калькулятора">✕</button>
    </div>
  </div>`;
}
function choiceMeta(choice) {
  const key = String(choice.key || '@global');
  const field = String(choice.field || '');
  if (!field) return '';
  const val = key === '@global' ? calcOptions[field] : calcOptions.itemChoices[key]?.[field];
  const current = val ?? choice.value ?? '';
  const item = calcItems.find(e => calcKeyOf(e) === key);
  const caption = String(choice.label || field);
  const itemCode = item ? String(item.code || item.label || '') + ' ' + item.num : '';
  const label = field === 'wantedMinutes' ? 'Фактический срок, мин (только для розыска)' : item && !caption.startsWith(itemCode) ? itemCode + ' · ' + caption : caption;
  const options = Array.isArray(choice.choices) ? choice.choices : [];
  const text = current === '' ? 'Не задано' : choice.kind==='number' ? String(current) : String(options.find(o=>String(o.id)===String(current))?.label || current);
  return {key,field,val,current,label,options,text};
}
function optionHtml(choice, expanded, pending) {
  const m = choiceMeta(choice);
  if (!m) return '';
  const {key,field,val,current,label,options,text} = m;
  const id = `data-choice-key="${escHtml(key)}" data-choice-field="${escHtml(field)}"`;
  const origin = val != null && val !== '' ? 'Указано вами' : current !== '' ? 'Базовый вариант' : 'Не задано';
  if (!expanded && !pending) return `<div class="calc-choice-slot" ${id}><button type="button" class="calc-choice-chip" data-choice-edit aria-label="Изменить: ${escHtml(label)}, ${escHtml(text)}, ${escHtml(origin)}" aria-expanded="false"><span class="calc-choice-caption">${escHtml(label)}</span><span class="calc-choice-value" title="${escHtml(text)}">${escHtml(text)} <small>${origin !== text ? escHtml(origin) : ''}</small></span><span class="calc-choice-caret" aria-hidden="true">✎</span></button></div>`;
  const attrs = `data-calc-choice-key="${escHtml(key)}" data-calc-choice-field="${escHtml(field)}" aria-label="${escHtml(label)}"`;
  const suffix = pending ? '<b class="choice-required">Требуется</b>' : '<button type="button" class="calc-choice-close" data-choice-close aria-label="Свернуть параметр" title="Свернуть">✓</button>';
  const caption = `<span class="calc-choice-editor-label">${escHtml(label)}${suffix}</span>`;
  const prefix = `<div class="calc-choice-slot calc-choice-slot-open ${pending?'calc-choice-pending':''}" ${id} data-choice-expanded="true"><label class="calc-choice">${caption}`;
  if (choice.kind === 'number') {
    return `${prefix}<input type="number" ${attrs} value="${escHtml(String(current))}"${field === 'wantedMinutes' ? ' placeholder="Напр. 30" inputmode="numeric"' : ''}${Number.isFinite(choice.min) ? ' min="'+choice.min+'"' : ''}${Number.isFinite(choice.max) ? ' max="'+choice.max+'"' : ''} step="${Number.isFinite(choice.step) ? choice.step : 'any'}"></label></div>`;
  }
  return `${prefix}<select ${attrs}><option value="">Выберите</option>${options.map(o=>`<option value="${escHtml(String(o.id))}"${String(current) === String(o.id) ? ' selected' : ''}${o.disabled===true?' disabled':''}>${escHtml(String(o.label || o.id)+(o.disabled&&o.reason?' — '+o.reason:''))}</option>`).join('')}</select></label></div>`;
}

function renderCalc() {
  const body = $('calcBody');
  if (!body) return;
  syncCalcHead();
  if (calcTab === 'admin') renderCalcAdmin(body);
  else renderCalcPunish(body);
}

function renderCalcPunish(body) {
  const cp = $('calcCopy'); if (cp) cp.disabled = true;
  const notices = calcNoticesHtml();
  if (mode !== 'laws') {
    body.innerHTML = notices + '<div class="admin-notice"><b>IC-наказания рассчитываются во вкладке «Законы».</b><p>Пункты правил используются в OOC-калькуляторе.</p><button class="ghost" type="button" data-calc-goto-laws>Перейти во вкладку «Законы»</button></div>';
    return;
  }
  const lawIdx = calcLawIdx();
  if (!lawIdx.length) {
    body.innerHTML = notices + '<div class="calc-empty"><p><b>Нет выбранных статей.</b> Отметьте статьи УК, ДК, АК и УПК кнопкой «+».</p></div>';
    return;
  }
  const t = calcTotals();
  const complete = t.complete === true;
  const banMode = isBanServer();
  const stars = Number(t.maxStars) || 0;
  const totals = [];
  const choices = Array.isArray(t.alternatives) ? t.alternatives : [];
  const wantedInput = choices.some(c=>c.field==='wantedMinutes'&&c.key==='@global');
  const total = (label,value,sub='',cls='',data='') => `<div class="calc-total ${cls}" ${data}><span class="calc-total-label">${escHtml(label)}</span><b>${value}</b>${sub ? `<span class="calc-total-sub">${sub}</span>` : ''}</div>`;
  if (complete) {
    if (isNovaServer() && (t.wantedMin > 0 || t.wantedMax > 0 || t.wantedSource==='manual')) {
      const source = t.wantedSource==='manual' ? 'По введённым минутам' : t.wantedSource==='category' ? 'По категории статьи' : '';
      totals.push(total('Розыск',escHtml(wantedText(t.wantedMin,t.wantedMax)),wantedMeter(t.wantedMin,t.wantedMax)+(source ? `<span class="wanted-origin">${escHtml(source)}</span>` : ''),'calc-total-wanted','data-calc-metric="wanted"'));
    } else if (isNovaServer() && wantedInput && t.wantedMin==null && t.wantedMax==null) {
      totals.push(total('Розыск','—','Укажите фактические минуты','calc-total-wanted calc-total-unknown','data-calc-metric="wanted"'));
    }
    const gameTerm = !banMode && isNovaServer() && (t.wantedExecutionMin != null || t.wantedExecutionMax != null) && t.wantedSource !== 'fine-only'
      ? {min:t.wantedExecutionMin,max:t.wantedExecutionMax} : null;
    const sentence = t.hasSentence ? formatBounds(t.sentMin,t.sentMax,fmtSentence) : '';
    if (gameTerm) {
      const basis = [];
      if (t.hasSentence) basis.push('По приговору: '+sentence);
      if (t.hasTerm && !sameBounds({min:t.termMin,max:t.termMax},gameTerm)) basis.push('По норме: '+formatBounds(t.termMin,t.termMax,n=>Math.round(n)+' мин'));
      totals.push(total('Срок в игре',escHtml(formatBounds(gameTerm.min,gameTerm.max,n=>Math.round(n)+' мин')),basis.map(escHtml).join('<br>'),'calc-total-time','data-calc-metric="term"'));
    } else if (t.hasSentence || t.hasTerm) {
      if (t.hasTerm) {
        totals.push(total('Реальный срок',escHtml(formatBounds(t.termMin,t.termMax,n=>Math.round(n)+' мин')),t.hasSentence ? 'По приговору: '+escHtml(sentence) : '', 'calc-total-time','data-calc-metric="term"'));
      } else {
        totals.push(total('Срок по приговору',escHtml(sentence),'', 'calc-total-time','data-calc-metric="sentence"'));
      }
    }
    if (t.hasFine) totals.push(total('Штраф',escHtml(formatBounds(t.fineMin,t.fineMax,fmtMoney)),escHtml(({medicalOrganization:'Плательщик: медорганизация',governmentOrganization:'Плательщик: госорганизация'})[t.finePayer]||''),'calc-total-fine','data-calc-metric="fine"'));
    if (stars) {
      if (banMode && Number.isFinite(t.banYears)) {
        totals.push(total('Запрет на госслужбу',escHtml(t.banYears+' лет'),`Категория ${stars}★${t.banDays ? ' · '+t.banDays+' дн.' : ''}`,'calc-total-ban','data-calc-metric="ban"'));
      } else if (isNovaServer()) {
        totals.push(total('Категория по статье',escHtml(stars+'★'),t.wantedSource==='category' ? 'Основание розыска' : 'Не фактический розыск','calc-total-category','data-calc-metric="category"'));
      } else {
        totals.push(total(isSprpServer() ? 'Розыск по СПРП' : 'Максимальный розыск',escHtml(stars+'★'),wantedMeter(stars,stars),'calc-total-wanted','data-calc-metric="wanted"'));
      }
    }
    if (t.execution) {
      const e = t.execution;
      totals.push(total('Исполнение',escHtml(e.venue === 'federal' ? 'Федеральная тюрьма' : e.venue==='regional' ? 'КПЗ' : 'Не уточнено'),`Лимит ${e.cap} мин${e.rawMax != null && e.rawMax > e.cap ? ' · исходно '+escHtml(formatBounds(e.rawMin,e.rawMax,n=>Math.round(n)+' мин')) : ''}`,'calc-total-venue','data-calc-metric="venue"'));
    }
  }
  const unresolved = new Set(Array.isArray(t.unresolved) ? t.unresolved.map(String) : []);
  // Keep controls already on screen in their existing order. New dependent
  // questions go after them, rather than moving ahead of the edited select.
  const choiceId = (key, field) => JSON.stringify([String(key || '@global'), String(field)]);
  const contextWasOpen=Boolean(body.querySelector('.calc-case-context[open]'));
  const oldSlots = [...body.querySelectorAll('.calc-choice-slot')];
  const previousOrder = new Map(oldSlots.map((el,index)=>[choiceId(el.dataset.choiceKey,el.dataset.choiceField),index]));
  const expanded = new Set(oldSlots.filter(el=>el.dataset.choiceExpanded==='true').map(el=>choiceId(el.dataset.choiceKey,el.dataset.choiceField)));
  const oldEpisode = [...body.querySelectorAll('[data-episode-edit][open]')].map(el=>el.dataset.episodeEdit);
  const pendingChoice = c => unresolved.has(String(c.key || '@global')+':'+c.field) || (c.required===true && choiceMeta(c)?.current==='');
  const pendingChoices = choices.filter(pendingChoice);
  const manualKeys = [...unresolved].filter(k=>!choices.some(c=>String(c.key || '@global')+':'+c.field===k));
  const manualLabels = {sanction:'Санкцию нельзя однозначно определить',partId:'Части статьи не распознаны',repeatArrest:'Срок повторного ареста требует проверки',discretionaryCustody:'Нужно отдельное решение о лишении свободы',criminalFines:'Нужно решение о сочетании уголовных штрафов',adminArrest:'Нужно решение о сочетании административных арестов'};
  const manualRows = manualKeys.map(k=>{
    const match = lawIdx.find(({e})=>k.startsWith(calcKeyOf(e)+':'));
    const field = k.slice(k.lastIndexOf(':')+1);
    const desc = manualLabels[field] || 'Проверьте применимость нормы и решение уполномоченного лица';
    const sourceRows = match ? [match] : lawIdx;
    return `<div class="calc-manual-row"><span><b>${match?escHtml((match.e.code||'')+' '+match.e.num)+' · ':''}</b>${escHtml(desc)}</span><div class="calc-manual-sources">${sourceRows.map(({e,i})=>`<button type="button" class="ghost small" data-calc-open="${i}">${match?'Текст нормы':escHtml((e.code||'')+' '+e.num)}</button>`).join('')}</div></div>`;
  }).join('');
  const orderedChoices = [...choices].sort((a,b)=> (previousOrder.get(choiceId(a.key,a.field)) ?? previousOrder.size) - (previousOrder.get(choiceId(b.key,b.field)) ?? previousOrder.size));
  const choiceFields = orderedChoices.map(c=>optionHtml(c,expanded.has(choiceId(c.key,c.field)),pendingChoice(c))).join('');
  const measures = Array.isArray(t.additionalMeasures) ? t.additionalMeasures : [];
  const measuresHtml = measures.length ? `<section class="calc-measures"><div class="calc-section-heading"><h2>Дополнительные меры</h2></div>${measures.map(m=>`<div class="calc-measure"><span class="calc-measure-tag ${m.required?'required':''}">${m.required?'Обязательно':'По условию'}</span><div><b>${escHtml(String(m.label||'Мера'))}</b>${m.text?`<p>${escHtml(String(m.text))}</p>`:''}${m.source?`<small>${escHtml(typeof m.source==='string'?m.source:[m.source.code,m.source.article].filter(Boolean).join(' '))}</small>`:''}</div></div>`).join('')}</section>` : '';
  const authorityStatus = t.authorityStatus;
  const authorityText = typeof authorityStatus==='string'?authorityStatus:authorityStatus?.label || authorityStatus?.status || '';
  const authorityRows = Array.isArray(t.authorities) ? t.authorities : [];
  const authorityDescriptions=[...new Set(authorityRows.map(x=>typeof x==='string'?x:(x.text||x.reason||x.label||'')).filter(Boolean))];
  const authorityHtml = authorityText || authorityDescriptions.length ? `<details class="calc-authority calc-authority-details"${t.authorized===false?' open':''}><summary><b>Полномочия</b>${authorityText?`<span class="calc-authority-badge ${['denied','blocked'].includes(authorityText)?'denied':''}">${escHtml(({denied:'Исполнение недоступно',blocked:'Исполнение недоступно',allowed:'Подтверждены',authorized:'Подтверждены',notChecked:'Не проверены',unknown:'Требуется проверка',pending:'Требуется проверка',conditional:'Зависят от условий',transfer:'Передача дела',transferRequired:'Передача дела'})[authorityText]||authorityText)}</span>`:''}</summary>${authorityDescriptions.map(x=>`<p>${escHtml(x)}</p>`).join('')}</details>` : '';
  const contextHtml = choiceFields ? `<details class="calc-choice-panel calc-case-context"${pendingChoices.length||contextWasOpen?' open':''}${pendingChoices.length?' data-required-context':''}><summary><b>${pendingChoices.length?'Уточните условия':'Дополнительные условия'}</b><span class="${pendingChoices.length?'choice-needed':'choice-count'}">${pendingChoices.length?'Обязательно: '+pendingChoices.length:choices.length+' '+plural(choices.length,'параметр','параметра','параметров')}</span></summary><p class="calc-context-note">Базовый вариант не подтверждает факты дела. Нажмите параметр, чтобы изменить.</p><div class="calc-choice-grid">${choiceFields}</div></details>` : '';
  const manualHtml = manualRows ? `<section class="calc-manual"><div class="calc-section-heading"><h2>Ручная проверка</h2><span class="choice-needed">${manualKeys.length}</span></div>${manualRows}</section>` : '';
  const protocol = protocolLine(t);
  const arithmetic = serverId() === 'nova-newera' && lawIdx.filter(({e})=>e.code==='УК').length > 1;
  const totalHeading = t.provisional ? 'Предварительный итог · политика требует перепроверки' : arithmetic ? 'Арифметический ориентир · не общий предел' : 'Базовый расчёт';
  // Policy-wide educational notes are available on demand. Keep per-article warnings,
  // legal uncertainty, missing inputs and any newer-bundle warning expanded.
  const policyWarnings = new Set(window.RPCalcPolicy?.getPolicy?.(serverId())?.warnings || []);
  const warnings = Array.isArray(t.warnings) ? [...new Set(t.warnings)] : [];
  const actionableWarnings = warnings.filter(w=>!policyWarnings.has(w) && !(t.authorityErrors||[]).includes(w) && !(t.authorityStatus==='notChecked'&&w.includes('право конкретного сотрудника')) && !(arithmetic && /^УК New Era 1\.3 устанавливает/.test(w)));
  const backgroundWarnings = warnings.filter(w=>!actionableWarnings.includes(w));
  const information = Array.isArray(t.info) ? [...new Set(t.info)] : [];
  const compensation = (Array.isArray(t.compensation) ? t.compensation : []).map(c=>[c.label,c.text,(c.min!=null||c.max!=null)?formatBounds(c.min,c.max,fmtMoney):''].filter(Boolean).join(': '));
  const urgent = feedbackList(t.errors,'calc-feedback-error','Расчёт недоступен') + feedbackList(t.authorityErrors,'calc-feedback-error','Назначение наказания не подтверждено')
    + feedbackList(actionableWarnings,'calc-feedback-warn','Проверьте условия')
    + feedbackList(compensation,'calc-feedback-info','Возмещение отдельно от штрафа');
  const background = [...backgroundWarnings,...information.filter(x=>!backgroundWarnings.includes(x))];
  const rationale = `<details class="calc-rationale"><summary>Пояснения к расчёту <span>Политика ${escHtml(fmtDate(window.RPCalcPolicy?.SNAPSHOT || ''))}</span></summary><div class="calc-rationale-body">${isBanServer() ? horizonMemoHtml() : isNovaServer() ? '<div class="article-practice">Игровой срок: 10 минут за звезду, максимум 5★ / 50 минут. Срок по приговору учитывается отдельно.</div>' : ''}${background.length ? `<ul>${background.map(x=>`<li>${escHtml(x)}</li>`).join('')}</ul>` : ''}</div></details>`;
  body.innerHTML = notices + `
    <section class="calc-summary">
      <div class="calc-section-heading"><h2>${escHtml(totalHeading)}</h2>${complete && !t.provisional && t.authorized!==false ? '<span class="calc-ready">Рассчитано</span>' : ''}</div>
      ${complete ? `<div class="calc-totals compact-totals">${totals.join('') || '<p class="calc-note">Числовое наказание не определено.</p>'}</div>` : `<div class="calc-feedback calc-feedback-warn calc-unresolved" role="status">${pendingChoices.length?'Заполните обязательные условия.':manualKeys.length?'Для завершения требуется ручная проверка.':'Расчёт заблокирован: проверьте сообщения ниже.'} Окончательный срок и штраф пока не определены.</div>`}
    </section>
    ${urgent}
    <section class="calc-selection">
      <div class="calc-section-heading"><h2>Выбранные статьи</h2><span class="selection-count">${lawIdx.length}</span></div>
      <div class="calc-items">${lawIdx.map(row=>calcItemRow(row,t)).join('')}</div>
    </section>
    ${contextHtml}
    ${manualHtml}
    ${authorityHtml}
    ${measuresHtml}
    <div class="calc-protocol-label">Строка для протокола</div>
    <pre class="calc-protocol" id="calcProtocol">${escHtml(protocol)}</pre>
    ${rationale}
  `;
  for(const el of body.querySelectorAll('[data-episode-edit]')) if(oldEpisode.includes(el.dataset.episodeEdit)) el.open=true;
  if (cp) cp.disabled = !complete || !protocol || Boolean(t.provisional) || t.authorized===false;
}

function renderCalcAdmin(body) {
  const notices = calcNoticesHtml();
  const cmdsTxt = serverId() === 'rmrp' ? '/demorgan, /ban, /mute и /warn' : '/jail, /mute, /ban и /warn';
  if (mode !== 'rules') {
    body.innerHTML = notices + `<div class="admin-notice">
      <b>OOC-админка работает только во вкладке «Правила».</b>
      <p>Команды ${escHtml(cmdsTxt)} строятся по пунктам правил. Законы (УК, ДК, АК, УПК) считаются в IC-калькуляторе (только во вкладке «Законы»).</p>
      <button class="ghost" type="button" data-calc-goto-rules>Перейти во вкладку «Правила»</button>
    </div>`;
    return;
  }
  const rulesIdx = calcRulesIdx();
  if (!rulesIdx.length) {
    body.innerHTML = notices + `<div class="calc-empty">
      <p><b>Нет отмеченных пунктов правил.</b> Отметьте статьи правил кнопкой «<b>+</b>» в списке правил, в поиске или в тексте документа — причина и срок подставятся сюда автоматически.</p>
    </div>`;
    return;
  }
  body.innerHTML = notices + `<div class="calc-protocol-label">Отмеченные пункты правил</div>
    <div class="calc-items rules-mini">${rulesIdx.map(calcItemRow).join('')}</div>
    ${adminBuilderHtml()}`;
}


async function copyText(text) {
  if (!text) return false;
  try {
    if (window.law && typeof api.copy === 'function') {
      const res = await api.copy(text);
      if (res !== false && res?.ok !== false) return true;
    }
  } catch {}
  try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; } } catch {}
  toast('Не удалось скопировать');
  return false;
}

function openCalc() {
  if (mode === 'rules') setCalcTab('admin');
  else if (mode === 'laws') setCalcTab('punish');
  renderCalc();
  showPanel('calc');
  if ($('calcScroll')) $('calcScroll').scrollTop = 0;
  updateCalcBadge();
  $('calcBack')?.focus({preventScroll:true});
}

/* ------------------------------ таймер задержания ------------------------------ */

/* Профили процессуальных сроков, прав и чек-листов по серверам. */
const TIMER_PROFILES = {
  'nova-sa': {
    deadlines: [{ sec: 3600, label: 'Срок задержания — не более 1 часа (ПК 5.2)' }],
    note:
      'ПК 5.2–5.2.1: ожидание и разбирательство с адвокатом/ОГП/руководством, конфиденциальная беседа, допрос и просмотр доказательств исключаются из процессуального часа в предусмотренных случаях. Сроки 5.13 идут непрерывно, ожидание исключается только один раз. При подтверждённом исключении 5.14 а/б с истечения ответа час идёт без пауз. Для неприкосновенности 5.18 используйте отдельный абсолютный таймер ниже.',
    rightsLabel: 'Права задержанного — ПК 5.5',
    rightsTarget: { code: 'ПК', num: '5.5' },
    mirandaTarget: { code: 'ПК', num: '5.5' },
    mirandaMeta: 'ПК, статья 5.5 — карточка Миранды одним кликом',
    mirandaBtn: 'Права Миранды',
    mirandaBtnTitle: 'Карточка прав задержанного (ПК 5.5)',
    timerMeta: 'ПК: адвокат 3/5 мин; прокурор и руководство 10 минут на ответ + 10 после собственного ответа; задержание 1 час',
    jointCall: true,
    subs: {
      lawyer: { title: 'Адвокат', art: 'ПК 5.8', callSec: 180, arriveSec: 300, fromRequest: false, callName: 'ответа адвоката', arriveName: 'прибытия адвоката' },
      prosecutor: { title: 'Прокурор', art: 'ПК 5.13', callSec: 600, arriveSec: 600, fromRequest: false, allowDirectArrival: true, callName: 'подтверждения от прокурора', arriveName: 'прибытия прокурора' },
      boss: { title: 'Начальство', art: 'ПК 5.13', callSec: 600, arriveSec: 600, fromRequest: false, allowDirectArrival: true, callName: 'подтверждения от начальства', arriveName: 'прибытия начальства' },
      phone: { title: 'Телефонный звонок', art: 'ПК 5.10', callSec: 180, single: true, callName: 'окончания звонка', startLabel: 'Начать звонок', doneLabel: 'Завершить' },
      consult: { title: 'Беседа с адвокатом', art: 'ПК 5.9', callSec: 600, single: true, callName: 'окончания беседы', startLabel: 'Начать беседу', doneLabel: 'Завершить' },
      immunityTotal: { title: 'Абсолютный срок неприкосновенности', art: 'ПК 5.18 п. 7', callSec: 3600, single: true, special: true, callName: 'предельного срока удержания', startLabel: 'Фактическое ограничение свободы', doneLabel: 'Освобождён / начато исполнение' },
      immuneProsecutor: { title: 'Прокурор', art: 'ПК 5.18 п. 2–3', callSec: 600, single: true, special: true, callName: 'явки прокурора', doneLabel: 'Прибыл' },
      immuneBoss: { title: 'Руководство', art: 'ПК 5.18 п. 2–3', callSec: 600, single: true, special: true, callName: 'явки руководителя', doneLabel: 'Прибыл' },
      immunityStatus: { title: 'Статус неприкосновенности', art: 'ПК 5.18 п. 3, 5', callSec: 600, arriveSec: 600, maxFromRequest: 1200, special: true, fromRequest: false, callName: 'явки уполномоченного лица', arriveName: 'публикации решения о статусе', acceptLabel: 'Уполномоченный прибыл', doneLabel: 'Решение опубликовано' },
    },
    checks: {
      detain: {
        title: 'Законное задержание',
        meta: 'ПК, глава 5 · отмечайте шаги по ходу дела',
        steps: [
          { t: 'Есть законное основание: застигнут при преступлении или со следами, ≥3 свидетеля с доказательствами, видеозапись, действующий ордер, розыск/ориентировка, существенные факты', num: '5.1' },
          { t: 'При необходимости применить наручники', num: '5.4' },
          { t: 'Представиться, предъявить служебное удостоверение или идентификационный знак (жетон, бейдж)', num: '5.4' },
          { t: 'Разъяснить основание и предполагаемые нарушенные статьи; по ордеру — назвать номер и дату публикации', num: '5.4' },
          { t: 'Первичный личный обыск; установить личность (маску при необходимости снять принудительно)', num: '5.4' },
          { t: 'Разъяснить права задержанного; если не понял — повторить один раз (ПК 5.5.1).', num: '5.5', miranda: true },
          { t: 'Требует адвоката — запрос в рацию и State; ответ обязан прийти за 3 минуты, прибытие — за 5 минут, иначе после решения о виновности можно переходить к наказанию', num: '5.8', subs: ['lawyer'] },
          { t: 'Если задержан госслужащий — одновременно вызвать разных уполномоченных прокурора и руководителя через State и департамент; фиксировать первый вызов. Повтор не продлевает сроки.', num: '5.12' },
          { t: 'Каждому 10 минут на подтверждение и ещё 10 после собственного ответа на прибытие; явка без ответа считается ответом в момент явки. Оба прибыли вовремя — ПК 5.15.', num: '5.13', subs: ['prosecutor','boss'] },
          { t: 'При пропуске срока применять 5.14: освобождение по общему правилу; своевременно прибыл только прокурор — предусмотренное исключение, прокурор вправе решать после материалов; только руководитель — ознакомление по его требованию и освобождение. При опоздании ответившего прокурора не ждать сверх срока.', num: '5.14' },
          { t: 'При обоих своевременно прибывших ознакомить с материалами, проверить законность и доказательства; вину и наказание определяет только прокурор. Если показ невозможен, нет достаточных материалов или истёк час — освобождать.', num: '5.15' },
          { t: 'Проверить, содержит ли действующий судебный акт/ордер уже решение о виновности и конкретное наказание; документ только о задержании не заменяет решение. Лидер организации — арест только по решению суда.', num: '5.16' },
          { t: 'Запрет на службу оформляется уполномоченным работодателем с кадровой записью, соблюдать исключения исполнения судебного акта/ордера.', num: '5.17' },
          { t: 'Если лицо неприкосновенное и существует прямая угроза жизни — вместо обычного порядка проверить ПК 5.18: абсолютные 60 минут, общий вызов трёх участников 10 минут на явку, 10 после первого уполномоченного прибытия на публикацию, максимум 20 от вызова. Если статус не снят, нет обязательных условий либо срок нарушен — освободить. См. отдельные таймеры.', num: '5.18', timer: true },
          { t: 'По требованию один телефонный звонок до 3 минут; после договора конфиденциальная беседа с адвокатом до 10 минут.', num: '5.10', subs: ['phone','consult'] },
          { t: 'Доставить в пенитенциарное учреждение или допросную; вторичный обыск при необходимости', num: '5.4' },
          { t: 'Вести видеозапись: разъяснять адвокату причины и действия, предъявлять запись по требованию', num: '5.11' },
          { t: 'Срок задержания — не более 1 часа с момента фактического ограничения свободы (таймер — кнопка «Таймер»)', num: '5.2', timer: true },
          { t: 'Подозрение не подтвердилось, нет доказательств или срок истёк — освободить', num: '5.3' },
        ],
      },
      search: {
        title: 'Законный обыск',
        meta: 'ПК, глава 7 · личный, транспорта, жилища',
        steps: [
          { t: 'Личный обыск — только при законном задержании, по ордеру прокуратуры или в прямо предусмотренном законом случае', num: '7.1' },
          { t: 'Обыск транспортного средства — ориентировка, незаконные предметы у водителя при личном обыске, ордер, розыск использующего лица и др.', num: '7.2' },
          { t: 'Предъявить удостоверение, разъяснить основание, назвать номер ордера; ход обыска и найденное фиксируются на видео', num: '7.3' },
          { t: 'Жилище и частная собственность — ордер судьи или Генерального прокурора', num: '7.4' },
          { t: 'Без ордера — только неотложность: до входа зафиксировать факты на видео и объяснить, почему ордер приведёт к утрате цели', num: '7.4' },
          { t: 'Без ордера — не позднее 1 часа направить рапорт в Генпрокуратуру с записью', num: '7.5' },
          { t: 'Только легальное оружие/имущество с лицензиями не изымать (изъятие — при помещении в пенитенциарное учреждение)', num: '7.6' },
          { t: 'Обнаружено нелегальное — изъятию подлежит всё найденное оружие и предметы, включая легальное', num: '7.7' },
        ],
      },
    },
  },
  'nova-mirage': {
    deadlines: [{ sec: 3600, label: 'Срок задержания — не более 1 часа (ПК 19, 25 ч. 1 п. «г»)' }],
    note:
      'Пауза останавливает срок: в него не включаются допрос, конфиденциальная беседа с адвокатом, разбирательство с ОГП/руководством, обыск имущества и просмотр видеофиксации (ПК 25 ч. 2). При вызове частного адвоката процессуальный час замораживается до его прибытия; при задержании госслужащего ожидание ответа руководства/ОГП — не более 15 минут. Если прокурор ответил, срок приостанавливается до его прибытия; отдельный предел прибытия ПК 24 ч. 1 не указан. При невозможности приезда ОГП — передать материалы и освободить.',
    rightsLabel: 'Права задерживаемого — ПК 27',
    rightsTarget: { code: 'ПК', num: '27' },
    mirandaTarget: { code: 'ПК', num: '22' },
    mirandaMeta: 'ПК, статья 22 — правило Миранды одним кликом',
    mirandaBtn: 'Правило Миранды',
    mirandaBtnTitle: 'Карточка правила Миранды (ПК 22)',
    timerMeta: 'Процессуальные сроки ПК: задержание — до 1 часа (ПК 19), адвокат — ответ 5 / прибытие 10 мин, руководство/ОГП — ответ до 15 мин',
    subs: {
      lawyer: { title: 'Адвокат', art: 'ПК 21 ч. 3–4', callSec: 300, arriveSec: 600, fromRequest: false, callName: 'ответа адвоката (5 мин)', arriveName: 'прибытия адвоката' },
      prosecutor: { title: 'Прокурор / ОГП', art: 'ПК 24 ч. 1', callSec: 900, arriveSec: null, fromRequest: false, callName: 'ответа прокурора / ОГП', arriveName: 'прибытия прокурора / ОГП' },
      boss: { title: 'Руководство', art: 'ПК 24 ч. 1', callSec: 900, arriveSec: null, fromRequest: false, callName: 'ответа руководства', arriveName: 'прибытия руководства' },
    },
    checks: {
      detain: {
        title: 'Законное задержание',
        meta: 'ПК, глава IV · отмечайте шаги по ходу дела',
        steps: [
          { t: 'Есть законное основание: застигнут при преступлении/со следами, фото/видео, нормативный документ или указ уполномоченного, существенные факты (ПК 20 ч. 1)', num: '20' },
          { t: 'При необходимости надеть наручники; предъявить удостоверение, нашивку, жетон или служебный бейдж (ПК 21 ч. 1)', num: '21' },
          { t: 'Разъяснить основания и статьи, зачитать правило Миранды (ПК 21 ч. 1 п. «г», ПК 22 ч. 1)', num: '22', miranda: true },
          { t: 'Первичный обыск на усмотрение сотрудника: колющие/режущие предметы, оружие, наркотики, взрывчатка (ПК 21 ч. 1, ч. 7)', num: '21' },
          { t: 'Установить личность; при маске/капюшоне — установление личности (ПК 20 ч. 5, ПК 21 ч. 1)', num: '20' },
          { t: 'Требует адвоката по рации: нет ответа 5 минут — задержание продолжается, право реализовано; ответил — процессуальный час приостанавливается (ПК 21 ч. 3)', num: '21', subs: ['lawyer'] },
          { t: 'Частный адвокат: телефонный разговор до 3 минут, процессуальный час замораживается; не прибыл за 10 минут после звонка — право реализовано (ПК 21 ч. 4)', num: '21' },
          { t: 'Один телефонный звонок до 3 минут в присутствии сотрудника (ПК 21 ч. 6, ПК 27 ч. 1 «а»)', num: '27' },
          { t: 'Задержан госслужащий — вызвать руководство и Офис Генпрокурора; ожидание ответа приостанавливает срок до 15 минут, после принятого вызова ОГП — до приезда. Если ОГП не может прибыть, направить материалы и освободить; при отсутствии руководителя его уведомляют (ПК 24 ч. 1)', num: '24', subs: ['prosecutor', 'boss'] },
          { t: 'Вести видеофиксацию задержания; разъяснять причины задержанному, адвокату, прокурору, руководству (ПК 26)', num: '26' },
          { t: 'Срок задержания — не более 1 часа с момента фактического ограничения свободы (таймер — кнопка «Таймер»)', num: '19', timer: true },
          { t: 'Нет подозрения, нет лишения свободы, нарушена ст. 20 или прошло более 1 часа без наказания — освободить (ПК 25 ч. 1)', num: '25' },
        ],
      },
      search: {
        title: 'Законный обыск',
        meta: 'ПК, главы VII–IX · личный обыск, ТС, жилище',
        steps: [
          { t: 'Личный обыск — при задержании/аресте либо при подозрении на запрещённые предметы на территории госоргана; досмотр на КПП NG и в Мэрии USSS (ПК 50)', num: '50' },
          { t: 'Обыск управляемого ТС без ордера: преследование, оружие/боеприпасы/спецсредства/наркотики, рыболовные территории с владельцем, ориентировка, NG на охраняемом объекте, ТС без госучёта (ПК 51)', num: '51' },
          { t: 'Жилище: осмотр с согласия/по акту, обыск — по судебному решению или ордеру; неотложные случаи — по ПК 52', num: '52' },
          { t: 'Ордер Search Access выдаёт судья, Генеральный прокурор или его заместитель (ПК 52 ч. 2)', num: '52' },
          { t: 'Вскрытие помещений при отказе; прокурор вправе запретить покидать место и общаться (ПК 52 ч. 3–4)', num: '52' },
          { t: 'Изъятие предметов и документов; видеофиксация процессуальных действий (ПК 53, 55)', num: '53' },
        ],
      },
    },
  },
  'nova-newera': {
    deadlines: [{ sec: 3600, label: 'Срок задержания — до 1 часа (ПК 2.1, 2.6 ч. 1 п. 4)' }],
    note: 'ПК 2.6 ч. 2: срок приостанавливается при допросе и экспертизе, вызове и разбирательстве с адвокатом/ОГП/руководством, обыске имущества и просмотре видео по автоматическому BOLO (просмотр — максимум 10 минут). По ПК 2.3 ч. 2 ордер/BOLO — отдельная процедура, право на адвоката здесь не реализуется, телефонный звонок сохраняется.',
    rightsLabel: 'Права задерживаемого — ПК 2.7',
    rightsTarget: { code: 'ПК', num: '2.7' },
    mirandaTarget: { code: 'ПК', num: '2.7' },
    mirandaMeta: 'ПК 2.7 ч. 1 — правило Миранды',
    mirandaBtn: 'Правило Миранды',
    mirandaBtnTitle: 'Карточка правила Миранды (ПК 2.7)',
    timerMeta: 'ПК 2.1–2.7: задержание до 60 мин; адвокат 3 + 10 мин; звонок 3 мин; ОГП/руководство 10 + 10 мин',
    jointCall: true,
    subs: {
      lawyer: { title: 'Государственный адвокат', art: 'ПК 2.4 ч. 2 п. 1', callSec: 180, arriveSec: 600, fromRequest: false, callName: 'ответа адвоката', arriveName: 'прибытия адвоката' },
      privateLawyer: { title: 'Частный адвокат', art: 'ПК 2.4 ч. 2 п. 2.1', callSec: 600, single: true, callName: 'прибытия после окончания звонка', startLabel: 'Позвонить адвокату', doneLabel: 'Прибыл' },
      prosecutor: { title: 'Прокурор / ОГП', art: 'ПК 2.4 ч. 3', callSec: 600, arriveSec: 600, fromRequest: false, callName: 'ответа ОГП', arriveName: 'прибытия ОГП' },
      boss: { title: 'Руководство', art: 'ПК 2.4 ч. 3', callSec: 600, arriveSec: 600, fromRequest: false, callName: 'ответа руководства', arriveName: 'прибытия руководства' },
      phone: { title: 'Телефонный звонок', art: 'ПК 2.7 ч. 2 п. 1', callSec: 180, single: true, callName: 'окончания звонка', startLabel: 'Начать звонок', doneLabel: 'Завершить' },
      consult: { title: 'Беседа с адвокатом', art: 'ПК 2.7 ч. 2 п. 5', callSec: 600, single: true, callName: 'окончания беседы', startLabel: 'Начать беседу', doneLabel: 'Завершить' },
      boloVideo: { title: 'Видео BOLO', art: 'ПК 2.6 ч. 2 п. 5', callSec: 600, single: true, callName: 'окончания просмотра', startLabel: 'Начать просмотр', doneLabel: 'Завершить' },
    },
    checks: {
      detain: {
        title: 'Законное задержание',
        meta: 'ПК, глава II · обычное задержание и отдельная процедура ордер/BOLO',
        steps: [
          { t: 'Определить основание: застигнут при нарушении, ордер/судебный акт, требование уполномоченного лица, действующий BOLO/федеральный розыск или фото-/видеофиксация.', num: '2.2' },
          { t: 'Обычное задержание (ч. 1): наручники, удостоверяющий идентификационный знак, первичный обыск на усмотрение. Разъяснить основание и зачитать Миранду.', num: '2.3' },
          { t: 'Ордер/BOLO (ч. 2): разъяснить документ или BOLO и право на звонок, обеспечить доставление, идентифицировать, проверить госслужбу; адвокат по этой процедуре не вызывается. Госслужащий — вызвать руководство для расторжения трудовых отношений.', num: '2.3' },
          { t: 'По требованию при BOLO посмотреть видео задержанного; по автоматическому розыску просмотр обязателен при заявлении об оправдывающей записи. Подтверждена невиновность — освободить; пауза просмотра не более 10 минут.', num: '2.8', subs: ['boloVideo'] },
          { t: 'Обычное задержание: проверить личность, Global State и принадлежность к госорганам, доставить к месту следствия при необходимости.', num: '2.3' },
          { t: 'Обычная процедура: разъяснить права и Миранду; при молчании/непонимании повторить один раз с предупреждением. Телефонный звонок — до 3 минут, конфиденциальная беседа до 10 минут.', num: '2.7', miranda: true, subs: ['phone','consult'] },
          { t: 'Государственный адвокат по запросу через департамент: 3 минуты на ответ и 10 после принятия вызова на прибытие. Нет ответа/свободных адвокатов или не прибыл вовремя — продолжить.', num: '2.4', subs: ['lawyer'] },
          { t: 'Если частный адвокат вызван телефоном и принял вызов, 10 минут от окончания разговора на прибытие; уведомить сотрудника. Этот период исключается из процессуального часа.', num: '2.4', subs: ['privateLawyer'] },
          { t: 'При обычном задержании госслужащего вызвать ОГП и руководство: 10 минут на ответ и до 10 после ответа на прибытие. Неявка/невозможность приезда ОГП — освобождение и обращение в ОГП. Если не прибыло руководство, прокурор уведомляет его.', num: '2.4', subs: ['prosecutor','boss'] },
          { t: 'Предоставить доказательства и запись прибывшим субъектам, реализовать беседу по запросу, провести необходимые действия. Обычное решение принимает инициатор; по госслужащему — ОГП. При невиновности освободить.', num: '2.4' },
          { t: 'Вести непрерывную видеозапись; по требованию адвоката, ОГП или руководства предоставить запись за 10 минут.', num: '2.8' },
          { t: 'До 60 минут с предусмотренными паузами; освобождение при неподтверждённом подозрении, отсутствии оснований/ареста, истечении срока без избранной меры, пропуске срока ОГП или сделке со следствием.', num: '2.6', timer: true },
          { t: 'Арест при наличии основания и меры: вторичный обыск и изъятие нелегального, объяснить причину, внести в розыск и поместить в учреждение; под прикрытием передать коллегам при исполнении.', num: '3.2' },
        ],
      },
      search: {
        title: 'Законный обыск',
        meta: 'ПК, глава IV (4.1–4.3), глава V',
        steps: [
          { t: 'Личный обыск подозреваемого во время задержания или ареста. При первичном обыске можно изъять запрещённые предметы; документально законное имущество изымается только процессуально.', num: '4.1' },
          { t: 'Досмотр на КПП NG, в Мэрии/у охраняемого лица USSS, при ЧП/военном положении и обыск в госучреждении — только по специальным основаниям; учитывать предусмотренные исключения.', num: '4.1' },
          { t: 'Управляемое ТС без ордера: непосредственное преследование, запрещённые предметы у подозреваемого, ориентировка, полномочия NG на объекте/в радиусе 1 км от форта, отсутствие госучёта или введение особого положения.', num: '4.2' },
          { t: 'Осмотр жилища — по согласию проживающего или судебному акту; обыск жилища/частной собственности — по судебному акту или ордеру.', num: '4.3' },
          { t: 'Неотложный обыск жилища без ордера/акта — решение сотрудника, уведомить Генпрокурора не позднее часа от начала. Ордер на нежилое имущество — суд, Генпрокурор или заместитель.', num: '4.3' },
          { t: 'Непрерывная видеофиксация уполномоченным сотрудником и напарником с предусмотренными законом исключениями.', num: '5.1' },
        ],
      },
    },
  },
  rmrp: {
    noPause: true,
    jointCall: true,
    deadlines: [
      { sec: 900, label: 'Только предварительное задержание: передача до 15 минут (ПК РФ 6.3)' },
      { sec: 3600, label: 'Задержание — не более 60 минут (ПК РФ 6.1)' },
    ],
    note:
      'Задержание — не более 60 минут с момента фактического задержания (ПК РФ 6.1), предварительное задержание — не более 15 минут (ПК РФ 6.3). Права задержанного реализуются последовательно: один телефонный звонок до 2 минут, конфиденциальная беседа с адвокатом до 5 минут (ПК РФ 8.1, 9.3–9.5). При заявленном вызове адвоката ожидание прибытия — 5 минут (9.6), отдельного срока на ответ нет. СК/прокуратура/руководство — 5 минут на ответ и 10 после ответа на прибытие (10.3). Для состава по 13.3 вызов ФСБ — 5 + 5 минут (13.4).',
    rightsLabel: 'Права задержанного — ПК РФ 8',
    rightsTarget: { code: 'ПК', num: '8' },
    mirandaTarget: { code: 'ПК', num: '8' },
    mirandaMeta: 'ПК РФ, статья 8 — права задержанного',
    mirandaBtn: 'Права задержанного',
    mirandaBtnTitle: 'Карточка прав задержанного (ПК РФ 8)',
    timerMeta: 'Процессуальные сроки ПК РФ: задержание — до 60 мин, предварительное — до 15 мин, адвокат — прибытие 5 мин, СК/прокуратура/руководство — 5 + 10 мин, ФСБ — 5 + 5 мин',
    subs: {
      lawyer: { title: 'Адвокат', art: 'ПК РФ 9.6', callSec: 300, single: true, callName: 'прибытия адвоката', startLabel: 'Заявил о вызове', doneLabel: 'Прибыл' },
      investigator: { title: 'Следственный комитет', art: 'ПК РФ 10.3', callSec: 300, arriveSec: 600, fromRequest: false, callName: 'ответа СК', arriveName: 'прибытия СК' },
      prosecutor: { title: 'Прокурор', art: 'ПК РФ 10.3', callSec: 300, arriveSec: 600, fromRequest: false, callName: 'ответа прокурора', arriveName: 'прибытия прокурора' },
      boss: { title: 'Руководство', art: 'ПК РФ 10.3', callSec: 300, arriveSec: 600, fromRequest: false, callName: 'ответа руководства', arriveName: 'прибытия руководства' },
      fsb: { title: 'ФСБ (передача дела)', art: 'ПК РФ 13.4', callSec: 300, arriveSec: 300, fromRequest: false, callName: 'ответа ФСБ', arriveName: 'прибытия ФСБ' },
      phone: { title: 'Телефонный звонок', art: 'ПК РФ 8.1, 9.3', callSec: 120, single: true, callName: 'окончания звонка', startLabel: 'Ослаблены наручники', doneLabel: 'Завершить' },
      consult: { title: 'Беседа с адвокатом', art: 'ПК РФ 8.1, 9.4', callSec: 300, single: true, callName: 'окончания беседы', startLabel: 'Сотрудник вышел', doneLabel: 'Завершить' },
    },
    checks: {
      detain: {
        title: 'Законное задержание',
        meta: 'ПК РФ, глава II · отмечайте шаги по ходу дела',
        steps: [
          { t: 'Есть основание: застигнут при правонарушении/сразу после (если санкция — админарест или лишение свободы), 3+ потерпевших/очевидцев, следы на лице/одежде/жилище, производство допроса приводом или с задержанием по ст. 39 УПК РФ (ПК РФ 7.1)', num: '7' },
          { t: 'Применить спецсредства (при необходимости ЭШУ), наручники или дубинку; представиться (удостоверение, должность, звание, фамилия; засекреченные — жетон, номер, позывной); огласить перечень инкриминируемых статей (ПК РФ 10.1)', num: '10' },
          { t: 'Провести личный обыск для выявления нелегальных предметов; при обнаружении инкриминировать соответствующую статью (ПК РФ 10.1)', num: '10' },
          { t: 'Огласить (по требованию) права задержанного — карточка прав (ПК РФ 8.1, 8.4)', num: '8', miranda: true },
          { t: 'Права реализуются последовательно: один телефонный звонок любому лицу до 2 минут (наручники ослабить/пристегнуть к сотруднику), конфиденциальная беседа с адвокатом до 5 минут (ПК РФ 8.1, 9.1–9.5)', num: '9', subs: ['phone','consult'] },
          { t: 'Задержанный сам вызывает адвоката; при заявлении о вызове ожидание прибытия — 5 минут, процессуальные действия приостанавливаются. Право считается реализованным при неявке в установленный срок (ПК РФ 9.6)', num: '9', subs: ['lawyer'] },
          { t: 'Задержание сотрудника госорганизации: вызвать сотрудника СК России/прокуратуры и руководство — ожидание ответа 5 минут, приезда 10 после ответа; при неявке/неответе продолжить процесс по ПК с передачей дела СК, при невиновности отпустить (ПК РФ 10.3, 12)', num: '10', subs: ['investigator','prosecutor','boss'] },
          { t: 'Если инкриминируются УК 53, 55, 72–75, 78 — передать ФСБ. Вызов 5 минут на ответ и 5 на приезд; при неответе/неявке продолжить процесс с последующей передачей уголовного (личного) дела ФСБ.', num: '13', subs: ['fsb'] },
          { t: 'Для адвоката/госслужащего применять специальный порядок ПК 12; решение СК или, в его отсутствие, прокуратуры; при наличии штрафа он имеет приоритет в случаях 12.7, увольнение только при предусмотренных условиях.', num: '12' },
          { t: 'Задержание — не более 60 минут; только предварительное задержание — не более 15 минут до передачи (таймер — кнопка «Таймер»)', num: '6', timer: true },
          { t: 'Освободить при недостаточности доказательств, отсутствии предусмотренного лишения свободы или истечении срока задержания (ПК РФ 14)', num: '14' },
        ],
      },
      search: {
        title: 'Законный обыск',
        meta: 'ПК РФ, главы III–IV и УПК РФ · личный обыск, жилище, ТС',
        steps: [
          { t: 'Личный обыск — при задержании, аресте, ЧП/военном положении или в условиях КТО (ПК РФ 19)', num: '19' },
          { t: 'Обыск жилища и ТС — при законных основаниях и в установленном порядке; копия протокола вручается лицу (ПК РФ 20)', num: '20' },
          { t: 'Основания и порядок обыска, выемки — по УПК РФ; постановление следователя/дознавателя (УПК РФ 38)', num: '38', code: 'УПК' },
          { t: 'Законное требование сотрудника правоохранительного органа обязательно для исполнения (ПК РФ 21)', num: '21' },
          { t: 'Изъятые предметы и документы — по протоколу; передача процессуальных действий — по ПК РФ 22', num: '22' },
        ],
      },
    },
  },
};

let TIMER_DEADLINES = [];
let SUB_DEFS = {};
let CHECKS = {};
let TERM_PROFILE = null;

function applyTimerProfile() {
  const p = TIMER_PROFILES[serverId()] || TIMER_PROFILES['nova-sa'];
  TERM_PROFILE = p;
  TIMER_DEADLINES = p.deadlines;
  SUB_DEFS = p.subs;
  for (const key of Object.keys(SUB_DEFS)) if (!subs[key]) subs[key] = newSub();
  CHECKS = p.checks;
  const tm = $('timerMeta');
  if (tm) tm.textContent = p.timerMeta;
  const mm = $('mirandaMeta');
  if (mm) mm.textContent = p.mirandaMeta;
  const mb = $('timerMiranda');
  if (mb) {
    mb.textContent = p.mirandaBtn;
    mb.title = p.mirandaBtnTitle;
  }
  const mt = $('mirandaTitle');
  if (mt) mt.textContent = p.mirandaBtn;
}

let timerRunning = false;
let timerStartTs = 0;
let timerAccum = 0;
let timerPauseLocked = false;
let timerPauseAt = null;
let timerPauseIntervals = [];
let timerFired = new Set();
let timerTickId = null;
let timerBuilt = false;
let rightsLoaded = false;
let rightsLoading = false;

function timerElapsed() {
  return timerAccum + (timerRunning ? (Date.now() - timerStartTs) / 1000 : 0);
}

function fmtClock(sec) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const p2 = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${p2(m)}:${p2(s)}` : `${p2(m)}:${p2(s)}`;
}

function currentTimerProfile() {
  return TERM_PROFILE || TIMER_PROFILES[serverId()] || TIMER_PROFILES['nova-sa'];
}

function renderTimer() {
  const body = $('timerBody');
  if (!body) return;
  applyTimerProfile();
  const prof = currentTimerProfile();
  const regular = Object.keys(SUB_DEFS).filter(k => !SUB_DEFS[k].special);
  const special = Object.keys(SUB_DEFS).filter(k => SUB_DEFS[k].special);
  body.innerHTML = `
    <div class="timer-clock" id="timerClock" aria-live="off">00:00</div>
    <div class="timer-controls">
      <button class="ghost primary-wide-inline" id="timerToggle" type="button">▶ Старт</button>
      <button class="ghost" id="timerReset" type="button" title="Новый эпизод: сброс основного таймера и вызовов">Сброс</button>
    </div>
    ${serverId() === 'nova-sa' ? '<button class="ghost small" id="timerLockPause" type="button" title="Только если подтверждено исключение ПК 5.14 а/б">ПК 5.14 а/б: возобновить час без пауз</button>' : ''}
    ${horizonMemoHtml()}
    <p class="calc-note">${escHtml(prof.note)}</p>
    <div class="timer-marks" id="timerMarks"></div>
    <div class="calc-protocol-label">Подтаймеры вызовов</div>
    ${prof.jointCall ? '<button class="ghost small" data-sub-group="regular" type="button">Одновременный вызов уполномоченных лиц</button>' : ''}
    <div class="sub-timers">${regular.map((k) => subTimerHtml(k)).join('')}</div>
    ${special.length ? `<details class="calc-note" open><summary><b>Особая процедура неприкосновенности — ПК 5.18</b></summary>
      <p>Только при прямой угрозе жизни. Запустить абсолютные 60 минут с фактического ограничения свободы; доставление и ожидание входят в срок, пауз нет. По прибытии в КПЗ/ФТ — общий вызов: явка 10 мин, публикация статуса до 10 мин от первого уполномоченного прибытия и не позже 20 мин от общего вызова. При неявке, отсутствии решения, отказе или только приостановленном статусе — немедленно освободить. ПК 5.18 имеет приоритет; ссылки на ст. 9/10 закона о взаимодействии в источнике расходятся, см. опубликованную редакцию.</p>
      <button class="ghost small" data-sub-group="immunity" type="button">Общий вызов по ПК 5.18</button>
      <div class="sub-timers">${special.map(k => subTimerHtml(k)).join('')}</div></details>` : ''}
    <div class="calc-protocol-label">${escHtml(prof.rightsLabel)}</div>
    <div class="rights-card markdown" id="timerRights">Загружаю карточку прав…</div>`;
  timerBuilt = true;
  updateTimerUI();
}

function updateTimerUI() {
  const clock = $('timerClock');
  if (!clock) return;
  const el = timerElapsed();
  clock.textContent = fmtClock(el);
  const lastSec = TIMER_DEADLINES.length ? TIMER_DEADLINES[TIMER_DEADLINES.length - 1].sec : 3600;
  clock.classList.toggle('over', el >= lastSec);
  const marks = $('timerMarks');
  if (marks) {
    marks.innerHTML = TIMER_DEADLINES.map((d, i) => {
      const passed = el >= d.sec;
      const remain = d.sec - el;
      const left = passed ? 'прошло' : 'осталось ' + fmtClock(remain);
      return `<div class="timer-mark${passed ? ' passed' : ''}${i === TIMER_DEADLINES.length - 1 && passed ? ' final' : ''}">
        <b>${escHtml(fmtClock(d.sec))}</b><span>${escHtml(d.label)}</span><em>${left}</em></div>`;
    }).join('');
  }
  const tog = $('timerToggle');
  if (tog) {
    const fixed = currentTimerProfile().noPause || timerPauseLocked;
    tog.textContent = timerRunning ? (fixed ? 'Идёт без пауз' : '⏸ Пауза (не в срок)') : el > 0 ? '▶ Продолжить' : '▶ Старт';
    tog.disabled = Boolean(fixed && timerRunning);
  }
  const lock = $('timerLockPause');
  if (lock) { lock.disabled = timerPauseLocked; lock.textContent = timerPauseLocked ? 'ПК 5.14 а/б: пауза запрещена' : 'ПК 5.14 а/б: возобновить час без пауз'; }
}

function timerTick() {
  const el = timerElapsed();
  for (const d of TIMER_DEADLINES) {
    if (el >= d.sec && !timerFired.has(d.sec)) {
      timerFired.add(d.sec);
      toast('Таймер задержания: ' + d.label);
    }
  }
  updateTimerUI();
}

function setTimerRunning(run) {
  if (run && !timerRunning) {
    timerStartTs = Date.now();
    if (timerPauseAt !== null) timerPauseIntervals.push([timerPauseAt, timerStartTs]);
    timerPauseAt = null;
    timerRunning = true;
    if (!timerTickId) timerTickId = setInterval(timerTick, 250);
  } else if (!run && timerRunning) {
    if (timerPauseLocked || currentTimerProfile().noPause) return;
    timerPauseAt = Date.now();
    timerAccum += (timerPauseAt - timerStartTs) / 1000;
    timerRunning = false;
  }
  updateTimerUI();
}

function lockProceduralClock() {
  if (serverId() !== 'nova-sa' || (!timerRunning && timerAccum === 0 && !timerStartTs)) return;
  if (timerPauseLocked) return;
  const now = Date.now();
  const requests = ['prosecutor','boss'].map(k=>subs[k]?.firstReqTs).filter(t => t != null);
  const cutoff = requests.length ? Math.min(...requests) + 600000 : now;
  if (now < cutoff) { toast('Срок ответа по ПК 5.13 ещё не истёк.'); return; }
  // Under confirmed 5.14 а/б, all time since the response deadline counts,
  // even if the operator clicks the button late while the clock is paused.
  const pauses = [...timerPauseIntervals, ...(timerPauseAt === null ? [] : [[timerPauseAt,now]])];
  timerAccum += pauses.reduce((seconds,[start,end])=>seconds+Math.max(0,end-Math.max(start,cutoff))/1000,0);
  timerPauseLocked = true;
  setTimerRunning(true);
  toast('ПК 5.2: с истечения срока ответа по исключению 5.14 а/б час больше не приостанавливается.');
}
function resetTimer() {
  timerRunning = false;
  timerStartTs = 0;
  timerAccum = 0;
  timerPauseLocked = false;
  timerPauseAt = null;
  timerPauseIntervals = [];
  timerFired = new Set();
  if (timerTickId) { clearInterval(timerTickId); timerTickId = null; }
  if (subTickId) { clearInterval(subTickId); subTickId = null; }
  for (const key of Object.keys(subs)) subs[key] = newSub();
  updateTimerUI();
  updateSubTimers();
}

/* ----------------------- подтаймеры вызовов ----------------------- */

function newSub() {
  return { phase: 'idle', t0: 0, bank: 0, reqT0: 0, reqBank: 0, firstReqTs: null, firedCall: false, firedArrive: false, lateCall: false, lateFinish: false, endedAt: null, confirmed: false, outcome: '' };
}

const subs = {};
let subTickId = null;
let currentCheckKind = 'detain';

function subActive(s) {
  return s.phase === 'call' || s.phase === 'arrive';
}

function subPhaseSec(s) {
  return s.bank + (subActive(s) ? (Date.now() - s.t0) / 1000 : 0);
}

function subReqSec(s) {
  return s.reqBank + (subActive(s) ? (Date.now() - s.reqT0) / 1000 : 0);
}

function subUsedSec(key) {
  const s = subs[key];
  const d = SUB_DEFS[key];
  if (s.phase === 'arrive') {
    if (d.fromRequest) return subReqSec(s);
    if (Number.isFinite(d.maxFromRequest) && Number.isFinite(d.arriveSec)) {
      return Math.max(subPhaseSec(s), subReqSec(s) - (d.maxFromRequest - d.arriveSec));
    }
  }
  return subPhaseSec(s);
}

function subTaskLabels(key) {
  return {
    phone:{active:'Идёт звонок',done:'Звонок завершён',start:'Звонок начат'},
    consult:{active:'Идёт беседа',done:'Беседа завершена',start:'Беседа начата'},
    boloVideo:{active:'Просмотр видео',done:'Просмотр завершён',start:'Просмотр начат'},
    immunityTotal:{active:'Абсолютный срок удержания',done:'Удержание завершено',start:'Срок удержания начат'},
    privateLawyer:{active:'Ожидание прибытия адвоката',done:'Адвокат прибыл',start:'Начато ожидание частного адвоката'},
  }[key]||{};
}
function subTimerDisplay(key,d,s) {
  const messages=subTaskLabels(key);
  const limit=fmtClock(d.callSec);
  const countdown=remain=>remain<0?'+'+fmtClock(-remain):fmtClock(remain);
  if(s.phase==='idle'){
    if(key==='privateLawyer'&&s.confirmed&&subs.phone?.phase==='call')
      return {clock:'',phase:'Адвокат принял вызов',hint:'10 минут на прибытие начнутся после окончания звонка.',over:false};
    const hint=d.single?(key==='privateLawyer'?'Прибытие после звонка · '+limit:key==='lawyer'||key==='immuneProsecutor'||key==='immuneBoss'?'Прибытие · '+limit:'Лимит · '+limit)
      :Number.isFinite(d.arriveSec)?'Ответ '+limit+' · прибытие '+fmtClock(d.arriveSec):'Ответ '+limit+' · прибытие без отдельного лимита';
    return {clock:'',phase:'',hint,over:false};
  }
  if(s.phase==='done'){
    if(s.outcome==='noResponse'||s.outcome==='noArrival'||s.outcome==='unavailable') {
      const status=s.outcome==='noResponse'?'Ответ не поступил':s.outcome==='noArrival'?'Не прибыл':'Недоступен';
      let hint='Проверьте порядок дальнейших действий по '+d.art+'.';
      if(serverId()==='nova-newera'){
        if(key==='lawyer'||key==='privateLawyer')hint='Право на адвоката реализовано; процедура продолжается (ПК 2.4 ч. 2).';
        else if(key==='prosecutor')hint='Госслужащего освободить, направить обращение в ОГП (ПК 2.4 ч. 3).';
        else if(key==='boss')hint='Прокурор уведомляет руководство (ПК 2.4 ч. 3).';
      }
      return {clock:fmtClock(subReqSec(s)),phase:status,hint,over:true};
    }
    const over=s.lateCall||s.lateFinish;
    return {clock:fmtClock(subReqSec(s)),phase:messages.done||(d.doneLabel==='Завершить'?'Завершено':d.doneLabel||'Прибыл(а)'),hint:over?'Срок пропущен — проверить правовые последствия.':'Фактическое время',over};
  }
  if(s.phase==='call'){
    const used=subPhaseSec(s),remain=d.callSec-used;
    return {clock:countdown(remain),phase:messages.active||'Ожидание '+d.callName,hint:remain<0?'Лимит '+limit+' превышен ('+d.art+')':'Лимит '+limit,over:remain<=0};
  }
  const used=subUsedSec(key),bounded=Number.isFinite(d.arriveSec),remain=bounded?d.arriveSec-used:null;
  const hint=!bounded?'Отдельный срок прибытия в '+d.art+' не указан.':remain<0?'Срок '+d.arriveName+' превышен ('+d.art+')':'Лимит '+fmtClock(d.arriveSec)+(d.fromRequest?' с момента запроса':'');
  return {clock:bounded?countdown(remain):fmtClock(used),phase:'Ожидание '+d.arriveName,hint:(s.lateCall?'Ответ/явка просрочены. ':'')+hint,over:Boolean(s.lateCall||(bounded&&remain<=0))};
}

function subTimerHtml(key) {
  const d = SUB_DEFS[key];
  if (!d) return '';
  return `<div class="sub-timer" data-sub="${key}">
    <div class="sub-head"><b>${escHtml(d.title)}</b><span class="sub-art">${escHtml(d.art)}</span><span class="sub-clock" hidden></span></div>
    <div class="sub-phase" hidden></div>
    <div class="sub-actions">
      <button class="ghost small" data-sub-act="start" data-sub="${key}" type="button" title="Запустить: ${escHtml(d.title)}"> ${escHtml(d.startLabel || 'Вызвать')}</button>
      <button class="ghost small" data-sub-act="accept" data-sub="${key}" type="button" title="Зафиксировать ответ / явку" hidden>${escHtml(d.acceptLabel || 'Принял вызов')}</button>
      <button class="ghost small" data-sub-act="arrive" data-sub="${key}" type="button" title="Зафиксировать результат" hidden>${escHtml(d.doneLabel || 'Прибыл')}</button>
      <button class="ghost small" data-sub-act="unavailable" data-sub="${key}" type="button" hidden>Нет ответа</button>
      <button class="ghost small" data-sub-act="reset" data-sub="${key}" type="button" title="Только новый независимый эпизод; повторный вызов не продлевает срок" hidden>Сброс</button>
    </div>
    <div class="sub-hint"></div>
  </div>`;
}

function updateSubTimers() {
  document.querySelectorAll('[data-sub].sub-timer').forEach((w) => {
    const key = w.dataset.sub;
    const d = SUB_DEFS[key];
    const s = subs[key];
    if (!d || !s) return;
    const clock = w.querySelector('.sub-clock');
    const phaseEl = w.querySelector('.sub-phase');
    const hint = w.querySelector('.sub-hint');
    const display=subTimerDisplay(key,d,s);
    clock.textContent=display.clock;clock.hidden=!display.clock;
    phaseEl.textContent=display.phase;phaseEl.hidden=!display.phase;
    hint.textContent=display.hint;hint.hidden=!display.hint;
    w.classList.toggle('over', display.over);
    const btn = (act) => w.querySelector(`[data-sub-act="${act}"]`);
    const bStart = btn('start');
    const bAccept = btn('accept');
    const bArrive = btn('arrive');
    const bReset = btn('reset');
    const bNo = btn('unavailable');
    if (bStart) {
      bStart.hidden = s.phase !== 'idle';
      bStart.textContent = d.startLabel || 'Вызвать';
      if(key==='privateLawyer'&&s.phase==='idle'){
        const phone=subs.phone;
        bStart.hidden=Boolean(s.confirmed&&phone?.phase==='call');
        if(phone?.phase==='call')bStart.textContent='Адвокат принял вызов';
        if(phone?.phase==='done')bStart.textContent='Подтвердить принятый вызов';
      }
    }
    if (bAccept) bAccept.hidden = s.phase !== 'call' || d.single === true;
    if (bArrive) {
      bArrive.hidden = s.phase !== 'arrive' && !(s.phase === 'call' && (d.single || d.allowDirectArrival));
      bArrive.textContent=d.doneLabel||'Прибыл';
      if(key==='privateLawyer'&&s.phase==='idle'&&s.confirmed&&subs.phone?.phase==='call'){
        bArrive.hidden=false;bArrive.textContent='Завершить звонок';
      }
    }
    if(bNo){
      const waiting=!['phone','consult','boloVideo','immunityTotal'].includes(key);
      const elapsed=s.phase==='call'?subPhaseSec(s):s.phase==='arrive'?subUsedSec(key):0;
      const timedOut=s.phase==='call'?elapsed>=d.callSec:s.phase==='arrive'&&Number.isFinite(d.arriveSec)&&elapsed>=d.arriveSec;
      const canUnavailable=serverId()==='nova-newera'&&['lawyer','prosecutor','boss'].includes(key)&&subActive(s);
      bNo.hidden=!(waiting&&subActive(s)&&(timedOut||canUnavailable));
      bNo.textContent=timedOut?(s.phase==='arrive'||d.single?'Не прибыл':'Нет ответа'):(key==='lawyer'?'Нет свободных':'Не приедет');
    }
    if (bReset) bReset.hidden = s.phase === 'idle' || (serverId()==='nova-newera'&&key==='phone');
  });
}

function subTick() {
  let anyActive = false;
  for (const key of Object.keys(SUB_DEFS)) {
    const s = subs[key];
    const d = SUB_DEFS[key];
    if (!s || !subActive(s)) continue;
    anyActive = true;
    if (s.phase === 'call' && !s.firedCall && subPhaseSec(s) >= d.callSec) {
      s.firedCall = true;
      toast(`Подтаймер «${d.title}»: истёк срок ${d.callName} — ${fmtClock(d.callSec)} (${d.art})`);
    }
    if (s.phase === 'arrive' && Number.isFinite(d.arriveSec) && !s.firedArrive && subUsedSec(key) >= d.arriveSec) {
      s.firedArrive = true;
      toast(`Подтаймер «${d.title}»: нет ${d.arriveName} за ${fmtClock(d.arriveSec)} (${d.art})`);
    }
  }
  updateSubTimers();
  if (!anyActive && subTickId) {
    clearInterval(subTickId);
    subTickId = null;
  }
}

function ensureSubTicker() {
  if (!subTickId) subTickId = setInterval(subTick, 250);
}

function subAction(key, act, actionTime = Date.now()) {
  const s = subs[key];
  const d = SUB_DEFS[key];
  if (!s || !d) return;
  const now = actionTime;
  // Private counsel uses the single actual telephone call. No arrival timer
  // before the player confirms counsel accepted, and countdown starts at call end.
  if(serverId()==='nova-newera'&&key==='privateLawyer'&&s.phase==='idle'){
    const phone=subs.phone;
    if(act==='start'){
      if(phone?.phase==='idle'){subAction('phone','start',now);return;}
      if(phone?.phase==='call'){s.confirmed=true;toast('Частный адвокат принял вызов. Завершите телефонный звонок.');updateSubTimers();return;}
      if(phone?.phase==='done'&&phone.endedAt!=null){
        const ns=newSub();ns.phase='call';ns.t0=phone.endedAt;ns.reqT0=phone.endedAt;ns.firstReqTs=phone.endedAt;ns.confirmed=true;
        subs[key]=ns;ensureSubTicker();toast('Частный адвокат: 10 минут с момента окончания звонка.');subTick();return;
      }
      return;
    }
    if(act==='arrive'&&s.confirmed&&phone?.phase==='call'){subAction('phone','arrive',now);return;}
  }
  if (act === 'start' && s.phase === 'idle') {
    subs[key] = newSub();
    const ns = subs[key];
    ns.phase = 'call';
    ns.t0 = now;
    ns.reqT0 = now;
    ns.firstReqTs = now;
    ensureSubTicker();
    toast(`${subTaskLabels(key).start || `Вызов: ${d.title.toLowerCase()}`} (${d.art})`);
  } else if (act === 'accept' && s.phase === 'call' && !d.single) {
    s.lateCall = subPhaseSec(s) > d.callSec;
    s.reqBank = subReqSec(s);
    s.reqT0 = now;
    s.bank = 0;
    s.t0 = now;
    s.phase = 'arrive';
    ensureSubTicker();
    toast(s.lateCall ? `${d.title}: срок ответа/явки пропущен; проверьте последствия по ${d.art}` : `${d.title}: ответ/явка зафиксированы`);
  } else if (act === 'arrive' && (s.phase === 'arrive' || (s.phase === 'call' && (d.single || d.allowDirectArrival)))) {
    s.lateFinish = s.phase === 'call' ? subPhaseSec(s) > d.callSec : Number.isFinite(d.arriveSec) && subUsedSec(key) > d.arriveSec;
    s.bank = subPhaseSec(s);
    s.reqBank = subReqSec(s);
    s.phase = 'done';s.endedAt=now;
    toast(`${subTaskLabels(key).done || `${d.title}: ${d.doneLabel==='Завершить'?'Завершено':d.doneLabel || 'прибыл(а)'}`} · ${fmtClock(s.reqBank)} (${d.art})`);
    if(serverId()==='nova-newera'&&key==='phone'&&subs.privateLawyer?.confirmed&&subs.privateLawyer.phase==='idle')
      subAction('privateLawyer','start',now);
  } else if(act==='unavailable'&&subActive(s)&&!['phone','consult','boloVideo','immunityTotal'].includes(key)){
    const elapsed=s.phase==='call'?subPhaseSec(s):subUsedSec(key);
    const timedOut=s.phase==='call'?elapsed>=d.callSec:Number.isFinite(d.arriveSec)&&elapsed>=d.arriveSec;
    const allowedEarly=serverId()==='nova-newera'&&['lawyer','prosecutor','boss'].includes(key);
    if(!timedOut&&!allowedEarly)return;
    s.outcome=timedOut?(s.phase==='arrive'||d.single?'noArrival':'noResponse'):'unavailable';
    s.bank=subPhaseSec(s);s.reqBank=subReqSec(s);s.phase='done';s.endedAt=now;
    toast(subTimerDisplay(key,d,s).hint);
  } else if (act === 'reset') {
    if(serverId()==='nova-newera'&&key==='phone'&&s.phase!=='idle')return;
    subs[key] = newSub();
  }
  updateSubTimers();
  if (act === 'arrive' || act === 'reset' || act==='unavailable') subTick();
}

function subGroupKeys(kind) {
  return (kind === 'immunity' ? ['immuneProsecutor','immuneBoss','immunityStatus'] : ['investigator','prosecutor','boss']).filter(k => SUB_DEFS[k]);
}
function startSubGroup(kind) {
  const keys = subGroupKeys(kind);
  if (!keys.length || keys.some(k => subs[k]?.phase !== 'idle')) {
    toast('Первый вызов уже зафиксирован; повторный запрос не продлевает сроки.');
    return false;
  }
  const now = Date.now();
  keys.forEach(k => subAction(k, 'start', now));
  return true;
}
function onSubClick(e) {
  const group = e.target.closest('[data-sub-group]');
  if (group) { startSubGroup(group.dataset.subGroup); return true; }
  const b = e.target.closest('[data-sub-act]');
  if (!b) return false;
  subAction(b.dataset.sub, b.dataset.subAct);
  return true;
}

async function ensureRightsLoaded() {
  if (rightsLoaded || rightsLoading) return;
  rightsLoading = true;
  const prof = currentTimerProfile();
  const generic =
    '<p>Права задержанного разъясняются сотрудником; текст статьи откроется по ссылке в карточке статьи или в кодексе.</p>';
  const loadTarget = async (target, fallback) => {
    try {
      if (!target) return fallback;
      const doc = DOCS.find((d) => d.code === target.code);
      if (!doc) return fallback;
      const data = await api.getArticle(doc.id, target.num);
      return data && data.html ? data.html : fallback;
    } catch {
      return fallback;
    }
  };
  try {
    const r = prof.rightsTarget || { code: 'ПК', num: '5.5' };
    const m = prof.mirandaTarget || r;
    const same = r.code === m.code && String(r.num) === String(m.num);
    const rightsHtml = await loadTarget(r, generic);
    const mirandaHtml = same ? rightsHtml : await loadTarget(m, rightsHtml);
    const t = $('timerRights');
    if (t) t.innerHTML = rightsHtml;
    const mb = $('mirandaBody');
    if (mb) mb.innerHTML = mirandaHtml;
    rightsLoaded = true;
  } catch {
    const t = $('timerRights');
    if (t) t.innerHTML = generic;
    const mb = $('mirandaBody');
    if (mb) mb.innerHTML = generic;
    rightsLoaded = true;
  } finally {
    rightsLoading = false;
  }
}

function openTimer() {
  showPanel('timer');
  if (!timerBuilt) renderTimer();
  else updateTimerUI();
  updateSubTimers();
  ensureRightsLoaded();
  qInput.focus();
}

function openMiranda() {
  showPanel('miranda');
  ensureRightsLoaded();
  const mb = $('mirandaBody');
  if (mb && !mb.innerHTML) mb.textContent = 'Загружаю карточку прав…';
  qInput.focus();
}

/* -------------------------------- чек-листы -------------------------------- */

function openCheck(kind) {
  const c = CHECKS[kind];
  if (!c) return;
  currentCheckKind = kind;
  $('checkTitle').textContent = c.title;
  $('checkMeta').textContent = c.meta;
  const body = $('checkBody');
  body.innerHTML = `
    <div class="check-progress" id="checkProgress">${c.title}: готово 0 из ${c.steps.length}</div>
    ${c.steps
      .map(
        (s, i) => `<div class="check-step">
          <label class="check"><input type="checkbox" data-step="${i}"><span></span></label>
          <div class="check-step-text">${escHtml(s.t)}</div>
          <button class="ghost small check-link" data-check-num="${escHtml(s.num)}" data-check-code="${escHtml(s.code || 'ПК')}" data-check-miranda="${s.miranda ? '1' : ''}" type="button" title="Открыть ст. ${escHtml(s.num)} ${escHtml(s.code || 'ПК')}">ст. ${escHtml(s.num)} ↗</button>
          ${s.timer ? '<button class="ghost small" data-open-timer type="button">Таймер</button>' : ''}
          ${currentTimerProfile().jointCall && s.subs?.includes('prosecutor') && s.subs?.includes('boss') ? '<button class="ghost small" data-sub-group="regular" type="button">Одновременный вызов</button>' : ''}
          ${s.subs && s.subs.length ? `<div class="check-subs">${s.subs.map((k) => subTimerHtml(k)).join('')}</div>` : ''}
        </div>`
      )
      .join('')}`;
  showPanel('check');
  updateSubTimers();
  qInput.focus();
}

function resetCheck() {
  const c = CHECKS[currentCheckKind] || CHECKS.detain;
  const body = $('checkBody');
  if (body) body.querySelectorAll('input[data-step]').forEach((b) => { b.checked = false; });
  updateCheckProgress(c);
  updateSubTimers();
  toast('Чек-лист сброшен; время уже начатых вызовов сохранено.');
}

function updateCheckProgress(c) {
  const el = $('checkProgress');
  const body = $('checkBody');
  if (!el || !body) return;
  const boxes = body.querySelectorAll('input[data-step]');
  const done = Array.from(boxes).filter((b) => b.checked).length;
  el.textContent = `${c.title}: готово ${done} из ${boxes.length}`;
}

/* ------------------------------ selection -------------------------------- */

function items() {
  return Array.from(listEl.querySelectorAll('.card, .doc-row, .hist-card'));
}

function selectRow(i) {
  const rows = browseRows();
  if (!rows.length) return;
  const idx = Math.max(0, Math.min(rows.length - 1, i));
  const el = rows[idx];
  listEl.querySelectorAll('.active').forEach((x) => x.classList.remove('active'));
  if (el) {
    active = idx;
    el.classList.add('active');
    el.scrollIntoView({ block: 'nearest' });
  }
}

/* Подсветка в списке документов должна совпадать с открытым документом
   (поиск/карточки не трогаем: там нет .doc-row). */
function syncBrowseRow(docId) {
  if (!docId) return;
  const rows = browseRows();
  const idx = rows.findIndex((r) => r.dataset.id === String(docId));
  if (idx >= 0) selectRow(idx);
}

function setActive(i) {
  const els = items();
  if (!els.length) return;
  active = Math.max(0, Math.min(els.length - 1, i));
  els.forEach((el, idx) => el.classList.toggle('active', idx === active));
  els[active].scrollIntoView({ block: 'nearest' });
}

function moveActive(delta) {
  if (panelOpen()) return;
  if (!historyView.hidden) {
    histScroll.scrollBy({ top: delta * 90, behavior: 'auto' });
    return;
  }
  if (!docView.hidden) {
    docScroll.scrollBy({ top: delta * 80, behavior: 'auto' });
    return;
  }
  const els = items();
  if (!els.length) return;
  setActive(active + delta);
}

function openActive() {
  if (mode === 'history') {
    if (!historyView.hidden) return;
    const day = histDays()[active];
    if (day) openDay(day, active);
    return;
  }
  if (!docView.hidden) return;
  if (panelOpen()) return;
  if (query.trim()) {
    const r = results[active];
    if (!r) return;
    openResult(r);
  } else {
    const rows = browseRows();
    const el = rows[active];
    if (!el) return;
    openDoc(el.dataset.id, null);
  }
}

/* ---------------------------------- doc ---------------------------------- */

const TOOL_PANELS = ['calcView', 'timerView', 'checkView', 'mirandaView'];

function hidePanels() {
  for (const id of TOOL_PANELS) {
    const el = $(id);
    if (el) el.hidden = true;
  }
}

function panelOpen() {
  return TOOL_PANELS.some((id) => {
    const el = $(id);
    return el && !el.hidden;
  });
}

function showPanel(name) {
  hidePanels();
  welcome.hidden = true;
  docView.hidden = true;
  historyView.hidden = true;
  wikiView.hidden = true;
  const el = $(name + 'View');
  if (el) el.hidden = false;
  if (typeof resetDocFind === 'function') resetDocFind();
}

function showWelcome() {
  hidePanels();
  welcome.hidden = false;
  docView.hidden = true;
  historyView.hidden = true;
  wikiView.hidden = true;
  inLawBtn.hidden = true;
  currentDoc = null;
  if (typeof resetDocFind === 'function') resetDocFind();
}

function decorateNotes(root) {
  root.querySelectorAll('p').forEach((p) => {
    const text = (p.textContent || '').trim();
    if (!/^(Примечание|Примечания|Комментарий|Комментарии|Пояснение|Уточнение|Уточнения)(?=\s|:|—|–|-|$)/i.test(text)) return;
    if (p.closest('.art-note')) return;
    const wrap = document.createElement('div');
    wrap.className = 'art-note';
    p.parentNode.insertBefore(wrap, p);
    wrap.appendChild(p);
    /* «Пояснение:» без текста + следующий абзац/список — это один блок примечания. */
    const labelOnly = text.replace(/^(Примечание|Примечания|Комментарий|Комментарии|Пояснение|Уточнение|Уточнения)\s*[:—–-]?\s*$/i, '') === '';
    if (labelOnly) {
      const next = wrap.nextElementSibling;
      if (next && ['P', 'UL', 'OL', 'BLOCKQUOTE'].includes(next.tagName)) wrap.appendChild(next);
    }
  });
}

function docMetaCard(docLike, article) {
  if (!docLike) return '';
  const badge = docBadge(docLike);
  const typeLabel = docLike.codeLabel || badge.label || kindOf(docLike.title || '');
  const revised = docLike.revisedAt || docLike.date || '';
  const published = docLike.publishedAt || docLike.date || '';
  const changed = Boolean(docLike.changed || (revised && published && revised !== published));
  const articlesCount = docLike.articlesCount != null ? docLike.articlesCount : docLike.articles ? docLike.articles.length : null;
  const item = (label, value, cls = '') =>
    value ? `<div class="meta-item"><span class="meta-label">${escHtml(label)}</span><span class="meta-value ${cls}">${value}</span></div>` : '';
  return `<div class="meta-card">
    ${item('Тип документа', `<span class="code-badge code-${escHtml(badge.cls)}" title="${escHtml(typeLabel)}">${escHtml(badge.text)}</span> ${escHtml(typeLabel)}`)}
    ${item(article ? 'Статья' : 'Статей', escHtml(article ? article.num : articlesCount != null ? String(articlesCount) : '—'))}
    ${item('Статус', escHtml(`${docLike.statusLabel || 'Действует'}${changed ? ' · есть редакции' : ''}`), 'meta-status')}
    ${item('Редакция', escHtml(fmtDate(revised) || '—'))}
    ${item('Публикация', escHtml(fmtDate(published) || '—'))}
    ${item('Автор', escHtml(docLike.author || '—'))}
    ${item('Источник', docLike.url ? `<a href="#" data-meta-url="${escHtml(docLike.url)}">Тема форума ↗</a>` : '—')}
  </div>`;
}

function bindMetaCardLinks() {
  docBody.querySelectorAll('[data-meta-url]').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      api.openUrl(a.dataset.metaUrl);
    });
  });
}

async function openArticle(id, num) {
  const server = serverId();
  const data = await api.getArticle(id, num);
  if (server !== serverId()) return;
  if (!data) { toast("Статья не найдена или её номер неоднозначен"); return; }
  const { doc, article, html, notesHtml } = data;
  currentDoc = {
    ...doc,
    id: doc.id,
    docTitle: doc.title,
    title: `${doc.title} — Статья ${article.num}`,
    url: doc.url,
    article,
  };
  inLawBtn.hidden = false;
  docTitle.textContent = `${doc.code || 'Ст.'} ${article.num} · ${article.title || 'Статья'}`;
  docTitle.title = article.displayTitle || article.title || '';
  const badge = docBadge(doc);
  docMeta.innerHTML = [
    doc.kind === 'rules' && doc.section ? escHtml(doc.section) : '',
    doc.date ? escHtml(fmtDate(doc.date)) : '',
    `<a href="#" data-url="${escHtml(doc.url)}">Открыть на форуме ↗</a>`,
  ].filter(Boolean).join(' · ');
  docMeta.querySelector('a').addEventListener('click', (e) => {
    e.preventDefault();
    api.openUrl(doc.url);
  });

  const blocks = [];
  const metrics = [];
  let explanation = '';
  const puns = article.requiresPart ? [] : article.punishments && article.punishments.length ? article.punishments : article.punishment ? [article.punishment] : [];
  const articleContext = {...article,code:doc.code,docType:doc.docType};
  const wanted = wantedBoundsForArticle(articleContext);
  const gameTerm = wantedGameTerm(wanted);
  const category = articleCategory(articleContext);
  if (puns.length) {
    blocks.push(`<div class="art-row punish"><span class="art-label">Наказание${puns.length > 1 ? 'я' : ''}</span>${puns.map(p=>`<div class="art-value pun-item">${escHtml(p)}</div>`).join('')}</div>`);
  }
  const metric = (label,value,sub='',cls='')=>`<div class="art-metric ${cls}"><span class="art-label">${escHtml(label)}</span><b>${value}</b>${sub ? `<span class="art-metric-sub">${sub}</span>` : ''}</div>`;
  if (wanted) metrics.push(metric(wanted.conditional ? 'Розыск при сроке' : 'Розыск',escHtml(wantedText(wanted.min,wanted.max)),wantedMeter(wanted.min,wanted.max)+(wanted.source==='category'?'<span class="wanted-origin">По категории статьи</span>':''),'art-metric-wanted'));
  else if (wantedMinutesMissing(articleContext)) metrics.push(metric('Розыск','—','По фактическим минутам','art-metric-wanted art-metric-unknown'));
  if (gameTerm) {
    const basis = [];
    if (article.sentence) basis.push('По приговору: '+formatBounds(article.sentence.min,article.sentence.max,fmtSentence));
    if (article.term && !sameBounds(article.term,gameTerm)) basis.push('По норме: '+formatBounds(article.term.min,article.term.max,n=>n+' мин'));
    metrics.push(metric('Срок в игре',escHtml(formatBounds(gameTerm.min,gameTerm.max,n=>n+' мин')),basis.map(escHtml).join('<br>'),'art-metric-time'));
  } else if (article.term && !article.requiresPart) metrics.push(metric('Реальный срок',escHtml(formatBounds(article.term.min,article.term.max,n=>n+' мин')),'','art-metric-time'));
  if (article.fine && !(article.punishment || '').includes(article.fine)) metrics.push(metric('Штраф',escHtml(article.fine),'','art-metric-fine'));
  if (category && !article.requiresPart) {
    const rule = article.starRule || {};
    const banMode = isBanServer(), sprp = isSprpServer();
    if (banMode) {
      const years = rule.banYears ?? BAN_YEARS[article.stars] ?? '—';
      const days = rule.banDays ?? BAN_DAYS[article.stars];
      metrics.push(metric('Запрет на госслужбу',escHtml(String(years)+' лет'),`Категория ${article.stars}★${days ? ' · '+days+' дн.' : ''}`,'art-metric-ban'));
      explanation = '<p class="calc-note">Срок запрета на госслужбу определяется категорией статьи (УК 4.13).</p>';
    } else if (isNovaServer()) {
      metrics.push(metric('Категория по статье',escHtml(String(category)+'★'),wanted?.source==='category' ? 'Основание розыска' : 'Не фактический розыск','art-metric-category'));
    } else {
      metrics.push(metric(sprp ? 'Розыск по СПРП' : 'Розыск',escHtml(String(article.stars)+'★'),wantedMeter(article.stars,article.stars),'art-metric-wanted'));
      explanation = sprp ? `<p class="calc-note">${escHtml(SPRP_DECODE)}. Чем больше звёзд, тем выше приоритет.</p>` : '';
    }
  }

  const head = `<div class="art-head compact-art-head">
    <div class="art-badges">
      <span class="code-badge code-${escHtml(badge.cls)}" title="${escHtml(badge.label || badge.text)}">${escHtml(badge.text)} ${escHtml(article.num)}</span>
      ${article.tag ? `<span class="art-tag">${escHtml(article.tag)}</span>` : ''}
      ${(['УК', 'ДК', 'АК', 'УПК'].includes(doc.code) || doc.docType === 'rules') ? `<button id="calcArtBtn" class="ghost small${inCalc(doc.id, articleIdentity(article)) ? ' in' : ''}" type="button" title="Отметить статью для калькулятора наказания">${inCalc(doc.id, articleIdentity(article)) ? '✓ В калькуляторе' : '+ Калькулятор'}</button>` : ''}
    </div>
    ${article.chapter ? `<div class="art-chapter">${escHtml(article.chapter)}</div>` : ''}
    ${article.requiresPart ? '<div class="calc-feedback calc-feedback-warn">Наказание зависит от части статьи. Уточните часть при расчёте.</div>' : ''}
    ${article.status && article.status !== 'current' ? '<div class="calc-feedback calc-feedback-warn">Статус статьи отличается от действующей; проверьте исходный документ.</div>' : ''}
    ${blocks.length || metrics.length ? `<div class="art-blocks compact-art-blocks">${blocks.join('')}${metrics.length ? `<div class="art-metric-grid">${metrics.join('')}</div>` : ''}</div>` : ''}
  </div>`;

  docBody.innerHTML = head + lawPartsHtml(articleContext) + (html ? `<div class="art-text markdown"><div class="article-section-label">Текст статьи</div>${html}</div>` : '') + articleExplanationsHtml(doc,article,notesHtml,explanation);
  hidePanels();
  syncBrowseRow(doc.id);
  bindMetaCardLinks();
  decorateNotes(docBody);
  const calcArtBtn = $('calcArtBtn');
  if (calcArtBtn) {
    calcArtBtn.addEventListener('click', () => toggleCalc(entryFromArticle(doc, article)));
  }
  docScroll.scrollTop = 0;
  welcome.hidden = true;
  historyView.hidden = true;
  wikiView.hidden = true;
  docView.hidden = false;
  await new Promise((r) => requestAnimationFrame(r));

  const hl = query.trim() && searchHighlight ? searchHighlight : { tokens: queryTokens(query), phrases: [] };
  if ((hl.tokens && hl.tokens.length) || (hl.phrases && hl.phrases.length)) highlight(docBody, hl.tokens || [], hl.phrases || []);
  resetDocFind();
  qInput.focus();
}

async function openDoc(id, article) {
  const server = serverId();
  const doc = await api.getDoc(id);
  if (!doc || server !== serverId()) return;
  currentDoc = { ...doc, article: article || null };
  inLawBtn.hidden = true;
  docTitle.textContent = doc.title;
  docTitle.title = doc.title;
  docMeta.innerHTML = [
    doc.kind === 'rules' && doc.section ? escHtml(doc.section) : '',
    doc.author ? escHtml(doc.author) : '',
    doc.date ? escHtml(fmtDate(doc.date)) : '',
    `<a href="#" data-url="${escHtml(doc.url)}">Открыть на форуме ↗</a>`,
  ]
    .filter(Boolean)
    .join(' · ');
  docMeta.querySelector('a').addEventListener('click', (e) => {
    e.preventDefault();
    api.openUrl(doc.url);
  });
  docBody.innerHTML = articleExplanationsHtml(doc,null,doc.notesHtml) + (doc.articles && doc.articles.length ? lawDocHtml(doc) : doc.html);
  hidePanels();
  syncBrowseRow(doc.id);
  bindMetaCardLinks();
  decorateNotes(docBody);
  docScroll.scrollTop = 0;
  welcome.hidden = true;
  historyView.hidden = true;
  wikiView.hidden = true;
  docView.hidden = false;
  await new Promise((r) => requestAnimationFrame(r));

  const hl = query.trim() && searchHighlight ? searchHighlight : { tokens: queryTokens(query), phrases: [] };
  let marks = 0;
  if ((hl.tokens && hl.tokens.length) || (hl.phrases && hl.phrases.length)) marks = highlight(docBody, hl.tokens || [], hl.phrases || []);
  resetDocFind();

  if (article) {
    const target = jumpToArticle(docBody, article);
    if (!target && marks) revealDocMark();
  } else if (marks) {
    revealDocMark();
  }

  qInput.focus();
}

function revealDocMark() {
  const mark = [...docBody.querySelectorAll('mark')].find(m=>!m.closest('details:not([open])')) || docBody.querySelector('mark');
  const details = mark?.closest('details:not([open])'); if (details) details.open = true;
  mark?.scrollIntoView({block:'center'});
}

function highlight(root, tokens, phrases = []) {
  const parts = [];
  for (const ph of phrases || []) {
    const words = String(ph || '').trim().split(/\s+/).filter(Boolean);
    if (words.length) parts.push(words.map(escRe).join('\\s+'));
  }
  for (const t of tokens || []) {
    if (t) parts.push(escRe(t));
  }
  if (!parts.length) return 0;
  const re = new RegExp('(?<![\\p{L}\\p{N}])(' + parts.join('|') + ')', 'giu');
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      const p = node.parentNode;
      if (p && p.closest && p.closest('mark, script, style')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  let count = 0;
  for (const node of nodes) {
    const text = node.nodeValue;
    re.lastIndex = 0;
    if (!re.test(text)) continue;
    re.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let last = 0;
    let m;
    while ((m = re.exec(text)) && count < 500) {
      const start = m.index;
      const end = start + m[0].length;
      if (start > last) frag.appendChild(document.createTextNode(text.slice(last, start)));
      const mark = document.createElement('mark');
      mark.textContent = m[0];
      frag.appendChild(mark);
      last = end;
      count++;
    }
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    node.parentNode.replaceChild(frag, node);
  }
  return count;
}

function clearMarks(root) {
  root.querySelectorAll('mark').forEach((m) => m.replaceWith(document.createTextNode(m.textContent || '')));
  root.normalize();
}

function variantTokensForFind(t) {
  const token = normalizeText(t);
  const groups = [
    [/^задержан/, ['задержан']],
    [/^обыск/, ['обыск']],
    [/^свидетел/, ['свидетел', 'очевид']],
    [/^очевид/, ['очевид', 'свидетел']],
    [/^(репорт|рапорт|жалоб|обращен)/, ['репорт', 'рапорт', 'жалоб', 'обращен']],
    [/^ордер/, ['ордер', 'постановлен']],
  ];
  for (const [reTest, vars] of groups) {
    if (reTest.test(token)) return [...new Set([token, ...vars])];
  }
  let stem = token;
  const endings = ['иями', 'ями', 'ыми', 'ими', 'ения', 'ания', 'ого', 'его', 'ому', 'ему', 'ах', 'ях', 'ов', 'ев', 'ам', 'ям', 'ть', 'ти', 'ии', 'ию', 'ия', 'ие', 'ая', 'яя', 'ое', 'ее', 'ый', 'ий', 'ой', 'а', 'я', 'у', 'ю', 'е', 'и', 'о'];
  if (token.length >= 6) {
    for (const e of endings) {
      if (token.endsWith(e) && token.length - e.length >= 4) {
        stem = token.slice(0, -e.length);
        break;
      }
    }
  }
  return stem && stem !== token ? [token, stem] : [token];
}

function findTokens(q) {
  const raw = normalizeText(q);
  const phrases = [...raw.matchAll(/"([^"]+)"/g)].map((m) => m[1].trim()).filter(Boolean);
  const rest = raw.replace(/"[^"]+"/g, ' - ');
  let tokens = (rest.match(/[\p{L}\p{N}]+/gu) || []).filter((t) => t.length >= 2 && t !== '-');
  tokens = tokens.flatMap((t) => variantTokensForFind(t));
  /* Фраза без кавычек тоже ищем целиком — первая остановка будет точным совпадением. */
  const words = (rest.match(/[\p{L}\p{N}]+/gu) || []).filter((t) => t.length >= 2);
  if (!phrases.length && words.length >= 2) phrases.push(words.join(' '));
  return { tokens: [...new Set(tokens)], phrases };
}

function resetDocFind() {
  const input = $('docFindInput');
  if (input) input.value = '';
  const count = $('docFindCount');
  if (count) count.textContent = '';
  docFindMarks = [];
  docFindIndex = 0;
}

function updateDocFindCount() {
  const count = $('docFindCount');
  if (!count) return;
  count.textContent = docFindMarks.length ? `${docFindIndex + 1} / ${docFindMarks.length}` : docFindMarks.length === 0 && $('docFindInput')?.value.trim() ? '0' : '';
}

function scrollToDocFind() {
  docFindMarks.forEach((m) => m.classList.remove('find-current', 'flash'));
  const el = docFindMarks[docFindIndex];
  if (!el) return;
  el.classList.add('find-current');
  const details = el.closest('details:not([open])'); if (details) details.open = true;
  el.scrollIntoView({ block: 'center' });
}

function stepDocFind(dir) {
  if (!docFindMarks.length) return;
  docFindIndex = (docFindIndex + dir + docFindMarks.length) % docFindMarks.length;
  updateDocFindCount();
  scrollToDocFind();
}

function applyDocFind() {
  clearMarks(docBody);
  docFindMarks = [];
  docFindIndex = 0;
  const q = $('docFindInput')?.value.trim() || '';
  if (!q) {
    updateDocFindCount();
    return;
  }
  const { tokens, phrases } = findTokens(q);
  highlight(docBody, tokens, phrases);
  docFindMarks = [...docBody.querySelectorAll('mark')];
  /* Первая остановка — точная фраза целиком, а не первое совпадение по токенам. */
  const qKey = normalizeText(q).replace(/[^a-zа-я0-9]/g, '');
  if (qKey && docFindMarks.length > 1) {
    const pi = docFindMarks.findIndex((m) => normalizeText(m.textContent || '').replace(/[^a-zа-я0-9]/g, '') === qKey);
    if (pi >= 0) docFindIndex = pi;
  }
  updateDocFindCount();
  scrollToDocFind();
}

let docFindDebounce = null;
$('docFindInput')?.addEventListener('input', () => {
  clearTimeout(docFindDebounce);
  docFindDebounce = setTimeout(applyDocFind, 120);
});
$('docFindInput')?.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') {
    e.preventDefault();
    stepDocFind(e.shiftKey ? -1 : 1);
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    stepDocFind(1);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    stepDocFind(-1);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    $('docFindInput').value = '';
    applyDocFind();
    $('docFindInput').blur();
  }
});
$('docFindPrev')?.addEventListener('click', () => stepDocFind(-1));
$('docFindNext')?.addEventListener('click', () => stepDocFind(1));

function jumpToArticle(root, article) {
  const direct = [...root.querySelectorAll("[data-article-id]")].find((el) => el.dataset.articleId === String(article))
    || [...root.querySelectorAll("[data-num]")].find((el) => el.dataset.num === String(article));
  if (direct) {
    direct.classList.add('flash-block');
    direct.scrollIntoView({ block: 'center' });
    setTimeout(() => direct.classList.remove('flash-block'), 2200);
    return direct;
  }
  const art = escRe(article);
  const headRe = new RegExp('^(?:статья\\s+)?' + art + '(?!\\d|\\.\\d)', 'i');
  const blocks = root.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, blockquote, td');
  let target = null;
  for (const el of blocks) {
    const t = (el.textContent || '').trim();
    if (t && headRe.test(t)) {
      target = el;
      break;
    }
  }
  if (!target) {
    const text = root.textContent || '';
    const re = new RegExp('статья\\s+' + art + '(?!\\d|\\.\\d)', 'i');
    const m = re.exec(text);
    if (!m) return null;
    let acc = 0;
    let node = null;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    while (walker.nextNode()) {
      const n = walker.currentNode;
      const len = n.nodeValue.length;
      if (acc + len > m.index) {
        node = n;
        break;
      }
      acc += len;
    }
    if (!node) return null;
    target =
      (node.parentElement && node.parentElement.closest('p, li, h1, h2, h3, h4, h5, h6, blockquote, td')) ||
      node.parentElement;
  }
  if (!target) return null;
  target.classList.add('flash-block');
  target.scrollIntoView({ block: 'center' });
  setTimeout(() => target.classList.remove('flash-block'), 2200);
  return target;
}

function backToList() {
  if (mode === 'history') {
    backFromHistory();
    return;
  }
  showWelcome();
  if (query.trim()) doSearch(query);
  else renderBrowse();
  qInput.focus();
}

/* ------------------------------- settings -------------------------------- */

function openSettings() {
  settingsPop.hidden = false;
  $('settingsBtn')?.setAttribute('aria-expanded', 'true');
  hotkeyInput.value = SETTINGS.hotkey;
  hotkeyError.hidden = true;
  renderServerPicker();
  pinCheck.checked = SETTINGS.pinOnBlur;
  const auc = $('autoUpdateCheck');
  if (auc) auc.checked = SETTINGS.checkUpdates !== false;
  applyAppearance();
}

function setAppUpdateStatus(text) {
  const el = $('appUpdateStatus');
  if (el) el.textContent = text || '';
}

function applyAppUpdateInfo(info) {
  appUpdateInfo = info && info.updateAvailable ? info : null;
  const btn = $('appDownloadBtn');
  if (btn) {
    btn.hidden = !appUpdateInfo;
    if (appUpdateInfo) btn.textContent = `⬇ Обновить хелпер до v${appUpdateInfo.version}`;
  }
  const gear = $('settingsBtn');
  if (gear) gear.classList.toggle('has-badge', !!appUpdateInfo);
  if (appUpdateInfo) {
    setAppUpdateStatus(`Доступна версия v${appUpdateInfo.version} (у вас v${appUpdateInfo.currentVersion || ''}).`);
  }
}

async function checkAppUpdate(manual) {
  if (appUpdateBusy) return;
  appUpdateBusy = true;
  if (manual) setAppUpdateStatus('Проверяю обновления хелпера на GitHub…');
  try {
    const res = await api.checkAppUpdate();
    if (!res || !res.ok) {
      if (manual) {
        setAppUpdateStatus(res && res.error ? res.error : 'Не удалось проверить обновления.');
        toast('Не удалось проверить обновления хелпера');
      }
      return;
    }
    applyAppUpdateInfo(res);
    if (manual) {
      if (res.updateAvailable) {
        setAppUpdateStatus(`Доступна версия v${res.version}. Нажмите «Обновить хелпер».`);
        toast(`Доступно обновление хелпера v${res.version}`);
      } else {
        setAppUpdateStatus(`Установлена последняя версия (v${res.currentVersion}).`);
        toast('Хелпер обновлён до последней версии');
      }
    } else if (res.updateAvailable) {
      toast(`Доступно обновление хелпера v${res.version} — откройте настройки`);
    }
  } catch {
    if (manual) setAppUpdateStatus('Не удалось проверить обновления.');
  } finally {
    appUpdateBusy = false;
  }
}

async function downloadAppUpdate() {
  if (appUpdateBusy) return;
  appUpdateBusy = true;
  const btn = $('appDownloadBtn');
  if (btn) btn.disabled = true;
  setAppUpdateStatus('Скачиваю обновление… 0%');
  try {
    const res = await api.downloadAppUpdate();
    if (!res || !res.ok) {
      setAppUpdateStatus(res && res.error ? res.error : 'Не удалось скачать обновление.');
      toast('Не удалось обновить хелпер');
      if (btn) btn.disabled = false;
      return;
    }
    setAppUpdateStatus(`Обновление v${res.version} установлено, перезапускаюсь…`);
  } catch {
    setAppUpdateStatus('Не удалось скачать обновление.');
    if (btn) btn.disabled = false;
  } finally {
    appUpdateBusy = false;
  }
}

function closeSettings() {
  if (serverMenuOpen) closeServerMenu();
  settingsPop.hidden = true;
  $('settingsBtn')?.setAttribute('aria-expanded', 'false');
}

function keyToAccel(e) {
  const parts = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey) parts.push('Super');
  const code = e.code || '';
  let key = '';
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3);
  else if (/^Digit[0-9]$/.test(code)) key = code.slice(5);
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) key = code;
  else if (code === 'Space') key = 'Space';
  else if (code === 'Backquote') key = '`';
  else if (code === 'Minus') key = '-';
  else if (code === 'Equal') key = '=';
  else if (code === 'BracketLeft') key = '[';
  else if (code === 'BracketRight') key = ']';
  else if (code === 'Semicolon') key = ';';
  else if (code === 'Quote') key = "'";
  else if (code === 'Comma') key = ',';
  else if (code === 'Period') key = '.';
  else if (code === 'Slash') key = '/';
  else if (code === 'Backslash') key = '\\';
  else if (/^Arrow/.test(code)) key = code.slice(5);
  else if (code === 'Escape' || /^(Control|Alt|Shift|Meta)/.test(code)) return null;
  else if (e.key && e.key.length === 1) key = e.key.toUpperCase();
  if (!key) return null;
  if (!e.ctrlKey && !e.altKey && !e.metaKey) return null;
  return [...parts, key].join('+');
}

hotkeyInput.addEventListener('keydown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (e.key === 'Escape') {
    hotkeyInput.blur();
    return;
  }
  const accel = keyToAccel(e);
  if (!accel) return;
  hotkeyInput.value = accel;
  api.setSettings({ hotkey: accel }).then((res) => {
    SETTINGS = res.settings;
    setHotkeyLabels();
    if (res.hotkeyError) {
      hotkeyError.textContent = res.hotkeyError;
      hotkeyError.hidden = false;
    } else {
      hotkeyError.hidden = true;
      toast('Горячая клавиша: ' + res.settings.hotkey);
    }
  });
});

pinCheck.addEventListener('change', () => {
  api.setSettings({ pinOnBlur: pinCheck.checked }).then((res) => {
    SETTINGS = res.settings;
    pinBtn.classList.toggle('active', SETTINGS.pinOnBlur); setPinPressed(SETTINGS.pinOnBlur);
  });
});

pinBtn.addEventListener('click', () => {
  api.setSettings({ pinOnBlur: !SETTINGS.pinOnBlur }).then((res) => {
    SETTINGS = res.settings;
    pinBtn.classList.toggle('active', SETTINGS.pinOnBlur); setPinPressed(SETTINGS.pinOnBlur);
    pinCheck.checked = SETTINGS.pinOnBlur;
    toast(SETTINGS.pinOnBlur ? 'Оверлей закреплён' : 'Оверлей скрывается при потере фокуса');
  });
});

/* --------------------------------- events -------------------------------- */

qInput.addEventListener('input', () => {
  ensureLawsTab();
  $('clearBtn').hidden = !qInput.value;
  showWelcome();
  clearTimeout(debounce);
  debounce = setTimeout(() => doSearch(qInput.value), 90);
});

qInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    openActive();
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (query.trim()) setActive(0);
    else selectRow(0);
    listEl.focus();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    if (qInput.value) {
      qInput.value = '';
      $('clearBtn').hidden = true;
      doSearch('');
    } else if (panelOpen()) {
      backToList();
    } else {
      api.hide();
    }
    e.stopPropagation();
  }
});

$('clearBtn').addEventListener('click', () => {
  qInput.value = '';
  $('clearBtn').hidden = true;
  doSearch('');
  qInput.focus();
});

/* Чипсы рендерятся динамически (история + дефолтные) — делегирование на контейнер. */
$('exampleChips')?.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-q]');
  if (!b) return;
  const q = b.dataset.q || '';
  qInput.value = q;
  $('clearBtn').hidden = false;
  recordQuery(q);
  doSearch(q);
  qInput.focus();
});

/* Кнопка «+» в просмотре документа (без поиска): статьи УК/ДК/АК сразу в калькулятор. */
docBody.addEventListener('click', (e) => {
  const b = e.target.closest('[data-calc-doc]');
  if (!b) return;
  e.stopPropagation();
  const art = currentDoc && currentDoc.articles ? currentDoc.articles.find((a) => articleIdentity(a) === b.dataset.calcArticleId) : null;
  if (art && currentDoc) toggleCalc(entryFromArticle(currentDoc, art));
});

/* Чек-листы открываются из таймера (шапка справа сверху — только калькулятор и таймер). */
$('timerCheckDetain')?.addEventListener('click', () => openCheck('detain'));
$('timerCheckSearch')?.addEventListener('click', () => openCheck('search'));

/* Шапка: калькулятор и таймер. */
$('calcBtn')?.addEventListener('click', openCalc);
$('timerBtn')?.addEventListener('click', openTimer);
$('calcBack')?.addEventListener('click', backToList);
$('timerBack')?.addEventListener('click', backToList);
$('checkBack')?.addEventListener('click', backToList);
$('mirandaBack')?.addEventListener('click', backToList);
$('timerMiranda')?.addEventListener('click', openMiranda);
$('mirandaCopy')?.addEventListener('click', async () => {
  const t = ($('mirandaBody') && $('mirandaBody').innerText) || '';
  if (await copyText(t)) toast('Права задержанного скопированы');
});
$('calcReset')?.addEventListener('click', resetCalc);
$('calcCopy')?.addEventListener('click', async () => {
  if (calcTab === 'admin') {
    const v = buildAdmin();
    if (v.ok && await copyText(v.command)) toast('Команда скопирована');
    return;
  }
  if (mode !== 'laws') return;
  const t = calcTotals();
  const line = protocolLine(t);
  if (!t.complete || t.provisional || t.authorized===false || !line) { toast('Сначала уточните условия и актуальность политики'); return; }
  if (await copyText(line)) toast('Строка для протокола скопирована');
});
$('calcTabPunish')?.addEventListener('click', () => {
  setCalcTab('punish');
  renderCalc();
});
$('calcTabAdmin')?.addEventListener('click', () => {
  setCalcTab('admin');
  renderCalc();
});

/* Калькулятор: делегирование на контейнер тела панели. */
$('calcBody')?.addEventListener('click', async (e) => {
  const chip = e.target.closest('[data-choice-edit], [data-choice-close]');
  if (chip) {
    e.preventDefault();
    const slot = chip.closest('.calc-choice-slot');
    const key = slot.dataset.choiceKey, field = slot.dataset.choiceField;
    if(chip.hasAttribute('data-choice-edit')) slot.dataset.choiceExpanded='true';
    else delete slot.dataset.choiceExpanded;
    renderCalc();
    const next = [...$('calcBody').querySelectorAll('.calc-choice-slot')].find(el=>el.dataset.choiceKey===key&&el.dataset.choiceField===field);
    (next?.querySelector('[data-calc-choice-field]') || next?.querySelector('[data-choice-edit]'))?.focus({preventScroll:true});
    return;
  }
  if (e.target.closest('[data-required-context] > summary')) { e.preventDefault(); return; }
  if (e.target.closest('[data-calc-dismiss]')) { calcNotices = []; saveCalcNotices(); renderCalc(); return; }
  if (e.target.closest('[data-calc-revalidate]')) { await revalidateCalcState(); return; }
  const searchBtn = e.target.closest('[data-calc-search]');
  if (searchBtn) {
    const q = searchBtn.dataset.calcSearch;
    qInput.value = q;
    $('clearBtn').hidden = false;
    recordQuery(q);
    doSearch(q);
    return;
  }
  const gotoRules = e.target.closest('[data-calc-goto-rules]');
  if (gotoRules) {
    setTab('rules');
    openCalc();
    return;
  }
  const gotoLaws = e.target.closest('[data-calc-goto-laws]');
  if (gotoLaws) {
    setTab('laws');
    openCalc();
    return;
  }
  const source = e.target.closest('[data-calc-open]');
  if (source) {
    const entry = calcItems[Number(source.dataset.calcOpen)];
    if (entry) await openArticle(entry.docId, entry.articleId || entry.num);
    return;
  }
  const dup = e.target.closest('[data-calc-duplicate]');
  if (dup) { modifyEpisode(Number(dup.dataset.calcDuplicate),'@new',true); return; }
  const rem = e.target.closest('[data-calc-remove]');
  if (rem) {
    const entry = calcItems[Number(rem.dataset.calcRemove)];
    if (entry) toggleCalc(entry);
    return;
  }
  /* сброс и копирование строки — кнопки в шапке панели калькулятора */
  if (e.target.closest('#adminCopyBtn')) {
    const v = buildAdmin();
    if (v.ok && await copyText(v.command)) toast('Команда скопирована');
    return;
  }
  const sug = e.target.closest('[data-admin-suggest]');
  if (sug) {
    const r = suggestRange(adminState.cmd);
    if (r && Number.isFinite(r[sug.dataset.adminSuggest])) {
      const which = sug.dataset.adminSuggest === 'max' ? 'max' : 'min';
      adminState.term = String(r[which]);
      saveAdmin();
      renderCalc();
      const unit = adminCmdDef(adminState.cmd).unit || 'мин';
      toast(`Срок подставлен: ${r[which]} ${unit} (${which === 'max' ? 'максимум' : 'минимум'} по статьям${r.min !== r.max ? `, диапазон ${r.min}–${r.max}` : ''})`);
    } else {
      toast('Не нашёл срок в наказании отмеченных пунктов');
    }
  }
});
$('calcBody')?.addEventListener('change', (e) => {
  const episode = e.target.closest('[data-calc-episode]');
  if (episode) {modifyEpisode(Number(episode.dataset.calcEpisode),episode.value); return;}
  const adm = e.target.closest('[data-admin]');
  if (adm) {
    const key = adm.dataset.admin;
    if (key === 'byOn' || key === 'rtOn') {
      adminState[key] = adm.checked;
      saveAdmin();
      renderCalc();
      return;
    }
    if (key === 'cmd' && adminState[key] !== adm.value) adminState.term = '';
    adminState[key] = adm.value;
    saveAdmin();
    if (key === 'cmd') { renderCalc(); return; }
    /* подсказки мин/макс и видимость рядов обновляет refreshAdminPreview */
    refreshAdminPreview();
    return;
  }
  const adminOption = e.target.closest('[data-admin-option-key]');
  if (adminOption) {
    const map = (calcOptions.adminChoices[adminState.cmd] ||= {});
    if (adminOption.value) map[adminOption.dataset.adminOptionKey] = adminOption.value; else delete map[adminOption.dataset.adminOptionKey];
    adminState.term = ''; saveAdmin(); saveCalcOptions(); renderCalc(); return;
  }
  const choice = e.target.closest('[data-calc-choice-field]');
  if (choice) {
    const key = choice.dataset.calcChoiceKey, field = choice.dataset.calcChoiceField;
    const value = choice.value === '' ? undefined : choice.type === 'number' ? choice.valueAsNumber : choice.value;
    const dest = key === '@global' ? calcOptions : (calcOptions.itemChoices[key] ||= {});
    if (field !== 'wantedMinutes' && dest[field] !== value) delete calcOptions.wantedMinutes;
    if (field === 'wantedMinutes' && choice.value !== '' && (!Number.isFinite(value) || !choice.validity.valid)) toast('Укажите целое количество минут от 0 до 1440');
    if (field === 'partId' && dest[field] !== value) {
      for (const k of Object.keys(dest)) delete dest[k];
    } else if (field === 'mode' && dest[field] !== value) {
      delete dest.amount; delete dest.quantity;
    }
    if (value === undefined || (choice.type === 'number' && (!Number.isFinite(value) || !choice.validity.valid))) delete dest[field];
    else dest[field] = value;
    saveCalcOptions();
    renderCalc();
    [...document.querySelectorAll('[data-calc-choice-field]')].find(el=>el.dataset.calcChoiceKey===key&&el.dataset.calcChoiceField===field)?.focus({preventScroll:true});
  }
});
$('calcBody')?.addEventListener('input', (e) => {
  const f = e.target.closest('[data-admin]');
  if (!f) return;
  const key = f.dataset.admin;
  if (key === 'byOn' || key === 'rtOn' || f.tagName === 'SELECT') return;
  adminState[key] = f.value;
  saveAdmin();
  refreshAdminPreview();
});

/* Таймер: кнопки внутри тела панели. */
$('timerBody')?.addEventListener('click', (e) => {
  if (onSubClick(e)) return;
  if (e.target.closest('#timerToggle')) setTimerRunning(!timerRunning);
  if (e.target.closest('#timerLockPause')) lockProceduralClock();
  if (e.target.closest('#timerReset')) resetTimer();
});
$('checkReset')?.addEventListener('click', resetCheck);

/* Чек-листы: прогресс и ссылки на статьи ПК. */
$('checkBody')?.addEventListener('change', (e) => {
  if (!e.target.matches('input[data-step]')) return;
  const kind = currentCheckKind || 'detain';
  updateCheckProgress(CHECKS[kind]);
});
$('checkBody')?.addEventListener('click', async (e) => {
  if (onSubClick(e)) return;
  if (e.target.closest('[data-open-timer]')) { openTimer(); return; }
  const link = e.target.closest('[data-check-num]');
  if (!link) return;
  if (link.dataset.checkMiranda) {
    openMiranda();
    return;
  }
  const code = link.dataset.checkCode || 'ПК';
  const pc = DOCS.find((d) => d.code === code);
  if (pc) openArticle(pc.id, link.dataset.checkNum);
});

/* Фильтры по типу/статусу (дублируются операторами type:/status: в запросе). */
function handleFilterChange() {
  typeFilter = $('typeFilter')?.value || 'all';
  statusFilter = $('statusFilter')?.value || 'all';
  const legalTypes = ['code', 'law', 'provision', 'constitution'];
  if (typeFilter === 'rules' && mode !== 'rules') { setTab('rules'); return; }
  if (legalTypes.includes(typeFilter) && ['rules', 'history', 'wiki'].includes(mode)) { setTab('laws'); return; }
  if (query.trim()) doSearch(query);
  else if (mode !== 'history' && mode !== 'wiki') renderBrowse();
}
$('typeFilter')?.addEventListener('change', handleFilterChange);
$('statusFilter')?.addEventListener('change', handleFilterChange);

$('backBtn').addEventListener('click', backToList);
$('closeBtn').addEventListener('click', () => api.hide());
$('settingsBtn').addEventListener('click', () => {
  if (settingsPop.hidden) openSettings();
  else closeSettings();
});
$('closeSettings').addEventListener('click', closeSettings);
const brandBtn = $('brandBtn');
function openBrandServerMenu() {
  if (settingsPop.hidden) openSettings();
  openServerMenu();
}
if (brandBtn) {
  brandBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openBrandServerMenu();
  });
  brandBtn.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    openBrandServerMenu();
  });
}
$('quitBtn').addEventListener('click', () => api.quit());
$('authorDm').addEventListener('click', () => api.openUrl(`https://discord.com/users/${AUTHOR_ID}`));
document.querySelectorAll('.donate-btn').forEach((b) => b.addEventListener('click', () => api.openUrl(DONATE_URL)));
$('updateBtn').addEventListener('click', updateLaws);
$('settingsUpdate').addEventListener('click', updateLaws);
$('appCheckBtn').addEventListener('click', () => checkAppUpdate(true));
$('appDownloadBtn').addEventListener('click', downloadAppUpdate);
$('autoUpdateCheck').addEventListener('change', (e) => {
  SETTINGS.checkUpdates = e.target.checked;
  api.setSettings({ checkUpdates: e.target.checked }).then((res) => { SETTINGS = res.settings; });
});

$('histBack').addEventListener('click', backFromHistory);
$('histGithub').addEventListener('click', () => {
  if (histSelected) api.openUrl(histSelected.url);
});
histBody.addEventListener('click', (e) => {
  const g = e.target.closest('[data-goto-num]');
  if (g) {
    const gdoc = DOCS.find((d) => d.file && d.file === g.dataset.gotoFile);
    if (gdoc) openDoc(gdoc.id, g.dataset.gotoNum);
    return;
  }
  const b = e.target.closest('.law-open');
  if (!b) return;
  const doc = DOCS.find((d) => d.file && d.file === b.dataset.file);
  if (doc) openDoc(doc.id, null);
});
$('inLawBtn').addEventListener('click', () => {
  if (currentDoc && currentDoc.id && currentDoc.article) {
    openDoc(currentDoc.id, articleIdentity(currentDoc.article));
  }
});
paletteRow.addEventListener('click', (e) => {
  const b = e.target.closest('.palette');
  if (!b) return;
  SETTINGS.theme = b.dataset.theme;
  applyAppearance();
  api.setSettings({ theme: SETTINGS.theme }).then((res) => {
    SETTINGS = res.settings;
    applyAppearance();
  });
});
opacityRange.addEventListener('input', () => {
  SETTINGS.opacity = Number(opacityRange.value) / 100;
  applyAppearance();
});
opacityRange.addEventListener('change', () => {
  api.setSettings({ opacity: Number(opacityRange.value) / 100 }).then((res) => {
    SETTINGS = res.settings;
    applyAppearance();
  });
});
document.querySelectorAll('#tabs .tab').forEach((b) => {
  b.addEventListener('click', () => setTab(b.dataset.tab));
});

$('wikiReload').addEventListener('click', () => {
  if (!wikiFrame.src) wikiFrame.src = WIKI_URL;
  else wikiFrame.contentWindow.location.reload();
});
$('wikiOpen').addEventListener('click', () => api.openUrl(WIKI_URL));

$('copyDocBtn').addEventListener('click', () => {
  if (!currentDoc) return;
  const text = docBody.innerText.replace(/\n{3,}/g, '\n\n');
  api.copy(`${currentDoc.title}\n${currentDoc.url}\n\n${text}`);
  toast('Документ скопирован');
});

$('forumBtn').addEventListener('click', () => {
  if (currentDoc) api.openUrl(currentDoc.url);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (serverMenuOpen) {
      closeServerMenu(true);
      return;
    }
    if (!settingsPop.hidden) {
      closeSettings();
      return;
    }
    if (!historyView.hidden) {
      backFromHistory();
      return;
    }
    if (!wikiView.hidden) {
      setTab('laws');
      return;
    }
    if (panelOpen()) {
      backToList();
      return;
    }
    if (!docView.hidden) {
      backToList();
      return;
    }
    if (document.activeElement === qInput && qInput.value) return;
    api.hide();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    const docFind = $('docFindInput');
    if (!docView.hidden && docFind) {
      docFind.focus();
      docFind.select();
    } else {
      qInput.focus();
      qInput.select();
    }
    return;
  }
  if (e.defaultPrevented || e.target.closest('button, input, select, textarea, a, [contenteditable], [role=button]')) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (panelOpen() || !docView.hidden || !historyView.hidden || !wikiView.hidden) return;
    e.preventDefault();
    moveActive(e.key === 'ArrowDown' ? 1 : -1);
    return;
  }
  if (e.key === 'Enter' && document.activeElement !== qInput) {
    if (panelOpen() || !wikiView.hidden || !docView.hidden || !historyView.hidden) return;
    e.preventDefault();
    openActive();
    return;
  }
  if (e.key === 'PageDown' || e.key === 'PageUp') {
    const dir = e.key === 'PageDown' ? 1 : -1;
    if (!historyView.hidden) histScroll.scrollBy({ top: dir * histScroll.clientHeight * 0.85 });
    else if (!docView.hidden) docScroll.scrollBy({ top: dir * docScroll.clientHeight * 0.85 });
  }
});

listEl.addEventListener('click', (e) => {
  if (e.target.closest('.card') || e.target.closest('.doc-row')) return;
});

api.onShown(() => {
  if (mode === 'wiki') return;
  setTimeout(() => {
    qInput.focus();
    qInput.select();
  }, 30);
});

api.onSettings((s) => {
  SETTINGS = s;
  setHotkeyLabels();
  applyAppearance();
  pinBtn.classList.toggle('active', s.pinOnBlur); setPinPressed(s.pinOnBlur);
  pinCheck.checked = s.pinOnBlur;
  const auc = $('autoUpdateCheck');
  if (auc) auc.checked = s.checkUpdates !== false;
  if (s.server && s.server !== SERVER) {
    reloadServerState(s.server).catch(() => toast('Не удалось загрузить базу сервера'));
  }
});

if (api.onAppUpdateAvailable) {
  api.onAppUpdateAvailable((info) => {
    applyAppUpdateInfo(info);
    toast(`Доступно обновление хелпера v${info.version} — откройте настройки`);
  });
}
if (api.onAppUpdateProgress) {
  api.onAppUpdateProgress((pct) => setAppUpdateStatus(`Скачиваю обновление… ${pct}%`));
}

/* ---------------------------- сервер / проект ---------------------------- */

let serverMenuOpen = false;

function closeServerMenu(focusBtn) {
  serverMenuOpen = false;
  const menu = $('serverMenu');
  if (menu) menu.hidden = true;
  settingsPop.classList.remove('is-dd-open');
  const btn = $('serverSelectBtn');
  if (btn) {
    btn.setAttribute('aria-expanded', 'false');
    if (focusBtn) btn.focus();
  }
}

function openServerMenu() {
  const btn = $('serverSelectBtn');
  const menu = $('serverMenu');
  if (!btn || !menu) return;
  menu.hidden = false;
  settingsPop.classList.add('is-dd-open');
  btn.setAttribute('aria-expanded', 'true');
  serverMenuOpen = true;
  const activeOpt = menu.querySelector('.server-option.active') || menu.querySelector('.server-option');
  if (activeOpt) activeOpt.focus({ preventScroll: true });
}

function renderServerPicker() {
  const box = $('serverCards');
  if (!box) return;
  serverMenuOpen = false;
  settingsPop.classList.remove('is-dd-open');
  const cur = srv();
  const curId = serverId();
  const options = SERVERS.map((s, idx) => {
    const active = s.id === curId;
    const sep = idx > 0 && SERVERS[idx - 1].project !== s.project
      ? `<div class="server-sep" role="separator" aria-hidden="true"></div>`
      : '';
    return `${sep}<button type="button" class="server-option${active ? ' active' : ''}" role="option" aria-selected="${active ? 'true' : 'false'}" data-server-id="${escHtml(s.id)}" title="${escHtml(s.label)}">
      <img class="server-option-ico" src="${escHtml(iconUrl(s))}" alt="">
      <span class="server-option-label">${escHtml(s.label)}</span>
      <svg class="server-option-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
    </button>`;
  }).join('');
  box.innerHTML = `<div class="server-dd" id="serverDd">
    <button type="button" id="serverSelectBtn" class="server-select" aria-haspopup="listbox" aria-expanded="false" aria-controls="serverMenu" aria-label="Выбор сервера" title="Выбрать сервер / проект">
      <img class="server-select-ico" src="${escHtml(iconUrl(cur))}" alt="">
      <span class="server-select-label">${escHtml(cur.label)}</span>
      <svg class="server-select-chev" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
    </button>
    <div id="serverMenu" class="server-menu" role="listbox" aria-label="Серверы" hidden>${options}</div>
  </div>`;
}

function resetServerTools() {
  if (timerTickId) {
    clearInterval(timerTickId);
    timerTickId = null;
  }
  if (subTickId) {
    clearInterval(subTickId);
    subTickId = null;
  }
  timerRunning = false;
  timerStartTs = 0;
  timerAccum = 0;
  timerPauseLocked = false;
  timerPauseAt = null;
  timerPauseIntervals = [];
  timerFired = new Set();
  timerBuilt = false;
  rightsLoaded = false;
  rightsLoading = false;
  for (const k of Object.keys(subs)) subs[k] = newSub();
  currentCheckKind = 'detain';
  if ($('timerRights')) $('timerRights').innerHTML = '';
  if ($('mirandaBody')) $('mirandaBody').innerHTML = '';
  if ($('timerBody')) $('timerBody').innerHTML = '';
  calcTab = 'punish';
  try {
    localStorage.setItem('nova.calculator.tab.v1', 'punish');
  } catch {}
}

async function reloadServerState(fallbackId) {
  const state = await api.getState();
  SERVER = state.server || fallbackId || SERVER;
  SERVERS = state.servers || SERVERS;
  DOCS = state.docs || [];
  INFO = state.info || { count: DOCS.length, updated: '' };
  SETTINGS = state.settings || SETTINGS;
  results = [];
  query = '';
  qInput.value = '';
  const clr = $('clearBtn');
  if (clr) clr.hidden = true;
  active = 0;
  searchSeq++;
  searchHighlight = null;
  typeFilter = 'all';
  statusFilter = 'all';
  if ($('typeFilter')) $('typeFilter').value = 'all';
  if ($('statusFilter')) $('statusFilter').value = 'all';
  clearTimeout(debounce);
  debounce = null;
  commits = [];
  histActive = -1;
  histSelected = null;
  historyLoaded = false;
  commitCache.clear();
  currentDoc = null;
  resetServerTools();
  loadCalcState();
  await revalidateCalcState();
  applyTimerProfile();
  setHotkeyLabels();
  updateCalcBadge();
  renderServerPicker();
  setStatus();
  mode = 'laws';
  setTab('laws');
  qInput.focus();
}

async function switchServer(id) {
  if (!id || id === serverId()) return false;
  let res;
  try {
    res = await api.setSettings({ server: id });
  } catch (err) {
    toast('Не удалось переключить сервер: ' + cleanMessage(String((err && err.message) || err)));
    return false;
  }
  if (!res || res.serverError) {
    toast('Не удалось переключить сервер: ' + cleanMessage(String((res && res.serverError) || 'ошибка загрузки базы')));
    return false;
  }
  if (res.settings) SETTINGS = res.settings;
  await reloadServerState(id);
  toast('Сервер: ' + srv().label);
  return true;
}

settingsPop.addEventListener('click', async (e) => {
  const trigger = e.target.closest('#serverSelectBtn');
  if (trigger) {
    if (serverMenuOpen) closeServerMenu(true);
    else openServerMenu();
    return;
  }
  const opt = e.target.closest('.server-option');
  if (!opt) return;
  const id = opt.dataset.serverId;
  if (!id) return;
  if (id === serverId()) {
    closeServerMenu(true);
    return;
  }
  closeServerMenu();
  const selBtn = $('serverSelectBtn');
  if (selBtn) selBtn.disabled = true;
  const ok = await switchServer(id);
  if (ok) closeSettings();
  else renderServerPicker();
});

settingsPop.addEventListener('keydown', (e) => {
  if (!serverMenuOpen) return;
  const menu = $('serverMenu');
  if (!menu) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    closeServerMenu(true);
    return;
  }
  if (e.key === 'Tab') {
    closeServerMenu();
    return;
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
    e.preventDefault();
    const opts = [...menu.querySelectorAll('.server-option')];
    if (!opts.length) return;
    let idx = opts.indexOf(document.activeElement);
    if (e.key === 'Home') idx = 0;
    else if (e.key === 'End') idx = opts.length - 1;
    else if (e.key === 'ArrowDown') idx = idx < 0 ? 0 : (idx + 1) % opts.length;
    else idx = idx <= 0 ? opts.length - 1 : idx - 1;
    opts[idx].focus({ preventScroll: true });
  }
});

// Меню расположено внутри прокручиваемых настроек; не закрываем при авто-прокрутке к пункту.
window.addEventListener('resize', () => {
  if (serverMenuOpen) closeServerMenu();
});
document.addEventListener('click', (e) => {
  if (!serverMenuOpen) return;
  if (e.target.closest && e.target.closest('#serverDd')) return;
  closeServerMenu();
});

/* ---------------------------------- init --------------------------------- */

async function init() {
  const state = await api.getState();
  SERVER = state.server || 'nova-sa';
  SERVERS = state.servers || [];
  DOCS = state.docs || [];
  INFO = state.info || { count: DOCS.length, updated: '' };
  SETTINGS = state.settings || SETTINGS;
  loadCalcState();
  await revalidateCalcState();
  applyTimerProfile();
  setHotkeyLabels();
  applyAppearance();
  pinBtn.classList.toggle('active', SETTINGS.pinOnBlur); setPinPressed(SETTINGS.pinOnBlur);
  pinCheck.checked = SETTINGS.pinOnBlur;
  const aucInit = $('autoUpdateCheck');
  if (aucInit) aucInit.checked = SETTINGS.checkUpdates !== false;
  setStatus();
  loadAuthor();
  updateCalcBadge();
  renderServerPicker();
  applyTabUi();
  if (mode === 'wiki' && !srv().wiki) {
    mode = 'laws';
    applyTabUi();
  }
  renderWelcomeChips();
  renderBrowse();
  qInput.focus();
}

init();
