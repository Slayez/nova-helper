/* Pure OOC calculator: does not execute or send game commands. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.RPAdminCalc = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const NOVA = new Set(['nova-sa', 'nova-mirage', 'nova-newera']);
  const defs = {
    jail: {id:'jail', label:'/jail — тюрьма (минуты)', unit:'мин', noTerm:false},
    demorgan: {id:'demorgan', label:'/demorgan — деморган (минуты)', unit:'мин', noTerm:false},
    ban: {id:'ban', label:'/ban — бан (дни)', unit:'дней', noTerm:false},
    mute: {id:'mute', label:'/mute — мут (минуты)', unit:'мин', noTerm:false},
    warn: {id:'warn', label:'/warn — варн', unit:'', noTerm:true},
  };
  function commands(serverId) {
    const first = serverId === 'rmrp' ? 'demorgan' : NOVA.has(serverId) ? 'jail' : null;
    return first ? [first,'ban','mute','warn'].map(id => ({...defs[id]})) : [];
  }
  const definition = (serverId, cmd) => commands(serverId).find(d => d.id === cmd);
  const clean = v => String(v == null ? '' : v).replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g,'')
    .replace(/\*\*|__/g,'').replace(/\s+/g,' ').trim();
  const lower = v => clean(v).toLowerCase().replace(/ё/g,'е');
  const unique = a => [...new Set(a)];
  // A command is recognized as its own word. Other known sanctions are
  // boundaries, not aliases; never interpret demorgan as mute.
  const markerPattern = /(?<![\p{L}\p{N}_])(?:perma\s*ban|пермабан|пермобан|перманентн[а-яё]*\s+бан|бессрочн[а-яё]*\s+бан|demorgan|деморган(?:а|ом|у)?|jail|дж[еэа]йл(?:а|ом|у)?|mute|мут(?:а|ом|у)?|блокировк[а-яё]*(?=\s+(?:текстов|голосов|чат))|ban|бан(?:а|ом|у)?|warn|варн(?:а|ом|у)?|pacifist|пацифист|respawn|респавн|kick|кик|выговор|предупреждени[а-яё]*|конфискаци[а-яё]*|снятие|обнуление)(?![\p{L}\p{N}_])/giu;
  function markerKind(raw) {
    const s = lower(raw);
    if (/^(?:perma|перма|пермo|пермо|перманент|бессроч)/.test(s)) return 'permanent';
    if (/^(?:demorgan|деморган)/.test(s)) return 'demorgan';
    if (/^(?:jail|дж[еэа]йл)/.test(s)) return 'jail';
    if (/^(?:mute|мут|блокировк)/.test(s)) return 'mute';
    if (/^(?:ban|бан)/.test(s)) return 'ban';
    if (/^(?:warn|варн)/.test(s)) return 'warn';
    return 'other';
  }
  const cleanNumber = '(\\d+)(?:-(?:ти|х|й|го|ого|е|м|му|ому|ый|ой|ую))?';
  // Unit words are explicit, not guessed from the selected command.
  const unit = '(?:д(?:ень|ня|ней|н\\.?|нями|ням)|сут(?:ки|ок|кам|ками)?|час(?:а|ов|ам)?|ч\\.?|минут(?:а|ы|у|ам|ами)?|мин\\.?)';
  const readWithUnit = new RegExp('^' + cleanNumber + '\\s*(' + unit + ')(?![\\p{L}_])','iu');
  const readBare = new RegExp('^' + cleanNumber + '(?![\\p{L}\\p{N}_])','iu');
  const readNumber = s => s.match(readWithUnit) || s.match(readBare);
  function unitKind(s) {
    s = lower(s);
    if (/^(?:д|сут)/.test(s)) return 'day';
    if (/^ч/.test(s)) return 'hour';
    if (/^мин/.test(s)) return 'minute';
    return null;
  }
  const minutes = {day:1440,hour:60,minute:1};
  function readEndpoint(text) {
    let rest = text.trimStart(), used = text.length-rest.length;
    const start = readNumber(rest);
    if (!start) return null;
    const n = Number(start[1]);
    if (!Number.isSafeInteger(n) || n < 0) return null;
    const firstUnit = unitKind(start[2] || '');
    used += start[0].length; rest = rest.slice(start[0].length);
    if (!firstUnit) return {parts:[{n,u:null}], used};
    const parts = [{n,u:firstUnit}];
    let prior = minutes[firstUnit];
    // Compound durations have distinct descending units: 1 час 30 мин.
    for (;;) {
      const join = rest.match(/^\s*(?:и\s+)?/iu)[0];
      const next = readNumber(rest.slice(join.length));
      if (!next || !next[2]) break;
      const u = unitKind(next[2]);
      const size = minutes[u], value = Number(next[1]);
      if (size >= prior || !Number.isSafeInteger(value) || value < 0) break;
      parts.push({n:value,u});
      prior = size; used += join.length + next[0].length;
      rest = rest.slice(join.length + next[0].length);
    }
    return {parts, used};
  }
  const toValue = (ep, target, inferred) => {
    let sum = 0;
    for (const p of ep.parts) {
      const kind = p.u || inferred;
      if (!kind) return null;
      sum += minutes[kind] * p.n;
    }
    const value = sum / (target === 'ban' ? 1440 : 1);
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  };
  const muteQualifier = /^(?:текстов[а-яё]*|голосов[а-яё]*|чат[а-яё]*)(?=\s|$)/iu;
  const mutePrefix = /^(?:(?:текстов[а-яё]*|голосов[а-яё]*|чат[а-яё]*)(?:\s+(?:и|или|чата|чатов|чат[а-яё]*|голосов[а-яё]*|текстов[а-яё]*))*\s*)/iu;
  const leading = /^[\s:–—=\-()]*(?:(?:на\s+срок|сроком(?:\s+на)?|срок|на)\s+)?/iu;
  const conditionRE = /(?:при\s+(?:повторн[а-яё]*|перв[а-яё]*|следующ[а-яё]*|нарушен[а-яё]*|наличи[а-яё]*)|в\s+случае|если|за\s+повторн[а-яё]*|после\s+повторн[а-яё]*)[^|;]{0,500}/iu;
  const joinRange = /^\s*(?:[-–—]|(?:до|по)(?![\p{L}]))\s*/iu;
  const optBase = (text, source, condition) => ({text:clean(text),source:clean(source),condition:condition || '',
    min:null,max:null,minInclusive:true,maxInclusive:true,indefinite:false,permanent:false,unknown:false,noTerm:false});
  function parseDuration(payload, cmd, original, source, condition) {
    const option = optBase(original,source,condition);
    if (cmd === 'warn') return {...option,noTerm:true};
    let s = payload.replace(leading,'');
    if (cmd === 'mute') s = s.replace(mutePrefix,'').replace(leading,'');
    if (/^(?:навсегда|бессрочн[а-яё]*|перманентн[а-яё]*)/iu.test(s)) return {...option,indefinite:true,permanent:true};
    if (/^до\s+(?!\d)[\p{L}]/iu.test(s)) return {...option,indefinite:true};
    let qualifier = '';
    const comp = s.match(/^(?:не\s+(?:более|выше|свыше|меньше|менее|ниже)|до|от|менее|меньше|более|свыше|<=|>=|≤|≥|<|>)\s*/iu);
    if (comp) { qualifier = lower(comp[0]); s = s.slice(comp[0].length); }
    const a = readEndpoint(s);
    if (!a) return {...option,unknown:true};
    const tail = s.slice(a.used);
    const sep = tail.match(joinRange);
    if (sep) {
      const b = readEndpoint(tail.slice(sep[0].length));
      if (!b) return {...option,unknown:true};
      const unitA = a.parts.length === 1 ? a.parts[0].u : null;
      const unitB = b.parts.length === 1 ? b.parts[0].u : null;
      const min = toValue(a,cmd,unitB), max = toValue(b,cmd,unitA);
      if (min == null || max == null || max < min) return {...option,unknown:true};
      return {...option,min,max};
    }
    const n = toValue(a,cmd,null);
    if (n == null) return {...option,unknown:true};
    if (/^(?:до|не\s+(?:более|выше|свыше)|<=|≤)$/.test(qualifier)) return {...option,max:n};
    if (/^(?:менее|меньше|<)$/.test(qualifier)) return {...option,max:n,maxInclusive:false};
    if (/^(?:от|не\s+(?:меньше|менее|ниже)|>=|≥)$/.test(qualifier)) return {...option,min:n};
    if (/^(?:более|свыше|>)$/.test(qualifier)) return {...option,min:n,minInclusive:false};
    return {...option,min:n,max:n};
  }
  function parseAlternatives(payload,cmd,marker,source,condition) {
    // «BAN 3 дня или 7 дней», also «BAN 3 или 7 дней». The
    // conjunction must explicitly introduce another duration, not a
    // different action or a chat-channel qualifier.
    const pieces=payload.split(/\s+(?:или|либо)\s+(?=(?:\d|от\s+\d|до\s+\d|не\s+(?:более|менее)\s+\d|навсегда|бессрочно))/iu);
    if (pieces.length===1) return [parseDuration(payload,cmd,marker+' '+payload,source,condition)];
    const last=pieces[pieces.length-1].replace(leading,'');
    const ep=readEndpoint(last);
    const shared=ep&&ep.parts.length===1&&ep.parts[0].u;
    const suffix=shared?{day:'дней',hour:'часов',minute:'минут'}[shared]:'';
    return pieces.map(piece=>{
      const compact=piece.replace(leading,'').trim();
      const hasBare=new RegExp('^'+cleanNumber+'$','iu').test(compact);
      const typed=hasBare&&suffix?piece+' '+suffix:piece;
      return parseDuration(typed,cmd,marker+' '+piece,source,condition);
    });
  }
  function findCondition(prefix, suffix) {
    const after = clean(suffix).match(conditionRE);
    const before = clean(prefix).match(conditionRE);
    return unique([before&&clean(before[0]),after&&clean(after[0])].filter(Boolean)).join('; ').replace(/[\s:;–—-]+$/u,'');
  }
  // A conditional clause immediately preceding the next explicit command
  // belongs to that command when introduced by a separator/dash. Avoid
  // labelling the previous numerical sanction with the next one's condition.
  function nextPrefix(payload) {
    const raw=payload.trimEnd();
    if (/[|/;]$/.test(raw)) return null;
    const start=raw.search(conditionRE);
    if (start<0) return null;
    const before=raw.slice(0,start).trimEnd();
    if (/[:–—-]$/.test(raw)||/[|/;.!?]$/.test(before)||!before) return {start,condition:raw.slice(start)};
    return null;
  }
  function sources(item) {
    const main = clean(item.punishment);
    const extra = Array.isArray(item.punishments) ? item.punishments.map(clean).filter(Boolean) : [];
    // The parser often supplies both the full original sanction and its
    // already split pieces. Do not count duplicate/superseded fragments.
    return unique([main,...extra].filter(Boolean)).filter((s,i,list) =>
      !list.some((t,j) => i !== j && t.length > s.length && lower(t).includes(lower(s))));
  }
  function parseSource(source, selected, serverId) {
    const hits = [...source.matchAll(markerPattern)].map(m => ({
      raw:m[0],start:m.index,end:m.index+m[0].length,kind:markerKind(m[0])
    }));
    const options = [];
    const other = [];
    for (let i=0;i<hits.length;i++) {
      const h=hits[i], next=hits[i+1], prev=hits[i-1];
      const stop = next ? next.start : source.length;
      const rawPayload = source.slice(h.end,stop);
      const preceding = source.slice(prev ? prev.end : 0,h.start);
      const upcoming=next ? nextPrefix(rawPayload) : null;
      const prior=prev ? nextPrefix(preceding) : (clean(preceding).match(conditionRE) ? {condition:preceding} : null);
      const payload=upcoming ? rawPayload.slice(0,upcoming.start) : rawPayload;
      // Preserve the full original sanction next to each extracted option.
      const condition = findCondition(prior?prior.condition:'',payload);
      const kind = h.kind === 'permanent' ? 'ban' : h.kind;
      if (kind !== selected || !definition(serverId,kind)) {
        other.push({command:h.kind,text:clean(source.slice(h.start,stop))});
        continue;
      }
      if (h.kind === 'permanent') {
        options.push({...optBase(h.raw+payload,source,condition),indefinite:true,permanent:true});
        continue;
      }
      // Every explicit command starts a fresh semantic segment. Only a
      // text/voice chat qualifier can inherit the literal MUTE keyword.
      const pieces = payload.split(/\s*[|/;]\s*/u);
      let first = clean(pieces[0]);
      if (selected === 'mute' && !/\d/.test(first) && pieces.length>1 && muteQualifier.test(clean(pieces[1]))) {
        first = clean(first + ' ' + pieces[1]);
        pieces.splice(1,1);
      }
      options.push(...parseAlternatives(first,selected,h.raw,source,condition));
      for (let j=1;j<pieces.length;j++) {
        const piece=clean(pieces[j]);
        if (selected==='mute'&&muteQualifier.test(piece)) {
          options.push(...parseAlternatives(piece,selected,h.raw,source,findCondition('',piece)));
        } else if (new RegExp(cleanNumber+'\\s*'+unit,'iu').test(piece)) {
          other.push({command:'unknown',text:piece});
        }
      }
    }
    return {options,other};
  }
  const itemKey=item=>String(item.id||[item.docId||item.label||item.code||'',item.num].join('#'));
  function ruleItems(items) {
    const seen = new Set(), list=[];
    for (const item of Array.isArray(items) ? items : []) {
      if (!item || (item.docType !== 'rules' && item.kind !== 'rules')) continue;
      const key = itemKey(item);
      if (seen.has(key)) continue;
      seen.add(key); list.push(item);
    }
    return list;
  }
  function optionId(op) {
    // Stable across reorderings, invalidated when the source changes. Two
    // independent 32-bit hashes keep persisted option IDs small.
    const key=JSON.stringify([lower(op.source),lower(op.text),lower(op.condition),op.min,op.max,
      op.minInclusive,op.maxInclusive,op.indefinite,op.permanent,op.unknown,op.noTerm]);
    let a=2166136261,b=0x9e3779b9;
    for (let i=0;i<key.length;i++) {
      const c=key.charCodeAt(i);
      a=Math.imul(a^c,16777619);
      b=Math.imul(b^c,2246822519);
    }
    return 'o'+(a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0');
  }
  function itemInfo(item,cmd,serverId) {
    const texts = sources(item);
    const all = texts.map(t=>parseSource(t,cmd,serverId));
    const options = [];
    const seen=new Set();
    for (const op of all.flatMap(x=>x.options)) {
      const key=JSON.stringify([op.min,op.max,op.indefinite,op.unknown,op.noTerm,op.minInclusive,op.maxInclusive,lower(op.text),lower(op.condition)]);
      if (!seen.has(key)) {seen.add(key);options.push(op);}
    }
    const other=all.flatMap(x=>x.other);
    options.forEach(o=>{o.id=optionId(o);});
    const selected=item.adminOptionId==null?null:String(item.adminOptionId);
    const activeOptions=selected==null?options:options.filter(o=>o.id===selected);
    const info = {key:itemKey(item),num:String(item.num||''),label:clean(item.label||item.code||''),docId:item.docId||'',options:activeOptions,allOptions:options,selectedOptionId:selected,other,
      source:texts.join(' | '),matched:activeOptions.length>0,complete:activeOptions.length>0 && activeOptions.every(o=>!o.unknown),warnings:[]};
    if (selected!=null&&!activeOptions.length) info.warnings.push('Выбранный вариант больше не соответствует санкции. Выберите его заново.');
    if (!activeOptions.length) info.warnings.push('Нет явно указанной санкции выбранного типа.');
    if (activeOptions.some(o=>o.unknown)) info.warnings.push('Есть санкции без однозначного срока или единицы.');
    if (activeOptions.some(o=>o.indefinite)) info.warnings.push('Бессрочное или условное наказание нельзя выразить числом.');
    if (activeOptions.some(o=>o.condition)) info.warnings.push('Санкция зависит от условий; проверьте исходный текст.');
    if (activeOptions.length>1) info.warnings.push('Варианты альтернативны; промежуточные значения могут быть недопустимы.');
    if (other.length) info.warnings.push('Есть другие виды наказания; проверьте исходный текст.');
    return info;
  }
  function bounds(options,side) {
    if (!options.length || options.some(o=>o.unknown||o.noTerm)) return null;
    // Permanent is not a made-up finite maximum, but finite alternatives
    // can still provide a known lower endpoint for a true permanent ban.
    let candidates=options;
    if (side==='min' && options.some(o=>o.indefinite)) {
      if (options.some(o=>o.indefinite&&!o.permanent)) return null;
      candidates=options.filter(o=>!o.indefinite);
    }
    if (!candidates.length||candidates.some(o=>o.indefinite||o[side] == null)) return null;
    return side==='min' ? Math.min(...candidates.map(o=>o.min)) : Math.max(...candidates.map(o=>o.max));
  }
  function suggestRange(items,cmd,serverId) {
    const def=definition(serverId,cmd);
    if (!def) return null;
    const infos=ruleItems(items).map(item=>itemInfo(item,cmd,serverId));
    if (!infos.length || !infos.some(i=>i.matched||i.allOptions.length)) return null;
    for (const info of infos) {
      info.min=bounds(info.options,'min');
      info.max=bounds(info.options,'max');
    }
    const matchedAll=infos.every(i=>i.matched);
    const complete=matchedAll && infos.every(i=>i.complete);
    const estimated=infos.length>1;
    const sum=side=>{
      if (!matchedAll||!infos.every(i=>i[side]!=null)) return null;
      const value=infos.reduce((n,i)=>n+i[side],0);
      return Number.isSafeInteger(value)?value:null;
    };
    const warnings=[];
    if (estimated) warnings.push('Сумма — арифметический ориентир, а не установленная универсальная норма. Проверьте правила совместного назначения.');
    if (!complete) warnings.push('Не все отмеченные пункты имеют однозначную санкцию выбранного типа.');
    for (const i of infos) for (const w of i.warnings) warnings.push((i.label+' '+i.num).trim()+': '+w);
    return {min:sum('min'),max:sum('max'),minInclusive:infos.every(i=>i.options.filter(o=>o.min===i.min).some(o=>o.minInclusive)),
      maxInclusive:infos.every(i=>i.options.filter(o=>o.max===i.max).some(o=>o.maxInclusive)),items:infos,warnings:unique(warnings),
      indefinite:infos.some(i=>i.options.some(o=>o.indefinite)),complete,matchedAll,estimated,noTerm:def.noTerm,unit:def.unit};
  }
  function validOption(op,n) {
    if (op.unknown||op.indefinite||op.noTerm) return false;
    if (op.min != null && (n<op.min||(!op.minInclusive&&n===op.min))) return false;
    if (op.max != null && (n>op.max||(!op.maxInclusive&&n===op.max))) return false;
    return op.min!=null||op.max!=null;
  }
  // Minkowski sum of discrete integer interval alternatives. Do not fill
  // gaps between 120 / 1440. Clamp to the queried positive integer and
  // merge adjacent intervals, preventing combinatorial growth.
  function possibleSum(infos,target) {
    let intervals=[[0,0]];
    for (const info of infos) {
      const variants=info.options.filter(o=>!o.unknown&&!o.indefinite&&!o.noTerm&&(o.min!=null||o.max!=null)).map(o=>[
        Math.max(1,o.min==null ? 1 : o.min+(o.minInclusive?0:1)),
        Math.min(target,o.max==null ? target : o.max-(o.maxInclusive?0:1))
      ]).filter(([lo,hi])=>lo<=hi);
      if (!variants.length) return false;
      const next=[];
      for (const [a,b] of intervals) for (const [c,d] of variants) {
        if (a+c<=target) next.push([a+c,Math.min(target,b+d)]);
      }
      if (!next.length) return false;
      next.sort((a,b)=>a[0]-b[0]);
      intervals=[];
      for (const r of next) {
        const last=intervals[intervals.length-1];
        if (last&&r[0]<=last[1]+1) last[1]=Math.max(last[1],r[1]);
        else intervals.push(r);
      }
      // Extremely large synthetic sets are not safe to infer automatically.
      if (intervals.length>10000) return false;
    }
    return intervals.some(([lo,hi])=>target>=lo&&target<=hi);
  }
  function buildCommand(input={}) {
    const {items,cmd,serverId,staticId,term,weapon='1',byOn=false,nick='',rtOn=false,rtTime=''}=input;
    const errors=[],errorDetails=[],warnings=[];
    function fail(code,message){errors.push(message);errorDetails.push({code,message});}
    const def=definition(serverId,cmd);
    if (!def) fail('unsupported_command','Команда не поддерживается выбранным сервером.');
    const id=String(staticId==null?'':staticId).trim();
    if (!/^\d+$/.test(id)||!/[1-9]/.test(id)) fail('invalid_static','Статик должен состоять из положительных цифр.');
    const rules=ruleItems(items);
    if (!rules.length) fail('no_rules','Отметьте хотя бы один пункт правил.');
    const references=[];
    for (const item of rules) {
      const label=clean(item.label||item.code||''),num=String(item.num||'').trim();
      if (!/^[\p{L}][\p{L}\p{N} .-]{0,39}$/u.test(label)||!/^\d+(?:[.-]\d+)*$/.test(num))
        fail('invalid_reason','Не удалось сформировать точную ссылку на пункт правил.');
      else references.push({base:label+' '+num,chapter:clean(item.chapter||'')});
    }
    const reasonParts=references.map(ref=>{
      const collisions=references.filter(other=>other.base===ref.base);
      if (collisions.length===1) return ref.base;
      if (ref.chapter&&/^[\p{L}\p{N} .,:()–—-]{1,100}$/u.test(ref.chapter)&&
          collisions.filter(other=>other.chapter===ref.chapter).length===1)
        return ref.base+' ('+ref.chapter+')';
      fail('ambiguous_reason','Неоднозначный номер правила: '+ref.base+'. Укажите раздел или выберите один пункт.');
      return ref.base;
    });
    const reason=reasonParts.join(' + ');
    const range=def?suggestRange(rules,cmd,serverId):null;
    if (rules.length&&(!range||!range.matchedAll))
      fail('unmatched_sanction','Не все отмеченные пункты предусматривают выбранную команду.');
    if (range) warnings.push(...range.warnings);
    const t=String(term==null?'':term).trim(), n=Number(t);
    if (def&&!def.noTerm) {
      if (!/^\d+$/.test(t)||!Number.isSafeInteger(n)||n<=0)
        fail('invalid_term','Укажите положительный целый срок.');
      else if (range&&range.matchedAll) {
        const everyNumeric=range.items.every(i=>i.options.some(o=>!o.unknown&&!o.indefinite&&(o.min!=null||o.max!=null)));
        if (!everyNumeric)
          fail('unknown_term','Для выбранных пунктов нет подтверждённого числового срока.');
        else {
          const individual=range.items.some(i=>i.options.some(o=>validOption(o,n)));
          const summed=range.items.length>1&&possibleSum(range.items,n);
          if (!individual&&!summed)
            fail('out_of_range','Срок не соответствует ни одному явно указанному варианту или возможной сумме.');
          else if (range.items.length>1&&summed&&!individual)
            warnings.push('Введённый срок соответствует только арифметической сумме; проверьте допустимость её применения.');
          else if (range.items.length>1&&individual&&!summed)
            warnings.push('Введённый срок соответствует отдельному пункту, а не арифметической сумме всех пунктов.');
        }
      }
    }
    if (def&&def.id==='jail'&&!['0','1'].includes(String(weapon)))
      fail('invalid_weapon','Для /jail выберите изъятие оружия: 0 или 1.');
    const nickname=String(nick||'').trim(),time=String(rtTime||'').trim();
    if (byOn&&!/^[\p{L}\p{N}][\p{L}\p{N}_-]{0,39}$/u.test(nickname))
      fail('invalid_nick','Укажите корректный ник администратора без пробелов и команд.');
    if (rtOn&&!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))
      fail('invalid_rt_time','Укажите время нарушения в формате ЧЧ:ММ.');
    let command='';
    if (!errors.length&&def) {
      const parts=['/'+def.id,id];
      if (!def.noTerm) parts.push(String(n));
      if (def.id==='jail') parts.push(String(weapon));
      parts.push(reason);
      if (byOn) parts.push('/ by '+nickname);
      if (rtOn) parts.push('(r-t '+time+')');
      command=parts.join(' ');
    }
    return {ok:errors.length===0,command,errors,errorDetails,warnings:unique(warnings),reason,range};
  }
  return {commands,suggestRange,buildCommand};
});
