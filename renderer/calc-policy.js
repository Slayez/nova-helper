/* Pure IC policy for fictional RP servers, based on the bundled 2026-12-29
 * 16:37:18 +03:00 law snapshot. No network, DOM or persistence. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RPCalcPolicy = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SNAPSHOT = '2026-12-29T16:37:18+03:00';
  const IDs = {
    'nova-sa': { 'УК': '411152', 'АК': '411153', 'ДК': '411156', 'ПК': '411154' },
    'nova-mirage': { 'УК': '414308', 'АК': '414310', 'ДК': '414969', 'ПК': '414045' },
    'nova-newera': { 'УК': '412046', 'АК': '412045', 'ДК': '412044', 'ПК': '412042' },
    rmrp: { 'УК': '58209', 'АК': '58229', 'ПК': '58424', 'УПК': '90218' },
  };
  const ref = (id, code, article) => ({
    serverId: id, code, docId: IDs[id][code], article,
    url: `https://forum.${id === 'rmrp' ? 'rmrp.ru' : 'nova-rp.com'}/threads/${IDs[id][code]}/`,
  });
  const refs = (id, code, ...articles) => articles.map(a => ref(id, code, a));
  const range = (min, max = min) => ({ min, max });
  const modifier = (source, extra = {}) => ({
    mode: 'withinRange', arbitraryPercent: false, source,
    ...extra,
  });
  const mode = (termAggregation, fineAggregation, source, extra = {}) => ({
    termAggregation, fineAggregation, termCapMonths: null, fineCap: null,
    fineMin: null, fineMax: null, termUnitMonths: null,
    alternativesRequired: true, source, ...extra,
  });

  const horizon = 'nova-sa';
  const mirage = 'nova-mirage';
  const era = 'nova-newera';
  const rmrp = 'rmrp';
  const horizonBands = [
    range(12500, 25000), range(25000, 50000), range(50000, 100000),
    range(100000, 135000), range(135000, 155000), range(155000, 175000),
  ];
  const eraBands = [null, null, range(40000, 60000), range(50000, 90000),
    range(100000, 500000), range(100000, 500000)];
  const officerCourt = ['officer', 'prosecutor', 'court'];
  const prosecutorCourt = ['prosecutor', 'court'];

  const POLICIES = {
    [horizon]: {
      id: horizon, label: 'Nova RP · Horizon', currency: '$',
      realWanted: { minutesPerStar: 10, maxStars: 5, source: 'Подтверждённая игровая механика Nova RP' },
      criminal: {
        aggregation: 'sum', termCapMonths: null, termUnitMonths: 1,
        allowPartial: true, fineBands: horizonBands,
        fineActorsByStars: horizonBands.map(() => prosecutorCourt.slice()),
        fineReplacement: true, fineRole: 'court-or-prosecutor',
        custodyCaps: { regional: 30, federal: 50, regionalCountFederal: 3 },
        custodyOnlyForPrison: true, fineAggregation: 'sum',
        deal: { actors: ['court'], fractionOfFineMin: 0.5, requiresDeal: true },
        source: refs(horizon, 'УК', '4.5–4.8.1', '4.10 ч.3', '4.11 ч.2', '4.13', '4.14', '4.15', 'Комментарии законодателя 1–4'),
      },
      codes: {
        'УК': mode('sum', 'sum', refs(horizon, 'УК', '4.10', '4.14 ч.4'), { termUnitMonths: 1 }),
        'АК': mode('manual', 'sum', refs(horizon, 'АК', '3.4', '4.1', '5.1', '8.1'), {
          fineMin: 100, fineMax: 50000, outstandingFineLimit: 75000,
          outstandingIsNotFineCap: true,
          fineExceptions: { '8.1': { min: 100, max: 75000, quantity: true } },
        }),
        'ДК': mode('manual', 'sum', refs(horizon, 'ДК', '2', '5', '6'), { fineCap: 50000 }),
      },
      time: {
        criminal: { mode: 'mixed', yearMinutes: 30, monthMinutes: 3,
          source: refs(horizon, 'УК', 'Комментарии законодателя 1–4') },
        admin: { mode: 'explicit', dayMinutes: null },
      },
      modifiers: modifier(refs(horizon, 'УК', '4.4', '4.4.1', '4.10', '4.14 ч.2'), {
        inchoate: 'manual', dealFractionOfMin: 0.5,
        adminSource: refs(horizon, 'АК', '3.3', '3.4'),
      }),
      stars: { mode: 'ban', max: 5, banYears: [0, 5, 10, 15, 20, 27],
        banDays: [0, 5, 10, 15, 20, 27], onlyPrison: true,
        source: refs(horizon, 'УК', '4.13') },
      warnings: ['Пересчёт срока Horizon не пропорционален IC-месяцам: год = 30 минут, месяц = 3 минуты. Не переводите агрегированные IC-месяцы обратно в минуты.'],
    },
    [mirage]: {
      id: mirage, label: 'Nova RP · Mirage', currency: '$',
      realWanted: { minutesPerStar: 10, maxStars: 5, executionMode: 'stars-times-minutes', maxExecutionMinutes: 50, source: 'Подтверждённая игровая механика Nova RP' },
      criminal: {
        aggregation: 'absorb', termCapMonths: 120, termUnitMonths: 12,
        fineAggregation: 'absorb', prisonOverridesFine: true,
        fineBands: null, fineRole: 'court-or-prosecutor-explicit',
        fineReplacement: false, custodyCaps: null,
        exceptionRules: {
          fullActors: ['court', 'prosecutor', 'officer'],
          partialActors: ['court', 'prosecutor'],
          requiresSameJurisdiction: true, officerRequiresNewDuringDetention: true,
          officerTermsOnly: true, onceArticle: '17.3', termCapMonths: 120,
          requiresReason: true, source: refs(mirage, 'УК', '5.2 ч.4–8'),
        },
        source: refs(mirage, 'УК', '5', '5.2 ч.1–8', '5.2.1', '5.5'),
        jurisdictionSource: refs(mirage, 'ПК', '28 ч.2–4'),
      },
      codes: {
        'УК': mode('absorb', 'absorb', refs(mirage, 'УК', '5', '5.2 ч.4–8'), {
          termCapMonths: 120, termUnitMonths: 12, prisonOverridesFine: true,
        }),
        'АК': mode('none', 'sum', refs(mirage, 'АК', '3.6', '4.1', '5.1', '8.1'), {
          fineMin: 100, fineMax: 50000, outstandingFineLimit: 75000, outstandingIsNotFineCap: true,
          administrativeArrestAllowed: false,
          fineExceptions: { '8.1': { min: 100, max: 75000, quantity: true } },
        }),
        'ДК': mode('none', 'sum', refs(mirage, 'ДК', '1.19'), { fineCap: 50000 }),
      },
      time: { criminal: { mode: 'explicit', yearMinutes: null, monthMinutes: null },
        admin: { mode: 'explicit', dayMinutes: null } },
      modifiers: modifier(refs(mirage, 'УК', '5.2 ч.1–3', '5.2.1', '5.3–5.5'), {
        inchoate: 'fractions', preparationFraction: 0.5, attemptFraction: 0.75,
        exceptionalMitigation: {
          actors: prosecutorCourt.slice(), officerRequiresActiveCooperation: true,
          officerMaxReductionOfMinimum: 0.5, officerRound: 'ceil', minimumPrisonMonths: 12,
          source: refs(mirage, 'УК', '5.5 ч.1–4'),
        },
        adminSource: refs(mirage, 'АК', '3.3', '3.4', '3.6'),
      }),
      stars: { mode: 'wanted', max: 5, source: refs(mirage, 'УК', '2.7 ч.1–6'),
        procedureSource: refs(mirage, 'ПК', '65 ч.2, 6') },
      warnings: ['Категория преступления определяется применяемой частью статьи, а не назначенным сроком или фактическим розыском.',
        'Сложение сроков допускается только в случаях УК 5.2 ч.5–6; при разных юрисдикциях применяется наиболее строгая санкция.',
        'OOC-пересчёт IC-лет не подтверждён; используйте только явно указанные минуты.'],
    },
    [era]: {
      id: era, label: 'Nova RP · New Era', currency: '$',
      realWanted: { minutesPerStar: 10, maxStars: 5, executionMode: 'stars-times-minutes', maxExecutionMinutes: 50, source: 'Подтверждённая игровая механика Nova RP' },
      criminal: {
        aggregation: 'sum', termCapMonths: null, termUnitMonths: null,
        fineAggregation: 'sum', fineBands: eraBands, fineReplacement: true,
        fineActorsByStars: [[], [], officerCourt.slice(), officerCourt.slice(), prosecutorCourt.slice(), prosecutorCourt.slice()],
        fineRole: 'by-category', custodyCaps: null,
        source: refs(era, 'УК', '1.3', '1.5', '4.1', '4.2.1–4.2.3'),
        courtDeparture: { actors: ['court'], source: refs(era, 'УК', '4.2.2'), manual: true },
      },
      codes: {
        'УК': mode('sum', 'sum', refs(era, 'УК', '1.3', '4.1', '4.2.1–4.2.3')),
        'АК': mode('sum', 'sum', refs(era, 'АК', '6 ч.2', '7.1 ч.1–5', '7.3', 'Комментарии 1–2'), {
          fineMin: 5000, repeatRule: 'arrest-or-2stars-manual', repeatWanted: 2,
          adminArrestVenue: 'КПЗ',
        }),
        'ДК': mode('sum', 'sum', refs(era, 'ДК', 'Вводные положения C').concat(refs(era, 'АК', '7.1 ч.5', '7.3', 'Комментарии 1–2')), {
          repeatRule: 'arrest-or-2stars-manual', repeatWanted: 2, adminArrestVenue: 'КПЗ',
        }),
      },
      time: { criminal: { mode: 'explicit', yearMinutes: null, monthMinutes: null },
        admin: { mode: 'days', dayMinutes: 1, source: refs(era, 'АК', 'Комментарии 1–2') } },
      modifiers: modifier(refs(era, 'УК', '1.4', '4.1', '4.2.2', '4.3'), {
        inchoate: 'attempt-as-completed', exceptionalMitigation: { actors: ['court'], manual: true },
        adminSource: refs(era, 'АК', '7.1 ч.3', '7.2', '7.3'),
      }),
      stars: { mode: 'deriveWanted', max: 5,
        thresholds: [{ maxMonths: 24, stars: 2 }, { maxMonths: 36, stars: 3 },
          { maxMonths: 48, stars: 4 }, { maxMonths: null, stars: 5 }],
        banYears: [null, null, 3, 7, 21, null], banLifetimeStars: 5,
        source: refs(era, 'УК', '1.5') },
      warnings: ['УК 1.3 предусматривает отдельную ответственность за каждое преступление; числовой общий потолок в срезе не найден.',
        'OOC-пересчёт IC-лет не подтверждён; по АК/ДК доступны сутки КПЗ (10 суток = 10 минут).',
        'Судебное отступление от диапазона УК 4.2.2, АК 7.1 ч.3 требует индивидуального решения. При повторе без сроков не выдумывайте продолжительность ареста.'],
    },
    [rmrp]: {
      id: rmrp, label: 'RMRP', currency: '₽',
      criminal: {
        aggregation: 'sum', termCapMonths: 180, termUnitMonths: null, fineAggregation: 'manual',
        fineBands: null, fineRole: 'explicit-sanction', fineReplacement: false,
        custodyCaps: null, adminArrestToCriminalMonths: 12,
        adminArrestConversionOnce: true,
        source: refs(rmrp, 'УК', '22', '26.1–3', '30.2–4', '30-1'),
      },
      codes: {
        'УК': mode('sum', 'manual', refs(rmrp, 'УК', '22', '26', '30.2–4'), { termCapMonths: 180 }),
        'АК': mode('manual', 'sum', refs(rmrp, 'АК', '3.6', '4.1.2', '4.5', '4.6.1–3', '4.7'), {
          oneMainPunishment: true, sameItemRepeatForbidden: true,
          aggravatingRule: 'max-or-arrest', govtEmployeeRule: { chapter: 9, multiplier: 2 },
          adminArrestToCriminalMonths: 12,
        }),
      },
      time: { criminal: { mode: 'explicit', yearMinutes: null, monthMinutes: null },
        admin: { mode: 'days', dayMinutes: 1, source: refs(rmrp, 'АК', '3.6') } },
      modifiers: modifier(refs(rmrp, 'УК', '26', '27', '28', '30-1'), {
        inchoate: 'manual', exceptionalMitigation: { actors: ['court'], manual: true },
        adminSource: refs(rmrp, 'АК', '4.2–4.3', '4.6–4.7'),
      }),
      stars: { mode: 'sprp', max: null, source: refs(rmrp, 'ПК', '7.3') },
      warnings: ['Совокупный срок лишения свободы — не более 15 IC-лет. При назначении лишения свободы и административного ареста срок административного ареста заменяется одним годом лишения свободы (УК 30.4).',
        'Не складывайте основное административное наказание с альтернативным (КоАП 4.1.2). Сложение разных административных арестов и уголовных штрафов без явной нормы требует ручной проверки.',
        'СПРП — приоритет розыска, а не срок или запрет на службу. OOC-пересчёт IC-лет не подтверждён.'],
    },
  };

  // Direct statutory exceptions requiring fact/actor/quantity selection.
  const articleRules = {
    [horizon]: {
      'АК#8.1': { quantity: { rate: range(1000), cap: 75000, maxQuantity: null, minFine:100, round: 'manual' },
        source: refs(horizon, 'АК', '8.1') },
    },
    [mirage]: {
      'АК#6.10': { actors: prosecutorCourt.slice(), source: refs(mirage, 'АК', '6.10 примечание') },
      'АК#9.1': { actors: ['prosecutor'], source: refs(mirage, 'АК', '9.1–9.2 примечание') },
      'АК#9.2': { actors: ['prosecutor'], source: refs(mirage, 'АК', '9.1–9.2 примечание') },
      'АК#10.1': { actors: prosecutorCourt.slice(), source: refs(mirage, 'АК', '10.1 примечание') },
      'АК#8.1': { quantity: { rate: range(500, 1000), cap: 75000, maxQuantity: 75, minFine: 100, round: 'nearest' },
        source: refs(mirage, 'АК', '8.1 и примечание 1') },
      'УК#17.3': { countOnceWhenOfficerAggregation: true, source: refs(mirage, 'УК', '5.2 ч.6') },
      'УК#15.7': { alternativesRequired: true, fineRole: 'court-or-prosecutor-explicit',
        source: refs(mirage, 'УК', '15.7 ч.1', '5 ч.3') },
    },
    [era]: {
      'ДК#2': { condition: 'conditionalCustody', conditionField: 'roadAggravated', conditionLabel: 'Установлены грубое неповиновение и принудительная остановка?',
        conditionalCustody: { term: range(20), discretionary: true, additional: 'Возможны лишение категории водительской лицензии и/или КПЗ; сочетание штрафа с дополнительной мерой требует проверки.' },
        baselineFine: range(5000), source: refs(era, 'ДК', '2') },
      'ДК#2.1': { condition: 'conditionalCustody', conditionField: 'forcedExit', conditionLabel: 'Установлен принудительный выход из транспортного средства?',
        conditionalCustody: { term: range(10), discretionary: false }, baselineFine: range(5000), source: refs(era, 'ДК', '2.1') },
      'ДК#3': { condition: 'conditionalCustody', conditionField: 'intoxicationProven', conditionLabel: 'Установлено состояние опьянения допустимым игровым способом?',
        conditionalCustody: { term: range(30), discretionary: false }, baselineFine: {min:null,max:600,qualifier:'max'},
        additional: 'Принудительное освидетельствование; нижняя граница штрафа противоречит общему минимуму АК, требуется ручная проверка.',
        source: refs(era, 'ДК', '3') },
      'ДК#5': { condition: 'conditionalCustody', conditionField: 'deathFromInaction', conditionLabel: 'Установлена гибель пострадавшего вследствие бездействия водителя?',
        conditionalCustody: { term: range(20), discretionary: false }, baselineFine: range(40000), source: refs(era, 'ДК', '5') },
      'ДК#8': { condition: 'roadSubject', source: refs(era, 'ДК', '8', '1.3') },
      'ДК#12': { condition: 'conditionalCustody', conditionField: 'roadDanger', conditionLabel: 'Доказано опасное вождение, угрожавшее жизни окружающих?',
        conditionalCustody: { term: range(20), discretionary: false }, baselineFine: range(10000), source: refs(era, 'ДК', '12') },
      'ДК#43': { condition: 'conditionalFine', conditionField: 'markingDanger', conditionLabel: 'Пересечение разметки создало опасные условия другим ТС?',
        source: refs(era, 'ДК', '43') },
      'ДК#45': { condition: 'conditionalFine', conditionField: 'mergeFailedYield', conditionLabel: 'Водитель не уступил транспорт при перестроении из сужающейся полосы?',
        source: refs(era, 'ДК', '45') },
      'ДК#18': { condition: 'road18Severity', conditionField: 'road18Severity', conditionLabel: 'Какое последствие доказано?',
        consequenceChoices: [{id:'basic',label:'Без наезда',fine:{min:null,max:4000,qualifier:'max'}},
          {id:'collision',label:'Наезд на пешехода',fine:range(25000)},
          {id:'injury',label:'Средний или более тяжкий вред здоровью',term:range(15),additional:'Лишение водительской лицензии при наличии'}],
        source: refs(era, 'ДК', '18') },
      'ДК#6': { fine: range(20000), fineRange: range(20000), sharedSanction: ['6', '6.1', '6.2'], source: refs(era, 'ДК', '6–6.2') },
      'ДК#6.1': { fine: range(20000), fineRange: range(20000), sharedSanction: ['6', '6.1', '6.2'], source: refs(era, 'ДК', '6–6.2') },
      'ДК#6.2': { fine: range(20000), fineRange: range(20000), sharedSanction: ['6', '6.1', '6.2'], source: refs(era, 'ДК', '6–6.2') },
      'АК#42': { condition: 'adminSubject', subjects: [
          {id:'civilian',label:'Гражданское лицо',fine:range(5000,30000)},
          {id:'official',label:'Должностное лицо',fine:range(5000,60000)},
          {id:'organization',label:'Организация',fine:range(5000,200000)},
        ], actors: prosecutorCourt.slice(), source: refs(era, 'АК', '42', '6 ч.2', '9.1 ч.4') },
      'АК#47': { condition: 'repeat', first: range(5000, 50000), repeated: range(5000, 100000),
        actors: prosecutorCourt.slice(), source: refs(era, 'АК', '47', '6 ч.2', '9.1 ч.4') },
      'АК#13': { condition: 'refusedWarning', source: refs(era, 'АК', '13') },
      'АК#21': { condition: 'refusedWarning', source: refs(era, 'АК', '21') },
      'АК#24': { condition: 'repeat', source: refs(era, 'АК', '24', '7.3') },
    },
  };
  const UNKNOWN = { id: null, codes: {}, criminal: { aggregation: 'manual', termCapMonths: null, fineBands: null },
    time: { criminal: { mode: 'explicit' }, admin: { mode: 'explicit' } },
    stars: { mode: 'manual' }, modifiers: { mode: 'manual', arbitraryPercent: false },
    warnings: ['Неизвестный профиль: автоматический правовой расчёт недоступен.'] };
  function deepFreeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      for (const key of Object.keys(value)) deepFreeze(value[key]);
      Object.freeze(value);
    }
    return value;
  }
  deepFreeze(POLICIES); deepFreeze(articleRules); deepFreeze(UNKNOWN);

  function normalizeCode(code) {
    const c = String(code || '').trim().toUpperCase();
    return c === 'КОАП' || c === 'КОАП РФ' ? 'АК' : c;
  }
  function normalizeNum(num) { return String(num == null ? '' : num).trim().replace(/\.+$/, ''); }
  function getPolicy(serverId) { return Object.prototype.hasOwnProperty.call(POLICIES, serverId) ? POLICIES[serverId] : UNKNOWN; }
  function getCodePolicy(serverId, code) {
    return getPolicy(serverId).codes[normalizeCode(code)] || mode('manual', 'manual', [], { manual: true });
  }
  function isGeneralRule(id, code, num) {
    const head = parseInt(num, 10);
    if (!Number.isFinite(head)) return false;
    if (code === 'УК') return id === rmrp ? head < 37 : head < 6;
    if (code === 'АК') return id === rmrp ? head < 5 : id === era ? head < 11 : head < 6;
    if (code === 'ДК') return id === horizon ? head <= 7 : id === mirage ? head === 1 : false;
    return false;
  }
  function getArticlePolicy(serverId, code, num) {
    code = normalizeCode(code); num = normalizeNum(num);
    if (!getPolicy(serverId).codes[code]) return { manual: true, eligible: false, reason: 'Не подтверждена политика расчёта по этому кодексу.' };
    if (isGeneralRule(serverId, code, num)) return { eligible: false, reason: 'Общая или процессуальная норма, не самостоятельная санкция.' };
    const rules = articleRules[serverId] || {};
    return Object.prototype.hasOwnProperty.call(rules, code + '#' + num) ? rules[code + '#' + num] : {};
  }
  function readRange(value) {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return range(value);
    if (value && typeof value === 'object' && Number.isFinite(value.min) && Number.isFinite(value.max) && value.min >= 0 && value.max >= value.min)
      return range(value.min, value.max);
    return null;
  }
  /* An IC duration object preserves years versus additional months. Numeric
   * months or a {min,max} IC-month range cannot be inverted under Horizon. */
  function termToRealMinutes(serverId, duration, explicitTerm = null, code = 'УК') {
    const explicit = readRange(explicitTerm);
    if (explicit) return explicit;
    const admin = ['АК', 'ДК'].includes(normalizeCode(code));
    const p = admin ? getPolicy(serverId).time.admin : getPolicy(serverId).time.criminal;
    if (!duration || typeof duration !== 'object') return null;
    const years = readRange(duration.years), months = readRange(duration.months), days = readRange(duration.days);
    if (p.mode === 'mixed' && (years || months) && !days) {
      const y = years || range(0), m = months || range(0);
      return range(y.min * p.yearMinutes + m.min * p.monthMinutes, y.max * p.yearMinutes + m.max * p.monthMinutes);
    }
    if (p.mode === 'days' && days && !years && !months)
      return range(days.min * p.dayMinutes, days.max * p.dayMinutes);
    return null;
  }
  function deriveStars(serverId, maximumMonths, provided = 0) {
    const stars = getPolicy(serverId).stars;
    if (stars.mode !== 'deriveWanted') return Number.isInteger(provided) && provided >= 0 ? Math.min(provided, stars.max == null ? provided : stars.max) : 0;
    if (!Number.isFinite(maximumMonths) || maximumMonths <= 0) return null;
    for (const band of stars.thresholds) if (band.maxMonths == null || maximumMonths <= band.maxMonths) return band.stars;
    return null;
  }
  function criminalFineRange(serverId, stars, actor = null) {
    const c = getPolicy(serverId).criminal;
    if (!Number.isInteger(stars) || stars < 0 || !c.fineBands || !c.fineBands[stars]) return null;
    if (actor && !c.fineActorsByStars[stars].includes(actor)) return null;
    return { ...c.fineBands[stars] };
  }
  function inchoateRange(serverId, sanction, kind, unit = 'months') {
    const r = readRange(sanction), mod = getPolicy(serverId).modifiers;
    if (!r) return null;
    if (kind == null || kind === 'completed') return r;
    if (mod.inchoate === 'attempt-as-completed' && kind === 'attempt') return r;
    if (mod.inchoate !== 'fractions' || !['preparation', 'attempt'].includes(kind) || !['months', 'money'].includes(unit)) return null;
    const step = unit === 'months' ? 12 : 1;
    const f = kind === 'preparation' ? mod.preparationFraction : mod.attemptFraction;
    const upper = Math.floor(r.max * f / step) * step;
    return range(Math.min(r.min, upper), upper);
  }
  function quantityFineRange(serverId, code, num, quantity) {
    const rule = getArticlePolicy(serverId, code, num).quantity;
    if (!rule || !Number.isFinite(quantity) || quantity <= 0) return null;
    const kg = rule.maxQuantity == null ? quantity : Math.min(quantity, rule.maxQuantity);
    let min = Math.min(rule.cap, kg * rule.rate.min), max = Math.min(rule.cap, kg * rule.rate.max);
    if (rule.round === 'nearest') { min = Math.round(min); max = Math.round(max); }
    else if (!Number.isInteger(min) || !Number.isInteger(max)) return null;
    if (rule.minFine != null) { min = Math.max(rule.minFine, min); max = Math.max(rule.minFine, max); }
    return range(min, max);
  }
  /* Classify only actual prison penalties. An unknown jurisdiction must be
   * confirmed; it is unsafe to select a lower venue cap automatically. */
  function horizonCustody(jurisdictions) {
    if (!Array.isArray(jurisdictions) || !jurisdictions.length) return null;
    const norm = jurisdictions.map(x => String(x || '').toLowerCase());
    if (norm.some(x => !['regional', 'federal'].includes(x))) return null;
    const c = POLICIES[horizon].criminal.custodyCaps;
    const federal = norm.includes('federal') || norm.filter(x => x === 'regional').length >= c.regionalCountFederal;
    return { venue: federal ? 'federal' : 'regional', capMinutes: federal ? c.federal : c.regional };
  }
  function validateMirageAggregation(modeName, context = {}) {
    const name = modeName === 'full' ? 'sum' : modeName;
    if (name === 'absorb') return { ok: true, mode: 'absorb' };
    const e = POLICIES[mirage].criminal.exceptionRules;
    if (!['sum', 'partial'].includes(name)) return { ok: false, reason: 'Неизвестный способ определения итогового наказания.' };
    if (!context.sameJurisdiction) return { ok: false, reason: 'Для сложения необходимо подтвердить одну юрисдикцию (УК 5.2 ч.4–6).' };
    if (!context.reasonConfirmed) return { ok: false, reason: 'Необходимо подтвердить и зафиксировать основание сложения.' };
    if (name === 'partial' && !e.partialActors.includes(context.actor)) return { ok: false, reason: 'Частичное сложение относится к полномочиям суда/прокуратуры.' };
    if (name === 'sum' && !e.fullActors.includes(context.actor)) return { ok: false, reason: 'Не подтверждены полномочия на сложение.' };
    if (context.actor === 'officer' && (!context.newDuringDetention || (context.kind != null && context.kind !== 'prison'))) return {
      ok: false, reason: 'Иное уполномоченное лицо складывает только сроки за самостоятельное преступление, впервые выявленное при задержании.',
    };
    return { ok: true, mode: name, termCapMonths: e.termCapMonths };
  }
  return Object.freeze({ SNAPSHOT, POLICIES, getPolicy, getCodePolicy, getArticlePolicy, termToRealMinutes,
    deriveStars, criminalFineRange, inchoateRange, quantityFineRange, horizonCustody, validateMirageAggregation,
    normalizeCode, normalizeNum, readRange });
});
