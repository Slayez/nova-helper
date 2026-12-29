/* Pure IC calculation. No DOM, storage or network. The caller provides parsed
   articles and explicit choices; legal alternatives are not guessed. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rmrp-ic.js'));
  else root.RPCalcEngine = factory(root.RPRmrpIC);
})(typeof globalThis === 'object' ? globalThis : this, function (rmrpIC) {
  'use strict';
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k);
  const finite = (n) => n != null && n !== '' && Number.isFinite(Number(n));
  const positive = (n) => finite(n) && Number(n) >= 0;
  const uniq = (a) => [...new Set(a)];
  const normalizeCode = (c) => /^(?:КоАП|КОАП)(?:\s+РФ)?$/i.test(c || '') ? 'АК' : String(c || '').toUpperCase();
  const range = (min, max, qualifier = '') => ({ min: finite(min) ? Number(min) : null, max: finite(max) ? Number(max) : null, qualifier });
  const bound = (r) => r && (r.min != null || r.max != null);
  const readRange = (r) => {
    if (!r || typeof r !== 'object') return null;
    let a = range(r.min, r.max, r.qualifier || r.kind || '');
    if (a.min != null && a.min < 0 || a.max != null && a.max < 0 || (a.min != null && a.max != null && a.min > a.max)) return null;
    return bound(a) ? a : null;
  };
  function combine(ranges, method = 'sum', cap = null) {
    const rs = ranges.filter(bound);
    if (!rs.length) return null;
    const mins = rs.map(r => r.min), maxs = rs.map(r => r.max);
    const maximum = a => a.some(v => v == null) ? null : Math.max(...a);
    const sum = a => a.some(v => v == null) ? null : a.reduce((s, v) => s + v, 0);
    let min = method === 'absorb' || method === 'partial' ? maximum(mins) : sum(mins);
    let max = method === 'absorb' ? maximum(maxs) : sum(maxs);
    if (finite(cap)) {
      if (min != null) min = Math.min(min, cap);
      if (max != null) max = Math.min(max, cap);
      else max = Number(cap);
    }
    return range(min, max);
  }
  function scale(r, factor) {
    return r && range(r.min == null ? null : r.min * factor, r.max == null ? null : r.max * factor, r.qualifier);
  }
  function clampRange(r, cap) {
    if (!r || !finite(cap)) return r;
    return range(r.min == null ? null : Math.min(r.min, cap), r.max == null ? Number(cap) : Math.min(r.max, cap), r.qualifier);
  }
  const amountPattern = '\\d{1,3}(?:[ .,\\u00a0]\\d{3})+|\\d+';
  const numRe = new RegExp(amountPattern, 'g');
  function moneyNumber(raw) {
    const n = Number(String(raw || '').replace(/[\s.,]/g, ''));
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  function moneyNumbers(text) {
    // Prefer explicitly formatted currency amounts and parenthesized digits
    // (RMRP uses words followed by the equivalent amount in parentheses).
    const a = [];
    const re = new RegExp('(?:[$₽]\\s*(' + amountPattern + ')|(' + amountPattern + ')\\s*\\)?\\s*(?:[$₽]|руб(?:лей|ля|ль|\\.)?|доллар[а-яё]*))', 'gi');
    let m;
    while ((m = re.exec(text))) a.push({ value: moneyNumber(m[1] || m[2]), index: m.index });
    const par = new RegExp('\\((' + amountPattern + ')\\)', 'g');
    if (/руб|₽|доллар|\$/i.test(text)) while ((m = par.exec(text))) a.push({ value: moneyNumber(m[1]), index: m.index });
    // For "12.500–25.000$" the first amount has no currency suffix.
    const bareRange = new RegExp('(' + amountPattern + ')\\s*(?:[-–—]|до)\\s*(?:[$₽]\\s*)?(' + amountPattern + ')\\s*(?:[$₽]|руб)', 'gi');
    while ((m = bareRange.exec(text))) a.push({ value: moneyNumber(m[1]), index: m.index }, { value: moneyNumber(m[2]), index: m.index + m[1].length + 1 });
    return uniq(a.filter(v => v.value != null).sort((x,y) => x.index-y.index).map(v => v.value));
  }
  function sanctionText(item) {
    const a = [item.punishment, ...(Array.isArray(item.punishments) ? item.punishments : [])].filter(x => typeof x === 'string' && x.trim());
    const distinct=uniq(a.map(x=>x.trim())).sort((x,y)=>y.length-x.length); return distinct.filter((x,i)=>!distinct.slice(0,i).some(y=>y.includes(x))).join(' | ');
  }
  function fineFromText(item, cp, serverId) {
    const structured = readRange(item.fineRange);
    const raw = sanctionText(item);
    let fine = raw;
    // Do not confuse restitution, debt, tax, bail or confiscation with fines.
    if (/штраф/i.test(raw)) {
      fine = raw.slice(raw.search(/штраф/i)).split(/(?:а также|и\s+возмещени|возмещени[а-яё]*\s+ущерб|или\s+лишени|либо\s+лишени|или\s+арест|либо\s+арест|либо\s+ограничени|или\s+ограничени|залог|конфискац)/i)[0];
    } else if (raw && /возмещени|задолженност|залог/i.test(raw)) {
      return null;
    } else fine = String(item.fine || raw || '');
    const nums = moneyNumbers(fine);
    if (!nums.length) return structured;
    if(structured && (structured.qualifier==='range'||structured.qualifier==='fixed') && !/возмещени|за каждый|задолженност/i.test(raw) && structured.min!=null && structured.max!=null) return structured;
    const qualifier = /(?:^|\s)до\s*[$₽\d]/i.test(fine) && !/(?:от\s|[-–—]\s*[$₽\d])/i.test(fine) ? 'max' : '';
    const hasFrom = /(?:^|\s)от\s/i.test(fine);
    if (nums.length > 1 && (hasFrom || /[-–—]/.test(fine))) return range(Math.min(...nums), Math.max(...nums), 'range');
    if (qualifier === 'max' || /штраф\s+до/i.test(fine)) return range(finite(cp.fineMin) ? cp.fineMin : null, nums[0], 'max');
    if (hasFrom && nums.length === 1) return range(nums[0], null, 'min');
    if (nums.length === 1) return range(nums[0], nums[0], 'fixed');
    return structured || null;
  }
  function durationRange(item, key, text) {
    let r = readRange(item[key]);
    if (!r) return null;
    // Earlier snapshots encoded "до N" as N–N. Preserve the upper bound
    // rather than invent a lower amount, even if parser metadata is absent.
    if (r.min === r.max && /(?:^|[\s:(])до\s*\d+\s*(?:месяц|год|лет|сут|дн|день|мин)/i.test(text) && !/от\s+\d+/i.test(text))
      return range(null, r.max, 'max');
    if (r.min === r.max && /(?:^|\s)от\s*\d+\s*(?:месяц|год|лет|сут|дн|день|мин)/i.test(text) && !/до\s+\d+/i.test(text))
      return range(r.min, null, 'min');
    return r;
  }
  function episodeKey(item) {
    const id=String(item?.episodeId ?? '').trim();
    return id==='1' ? '' : id;
  }
  function getKey(item, index) {
    const base=String(item.id || (item.docId ? item.docId + '#' + (item.articleId || item.num) : item.num || index));
    const episode=episodeKey(item);
    return episode ? base+'@episode:'+encodeURIComponent(episode) : base;
  }
  // Confirmed Nova RP game rule: 10 real minutes correspond to one wanted star.
  // Preserve unknown bounds rather than displaying an invented zero.
  function wantedStarsFromMinutes(minutes) {
    if (!finite(minutes) || Number(minutes) < 0) return null;
    return Math.min(5, Math.ceil(Number(minutes) / 10));
  }
  function emptyTotals() {
    return { factor:1, termMin:0, termMax:0, hasTerm:false, sentMin:0, sentMax:0, hasSentence:false,
      fineMin:0, fineMax:0, hasFine:false, maxStars:0, banYears:0, banDays:0, wantedMin:null, wantedMax:null, wantedSource:null, wantedExecutionMin:null, wantedExecutionMax:null, byCode:{},
      warnings:[], errors:[], info:[], alternatives:[], unresolved:[], complete:true,
      items:[], acceptedKeys:[], noChargeKeys:[], excludedItems:[], additionalMeasures:[], authorities:[], execution:null, compensation:[], statutorySentence:null };
  }
  function resolvePolicy(policy, id) {
    if (policy && typeof policy.getPolicy === 'function') return policy.getPolicy(id);
    if (policy && policy.id === id) return policy;
    return null;
  }
  function codePolicy(policyApi, p, id, code) {
    if (policyApi && typeof policyApi.getCodePolicy === 'function') return policyApi.getCodePolicy(id,code) || {};
    return p.codes && p.codes[code] || {};
  }
  function eraRestrictedActors(tag) {
    // Special marks concern jurisdiction over the whole case, not merely collection of fines.
    const t=String(tag||'').trim().replace(/[()\[\]]/g,'').replace(/\s+/g,'').toUpperCase();
    if(t==='СУД')return ['court'];
    if(t==='ПРОКУРАТУРА')return ['prosecutor'];
    if(t==='СУД/ПРОКУРАТУРА'||t==='ПРОКУРАТУРА/СУД')return ['court','prosecutor'];
    return null;
  }
  function calculate({serverId, items=[], flags={}, options={}, policy}={}) {
    const out=emptyTotals(), id=String(serverId || ''), p=resolvePolicy(policy,id);
    const warn = msg => out.warnings.push(msg);
    const info = msg => out.info.push(msg);
    const error = msg => out.errors.push(msg);
    const eraMeasure=(key,label,text,required=true,source=label)=>out.additionalMeasures.push({key,label,text,required,source});
    const ask=(key,field,label,choices,value,required=true,extra={}) => {
      out.alternatives.push({key,field,label,kind:'select',choices:choices.map(c=>typeof c==='string'?{id:c,label:c}:c),value,required,...extra});
      if (required && (value == null || value === '')) out.unresolved.push(key+':'+field);
    };
    const numberAsk=(key,field,label,min,max,value,required=true) => {
      out.alternatives.push({key,field,label,kind:'number',choices:[],min,max,value,required});
      if (required && !finite(value)) out.unresolved.push(key+':'+field);
    };
    if (!p || p.id !== id) { error('Нет подтверждённого профиля законодательства сервера. Расчёт невозможен.'); out.complete=false; return out; }
    const criminal=p.criminal || {};
    const rmrp=id==='rmrp'&&rmrpIC?rmrpIC.create({options,items,out,ask,numberAsk,info,warn,error}):null;
    if(id==='rmrp'&&!rmrp){error('Модуль RMRP недоступен.');out.complete=false;return out;}
    const choiceMap=options.itemChoices || {};
    const acc=[];
    const horizon=id==='nova-sa';
    const measure=(key,label,text,required=false,source='')=>out.additionalMeasures.push({key,label,text,required,source});
    const authority=(key,label,text,source)=>out.authorities.push({key,label,text,source});
    const inputItems=Array.isArray(items)?items:[];
    const hEpisode=episodeKey;
    const seen=new Set(), sharedSanctions=new Set(), selected=new Map();
    const actor=options.actor || '';
    const mirage=id==='nova-mirage';
    const articleRef=(code,num)=>`https://forum.nova-rp.com/threads/${{'УК':'414308','АК':'414310','ДК':'414969'}[code]}/`;
    const episodeOf=episodeKey;
    const selectedInput=(Array.isArray(items)?items:[]).filter(x=>x&&x.docType!=='rules');
    const insultGroup=x=>['УК#17.3','АК#7.1','АК#7.2'].includes(normalizeCode(x.code)+'#'+String(x.num));
    const isPowerInsult=x=>normalizeCode(x.code)==='УК'&&String(x.num)==='17.3';
    const roadGroup=x=>normalizeCode(x.code)==='ДК'&&['5.4','5.4.1'].includes(String(x.num));
    if(mirage&&selectedInput.filter(insultGroup).length>1&&selectedInput.filter(insultGroup).filter(x=>!episodeOf(x)).length>1) {
      ask('@global','insultEpisodes','УК 17.3 / АК 7.1–7.2: квалификация одного высказывания или разных эпизодов?', [{id:'same',label:'Одно высказывание'},{id:'separate',label:'Разные самостоятельные эпизоды'}],options.insultEpisodes,true);
      if(options.insultEpisodes&&!['same','separate'].includes(options.insultEpisodes))error('Недопустимое значение эпизода оскорбления.');
    }
    const sameEpisode=(a,b)=>episodeOf(a)||episodeOf(b)?episodeOf(a)===episodeOf(b):options.insultEpisodes==='same';
    const accept=key=>(out.acceptedKeys ||= []).push(key);
    const sameExplicitEpisode=(a,b)=>episodeOf(a)===episodeOf(b);
    for(const [field,allowed] of Object.entries({actor:['court','prosecutor','officer'],aggregation:['absorb','full','partial'],sameJurisdiction:['yes','no'],newDuringDetention:['yes','no'],reasonConfirmed:['yes','no'],venue:['regional','federal'],adminAggravating:['yes','no']}))if(options[field]!=null&&options[field]!==''&&!allowed.includes(options[field]))error('Недопустимое значение настройки: '+field+'.');
    if (flags.rec || Object.values(flags.mit || {}).some(Boolean))
      warn('Произвольные проценты смягчения и рецидива не применены: наказание выбирается в законном диапазоне.');
    for (const [index,item] of (Array.isArray(items)?items:[]).entries()) {
      if (!item || item.docType==='rules') continue;
      const code=normalizeCode(item.code), key=getKey(item,index), label=code+' '+String(item.num || '');
      if (!selected.has(key)) selected.set(key,{key,label,reason:''});
      const cp=codePolicy(policy,p,id,code);
      if(mirage&&insultGroup(item)) {
        const peers=selectedInput.filter(x=>x!==item&&insultGroup(x)&&sameEpisode(x,item));
        if(!isPowerInsult(item)&&peers.some(isPowerInsult)){ info(label+': поглощена специальной квалификацией УК 17.3 за одно высказывание.');continue; }
        if(!isPowerInsult(item)&&peers.some(x=>!isPowerInsult(x)&&String(x.num)!==String(item.num))){error('АК 7.1/7.2: за одно высказывание выберите только фактически применимую статью.');continue;}
      }
      if(mirage&&roadGroup(item)&&String(item.num)==='5.4'&&selectedInput.some(x=>roadGroup(x)&&String(x.num)==='5.4.1'&&sameExplicitEpisode(x,item))){info(label+': исключён общий состав, применяется специальный ДК 5.4.1.');continue;}
      const ap=policy&&typeof policy.getArticlePolicy==='function'?policy.getArticlePolicy(id,code,item.num)||{}:{};
      if (!['УК','АК','ДК'].includes(code)) { warn(label+': не самостоятельная санкция; исключено из расчёта.'); continue; }
      if (seen.has(key)) { warn(label+': повторно не учитывается как один и тот же эпизод.'); continue; }
      seen.add(key);
      if(ap.eligible===false){warn(label+': '+(ap.reason||'общая норма, исключена из расчёта.'));continue;}
      if(Array.isArray(ap.sharedSanction)&&ap.sharedSanction.length) {
        const group=JSON.stringify([code,ap.sharedSanction,episodeKey(item)]);
        if(sharedSanctions.has(group)){
          info(label+': общий штраф уже учтён по связанной статье в том же эпизоде ('+ap.sharedSanction.join(', ')+').');
          out.acceptedKeys.push(key);continue;
        }
        sharedSanctions.add(group);
      }
      const choice={...(item.choice || {}),...(choiceMap[key] || (!episodeKey(item)?choiceMap[String(item.docId)+'#'+String(item.num)]:null) || {})};
      const invalid=Object.entries({mode:['custody','fine','both','other','compensation','deal'],stage:['completed','attempt','preparation'],recurrence:['first','repeat'],specialDoubling:['yes','no'],adminAggravating:['yes','no'],refusedWarning:['yes','no'],conditionConfirmed:['yes','no'],additionalCustody:['yes','no'],jurisdiction:['regional','federal']}).find(([field,allowed])=>choice[field]!=null&&choice[field]!==''&&!allowed.includes(choice[field]));
      if(invalid){error(label+': недопустимое значение выбора '+invalid[0]+'.');continue;}
      const baseText=[item.title,item.heading,item.status,item.punishment].filter(Boolean).join(' ');
      if (/утратил[аио]?\s+силу|исключен[ао]?\s+из|отменен[ао]?\s+стать/i.test(baseText) || item.repealed===true || item.status==='repealed' || item.active===false) {
        error(label+': статья утратила силу; исключено из расчёта.'); continue;
      }
      if(horizon&&code==='ДК'&&['12','13'].includes(String(item.num))){
        const exempt=choice.registrationException||'no';
        ask(key,'registrationException',label+': исключение для недавно приобретённого ТС (не более 15 км)',[{id:'no',label:'Исключение не применяется'},{id:'yes',label:String(item.num)==='12'?'Приобретено в автосалоне; пройдено не более 15 км':'После приобретения пройдено не более 15 км'}],exempt,false);
        if(!['yes','no'].includes(exempt)){error(label+': неизвестное исключение.');continue;}
        if(exempt==='yes'){info(label+': ответственность не наступает по исключению статьи.');out.noChargeKeys.push(key);continue;}
        if(String(item.num)==='13'&&inputItems.some((x,i)=>x&&normalizeCode(x.code)==='ДК'&&String(x.num)==='12'&&(hEpisode(x)===hEpisode(item)))){
          info('ДК 13 исключена: отсутствие знаков в том же эпизоде наказуемо только по ДК 12. Разные эпизоды указываются отдельно.');continue;
        }
      }
      let chosen=item;
      const parts=Array.isArray(item.parts)?item.parts:[];
      if(chosen.requiresPart&&parts.length===0){error(label+': необходимо выбрать часть, но части не распознаны.');out.unresolved.push(key+':partId');continue;}
      if(!parts.length&&choice.partId){error(label+': сохранённая часть отсутствует.');continue;}
      if (parts.length&&horizon&&code==='АК'&&String(item.num)==='6.8'&&!choice.partId) {
        chosen={...item,...parts[0],num:item.num,parts:[],fineRange:{min:100,max:25000},term:null,sentence:null,punishments:parts[0].punishments||[],fine:parts[0].fine||'',punishment:parts[0].punishment||''};
        ask(key,'partId',label+': часть для протокола (сумма одинакова)',parts.map((part,i)=>({id:String(part.id||part.label||i),label:String(part.label||('Часть '+(i+1)))})),'',false);
      } else if (parts.length) {
        const choices=parts.map((part,i)=>({id:String(part.id || part.label || i),label:String(part.label || ('Часть '+(i+1)))+(part.punishment?' — '+String(part.punishment).slice(0,160):'')}));
        let partId=choice.partId==null?'':String(choice.partId);
        if (!partId && parts.length===1) partId=choices[0].id;
        if (parts.length>1) ask(key,'partId',label+': выберите применимую часть',choices,partId,true);
        const at=choices.findIndex(x=>x.id===partId);
        if (at<0) { if (partId) error(label+': выбранная часть отсутствует.'); continue; }
        chosen={...item,...parts[at],num:item.num,tag:parts[at].tag || item.tag,content:parts[at].text||'',source:parts[at].text||'',parts:[],fineRange:parts[at].fineRange,term:parts[at].term,sentence:parts[at].sentence,punishments:parts[at].punishments || [],fine:parts[at].fine || '',punishment:parts[at].punishment || '',stars:parts[at].stars ?? item.stars};
      }
      const raw=sanctionText(chosen);
      const rawAll=[raw,chosen.title,chosen.heading].filter(Boolean).join(' ');
      let sentence=durationRange(chosen,'sentence',raw);
      let term=durationRange(chosen,'term',raw);
      let fine=readRange(ap.fineRange)||fineFromText(chosen,cp,id);
      const hNum=String(item.num);
      if(horizon&&code==='ДК'&&hNum==='75')fine=range(null,10000);
      if(horizon&&code==='ДК'&&hNum==='43'){
        const category=choice.speedCategory||'';
        const values=[{id:'low',label:'Подтверждено превышение более 10, не более 25 км/ч — $2 500'},{id:'medium',label:'Подтверждено превышение более 26, не более 40 км/ч — $5 000'},{id:'high',label:'Подтверждено превышение более 41 км/ч — до $10 000'},{id:'manual',label:'Категория не установлена / ручная проверка'}];
        ask(key,'speedCategory',label+': подтверждённая категория нарушения (без требования прибора)',values,category,true);
        if(!category||category==='manual'){warn(label+': без подтверждённой категории штраф не рассчитан; не назначайте по предполагаемой скорости.');out.unresolved.push(key+':speedCategory');continue;}
        if(!values.some(v=>v.id===category)){error(label+': неизвестная категория.');continue;}
        fine=category==='low'?range(2500,2500):category==='medium'?range(5000,5000):range(null,10000);
      }
      if(horizon&&code==='УК'&&hNum==='10.8'){
        const mode=choice.mode||'';
        ask(key,'mode',label+': возмещение ущерба или лишение свободы',[{id:'compensation',label:'Возмещение ущерба до $10 000'},{id:'custody',label:'Лишение свободы до 5 месяцев'}],mode,true);
        if(!mode)continue;
        if(mode==='compensation'){
          numberAsk(key,'compensationAmount',label+': размер возмещения ущерба (необязательно)',0,10000,choice.compensationAmount,false);
          const amount=choice.compensationAmount;
          if(amount!=null&&amount!==''&&(!finite(amount)||!Number.isSafeInteger(Number(amount))||Number(amount)<0||Number(amount)>10000)){error(label+': возмещение не может превышать $10 000.');continue;}
          out.compensation.push({key,label,text:'Возмещение нанесённого ущерба до $10 000 (УК 10.8)',min:finite(amount)?Number(amount):null,max:finite(amount)?Number(amount):10000,source:'УК 10.8'});
          (out.acceptedKeys ||= []).push(key);continue;
        }
        if(mode!=='custody'){error(label+': эта статья предусматривает только возмещение или срок.');continue;}
        fine=null;sentence=range(null,5);term=range(null,15);
      }
      // General legal provisions describe rules, not independently punishable offenses.
      if (id==='nova-sa' && code==='УК' && Number(String(item.num).split('.')[0])<6 ||
          id==='nova-sa' && code==='АК' && Number(String(item.num).split('.')[0])<5 ||
          id==='nova-sa' && code==='ДК' && Number(String(item.num).split('.')[0])<12) {
        warn(label+': общая норма, не отдельное правонарушение; исключена.'); continue;
      }
      if (!(horizon&&code==='УК'&&hNum==='10.8') && /возмещени[а-яё]*\s+(?:нанесенн[а-яё]*\s+)?ущерб|возмещени[а-яё]*\s+вред/i.test(raw)) {
        const comp=raw.slice(raw.search(/возмещени/i)).split(/или|либо/i)[0];
        out.compensation.push({key,label,text:comp});
        info(label+': возмещение ущерба отдельно от штрафа.');
      }
      if (ap.quantity || /за каждый\s+килограмм|за каждый\s+кг/i.test(raw)) {
        const amounts=moneyNumbers(raw), unit=amounts[0], cap=amounts.length>1 ? Math.max(...amounts) : null;
        numberAsk(key,'quantity',label+': килограммы сверх нормы',horizon?0.001:mirage?0:1,null,choice.quantity,true);
        if(horizon)out.alternatives[out.alternatives.length-1].step='any';
        if(mirage)Object.assign(out.alternatives.at(-1),{step:'any',min:0, label:label+': доказанная доля превышения, кг (дробное число допустимо)'});
        if (!finite(choice.quantity) || Number(choice.quantity)<=0 || (!ap.quantity&&!finite(unit))) {
          if (finite(choice.quantity) && Number(choice.quantity)<=0) error(label+': количество должно быть положительным.');
          continue;
        }
        const n=Number(choice.quantity)*unit;
        fine=policy&&typeof policy.quantityFineRange==='function'&&ap.quantity?readRange(policy.quantityFineRange(id,code,item.num,Number(choice.quantity))):range(cap==null?n:Math.min(n,cap),cap==null?n:Math.min(n,cap));
        if(!fine){error(label+': количество не соответствует условиям нормы.');continue;}
      }
      // Administrative arrest may use real days and is distinct from IC
      // criminal imprisonment. The parser/policy must establish the conversion.
      let administrative=['АК','ДК'].includes(code) && /арест|ограничени[а-яё]*\s+свободы/i.test(raw);
      if (administrative && !term) {
        const d=raw.match(/(?:от\s+)?(\d+)\s*(?:(?:до|[-–—])\s*(\d+)\s*)?(?:суток|сутки|дней|дня|день)/i);
        const dayMinutes=p.time && p.time.admin && p.time.admin.dayMinutes;
        if (d && finite(dayMinutes)) {
          const lo=/до\s+\d+\s*(?:сут|дн)/i.test(raw)&&!d[2]&& !/от\s+\d+/i.test(raw)?null:Number(d[1]);
          term=range(lo==null?null:lo*dayMinutes,Number(d[2]||d[1])*dayMinutes);
        }
      }
      let prison=code==='УК'?Boolean(sentence || term || /лишени[а-яё]*\s+свободы/i.test(raw)):Boolean(administrative&&term);
      if(!prison&&code!=='УК'){sentence=null;term=null;}
      const providedStars=Math.max(0,Number(chosen.stars)||0);
      let stars=id==='nova-newera'&&code==='УК'&&policy&&typeof policy.deriveStars==='function' ? (policy.deriveStars(id,sentence&&sentence.max,providedStars)||0) : providedStars;
      const replacementFine=code==='УК'&&prison&&Array.isArray(criminal.fineBands)?readRange(criminal.fineBands[stars]):null;
      let mode=choice.mode || '', fixedChoice=horizon&&code==='УК'&&hNum==='10.8', payer='person';
      const pendingEraMeasures=[];
      if(id==='nova-newera'){
        const restricted=eraRestrictedActors(chosen.tag || item.tag) || ap.actors || null;
        if(restricted){
          ask('@global','actor','Кто уполномочен назначить наказание?',[{id:'court',label:'Суд'},{id:'prosecutor',label:'Уполномоченная прокуратура'},{id:'officer',label:'Иной сотрудник'}],actor,true);
          if(!actor)continue;
          if(!restricted.includes(actor)){error(label+': дело относится к исключительной компетенции '+(restricted.length===1&&restricted[0]==='court'?'суда':restricted.length===1?'прокуратуры':'суда или прокуратуры')+' (УК 4.7 / АК 9.1).');continue;}
        }
        // Optional case context: arithmetic calculation is not authority to execute the sanction.
        const status=options.subjectStatus||'';
        if(status && !['civilian','government','immune','immune-suspended'].includes(status)){error(label+': неизвестный статус лица.');continue;}
        if(status==='government'){
          ask('@global','actor','Кто принимает решение по задержанному госслужащему?', [{id:'court',label:'Суд'},{id:'prosecutor',label:'ОГП'},{id:'officer',label:'Иной сотрудник'}],actor,true);
          if(!actor)continue;
          if(actor==='officer'){error(label+': решение в отношении задержанного госслужащего принимает ОГП, обычный сотрудник не вправе (ПК 2.4 ч.1 п.6.1).');continue;}
        }
        if(status==='immune'){
          if(code==='УК'&&actor==='court'&&!mode&&replacementFine){
            ask(key,'mode',label+': неприкосновенное лицо — выберите судебную меру',[{id:'custody',label:'Арест / требуется отдельное законное решение'},{id:'fine',label:'Судебный уголовный штраф'}],mode,true);
            continue;
          }
          ask('@global','actor','Кто принимает решение в отношении неприкосновенного?', [{id:'court',label:'Суд'},{id:'prosecutor',label:'Прокуратура'},{id:'officer',label:'Иной сотрудник'}],actor,true);
          if(!actor)continue;
          if(actor==='officer'){error(label+': обычный сотрудник не вправе назначить наказание неприкосновенному лицу (закон 412058, ст.4).');continue;}
          if(code==='УК'&&!(actor==='court'&&mode==='fine')){
            warn(label+': для уголовного наказания неприкосновенного необходимо отдельное законное решение/приостановление статуса (закон 412058, ст.4,7; 412059, ст.7).');
            out.unresolved.push(key+':immunity');continue;
          }
          if(['АК','ДК'].includes(code)&&actor==='prosecutor'){
            const confirmed=options.immuneAuthority||'';
            ask('@global','immuneAuthority','Есть акт Генерального прокурора или его заместителя в отношении неприкосновенного?', [{id:'yes',label:'Да'},{id:'no',label:'Нет'}],confirmed,true);
            if(!confirmed)continue;
            if(confirmed!=='yes'){error(label+': для неприкосновенного требуется акт Генпрокурора/заместителя или решение суда (412058 ст.4 ч.3).');continue;}
          }
        }
        if(actor==='officer'&&['АК','ДК'].includes(code)){
          const agency=options.actorAgency||'';
          ask('@global','actorAgency','Подразделение уполномоченного сотрудника',[
            {id:'lspd',label:'LSPD'},{id:'sahp',label:'SAHP'},{id:'fib-nsb',label:'FIB NSB'},{id:'fib-other',label:'FIB, другой отдел'},{id:'usss',label:'USSS'},{id:'ng',label:'NG'},{id:'other',label:'Другое'}],agency,true);
          if(!agency)continue;
          if(code==='ДК'&&!['lspd','sahp'].includes(agency)){error(label+': по вводному пункту H ДК уполномочены LSPD, SAHP, суд и прокуратура.');continue;}
          if(code==='АК'&&!['lspd','sahp','fib-nsb','fib-other','usss','ng'].includes(agency)){error(label+': подразделение не уполномочено по АК 9.1.');continue;}
          if(code==='АК'&&agency==='fib-other'){
            const fact=options.fibException||'';
            ask('@global','fibException','Действия затрагивают сотрудника FIB или у нарушителя активный розыск?', [{id:'yes',label:'Да'},{id:'no',label:'Нет'}],fact,true);
            if(!fact)continue;
            if(fact!=='yes'){error(label+': отдел FIB вне NSB не уполномочен без исключения АК 9.1 ч.3.');continue;}
          }
          if(code==='АК'&&agency==='ng'){
            const fact=options.ngAuthorized||'';
            ask('@global','ngAuthorized','Уполномоченный по уставу NG офицер?', [{id:'yes',label:'Да'},{id:'no',label:'Нет'}],fact,true);
            if(!fact)continue;
            if(fact!=='yes'){error(label+': только уполномоченный офицер NG (АК 9.1 ч.1).');continue;}
            info(label+': оформление штрафа или КПЗ при необходимости проводится через SAHP/LSPD (АК 9.1, примечание).');
          }
        }
      }
      if(mirage) {
        const num=String(item.num);
        if(code==='УК'&&['12.8','12.8.1','13.1','13.2'].includes(num)){
          ask(key,'voluntaryHandover',label+': добровольная сдача до изъятия (УК 5.9)',[{id:'no',label:'Нет'},{id:'yes',label:'Да'}],choice.voluntaryHandover||'no',false);
          if(choice.voluntaryHandover&&!['yes','no'].includes(choice.voluntaryHandover)){error(label+': неверное условие сдачи.');continue;}
          if(choice.voluntaryHandover==='yes'){measure(key,label,'Освобождение от ответственности по этой статье (УК 5.9); самостоятельные преступления сохраняются.',true,articleRef('УК','5.9'));out.noChargeKeys.push(key);continue;}
        }
        if(code==='УК'&&choice.firstOffenseRelief&&choice.firstOffenseRelief!=='none'){
          const relief=choice.firstOffenseRelief;
          if(!['reconciliation','judicialFine','work','fineAndWork'].includes(relief)){error(label+': неверный вид освобождения.');continue;}
          ask('@global','actor','Кто принимает решение об освобождении?', [{id:'court',label:'Суд'}],actor,true);
          ask(key,'firstOffense',label+': преступление совершено впервые?', [{id:'yes',label:'Да'},{id:'no',label:'Нет'}],choice.firstOffense,true);
          if(!actor||!choice.firstOffense)continue;
          if(actor!=='court'||choice.firstOffense!=='yes'){error(label+': освобождение по УК 5.6 допускается судом для впервые совершившего преступление.');continue;}
          if(relief==='reconciliation'){
            ask(key,'reconciliationConditions',label+': примирение, вред заглажен, нет угрозы жизни/здоровью и публичным интересам?', [{id:'yes',label:'Да'},{id:'no',label:'Нет'}],choice.reconciliationConditions,true);
            if(!choice.reconciliationConditions)continue;
            if(choice.reconciliationConditions!=='yes'){error(label+': условия УК 5.6 ч.1 не подтверждены.');continue;}
          }
          if(['judicialFine','fineAndWork'].includes(relief)){
            numberAsk(key,'judicialFine',label+': судебный штраф, отдельно от уголовного',10000,70000,choice.judicialFine,true);
            if(!finite(choice.judicialFine))continue;
            const amount=Number(choice.judicialFine);
            if(!Number.isInteger(amount)||amount<10000||amount>70000){error(label+': судебный штраф от $10 000 до $70 000.');continue;}
            measure(key,label,'Судебный штраф $'+amount.toLocaleString('ru-RU')+'; уголовное наказание не назначается.',true,articleRef('УК','5.6'));
          }
          if(['work','fineAndWork'].includes(relief))measure(key,label,'Исправительные работы по решению суда, срок устанавливается отдельно (УК 5.1, 5.6).',true,articleRef('УК','5.6'));
          if(relief==='reconciliation')measure(key,label,'Освобождение от ответственности в связи с примирением по решению суда.',true,articleRef('УК','5.6'));
          if(relief==='reconciliation')out.noChargeKeys.push(key);else accept(key);continue;
        }
        if(code==='УК'&&actor==='court')ask(key,'firstOffenseRelief',label+': освобождение по УК 5.6',[{id:'none',label:'Не применяется'},{id:'reconciliation',label:'Примирение'},{id:'judicialFine',label:'Судебный штраф'},{id:'work',label:'Исправительные работы'},{id:'fineAndWork',label:'Судебный штраф и работы'}],choice.firstOffenseRelief||'none',false);
        if(code==='ДК') {
          if(actor==='prosecutor'){error(label+': ДК 1.21 — прокурор осуществляет надзор; назначение дорожного штрафа относится к SAHP, уполномоченному LSPD или суду.');continue;}
          const repeat=choice.roadPreviouslyFined||'';
          ask(key,'roadPreviouslyFined',label+': штраф за тот же пункт и инцидент выписан менее 120 минут назад?', [{id:'no',label:'Нет'},{id:'yes',label:'Да'}],repeat||'no',false);
          if(repeat&&!['yes','no'].includes(repeat)){error(label+': неверный ответ о повторном штрафе.');continue;}
          if(repeat==='yes'){info(label+': повторный штраф по тому же пункту за тот же инцидент в течение 120 минут запрещён (ДК 1.3).');out.noChargeKeys.push(key);continue;}
          if(num==='3.3') {
            ask(key,'forcedStop',label+': транспортное средство остановлено принудительно?', [{id:'yes',label:'Да'},{id:'no',label:'Нет'}],choice.forcedStop,true);
            if(!choice.forcedStop)continue;
            if(!['yes','no'].includes(choice.forcedStop)){error(label+': неверное условие применения.');continue;}
            if(choice.forcedStop==='no'){info(label+': до принудительной остановки штраф не назначается.');out.noChargeKeys.push(key);continue;}
          }
          if(['5.4','5.4.1'].includes(num)) {
            if(mode&&mode!=='fine'){error(label+': парковочная санкция предусматривает штраф и отдельную меру; замечание допускается только при условиях ДК 1.17.');continue;}
            mode='fine';fixedChoice=true;
            measure(key,label,'По усмотрению: эвакуация ТС либо предупреждение с требованием переставить его; штраф отдельно.',false,articleRef(code,num));
          }
          if(['3.14','4.3'].includes(num)){
            ask(key,'recurrence',label+': неоднократное нарушение?', [{id:'first',label:'Нет'},{id:'repeat',label:'Да'}],choice.recurrence||'first',false);
            if(choice.recurrence==='repeat')measure(key,label,'Лишение права управления за неоднократное нарушение.',true,articleRef(code,num));
            else if(!choice.recurrence)measure(key,label,'При неоднократном нарушении также лишение права управления.',false,articleRef(code,num));
          }
          if(/лишение права управления/i.test(raw))measure(key,label,'Лишение права управления ТС'+(/и\s*\(или\)/i.test(raw)?' и/или возмещение ущерба; выбор меры требует оценки.':'.'),!/и\s*\(или\)/i.test(raw),articleRef(code,num));
          if(!['5.4','5.4.1'].includes(num)&&/эвакуац/i.test(raw))measure(key,label,/при отсутствии водителя/i.test(raw)?'Эвакуация ТС при отсутствии водителя.':'Эвакуация ТС.',!/при отсутствии водителя/i.test(raw),articleRef(code,num));
        }
        if(code==='АК'&&['7.5','7.6','7.7'].includes(num))measure(key,label,'Суд вправе взыскать доказанный ущерб до '+(num==='7.5'?'$15 000':'$17 000')+' отдельно от штрафа.',false,articleRef(code,num));
        if(code==='УК'&&num==='11.3'){
          const paid=choice.taxPaid, tax=choice.taxUnpaid;
          numberAsk(key,'taxUnpaid',label+': установленная сумма неуплаченного налога',0,null,tax,true);
          numberAsk(key,'taxPaid',label+': уже погашенная часть задолженности',0,null,paid,false);
          if(!finite(tax))continue;
          if(!Number.isSafeInteger(Number(tax))||Number(tax)<=0||(paid!=null&&paid!==''&&(!finite(paid)||!Number.isSafeInteger(Number(paid))||Number(paid)<0||Number(paid)>Number(tax)))){error(label+': некорректные суммы налога/погашения.');continue;}
          const collection=2*Number(tax)-Number(paid||0);
          if(!Number.isSafeInteger(collection)){error(label+': сумма взыскания слишком велика.');continue;}
          measure(key,label,'Судебное принудительное взыскание: $'+collection.toLocaleString('ru-RU')+' (не штраф).',true,articleRef(code,num));
        }
        if(code==='УК'&&num==='11.4'){
          ask(key,'mode',label+': вид наказания', [{id:'custody',label:'Лишение свободы'},{id:'compensation',label:'Принудительное взыскание (только суд)'}],mode,true);
          if(!mode)continue;
          if(mode==='compensation'){
            ask('@global','actor','Кто назначает взыскание?', [{id:'court',label:'Суд'}],actor,true);
            if(!actor)continue;
            if(actor!=='court'){error(label+': взыскание по статье 11.4 назначает только суд.');continue;}
            numberAsk(key,'hiddenFunds',label+': доказанная сумма сокрытых средств',0,null,choice.hiddenFunds,true);
            if(!finite(choice.hiddenFunds))continue;
            if(!Number.isSafeInteger(Number(choice.hiddenFunds))||Number(choice.hiddenFunds)<=0||!Number.isSafeInteger(2*Number(choice.hiddenFunds))){error(label+': некорректная сумма средств.');continue;}
            measure(key,label,'Принудительное взыскание: $'+(2*Number(choice.hiddenFunds)).toLocaleString('ru-RU')+' (не штраф).',true,articleRef(code,num));accept(key);continue;
          }
          if(mode!=='custody'){error(label+': недопустимая мера.');continue;}
          fixedChoice=true;
        }
      }
      if(rmrp){
        const prep=rmrp.prep({item,chosen,key,label,code,choice,fine,sentence,term,prison,administrative,mode,fixedChoice,raw});
        if(prep.skip){if(prep.exempt)out.noChargeKeys.push(key);continue;}
        ({fine,sentence,term,prison,administrative,mode,fixedChoice,payer}=prep);
      }
      if(id==='nova-newera'&&['АК','ДК'].includes(code)){
        let repeatSensitive=ap.condition==='repeat';
        const recurrence=choice.recurrence||(repeatSensitive?'':'first');
        if(repeatSensitive||choice.recurrence||options.showRecurrence===true||options.showRecurrence==='yes')
          ask(key,'recurrence',label+': повтор той же статьи в течение 5 суток со дня предыдущего наказания (АК 7.3, 8.4)', [{id:'first',label:'Нет'},{id:'repeat',label:'Да, повтор в срок'}],recurrence,repeatSensitive);
        if(!recurrence)continue;
        const repeating=recurrence==='repeat';
        if(ap.condition==='refusedWarning'||(/предупрежден/i.test(raw)&&/в случае отказа|неисполнен/i.test(raw))){
          const refusal=choice.refusedWarning||'';
          ask(key,'refusedWarning',label+': отказ устранить нарушение?', [{id:'yes',label:'Да'},{id:'no',label:'Нет'}],refusal,true);
          if(!refusal)continue;
          if(refusal==='no'){
            if(repeating){
              warn(label+': специальное предупреждение при устранении нарушения и правило повтора АК 7.3 требуют ручного решения; срок ареста не установлен.');
              out.unresolved.push(key+':repeatWarningConflict');continue;
            }
            eraMeasure(key,label,'Предупреждение и требование устранить нарушение.');
            out.acceptedKeys ||= []; out.acceptedKeys.push(key);
            info(label+': применяется предупреждение, штраф не начислен.');continue;
          }
        }
        if(ap.condition==='adminSubject'){
          const subject=choice.adminSubject||'';
          ask(key,'adminSubject',label+': субъект правонарушения',ap.subjects||[],subject,true);
          if(!subject)continue;
          const selected=(ap.subjects||[]).find(x=>x.id===subject);
          if(!selected){error(label+': неизвестный субъект правонарушения.');continue;}
          if(repeating&&subject==='organization'){
            warn(label+': повторность организации требует индивидуального решения, арест человека не назначается автоматически.');out.unresolved.push(key+':repeatOrganization');continue;
          }
          fine=readRange(selected.fine);mode='fine';fixedChoice=true;
        }
        if(code==='ДК'&&ap.condition==='roadSubject'){
          const subject=choice.roadSubject||'';
          ask(key,'roadSubject',label+': чьи действия квалифицируются?', [{id:'owner',label:'Передавший управление'},{id:'driver',label:'Управлявший транспортом (ДК 1.3)'}],subject,true);
          if(!subject)continue;
          if(subject==='owner'){fine=range(20000,20000);term=null;sentence=null;prison=false;administrative=false;mode='fine';}
          else if(subject==='driver'){fine=null;term=range(20,20);sentence=null;prison=true;administrative=true;mode='custody';stars=2;}
          else {error(label+': неизвестный субъект нарушения.');continue;}
          fixedChoice=true;
        }
        if(code==='ДК'&&ap.condition==='conditionalFine'){
          const field=ap.conditionField||'conditionConfirmed', condition=choice[field]||choice.conditionConfirmed||'';
          ask(key,field,label+': '+ap.conditionLabel,[{id:'yes',label:'Да'},{id:'no',label:'Нет'}],condition,true);
          if(!condition)continue;
          if(!['yes','no'].includes(condition)){error(label+': неизвестное условие.');continue;}
          if(condition==='no'){info(label+': предусмотренное условие штрафа отсутствует.');out.noChargeKeys.push(key);continue;}
        }
        if(code==='ДК'&&ap.condition==='conditionalCustody'){
          const field=ap.conditionField||'conditionConfirmed';
          const condition=choice[field]||choice.conditionConfirmed||'';
          ask(key,field,label+': '+(ap.conditionLabel||'Установлено дополнительное условие?'),[{id:'yes',label:'Да'},{id:'no',label:'Нет'}],condition,true);
          if(!condition)continue;
          if(!['yes','no'].includes(condition)){error(label+': неверное условие.');continue;}
          fine=readRange(ap.baselineFine)||fine;
          if(condition==='yes'){
            if(ap.conditionalCustody?.discretionary){
              const custody=choice.additionalCustody||'', license=choice.additionalLicense||'';
              ask(key,'additionalCustody',label+': назначено дополнительное ограничение свободы?', [{id:'yes',label:'Да'},{id:'no',label:'Нет'}],custody,true);
              ask(key,'additionalLicense',label+': назначено лишение водительской лицензии?', [{id:'yes',label:'Да'},{id:'no',label:'Нет'}],license,true);
              if(!custody||!license)continue;
              if(!['yes','no'].includes(custody)||!['yes','no'].includes(license)){error(label+': неверная дополнительная мера.');continue;}
              if(license==='yes')pendingEraMeasures.push('Изъять соответствующую водительскую лицензию.');
              term=custody==='yes'?readRange(ap.conditionalCustody?.term):null;
            } else term=readRange(ap.conditionalCustody?.term);
            if(!term&&!ap.conditionalCustody?.discretionary){error(label+': дополнительный срок не подтверждён.');continue;}
            administrative=Boolean(term);prison=Boolean(term);mode=term?(fine?'both':'custody'):'fine';
            if(ap.additional)info(label+': '+ap.additional);
          }else {term=null;sentence=null;prison=false;administrative=false;mode='fine';}
          if(repeating&&!term){warn(label+': повторность не позволяет автоматически применять дополнительный срок при отсутствии специального условия; требуется ручное решение (АК 7.3 и '+label+').');out.unresolved.push(key+':repeatConditionConflict');continue;}
          fixedChoice=true;
        }
        if(code==='ДК'&&ap.condition==='road18Severity'){
          const field=ap.conditionField||'road18Severity', outcome=choice[field]||'';
          ask(key,field,label+': '+ap.conditionLabel,ap.consequenceChoices||[],outcome,true);
          if(!outcome)continue;
          const selected=(ap.consequenceChoices||[]).find(x=>x.id===outcome);
          if(!selected){error(label+': неверное последствие.');continue;}
          term=readRange(selected.term);fine=readRange(selected.fine);sentence=null;
          prison=Boolean(term);administrative=prison;mode=prison?'custody':'fine';fixedChoice=true;
          if(selected.additional)pendingEraMeasures.push(selected.additional);
          if(repeating&&!term){warn(label+': повторность при отсутствии вреда средней тяжести или тяжелее требует ручного решения, срок не установлен (АК 7.3, ДК 18).');out.unresolved.push(key+':repeatConditionConflict');continue;}
        }
        if(ap.condition==='repeat'&&ap.first&&ap.repeated){fine=readRange(repeating?ap.repeated:ap.first);mode='fine';fixedChoice=true;}
        else if(ap.condition==='repeat'&&String(item.num)==='24'){mode=repeating?'custody':'fine';fixedChoice=true;}
        else if(repeating){
          if(administrative&&term){mode='custody';fixedChoice=true;}
          else {warn(label+': повтор той же статьи в течение 5 суток, если не предусмотрен применимый срок, — розыск 2★ и арест, срок требует ручной проверки (АК 7.3).');out.unresolved.push(key+':repeatArrest');out.maxStars=Math.max(out.maxStars,2);continue;}
        }
      }
      const explicitAlternative=/\b(?:or)\b|(?:^|\s)(?:или|либо)(?:\s|$)/i.test(raw);
      const compensationAlternative=out.compensation.some(x=>x.key===key)&&!fine&&explicitAlternative;
      const otherAlternative=explicitAlternative&&fine&&!prison&&/лишени[а-яё]*\s+прав|предупрежден|работ[а-яё]*|конфискац/i.test(raw);
      if (!fixedChoice&&((fine&&prison&&(explicitAlternative||cp.oneMainPunishment))||compensationAlternative||otherAlternative)) {
        const values=[];
        if (prison) values.push({id:'custody',label:administrative?'Административный арест / ограничение свободы':'Лишение свободы'});
        if (fine || replacementFine) values.push({id:'fine',label:'Штраф'});
        if (compensationAlternative) values.push({id:'compensation',label:'Возмещение ущерба (не штраф)'});
        if (otherAlternative) values.push({id:'other',label:'Иная мера (вне числового расчёта)'});
        ask(key,'mode',label+': выберите предусмотренную альтернативу',values,mode,true);
        if (!mode) continue;
        if (!values.some(x=>x.id===mode)) {error(label+': недопустимая мера.');continue;}
      } else if (replacementFine&&!fixedChoice) {
        mode=mode||'custody';
        if(!['custody','fine',...(horizon?['deal']:[])].includes(mode)){error(label+': выбранная мера не предусмотрена.');continue;}
        ask(key,'mode',label+': вид наказания (замена срока штрафом)',[{id:'custody',label:'Лишение свободы'},{id:'fine',label:'Уголовный штраф вместо срока'},...(horizon?[{id:'deal',label:'Судебная сделка со следствием (УК 4.11 ч.2)'}]:[])],mode,false);
      } else if (fine&&prison&&!fixedChoice) {
        // Only clearly stated concurrent sanctions may be added together.
        if (/а также|\sи\s/.test(raw)) {
          if(mode&&mode!=='both'){error(label+': санкция прямо предусматривает обе меры.');continue;}
          mode='both';
        } else {
          warn(label+': соотношение нескольких наказаний не распознано однозначно; проверьте источник.');
          out.unresolved.push(key+':sanction');continue;
        }
      } else {
        const sole=prison?'custody':fine?'fine':'other';
        if(!fixedChoice&&mode&&mode!==sole){error(label+': выбранная мера не соответствует санкции.');continue;}
        mode=mode||sole;
      }
      if(mode==='deal'&&horizon&&replacementFine){
        ask('@global','actor','Кто назначает наказание',[{id:'court',label:'Суд'},{id:'prosecutor',label:'Прокурор'},{id:'officer',label:'Сотрудник'}],actor,true);
        const confirmed=choice.dealConfirmed||'';
        ask(key,'dealConfirmed',label+': судом подтверждена заявленная сделка со следствием?', [{id:'yes',label:'Да'},{id:'no',label:'Нет'}],confirmed,true);
        if(!actor||!confirmed)continue;
        if(actor!=='court'||confirmed!=='yes'){error(label+': исключение УК 4.11 ч.2 действует только по судебной сделке.');continue;}
        fine=range(replacementFine.min/2,replacementFine.min/2);mode='fine';fixedChoice=true;
        info(label+': половина минимального штрафа по УК 4.15 назначена судом в рамках сделки (УК 4.11 ч.2); принудительные работы отдельно по решению суда.');
      }
      if (mode==='fine' && replacementFine && !(horizon&&choice.mode==='deal')) {
        ask('@global','actor','Кто назначает уголовный штраф',[{id:'court',label:'Суд'},{id:'prosecutor',label:'Уполномоченный прокурор'},{id:'officer',label:'Иной сотрудник'}],actor,true);
        if (!actor) continue;
        const allowed=criminal.fineActorsByStars&&criminal.fineActorsByStars[stars]||['court','prosecutor'];
        if (!allowed.includes(actor)) {error(label+': выбранное лицо не вправе назначить уголовный штраф по этой категории.');continue;}
        fine=replacementFine;
      }
      if (mode==='other'||mode==='compensation') {
        if (mode==='compensation'||otherAlternative) {info(label+': выбрана качественная мера; денежный штраф и срок не начислены.');out.acceptedKeys.push(key);}
        else warn(label+': достоверная числовая санкция не распознана, проверьте текст статьи.');
        if (!(mode==='compensation'||otherAlternative)) out.unresolved.push(key+':sanction');
        else if(rmrp){
          rmrp.qualitative({item,chosen,key,label,code,mode,raw,choice});
          (out.acceptedKeys ||= []).push(key);
        }
        continue;
      }
      if (!['custody','fine','both'].includes(mode)) {error(label+': неизвестный вид наказания.'); continue;}
      if (id!=='nova-newera' && (mode==='fine'||mode==='both') && ((id==='nova-mirage'&&code==='УК') || (ap.actors&&ap.actors.length) || /суд\s*\/\s*прокуратур|прокуратур\s*\/\s*суд|назначается прокуратурой или судом/i.test(rawAll+' '+String(chosen.tag||'')) || (!horizon&&/взимается сотрудниками прокуратуры/i.test(rawAll)))) {
        ask('@global','actor','Кто назначает штраф',(mirage&&ap.actors?ap.actors:['court','prosecutor','officer']).map(id=>({id,label:{court:'Суд',prosecutor:'Уполномоченный прокурор',officer:'Сотрудник'}[id]})),actor,true);
        if(!actor)continue;
        if(!(ap.actors||['court','prosecutor']).includes(actor)){error(label+': выбранное лицо не уполномочено назначить этот штраф.');continue;}
      }
      if(mode==='both'&&cp.oneMainPunishment){error(label+': основное наказание только одно.');continue;}
      if (mode==='fine') {sentence=null;term=null;if(!fine){error(label+': штраф не подтверждён санкцией.');continue;}}
      if (mode==='custody') {fine=null;if(!sentence&&!term){warn(label+': срок не удалось однозначно распознать.');out.unresolved.push(key+':sanction');continue;}}
      if (fine&&finite(cp.fineMin)&&fine.min==null&&fine.max!=null&&cp.fineMin<=fine.max) fine=range(cp.fineMin,fine.max,fine.qualifier);
      if(fine&&fine.min!=null&&fine.max!=null&&fine.min>fine.max){error(label+': противоречивые пределы санкции, требуется проверка.');continue;}
      // Horizon's quantity-dependent AK 8.1 is a specific statutory exception.
      if (fine&&finite(cp.fineMax)&&!ap.quantity&&!(code==='АК'&&String(item.num)==='8.1')) fine=clampRange(fine,cp.fineMax);
      const stage=choice.stage||'completed';
      if (code==='УК'&&['nova-mirage','nova-newera'].includes(id)) {
        if(id!=='nova-newera'||stage==='preparation'||options.showStage===true||options.showStage==='yes') ask(key,'stage',label+': стадия преступления',[{id:'completed',label:'Оконченное'},{id:'attempt',label:'Покушение'},{id:'preparation',label:'Приготовление'}],stage,false);
        if (stage!=='completed') {
          if (policy&&typeof policy.inchoateRange==='function') {
            const adjust=(r,unit)=>r&&policy.inchoateRange(id,r,stage,unit);
            const previousSentence=sentence,previousFine=fine;
            if (sentence) sentence=adjust(sentence,'months');
            if (fine) fine=adjust(fine,'money');
            if ((previousSentence&&!sentence)||(previousFine&&!fine)||(mirage&&sentence&&sentence.max===0)) {error(label+': для этой стадии нет однозначной формулы.');continue;}
            // Explicit OOC ranges do not necessarily scale with statutory IC
            // years. Do not manufacture converted minutes on stage changes.
            if (id==='nova-mirage'&&previousSentence&&term) {term=null;warn(label+': минуты после изменения стадии не подтверждены.');}
          } else {error(label+': правило стадии отсутствует.');continue;}
        }
      } else if (horizon&&code==='УК'&&stage!=='completed') {info(label+': УК 1.5 — применяется та же статья без автоматической скидки.');} else if (stage!=='completed') {warn(label+': для выбранной стадии требуется отдельное правовое решение.');out.unresolved.push(key+':stage');continue;}
      if(mirage&&code==='УК'&&String(item.num)==='16.15'&&sentence&&choice.voluntarySurrender==='yes') {
        const halve=n=>Math.max(12,Math.ceil(n/24)*12);
        sentence=range(halve(sentence.min),halve(sentence.max));
        info(label+': добровольная явка — половина срока с округлением вверх, минимум год (примечание 3).');
      }
      if(mirage&&code==='УК'&&String(item.num)==='16.15') {
        ask(key,'voluntarySurrender',label+': добровольная явка с повинной?', [{id:'no',label:'Нет'},{id:'yes',label:'Да'}],choice.voluntarySurrender||'no',false);
        if(choice.voluntarySurrender&&!['yes','no'].includes(choice.voluntarySurrender)){error(label+': неверное условие явки.');continue;}
      }
      if(mirage&&['УК','АК'].includes(code))numberAsk(key,'elapsedDays',label+': реальные дни с совершения/окончания нарушения (если проверяется давность)',0,null,choice.elapsedDays,false);
      if(mirage&&['УК','АК'].includes(code)&&choice.elapsedDays!==undefined&&choice.elapsedDays!==null&&choice.elapsedDays!==''){
        const elapsed=Number(choice.elapsedDays), limit=code==='АК'?3:stars<=2?5:stars===3?8:stars===4?14:21;
        if(!finite(choice.elapsedDays)||elapsed<0){error(label+': некорректный срок давности.');continue;}
        if(elapsed>=limit){
          const field=code==='УК'?'limitationSuspended':'limitationExtended';
          ask(key,field,label+': '+(code==='УК'?'Срок приостановлен федеральным розыском по решению суда/ордеру ОГП?':'Генеральный прокурор продлил срок до истечения?'),[{id:'no',label:'Нет'},{id:'yes',label:'Да'}],choice[field],true);
          if(!choice[field])continue;
          if(choice[field]==='no'){measure(key,label,'Срок давности истёк ('+limit+' реальных дней); наказание не начислено.',true,articleRef(code,code==='УК'?'5.7':'4.2'));out.noChargeKeys.push(key);continue;}
          if(choice[field]!=='yes'){error(label+': неверное условие давности.');continue;}
          warn(label+': давность приостановлена/продлена; проверьте фактическую дату окончания.');out.unresolved.push(key+':limitationReview');continue;
        }
      }
      if(mirage&&code==='УК'&&sentence){
        if(choice.exceptionalMitigation==='yes'){
          ask('@global','actor','Кто назначает наказание?', [{id:'court',label:'Суд'},{id:'prosecutor',label:'Уполномоченный прокурор'},{id:'officer',label:'Следователь'}],actor,true);
          if(!actor)continue;
          if(actor==='officer'){
            ask(key,'prosecutorAbsent',label+': уполномоченный прокурор отсутствует?', [{id:'yes',label:'Да'},{id:'no',label:'Нет'}],choice.prosecutorAbsent,true);
            ask(key,'activeCooperation',label+': доказано активное содействие раскрытию?', [{id:'yes',label:'Да'},{id:'no',label:'Нет'}],choice.activeCooperation,true);
            if(!choice.prosecutorAbsent||!choice.activeCooperation)continue;
            if(choice.prosecutorAbsent!=='yes'||choice.activeCooperation!=='yes'){error(label+': условия УК 5.5 ч.3 не выполнены.');continue;}
            const lower=Math.max(12,Math.ceil(sentence.min/24)*12), upper=sentence.min-12;
            if(lower>upper){error(label+': снижение ниже минимума невозможно при обязательном минимуме одного года.');continue;}
            sentence=range(lower,upper);
          }else if(['court','prosecutor'].includes(actor)){
            ask(key,'reasonedMitigation',label+': исключительные обстоятельства мотивированно установлены?', [{id:'yes',label:'Да'},{id:'no',label:'Нет'}],choice.reasonedMitigation,true);
            if(!choice.reasonedMitigation)continue;
            if(choice.reasonedMitigation!=='yes'){error(label+': исключительное смягчение не обосновано.');continue;}
            if(sentence.min<=12){error(label+': снижение ниже минимума невозможно при обязательном минимуме одного года.');continue;}
            sentence=range(12,sentence.min-12);
          }
        }
        if(choice.exceptionalMitigation&&!['yes','no'].includes(choice.exceptionalMitigation)){error(label+': неверное значение смягчения.');continue;}
        ask(key,'exceptionalMitigation',label+': исключительное смягчение УК 5.5',[{id:'no',label:'Нет'},{id:'yes',label:'Установлено основание'}],choice.exceptionalMitigation||'no',false);
      }
      if(mirage&&code==='УК'&&sentence&&(choice.exceptionalMitigation==='yes'||choice.voluntarySurrender==='yes'))numberAsk(key,'sentenceYears',label+': назначенный итоговый срок, полные годы',sentence.min/12,sentence.max/12,choice.sentenceYears,false);
      if(mirage&&code==='УК'&&sentence&&choice.sentenceYears!=null&&choice.sentenceYears!==''){
        const y=Number(choice.sentenceYears);if(!Number.isInteger(y)||y<1||y*12<sentence.min||y*12>sentence.max){error(label+': назначенный срок должен быть в полных годах в пределах санкции.');continue;}sentence=range(y*12,y*12);
      }
      if (id==='rmrp'&&code==='АК'&&fine&&/глава\s+(?:IX|9)(?=\W|$)/i.test(String(chosen.chapter||item.chapter||''))) {
        const double=choice.specialDoubling||'no';
        ask(key,'specialDoubling',label+': госслужащий, глава IX КоАП 4.7',[{id:'no',label:'Нет'},{id:'yes',label:'Да, госслужащий'}],double,false);
        if(double==='yes') fine=scale(fine,2);
      } else if (choice.specialDoubling==='yes') {error(label+': удвоение применяется только к штрафу госслужащего по главе IX КоАП RMRP.');continue;}
      if (id==='rmrp'&&code==='АК') {
        const ag=choice.adminAggravating||options.adminAggravating||'no';
        ask(key,'adminAggravating',label+': отягчающие обстоятельства (КоАП 4.6.2)',[{id:'no',label:'Нет'},{id:'yes',label:'Установлены'}],ag,false);
        if(ag==='yes') {
          if(fine&&fine.max!=null) fine=range(fine.max,fine.max);
          if(term&&term.max!=null) term=range(term.max,term.max);
        }
      }
      if(mirage&&fine&&code==='АК'&&choice.exceptionalMitigation==='yes'){
        ask('@global','actor','Кто назначает исключительное смягчение?', [{id:'court',label:'Суд'}],actor,true);
        ask(key,'reasonedMitigation',label+': суд мотивировал исключительные обстоятельства?', [{id:'yes',label:'Да'},{id:'no',label:'Нет'}],choice.reasonedMitigation,true);
        if(!actor||!choice.reasonedMitigation)continue;
        if(actor!=='court'||choice.reasonedMitigation!=='yes'){error(label+': отступление от минимума АК допускается только мотивированным решением суда.');continue;}
        numberAsk(key,'amount',label+': назначенная судом сумма ниже минимума',1,fine.min-1,choice.amount,true);
        if(!finite(choice.amount))continue;
        if(!Number.isSafeInteger(Number(choice.amount))||Number(choice.amount)<=0||Number(choice.amount)>=fine.min){error(label+': сумма должна быть положительной и ниже обычного минимума.');continue;}
        fine=range(Number(choice.amount),Number(choice.amount));
      }
      if(mirage&&fine&&code==='АК'&&actor==='court')ask(key,'exceptionalMitigation',label+': исключительное смягчение судом (АК 3.6 ч.4)',[{id:'no',label:'Нет'},{id:'yes',label:'Да'}],choice.exceptionalMitigation||'no',false);
      if(rmrp) ({fine,term}=rmrp.adjustAdmin({item,chosen,key,label,code,choice,fine,term,scale,range,finite}));
      else if(choice.specialDoubling==='yes') {error(label+': удвоение применяется только к штрафу госслужащего по главе IX КоАП RMRP.');continue;}
      // Optional explicit amount must remain in the statutory bounds, never
      // use percentage multipliers. A missing minimum is not zero.
      if(fine&&choice.amount!=null&&choice.amount!==''&&!finite(choice.amount)){error(label+': сумма должна быть числом.');continue;}
      if (fine&&finite(choice.amount)) {
        const n=Number(choice.amount);
        if(!Number.isInteger(n)||n<=0||(fine.min!=null&&n<fine.min)||(fine.max!=null&&n>fine.max)) {error(label+': сумма выходит за пределы санкции.');continue;}
        fine=range(n,n);
      }
      if(fine&&(fine.min!==fine.max)) numberAsk(key,'amount',label+': назначенная сумма (необязательно)',fine.min,fine.max,choice.amount,false);
      let s=stars;
      if(id==='nova-newera'&&code==='УК'&&sentence&&sentence.max!=null&&p.stars&&p.stars.mode==='deriveWanted') {
        const orig=readRange(chosen.sentence);
        const years=(orig&&orig.max!=null?orig.max:sentence.max)/12;
        s=years<=2?2:years<=3?3:years<=4?4:5;
      }
      // A fine or non-custodial alternate does not create imprisonment stars.
      if(id==='nova-sa'&&mode==='fine') s=0;
      if(id==='rmrp'&&mode==='fine') s=0;
      const tag=String(chosen.tag||item.tag||'');
      const metadata=tag||String(chosen.content||chosen.source||'').split('\n').slice(0,4).filter(l=>/\[?\s*(?:Федеральн|Региональн|Военн|Финансов)/i.test(l)&&/\[|\]/.test(l)).join(' ');
      const fed=/ФЕДЕРАЛЬН/i.test(metadata),reg=/РЕГИОНАЛЬН/i.test(metadata);
      const jurisdiction=fed&&!reg?'federal':reg&&!fed?'regional':'';
      if(jurisdiction&&choice.jurisdiction&&choice.jurisdiction!==jurisdiction){error(label+': выбранная юрисдикция противоречит отметке статьи.');continue;}
      if(horizon){
        if(code==='ДК'){
          authority(key,label,'Привлечение: LSPD, SAHP и суд.','ДК 7');
          if(['17','17.1'].includes(hNum))measure(key,label,'Изъятие лицензии на вождение.',true,'ДК '+hNum);
        }
        if(code==='АК'){
          const chapter8=hNum.startsWith('8.');
          authority(key,label,chapter8?'LSPD/SAHP в пределах территориальной компетенции, прокуратура и суд (не FIB по специальной норме главы 8).':'LSPD/SAHP в своей юрисдикции, FIB по штату, прокуратура и суд; USMS по решению суда, USSS в пределах компетенции с привлечением уполномоченных органов.','АК '+(chapter8?'гл. 8':'2.3'));
          if(['9.1','9.2'].includes(hNum))authority(key,label,'Штраф взимается сотрудниками прокуратуры; взыскание не тождественно назначению.','АК '+hNum);
          if(hNum==='6.2')measure(key,label,'Обязательная конфискация веществ.',true,'АК 6.2');
          if(hNum==='6.11')measure(key,label,'Изъятие поддельных документов.',true,'АК 6.11');
          if(hNum==='8.1')info(label+': при совместной охоте/рыбалке в одном авто суточные нормы суммируются; ресурсы при незаконном обыске багажника не изымаются.');
          if(hNum==='8.2')measure(key,label,'При наличии охотничьих ресурсов и лицензии на оружие — полное изъятие ресурсов, аннулирование и изъятие лицензии на оружие.',false,'Закон об охоте, ст. 18');
        }
      }
      if(id==='nova-newera'){
        for(const text of pendingEraMeasures)eraMeasure(key,label,text);
        const n=String(item.num||'');
        if(code==='ДК'){
          if(n==='1.1')eraMeasure(key,label,'Эвакуация транспортного средства при отсутствии водителя.',false);
          if(['7','7.1','12'].includes(n))eraMeasure(key,label,'Лишение/изъятие водительских прав (соответствующей категории).');
          if(n==='3')eraMeasure(key,label,'Принудительное освидетельствование по действующей игровой процедуре.');
          if(['28','30'].includes(n))eraMeasure(key,label,'Изъятие водительской лицензии, если вождение целенаправленное, продолжительное и не предпринимались попытки исправить нарушение.',false);
        }
        if(code==='АК'&&n==='18')eraMeasure(key,label,'Конфискация предмета административного правонарушения.');
        if(code==='АК'&&n==='46')eraMeasure(key,label,'Без права на выход под залог.');
        if(code==='УК'&&n==='9.4'&&String(chosen.label||'').includes('2'))eraMeasure(key,label,'Кандидат при доказанной причастности подлежит снятию с выборов.',false);
      }
      if(rmrp)rmrp.reviewAuthority({item,chosen,key,label,code,mode,fine,sentence,term,choice});
      acc.push({key,label,code,num:String(item.num||''),episodeId:episodeKey(item),tag:metadata,chapter:String(chosen.chapter||''),mode,term,sentence,fine,stars:s,administrative,jurisdiction,choiceJurisdiction:choice.jurisdiction||'',...(rmrp?{payer}:{})});
    }
    out.items=acc;
    const uk=acc.filter(x=>x.code==='УК');
    let aggregation=(options.aggregation|| (criminal.aggregation==='absorb'?'absorb':'full'));
    if (uk.length>1&&id==='nova-mirage') {
      ask('@global','aggregation','Совокупность преступлений (УК Mirage 5.2)',[{id:'absorb',label:'Поглощение (по умолчанию)'},{id:'full',label:'Полное сложение (исключение)'},{id:'partial',label:'Частичное сложение (исключение)'}],aggregation,false);
      if (aggregation!=='absorb') {
        ask('@global','actor','Кто назначает наказание',[{id:'court',label:'Суд'},{id:'prosecutor',label:'Уполномоченный прокурор'},{id:'officer',label:'Иной уполномоченный сотрудник'}],actor,true);
        if(actor==='officer') ask('@global','newDuringDetention','В ходе задержания впервые выявлен новый самостоятельный эпизод?',[{id:'yes',label:'Да'},{id:'no',label:'Нет'}],options.newDuringDetention,true);
        ask('@global','reasonConfirmed','Установлено законное мотивированное основание сложения?',[{id:'yes',label:'Да'},{id:'no',label:'Нет'}],options.reasonConfirmed,true);
        const validActor=actor==='court'||actor==='prosecutor'||(actor==='officer'&&aggregation==='full'&&options.newDuringDetention==='yes');
        const jurisdictions=uniq(uk.map(x=>{
          if(x.jurisdiction)return x.jurisdiction;
          ask(x.key,'jurisdiction',x.label+': установите фактическую юрисдикцию',[{id:'regional',label:'Региональная'},{id:'federal',label:'Федеральная'}],x.choiceJurisdiction,true);
          return ['regional','federal'].includes(x.choiceJurisdiction)?x.choiceJurisdiction:'';
        }).filter(Boolean));
        const allJurisdictions=uk.every(x=>x.jurisdiction||['regional','federal'].includes(x.choiceJurisdiction));
        if (!validActor||options.sameJurisdiction==='no'||options.reasonConfirmed!=='yes'||jurisdictions.length>1||!allJurisdictions) {
          warn('Сложение не подтверждено условиями УК Mirage 5.2; предварительно показано поглощение.');
          if(actor&&options.reasonConfirmed&&allJurisdictions&&!(actor==='officer'&&!options.newDuringDetention)) error('Недопустимые условия сложения наказаний Mirage.');
          aggregation='absorb';
        }
        if(actor==='officer'&&uk.some(x=>x.fine)){error('Иной сотрудник Mirage вправе сложить только сроки, не штрафы.');aggregation='absorb';}
        if(uk.some(x=>x.mode==='custody')&&uk.some(x=>x.mode==='fine')) {
          error('Сложение Mirage допускается для однородных наказаний; смешанные виды не складываются.');
          aggregation='absorb';
        }
      }
    } else if (uk.length>1&&id==='nova-sa') {
      ask('@global','aggregation','Совокупность преступлений (УК 4.10)',[{id:'full',label:'Полное сложение'},{id:'partial',label:'Частичное сложение (диапазон)'}],aggregation,false);
      if(!['full','partial'].includes(aggregation)) {error('Неподтверждённый метод сложения Horizon.');aggregation='full';}
    } else if(aggregation!=='full'&&criminal.aggregation!=='absorb') {
      error('Выбранный способ сложения не подтверждён для сервера.');aggregation='full';
    }
    if(mirage&&aggregation==='full'&&actor==='officer'){let seen173=false;for(let i=0;i<uk.length;i++){if(uk[i].num==='17.3'){if(seen173){uk.splice(i--,1);}seen173=true;}}}
    const prisonUK=uk.filter(x=>x.mode!=='fine'&&(x.term||x.sentence));
    let activeUK=uk;
    if(id==='nova-mirage'&&aggregation==='absorb'&&prisonUK.length) {
      activeUK=prisonUK;
      if(uk.some(x=>x.fine)) info('УК Mirage 5.2: лишение свободы поглощает штраф по менее строгой мере.');
    }
    const ukMethod=aggregation==='absorb'?'absorb':aggregation==='partial'?'partial':'sum';
    const criminalCap=finite(criminal.termCapMonths)&&(uk.length>1||id==='rmrp')&&aggregation!=='absorb'?Number(criminal.termCapMonths):null;
    const bcs={};
    const makeBC=()=>({fMin:0,fMax:0,hasFine:false,tMin:0,tMax:0,hasTerm:false,sMin:0,sMax:0,hasSentence:false,maxStars:0});
    function setBC(code,terms,sents,fines,stars) {
      const b=makeBC();if(terms){b.hasTerm=true;b.tMin=terms.min;b.tMax=terms.max;}if(sents){b.hasSentence=true;b.sMin=sents.min;b.sMax=sents.max;}if(fines){b.hasFine=true;b.fMin=fines.min;b.fMax=fines.max;}b.maxStars=Math.max(0,...stars);bcs[code]=b;
    }
    let ukTerm=combine(activeUK.map(x=>x.term),ukMethod);
    let ukSentence=combine(activeUK.map(x=>x.sentence),ukMethod,criminalCap);
    let ukFine=combine(activeUK.map(x=>x.fine),ukMethod);
    if(id==='rmrp'&&activeUK.filter(x=>x.fine).length>1){ukFine=null;warn('УК RMRP: сложение разных уголовных штрафов не подтверждено; требуется индивидуальное решение.');out.unresolved.push('@global:criminalFines');}
    if(id==='nova-mirage'&&criminalCap&&ukSentence&&combine(activeUK.map(x=>x.sentence),ukMethod)?.max>criminalCap&&ukTerm){ukTerm=null;warn('Минуты при ограничении IC-срока Mirage не подтверждены.');}
    const admin=acc.filter(x=>x.code==='АК');
    const adminArrests=admin.filter(x=>x.mode!=='fine'&&(x.term||x.sentence));
    let adminTerm=combine(adminArrests.map(x=>x.term),'sum');
    if(id==='rmrp'&&adminArrests.length>1&&!prisonUK.length){adminTerm=null;warn('Сложение разных административных арестов RMRP не подтверждено; требуется ручная проверка.');out.unresolved.push('@global:adminArrest');}
    if (id==='rmrp'&&prisonUK.length&&adminArrests.length) {
      const add=Number((p.codes&&p.codes['АК']&&p.codes['АК'].adminArrestToCriminalMonths)||12);
      ukSentence=combine([ukSentence,range(add,add)],'sum',criminalCap||180);
      ukTerm=null;adminTerm=null;
      info('УК РФ 30.4: административный арест заменён одним годом лишения свободы (не повторно за каждый пункт).');
    }
    if(id==='nova-sa'&&ukTerm) {
      const caps=criminal.custodyCaps;
      if(caps&&prisonUK.length) {
        let venue=options.venue||'';
        const fed=prisonUK.some(x=>x.jurisdiction==='federal');
        const reg=prisonUK.filter(x=>x.jurisdiction==='regional').length;
        const derived=fed||reg>=caps.regionalCountFederal?'federal':reg===prisonUK.length?'regional':'';
        if (derived) {
          if(venue&&venue!==derived) warn('Место исполнения определено по УК 4.5–4.8; ручное противоречащее значение не применено.');
          venue=derived;
        } else {
          ask('@global','venue','Место исполнения наказания (неоднозначная отметка юрисдикции)',[{id:'regional',label:'КПЗ (региональное)'},{id:'federal',label:'Федеральная тюрьма'}],venue,ukTerm.max==null||ukTerm.max>caps.regional);
        }
        if(['regional','federal'].includes(venue)) {
          const cap=caps[venue], raw=ukTerm;
          ukTerm=clampRange(ukTerm,cap);
          out.execution={venue,cap,rawMin:raw.min,rawMax:raw.max,min:ukTerm.min,max:ukTerm.max};
          if(raw.max==null||raw.max>cap) info('Срок исполнения ограничен '+cap+' мин; исходный срок приговора сохранён отдельно.');
        } else if(ukTerm.max!=null&&ukTerm.max<=caps.regional){out.execution={venue:null,cap:null,rawMin:ukTerm.min,rawMax:ukTerm.max,min:ukTerm.min,max:ukTerm.max};} else {warn('Место исполнения не установлено; реальный срок требует проверки лимита.');}
      }
    }
    out.statutorySentence=ukSentence;
    if(uk.length) setBC('УК',ukTerm,ukSentence,ukFine,activeUK.map(x=>x.stars));
    if(admin.length) setBC('АК',adminTerm,combine(admin.map(x=>x.administrative?null:x.sentence),'sum'),rmrp?rmrp.adminFine(admin,acc,combine):combine(admin.map(x=>x.fine),'sum'),admin.map(x=>x.stars));
    const road=acc.filter(x=>x.code==='ДК'), roadCP=codePolicy(policy,p,id,'ДК');
    if(mirage&&road.length){
      if(new Set(road.map(x=>String(x.num).split('.')[0])).size>=3)measure('@global','ДК 1.20','При трёх и более различных статьях возможно изъятие водительской лицензии.',false,articleRef('ДК','1.20'));
      info('ДК 1.21: назначают SAHP, уполномоченный LSPD или суд; территориальную компетенцию проверяйте по АК 2.3 и закону о взаимодействии структур. ДК 1.3 запрещает повторный штраф за тот же инцидент в течение 120 минут.');
    }
    if(road.length) {
      if(horizon&&uniq(road.map(x=>x.num)).length>=3)measure('@global','ДК 10','При нарушении трёх и более статей ДК уполномоченный сотрудник вправе изъять лицензию на вождение; это не обязательная мера.',false,'ДК 10');
      const before=combine(road.map(x=>x.fine),'sum');
      const cap=roadCP.fineCap;
      const after=clampRange(before,cap);
      if(before&&finite(cap)&&before.max!=null&&before.max>cap) info('ДК: совокупный штраф ограничен '+Number(cap).toLocaleString('ru-RU')+' по Кодексу.');
      setBC('ДК',combine(road.map(x=>x.term),'sum'),combine(road.map(x=>x.sentence),'sum'),after,road.map(x=>x.stars));
    }
    out.byCode=bcs;
    const values=Object.values(bcs);
    let allTerm=combine(values.filter(b=>b.hasTerm).map(b=>range(b.tMin,b.tMax)),'sum');
    const resolvedTerm=allTerm; // confirmed real-minute components after legal aggregation
    const unknownUK=prisonUK.some(x=>x.sentence&&!x.term);
    if(unknownUK&&allTerm) {warn('Для части сроков УК нет подтверждённого перевода в реальные минуты; суммарные минуты не рассчитаны.');allTerm=null;}
    const allSentence=combine(values.filter(b=>b.hasSentence).map(b=>range(b.sMin,b.sMax)),'sum');
    const allFine=combine(values.filter(b=>b.hasFine).map(b=>range(b.fMin,b.fMax)),'sum');
    if(allTerm){out.hasTerm=true;out.termMin=allTerm.min;out.termMax=allTerm.max;}
    if(allSentence){out.hasSentence=true;out.sentMin=allSentence.min;out.sentMax=allSentence.max;}
    if(allFine){out.hasFine=true;out.fineMin=allFine.min;out.fineMax=allFine.max;}
    out.maxStars=Math.max(out.maxStars,0,...values.map(b=>b.maxStars));
    if(id==='nova-sa'){
      const stars=Math.max(0,...prisonUK.map(x=>x.stars));
      out.maxStars=stars;out.banYears=[0,5,10,15,20,27][stars]||0;out.banDays=out.banYears;
      if(out.execution){
        out.wantedMin=wantedStarsFromMinutes(out.execution.min);
        out.wantedMax=wantedStarsFromMinutes(out.execution.max);
        out.wantedSource='calculated';
      }else if(!prisonUK.length&&!out.errors.length&&!out.unresolved.length){
        out.wantedMin=0;out.wantedMax=0;
        out.wantedSource='fine-only';
      }
      const adminFine=combine(['АК','ДК'].filter(code=>bcs[code]?.hasFine).map(code=>range(bcs[code].fMin,bcs[code].fMax)),'sum');
      if(adminFine){
        const debt=options.existingFineDebt;
        numberAsk('@global','existingFineDebt','Существующие неоплаченные административные штрафы (необязательно)',0,null,debt,false);
        if(debt!=null&&debt!==''&&(!finite(debt)||!Number.isSafeInteger(Number(debt))||Number(debt)<0))error('Некорректная сумма непогашенной задолженности.');
        const old=finite(debt)&&Number(debt)>=0?Number(debt):0;
        if(adminFine.max==null||old+adminFine.max>=75000)warn('Конституция / АК 4.1, 5.1: $75 000 — лимит неоплаченных административных штрафов (включая ДК и ЭК), не автоматический арест и не общий предел суммирования. Проверьте долг, намеренный отказ от оплаты и признаки УК 17.7.');
      }
    }
    // Mirage and New Era execute custody by the confirmed game mechanic:
    // the actual wanted priority is at most five stars, ten minutes per star.
    // This is distinct from the statutory IC sentence and explicit OOC terms.
    if(id==='nova-mirage'||id==='nova-newera'){
      const hasCustody=acc.some(item=>item.mode!=='fine'&&(item.term||item.sentence));
      if(!out.errors.length&&!out.unresolved.length){
        // Category is a verified priority for criminal imprisonment when an
        // explicit real-time term is absent (or cannot be safely aggregated).
        // Fine-selected categories never contribute to actual confinement.
        const categoryItems=prisonUK.filter(item=>!item.term||!ukTerm);
        const validCategory=item=>Number.isInteger(item.stars)&&item.stars>=1&&item.stars<=5;
        const category=Math.max(0,...categoryItems.filter(validCategory).map(item=>item.stars));
        const missingCategory=categoryItems.some(item=>!validCategory(item));
        const realMin=resolvedTerm?wantedStarsFromMinutes(resolvedTerm.min):null;
        const realMax=resolvedTerm?wantedStarsFromMinutes(resolvedTerm.max):null;
        if(mirage&&uk.length&&uk.every(x=>x.num==='16.15')) {
          numberAsk('@global','priorWanted','УК 16.15: ранее установленный уровень розыска (★)',1,5,options.priorWanted,true);
          if(finite(options.priorWanted)){
            const prior=Number(options.priorWanted);
            if(!Number.isInteger(prior)||prior<1||prior>5)error('Предыдущий уровень розыска должен быть целым от 1 до 5.');
            else {out.wantedMin=out.wantedMax=prior;out.wantedSource='previous';info('УК 16.15 примечание 2: сохранён ранее установленный розыск, категория нового преступления не изменена.');}
          }
        }else if(category>0||resolvedTerm){
          out.wantedMin=category>0?Math.max(category,realMin??0):realMin;
          out.wantedMax=resolvedTerm&&realMax==null?null:category>0?Math.max(category,realMax??0):realMax;
          if(missingCategory&&out.wantedMax!==5){
            out.wantedMax=null;
            warn('Для части выбранных сроков не подтверждены ни игровая категория, ни реальные минуты; известна только нижняя граница розыска.');
          }
          out.wantedSource=category>0?'category':'calculated';
          if(category>0)info('Игровой розыск определён по подтверждённым категориям преступлений и известным реальным срокам; это не перевод IC-лет в минуты.');
        }else if(hasCustody){
          const raw=options.wantedMinutes;
          out.alternatives.push({key:'@global',field:'wantedMinutes',kind:'number',label:'Фактический срок в минутах только для розыска',choices:[],min:0,max:1440,step:1,value:raw,required:false});
          const supplied=raw!=null&&!(typeof raw==='string'&&raw.trim()==='');
          if(supplied){
            const valid=(typeof raw==='number'||(typeof raw==='string'&&/^\d+$/.test(raw.trim())))&&Number.isInteger(Number(raw))&&Number(raw)>=0&&Number(raw)<=1440;
            if(valid){
              out.wantedMin=out.wantedMax=wantedStarsFromMinutes(Number(raw));
              out.wantedSource='manual';
              info('Звёзды розыска рассчитаны по указанным вручную реальным минутам, срок по закону не изменён.');
            }else warn('Для расчёта розыска укажите целое число фактических минут от 0 до 1440.');
          }
        }else{
          out.wantedMin=0;out.wantedMax=0;out.wantedSource='fine-only';
        }
        if(out.wantedMin!=null)out.wantedExecutionMin=out.wantedMin*10;
        if(out.wantedMax!=null)out.wantedExecutionMax=out.wantedMax*10;
      }
    }
    if(mirage&&prisonUK.length&&ukSentence){
      const heavy=prisonUK.some(x=>x.stars>=4);
      if(heavy||ukSentence.min>60)measure('@global','УК 5.8','При вступившем в силу решении о реальном лишении свободы возникает судимость.',true,articleRef('УК','5.8'));
      else if(ukSentence.max<=60)measure('@global','УК 5.10','Залог возможен при отсутствии судимости; $25 000 за назначенный год ('+(ukSentence.min/12*25000).toLocaleString('ru-RU')+'–'+(ukSentence.max/12*25000).toLocaleString('ru-RU')+' $), не штраф.',false,articleRef('УК','5.10'));
      else measure('@global','УК 5.8','Судимость при итоговом сроке более 5 лет; залог возможен, только если судимость не возникает.',false,articleRef('УК','5.8'));
      info('УК 5.6–5.9: освобождение судом, давность и добровольная сдача требуют установленных обстоятельств; сроки давности 5/8/14/21 реальный день по категориям. ПК 65 ч.6 допускает 5★ по ордеру/судебному решению независимо от обычного расчёта.');
    }
    if(id==='nova-newera'&&uk.length){const severity=Math.max(0,...uk.map(x=>x.stars));out.banYears=p.stars?.banYears?.[severity]??0;out.banLifetime=severity===p.stars?.banLifetimeStars;if(out.banLifetime)info('По категории УК 1.5 запрет на госслужбу пожизненный.');}
    if(id==='nova-newera'&&prisonUK.length>1) warn('УК New Era 1.3 устанавливает ответственность за каждый эпизод; показана арифметическая сумма, отдельный нормативный потолок IC-срока не подтверждён; игровое заключение рассчитано отдельно по звёздам.');
    if(id==='nova-mirage'&&uk.length&&unknownUK) info('IC срок указан в годах; нормативный перевод в минуты отсутствует, игровое заключение рассчитано отдельно по звёздам.');
    if(selected.size&&['nova-mirage','nova-newera'].includes(id)&&!out.alternatives.some(x=>x.key==='@global'&&x.field==='actor'))
      ask('@global','actor','Кто назначает наказание (если известно)',[{id:'court',label:'Суд'},{id:'prosecutor',label:'Уполномоченный прокурор'},{id:'officer',label:'Сотрудник'}],actor,false);
    if(selected.size&&id==='nova-newera'){
      ask('@global','subjectStatus','Особый статус лица',[{id:'civilian',label:'Обычный гражданин'},{id:'government',label:'Госслужащий'},{id:'immune',label:'Неприкосновенный'},{id:'immune-suspended',label:'Неприкосновенность приостановлена'}],options.subjectStatus||'',false);
      ask('@global','showRecurrence','Учитывать фактическую повторность?', [{id:'no',label:'Базовый состав'},{id:'yes',label:'Показать уточнения по повторности'}],options.showRecurrence||'no',false);
      ask('@global','showStage','Уточнить стадию преступления?', [{id:'no',label:'Базовый состав'},{id:'yes',label:'Показать стадию'}],options.showStage||'no',false);
    }
    if(rmrp)rmrp.finish();
    // Policy notes are informational, not guessed computational rules.
    if(Array.isArray(p.warnings)) for(const w of p.warnings) if(typeof w==='string') warn(w);
    out.warnings=uniq(out.warnings);out.errors=uniq(out.errors);out.info=uniq(out.info);out.unresolved=uniq(out.unresolved);
    const altKeys=new Set();out.alternatives=out.alternatives.filter(a=>{let k=a.key+':'+a.field;if(altKeys.has(k))return false;altKeys.add(k);return true;});
    out.acceptedKeys=uniq([...out.acceptedKeys,...acc.map(x=>x.key)]);
    const accepted=new Set(out.acceptedKeys);
    out.excludedItems=[...selected.values()].filter(x=>!accepted.has(x.key)).map(x=>({
      ...x,
      reason:out.errors.concat(out.warnings,out.info).find(msg=>msg.startsWith(x.label+':')) || 'Нет подтверждённой применимой санкции или не заполнены обязательные условия.'
    }));
    if(selected.size&&!accepted.size&&!out.noChargeKeys.length&&!out.errors.length&&!out.unresolved.length)
      error('Нет подтверждённых самостоятельных статей для расчёта и протокола.');
    out.complete=!out.errors.length&&!out.unresolved.length;
    out.sources=uniq(acc.map(x=>x.code)).flatMap(code=>codePolicy(policy,p,id,code).source||[]);
    return out;
  }
  return { calculate, combine, moneyNumbers, fineFromText, wantedStarsFromMinutes };
});
