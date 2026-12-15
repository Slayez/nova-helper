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
let commits = [];
let histActive = -1;
let histSelected = null;
let historyLoaded = false;
const commitCache = new Map();
let updateBusy = false;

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
  const laws = INFO.lawsCount != null ? INFO.lawsCount : DOCS.filter((d) => d.kind !== 'rules').length;
  const rules = INFO.rulesCount != null ? INFO.rulesCount : DOCS.filter((d) => d.kind === 'rules').length;
  return { laws, rules };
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
  const c = infoCounts();
  parts.push(c.rules ? `${c.laws} законов · ${c.rules} правил` : `${INFO.count} документов`);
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
  el.textContent = `База ${src}${INFO.version ? ` · ${fmtVersion(INFO.version)}` : ''}`;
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
  document.querySelectorAll('#tabs .tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === mode));
  document.getElementById('app').classList.toggle('is-wiki', mode === 'wiki');
  const isHistory = mode === 'history';
  $('welcomeTitle').textContent = isHistory
    ? 'История изменений законки'
    : mode === 'rules'
      ? 'Правила проекта'
      : 'Поиск по законам San Andreas';
  $('exampleChips').hidden = isHistory;
}

function ensureLawsTab() {
  if (mode !== 'history' && mode !== 'wiki') return;
  mode = 'laws';
  historyView.hidden = true;
  wikiView.hidden = true;
  docView.hidden = true;
  applyTabUi();
}

function setTab(tab) {
  mode = tab;
  historyView.hidden = true;
  docView.hidden = true;
  currentDoc = null;
  histSelected = null;
  applyTabUi();
  if (tab === 'wiki') {
    welcome.hidden = true;
    wikiView.hidden = false;
    if (!wikiFrame.src) wikiFrame.src = WIKI_URL;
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

function renderHistory() {
  listCount.textContent = commits.length ? `${commits.length} ${plural(commits.length, 'изменение', 'изменения', 'изменений')}` : '';
  listEl.innerHTML = '';
  if (!commits.length) {
    listEl.innerHTML = '<div class="empty">Изменений пока нет.</div>';
    return;
  }

  const groups = [];
  const byDay = new Map();
  commits.forEach((c, i) => {
    const key = dayKey(c.date);
    let group = byDay.get(key);
    if (!group) {
      group = { key, date: c.date, items: [] };
      byDay.set(key, group);
      groups.push(group);
    }
    group.items.push({ c, i });
  });

  groups.forEach((group) => {
    const head = document.createElement('div');
    head.className = 'hist-day';
    head.innerHTML = `<span>${escHtml(dayLabel(group.date))}</span>
      <span class="hist-day-count">${group.items.length} ${plural(group.items.length, 'изменение', 'изменения', 'изменений')}</span>`;
    listEl.appendChild(head);

    group.items.forEach(({ c, i }) => {
      const card = document.createElement('div');
      card.className = 'hist-card';
      card.dataset.i = String(i);
      card.style.setProperty('--i', String(Math.min(i, 8)));
      card.innerHTML = `
        <div class="hist-top">
          <span class="hist-time">${escHtml(timeLabel(c.date))}</span>
          <span class="hist-author">${escHtml(c.author || '')}</span>
        </div>
        <div class="hist-msg">${escHtml(cleanMessage(c.message) || 'Обновление законки')}</div>`;
      card.addEventListener('click', () => openCommit(c, i));
      listEl.appendChild(card);
    });
  });

  histActive = histSelected ? commits.findIndex((c) => c.sha === histSelected.sha) : -1;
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

function articleRow(a, type) {
  const sign = type === 'added' ? '+' : type === 'removed' ? '−' : '~';
  const head = `<div class="art-change ${type}">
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
    if (!hasArticles) {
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
      body += artGroup('Новые статьи', added.map((a) => articleRow(a, 'added')).join(''), added.length, collapseGroups);
    }
    if (removed.length) {
      body += artGroup('Удалённые статьи', removed.map((a) => articleRow(a, 'removed')).join(''), removed.length, collapseGroups);
    }
    if (changed.length) {
      const rows = changed.map((a) => `${articleRow(a, 'changed')}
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

function renderCommit(c) {
  histTitle.textContent = cleanMessage(c.message).split('\n')[0] || `Изменение от ${fmtDate(c.date)}`;
  histMeta.innerHTML = [
    c.date ? `${escHtml(dayLabel(c.date))}, ${escHtml(timeLabel(c.date))}` : '',
    c.author ? escHtml(c.author) : '',
  ].filter(Boolean).join(' · ');

  const changes = Array.isArray(c.lawChanges) ? c.lawChanges : [];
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

  histBody.innerHTML = `${summary}
    ${c.changesError ? `<div class="law-note warn">Не удалось полностью разобрать изменения: ${escHtml(c.changesError)}</div>` : ''}
    ${lawCards || '<div class="empty">В этом обновлении нет изменений законов и правил.</div>'}`;
  histScroll.scrollTop = 0;
}

async function openCommit(c, index) {
  if (index != null) setActive(index);
  histSelected = c;
  welcome.hidden = true;
  docView.hidden = true;
  historyView.hidden = false;
  histTitle.textContent = cleanMessage(c.message).split('\n')[0] || `Изменение от ${fmtDate(c.date)}`;
  histMeta.textContent = `${dayLabel(c.date)}, ${timeLabel(c.date)} · сравниваю статьи…`;
  histBody.innerHTML = '<div class="empty">Загружаю и сравниваю версии законов…</div>';
  if (commitCache.has(c.sha)) {
    renderCommit(commitCache.get(c.sha));
    return;
  }
  const res = await api.lawCommit(c.sha);
  if (!histSelected || histSelected.sha !== c.sha) return;
  if (!res || !res.ok) {
    histBody.innerHTML = `<div class="empty">Не удалось загрузить изменения: ${escHtml((res && res.error) || 'ошибка')}</div>`;
    return;
  }
  commitCache.set(c.sha, res.commit);
  renderCommit(res.commit);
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
    setStatus();
    if (res.upToDate) {
      toast('Законка уже актуальна');
      return;
    }
    if (query.trim() && mode !== 'history') doSearch(query);
    else if (mode !== 'history') renderBrowse();
    historyLoaded = false;
    toast(`Законка обновлена: ${INFO.count} документов`);
  } catch (e) {
    toast('Не удалось обновить: ' + updateErrorText(e.message || e));
  } finally {
    setUpdateBusy(false);
  }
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

function renderBrowse() {
  const isRules = mode === 'rules';
  const pool = DOCS.filter((d) => (isRules ? d.kind === 'rules' : d.kind !== 'rules'));
  listCount.textContent = pool.length + ' док.';
  results = [];
  active = 0;
  listEl.innerHTML = '';

  const groups = isRules
    ? RULE_SECTIONS.map((s) => [s, s]).concat([['', 'Прочее']])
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
      row.innerHTML = `
        <div class="doc-ico">${isRules ? 'П' : kindOf(d.title) === 'Кодекс' ? 'К' : kindOf(d.title) === 'Конституция' ? '§' : 'З'}</div>
        <div class="doc-name">${escHtml(d.title)}</div>
        <div class="doc-kind">${escHtml(isRules ? d.section || 'Правила' : kindOf(d.title))}</div>`;
      row.addEventListener('click', () => openDoc(d.id, null));
      listEl.appendChild(row);
    }
  }
  selectRow(0);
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
  api.search(q, { kind: mode === 'rules' ? 'rules' : 'laws' }).then((res) => {
    if (seq !== searchSeq) return;
    results = res.results || [];
    active = 0;
    renderResults(res);
  });
}

function starsText(n) {
  return '★'.repeat(n) + '☆'.repeat(Math.max(0, 5 - n));
}

const BAN_YEARS = [0, 5, 10, 15, 20, 27];

function clipLine(s, max = 58) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, '') + '…' : t;
}

function penChips(r) {
  const chips = [];
  const puns = r.punishments && r.punishments.length ? r.punishments : r.punishment ? [r.punishment] : [];
  puns.forEach((p) => chips.push(`<span class="pen-chip">${escHtml(clipLine(p, 64))}</span>`));
  if (r.fine && !(r.punishment || '').includes(r.fine)) chips.push(`<span class="pen-chip fine">${escHtml(r.fine)}</span>`);
  if (r.term) chips.push(`<span class="pen-chip term">≈ ${escHtml(r.term.text)}</span>`);
  if (r.stars) chips.push(`<span class="pen-chip ban">${escHtml(starsText(r.stars))} запрет ${BAN_YEARS[r.stars] || '—'} лет</span>`);
  return chips.length ? `<div class="res-pen">${chips.join('')}</div>` : '';
}

function docBadge(docLike) {
  const code = String((docLike && docLike.code) || '');
  if (docLike && (docLike.kind === 'rules' || docLike.docKind === 'rules')) {
    return { text: code || 'ПРВ', cls: 'rules' };
  }
  return { text: code || 'Закон', cls: (code || 'Закон').toLowerCase() };
}

function lawArticleCard(doc, a) {
  const num = String(a.num || '');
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
  return `<section class="law-article" data-num="${escHtml(num)}">
    <div class="law-art-top">
      <span class="code-badge code-${escHtml(badge.cls)}">${escHtml(badge.text)}</span>
      <span class="art-num">ст. ${escHtml(num)}</span>
      ${a.stars ? `<span class="res-stars">${escHtml(starsText(a.stars))}</span>` : ''}
    </div>
    <h3 class="law-art-title">${escHtml(title)}</h3>
    ${penChips(a)}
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
    showWelcome();
    return;
  }

  results.forEach((r, i) => {
    const card = document.createElement('div');
    card.className = 'card';
    card.dataset.i = String(i);
    card.style.setProperty('--i', String(Math.min(i, 8)));
    const artBit = r.num ? `<span class="res-num">ст. ${escHtml(r.num)}</span>` : '';
    const starBit = r.stars ? `<span class="res-stars" title="${r.stars} звёзд · запрет на госслужбу ${BAN_YEARS[r.stars] || '—'} лет (${r.banDays || 0} дн.)">${escHtml(starsText(r.stars))}</span>` : '';
    const snipKey = normalizeText(r.snippet || '').replace(/[^a-zа-я0-9]/g, '').slice(0, 34);
    const titleKey = normalizeText(r.title || '').replace(/[^a-zа-я0-9]/g, '').slice(0, 34);
    const punKey = normalizeText(r.punishment || '').replace(/[^a-zа-я0-9]/g, '').slice(0, 40);
    const snipFlat = normalizeText(r.snippet || '').replace(/[^a-zа-я0-9]/g, '');
    const dupPun = punKey && snipFlat && (snipFlat.includes(punKey) || punKey.includes(snipFlat));
    const showSnip = r.snippet && !dupPun && !(snipKey && titleKey && (snipKey.startsWith(titleKey) || titleKey.startsWith(snipKey)));
    const badge = docBadge(r);
    card.innerHTML = `
      <div class="res-top">
        <span class="code-badge code-${escHtml(badge.cls)}">${escHtml(badge.text)}</span>
        ${artBit}
        ${starBit}
      </div>
      <div class="res-title">${escHtml(r.title)}</div>
      ${penChips(r)}
      ${showSnip ? `<div class="res-snip">${escHtml(r.snippet)}</div>` : ''}
      <div class="res-foot">
        <span>${escHtml(r.docKind === 'rules' && r.section ? r.section : r.docTitle)}</span>
        ${r.chapter ? `<span class="res-chapter">${escHtml(r.chapter)}</span>` : ''}
      </div>`;
    card.addEventListener('click', () => {
      setActive(i);
      openResult(r);
    });
    listEl.appendChild(card);
  });

  showWelcome();
  setActive(0);
}

function openResult(r) {
  if (r && r.num) openArticle(r.docId, r.num);
  else if (r) openDoc(r.docId, null);
}

/* ------------------------------ selection -------------------------------- */

function items() {
  return Array.from(listEl.querySelectorAll('.card, .doc-row, .hist-card'));
}

function selectRow(i) {
  const rows = browseRows();
  const el = rows[i];
  listEl.querySelectorAll('.active').forEach((x) => x.classList.remove('active'));
  if (el) {
    el.classList.add('active');
    el.scrollIntoView({ block: 'nearest' });
  }
}

function setActive(i) {
  const els = items();
  if (!els.length) return;
  active = Math.max(0, Math.min(els.length - 1, i));
  els.forEach((el, idx) => el.classList.toggle('active', idx === active));
  els[active].scrollIntoView({ block: 'nearest' });
}

function moveActive(delta) {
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
    const c = commits[active];
    if (c) openCommit(c, active);
    return;
  }
  if (!docView.hidden) return;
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

function showWelcome() {
  welcome.hidden = false;
  docView.hidden = true;
  historyView.hidden = true;
  wikiView.hidden = true;
  inLawBtn.hidden = true;
  currentDoc = null;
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

async function openArticle(id, num) {
  const data = await api.getArticle(id, num);
  if (!data) return;
  const { doc, article, html } = data;
  currentDoc = { id: doc.id, docTitle: doc.title, title: `${doc.title} — Статья ${article.num}`, url: doc.url, article };
  inLawBtn.hidden = false;
  docTitle.textContent = article.title || `Статья ${article.num}`;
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
  const puns = article.punishments && article.punishments.length ? article.punishments : article.punishment ? [article.punishment] : [];
  if (puns.length) {
    blocks.push(`<div class="art-row punish">
      <span class="art-label">Наказание${puns.length > 1 ? 'я' : ''}</span>
      ${puns.map((p) => `<div class="art-value pun-item">${escHtml(p)}</div>`).join('')}
      ${article.term ? `<div class="art-hint">≈ ${escHtml(article.term.text)} реального времени${article.term.source ? ` (${escHtml(article.term.source)})` : ''}</div>` : ''}
    </div>`);
  }
  if (article.fine && !(article.punishment || '').includes(article.fine)) {
    blocks.push(`<div class="art-row fine">
      <span class="art-label">Штраф</span>
      <div class="art-value">${escHtml(article.fine)}</div>
    </div>`);
  }
  if (article.stars) {
    const rule = article.starRule || {};
    blocks.push(`<div class="art-row stars">
      <span class="art-label">Запрет на госслужбу</span>
      <div class="art-value"><span class="star-line">${escHtml(starsText(article.stars))}</span> ${article.stars} из 5</div>
      <div class="art-hint">Срок запрета: ${rule.banYears || '—'} лет${rule.banDays ? ` (${rule.banDays} дн.)` : ''}</div>
    </div>`);
  }

  const head = `<div class="art-head">
    <div class="art-badges">
      <span class="code-badge code-${escHtml(badge.cls)}">${escHtml(badge.text)}</span>
      <span class="art-num">Статья ${escHtml(article.num)}</span>
      ${article.tag ? `<span class="art-tag">${escHtml(article.tag)}</span>` : ''}
    </div>
    ${article.chapter ? `<div class="art-chapter">${escHtml(article.chapter)}</div>` : ''}
    ${blocks.length ? `<div class="art-blocks">${blocks.join('')}</div>` : ''}
  </div>`;

  docBody.innerHTML = head + (html ? `<div class="art-text markdown">${html}</div>` : '');
  decorateNotes(docBody);
  docScroll.scrollTop = 0;
  welcome.hidden = true;
  historyView.hidden = true;
  wikiView.hidden = true;
  docView.hidden = false;
  await new Promise((r) => requestAnimationFrame(r));

  const tokens = queryTokens(query);
  if (tokens.length) highlight(docBody, tokens);
  qInput.focus();
}

async function openDoc(id, article) {
  const doc = await api.getDoc(id);
  if (!doc) return;
  currentDoc = { ...doc, article: article || null };
  inLawBtn.hidden = true;
  docTitle.textContent = doc.title;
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
  docBody.innerHTML = doc.articles && doc.articles.length ? lawDocHtml(doc) : doc.html;
  decorateNotes(docBody);
  docScroll.scrollTop = 0;
  welcome.hidden = true;
  historyView.hidden = true;
  wikiView.hidden = true;
  docView.hidden = false;
  await new Promise((r) => requestAnimationFrame(r));

  const tokens = queryTokens(query);
  let marks = 0;
  if (tokens.length) marks = highlight(docBody, tokens);

  if (article) {
    const target = jumpToArticle(docBody, article);
    if (!target && marks) docBody.querySelector('mark')?.scrollIntoView({ block: 'center' });
  } else if (marks) {
    docBody.querySelector('mark')?.scrollIntoView({ block: 'center' });
  }

  qInput.focus();
}

function highlight(root, tokens) {
  if (!tokens.length) return 0;
  const re = new RegExp('(?<![\\p{L}\\p{N}])(' + tokens.map(escRe).join('|') + ')', 'giu');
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

function jumpToArticle(root, article) {
  const direct = root.querySelector(`[data-num="${String(article).replace(/"/g, '')}"]`);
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
  hotkeyInput.value = SETTINGS.hotkey;
  hotkeyError.hidden = true;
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
  settingsPop.hidden = true;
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
    pinBtn.classList.toggle('active', SETTINGS.pinOnBlur);
  });
});

pinBtn.addEventListener('click', () => {
  api.setSettings({ pinOnBlur: !SETTINGS.pinOnBlur }).then((res) => {
    SETTINGS = res.settings;
    pinBtn.classList.toggle('active', SETTINGS.pinOnBlur);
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
    } else {
      api.hide();
    }
  }
});

$('clearBtn').addEventListener('click', () => {
  qInput.value = '';
  $('clearBtn').hidden = true;
  doSearch('');
  qInput.focus();
});

document.querySelectorAll('#exampleChips button').forEach((b) => {
  b.addEventListener('click', () => {
    qInput.value = b.dataset.q;
    $('clearBtn').hidden = false;
    doSearch(b.dataset.q);
    qInput.focus();
  });
});

$('backBtn').addEventListener('click', backToList);
$('closeBtn').addEventListener('click', () => api.hide());
$('settingsBtn').addEventListener('click', () => {
  if (settingsPop.hidden) openSettings();
  else closeSettings();
});
$('closeSettings').addEventListener('click', closeSettings);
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
  const b = e.target.closest('.law-open');
  if (!b) return;
  const doc = DOCS.find((d) => d.file && d.file === b.dataset.file);
  if (doc) openDoc(doc.id, null);
});
$('inLawBtn').addEventListener('click', () => {
  if (currentDoc && currentDoc.id && currentDoc.article) {
    openDoc(currentDoc.id, currentDoc.article.num);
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
    qInput.focus();
    qInput.select();
    return;
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!docView.hidden || !historyView.hidden || !wikiView.hidden) return;
    e.preventDefault();
    moveActive(e.key === 'ArrowDown' ? 1 : -1);
    return;
  }
  if (e.key === 'Enter' && document.activeElement !== qInput) {
    if (!wikiView.hidden) return;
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
  pinBtn.classList.toggle('active', s.pinOnBlur);
  pinCheck.checked = s.pinOnBlur;
  const auc = $('autoUpdateCheck');
  if (auc) auc.checked = s.checkUpdates !== false;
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

/* ---------------------------------- init --------------------------------- */

async function init() {
  const state = await api.getState();
  DOCS = state.docs || [];
  INFO = state.info || { count: DOCS.length, updated: '' };
  SETTINGS = state.settings || SETTINGS;
  setHotkeyLabels();
  applyAppearance();
  pinBtn.classList.toggle('active', SETTINGS.pinOnBlur);
  pinCheck.checked = SETTINGS.pinOnBlur;
  const aucInit = $('autoUpdateCheck');
  if (aucInit) aucInit.checked = SETTINGS.checkUpdates !== false;
  setStatus();
  loadAuthor();
  applyTabUi();
  renderBrowse();
  qInput.focus();
}

init();
