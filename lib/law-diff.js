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

function sameText(a, b) {
  const x = plain(a);
  const y = plain(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const shortText = x.length <= y.length ? x : y;
  const longText = x.length <= y.length ? y : x;
  return shortText.length >= 25 && longText.includes(shortText);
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
    .map((s) => law.cleanText(s))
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
  return {
    removed: oldMiddle.slice(0, limit).map((s) => short(s, 240)),
    added: newMiddle.slice(0, limit).map((s) => short(s, 240)),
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

  if (norm(oldA.content) !== norm(newA.content)) {
    const diff = textDiff(oldA.content, newA.content);
    const removed = diff.removed.filter((s) => !sameText(s, oldA.title));
    const added = diff.added.filter((s) => !sameText(s, newA.title));
    if (removed.length || added.length) {
      details.push({
        label: 'Текст статьи',
        textChanged: true,
        removed,
        added,
      });
    }
  }

  return details;
}

function articleChanges(oldDoc, newDoc) {
  const oldMap = new Map(oldDoc.articles.map((a) => [a.num, a]));
  const newMap = new Map(newDoc.articles.map((a) => [a.num, a]));
  const added = [];
  const removed = [];
  const changed = [];

  for (const [num, a] of newMap) {
    if (!oldMap.has(num)) {
      added.push({ num, title: articleTitle(a), punishment: a.punishment || '', stars: a.stars || 0 });
    }
  }
  for (const [num, a] of oldMap) {
    if (!newMap.has(num)) {
      removed.push({ num, title: articleTitle(a), punishment: a.punishment || '', stars: a.stars || 0 });
    }
  }
  for (const [num, a] of newMap) {
    const oldA = oldMap.get(num);
    if (!oldA) continue;
    const details = compareArticle(oldA, a);
    if (details.length) changed.push({ num, title: articleTitle(a), details });
  }

  return { added, removed, changed };
}

function emptyChanges() {
  return { added: [], removed: [], changed: [] };
}

function emptySummary() {
  return { added: 0, removed: 0, changed: 0 };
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
      summary: { added: doc.articles.length, removed: 0, changed: 0 },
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
      summary: { added: 0, removed: doc.articles.length, changed: 0 },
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
  };
  return {
    ...base,
    kind: 'modified',
    articleCount: newDoc.articles.length,
    summary,
    articleChanges: changes,
    textChanged: norm(oldMd) !== norm(newMd),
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
