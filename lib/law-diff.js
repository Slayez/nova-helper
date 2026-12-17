/* Сравнение двух версий закона по статьям.
   Модуль не зависит от Electron — можно тестировать обычным node. */

const law = require('./law-parser');

function norm(s) {
  return law.normalize(s).replace(/\s+/g, ' ').trim();
}

/* Нормализованный текст без пунктуации — чтобы не дублировать заголовок в diff. */
function plain(s) {
  return norm(s)
    .replace(/…/g, '')
    .replace(/[.,;:!?«»"'—–-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/* Служебные редиректы форума (away.nova-rp.com) меняют ctx/hash при каждой
   перезаливке, хотя ведут на тот же адрес. Для сравнения заменяем их целью. */
function canonicalUrls(s) {
  return String(s || '').replace(/https?:\/\/away\.nova-rp\.com\/redirect\?[^\s)"']+/gi, (m) => {
    const to = /[?&]to=([^&]+)/i.exec(m);
    if (!to) return 'away-redirect';
    try { return decodeURIComponent(to[1]); } catch { return to[1]; }
  });
}

function sameText(a, b) {
  const x = plain(a);
  const y = plain(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const shortText = x.length <= y.length ? x : y;
  const longText = x.length <= y.length ? y : x;
  return shortText.length >= 25 && longText.includes(shortText);
}

function words(s) {
  return (norm(s).match(/[\p{L}\p{N}]{3,}/gu) || []).filter(Boolean);
}

/* Насколько две статьи/заголовка похожи по словам. 1 — одинаковый набор. */
function similarity(a, b) {
  const A = new Set(words(a));
  const B = new Set(words(b));
  if (!A.size || !B.size) return 0;
  let common = 0;
  for (const w of A) if (B.has(w)) common++;
  return common / Math.min(A.size, B.size);
}

/* Разбивает текст на слова, знаки и пробелы — для подсветки только изменённого. */
function wordTokens(s) {
  return String(s || '').replace(/\s+/g, ' ').trim()
    .match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]|\s+/gu) || [];
}

/* Построчное сравнение слов: возвращает отрезки same/del/ins. */
function wordDiff(a, b) {
  const A = wordTokens(a);
  const B = wordTokens(b);
  if (!A.length || !B.length || A.length > 260 || B.length > 260) return null;
  const rows = A.length + 1;
  const cols = B.length + 1;
  const dp = Array.from({ length: rows }, () => new Uint16Array(cols));
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      dp[i][j] = A[i - 1] === B[j - 1]
        ? dp[i - 1][j - 1] + 1
        : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  const out = [];
  let i = A.length;
  let j = B.length;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && A[i - 1] === B[j - 1]) {
      out.push({ type: 'same', text: A[i - 1] });
      i--; j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      out.push({ type: 'ins', text: B[j - 1] });
      j--;
    } else {
      out.push({ type: 'del', text: A[i - 1] });
      i--;
    }
  }
  out.reverse();
  const merged = [];
  for (const part of out) {
    const last = merged[merged.length - 1];
    if (last && last.type === part.type) last.text += part.text;
    else merged.push({ ...part });
  }
  return merged;
}

/* Пары «было → стало» для читаемой подсветки. */
function pairSentences(removed, added) {
  const pairs = [];
  const used = new Set();
  for (const oldText of removed) {
    let best = -1;
    let bestScore = 0;
    added.forEach((newText, idx) => {
      if (used.has(idx)) return;
      const score = similarity(oldText, newText);
      if (score > bestScore) {
        bestScore = score;
        best = idx;
      }
    });
    if (best >= 0 && bestScore >= 0.34) {
      used.add(best);
      pairs.push({ from: oldText, to: added[best], words: wordDiff(oldText, added[best]) });
    }
  }
  const pairedOld = new Set(pairs.map((p) => p.from));
  const pairedNew = new Set(pairs.map((p) => p.to));
  return {
    pairs,
    removed: removed.filter((s) => !pairedOld.has(s)),
    added: added.filter((s) => !pairedNew.has(s)),
  };
}

function short(s, max = 110) {
  const t = law.cleanText(s || '');
  if (!t) return '';
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.55 ? cut.slice(0, sp) : cut).replace(/[,;:.\s]+$/, '') + '…';
}

function lawTitle(filename) {
  let base = String(filename || '').split('/').pop().replace(/\.md$/i, '').trim();
  base = base.replace(/^\d+\s*[-–—]\s*/, '').trim();
  return base || 'Закон';
}

function articleTitle(a) {
  return short((a && (a.title || a.heading)) || `Статья ${a && a.num}`, 120);
}

function starsLabel(a) {
  if (!a || !a.stars) return 'нет';
  const rule = law.STAR_RULES[a.stars];
  const stars = '★'.repeat(a.stars) + '☆'.repeat(Math.max(0, 5 - a.stars));
  return rule ? `${stars} (${rule.banYears} лет)` : stars;
}

function sentences(text) {
  return law.cleanText(text || '')
    .replace(/([.!?])\s+/g, '$1\n')
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => s.length >= 28 && s.length <= 320);
}

/* Что именно поменялось в тексте: до двух удалённых и до двух добавленных фраз. */
function textDiff(oldText, newText) {
  const a = sentences(oldText);
  const b = sentences(newText);
  const an = new Set(a.map(norm));
  const bn = new Set(b.map(norm));
  const removed = [];
  const added = [];
  for (const s of a) {
    if (!bn.has(norm(s)) && !removed.some((x) => norm(x) === norm(s))) removed.push(short(s, 220));
    if (removed.length >= 2) break;
  }
  for (const s of b) {
    if (!an.has(norm(s)) && !added.some((x) => norm(x) === norm(s))) added.push(short(s, 220));
    if (added.length >= 2) break;
  }
  return { removed, added };
}

/* Построчное сравнение для изменений в общих положениях, где нет статей. */
function lineDiff(oldText, newText, limit = 4) {
  const toLines = (text) => String(text || '')
    .split(/\r?\n/)
    .map((s) => canonicalUrls(law.cleanText(s)))
    .filter((s) => s.length >= 18 && s.length <= 320)
    .filter((s) => !/^(Источник|Автор|Дата|Постов)\s*:/i.test(s))
    .filter((s) => !/^-{3,}$/.test(s));
  const a = toLines(oldText);
  const b = toLines(newText);
  const max = Math.min(a.length, b.length);
  let prefix = 0;
  while (prefix < max && norm(a[prefix]) === norm(b[prefix])) prefix++;
  let suffix = 0;
  while (suffix < max - prefix && norm(a[a.length - 1 - suffix]) === norm(b[b.length - 1 - suffix])) suffix++;
  const oldMiddle = a.slice(prefix, a.length - suffix);
  const newMiddle = b.slice(prefix, b.length - suffix);
  const paired = pairSentences(
    oldMiddle.slice(0, limit).map((s) => short(s, 240)),
    newMiddle.slice(0, limit).map((s) => short(s, 240))
  );
  return {
    removed: paired.removed,
    added: paired.added,
    pairs: paired.pairs,
  };
}

function compareArticle(oldA, newA) {
  const details = [];
  const push = (label, from, to) => details.push({ label, from: from || '—', to: to || '—' });

  if (norm(oldA.punishment) !== norm(newA.punishment)) {
    push('Наказание', short(oldA.punishment, 120), short(newA.punishment, 120));
  }
  if (norm(oldA.fine) !== norm(newA.fine)) {
    push('Штраф', oldA.fine || '', newA.fine || '');
  }
  if (oldA.stars !== newA.stars) {
    push('Запрет на госслужбу', starsLabel(oldA), starsLabel(newA));
  }
  if (norm(oldA.tag) !== norm(newA.tag)) {
    push('Пометка', oldA.tag || '', newA.tag || '');
  }
  if (norm(oldA.chapter) !== norm(newA.chapter)) {
    push('Глава', short(oldA.chapter, 80), short(newA.chapter, 80));
  }

  // Заголовок в УК часто содержит само наказание. Если наказание уже показано,
  // не дублируем его длинной строкой «Название».
  const hasPunish = details.some((d) => d.label === 'Наказание' || d.label === 'Штраф');
  if (!hasPunish && norm(oldA.title) !== norm(newA.title)) {
    details.push({ label: 'Было название', from: short(oldA.title, 120), oldOnly: true });
  }

  const oldContent = canonicalUrls(oldA.content || '');
  const newContent = canonicalUrls(newA.content || '');
  if (norm(oldContent) !== norm(newContent)) {
    const diff = textDiff(oldContent, newContent);
    const removed = diff.removed.filter((s) => !sameText(s, oldA.title));
    const added = diff.added.filter((s) => !sameText(s, newA.title));
    const paired = pairSentences(removed, added);
    if (paired.pairs.length || paired.removed.length || paired.added.length) {
      details.push({
        label: 'Текст статьи',
        textChanged: true,
        pairs: paired.pairs,
        removed: paired.removed,
        added: paired.added,
      });
    }
  }

  return details;
}

/* Одна и та же статья или просто совпал номер?
   Если глава сменилась и текст совсем другой — это замена, а не правка. */
function sameArticle(oldA, newA) {
  const oldTitle = norm(oldA.title);
  const newTitle = norm(newA.title);
  if (oldTitle && oldTitle === newTitle) return true;
  if (norm(oldA.chapter) === norm(newA.chapter)) return true;
  return similarity(oldA.content, newA.content) >= 0.7;
}

function articleChanges(oldDoc, newDoc) {
  /* Номер статьи может повторяться в разных главах (Конституция: нумерация
     перезапускается в каждом разделе). Сопоставляем в два прохода: сначала
     тот же номер и та же глава, затем тот же номер при сменившейся главе
     (перенос статьи или замена текста под тем же номером). */
  const groupByNum = (articles) => {
    const m = new Map();
    for (const a of articles) {
      if (!m.has(a.num)) m.set(a.num, []);
      m.get(a.num).push(a);
    }
    return m;
  };
  const oldByNum = groupByNum(oldDoc.articles);
  const used = new Set();
  const added = [];
  const removed = [];
  const changed = [];
  const replaced = [];
  const pairs = [];
  const deferred = [];

  for (const a of newDoc.articles) {
    const cands = (oldByNum.get(a.num) || []).filter((o) => !used.has(o));
    const m = cands.find((o) => norm(o.chapter) === norm(a.chapter));
    if (m) {
      used.add(m);
      pairs.push([m, a]);
    } else {
      deferred.push(a);
    }
  }
  for (const a of deferred) {
    const cands = (oldByNum.get(a.num) || []).filter((o) => !used.has(o));
    const m = cands[0] || null;
    if (m) {
      used.add(m);
      pairs.push([m, a]);
    } else {
      added.push({ num: a.num, title: articleTitle(a), chapter: a.chapter || '', punishment: a.punishment || '', stars: a.stars || 0 });
    }
  }
  for (const [oldA, a] of pairs) {
    if (!sameArticle(oldA, a)) {
      replaced.push({
        num: a.num,
        oldTitle: articleTitle(oldA),
        newTitle: articleTitle(a),
        oldChapter: oldA.chapter || '',
        newChapter: a.chapter || '',
      });
    } else {
      const details = compareArticle(oldA, a);
      if (details.length) changed.push({ num: a.num, title: articleTitle(a), chapter: a.chapter || '', details });
    }
  }
  for (const a of oldDoc.articles) {
    if (!used.has(a)) {
      removed.push({ num: a.num, title: articleTitle(a), chapter: a.chapter || '', punishment: a.punishment || '', stars: a.stars || 0 });
    }
  }

  return { added, removed, changed, replaced };
}

function emptyChanges() {
  return { added: [], removed: [], changed: [], replaced: [] };
}

function emptySummary() {
  return { added: 0, removed: 0, changed: 0, replaced: 0 };
}

/* Возвращает человекочитаемое описание изменения одного файла закона. */
function diffLawFile(input) {
  const filename = String((input && input.filename) || '');
  const status = String((input && input.status) || 'modified');
  const base = {
    file: filename,
    previousFile: (input && input.previous_filename) || '',
    title: lawTitle(filename),
    status,
    additions: Number((input && input.additions) || 0),
    deletions: Number((input && input.deletions) || 0),
  };

  if (input && input.unavailable) {
    return {
      ...base,
      kind: 'modified',
      unavailable: true,
      error: input.error || '',
      articleCount: 0,
      summary: emptySummary(),
      articleChanges: emptyChanges(),
      textChanged: true,
    };
  }

  const oldMd = String((input && input.oldMd) || '');
  const newMd = String((input && input.newMd) || '');

  if (status === 'added') {
    const doc = law.parseDocument(newMd);
    return {
      ...base,
      kind: 'added',
      articleCount: doc.articles.length,
      summary: { added: doc.articles.length, removed: 0, changed: 0, replaced: 0 },
      articleChanges: emptyChanges(),
      textChanged: true,
    };
  }

  if (status === 'removed') {
    const doc = law.parseDocument(oldMd);
    return {
      ...base,
      kind: 'removed',
      articleCount: doc.articles.length,
      summary: { added: 0, removed: doc.articles.length, changed: 0, replaced: 0 },
      articleChanges: emptyChanges(),
      textChanged: true,
    };
  }

  const oldDoc = law.parseDocument(oldMd);
  const newDoc = law.parseDocument(newMd);
  const changes = articleChanges(oldDoc, newDoc);
  const summary = {
    added: changes.added.length,
    removed: changes.removed.length,
    changed: changes.changed.length,
    replaced: changes.replaced.length,
  };
  /* Только служебные ссылки/разметка? Только мета-шапка (дата/автор/посты)? */
  const formattingOnly = norm(canonicalUrls(oldMd)) === norm(canonicalUrls(newMd));
  const stripMeta = (t) => String(t || '')
    .split(/\r?\n/)
    .filter((l) => !/^(?:[-*]\s*)?(Источник|Автор|Дата|Постов)\s*:/i.test(l.trim()))
    .join('\n');
  const metaOnly = !formattingOnly
    && norm(canonicalUrls(stripMeta(oldMd))) === norm(canonicalUrls(stripMeta(newMd)));
  return {
    ...base,
    kind: 'modified',
    articleCount: newDoc.articles.length,
    summary,
    articleChanges: changes,
    textChanged: norm(oldMd) !== norm(newMd),
    formattingOnly,
    metaOnly,
    textChanges: lineDiff(oldMd, newMd),
    noArticles: !oldDoc.articles.length && !newDoc.articles.length,
  };
}

module.exports = {
  diffLawFile,
  lawTitle,
  articleTitle,
  textDiff,
  emptyChanges,
  emptySummary,
};
