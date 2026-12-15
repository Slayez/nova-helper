const api = window.law;

const $ = (id) => document.getElementById(id);
const qInput = $('q');
const listEl = $('list');
const listTitle = $('listTitle');
const listCount = $('listCount');
const welcome = $('welcome');
const docView = $('docView');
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
const toastEl = $('toast');
const AUTHOR_ID = '327456868844699649';
const AUTHOR_FALLBACK = { name: 'Slayez', username: 'slayez_ru', avatar: 'assets/author.png' };

let DOCS = [];
let INFO = { count: 0, updated: '' };
let SETTINGS = { hotkey: 'Alt+Q', pinOnBlur: false };
let results = [];
let query = '';
let active = 0;
let currentDoc = null;
let searchSeq = 0;
let debounce = null;
let toastTimer = null;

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

function toast(text) {
  toastEl.textContent = text;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.hidden = true), 1700);
}

function setStatus() {
  const parts = [];
  parts.push(`${INFO.count} документов`);
  if (INFO.updated) parts.push(`обновлено ${INFO.updated}`);
  parts.push('поиск офлайн');
  statusEl.textContent = parts.join(' · ');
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
  $('welcomeHotkey').textContent = SETTINGS.hotkey;
  hotkeyInput.value = SETTINGS.hotkey;
}

/* --------------------------------- browse -------------------------------- */

function renderBrowse() {
  listTitle.textContent = 'Законодательная база';
  listCount.textContent = DOCS.length + ' док.';
  results = [];
  active = 0;
  listEl.innerHTML = '';

  const groups = [
    ['Конституция', 'Конституция'],
    ['Кодекс', 'Кодексы'],
    ['Закон', 'Законы'],
    ['Положение', 'Положения'],
  ];

  for (const [kind, label] of groups) {
    const items = DOCS.filter((d) => kindOf(d.title) === kind).sort((a, b) => a.title.localeCompare(b.title, 'ru'));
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
        <div class="doc-ico">${kindOf(d.title) === 'Кодекс' ? 'К' : kindOf(d.title) === 'Конституция' ? '§' : 'З'}</div>
        <div class="doc-name">${escHtml(d.title)}</div>
        <div class="doc-kind">${escHtml(kindOf(d.title))}</div>`;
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
  api.search(q).then((res) => {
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
  if (r.punishment && !(r.fine && r.punishment.includes(r.fine))) {
    chips.push(`<span class="pen-chip">${escHtml(clipLine(r.punishment))}</span>`);
  }
  if (r.fine) chips.push(`<span class="pen-chip fine">${escHtml(r.fine)}</span>`);
  if (r.term) chips.push(`<span class="pen-chip term">≈ ${escHtml(r.term.text)}</span>`);
  if (r.stars) chips.push(`<span class="pen-chip ban">${escHtml(starsText(r.stars))} запрет ${BAN_YEARS[r.stars] || '—'} лет</span>`);
  return chips.length ? `<div class="res-pen">${chips.join('')}</div>` : '';
}

function renderResults(res) {
  listTitle.textContent = 'Результаты поиска';
  listCount.textContent = res.total ? res.total + ' найдено' : 'ничего';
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
    const artBit = r.num ? `<span class="res-num">ст. ${escHtml(r.num)}</span>` : '';
    const starBit = r.stars ? `<span class="res-stars" title="${r.stars} звёзд · запрет на госслужбу ${BAN_YEARS[r.stars] || '—'} лет (${r.banDays || 0} дн.)">${escHtml(starsText(r.stars))}</span>` : '';
    const snipKey = normalizeText(r.snippet || '').replace(/[^a-zа-я0-9]/g, '').slice(0, 34);
    const titleKey = normalizeText(r.title || '').replace(/[^a-zа-я0-9]/g, '').slice(0, 34);
    const punKey = normalizeText(r.punishment || '').replace(/[^a-zа-я0-9]/g, '').slice(0, 40);
    const snipFlat = normalizeText(r.snippet || '').replace(/[^a-zа-я0-9]/g, '');
    const dupPun = punKey && snipFlat && (snipFlat.includes(punKey) || punKey.includes(snipFlat));
    const showSnip = r.snippet && !dupPun && !(snipKey && titleKey && (snipKey.startsWith(titleKey) || titleKey.startsWith(snipKey)));
    card.innerHTML = `
      <div class="res-top">
        <span class="code-badge code-${escHtml((r.code || '').toLowerCase())}">${escHtml(r.code || 'Закон')}</span>
        ${artBit}
        ${starBit}
      </div>
      <div class="res-title">${escHtml(r.title)}</div>
      ${penChips(r)}
      ${showSnip ? `<div class="res-snip">${escHtml(r.snippet)}</div>` : ''}
      <div class="res-foot">
        <span>${escHtml(r.docTitle)}</span>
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
  return Array.from(listEl.querySelectorAll('.card, .doc-row'));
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
  if (docView.hidden === false) {
    docScroll.scrollBy({ top: delta * 80, behavior: 'auto' });
    return;
  }
  const els = items();
  if (!els.length) return;
  setActive(active + delta);
}

function openActive() {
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
  currentDoc = null;
}

async function openArticle(id, num) {
  const data = await api.getArticle(id, num);
  if (!data) return;
  const { doc, article, html } = data;
  currentDoc = { title: `${doc.title} — Статья ${article.num}`, url: doc.url, article };
  docTitle.textContent = article.title || `Статья ${article.num}`;
  docMeta.innerHTML = [
    `<span class="meta-code">${escHtml(doc.code)}</span>`,
    `Статья ${escHtml(article.num)}`,
    doc.date ? escHtml(fmtDate(doc.date)) : '',
    `<a href="#" data-url="${escHtml(doc.url)}">Открыть на форуме ↗</a>`,
  ].filter(Boolean).join(' · ');
  docMeta.querySelector('a').addEventListener('click', (e) => {
    e.preventDefault();
    api.openUrl(doc.url);
  });

  const blocks = [];
  if (article.punishment) {
    blocks.push(`<div class="art-row punish">
      <span class="art-label">Наказание</span>
      <div class="art-value">${escHtml(article.punishment)}</div>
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
      <span class="code-badge code-${escHtml((doc.code || '').toLowerCase())}">${escHtml(doc.code)}</span>
      <span class="art-num">Статья ${escHtml(article.num)}</span>
      ${article.tag ? `<span class="art-tag">${escHtml(article.tag)}</span>` : ''}
    </div>
    ${article.chapter ? `<div class="art-chapter">${escHtml(article.chapter)}</div>` : ''}
    ${blocks.length ? `<div class="art-blocks">${blocks.join('')}</div>` : ''}
  </div>`;

  docBody.innerHTML = head + (html ? `<div class="art-text markdown">${html}</div>` : '');
  docScroll.scrollTop = 0;
  welcome.hidden = true;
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
  docTitle.textContent = doc.title;
  docMeta.innerHTML = [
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
  docBody.innerHTML = doc.html;
  docScroll.scrollTop = 0;
  welcome.hidden = true;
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
$('settingsBtn').addEventListener('click', () => (settingsPop.hidden ? openSettings() : closeSettings()));
$('closeSettings').addEventListener('click', closeSettings);
$('quitBtn').addEventListener('click', () => api.quit());
$('authorDm').addEventListener('click', () => api.openUrl(`https://discord.com/users/${AUTHOR_ID}`));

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
    if (!docView.hidden) return;
    e.preventDefault();
    moveActive(e.key === 'ArrowDown' ? 1 : -1);
    return;
  }
  if (e.key === 'Enter' && document.activeElement !== qInput) {
    e.preventDefault();
    openActive();
    return;
  }
  if (e.key === 'PageDown' || e.key === 'PageUp') {
    if (!docView.hidden) docScroll.scrollBy({ top: (e.key === 'PageDown' ? 1 : -1) * docScroll.clientHeight * 0.85 });
  }
});

listEl.addEventListener('click', (e) => {
  if (e.target.closest('.card') || e.target.closest('.doc-row')) return;
});

api.onShown(() => {
  setTimeout(() => {
    qInput.focus();
    qInput.select();
  }, 30);
});

api.onSettings((s) => {
  SETTINGS = s;
  setHotkeyLabels();
  pinBtn.classList.toggle('active', s.pinOnBlur);
  pinCheck.checked = s.pinOnBlur;
});

/* ---------------------------------- init --------------------------------- */

async function init() {
  const state = await api.getState();
  DOCS = state.docs || [];
  INFO = state.info || { count: DOCS.length, updated: '' };
  SETTINGS = state.settings || SETTINGS;
  setHotkeyLabels();
  pinBtn.classList.toggle('active', SETTINGS.pinOnBlur);
  pinCheck.checked = SETTINGS.pinOnBlur;
  setStatus();
  loadAuthor();
  $('welcomeSub').textContent = `${INFO.count} документов Конгресса и Правительства San Andreas — всё ищется локально и мгновенно.`;
  renderBrowse();
  qInput.focus();
}

init();
