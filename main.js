const { app, BrowserWindow, globalShortcut, ipcMain, screen, shell, Tray, Menu, clipboard, nativeImage, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const law = require('./lib/law-parser');
const lawsUpdate = require('./lib/laws-update');
const appUpdate = require('./lib/app-update');
const { getServer, normalizeServerId, publicServers, SERVER_ORDER } = require('./lib/servers');
const { spawn } = require('child_process');

const WIN_W = 1180;
const WIN_H = 760;
const MIN_W = 900;
const MIN_H = 520;
const FALLBACK_HOTKEYS = ['Alt+Q', 'Ctrl+Shift+Space', 'Ctrl+Alt+H'];

const DEFAULTS = { hotkey: 'Alt+Q', pinOnBlur: false, firstRun: true, opacity: 0.96, theme: 'nova', checkUpdates: true, server: 'nova-sa' };
let appUpdateCache = null;
let settings = { ...DEFAULTS };
let win = null;
let tray = null;
let marked = null;
let docs = [];
let visible = false;
let quitting = false;
let zoom = 1;
let blurTimer = null;

/* ------------------------------- settings ------------------------------- */

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}
function loadSettings() {
  try {
    settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsPath(), 'utf8')) };
  } catch {
    settings = { ...DEFAULTS };
  }
}
function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2));
  } catch {}
}

/* --------------------------------- data --------------------------------- */

const DATA_DIR = path.join(__dirname, 'data');
let dataVersion = '';
let dataSource = 'bundled';

function activeServer() {
  return normalizeServerId(settings.server);
}

function cacheBundlePath(server = activeServer()) {
  return path.join(app.getPath('userData'), 'laws', server, 'bundle.json');
}

function bundledBundlePath(server = activeServer()) {
  const s = getServer(server);
  return path.join(__dirname, s.dataDir, 'bundle.json');
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function normalize(s) {
  return s.toLowerCase().replace(/ё/g, 'е').replace(/\u00a0/g, ' ').replace(/\u200b/g, '');
}

function loadBundleFromDisk(server = activeServer()) {
  let bundled = null;
  let cached = null;
  try { const candidate = readJson(bundledBundlePath(server)); lawsUpdate.validateBundle(candidate, server); bundled = candidate; } catch {}
  try { const candidate = readJson(cacheBundlePath(server)); lawsUpdate.validateBundle(candidate, server); cached = candidate; } catch {}
  const bt = bundled ? Date.parse(bundled.generatedAt) : 0;
  const ct = cached ? Date.parse(cached.generatedAt) : 0;
  if (cached && ct >= bt) return { bundle: cached, source: 'github' };
  if (bundled) return { bundle: bundled, source: 'bundled' };
  if (cached) return { bundle: cached, source: 'github' };
  throw new Error(`Не найдена база законов (${getServer(server).label})`);
}

function buildDoc(m, server = activeServer()) {
  const id = getServer(server).id;
  const isRules = m.kind === 'rules';
  let rawMd = m.markdown || '';
  // The parser distinguishes amendment notices from substantive later posts.
  const parsed = law.parseDocument(stripHeader(rawMd, m.posts), { ...m, server: id });
  const body = parsed.fullText;
  const code = isRules
    ? { code: law.rulesCode(m.title, m.id), label: m.section || 'Правила проекта', order: 30 }
    : law.codeFor(m.title);
  const articles = parsed.articles.map((a) => ({
    ...a,
    normText: law.normalize(`${code.code} ${a.title} ${a.chapter} ${a.text}`),
    normTitle: law.normalize(a.title),
  }));
  const byStart = [...articles].sort((a, b) => a.start - b.start);
  const postDates = [...String(m.markdown || '').matchAll(/\((\d{4}-\d{2}-\d{2}T[^)]+)\)/g)].map((x) => x[1]);
  const publishedAt = postDates[0] || m.date || '';
  const revisedAt = postDates.length ? postDates[postDates.length - 1] : m.date || '';
  return {
    id: m.id,
    kind: m.kind === 'rules' ? 'rules' : 'laws',
    section: m.section || '',
    title: m.title,
    file: m.file,
    code: code.code,
    codeLabel: code.label,
    codeOrder: code.order,
    url: m.url,
    author: m.author,
    date: m.date,
    publishedAt,
    revisedAt,
    changed: Boolean(publishedAt && revisedAt && revisedAt !== publishedAt),
    status: 'current',
    statusLabel: 'Действует',
    forum: m.forum,
    chars: m.chars,
    body,
    intro: parsed.intro,
    notes: parsed.notes || '',
    normTitle: normalize(m.title),
    normBody: normalize(`${body}\n${parsed.notes || ''}`),
    articles,
    articlesByStart: byStart,
  };
}

/* Единая таксономия документов: документ = правовой документ или правило;
   правовой документ делится на конституцию, кодексы, законы и положения. */
function docType(doc) {
  if (!doc) return 'law';
  if (doc.kind === 'rules') return 'rules';
  if (doc.code === 'КС') return 'constitution';
  if (doc.code === 'ПЛ' || /^положение/i.test(doc.title || '')) return 'provision';
  if (doc.code && doc.code !== 'Закон') return 'code';
  return 'law';
}

function docTypeLabel(doc) {
  return {
    rules: 'Правила',
    constitution: 'Конституция',
    code: doc.codeLabel || 'Кодекс',
    provision: 'Положение',
    law: 'Закон',
  }[docType(doc)];
}

function countsInfo() {
  const legal = docs.filter((d) => d.kind !== 'rules');
  return {
    documents: docs.length,
    legal: legal.length,
    rules: docs.length - legal.length,
    constitution: legal.filter((d) => docType(d) === 'constitution').length,
    codes: legal.filter((d) => docType(d) === 'code').length,
    laws: legal.filter((d) => docType(d) === 'law').length,
    provisions: legal.filter((d) => docType(d) === 'provision').length,
    articles: docs.reduce((n, d) => n + (d.articles ? d.articles.length : 0), 0),
  };
}

/* ----------------------- fuzzy (опечатки) ----------------------- */
/* Словарь строится из уже загруженных текстов документов — без заранее
   вбитых слов. Кандидаты выбираются по дистанции Дамерау–Левенштейна
   (допустимо 1 правка, для длинных слов — 2) и частоте слова в базе. */

let fuzzyIndex = null;

function buildFuzzyIndex() {
  const freq = new Map();
  const addText = (text) => {
    if (!text) return;
    const toks = String(text).toLowerCase().replace(/ё/g, 'е').match(/[\p{L}]{4,}/gu) || [];
    for (const t of toks) freq.set(t, (freq.get(t) || 0) + 1);
  };
  for (const d of docs) {
    addText(d.normTitle);
    addText(d.intro);
    for (const a of d.articles) addText(a.normText);
  }
  fuzzyIndex = { freq };
}

function editDistance(a, b) {
  // Общий префикс/суффикс срезаем — DP остаётся только на различающейся части.
  let start = 0;
  const minLen = Math.min(a.length, b.length);
  while (start < minLen && a[start] === b[start]) start++;
  let aEnd = a.length, bEnd = b.length;
  while (aEnd > start && bEnd > start && a[aEnd - 1] === b[bEnd - 1]) { aEnd--; bEnd--; }
  const al = aEnd - start, bl = bEnd - start;
  if (Math.abs(al - bl) > 2) return 99;
  const d = Array.from({ length: al + 1 }, () => new Array(bl + 1).fill(0));
  for (let i = 0; i <= al; i++) d[i][0] = i;
  for (let j = 0; j <= bl; j++) d[0][j] = j;
  for (let i = 1; i <= al; i++) {
    for (let j = 1; j <= bl; j++) {
      const ca = a[start + i - 1], cb = b[start + j - 1];
      const cost = ca === cb ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && ca === b[start + j - 2] && a[start + i - 2] === cb) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[al][bl];
}

function fuzzyCorrect(token) {
  if (!fuzzyIndex) return null;
  if (!/^[\p{L}]{4,}$/u.test(token)) return null;
  const { freq } = fuzzyIndex;
  if (freq.has(token)) return null;
  const maxDist = token.length >= 7 ? 2 : 1;
  // Словарь из текстов базы невелик (десятки тысяч слов), поэтому сканируем
  // напрямую с отсечкой по длине — надёжнее индекса удалений.
  let best = null;
  for (const [w, f] of freq) {
    if (Math.abs(w.length - token.length) > maxDist) continue;
    if (!(f >= 2 || token.length >= 6)) continue;
    const dist = editDistance(token, w);
    if (dist > maxDist) continue;
    if (!(f >= 2 || (dist === 1 && token.length >= 6 && f >= 1))) continue;
    if (!best || dist < best.dist || (dist === best.dist && f > best.f)) best = { w, dist, f };
  }
  return best ? best.w : null;
}

function applyBundle(bundle, source, server = activeServer()) {
  lawsUpdate.validateBundle(bundle, server);
  docs = bundle.docs.map((m) => buildDoc(m, server));
  dataVersion = bundle.generatedAt;
  dataSource = source;
  buildFuzzyIndex();
}

function loadDocs(server = activeServer()) {
  const { bundle, source } = loadBundleFromDisk(server);
  applyBundle(bundle, source, server);
}

function saveCachedBundle(bundle, server = activeServer()) {
  const file = cacheBundlePath(server);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(bundle), 'utf8');
  try {
    fs.renameSync(tmp, file);
  } catch {
    fs.copyFileSync(tmp, file);
    try { fs.unlinkSync(tmp); } catch {}
  }
}


function stripHeader(md, posts) {
  let body = md
    .replace(/^# [^\n]*\r?\n\r?\n- Источник:[\s\S]*?\r?\n---\r?\n\r?\n/, '')
    .replace(/\r\n/g, '\n');
  if (Number(posts) === 1) {
    body = body.replace(/^## [^\n]*\n\n/, '');
  } else {
    body = body.replace(/^## (.+?) \((\d{4})-(\d{2})-(\d{2})T[^)]*\)$/gm, (_m, name, y, mo, d) => `#### Пост · ${name} · ${d}.${mo}.${y}`);
  }
  return body;
}

function findArticles(normBody) {
  const out = [];
  const re = /статья\s+(\d+(?:\.\d+)*)|\*\*(\d+(?:\.\d+)+)\.?\*\*/g;
  let m;
  while ((m = re.exec(normBody))) out.push({ num: m[1] || m[2], start: m.index });
  return out;
}

function articleAt(doc, offset) {
  const a = doc.articlesByStart || [];
  let res = null;
  for (const art of a) {
    if (art.start <= offset) res = art;
    else break;
  }
  return res ? res.num : null;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countStarts(text, token) {
  const re = new RegExp('(^|[^\\p{L}\\p{N}])' + escapeRe(token), 'gu');
  let n = 0;
  while (re.exec(text)) n++;
  return n;
}

function collectOffsets(text, token, limit = 200) {
  const out = [];
  const re = new RegExp('(^|[^\\p{L}\\p{N}])(' + escapeRe(token) + ')', 'gu');
  let m;
  while ((m = re.exec(text)) && out.length < limit) {
    out.push(m.index + m[1].length);
    re.lastIndex = m.index + m[1].length + 1;
  }
  return out;
}

function cleanSnippet(s) {
  return s
    .replace(/[*_`>#]+/g, '')
    .replace(/\\/g, '')
    .replace(/Пост · .+? · \d{2}\.\d{2}\.\d{4}\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function clipText(s, max = 260) {
  const t = cleanSnippet(String(s || ''));
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  return (sp > 40 ? cut.slice(0, sp) : cut).replace(/[,;:.\s]+$/, '') + '…';
}

function numericCompare(a, b) {
  const an = String(a || '').split('.').map(Number);
  const bn = String(b || '').split('.').map(Number);
  for (let i = 0; i < Math.max(an.length, bn.length); i++) {
    const d = (an[i] || 0) - (bn[i] || 0);
    if (d) return d;
  }
  return 0;
}

function snippetFromText(text, idx, before = 110, after = 220) {
  let start = Math.max(0, idx - before);
  let end = Math.min(text.length, idx + after);
  if (start > 0) {
    const sp = text.indexOf(' ', start);
    if (sp > 0 && sp < idx) start = sp + 1;
  }
  if (end < text.length) {
    const sp = text.lastIndexOf(' ', end);
    if (sp > idx) end = sp;
  }
  return (start > 0 ? '… ' : '') + cleanSnippet(text.slice(start, end)) + (end < text.length ? ' …' : '');
}

function firstMatchIndex(text, q) {
  const low = law.normalize(text);
  let idx = -1;
  const consider = (i) => {
    if (i >= 0 && (idx < 0 || i < idx)) idx = i;
  };
  for (const ph of (q && q.phrases) || []) consider(findPhraseIndex(low, ph));
  for (const g of (q && q.tokens) || []) {
    for (const v of g.variants || []) consider(low.indexOf(v));
  }
  if (q && q.phrase && q.re) {
    q.re.lastIndex = 0;
    const m = q.re.exec(low);
    if (m) consider(m.index);
  }
  return idx;
}

function articleSnippet(art, q, artQ) {
  if (artQ) return clipText(art.punishment || art.text || art.title, 240);
  const text = art.text || '';
  const idx = firstMatchIndex(text, q);
  if (idx < 0) return clipText(art.punishment || text, 240);
  return snippetFromText(text, idx, 35, 210);
}

function articleResult(doc, art, score, q, artQ) {
  return {
    kind: 'article',
    docKind: doc.kind,
    docType: docType(doc),
    section: doc.section,
    docId: doc.id,
    docTitle: doc.title,
    code: doc.code,
    codeLabel: doc.codeLabel,
    codeOrder: doc.codeOrder,
    url: doc.url,
    date: doc.date,
    num: art.num,
    articleId: art.id,
    id: art.id,
    status: art.status || 'current',
    punitive: Boolean(art.punitive),
    requiresPart: Boolean(art.requiresPart),
    fineRange: art.fineRange || null,
    source: art.source || '',
    title: art.title,
    chapter: art.chapter,
    articleSection: art.section || '',
    tag: art.tag,
    stars: art.stars,
    banDays: art.banDays,
    punishment: art.punishment,
    punishments: art.punishments && art.punishments.length ? art.punishments : art.punishment ? [art.punishment] : [],
    fine: art.fine,
    term: art.term,
    sentence: art.sentence,
    starRule: art.starRule,
    parts: (art.parts || []).map(partPayload),
    snippet: articleSnippet(art, q, artQ),
    score,
  };
}

function snippetAround(doc, offset) {
  let start = Math.max(0, offset - 110);
  let end = Math.min(doc.body.length, offset + 220);
  if (start > 0) {
    const sp = doc.body.indexOf(' ', start);
    if (sp > 0 && sp < offset) start = sp + 1;
  }
  if (end < doc.body.length) {
    const sp = doc.body.lastIndexOf(' ', end);
    if (sp > offset) end = sp;
  }
  return (start > 0 ? '… ' : '') + cleanSnippet(doc.body.slice(start, end)) + (end < doc.body.length ? ' …' : '');
}

function normalizeArticleSeparators(s) {
  return String(s || '').replace(/(\d)\s*[/,]\s*(\d)/g, '$1.$2');
}

const TYPE_ALIASES = {
  кодекс: 'code', кодексы: 'code', code: 'code', codes: 'code',
  закон: 'law', законы: 'law', law: 'law', laws: 'law',
  положение: 'provision', положения: 'provision', provision: 'provision', provisions: 'provision',
  конституция: 'constitution', конституции: 'constitution', constitution: 'constitution',
  правила: 'rules', правило: 'rules', rules: 'rules', rule: 'rules',
};
const STATUS_ALIASES = {
  действует: 'current', действующие: 'current', current: 'current',
  изменён: 'changed', изменен: 'changed', изменённые: 'changed', changed: 'changed',
  утратил: 'repealed', утратила: 'repealed', repealed: 'repealed',
};

function collapseWs(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

function findPhraseIndex(text, phrase) {
  const p = collapseWs(phrase);
  if (!p) return -1;
  const re = new RegExp(p.split(' ').map(escapeRe).join('\\s+'));
  const m = re.exec(String(text || ''));
  return m ? m.index : -1;
}

function buildSearchQuery(query) {
  let raw = normalizeArticleSeparators(normalize(query)).trim();
  if (!raw) return null;

  let type = null;
  let status = null;
  raw = raw.replace(/\b(?:type|тип|kind)\s*:\s*([a-zа-яё]+)/g, (_m, v) => {
    type = TYPE_ALIASES[v] || type;
    return ' ';
  });
  raw = raw.replace(/\b(?:status|статус)\s*:\s*([a-zа-яё]+)/g, (_m, v) => {
    status = STATUS_ALIASES[v] || status;
    return ' ';
  });

  const pieces = [];
  const partRe = /(-)?"([^"]+)"|(-)?([^\s"]+)/g;
  let pm;
  while ((pm = partRe.exec(raw))) {
    if (pm[2] !== undefined) {
      const phrase = collapseWs(pm[2]);
      if (phrase) pieces.push({ phrase, minus: Boolean(pm[1]) });
    } else if (pm[4] && pm[4] !== '-') {
      pieces.push({ word: pm[4], minus: Boolean(pm[3]) });
    }
  }
  if (!pieces.length && !type && !status) return null;

  const tokens = [];
  const phrases = [];
  const excludeGroups = [];
  const excludePhrases = [];
  let sanctionsOnly = false;
  const positiveWords = [];

  for (const piece of pieces) {
    if (piece.phrase) {
      (piece.minus ? excludePhrases : phrases).push(piece.phrase);
      if (!piece.minus) positiveWords.push(piece.phrase);
      continue;
    }
    const words = piece.word.match(/[\p{L}\p{N}]+/gu) || [];
    for (const w of words) {
      if (!piece.minus && (w === 'санкция' || w === 'санкции' || w === 'санкцию')) {
        sanctionsOnly = true;
        continue;
      }
      if (piece.minus) {
        excludeGroups.push({ raw: w, variants: law.tokenVariants(w) });
        continue;
      }
      positiveWords.push(w);
      if (/^\d+$/.test(w)) continue;
      tokens.push({ raw: w, variants: law.tokenVariants(w) });
    }
  }

  /* Опечатки — только для обычных слов без синонимов/стемминга. */
  let fuzzy = null;
  for (const g of tokens) {
    if (g.variants.length !== 1 || g.raw.length < 4) continue;
    const to = fuzzyCorrect(g.raw);
    if (to && to !== g.raw) {
      if (!fuzzy) fuzzy = {};
      fuzzy[g.raw] = to;
      g.raw = to;
      g.variants = law.tokenVariants(to);
    }
  }

  const positiveText = positiveWords.join(' ');
  const phrase = /\d+[.,]\d+/.test(positiveText) || /статья\s*\d/.test(positiveText);
  const allTokens = positiveText.match(/[\p{L}\p{N}]+/gu) || [];
  const re = phrase && allTokens.length
    ? new RegExp(allTokens.map(escapeRe).join('[\\s.,:()\\-–—]{0,3}'), 'gu')
    : null;

  const highlightTokens = [...new Set(tokens.flatMap((g) => g.variants))];
  const highlightPhrases = [...phrases];
  const dotted = positiveText.match(/\d+(?:\.\d+)+/);
  if (dotted && !highlightPhrases.includes(dotted[0])) highlightPhrases.push(dotted[0]);

  return {
    tokens,
    phrases,
    excludeGroups,
    excludePhrases,
    type,
    status,
    sanctionsOnly,
    phrase,
    re,
    fuzzy,
    highlight: { tokens: highlightTokens, phrases: highlightPhrases },
  };
}

function countVariant(title, text, variants) {
  let bestTitle = 0;
  let bestText = 0;
  for (const v of variants || []) {
    bestTitle = Math.max(bestTitle, countStarts(title, v));
    bestText = Math.max(bestText, countStarts(text, v));
  }
  return { title: bestTitle, text: bestText };
}

function buildSearchQuery2(query, opts) {
  const q = buildSearchQuery(query);
  if (!q) return null;
  const o = opts || {};
  if (!q.type && o.type && o.type !== 'all') q.type = o.type;
  if (!q.status && o.status && o.status !== 'all') q.status = o.status;
  return q;
}

function search(query, limit = 40, kindFilter, opts) {
  const raw = String(query || '');
  const q = buildSearchQuery2(raw, opts);
  if (!q) return { query: raw, total: 0, results: [], highlight: { tokens: [], phrases: [] } };

  let pool = docs;
  if (q.type && q.type !== 'all') pool = pool.filter((d) => docType(d) === q.type);
  else if (kindFilter === 'rules') pool = pool.filter((d) => d.kind === 'rules');
  else if (kindFilter === 'laws') pool = pool.filter((d) => d.kind !== 'rules');
  if (q.status === 'current') pool = pool.filter((d) => d.status === 'current');
  else if (q.status === 'changed') pool = pool.filter((d) => d.changed);
  else if (q.status === 'repealed') pool = [];

  let artQ = law.parseArticleQuery(raw);
  if (artQ && artQ.code) {
    let codeNorm = normalize(artQ.code);
    if (codeNorm === 'коап') codeNorm = 'ак';
    if (codeNorm === 'пдд') codeNorm = 'дк';
    artQ.codeNorm = codeNorm;
    /* Код, которого нет ни в одном документе пула, — не код («глава 2» и т.п.): обычный поиск. */
    if (!pool.some((d) => normalize(d.code) === codeNorm)) artQ = null;
  }
  if (artQ) {
    const found = [];
    for (const doc of pool) {
      const codeBonus = artQ.codeNorm && normalize(doc.code) === artQ.codeNorm ? 500000 : 0;
      for (const art of doc.articles) {
        let score = 0;
        if (art.num === artQ.num) score = 100000;
        else if (artQ.prefix && art.num.startsWith(artQ.num + '.')) score = 90000;
        if (score && codeBonus) score += codeBonus;
        if (!score) continue;
        found.push(articleResult(doc, art, score, q, artQ));
      }
    }
    if (found.length) {
      found.sort((a, b) => b.score - a.score || a.codeOrder - b.codeOrder || numericCompare(a.num, b.num));
      return {
        query: raw,
        total: found.length,
        results: found.slice(0, limit),
        articleQuery: artQ.num,
        fuzzy: q.fuzzy || null,
        filters: { type: q.type || null, status: q.status || null },
        highlight: q.highlight,
      };
    }
    // Если такой статьи нет — обычный текстовый поиск ниже.
  }

  const fuzzy = q.fuzzy || null;
  const isExcluded = (title, text) => {
    for (const g of q.excludeGroups) {
      const m = countVariant(title, text, g.variants);
      if (m.title || m.text) return true;
    }
    const ct = collapseWs(title);
    const cx = collapseWs(text);
    for (const ph of q.excludePhrases) {
      if (ct.includes(ph) || cx.includes(ph)) return true;
    }
    return false;
  };

  const results = [];
  for (const doc of pool) {
    let docArticleHit = false;
    for (const art of doc.articles) {
      if (q.sanctionsOnly && !(art.punishment || art.fine || art.stars || art.punitive)) continue;
      if (isExcluded(art.normTitle, art.normText)) continue;
      let score = 0;
      let ok = true;
      for (const ph of q.phrases) {
        const inTitle = collapseWs(art.normTitle).includes(ph);
        const inText = collapseWs(art.normText).includes(ph);
        if (!inTitle && !inText) {
          ok = false;
          break;
        }
        score += (inTitle ? 120 : 0) + (inText ? 30 : 0);
      }
      if (!ok) continue;
      if (q.phrase && q.re) {
        q.re.lastIndex = 0;
        const titleHit = q.re.test(art.normTitle);
        q.re.lastIndex = 0;
        const textHit = q.re.test(art.normText);
        if (!titleHit && !textHit) continue;
        score += (titleHit ? 120 : 0) + (textHit ? 30 : 0);
      }
      for (const g of q.tokens) {
        const m = countVariant(art.normTitle, art.normText, g.variants);
        if (!m.title && !m.text) {
          ok = false;
          break;
        }
        score += m.title * 34 + Math.min(m.text, 10);
      }
      if (!ok) continue;
      if (art.punitive) score += 4;
      if (art.stars) score += art.stars * 2;
      if (art.chapter && q.tokens.some((g) => g.variants.some((v) => law.normalize(art.chapter).includes(v)))) score += 3;
      foundPush(results, articleResult(doc, art, score, q, null));
      docArticleHit = true;
    }

    if (!docArticleHit) {
      // Текст во вступлении/шапке документа, не попавший ни в одну статью.
      if (isExcluded(doc.normTitle, doc.normBody)) continue;
      let score = 0;
      let ok = true;
      for (const ph of q.phrases) {
        const inTitle = collapseWs(doc.normTitle).includes(ph);
        const inBody = collapseWs(doc.normBody).includes(ph);
        if (!inTitle && !inBody) {
          ok = false;
          break;
        }
        score += (inTitle ? 120 : 0) + (inBody ? 10 : 0);
      }
      if (ok && q.phrase && q.re) {
        q.re.lastIndex = 0;
        if (!q.re.test(doc.normBody)) ok = false;
        else score += 10;
      }
      if (ok) {
        for (const g of q.tokens) {
          const m = countVariant(doc.normTitle, doc.normBody, g.variants);
          if (!m.title && !m.text) {
            ok = false;
            break;
          }
          score += m.title * 34 + Math.min(m.text, 20);
        }
      }
      if (ok && (q.tokens.length || q.phrases.length || q.phrase)) {
        const foundIdx = firstMatchIndex(doc.body, q);
        const off = foundIdx >= 0 ? foundIdx : 0;
        results.push({
          kind: 'doc',
          docKind: doc.kind,
          docType: docType(doc),
          section: doc.section,
          docId: doc.id,
          docTitle: doc.title,
          code: doc.code,
          codeLabel: doc.codeLabel,
          codeOrder: doc.codeOrder,
          url: doc.url,
          date: doc.date,
          num: null,
          title: doc.title,
          chapter: '',
          stars: 0,
          snippet: snippetAround(doc, off),
          score,
        });
      }
    }
  }

  results.sort((a, b) => b.score - a.score || a.codeOrder - b.codeOrder || numericCompare(a.num, b.num));
  return {
    query: raw,
    total: results.length,
    results: results.slice(0, limit),
    articleQuery: artQ ? artQ.num : null,
    fuzzy,
    filters: { type: q.type || null, status: q.status || null },
    highlight: q.highlight,
  };
}

function foundPush(arr, item) {
  arr.push(item);
}

/* -------------------------------- windows -------------------------------- */

function scaleForDisplay(display) {
  const k = Math.min(display.size.width / 1920, display.size.height / 1080);
  return Math.round(Math.min(2, Math.max(1, k)) * 100) / 100;
}

function placeWindow() {
  if (!win || win.isDestroyed()) return;
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  zoom = scaleForDisplay(display);
  win.webContents.setZoomFactor(zoom);
  const area = display.workArea;
  // window bounds are in DIP; divide design size by zoom so the layout keeps its CSS width
  const w = Math.min(Math.round(WIN_W * zoom), area.width - 40);
  const h = Math.min(Math.round(WIN_H * zoom), area.height - 40);
  const x = Math.round(area.x + (area.width - w) / 2);
  const y = Math.round(area.y + (area.height - h) / 2);
  win.setMinimumSize(Math.round(MIN_W * zoom), Math.round(MIN_H * zoom));
  win.setBounds({ x, y, width: w, height: h });
}

function createWindow() {
  win = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    minWidth: MIN_W,
    minHeight: MIN_H,
    show: false,
    frame: false,
    transparent: true,
    resizable: true,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    roundedCorners: false,
    hasShadow: false,
    thickFrame: false,
    title: 'Law Helper',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      devTools: true,
      backgroundThrottling: false,
      zoomFactor: 1,
    },
  });
  win.removeMenu();
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    placeWindow();
    hideWindow();
    if (settings.firstRun) {
      settings.firstRun = false;
      saveSettings();
      setTimeout(showWindow, 400);
    }
    const shotArg = process.argv.find((a) => a.startsWith('--shot='));
    if (shotArg) {
      const out = shotArg.slice(7);
      const qArg = process.argv.find((a) => a.startsWith('--query='));
      const clickArg = process.argv.find((a) => a.startsWith('--click='));
      const click2Arg = process.argv.find((a) => a.startsWith('--click2='));
      setTimeout(showWindow, 300);
      setTimeout(async () => {
        if (qArg && win && !win.isDestroyed()) {
          const qv = qArg.slice(8);
          await win.webContents.executeJavaScript(
            `(() => { const q = document.getElementById('q'); q.value = ${JSON.stringify(qv)}; q.dispatchEvent(new Event('input')); })()`
          );
          await new Promise((r) => setTimeout(r, 800));
        }
        if (clickArg && win && !win.isDestroyed()) {
          await win.webContents.executeJavaScript(
            `(() => { const el = document.querySelector(${JSON.stringify(clickArg.slice(8))}); if (el) el.click(); })()`
          );
          await new Promise((r) => setTimeout(r, 1400));
        }
        if (click2Arg && win && !win.isDestroyed()) {
          await win.webContents.executeJavaScript(
            `(() => { const el = document.querySelector(${JSON.stringify(click2Arg.slice(9))}); if (el) el.click(); })()`
          );
          await new Promise((r) => setTimeout(r, 1600));
        }
      }, 1500);
      setTimeout(async () => {
        try {
          const img = await win.webContents.capturePage();
          fs.writeFileSync(out, img.toPNG());
          console.log('shot saved', out, img.getSize());
        } catch (e) {
          console.error('shot failed', e);
        }
        quitting = true;
        app.quit();
      }, click2Arg ? 6500 : qArg || clickArg ? 4200 : 1200);
    }
  });
  win.on('blur', () => {
    if (quitting || !visible || settings.pinOnBlur) return;
    if (win.webContents.isDevToolsFocused()) return;
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => {
      if (!win || win.isDestroyed() || !visible || settings.pinOnBlur) return;
      hideWindow();
    }, 120);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:')) {
      e.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });
  win.webContents.on('context-menu', (e, params) => {
    const items = [];
    if (params.isEditable) {
      items.push({ label: 'Вырезать', role: 'cut', enabled: params.editFlags.canCut });
      items.push({ label: 'Копировать', role: 'copy', enabled: params.editFlags.canCopy });
      items.push({ label: 'Вставить', role: 'paste', enabled: params.editFlags.canPaste });
      items.push({ type: 'separator' });
      items.push({ label: 'Выделить всё', role: 'selectAll' });
    } else if (params.selectionText) {
      items.push({ label: 'Копировать', role: 'copy' });
    }
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
  return win;
}

function showWindow() {
  if (!win || win.isDestroyed()) return;
  clearTimeout(blurTimer);
  placeWindow();
  if (!win.isVisible()) win.showInactive();
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(false);
  win.setOpacity(1);
  app.focus({ steal: true });
  win.focus();
  visible = true;
  win.webContents.send('window:shown');
}

function hideWindow() {
  if (!win || win.isDestroyed()) return;
  clearTimeout(blurTimer);
  visible = false;
  win.setOpacity(0);
  win.setIgnoreMouseEvents(true);
  win.setAlwaysOnTop(false);
  if (win.isFocused()) win.blur();
  win.webContents.send('window:hidden');
}

function toggleWindow() {
  if (visible) hideWindow();
  else showWindow();
}

/* -------------------------------- hotkeys -------------------------------- */

function registerHotkey(accelerator) {
  try {
    globalShortcut.unregisterAll();
  } catch {}
  let ok = false;
  try {
    ok = globalShortcut.register(accelerator, toggleWindow);
  } catch {
    ok = false;
  }
  if (!ok) {
    try {
      globalShortcut.register(settings.hotkey, toggleWindow);
    } catch {}
    return false;
  }
  return true;
}

function applyHotkey(hotkey) {
  const prev = settings.hotkey;
  if (registerHotkey(hotkey)) {
    settings.hotkey = hotkey;
    saveSettings();
    updateTray();
    return { ok: true, hotkey };
  }
  registerHotkey(prev);
  return { ok: false, error: 'Не удалось назначить «' + hotkey + '» — возможно, клавиша занята другой программой.' };
}

/* --------------------------------- tray ---------------------------------- */

function iconPath() {
  return path.join(__dirname, 'assets', 'icon.png');
}

function updateTray() {
  if (!tray) return;
  tray.setToolTip('Law Helper — ' + settings.hotkey);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Открыть (' + settings.hotkey + ')', click: showWindow },
      { type: 'separator' },
      {
        label: 'Не скрывать при потере фокуса',
        type: 'checkbox',
        checked: settings.pinOnBlur,
        click: (item) => {
          settings.pinOnBlur = item.checked;
          saveSettings();
          if (win) win.webContents.send('settings:changed', publicSettings());
        },
      },
      { label: 'Выход', click: () => { quitting = true; app.quit(); } },
    ])
  );
}

function createTray() {
  try {
    const img = nativeImage.createFromPath(iconPath());
    tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img.resize({ width: 16, height: 16 }));
    tray.on('click', toggleWindow);
    updateTray();
  } catch {}
}

/* -------------------------------- helpers -------------------------------- */

function publicSettings() {
  return {
    hotkey: settings.hotkey,
    pinOnBlur: settings.pinOnBlur,
    opacity: settings.opacity,
    theme: settings.theme,
    checkUpdates: settings.checkUpdates !== false,
    server: activeServer(),
  };
}

function docsInfo() {
  const dates = docs.map((d) => d.date).filter(Boolean).sort();
  const counts = countsInfo();
  const srv = getServer(activeServer());
  return {
    count: docs.length,
    counts,
    lawsCount: counts.legal,
    rulesCount: counts.rules,
    updated: dataVersion ? String(dataVersion).slice(0, 10) : dates.length ? dates[dates.length - 1].slice(0, 10) : '',
    version: dataVersion,
    source: dataSource,
    server: srv.id,
    serverLabel: srv.label,
    serverIcon: srv.icon,
  };
}

function partPayload(p) {
  return {
    id: p.id || '',
    label: p.label || '',
    tag: p.tag || '',
    fineRange: p.fineRange || null,
    stars: p.stars || 0,
    punishment: p.punishment || '',
    punishments: p.punishment ? law.splitPunishments(p.punishment) : [],
    fine: p.fine || '',
    term: p.term || null,
    sentence: p.sentence || null,
    text: p.text || '',
    punitive: Boolean(p.punitive),
  };
}

function articlePayload(a, withHtml) {
  const out = {
    num: a.num,
    id: a.id,
    articleId: a.id,
    status: a.status || 'current',
    punitive: Boolean(a.punitive),
    requiresPart: Boolean(a.requiresPart),
    fineRange: a.fineRange || null,
    source: a.source || '',
    title: a.title,
    displayTitle: law.cleanText(a.lead || a.title || ''),
    chapter: a.chapter,
    section: a.section || '',
    tag: a.tag,
    stars: a.stars,
    starKind: a.starKind || '',
    banDays: a.banDays,
    punishment: a.punishment,
    punishments: a.punishments && a.punishments.length ? a.punishments : a.punishment ? [a.punishment] : [],
    fine: a.fine,
    term: a.term,
    sentence: a.sentence || null,
    starRule: a.starRule,
    parts: (a.parts || []).map(partPayload),
  };
  if (withHtml) out.html = marked.parse(a.bodyMd || a.content || '', { gfm: true, breaks: false });
  return out;
}

/* --------------------------------- ipc ----------------------------------- */

function setupIpc() {
  ipcMain.handle('state:get', () => ({
    server: activeServer(),
    servers: publicServers(),
    docs: docs.map((d) => ({
      id: d.id,
      kind: d.kind,
      docType: docType(d),
      section: d.section,
      title: d.title,
      file: d.file,
      code: d.code,
      codeLabel: d.codeLabel,
      url: d.url,
      author: d.author,
      date: d.date,
      publishedAt: d.publishedAt,
      revisedAt: d.revisedAt,
      status: d.status,
      statusLabel: d.statusLabel,
      forum: d.forum,
    })),
    settings: publicSettings(),
    info: docsInfo(),
  }));

  ipcMain.handle('search', (_e, query, opts) =>
    search(
      String(query || ''),
      Math.min(60, Math.max(1, (opts && opts.limit) || 40)),
      opts && opts.kind,
      opts || {}
    )
  );

  ipcMain.handle('doc:get', async (_e, id) => {
    const d = docs.find((x) => x.id === String(id));
    if (!d) return null;
    const html = marked.parse(d.body, { gfm: true, breaks: false });
    const articles = d.articles.map((a) => articlePayload(a, true));
    const introHtml = d.intro ? marked.parse(d.intro, { gfm: true, breaks: false }) : '';
    const notesHtml = d.notes ? marked.parse(d.notes, { gfm: true, breaks: false }) : '';
    return {
      id: d.id,
      kind: d.kind,
      docType: docType(d),
      section: d.section,
      title: d.title,
      code: d.code,
      codeLabel: d.codeLabel,
      url: d.url,
      author: d.author,
      date: d.date,
      publishedAt: d.publishedAt,
      revisedAt: d.revisedAt,
      changed: d.changed,
      status: d.status,
      statusLabel: d.statusLabel,
      forum: d.forum,
      markdown: d.body,
      html,
      introHtml,
      notesHtml,
      articles,
    };
  });

  ipcMain.handle('article:get', (_e, id, num) => {
    const d = docs.find((x) => x.id === String(id));
    if (!d) return null;
    const key = String(num);
    const byId = d.articles.find((x) => x.id === key);
    const matches = d.articles.filter((x) => x.num === key);
    const a = byId || (matches.length === 1 ? matches[0] : null);
    if (!a) return null;
    const html = marked.parse(a.bodyMd || a.content || '', { gfm: true, breaks: false });
    return {
      notesHtml: d.notes ? marked.parse(d.notes, { gfm: true, breaks: false }) : '',
      doc: {
        id: d.id,
        kind: d.kind,
        docType: docType(d),
        section: d.section,
        title: d.title,
        code: d.code,
        codeLabel: d.codeLabel,
        url: d.url,
        author: d.author,
        date: d.date,
        publishedAt: d.publishedAt,
        revisedAt: d.revisedAt,
        changed: d.changed,
        status: d.status,
        statusLabel: d.statusLabel,
        forum: d.forum,
        articlesCount: d.articles.length,
      },
      markdown: a.bodyMd || a.content || '',
      article: articlePayload(a, false),
      html,
    };
  });

  ipcMain.handle('laws:update', async () => {
    try {
      const server = activeServer();
      const remote = await lawsUpdate.fetchRemoteBundle(server, loadBundleFromDisk(server).bundle);
      const remoteTime = Date.parse(remote.generatedAt);
      const localTime = Date.parse(dataVersion || 0);
      if (remoteTime <= localTime) {
        return { ok: true, upToDate: true, info: docsInfo() };
      }
      saveCachedBundle(remote, server);
      applyBundle(remote, 'github', server);
      return { ok: true, updated: true, info: docsInfo() };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e), info: docsInfo() };
    }
  });

  ipcMain.handle('laws:history', async (_e, limit) => {
    try {
      const commits = await lawsUpdate.fetchHistory(limit, activeServer());
      return { ok: true, commits };
    } catch (e) {
      const status = e && e.status;
      const msg = status === 403
        ? 'GitHub временно ограничил запросы. Попробуйте позже.'
        : String((e && e.message) || e);
      return { ok: false, error: msg };
    }
  });

  ipcMain.handle('laws:commit', async (_e, sha) => {
    try {
      const commit = await lawsUpdate.fetchCommit(sha);
      try {
        commit.lawChanges = await lawsUpdate.fetchLawChanges(commit, activeServer());
      } catch (e) {
        commit.lawChanges = [];
        commit.changesError = String((e && e.message) || e);
      }
      return { ok: true, commit };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('clipboard:write', (_e, text) => {
    clipboard.writeText(String(text || ''));
    return true;
  });

  ipcMain.handle('open:url', (_e, url) => {
    if (/^https?:/i.test(String(url || ''))) shell.openExternal(String(url));
    return true;
  });

  ipcMain.handle('window:hide', () => hideWindow());

  ipcMain.handle('settings:get', () => publicSettings());

  ipcMain.handle('settings:set', (_e, patch) => {
    if (!patch || typeof patch !== 'object') return { settings: publicSettings() };
    let hotkeyError = null;
    if (typeof patch.hotkey === 'string' && patch.hotkey.trim() && patch.hotkey !== settings.hotkey) {
      const res = applyHotkey(patch.hotkey.trim());
      if (!res.ok) hotkeyError = res.error;
    }
    if (typeof patch.pinOnBlur === 'boolean') settings.pinOnBlur = patch.pinOnBlur;
    if (typeof patch.opacity === 'number' && Number.isFinite(patch.opacity)) {
      settings.opacity = Math.min(1, Math.max(0.55, patch.opacity));
    }
    if (typeof patch.theme === 'string' && ['nova', 'ocean', 'ember'].includes(patch.theme)) {
      settings.theme = patch.theme;
    }
    if (typeof patch.checkUpdates === 'boolean') settings.checkUpdates = patch.checkUpdates;
    let reloaded = false;
    if (typeof patch.server === 'string' && SERVER_ORDER.includes(patch.server) && patch.server !== activeServer()) {
      const prev = settings.server;
      settings.server = patch.server;
      try {
        loadDocs(patch.server);
        reloaded = true;
      } catch (e) {
        settings.server = prev;
        try { loadDocs(prev); } catch {}
        return { settings: publicSettings(), hotkeyError, serverError: String((e && e.message) || e) };
      }
    }
    saveSettings();
    updateTray();
    return { settings: publicSettings(), hotkeyError, info: reloaded ? docsInfo() : undefined, reloaded };
  });

  ipcMain.handle('app:quit', () => {
    quitting = true;
    app.quit();
  });

  ipcMain.handle('app:check-update', async () => {
    try {
      const info = await appUpdate.checkForUpdate(app.getVersion());
      appUpdateCache = info;
      if (info.updateAvailable && win && !win.isDestroyed()) {
        win.webContents.send('app:update-available', info);
      }
      return { ok: true, ...info };
    } catch (e) {
      return { ok: false, error: appUpdateError(e) };
    }
  });

  ipcMain.handle('app:download-update', async () => {
    try {
      if (!app.isPackaged || /electron\.exe$/i.test(process.execPath)) {
        return { ok: false, error: 'Обновление доступно только в собранной версии (.exe), не в dev-режиме.' };
      }
      let info = appUpdateCache;
      if (!info || !info.updateAvailable) {
        info = await appUpdate.checkForUpdate(app.getVersion());
        appUpdateCache = info;
      }
      if (!info.updateAvailable) return { ok: false, error: 'Доступной новой версии нет.' };
      if (!info.asset || !info.asset.url) return { ok: false, error: 'В релизе нет exe-файла для обновления.' };
      const dest = path.join(app.getPath('temp'), info.asset.name || `LawHelper-${info.version}.exe`);
      await appUpdate.downloadAsset(info.asset.url, dest, (frac) => {
        if (win && !win.isDestroyed()) win.webContents.send('app:update-progress', Math.round(frac * 100));
      });
      // Portable: process.execPath — распакованная копия в %TEMP%, а запущенный
      // пользователем файл лежит в PORTABLE_EXECUTABLE_FILE. Менять надо его,
      // иначе при следующем запуске снова откроется старая версия.
      const target = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
      const sameFile = path.resolve(target).toLowerCase() === path.resolve(dest).toLowerCase();
      const scriptPath = path.join(app.getPath('userData'), 'apply-app-update.cmd');
      const q = (p) => `"${String(p).replace(/"/g, '')}"`;
      const scriptLines = ['@echo off', 'timeout /t 2 /nobreak >nul'];
      if (!sameFile) {
        scriptLines.push(
          'set /a n=0',
          ':retry',
          `copy /y ${q(dest)} ${q(target)} >nul 2>&1`,
          'if not errorlevel 1 goto copied',
          'set /a n+=1',
          'if %n% GEQ 15 goto failed',
          'timeout /t 1 /nobreak >nul',
          'goto retry',
          ':copied',
          `if exist ${q(dest)} del ${q(dest)}`,
          ':failed',
        );
      }
      scriptLines.push(`start "" ${q(target)}`, 'del "%~f0"', '');
      fs.writeFileSync(scriptPath, scriptLines.join('\r\n'));
      spawn('cmd.exe', ['/c', scriptPath], { detached: true, stdio: 'ignore' }).unref();
      quitting = true;
      setTimeout(() => app.quit(), 400);
      return { ok: true, applying: true, version: info.version };
    } catch (e) {
      return { ok: false, error: appUpdateError(e) };
    }
  });
}

function appUpdateError(e) {
  const msg = String((e && e.message) || e || '');
  if (/fetch|network|ECONN|ENOTFOUND|timed?\s?out|socket/i.test(msg)) return 'Нет связи с GitHub. Проверьте интернет и попробуйте ещё раз.';
  if (/403|rate limit/i.test(msg)) return 'GitHub временно ограничил запросы. Попробуйте позже.';
  return msg || 'Не удалось проверить обновления.';
}

async function autoCheckAppUpdate() {
  try {
    const info = await appUpdate.checkForUpdate(app.getVersion());
    appUpdateCache = info;
    if (info.updateAvailable && win && !win.isDestroyed()) {
      win.webContents.send('app:update-available', info);
    }
  } catch {}
}

/* ------------------------- lawbase auto-update --------------------------- */

const LAWS_AUTO_CHECK_MS = 30 * 60 * 1000;
let lawsAutoUpdateRunning = false;

function localBundleTime(server = activeServer()) {
  let best = 0;
  for (const file of [bundledBundlePath(server), cacheBundlePath(server)]) {
    try {
      const candidate = readJson(file); lawsUpdate.validateBundle(candidate, server);
      const t = Date.parse(candidate.generatedAt || '');
      if (Number.isFinite(t) && t > best) best = t;
    } catch {}
  }
  return best;
}

async function fetchAndApplyFreshBundle(server) {
  const remote = await lawsUpdate.fetchRemoteBundle(server, loadBundleFromDisk(server).bundle);
  const remoteTime = Date.parse(remote.generatedAt);
  if (!(remoteTime > localBundleTime(server))) return false;
  saveCachedBundle(remote, server);
  if (server === activeServer()) {
    applyBundle(remote, 'github', server);
    if (win && !win.isDestroyed()) win.webContents.send('laws:auto-updated', docsInfo());
  }
  return true;
}

async function maybeAutoUpdateLaws() {
  if (lawsAutoUpdateRunning) return;
  lawsAutoUpdateRunning = true;
  try {
    const results = await Promise.allSettled(SERVER_ORDER.map((server) => fetchAndApplyFreshBundle(server)));
    results.forEach((r, i) => {
      if (r.status === 'rejected') {
        console.warn(`[laws] auto-update failed (${SERVER_ORDER[i]}):`, (r.reason && r.reason.message) || r.reason);
      }
    });
  } finally {
    lawsAutoUpdateRunning = false;
  }
}

/* --------------------------------- init ---------------------------------- */

async function init() {
  const markedMod = await import('marked');
  marked = markedMod.marked || markedMod;
  loadSettings();
  loadDocs();
  setupIpc();
  createWindow();
  createTray();
  setTimeout(maybeAutoUpdateLaws, 2500);
  setInterval(maybeAutoUpdateLaws, LAWS_AUTO_CHECK_MS);
  if (settings.checkUpdates !== false) {
    setTimeout(autoCheckAppUpdate, 4000);
  }
  if (!registerHotkey(settings.hotkey)) {
    for (const alt of FALLBACK_HOTKEYS) {
      if (alt !== settings.hotkey && registerHotkey(alt)) {
        settings.hotkey = alt;
        saveSettings();
        updateTray();
        break;
      }
    }
  }
  // keep zoom in sync with the display under the cursor
  screen.on('display-metrics-changed', () => {
    if (visible) placeWindow();
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
  app.on('window-all-closed', () => {});
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.whenReady().then(init);
}
