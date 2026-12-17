/* Разбор законодательных документов на статьи.
   Модуль не зависит от Electron — можно тестировать обычным node. */

function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\u00a0/g, ' ')
    .replace(/\u200b/g, '');
}

const STAR_RULES = {
  1: { banYears: 5, banDays: 5, fineMin: 25000, fineMax: 50000 },
  2: { banYears: 10, banDays: 10, fineMin: 50000, fineMax: 100000 },
  3: { banYears: 15, banDays: 15, fineMin: 100000, fineMax: 135000 },
  4: { banYears: 20, banDays: 20, fineMin: 135000, fineMax: 155000 },
  5: { banYears: 27, banDays: 27, fineMin: 155000, fineMax: 175000 },
};

/* На Nova: 1 месяц лишения свободы = 3 минуты, 1 год = 30 минут. */
function termToMinutes(text) {
  const re = /(?:от\s+)?(\d+)(?:\s*(?:до|[-–—])\s*(\d+))?\s*(лет|год[а]?|месяц(?:а|ев)?)/gi;
  let min = 0, max = 0, found = false;
  const parts = [];
  let m;
  while ((m = re.exec(String(text || '')))) {
    const mult = /год|лет/i.test(m[3]) ? 30 : 3;
    const lo = Number(m[1]);
    const hi = m[2] ? Number(m[2]) : lo;
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) continue;
    min += lo * mult;
    max += hi * mult;
    parts.push(m[0].replace(/\s+/g, ' ').trim());
    found = true;
  }
  if (!found) return null;
  return {
    min,
    max,
    text: min === max ? `${min} мин` : `${min}–${max} мин`,
    source: parts.join(' + '),
  };
}

const CODE_ORDER = {
  'УК': 0, 'АК': 1, 'ДК': 2, 'ПК': 3, 'СК': 4,
  'ТК': 5, 'ЭК': 6, 'ИК': 7, 'КС': 8,
};

function codeFor(title) {
  const t = String(title || '');
  if (/уголовн/i.test(t)) return { code: 'УК', label: 'Уголовный кодекс', order: 0 };
  if (/административн/i.test(t)) return { code: 'АК', label: 'Административный кодекс', order: 1 };
  if (/дорожн/i.test(t)) return { code: 'ДК', label: 'Дорожный кодекс', order: 2 };
  if (/процессуальн/i.test(t)) return { code: 'ПК', label: 'Процессуальный кодекс', order: 3 };
  if (/судебн/i.test(t)) return { code: 'СК', label: 'Судебный кодекс', order: 4 };
  if (/трудов/i.test(t)) return { code: 'ТК', label: 'Трудовой кодекс', order: 5 };
  if (/этическ/i.test(t)) return { code: 'ЭК', label: 'Этический кодекс', order: 6 };
  if (/избирательн/i.test(t)) return { code: 'ИК', label: 'Избирательный кодекс', order: 7 };
  if (/конституц/i.test(t)) return { code: 'КС', label: 'Конституция', order: 8 };
  if (/^положение/i.test(t)) return { code: 'ПЛ', label: 'Положение', order: 9 };
  return { code: 'Закон', label: 'Закон', order: 20 };
}

/* Сокращения документов правил — по той же логике, что «Общие правила проекта» = ОПП:
   инициалы значащих слов названия. */
const RULE_CODE_OVERRIDES = {
  402996: 'ППД',
  406081: 'ПФЗ',
  406084: 'ПЗП',
  406763: 'ПЗТ',
  407655: 'ПОД',
  408658: 'ПМСК',
};
const RULE_CODE_STOP = new Set(['для', 'на', 'по', 'и', 'о', 'об', 'от', 'к', 'в', 'во', 'с', 'со', 'у', 'за', 'из', 'до', 'при', 'над']);

function rulesCode(title, id) {
  if (id && RULE_CODE_OVERRIDES[String(id)]) return RULE_CODE_OVERRIDES[String(id)];
  const t = String(title || '').replace(/^(ВАЖНО|Интересно)\s*/i, '');
  const words = t
    .split(/\s+/)
    .map((w) => w.replace(/^[^A-Za-z\u0410-\u042F\u0430-\u044F\u0401\u0451]+/, '').replace(/[^A-Za-z\u0410-\u042F\u0430-\u044F\u0401\u0451-]+$/, ''))
    .filter((w) => /^[A-Za-z\u0410-\u042F\u0430-\u044F\u0401\u0451]/.test(w));
  const letters = words.filter((w) => !RULE_CODE_STOP.has(w.toLowerCase())).map((w) => w[0].toUpperCase());
  const code = letters.join('').slice(0, 6);
  return code || 'ПРВ';
}

function stripMd(s) {
  return String(s || '')
    .replace(/\\([*_`>#~])/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]+/g, '')
    .replace(/^>\s*/gm, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, ' ')
    .trim();
}

function cleanText(s) {
  return stripMd(s)
    .replace(/^[\s—–-]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cutTitle(s, max = 190) {
  let t = cleanText(s).replace(/\s+[—–-]\s+[\s\S]*$/, '').replace(/\.$/, '').trim();
  if (t.length > 95) {
    const c = t.indexOf(', ');
    if (c >= 42 && c <= 140) t = t.slice(0, c);
  }
  if (t.length > max) {
    const cut = t.slice(0, max);
    const sp = cut.lastIndexOf(' ');
    t = (sp > 80 ? cut.slice(0, sp) : cut).replace(/[,;:.\s]+$/, '') + '…';
  }
  return t;
}

function firstSentence(s, max = 190) {
  const t = cleanText(s);
  const m = t.match(/^(.{20,}?[.!?])(?:\s|$)/);
  return cutTitle(m ? m[1] : t, max);
}

/* Точки внутри сумм (15.000$) не должны считаться концом предложения. */
function protectDots(s) {
  return String(s || '').replace(/(\d)\.(?=\d)/g, '$1\u0001');
}
function restoreDots(s) {
  return String(s || '').replace(/\u0001/g, '.');
}

/* Чистка форумного мусора: zero-width пробелы (ломают markdown-разметку),
   JSON lightbox-галереи XenForo и, для правил, картинки-вложения. */
function sanitizeMd(md, stripImages) {
  let s = String(md || '').replace(/[\u200b\u200c\ufeff]/g, '');
  s = s.replace(/\{\s*"lightbox\\?_close"[^}]*\}/g, '');
  /* Заголовки постов с форума («## Автор (2026-..)», «## Пост 2 — ...») — артефакты, не текст статьи. */
  s = s.replace(/^\s*#{2,6}\s+(?:Пост(?![\p{L}\p{N}])[^\n]*|.*\(\d{4}-\d{2}-\d{2}[^\n]*\)\s*)$/gmu, '');
  if (stripImages) s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
  return s;
}

/* Ключевые слова наказаний: формат правил («| JAIL до 120 минут», «I BAN ...») и законов. */
const PUN_KW = /(jail|ban|warn|штраф|арест|наказан|предупрежден|блокировк|деморган|казн|лишени[а-яё]*\s+свободы|кик|мут|выговор|замечание)/i;
const PUN_TAIL_KEYS = /(jail|ban|warn|mute|кик|мут|выговор|предупрежден)/i;

/* Отрезает хвосты-наказания от заголовка статьи: «... | JAIL на 120 минут | BAN ...», «... . I MUTE ...». */
function stripPunTail(s) {
  let t = cleanText(s);
  for (let k = 0; k < 4; k++) {
    const pipeIdx = t.lastIndexOf('|');
    if (pipeIdx < 10) break;
    const tail = t.slice(pipeIdx + 1).trim();
    if (!tail || !PUN_TAIL_KEYS.test(tail)) break;
    t = t.slice(0, pipeIdx).trim();
  }
  const m = t.match(/\s+I\s+(?:JAIL|BAN|WARN|MUTE|КИК|Устный\s+выговор|выговор)\b/iu);
  if (m && m.index >= 15) t = t.slice(0, m.index).trim();
  return t.replace(/\s+$/, '');
}

/* «MUTE - от 60 до 180 минут | BAN - от 1 до 3 дней» → два отдельных наказания. */
function splitPunishments(p) {
  const s = cleanText(p || '');
  if (!s) return [];
  const parts = s
    .split('|')
    .flatMap((seg) => seg.split(/\s+I\s+(?=(?:JAIL|BAN|WARN|MUTE|КИК|Устный\s+выговор|выговор)\b)/iu))
    .map((x) => x.trim())
    .filter(Boolean);
  return parts.length > 1 ? parts : [s];
}

/* Посты с перечнем внесённых правок («Убрали пункт...», «Добавлен новый пункт...») не нужны:
   актуальный текст статьи уже есть в первом посте. Остальные посты не трогаем. */
function stripChangelogPosts(src) {
  const parts = String(src).split(/(?=^#{2,6}\s)/m);
  const re = /(Убрали пункт|Добавлен\w*\s+пункт|Удал[её]н\w*\s+пункт|Изменения вступ\w* с|Изменения вступают с|\*\*\s*БЫЛО\s*:|\*\*\s*СТАЛО\s*:|Внесены изменения)/i;
  return parts
    .map((part, i) => (i <= 1 || !re.test(part) ? part : ''))
    .join('');
}

function extractPunishment(content) {
  const lines = String(content || '').split(/\r?\n/);
  let punishment = '';
  let fine = '';

  for (let i = 0; i < lines.length; i++) {
    const line = cleanText(lines[i]);
    if (!line) continue;
    const m = line.match(/^наказание\s*[:\-—]\s*(.+)$/i);
    if (m) {
      punishment = m[1];
      const next = cleanText(lines[i + 1] || '');
      if (next && !/^[А-ЯA-Z0-9]/.test(next) && punishment.length < 80) punishment += ' ' + next;
      break;
    }
  }

  const flat = protectDots(cleanText(content));

  /* Санкция после «влечет / наказывается / предусматривает» — самая точная часть. */
  if (!punishment) {
    const re = /(?:наказыва(?:ется|ются)|влеч[её]т|предусматрива(?:ет|ют))(?:\s+собой)?\s+/gi;
    let m, tail = -1;
    while ((m = re.exec(flat))) tail = m.index + m[0].length;
    if (tail >= 0) {
      const rest = flat.slice(tail, tail + 320);
      const end = rest.search(/[.!?](?=\s|$)/);
      let clause = restoreDots(end >= 0 ? rest.slice(0, end) : rest).replace(/\s+/g, ' ').trim();
      clause = clause.replace(/^наложение\s+(?:административного\s+)?/i, '');
      clause = clause.replace(/^штраф[а-яё]*/i, 'Штраф');
      clause = clause.replace(/^лишени[а-яё]*\s+свободы/i, 'лишение свободы');
      clause = clause.replace(/^арест[а-яё]*/i, 'арест');
      if (clause.length > 5) punishment = clause;
    }
  }

  if (!punishment) {
    const dash = /(?:^|\s)[—–-]\s+([^.!?\n\u0001]{0,220}?(?:лишени[а-яё]*\s+свободы|штраф[а-яё]*|арест[а-яё]*|лишени[а-яё]*\s+права|обязательн[а-яё]*\s+работ[а-яё]*|исправительн[а-яё]*\s+работ[а-яё]*)[^.!?\n\u0001]{0,160})/gi;
    let m, last = null;
    while ((m = dash.exec(flat))) last = m[1];
    if (last) punishment = last;
  }
  if (!punishment) {
    const m = flat.match(/([^.!?\n\u0001]{0,200}(?:наказывается|влеч[её]т|предусматривает)[^.!?\n\u0001]{0,260}[.!?]?)/i);
    if (m) punishment = restoreDots(m[1]);
  }
  if (!punishment) {
    const m = flat.match(/([^.!?\n\u0001]{0,120}(?:лишени[а-яё]*\s+свободы|арест[а-яё]*)[^.!?\n\u0001]{0,160}[.!?]?)/i);
    if (m) punishment = restoreDots(m[1]);
  }

  /* Формат правил проекта: наказание — сегмент после «|» в заголовке статьи
     («4.1 DeathMatch (DM) — ... | JAIL до 120 минут») или жирный сегмент в тексте.
     PUN_KW объявлен на уровне модуля. */
  if (!punishment) {
    const firstLine = cleanText(String(content || '').split(/\r?\n/)[0] || '');
    const pipe = firstLine.split('|').slice(1).join('|').replace(/\s+/g, ' ').trim();
    if (pipe && PUN_KW.test(pipe) && pipe.length <= 160) punishment = pipe;
  }
  if (!punishment) {
    const reB = /\*\*([^*]{3,140})\*\*/g;
    let m;
    while ((m = reB.exec(String(content || '')))) {
      const seg = cleanText(m[1]);
      if (PUN_KW.test(seg) && /(\d|до\s|от\s|минут|дней|дн\.|часов|навсегда)/i.test(seg)) {
        punishment = seg;
        break;
      }
    }
  }
  if (!punishment) {
    const m = flat.match(/наказание(?:\s+за[^.!?\n\u0001]{0,80})?\s*[:\-—]\s*([^\n.!?\u0001]{3,180})/i);
    if (m && PUN_KW.test(m[1])) punishment = restoreDots(m[1]);
  }

  punishment = restoreDots(cleanText(punishment)).replace(/\.$/, '').trim();
  if (punishment.length > 320) punishment = punishment.slice(0, 320).replace(/\s+\S*$/, '') + '…';

  const plain = restoreDots(flat);
  const am = plain.match(/(\d[\d\s]*(?:[.,]\d{3})+|\d+)\s*\$/);
  if (am && /штраф/i.test(plain)) fine = am[1].replace(/\s+/g, '') + '$';
  else {
    const fm = plain.match(/(?:штраф[а-яё]*[^.!?\n]{0,120}?доллар[а-яё]*)/i);
    if (fm) fine = cleanText(fm[0]);
  }

  return { punishment, fine };
}

function chapterTitle(line) {
  let s = cleanText(line);
  if (!s) return '';
  s = s.replace(/^#{1,6}\s*/, '').trim();
  if (!/^(?:Глава|ГЛАВА|Раздел|РАЗДЕЛ|Часть|ЧАСТЬ)(?=\s|[:.]|$)/.test(s)) return '';
  return s.replace(/[:.\s]+$/, '');
}

/* Возвращает массив статей с номерами, заголовками, главами и наказаниями. */
function parseDocument(md, meta = {}) {
  let rawSrc = String(md || '').replace(/\r\n/g, '\n');
  if (meta && meta.kind === 'rules') rawSrc = stripChangelogPosts(rawSrc);
  const src = sanitizeMd(rawSrc, meta && meta.kind === 'rules');
  const lines = src.split('\n');
  const articles = [];
  const introLines = [];
  let chapter = '';
  let current = null;
  let inArticle = false;

  const close = (endLine) => {
    if (!current) return;
    const content = lines.slice(current._contentStart, endLine).join('\n').trim();
    current.content = content;
    current.text = cleanText(`${current.heading}\n${content}`);
    const { punishment, fine } = extractPunishment(`${current.heading}\n${content}`);
    current.punishment = punishment;
    current.fine = fine;
    current.punitive = Boolean(punishment);
    articles.push(current);
    current = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const visibleLine = line.replace(/^#{1,6}\s*/, '');
    const ch = chapterTitle(line);
    if (ch) {
      if (current) close(i);
      chapter = ch;
      continue;
    }

    const am = visibleLine.match(/^\s*(?:\*\*)?Статья\s+([0-9]+(?:\.[0-9]+)*)\.?(?:\*\*)?[ \t]*(.*)$/i)
      || visibleLine.match(/^\s*\*\*([0-9]+(?:\.[0-9]+)+\.[0-9]*)\.?\*\*[ \t]*(.*)$/)
      || visibleLine.match(/^\s*\*\*([0-9]+(?:\.[0-9]+)+)\.?\*\*[ \t]*(.*)$/)
      || (visibleLine.length < 260 ? visibleLine.match(/^\s*([0-9]+(?:\.[0-9]+)+)\.?[ \t]+(\S.*)$/) : null);
    if (am) {
      if (current) close(i);
      // Главы, оформленные не заголовком, а жирной строкой.
      const maybeChapter = chapterTitle(line);
      if (maybeChapter) chapter = maybeChapter;

      let rest = (am[2] || '').replace(/^\*+/, '').replace(/\*+\s*$/, '').trim();
      let stars = 0;
      const sm = rest.match(/^((?:\\\*){1,5})\s*/) || rest.match(/^(\*{1,5})\s+/);
      if (sm) {
        stars = (sm[1].match(/\*/g) || []).length;
        rest = rest.slice(sm[0].length).trim();
      }
      let tag = '';
      const tm = rest.match(/^\(([^)]{2,60})\)\s*/);
      if (tm) {
        tag = cleanText(tm[1]);
        rest = rest.slice(tm[0].length).trim();
      }
      rest = rest.replace(/^\*+/, '').trim();

      current = {
        num: am[1],
        chapter,
        stars,
        tag,
        title: '',
        heading: cleanText(rest),
        content: '',
        text: '',
        punishment: '',
        fine: '',
        punitive: false,
        start: 0,
        _contentStart: i + 1,
      };
      inArticle = true;
      continue;
    }

    if (!inArticle) introLines.push(line);
  }
  close(lines.length);

  // Позиция начала статьи в полном тексте — нужна для поиска/скролла.
  const norm = normalize(src);
  for (const a of articles) {
    const key = normalize(`статья ${a.num}`);
    const idx = norm.indexOf(key);
    a.start = idx >= 0 ? idx : 0;
    /* Хвосты-наказания не место в названии: они уже в блоке «Наказание». */
    a.heading = stripPunTail(a.heading);
    if (!a.title) {
      const rest = a.heading;
      a.title = cutTitle(rest) || firstSentence(a.text);
    }
    if (!a.title) a.title = `Статья ${a.num}`;
    const rule = STAR_RULES[a.stars] || null;
    a.starRule = rule;
    a.term = termToMinutes(a.punishment);
    a.banDays = rule ? rule.banDays : 0;
    a.punishments = splitPunishments(a.punishment);
    /* Правиллы: inline-блоки «Было/Стало» и даты вступления изменений внутри статьи —
       актуальный текст идёт до них, остальное отрезаем. */
    if (meta && meta.kind === 'rules' && a.content) {
      a.content = a.content.replace(/^[^\S\n]*\*{0,6}\s*Изменения вступают с[^\n]*$/gim, '');
      // полностью зачёркнутые строки = удалённые пункты, в текущем состоянии не нужны
      a.content = a.content
        .split('\n')
        .filter((ln) => !/^\s*~~[\s\S]*~~\s*$/.test(ln.trim()))
        .join('\n');
      const cm =
        a.content.match(
          /\*\*\s*(?:БЫЛО|СТАЛО|Внесены изменения|Были внесены изменения|Убрали пункт|Добавлен\w*\s+пункт|Удал[её]н\w*\s+пункт)(?![\p{L}\p{N}])/iu
        ) ||
        a.content.match(/(?:^|\n)\s*(?:Внесены изменения|Убрали пункт)/iu) ||
        a.content.match(/(?:^|\n)\s*#{2,6}\s+Пост(?![\p{L}\p{N}])/iu);
      if (cm && cm.index > 0) a.content = a.content.slice(0, cm.index).trim();
      else if (cm) a.content = '';
    }
    /* Первая строка тела — фрагмент наказания («от 60 до 180 минут»): убираем дубль. */
    if (a.punishment && a.content) {
      const punFlat = normalize(a.punishment);
      const cLines = a.content.split('\n');
      const fi = cLines.findIndex((x) => x.trim());
      if (fi >= 0) {
        const firstPlain = normalize(stripMd(cLines[fi])).trim();
        if (firstPlain.length >= 8 && punFlat.includes(firstPlain)) {
          cLines.splice(fi, 1);
          a.content = cLines.join('\n').trim();
        }
      }
    }
    const desc = cleanText(a.heading).replace(/\s+[—–-]\s+[\s\S]*$/, '').trim();
    a.lead = desc && desc.length > a.title.length + 20 ? desc : '';
    /* Диспозиция после «—» в заголовке («4.1 DeathMatch — убийство без IC причины | JAIL...»):
       если это не наказание и её нет в тексте — добавляем в тело статьи. */
    const dm = cleanText(a.heading).match(/^[\s\S]*?\s+[—–-]\s+([\s\S]+)$/);
    const disp = dm ? dm[1].trim() : '';
    const PUN_LIKE = /(лишени[а-яё]*\s+свободы|штраф|арест|обязательн[а-яё]*\s+работ|исправительн[а-яё]*\s+работ|jail|ban|warn|mute|кик|выговор|предупрежден|блокировк)/i;
    const normContent = normalize(stripMd(a.content || ''));
    const bodyParts = [];
    if (a.lead) bodyParts.push(a.lead);
    if (disp && !PUN_LIKE.test(disp) && !normContent.includes(normalize(disp).slice(0, 50))) bodyParts.push(disp);
    if ((a.content || '').trim()) bodyParts.push(a.content);
    else if (!bodyParts.length) bodyParts.push(PUN_LIKE.test(disp) ? desc || a.heading : a.heading);
    a.bodyMd = bodyParts.join('\n\n');
  }

  /* Повторные версии статьи: в законах оставляем последнюю, в правилах — первую
     (актуальный текст в ОП; поздние посты — changelog со старым текстом «Было»).
     Ключ дедупликации — глава+номер: нумерация статей может перезапускаться
     в разных главах/разделах (в Конституции ст. 17 в разных разделах — разные
     статьи, а не версии одной). Порядок — по месту статьи в документе. */
  const byKey = new Map();
  const keepFirst = meta && meta.kind === 'rules';
  articles.forEach((a, idx) => {
    const key = `${a.chapter || ''}|${a.num}`;
    if (keepFirst && byKey.has(key)) return;
    byKey.set(key, { a, idx });
  });
  const uniq = Array.from(byKey.values())
    .sort((x, y) => x.idx - y.idx)
    .map((x) => x.a);

  return { articles: uniq, intro: introLines.join('\n').trim(), fullText: src };
}

function parseArticleQuery(raw) {
  let s = normalize(raw)
    .replace(/[«»"]/g, ' ')
    .replace(/^\s*[§№]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  s = s.replace(/^(?:статья|статьи|ст\.?|article)\s*/i, '').trim();
  s = s.replace(/^\s*[§№]\s*/, '').trim();
  s = s.replace(/(\d)\s*[/,]\s*(\d)/g, '$1.$2');
  const m = s.match(/^(?:([а-яёa-z]{2,5})\s+)?(\d+(?:\.\d+)*)\.?(?:\s+([а-яёa-z]{2,5}))?\s*$/);
  if (!m) return null;
  return { num: m[2], prefix: !/\.\d/.test(m[2]), code: m[1] || m[3] || undefined };
}

/* -------------------- морфология и синонимы для поиска -------------------- */
/* Варианты — префиксы корней: countStarts не требует границы справа, поэтому
   вариант «задержан» находит и «задержание», и «задержанного». */
const TOKEN_GROUPS = [
  { test: (t) => t.startsWith('задержан'), variants: ['задержан'] },
  { test: (t) => t.startsWith('обыск'), variants: ['обыск'] },
  { test: (t) => t.startsWith('свидетел') || t.startsWith('очевид'), variants: ['свидетел', 'очевид'] },
  {
    test: (t) => ['репорт', 'рапорт', 'жалоб', 'обращен'].some((p) => t.startsWith(p)),
    variants: ['репорт', 'рапорт', 'жалоб', 'обращен'],
  },
  { test: (t) => t.startsWith('ордер'), variants: ['ордер', 'постановлен'] },
  { test: (t) => t.startsWith('нарушен') || t.startsWith('правонаруш'), variants: ['нарушен', 'правонаруш'] },
];

const STEM_ENDINGS = [
  'иями', 'ями', 'ыми', 'ими', 'ения', 'ания', 'ого', 'его', 'ому', 'ему',
  'ах', 'ях', 'ов', 'ев', 'ам', 'ям', 'ть', 'ти', 'ии', 'ию', 'ия', 'ие',
  'ая', 'яя', 'ое', 'ее', 'ый', 'ий', 'ой', 'а', 'я', 'у', 'ю', 'е', 'и', 'о',
];

function stemToken(token) {
  const t = String(token || '');
  if (t.length < 6) return t;
  for (const e of STEM_ENDINGS) {
    if (t.endsWith(e) && t.length - e.length >= 4) return t.slice(0, -e.length);
  }
  return t;
}

function tokenVariants(token) {
  const t = normalize(token);
  if (!t) return [];
  for (const g of TOKEN_GROUPS) {
    if (g.test(t)) return [...new Set([t, ...g.variants])];
  }
  const stem = stemToken(t);
  return stem && stem !== t ? [t, stem] : [t];
}

module.exports = {
  normalize,
  stripMd,
  cleanText,
  sanitizeMd,
  stripPunTail,
  splitPunishments,
  codeFor,
  rulesCode,
  parseDocument,
  parseArticleQuery,
  tokenVariants,
  stemToken,
  STAR_RULES,
  CODE_ORDER,
};
