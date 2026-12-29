/*Разбор законодательных документов на статьи.
   Модуль не зависит от Electron — можно тестировать обычным node. */
const { getServer } = require('./servers');
const { createHash } = require('node:crypto');

function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '');
}

/* --------------------- числительные (RMRP: «семи лет») --------------------- */
const NUM_WORDS = {
  ноль: 0, один: 1, одна: 1, одно: 1, одного: 1, одной: 1, одну: 1,
  два: 2, две: 2, двух: 2, пары: 2,
  три: 3, трех: 3, троих: 3,
  четыре: 4, четырех: 4,
  пять: 5, пяти: 5,
  шесть: 6, шести: 6,
  семь: 7, семи: 7,
  восемь: 8, восьми: 8,
  девять: 9, девяти: 9,
  десять: 10, десяти: 10,
  одиннадцать: 11, одиннадцати: 11,
  двенадцать: 12, двенадцати: 12,
  тринадцать: 13, тринадцати: 13,
  четырнадцать: 14, четырнадцати: 14,
  пятнадцать: 15, пятнадцати: 15,
  шестнадцать: 16, шестнадцати: 16,
  семнадцать: 17, семнадцати: 17,
  восемнадцать: 18, восемнадцати: 18,
  девятнадцать: 19, девятнадцати: 19,
  двадцать: 20, двадцати: 20,
  тридцать: 30, тридцати: 30,
  сорок: 40, сорока: 40,
  пятьдесят: 50, пятидесяти: 50,
  шестьдесят: 60, шестидесяти: 60,
  семьдесят: 70, семидесяти: 70,
  восемьдесят: 80, восьмидесяти: 80,
  девяносто: 90, девяноста: 90,
  сто: 100, ста: 100,
  двести: 200, двухсот: 200,
  триста: 300, трехсот: 300,
  четыреста: 400, четырехсот: 400,
  пятьсот: 500, пятисот: 500,
  шестьсот: 600, шестисот: 600,
  семьсот: 700, семисот: 700,
  восемьсот: 800, восьмисот: 800,
  девятьсот: 900, девятисот: 900,
  тысяча: 1000, тысячи: 1000, тысяч: 1000,
  миллион: 1000000, миллиона: 1000000, миллионов: 1000000,
};

function parseNumTokens(tokens) {
  let total = 0, current = 0;
  for (const t of tokens) {
    if (/^\d+$/.test(t)) { current += Number(t); continue; }
    const v = NUM_WORDS[t];
    if (v == null) continue;
    if (v >= 1000) { total += (current || 1) * v; current = 0; }
    else current += v;
  }
  return total + current;
}

function unitKind(tok) {
  if (/^(лет|год|года|году|годом|годы|годов)$/.test(tok)) return 'year';
  if (/^месяц/.test(tok)) return 'month';
  if (/^(суток|сутки|сутка|суткам|день|дня|дней|дням|днями)$/.test(tok)) return 'day';
  if (/^(час|часа|часов|часам)$/.test(tok)) return 'hour';
  if (/^минут/.test(tok)) return 'minute';
  return null;
}

const NUM_TOKEN_RE = /^(?:\d+|от|до|и|[-–—])$/;

/* Все длительности в тексте: [{min,max,unit,raw}]. Понимает числа словами. */
function extractDurations(text) {
  const tokens = normalize(text).match(/\d+|[а-я]+|[-–—]/g) || [];
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const kind = unitKind(tokens[i]);
    if (!kind) continue;
    const win = [];
    for (let j = i - 1; j >= 0 && win.length < 8; j--) {
      const t = tokens[j];
      if (NUM_TOKEN_RE.test(t) || NUM_WORDS[t] != null) win.unshift(t);
      else break;
    }
    if (!win.length) continue;
    const groups = [];
    let cur = [];
    const flush = () => { if (cur.length) { const n = parseNumTokens(cur); if (n > 0) groups.push(n); cur = []; } };
    for (const t of win) {
      if (t === 'до' || t === '-' || t === '–' || t === '—') flush();
      else if (t !== 'от' && t !== 'и') cur.push(t);
    }
    flush();
    if (!groups.length) continue;
    out.push({
      min: groups[0],
      max: groups.length > 1 ? groups[groups.length - 1] : groups[0],
      unit: kind,
      raw: [...win, tokens[i]].join(' '),
    });
  }
  const merged = [];
  for (const d of out) {
    const prev = merged[merged.length - 1];
    if (prev && prev.unit === d.unit && /^до\s/.test(d.raw) && /^от\s/.test(prev.raw)) {
      prev.max = d.max;
      prev.raw += ' ' + d.raw;
      prev.qualifier = 'range';
    } else {
      merged.push({ ...d, qualifier: d.min !== d.max ? 'range' : /^до\s/.test(d.raw) ? 'up-to' : /^от\s/.test(d.raw) ? 'from' : 'fixed' });
    }
  }
  return merged;
}

/* Срок приговора в месяцах (для итогов калькулятора): 1 год = 12 мес. */
function sentenceMonthsFromText(text) {
  let min = 0, max = 0, found = false;
  for (const d of extractDurations(text)) {
    const mult = d.unit === 'year' ? 12 : d.unit === 'month' ? 1 : 0;
    if (!mult) continue;
    min += d.min * mult;
    max += d.max * mult;
    found = true;
  }
  return found ? { min, max } : null;
}

const STAR_RULES = {
  1: { banYears: 5, banDays: 5, fineMin: 25000, fineMax: 50000 },
  2: { banYears: 10, banDays: 10, fineMin: 50000, fineMax: 100000 },
  3: { banYears: 15, banDays: 15, fineMin: 100000, fineMax: 135000 },
  4: { banYears: 20, banDays: 20, fineMin: 135000, fineMax: 155000 },
  5: { banYears: 27, banDays: 27, fineMin: 155000, fineMax: 175000 },
};

/* Пересчёт процессуальных сроков в реальные минуты по профилю сервера.
   Nova SA: 1 месяц = 3 мин, 1 год = 30 мин. Для Mirage/New Era — только явные
   OOC-диапазоны «((20 - 45 мин))». RMRP: КоАП — 1 игровой день = 1 реальная минута. */
function termToMinutes(text, meta = {}) {
  const s = String(text || '');
  const server = getServer(meta && meta.server);

  /* Явный OOC-диапазон в тексте закона. */
  const ex = s.match(/\(\(\s*(?:от\s+)?(\d+)\s*(?:(?:до|[-–—])\s*(\d+))?\s*(?:мин|минут)/i);
  if (ex) {
    const lo = Number(ex[1]);
    const hi = ex[2] ? Number(ex[2]) : lo;
    if (Number.isFinite(lo) && Number.isFinite(hi)) {
      return {
        min: lo,
        max: hi,
        text: lo === hi ? `${lo} мин` : `${lo}–${hi} мин`,
        source: ex[0].replace(/\s+/g, ' ').trim(),
      };
    }
  }

  const durations = extractDurations(s);
  if (!durations.length) return null;

  if (server.termMode === 'sa') {
    const yearMin = server.termYearMin || 30;
    const monthMin = server.termMonthMin || 3;
    let min = 0, max = 0, found = false;
    const parts = [];
    for (const d of durations) {
      let mult = 0;
      if (d.unit === 'year') mult = yearMin;
      else if (d.unit === 'month') mult = monthMin;
      if (!mult) continue;
      min += d.min * mult;
      max += d.max * mult;
      parts.push(d.raw);
      found = true;
    }
    if (found) {
      return {
        min,
        max,
        text: min === max ? `${min} мин` : `${min}–${max} мин`,
        source: parts.join(' + '),
      };
    }
    return null;
  }

  if ((server.termMode === 'rmrp' || server.id === 'nova-newera') && /административн/i.test(meta.title || '')) {
    let min = 0, max = 0, found = false;
    const parts = [];
    for (const d of durations) {
      let mult = 0;
      if (d.unit === 'day') mult = 1; // 1 игровой день = 1 реальная минута
      else if (server.id === 'rmrp' && d.unit === 'hour') mult = 1 / 60;
      if (!mult) continue;
      min += d.min * mult;
      max += d.max * mult;
      parts.push(d.raw);
      found = true;
    }
    if (found) {
      const lo = Math.round(min), hi = Math.round(max);
      return {
        min: lo,
        max: hi,
        text: lo === hi ? `${lo} мин` : `${lo}–${hi} мин`,
        source: parts.join(' + ') + ' · 1 игровой день = 1 реальная минута',
      };
    }
  }
  return null;
}

const CODE_ORDER = {
  'УК': 0, 'АК': 1, 'ДК': 2, 'ПК': 3, 'УПК': 4, 'СК': 5,
  'ТК': 6, 'ЭК': 7, 'ИК': 8, 'КС': 9,
};

function codeFor(title) {
  const t = String(title || '');
  if (/уголовно-процессуальн/i.test(t)) return { code: 'УПК', label: 'Уголовно-процессуальный кодекс', order: 4 };
  if (/уголовн/i.test(t)) return { code: 'УК', label: 'Уголовный кодекс', order: 0 };
  if (/административн/i.test(t)) return { code: 'АК', label: 'Административный кодекс', order: 1 };
  if (/дорожн/i.test(t)) return { code: 'ДК', label: 'Дорожный кодекс', order: 2 };
  if (/процессуальн/i.test(t)) return { code: 'ПК', label: 'Процессуальный кодекс', order: 3 };
  if (/кодекс об административн/i.test(t)) return { code: 'АК', label: 'Кодекс об административных правонарушениях', order: 1 };
  if (/судебн/i.test(t)) return { code: 'СК', label: 'Судебный кодекс', order: 5 };
  if (/трудов/i.test(t)) return { code: 'ТК', label: 'Трудовой кодекс', order: 6 };
  if (/этическ/i.test(t)) return { code: 'ЭК', label: 'Этический кодекс', order: 7 };
  if (/избирательн/i.test(t)) return { code: 'ИК', label: 'Избирательный кодекс', order: 8 };
  if (/конституц/i.test(t)) return { code: 'КС', label: 'Конституция', order: 9 };
  if (/^положение/i.test(t)) return { code: 'ПЛ', label: 'Положение', order: 10 };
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
  let s = String(md || '').replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '').replace(/\u00a0/g, ' ');
  s = s.replace(/\{\s*"lightbox\\?_close"[^}]*\}/g, '');
  /* Битая картинка-заглушка из спама форума Mirage (повторяется в 220 местах,
     хост не отвечает) — убираем, чтобы не висели пустые изображения. */
  s = s.replace(/!\[IMG-1301\(1\)\.png\]\(https:\/\/i\.postimg\.cc\/85qH65Fz\/IMG-1301\(1\)\.png\)/g, '');
  /* Заголовки постов с форума («## Автор (2026-..)», «## Пост 2 — ...») — артефакты, не текст статьи. */
  s = s.replace(/^\s*#{2,6}\s+(?:Пост(?![\p{L}\p{N}])[^\n]*|.*\(\d{4}-\d{2}-\d{2}[^\n]*\)\s*)$/gmu, '');
  if (stripImages) s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
  return s;
}

/* Ключевые слова наказаний: формат правил («| JAIL до 120 минут», «I BAN ...») и законов. */
const PUN_KW = /(jail|ban|warn|mute|pacifist|штраф|арест|наказан|предупрежден|блокировк|деморган|казн|лишени[а-яё]*\s+свободы|кик|мут|выговор|замечание)/i;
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

/* RMRP: хвосты-наказания правил в квадратных скобках: «... [Ban 31 день]». */
function stripRulePunTail(s) {
  let t = cleanText(s);
  for (let k = 0; k < 4; k++) {
    const m = t.match(/\s*\[([^\]\n]{2,140})\]\s*$/);
    if (!m) break;
    const inner = cleanText(m[1]);
    if (!inner || !/(?:ban|demorgan|warn|mute|выговор|предупрежд|pacifist|respawn|снят|голос|кик|бан|мут|деморган|приговор)/i.test(inner)) break;
    t = t.slice(0, m.index).trim();
  }
  return t.replace(/[.:;\s]+$/, '');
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

function extractPunishment(content, opts = {}) {
  const lines = String(content || '').split(/\r?\n/);
  let punishment = '';
  let fine = '';

  /* RMRP: административные наказания правил в квадратных скобках в конце пункта:
     [Ban 31 день], [Demorgan 120 минут], [Warn], [Выговор / Снятие] и т.п. */
  if (opts.server === 'rmrp' && opts.kind === 'rules') {
    const found = [];
    const reBr = /\[([^\]]{2,4000})\](?!\()/g;
    let bm;
    while ((bm = reBr.exec(String(content || '')))) {
      const inner = cleanText(bm[1]);
      if (!inner) continue;
      if (!/(?:ban|demorgan|warn|mute|выговор|предупрежд|pacifist|respawn|снят|голос|кик|бан|мут|деморган|приговор|выговор)/i.test(inner)) continue;
      if (/^\+?\d+$/.test(inner)) continue;
      if (!found.includes(inner)) found.push(inner);
    }
    if (found.length) {
      return { punishment: found.join(' | '), fine: '' };
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = cleanText(lines[i]);
    if (!line) continue;
    const m = line.match(/^(?:наказание|санкция)\s*[:.\-—]\s*(.*)$/i);
    if (m) {
      punishment = m[1];
      if (!punishment) {
        const next = lines.slice(i + 1).find((x) => cleanText(x));
        if (next && !/^\s*(?:#{1,6}|\*?Примечание)/i.test(next)) punishment = cleanText(next);
      }
      if (punishment) break;
    }
  }

  if (!punishment && opts.kind === 'rules') {
    const firstLine = cleanText(String(content || '').split(/\r?\n/)[0] || '');
    const tail = firstLine.split('|').slice(1).join(' | ').trim();
    if (tail && PUN_KW.test(tail)) punishment = tail;
  }
  const flat = protectDots(cleanText(content));

  /* Санкция после «влечет / наказывается / предусматривает» — самая точная часть.
     Берём первое упоминание с реальным наказанием, а не последнее: в примечании
     может быть ссылка «уклонение влечёт уголовную ответственность по ст. …». */
  if (!punishment) {
    const re = /(?:наказыва(?:ется|ются)|влеч[её]т|предусматрива(?:ет|ют))(?:\s+собой)?\s+/gi;
    const PUN_CLAUSE = new RegExp(PUN_KW.source + '|лишени[а-яё]*\\s+свободы|лишени[а-яё]*\\s+права|работ[а-яё]*|запрет|аннулирован|приостановлен', 'i');
    let m, fallback = '';
    while ((m = re.exec(flat))) {
      const tail = m.index + m[0].length;
      const rest = flat.slice(tail, tail + 320);
      const end = rest.search(/[.!?](?=\s|$)/);
      let clause = restoreDots(end >= 0 ? rest.slice(0, end) : rest).replace(/\s+/g, ' ').trim();
      clause = clause.replace(/^наложение\s+(?:административного\s+)?/i, '');
      clause = clause.replace(/^штраф[а-яё]*/i, 'Штраф');
      clause = clause.replace(/^лишени[а-яё]*\s+свободы/i, 'лишение свободы');
      clause = clause.replace(/^арест[а-яё]*/i, 'арест');
      if (clause.length <= 5) continue;
      if (PUN_CLAUSE.test(clause)) { punishment = clause; break; }
      fallback = clause;
    }
    if (!punishment && fallback) punishment = fallback;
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
  // Keep the complete source sanction, including conditional OOC alternatives.

  const plain = restoreDots(flat);
  const fineSrc = restoreDots(cleanText(punishment)) || plain;
  const dollars = [];
  if (/штраф/i.test(fineSrc)) {
    const reUsd = /(?:\$\s*(\d[\d\s]*(?:[.,]\d{3})+|\d+)|(\d[\d\s]*(?:[.,]\d{3})+|\d+)\s*\$)/g;
    let um;
    while ((um = reUsd.exec(fineSrc))) {
      const amount = (um[1] || um[2] || '').replace(/\s+/g, '');
      if (amount && !dollars.includes(amount)) dollars.push(amount);
    }
  }
  if (dollars.length) fine = dollars.length > 1 ? `${dollars[0]}–${dollars[dollars.length - 1]}$` : `${dollars[0]}$`;
  else {
    const fm = fineSrc.match(/(?:штраф[а-яё]*[^.!?\n]{0,120}?доллар[а-яё]*)/i);
    if (fm) fine = cleanText(fm[0]);
    else {
      const rubs = [...fineSrc.matchAll(/(\d[\d\s]*(?:[.,]\d{3})+|\d+)\s*\)?\s*(?:рублей|рубля|рубль|руб\.?|₽)/gi)]
        .map((x) => x[1].replace(/\s+/g, ''))
        .filter((v, i, arr) => v && arr.indexOf(v) === i);
      if (rubs.length && /(?:штраф|₽|руб)/i.test(fineSrc)) {
        fine = rubs.length > 1 ? `${rubs[0]}–${rubs[rubs.length - 1]} руб.` : `${rubs[0]} руб.`;
      }
    }
  }

  return { punishment, fine };
}

function chapterTitle(line) {
  let s = cleanText(line);
  if (!s) return '';
  s = s.replace(/^#{1,6}\s*/, '').trim();
  if (!/^(?:Глава|Раздел|Часть|Приложение)(?=\s|[:.]|$)/i.test(s)) return '';
  return s.replace(/[:.\s]+$/, '');
}

/* --------------------- части статей и звёзды --------------------- */
function countStarMarks(text) {
  // A СПРП sanction can split its star marker with Markdown emphasis.
  // Count only solid stars within one explicit marker, never across clauses.
  const marker = /СПРП\s*\*{0,8}\s*[«"“]\s*([★☆*\\_ \t]+)\s*[»"”]/gi;
  let typedMax = 0;
  let typed = false;
  for (const m of String(text || '').matchAll(marker)) {
    typed = true;
    typedMax = Math.max(typedMax, (m[1].match(/★/g) || []).length);
  }
  if (typed) return typedMax;
  let max = 0;
  const re = /[★☆]+/g;
  let m;
  while ((m = re.exec(String(text || '')))) {
    const s = m[0];
    if (!s.includes('★')) continue;
    const n = (s.match(/★/g) || []).length;
    if (n > max) max = n;
  }
  return max;
}

function preprocessForServer(raw, meta, server) {
  let s = String(raw || '');
  if (server.id === 'rmrp') {
    // Preserve substantive chapters and appendices from later posts, omit only change notices.
    s = s.split(/(?=^##\s+Пост\s+\d+|^####\s+Пост\s+·)/m)
      .filter((post, i) => !i || !/^\s*\*{0,8}(?:Обновлено|Добавлено|Утратил[аи]?\s+силу|Отменено|Изменено|Удалено|Внесены изменения)\*{0,8}\s*:/i.test(post.slice(post.indexOf('\n') + 1)))
      .join('');
    // TOC: строки-ссылки — не текст закона.
    s = s
      .split('\n')
      .filter((ln) => !/^>\s*(?:[-*]\s*)?\[.*\]\((?:#|https?:[^)]*#)/.test(ln))
      .join('\n');
    // Разворачиваем ссылки-якоря: [**Статья 37. Убийство**](#...) → **Статья 37. Убийство**.
    s = s.replace(/\[([^\]]+)\]\(#[^)]*\)/g, '$1');
    s = s.replace(/^>\s*Нажмите, чтобы раскрыть[^\n]*$/gim, '');
  }
  return s;
}

/* Реальный срок лишения свободы. Для Horizon берём только наказания, где прямо
   есть лишение свободы/арест/тюрьма: таблица запрета госслужбы (ст. 4.13) —
   это не срок заключения. Наказание приоритетнее заголовка, иначе один и тот
   же срок в заголовке и в санкции складывался дважды (1 год → 60 мин). */
const JAIL_RE = /(лишени[а-яё]*\s+свободы|арест|заключени|тюрьм|jail)/i;
function termFromPunishment(punishment, fallback, meta = {}) {
  const server = getServer(meta && meta.server);
  const pun = String(punishment || '').trim();
  const fb = String(fallback || '').trim();
  if (server.termMode === 'sa' && !JAIL_RE.test(`${pun}\n${fb}`)) return null;
  if (pun) {
    const t = termToMinutes(pun, meta);
    if (t) return t;
  }
  return fb ? termToMinutes(fb, meta) : null;
}

/* «Комментарии законодателя» после статей (Horizon УК и др.) — отдельный блок
   документа, а не хвост последней статьи. Всё после комментариев (посты-правки)
   в разбор законов не берём. */
function extractLegislatorNotes(src) {
  const raw = String(src || '');
  const lines = raw.split('\n');
  const cleanLine = (l) => l.replace(/[\u200b\u200c\ufeff]/g, '');
  const start = lines.findIndex((l) => /^\s*(?:#{1,6}\s*)?\*{0,8}\s*Комментарии\s+(?:законодателя|к\s+статьям|к\s+АК|к\s+УК|к\s+ДК)/i.test(cleanLine(l)));
  if (start < 0) return { src: raw, notes: '' };
  let end = lines.length;
  for (let j = start + 1; j < lines.length; j++) {
    const l = cleanLine(lines[j]);
    if (/^#{2,6}\s+Пост(?:\s|$|\d)/i.test(l) || /^#{2,6}\s+.*\(\d{4}-\d{2}-\d{2}/.test(l) || /^\*{0,2}Изменения\s+закона/i.test(l)) {
      end = j;
      break;
    }
  }
  const notes = sanitizeMd(lines.slice(start + 1, end).join('\n'), false).trim();
  return { src: lines.slice(0, start).join('\n'), notes };
}

function makePart(chunk, label, headerStars, meta, server) {
  const { punishment, fine } = extractPunishment(chunk, { server: server.id, kind: meta.kind });
  let stars = countStarMarks(chunk);
  if (!stars && headerStars) stars = headerStars;
  const tagMatch = String(chunk).match(/\*?\[([^\]]{2,100})\]\*?/);
  const tag = tagMatch ? cleanText(tagMatch[1]) : '';
  const term = termFromPunishment(punishment, chunk, { ...meta, server: server.id });
  const sm = sentenceMonthsFromText(punishment || chunk);
  return {
    label: label || '',
    tag,
    stars,
    text: cleanText(chunk),
    punishment,
    fine,
    term,
    sentence: sm,
    punitive: Boolean(punishment),
  };
}

function splitArticleParts(a, meta, server) {
  const content = String(a.content || '');
  const parts = [];

  if (meta.kind !== 'rules' && (server.id === 'nova-mirage' || server.id === 'nova-newera')) {
    // **ч. 1** **★★★** ... **Наказание:** ...
    const re = /^\s*\*{0,8}ч\.?\*{0,8}\s*(\d+)\.?\*{0,8}(?=\s|$)/gmi;
    const marks = [];
    let m;
    while ((m = re.exec(content))) marks.push({ idx: m.index, label: `ч. ${m[1]}` });
    if (marks.length) {
      for (let i = 0; i < marks.length; i++) {
        const start = marks[i].idx;
        const end = i + 1 < marks.length ? marks[i + 1].idx : content.length;
        const part = makePart(content.slice(start, end).trim(), marks[i].label, a.stars, meta, server);
        if (!part.tag) part.tag = a.tag || '';
        parts.push(part);
      }
      return parts;
    }
  }

  if (meta.kind !== 'rules' && server.id === 'rmrp') {
    // 37.1. ... / 18-1.1. ... — пункты статьи
    const esc = String(a.num || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`^\\s*\\*{0,8}(${esc}\\.\\d+(?:\\.\\d+)*)\\*{0,8}\\.?\\*{0,8}[ \\t]+`, 'gm');
    const marks = [];
    let m;
    while ((m = re.exec(content))) marks.push({ idx: m.index, label: m[1] });
    if (marks.length) {
      for (let i = 0; i < marks.length; i++) {
        const start = marks[i].idx;
        const end = i + 1 < marks.length ? marks[i + 1].idx : content.length;
        parts.push(makePart(content.slice(start, end).trim(), marks[i].label, 0, meta, server));
      }
      return parts;
    }
  }

  return parts;
}

/* Only categories explicitly identifiable as general provisions, never sanction rows. */
function isGeneralProvision(a, meta, server) {
  const code = codeFor(meta.title || '').code;
  const n = Number(String(a.num).split('.')[0]);
  if (meta.kind === 'rules') return false;
  if (['ПК','УПК'].includes(code) && !/^\s*\*{0,8}(?:Наказание|Санкция)\*{0,8}\s*[:.]/im.test(a.sourceContent || '')) return true;
  if (server.id === 'nova-newera' && code === 'УК' && n <= 5) return true;
  if (server.id === 'nova-newera' && code === 'АК' && n <= 10) return true;
  if (server.id === 'nova-sa' && code === 'УК' && ['4.11','4.14','4.15'].includes(a.num)) return true;
  if (server.id === 'nova-mirage' && ((code === 'УК' && n <= 5) || (code === 'АК' && a.num === '4.1') || (code === 'ДК' && a.num === '1.19'))) return true;
  if (server.id === 'rmrp' && code === 'УК' && n <= 36) return true;
  return /^(?:Общие положения|Общая часть|Общие правила назначения наказания|Категории преступлений|Виды (?:уголовных|административных) наказаний)(?:\b|[.\s:])/i.test(a.heading || '');
}

/* Extract a bound only from a named fine; don't mix compensation, bail, or alternative amounts. */
function moneyRangeFromPunishment(text) {
  let s = cleanText(text || '');
  if (!/штраф/i.test(s)) return null;
  // Russian law often spells out numbers and gives exact digits in parentheses.
  s = s.replace(/((?:[а-яё]+\s+){1,9})\((\d[\d., ]*)\)/gi, (all, words, digits) => {
    const ts = normalize(words).trim().split(/\s+/);
    let i = ts.length;
    while (i > 0 && NUM_WORDS[ts[i-1]] != null) i--;
    if (i === ts.length) return all;
    return (i ? ts.slice(0,i).join(' ')+' ' : '') + digits;
  });
  s = s.replace(/([$₽])\s*(\d{1,3}(?:[. ,]\d{3})+|\d+)/g,'$2$1');
  const num = '(\\d{1,3}(?:[. ,\\u00a0]\\d{3})+|\\d+)';
  const cur = '(?:\\$|₽|руб(?:лей|ля|ль|\\.)?|доллар(?:ов|а)?)';
  const clause = s.split(/(?:компенсац|возмещени|конфискац|залог|при повторном|при первом)/i)[0];
  const fromTo = new RegExp('(?:от\\s+)?' + num + '\\s*(?:' + cur + ')?\\s*(?:до|[-–—])\\s*' + num + '\\s*' + cur, 'i');
  const m = clause.match(fromTo);
  const amount = (x) => Number(x.replace(/[. ,\u00a0]/g, ''));
  const currency = /(?:руб|₽)/i.test(clause) ? '₽' : '$';
  if (m) {
    const min = amount(m[1]), max = amount(m[2]);
    if (min <= max) return {min,max,qualifier:'range',kind:'fine',currency,text:m[1]+'–'+m[2]+currency};
  }
  const up = clause.match(new RegExp('(до|от)\\s+'+num+'\\s*'+cur, 'i'));
  if (up) {
    const value = amount(up[2]), qualifier = /^до$/i.test(up[1]) ? 'up-to' : 'from';
    return {min:qualifier==='from'?value:null,max:qualifier==='up-to'?value:null,qualifier,kind:'fine',currency,text:up[1]+' '+up[2]+currency};
  }
  const fixed = clause.match(new RegExp(num+'\\s*'+cur, 'i'));
  if (!fixed) return null;
  const value=amount(fixed[1]);
  return {min:value,max:value,qualifier:'fixed',kind:'fine',currency,text:fixed[1]+currency};
}

/* Возвращает массив статей с номерами, заголовками, главами и наказаниями. */
function parseDocument(md, meta = {}) {
  const server = getServer(meta && meta.server);
  const isRMRP = server.id === 'rmrp';
  let rawSrc = preprocessForServer(String(md || '').replace(/\r\n/g, '\n'), meta, server);
  if (meta && meta.kind === 'rules') rawSrc = stripChangelogPosts(rawSrc);
  const extracted = extractLegislatorNotes(rawSrc);
  const notes = extracted.notes;
  rawSrc = extracted.src;
  if (isRMRP && meta.kind === 'rules') {
    rawSrc = rawSrc.replace(/!\[([^\]]*)\]\((https?:[^)\s]+)(?:\s+"[^"]*")?\)/g, (_m,label,url) => `[Карта / изображение${label ? ': '+label : ''}](${url})`);
  }
  const src = sanitizeMd(rawSrc, meta && meta.kind === 'rules');
  const lines = src.split('\n');
  const articles = [];
  const introLines = [];
  let chapter = '';
  let section = '';
  let current = null;
  const lineOffsets = [];
  let runningOffset = 0;
  for (const ln of lines) { lineOffsets.push(runningOffset); runningOffset += ln.length + 1; }
  let inArticle = false;

  const close = (endLine) => {
    if (!current) return;
    const content = lines.slice(current._contentStart, endLine).join('\n').trim();
    current.content = content;
    current.sourceContent = content;
    if (!current.tag) {
      // Mirage jurisdiction labels are commonly on their own line immediately after the heading.
      const leading = content.split(/\r?\n/).filter(line => line.trim()).slice(0, 3).join('\n');
      const marker = leading.match(/^\s*\*{0,8}\[([^\]]*(?:региональн|федеральн|финансов|военн)[^\]]*)\]\*{0,8}\s*(?:$|\n)/im);
      if (marker) current.tag = cleanText(marker[1]);
    }
    current.text = cleanText(`${current.heading}\n${content}`);
    const { punishment, fine } = extractPunishment(`${current.heading}\n${content}`, { server: server.id, kind: meta.kind });
    current.punishment = punishment;
    current.fine = fine;
    current.punitive = Boolean(punishment);
    articles.push(current);
    current = null;
  };

  const NUM = '([0-9]+(?:[.\\-][0-9]+)*)';
  // Published New Era documents use the mixed-language heading "Стarticle";
  // Horizon ПК 5.5.1 has the isolated typo "Стать". Keep the raw source intact.
  const articleWord = server.id === 'nova-newera' && meta.kind !== 'rules'
    ? '(?:Статья|Стarticle)'
    : server.id === 'nova-sa' && String(meta.id) === '411154'
      ? '(?:Статья|Стать(?=[ \\t*]+5\\.5\\.1(?:[.\\s*]|$)))'
      : 'Статья';
  const reArticle = new RegExp(`^\\s*\\*{0,8}${articleWord}[ \\t*]+${NUM}\\*{0,8}\\.?\\*{0,8}[ \\t]*(.*)$`, 'i');
  const reBoldDep = /^\s*\*{2,8}([0-9]+(?:\.[0-9]+)+)\.?\*{2,8}[ \t]*(.*)$/;
  const reBold = /^\s*\*\*([0-9]+(?:\.[0-9]+)+)\.?\*\*[ \t]*(.*)$/;
  const rePlain = /^\s*([0-9]+(?:\.[0-9]+)+)\.?[ \t]+(\S.*)$/;
  const reRuleBoldTitle = /^\s*\*{2,8}([0-9]+(?:\.[0-9]+)+)\.?[ \t]+(\S.*)$/;
  const allowPlain = !isRMRP || (meta && meta.kind === 'rules');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const visibleLine = line.replace(/^#{1,6}\s*/, '');
    const ch = chapterTitle(line);
    if (ch) {
      if (current) close(i);
      if (/^(?:Раздел|Часть|Приложение)\b/i.test(ch) || /^(?:Раздел|Часть|Приложение)\s/i.test(ch)) section = ch;
      chapter = ch;
      // Keep appendix as an indexable section even without formal Статья headings.
      if (/^Приложение\s/i.test(ch)) {
        const n = ch.match(/№\s*(\d+)/);
        if (n) {
          current = { rawHeading: line, num: 'Приложение ' + n[1], chapter: ch, section, stars: 0, tag: '', title: ch, heading: ch, content: '', text: '', punishment: '', fine: '', punitive: false, start: lineOffsets[i], _contentStart: i + 1, appendix: true };
          inArticle = true;
        }
      }
      continue;
    }

    // Horizon ДК75 includes nested items 2.1/2.2; the sanction belongs to article 75.
    const dk75Nested = server.id === 'nova-sa' && String(meta.id) === '411156' &&
      current && current.num === '75' && /^\s*2\.[12]\.(?:\s|$)/.test(visibleLine);
    const am = visibleLine.match(reArticle)
      || (!isRMRP && visibleLine.match(reBoldDep))
      || (!isRMRP && visibleLine.match(reBold))
      || (meta.kind === 'rules' ? visibleLine.match(reRuleBoldTitle) : null)
      || (allowPlain && !dk75Nested ? visibleLine.match(rePlain) : null);
    if (am) {
      if (current) close(i);
      // Главы, оформленные не заголовком, а жирной строкой.
      const maybeChapter = chapterTitle(line);
      if (maybeChapter) chapter = maybeChapter;

      let rest = (am[2] || '').trim();
      let stars = 0;
      let sm = rest.match(/^\*{0,2}(★{1,10})\*{0,2}\s*/);
      if (sm) {
        stars = sm[1].length;
        rest = rest.slice(sm[0].length).trim();
      } else {
        sm = rest.match(/^((?:\\\*){1,5})\s*/) || rest.match(/^(\*{1,5})\s+/);
        if (sm) {
          stars = (sm[1].match(/\*/g) || []).length;
          rest = rest.slice(sm[0].length).trim();
        }
      }
      let tag = '';
      const tm = rest.match(/^\*\[([^\]]{2,80})\]\*\s*/)
        || rest.match(/^\*\*\(([^)]{2,80})\)\*\*\s*/)
        || rest.match(/^\(([^)]{2,60})\)\s*/);
      if (tm) {
        tag = cleanText(tm[1]);
        rest = rest.slice(tm[0].length).trim();
      }
      rest = rest.replace(/^\*+/, '').trim();

      current = {
        rawHeading: line,
        num: am[1].replace(/\.+$/, ''),
        chapter,
        section,
        stars,
        tag,
        title: '',
        heading: cleanText(rest),
        content: '',
        text: '',
        punishment: '',
        fine: '',
        punitive: false,
        start: lineOffsets[i],
        _contentStart: i + 1,
      };
      inArticle = true;
      continue;
    }

    if (!inArticle) introLines.push(line);
  }
  close(lines.length);

  // Позиция начала статьи в полном тексте — нужна для поиска/скролла.
  for (const a of articles) {
    /* Хвосты-наказания не место в названии: они уже в блоке «Наказание». */
    a.heading = stripPunTail(a.heading);
    if (!a.title) {
      const rest = a.heading;
      a.title = cutTitle(rest) || firstSentence(a.text);
    }
    if (!a.title) a.title = `Статья ${a.num}`;
    if (isRMRP && meta && meta.kind === 'rules') {
      const cleanHeading = stripRulePunTail(a.heading);
      if (cleanHeading) a.heading = cleanHeading;
      const cleanTitle = stripRulePunTail(a.title);
      if (cleanTitle) a.title = cleanTitle;
    }
    const rule = server.starKind === 'ban' ? (STAR_RULES[a.stars] || null) : null;
    a.starRule = rule;
    a.starKind = server.starKind;
    a.banDays = rule ? rule.banDays : 0;
    /* Правилы: inline-блоки «Было/Стало» и даты вступления изменений внутри статьи —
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

    const parts = splitArticleParts(a, meta || {}, server);
    if (parts.length) {
      a.parts = parts;
      const puns = [];
      const fines = [];
      for (const p of parts) {
        if (p.punishment && !puns.includes(p.punishment)) puns.push(p.punishment);
        if (p.fine && !fines.includes(p.fine)) fines.push(p.fine);
      }
      const eligible = parts.filter((p) => p.punitive);
      const chosen = parts.length === 1 && eligible.length === 1 ? eligible[0] : null;
      a.requiresPart = parts.length > 1 && eligible.length > 0;
      a.stars = chosen ? chosen.stars : (a.requiresPart ? 0 : a.stars);
      const rule2 = server.starKind === 'ban' ? (STAR_RULES[a.stars] || null) : null;
      a.starRule = rule2;
      a.banDays = rule2 ? rule2.banDays : 0;
      a.punishments = puns;
      a.punishment = chosen ? chosen.punishment : puns.join(' | ');
      a.fine = chosen ? chosen.fine : '';
      a.term = chosen ? chosen.term : null;
      a.punitive = Boolean(eligible.length);
      a.sentence = chosen ? chosen.sentence : null;
    } else {
      a.parts = [];
      if (!a.stars) a.stars = countStarMarks(`${a.heading}\n${a.content}`);
      if (a.stars && server.starKind === 'ban') {
        a.starRule = STAR_RULES[a.stars] || null;
        a.banDays = a.starRule ? a.starRule.banDays : 0;
      }
      a.term = termFromPunishment(a.punishment, a.heading, meta);
      a.punishments = splitPunishments(a.punishment);
      a.sentence = sentenceMonthsFromText(a.punishment);
    }

    if (server.id === 'nova-newera' && codeFor(meta.title || '').code === 'УК') {
      const classify = (x) => x?.max ? (x.max > 48 ? 5 : x.max > 36 ? 4 : x.max > 24 ? 3 : 2) : 0;
      for (const part of a.parts || []) if (part.punitive && !part.stars) part.stars = classify(part.sentence);
      if (a.punitive && !a.requiresPart && !a.stars) a.stars = classify(a.sentence);
    }
    const statusText = `${a.heading}\n${String(a.content || '').split('\n').find((line) => line.trim()) || ''}`;
    const repealed = /^(?:\s|\*|~~)*(?:статья\s+)?(?:утратил[аои]?\s+силу|отменен[ао]?|недействующ[аяее]+)/i.test(statusText) ||
      /^(?:\s|\*|~~)*(?:утратил[аои]?\s+силу|отменен[ао]?)/im.test(statusText);
    const general = a.appendix || isGeneralProvision(a, meta, server);
    a.status = repealed ? 'repealed' : general ? 'general' : 'current';
    if (repealed || general) {
      a.punitive = false; a.requiresPart = false; a.term = null; a.sentence = null;
      a.stars = 0; a.banDays = 0; a.starRule = null; a.fine = '';
      for (const part of a.parts || []) { part.punitive = false; part.term = null; part.sentence = null; part.stars = 0; part.fine = ''; }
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
    a.source = `${a.rawHeading || a.heading}\n${a.sourceContent}`.trim();
    if (!a.requiresPart && a.punitive) {
      const range = moneyRangeFromPunishment(a.punishment);
      if (range) { a.fineRange = range; a.fine = range.text; }
    }
    for (const part of a.parts || []) {
      if (part.punitive) {
        const range = moneyRangeFromPunishment(part.punishment);
        if (range) { part.fineRange = range; part.fine = range.text; }
      }
    }

    // These two Horizon sanctions are alternatives/tiers, not a single fine.
    // Retain the exact source phrases instead of an earlier truncated match.
    if (server.id === 'nova-sa' && String(meta.id) === '411156' && a.num === '43') {
      const tiers = [...String(a.sourceContent || '').matchAll(/штрафа\s+(?:в размере\s+|до\s+)\d[\d., ]*\$/gi)]
        .map(m => m[0].replace(/^штрафа/i, 'Штраф').trim());
      if (tiers.length === 3) {
        a.punishments = tiers;
        a.punishment = tiers.join(' | ');
        a.fine = '';
        delete a.fineRange;
      }
    }
    if (server.id === 'nova-sa' && String(meta.id) === '411152' && a.num === '10.8') {
      const sourceAlternative = String(a.rawHeading || '').match(/возмещение\s+нанесенного\s+ущерба\s+до\s+\d[\d., ]*\$\s+или\s+до\s+\d+\s+месяцев\s+лишения\s+свободы/i);
      if (sourceAlternative) {
        a.punishment = sourceAlternative[0];
        a.punishments = splitPunishments(a.punishment);
        a.term = termFromPunishment(a.punishment, a.heading, meta);
        a.sentence = sentenceMonthsFromText(a.punishment);
        a.fine = '';
        delete a.fineRange;
      }
    }
  }

  /* Повторные версии статьи: в законах оставляем последнюю, в правилах — первую
     (актуальный текст в ОП; поздние посты — changelog со старым текстом «Было»).
     Ключ дедупликации — глава+номер: нумерация статей может перезапускаться
     в разных главах/разделах (в Конституции ст. 17 в разных разделах — разные
     статьи, а не версии одной). Порядок — по месту статьи в документе. */
  const byKey = new Map();
  const keepFirst = meta && meta.kind === 'rules';
  articles.forEach((a, idx) => {
    const key = `${normalize(a.section || '')}|${normalize(a.chapter || '')}|${a.num}|${normalize(a.heading || '')}`;
    if (keepFirst && byKey.has(key)) return;
    byKey.set(key, { a, idx });
  });
  const uniq = Array.from(byKey.values())
    .sort((x, y) => x.idx - y.idx)
    .map((x) => x.a);
  if (server.id === 'nova-newera' && codeFor(meta.title || '').code === 'ДК') {
    const common = uniq.find(a => a.num === '6.2' && /за статьи 6, 6\.1, 6\.2/i.test(a.punishment || ''));
    if (common) for (const a of uniq.filter(x => ['6','6.1'].includes(x.num) && !x.punitive)) {
      a.punishment = common.punishment; a.punishments = [...common.punishments];
      a.fine = common.fine; a.fineRange = common.fineRange; a.punitive = true;
      a.sanctionSource = { num: common.num, text: common.punishment };
    }
  }
  const articleKey = (a) => [normalize(a.section || ''), normalize(a.chapter || ''), a.num].join('|');
  const counts = new Map();
  for (const a of uniq) counts.set(articleKey(a), (counts.get(articleKey(a)) || 0) + 1);
  const ident = (s) => createHash('sha256').update(s).digest('hex').slice(0,20);
  for (const a of uniq) {
    const key = articleKey(a);
    // Normal article identity remains stable across updates to its wording.
    a.id = 'a-' + ident(key + (counts.get(key) > 1 ? '|'+normalize(a.heading || '') : ''));
    const labels = new Map();
    for (const [i, part] of (a.parts || []).entries()) {
      const label = part.label || String(i+1);
      const k = (labels.get(label) || 0) + 1;
      labels.set(label,k);
      part.id = a.id + ':p-' + ident(label+(k>1?'|'+k:''));
    }
  }

  return { articles: uniq, intro: introLines.join('\n').trim(), notes, fullText: src };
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
  const m = s.match(/^(?:([а-яёa-z]{2,6})\s+)?(\d+(?:(?:\.|-)\d+)*)\.?(?:\s+([а-яёa-z]{2,6}))?\s*$/);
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
  termToMinutes,
  extractDurations,
  sentenceMonthsFromText,
  countStarMarks,
  moneyRangeFromPunishment,
  extractPunishment,
  STAR_RULES,
  CODE_ORDER,
};
